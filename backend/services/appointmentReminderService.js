const Appointment = require('../models/Appointment');
const Notification = require('../models/Notification');
const User = require('../models/User');
const { extractPreferredPushTokens } = require('../utils/pushTokenSelection');
const { notificationEngine } = require('./notificationEngine');
const {
  buildAppointmentReminderCopy,
  getUserNotificationLanguage,
} = require('../utils/notificationLocalization');

const REMINDER_WINDOWS_MINUTES = [24 * 60, 60, 15];
const POLL_INTERVAL_MS = 60 * 1000;
const TRIGGER_GRACE_MS = 2 * 60 * 1000;
const MISSED_AFTER_MINUTES = 15;
const REMINDER_SCAN_LIMIT = 500;
const MAX_REMINDER_HORIZON_MINUTES = 24 * 60 + MISSED_AFTER_MINUTES + 5;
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

async function reminderTick() {
  if (isTickRunning) return;
  isTickRunning = true;

  try {
    const now = new Date();
    // Bound the scan to appointments whose reminder window can be active now.
    const from = new Date(now.getTime() - REMINDER_LOOKBACK_MINUTES * 60 * 1000).toISOString();
    const to = new Date(now.getTime() + MAX_REMINDER_HORIZON_MINUTES * 60 * 1000).toISOString();

    const appointments = await Appointment.find({
      status: { $in: ['pending', 'accepted'] },
      date: { $gte: from, $lte: to },
    })
      .select('_id companyId senderId receiverId date status')
      .sort({ date: 1 })
      .limit(REMINDER_SCAN_LIMIT)
      .lean();

    if (!appointments.length) return;

    const userIds = new Set();
    appointments.forEach((a) => {
      if (a.senderId) userIds.add(String(a.senderId));
      if (a.receiverId) userIds.add(String(a.receiverId));
    });

    const users = await User.find({ _id: { $in: Array.from(userIds) } })
      .select('_id language notificationPreferences expoPushToken expoPushTokens expoPushRegistrations')
      .lean();

    const usersById = new Map(users.map((u) => [String(u._id), u]));

    for (const appointment of appointments) {
      await processAppointmentReminder(appointment, usersById, now);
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
};
