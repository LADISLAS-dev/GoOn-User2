const Appointment = require('../models/Appointment');
const PersonalAppointment = require('../models/PersonalAppointment');
const Notification = require('../models/Notification');
const User = require('../models/User');
const { extractPreferredPushTokens } = require('../utils/pushTokenSelection');
const { notificationEngine } = require('./notificationEngine');
const {
  buildAppointmentReminderCopy,
  buildPersonalAppointmentReminderCopy,
  getUserNotificationLanguage,
} = require('../utils/notificationLocalization');
const { PERSONAL_REMINDER_OPTIONS } = require('./personalAppointmentService');

const REMINDER_WINDOWS_MINUTES = [24 * 60, 60, 15];
const POLL_INTERVAL_MS = 60 * 1000;
const TRIGGER_GRACE_MS = 2 * 60 * 1000;
const MISSED_AFTER_MINUTES = 15;
const REMINDER_SCAN_LIMIT = 500;
const PERSONAL_REMINDER_SCAN_LIMIT = 500;
const MAX_PERSONAL_REMINDER_MINUTES = Math.max(...PERSONAL_REMINDER_OPTIONS);
const MAX_REMINDER_HORIZON_MINUTES = 24 * 60 + MISSED_AFTER_MINUTES + 5;
const MAX_PERSONAL_SCAN_HORIZON_MINUTES = MAX_REMINDER_HORIZON_MINUTES + MAX_PERSONAL_REMINDER_MINUTES;
const REMINDER_LOOKBACK_MINUTES = MISSED_AFTER_MINUTES + 5;

let intervalRef = null;
let isTickRunning = false;

function formatReminderLabel(minutes) {
  if (minutes >= 60) {
    const hours = Math.round(minutes / 60);
    return `${hours} heure${hours > 1 ? 's' : ''}`;
  }
  return `${minutes} minute${minutes > 1 ? 's' : ''}`;
}

function isInTriggerWindow({ nowMs, targetMs }) {
  return nowMs >= targetMs && nowMs <= targetMs + TRIGGER_GRACE_MS;
}

async function hasReminderAlreadyBeenSent(appointmentId, receiverId, reminderKey) {
  const existing = await Notification.exists({
    appointmentId,
    receiverId,
    type: 'appointment',
    status: reminderKey,
  });

  return Boolean(existing);
}

async function notifyRecipients({ appointment, usersById, statusKey, buildCopy }) {
  const recipients = [String(appointment.senderId), String(appointment.receiverId)];

  for (const receiverId of recipients) {
    const receiver = usersById.get(receiverId);
    const language = getUserNotificationLanguage(receiver);
    const { title, message } = buildCopy({ language, receiver, receiverId });

    if (await hasReminderAlreadyBeenSent(appointment._id, receiverId, statusKey)) continue;

    const receiverTokens = extractPreferredPushTokens(receiver);
    await notificationEngine.notify({
      receiver: receiver || { _id: receiverId },
      notification: {
        companyId: appointment.companyId,
        appointmentId: appointment._id,
        senderId: appointment.senderId,
        title,
        message,
        type: 'appointment',
        status: statusKey,
        date: appointment.date || null,
        read: false,
        idempotencyKey: `appointment:${appointment._id}:${statusKey}`,
      },
      data: {
        appointmentId: String(appointment._id),
        companyId: String(appointment.companyId),
        status: statusKey,
      },
      pushOptions: { tokens: receiverTokens },
      skipDelivery: receiverTokens.length === 0,
    });
  }
}

async function processAppointmentReminder(appointment, usersById, now) {
  const appointmentDate = new Date(appointment.date);
  if (Number.isNaN(appointmentDate.getTime())) return;

  const appointmentMs = appointmentDate.getTime();
  const nowMs = now.getTime();

  for (const reminderMinutes of REMINDER_WINDOWS_MINUTES) {
    const reminderAtMs = appointmentMs - (reminderMinutes * 60 * 1000);
    if (!isInTriggerWindow({ nowMs, targetMs: reminderAtMs })) continue;

    await notifyRecipients({
      appointment,
      usersById,
      statusKey: `reminder_${reminderMinutes}m`,
      buildCopy: ({ language }) => buildAppointmentReminderCopy(language, reminderMinutes, 'reminder'),
    });
  }

  if (isInTriggerWindow({ nowMs, targetMs: appointmentMs })) {
    await notifyRecipients({
      appointment,
      usersById,
      statusKey: 'appointment_now',
      buildCopy: ({ language }) => buildAppointmentReminderCopy(language, 0, 'now'),
    });
  }

  const missedAtMs = appointmentMs + (MISSED_AFTER_MINUTES * 60 * 1000);
  if (isInTriggerWindow({ nowMs, targetMs: missedAtMs })) {
    await notifyRecipients({
      appointment,
      usersById,
      statusKey: 'appointment_missed',
      buildCopy: ({ language }) => buildAppointmentReminderCopy(language, 0, 'missed'),
    });
  }
}

