import * as Notifications from 'expo-notifications';
import { Asset } from 'expo-asset';
import { Platform } from 'react-native';

export const PERSONAL_MEETING_NOTIFICATION_TYPE = 'personal_meeting_recording_local';
export const PERSONAL_MEETING_CATEGORY = 'personal_meeting_recording';
export const PERSONAL_MEETING_RECORD_ACTION = 'record_now';
export const PERSONAL_MEETING_DISMISS_ACTION = 'dismiss';

const MEETING_CHANNEL_ID = 'meetings';
const MAX_SCHEDULED_MEETINGS = 30;
const RECENT_START_GRACE_MS = 90 * 1000;
const GOON_LOGO_MODULE = require('../assets/icon.png');

function isFrenchLanguage(language) {
  return String(language || '').toLowerCase().startsWith('fr');
}

async function getGoonLogoAttachment() {
  if (Platform.OS !== 'ios') return null;
  try {
    const asset = Asset.fromModule(GOON_LOGO_MODULE);
    if (!asset.localUri) {
      await asset.downloadAsync();
    }
    if (!asset.localUri) return null;
    return {
      identifier: 'goon-logo',
      url: asset.localUri,
      type: 'png',
      typeHint: 'public.png',
    };
  } catch (_) {
    return null;
  }
}

async function ensureAndroidChannel() {
  if (Platform.OS !== 'android' || typeof Notifications.setNotificationChannelAsync !== 'function') return;
  try {
    await Notifications.setNotificationChannelAsync(MEETING_CHANNEL_ID, {
      name: 'Réunions',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#8B2FC9',
      sound: 'default',
      enableVibrate: true,
      showBadge: true,
    });
  } catch (_) {
    // Channel creation is best-effort.
  }
}

async function ensureCategory(language) {
  if (typeof Notifications.setNotificationCategoryAsync !== 'function') return;
  const isFrench = isFrenchLanguage(language);
  try {
    await Notifications.setNotificationCategoryAsync(PERSONAL_MEETING_CATEGORY, [
      {
        identifier: PERSONAL_MEETING_RECORD_ACTION,
        buttonTitle: isFrench ? 'Oui, enregistrer' : 'Yes, record',
        options: { opensAppToForeground: true },
      },
      {
        identifier: PERSONAL_MEETING_DISMISS_ACTION,
        buttonTitle: isFrench ? 'Non' : 'No',
        options: { opensAppToForeground: false },
      },
    ]);
  } catch (_) {
    // Categories are not available on every platform/runtime.
  }
}

export async function ensurePersonalMeetingNotificationCategory(language = 'fr') {
  await ensureAndroidChannel();
  await ensureCategory(language);
}

export async function ensurePersonalMeetingNotificationPermission() {
  if (Platform.OS === 'web' || !Notifications?.getPermissionsAsync) return false;
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current?.granted || current?.ios?.status === Notifications.IosAuthorizationStatus?.PROVISIONAL) {
      return true;
    }
    if (current?.canAskAgain === false) return false;
    const requested = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: true, allowSound: true },
    });
    return Boolean(
      requested?.granted
      || requested?.ios?.status === Notifications.IosAuthorizationStatus?.PROVISIONAL
    );
  } catch (_) {
    return false;
  }
}

async function cancelScheduledPersonalMeetingNotifications() {
  if (typeof Notifications.getAllScheduledNotificationsAsync !== 'function') return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    const targets = (scheduled || []).filter(
      (item) => item?.content?.data?.type === PERSONAL_MEETING_NOTIFICATION_TYPE
    );
    await Promise.all(targets.map((item) => (
      Notifications.cancelScheduledNotificationAsync?.(item.identifier).catch(() => {})
    )));
  } catch (_) {
    // Cancellation is best-effort.
  }
}

export function getUpcomingPersonalMeetings(appointments = [], now = Date.now()) {
  return (Array.isArray(appointments) ? appointments : [])
    .filter((item) => {
      if (!item || typeof item !== 'object') return false;
      const status = String(item.status || 'planned').toLowerCase();
      if (status !== 'planned') return false;
      const startMs = new Date(item.startAt || 0).getTime();
      if (!Number.isFinite(startMs) || startMs < now - RECENT_START_GRACE_MS) return false;
      return Boolean(item.id || item._id);
    })
    .sort((left, right) => new Date(left.startAt).getTime() - new Date(right.startAt).getTime())
    .slice(0, MAX_SCHEDULED_MEETINGS);
}

export async function syncPersonalMeetingNotifications(appointments = [], { language = 'fr', now = Date.now() } = {}) {
  if (Platform.OS === 'web' || !Notifications?.scheduleNotificationAsync) {
    return { scheduled: 0, permission: false };
  }

  await cancelScheduledPersonalMeetingNotifications();

  const upcoming = getUpcomingPersonalMeetings(appointments, now);
  if (!upcoming.length) return { scheduled: 0, permission: false };

  const permission = await ensurePersonalMeetingNotificationPermission();
  if (!permission) return { scheduled: 0, permission: false };

  await ensureAndroidChannel();
  await ensureCategory(language);

  const isFrench = isFrenchLanguage(language);
  const logoAttachment = await getGoonLogoAttachment();
  const triggerType = Notifications.SchedulableTriggerInputTypes?.DATE;
  let scheduled = 0;

  for (const meeting of upcoming) {
    const startDate = new Date(meeting.startAt);
    const triggerDate = startDate.getTime() > now ? startDate : new Date(now + 1500);
    const title = String(meeting.title || (isFrench ? 'Réunion personnelle' : 'Personal meeting')).trim();
    const meetingId = String(meeting.id || meeting._id || '');
    const notificationTitle = isFrench ? 'Votre réunion commence maintenant' : 'Your meeting starts now';
    const notificationBody = isFrench
      ? `Voulez-vous enregistrer « ${title} » ? Oui démarre l'enregistrement, Non ignore.`
      : `Do you want to record "${title}"? Yes starts recording, No ignores it.`;

    try {
      const trigger = triggerType
        ? {
            type: triggerType,
            date: triggerDate,
            ...(Platform.OS === 'android' ? { channelId: MEETING_CHANNEL_ID } : {}),
          }
        : triggerDate;
      await Notifications.scheduleNotificationAsync({
        content: {
          title: notificationTitle,
          body: notificationBody,
          sound: 'default',
          categoryIdentifier: PERSONAL_MEETING_CATEGORY,
          ...(logoAttachment ? { attachments: [logoAttachment] } : {}),
          data: {
            type: PERSONAL_MEETING_NOTIFICATION_TYPE,
            personalMeetingRecordingPrompt: true,
            autoStartRecording: true,
            personalSection: 'meetings',
            personalAppointmentId: meetingId,
            appointmentTitle: title,
            appointmentStartAt: startDate.toISOString(),
          },
          ...(Platform.OS === 'android' ? { channelId: MEETING_CHANNEL_ID } : {}),
        },
        trigger,
      });
      scheduled += 1;
    } catch (_) {
      // A single invalid schedule must not block the others.
    }
  }

  return { scheduled, permission: true };
}
