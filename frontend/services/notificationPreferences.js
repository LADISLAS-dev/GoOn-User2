import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = '@goon:notification-preferences';

export const DEFAULT_NOTIFICATION_PREFERENCES = {
  masterEnabled: true,
  allowMessages: true,
  allowBookings: true,
  allowGeneral: true,
  allowNewProducts: true,
  allowPromotions: true,
  allowNewServices: true,
  allowAddressChanges: true,
  allowBusinessHours: true,
  allowReviewResponses: true,
  allowBusinessEvents: true,
  allowBusinessPhotos: true,
  allowDeliveryUpdates: true,
  nearbyBusinessNotifications: true,
  nearbyBackgroundNotifications: true,
  nearbyRadiusKm: 1,
  bannerEnabled: true,
  soundEnabled: true,
  badgeEnabled: true,
  quietHoursEnabled: false,
  quietStart: '22:00',
  quietEnd: '07:00',
  pollingIntervalSec: 8,
  digestEnabled: false,
  digestIntervalHours: 4,
  digestLastSentAt: null,
};

function clampPollingInterval(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_NOTIFICATION_PREFERENCES.pollingIntervalSec;
  return Math.max(5, Math.min(120, Math.round(parsed)));
}

function normalizeTime(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) return fallback;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return fallback;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return fallback;

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function sanitizeNotificationPreferences(raw = {}) {
  const merged = {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    ...(raw && typeof raw === 'object' ? raw : {}),
  };

  return {
    masterEnabled: Boolean(merged.masterEnabled),
    allowMessages: Boolean(merged.allowMessages),
    allowBookings: Boolean(merged.allowBookings),
    allowGeneral: Boolean(merged.allowGeneral),
    allowNewProducts: Boolean(merged.allowNewProducts),
    allowPromotions: Boolean(merged.allowPromotions),
    allowNewServices: Boolean(merged.allowNewServices),
    allowAddressChanges: Boolean(merged.allowAddressChanges),
    allowBusinessHours: Boolean(merged.allowBusinessHours),
    allowReviewResponses: Boolean(merged.allowReviewResponses),
    allowBusinessEvents: Boolean(merged.allowBusinessEvents),
    allowBusinessPhotos: Boolean(merged.allowBusinessPhotos),
    allowDeliveryUpdates: Boolean(merged.allowDeliveryUpdates),
    nearbyBusinessNotifications: Boolean(merged.nearbyBusinessNotifications),
    nearbyBackgroundNotifications: Boolean(merged.nearbyBackgroundNotifications),
    nearbyRadiusKm: Number(merged.nearbyRadiusKm) === 0.5 ? 0.5 : 1,
    bannerEnabled: Boolean(merged.bannerEnabled),
    soundEnabled: Boolean(merged.soundEnabled),
    badgeEnabled: Boolean(merged.badgeEnabled),
    quietHoursEnabled: Boolean(merged.quietHoursEnabled),
    quietStart: normalizeTime(merged.quietStart, DEFAULT_NOTIFICATION_PREFERENCES.quietStart),
    quietEnd: normalizeTime(merged.quietEnd, DEFAULT_NOTIFICATION_PREFERENCES.quietEnd),
    pollingIntervalSec: clampPollingInterval(merged.pollingIntervalSec),
    digestEnabled: Boolean(merged.digestEnabled),
    digestIntervalHours: Math.max(1, Math.min(24, Number(merged.digestIntervalHours || DEFAULT_NOTIFICATION_PREFERENCES.digestIntervalHours))),
    digestLastSentAt: merged.digestLastSentAt || null,
  };
}

export async function getNotificationPreferences() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFERENCES };
    return sanitizeNotificationPreferences(JSON.parse(raw));
  } catch (_) {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
}

export async function saveNotificationPreferences(nextPreferences) {
  const clean = sanitizeNotificationPreferences(nextPreferences);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  return clean;
}

export async function updateNotificationPreferences(partial) {
  const current = await getNotificationPreferences();
  return saveNotificationPreferences({ ...current, ...(partial || {}) });
}

export function shouldAllowNotificationType(preferences, type) {
  const prefs = sanitizeNotificationPreferences(preferences);
  if (!prefs.masterEnabled) return false;

  const normalizedType = String(type || '').toLowerCase();
  if (normalizedType === 'personal_meeting_recording_local') return prefs.masterEnabled;
  if (normalizedType === 'message' || normalizedType === 'video_call' || normalizedType === 'audio_call' || normalizedType === 'call_invite') return prefs.allowMessages;
  if (normalizedType === 'appointment' || normalizedType === 'booking') return prefs.allowBookings;
  if (normalizedType === 'product_created' || normalizedType === 'product_restocked') {
    return prefs.allowGeneral && prefs.allowNewProducts;
  }
  if (normalizedType === 'promotion_created' || normalizedType === 'business_promotion_created') return prefs.allowGeneral && prefs.allowPromotions;
  if (normalizedType === 'service_created' || normalizedType === 'business_service_created') return prefs.allowGeneral && prefs.allowNewServices;
  if (normalizedType === 'business_location_changed') return prefs.allowGeneral && prefs.allowAddressChanges;
  if (normalizedType === 'business_hours_changed') return prefs.allowGeneral && prefs.allowBusinessHours;
  if (normalizedType === 'review_responded') return prefs.allowGeneral && prefs.allowReviewResponses;
  if (normalizedType === 'business_event_created') return prefs.allowGeneral && prefs.allowBusinessEvents;
  if (normalizedType === 'business_media_updated') return prefs.allowGeneral && prefs.allowBusinessPhotos;
  if (normalizedType === 'delivery_enabled') return prefs.allowGeneral && prefs.allowDeliveryUpdates;
  return prefs.allowGeneral;
}