async function processPersonalAppointmentReminder(appointment, usersById, now) {
  if (!appointment || appointment.status !== 'planned' || appointment.reminderSentAt) return false;

  const reminderMinutes = Number(appointment.reminderMinutesBefore);
  if (!PERSONAL_REMINDER_OPTIONS.includes(reminderMinutes) || reminderMinutes <= 0) return false;

  const startDate = new Date(appointment.startAt);
  if (Number.isNaN(startDate.getTime())) return false;

  const reminderAtMs = startDate.getTime() - (reminderMinutes * 60 * 1000);
  if (!isInTriggerWindow({ nowMs: now.getTime(), targetMs: reminderAtMs })) return false;

  const userId = String(appointment.userId || '');
  if (!userId) return false;

  const receiver = usersById?.get(userId) || { _id: appointment.userId };
  const language = getUserNotificationLanguage(receiver);
  const { title, message } = buildPersonalAppointmentReminderCopy(language, reminderMinutes, appointment.title);
  const receiverTokens = extractPreferredPushTokens(receiver);
  const notificationIdKey = `personal-appointment:${appointment._id}:${startDate.toISOString()}:reminder_${reminderMinutes}m`;

  await notificationEngine.notify({
    receiver,
    notification: {
      senderType: 'system',
      senderName: 'GoOn',
      title,
      message,
      type: 'appointment',
      status: `personal_reminder_${reminderMinutes}m`,
      date: startDate.toISOString(),
      read: false,
      metadata: {
        personalAppointmentId: String(appointment._id),
        ...(appointment.videoLink ? { videoLink: appointment.videoLink } : {}),
      },
      idempotencyKey: notificationIdKey,
    },
    data: {
      type: 'appointment',
      personalAppointmentId: String(appointment._id),
      ...(appointment.videoLink ? { videoLink: appointment.videoLink } : {}),
      status: `personal_reminder_${reminderMinutes}m`,
    },
    pushOptions: { tokens: receiverTokens },
    skipDelivery: receiverTokens.length === 0,
  });

  await PersonalAppointment.updateOne(
    { _id: appointment._id, reminderSentAt: null },
    { $set: { reminderSentAt: now } },
  );

  return true;
}

async function processPersonalAppointmentStartPrompt(appointment, usersById, now) {
  if (!appointment || appointment.status !== 'planned' || appointment.startPromptSentAt) return false;

  const startDate = new Date(appointment.startAt);
  if (Number.isNaN(startDate.getTime())) return false;

  if (!isInTriggerWindow({ nowMs: now.getTime(), targetMs: startDate.getTime() })) return false;

  const userId = String(appointment.userId || '');
  if (!userId) return false;

  const receiver = usersById?.get(userId) || { _id: appointment.userId };
  const language = getUserNotificationLanguage(receiver);
  const isFrench = String(language || '').toLowerCase().startsWith('fr');
  const meetingTitle = String(appointment.title || '').trim();
  const title = isFrench ? 'Réunion maintenant' : 'Meeting now';
  const message = isFrench
    ? `Voulez-vous enregistrer la réunion « ${meetingTitle} » ?`
    : `Do you want to record the meeting "${meetingTitle}"?`;
  const receiverTokens = extractPreferredPushTokens(receiver);
  const startIso = startDate.toISOString();
  const notificationIdKey = `personal-appointment:${appointment._id}:${startIso}:start_record_prompt`;

  await notificationEngine.notify({
    receiver,
    notification: {
      senderType: 'system',
      senderName: 'GoOn',
      title,
      message,
      type: 'appointment',
      status: 'personal_start_record_prompt',
      date: startIso,
      read: false,
      metadata: {
        personalAppointmentId: String(appointment._id),
        personalSection: 'meetings',
        personalMeetingRecordingPrompt: true,
        autoStartRecording: true,
        appointmentTitle: meetingTitle,
        appointmentStartAt: startIso,
      },
      idempotencyKey: notificationIdKey,
    },
    data: {
      type: 'appointment',
      personalAppointmentId: String(appointment._id),
      personalSection: 'meetings',
      personalMeetingRecordingPrompt: true,
      autoStartRecording: true,
      appointmentTitle: meetingTitle,
      appointmentStartAt: startIso,
      status: 'personal_start_record_prompt',
    },
    pushOptions: { tokens: receiverTokens, categoryIdentifier: 'personal_meeting_recording' },
    skipDelivery: receiverTokens.length === 0,
  });

  await PersonalAppointment.updateOne(
    { _id: appointment._id, startPromptSentAt: null },
    { $set: { startPromptSentAt: now } },
  );

  return true;
}

async function reminderTick() {
  if (isTickRunning) return;
  isTickRunning = true;

  try {
    const now = new Date();
    // Bound the scan to appointments whose reminder window can be active now.
    const from = new Date(now.getTime() - REMINDER_LOOKBACK_MINUTES * 60 * 1000).toISOString();
    const to = new Date(now.getTime() + MAX_REMINDER_HORIZON_MINUTES * 60 * 1000).toISOString();
    const personalTo = new Date(now.getTime() + MAX_PERSONAL_SCAN_HORIZON_MINUTES * 60 * 1000);

    const [appointments, personalAppointments, startPromptAppointments] = await Promise.all([
      Appointment.find({
        status: { $in: ['pending', 'accepted'] },
        date: { $gte: from, $lte: to },
      })
        .select('_id companyId senderId receiverId date status')
        .sort({ date: 1 })
        .limit(REMINDER_SCAN_LIMIT)
        .lean(),
      PersonalAppointment.find({
        status: 'planned',
        reminderSentAt: null,
        reminderMinutesBefore: { $gt: 0 },
        startAt: { $gte: now, $lte: personalTo },
      })
        .select('_id userId title startAt status videoLink reminderMinutesBefore reminderSentAt')
        .sort({ startAt: 1 })
        .limit(PERSONAL_REMINDER_SCAN_LIMIT)
        .lean(),
      PersonalAppointment.find({
        status: 'planned',
        startPromptSentAt: null,
        startAt: {
          $gte: new Date(now.getTime() - TRIGGER_GRACE_MS),
          $lte: now,
        },
      })
        .select('_id userId title startAt status startPromptSentAt')
        .sort({ startAt: 1 })
        .limit(PERSONAL_REMINDER_SCAN_LIMIT)
        .lean(),
    ]);

    if (!appointments.length && !personalAppointments.length && !startPromptAppointments.length) return;

    const userIds = new Set();
    appointments.forEach((a) => {
      if (a.senderId) userIds.add(String(a.senderId));
      if (a.receiverId) userIds.add(String(a.receiverId));
    });
    personalAppointments.forEach((a) => {
      if (a.userId) userIds.add(String(a.userId));
    });
    startPromptAppointments.forEach((a) => {
      if (a.userId) userIds.add(String(a.userId));
    });

    const users = await User.find({ _id: { $in: Array.from(userIds) } })
      .select('_id language notificationPreferences expoPushToken expoPushTokens expoPushRegistrations')
      .lean();

    const usersById = new Map(users.map((u) => [String(u._id), u]));

    for (const appointment of appointments) {
      await processAppointmentReminder(appointment, usersById, now);
    }
    for (const appointment of personalAppointments) {
      await processPersonalAppointmentReminder(appointment, usersById, now);
    }
    for (const appointment of startPromptAppointments) {
      await processPersonalAppointmentStartPrompt(appointment, usersById, now);
    }
  } catch (error) {
    console.error('Reminder tick error:', error.message);
  } finally {
    isTickRunning = false;
  }
}

function startAppointmentReminderService() {
  if (intervalRef) return;

  reminderTick();
  intervalRef = setInterval(reminderTick, POLL_INTERVAL_MS);
  intervalRef.unref?.();
  console.log('Reminder service started (24h, 1h, 15min + now + missed windows).');
}

function stopAppointmentReminderService() {
  if (!intervalRef) return;
  clearInterval(intervalRef);
  intervalRef = null;
}

module.exports = {
  startAppointmentReminderService,
  stopAppointmentReminderService,
  processAppointmentReminder,
  processPersonalAppointmentReminder,
  processPersonalAppointmentStartPrompt,
};
