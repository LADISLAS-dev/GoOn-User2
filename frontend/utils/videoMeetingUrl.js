// Public Jitsi instance that lets guests open a room without an account.
const PRIMARY_MEETING_ORIGIN = 'https://meet.systemli.org';
const defaultOrigins = [
  PRIMARY_MEETING_ORIGIN,
  'https://meet.ffmuc.net',
  'https://framatalk.org',
  'https://talky.io',
  'https://meet.jit.si',
];
const ROOM_HOSTS = new Set(defaultOrigins);
// Skip Jitsi's "Join in app / Join in browser" interstitial inside the app WebView.
const JITSI_JOIN_OPTIONS = '#config.disableDeepLinking=true';

function configuredOrigins() {
  try {
    const values = JSON.parse(process.env.EXPO_PUBLIC_VIDEO_CALL_ORIGINS || '[]');
    return Array.isArray(values) ? values : [];
  } catch (_) { return []; }
}

function trustedOrigins(extraOrigins) {
  return new Set([...defaultOrigins, ...extraOrigins].flatMap((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'https:' && !parsed.username && !parsed.password && parsed.origin === String(value).replace(/\/$/, '') ? [parsed.origin] : [];
    } catch (_) { return []; }
  }));
}

export function isTrustedMeetingUrl(value, extraOrigins = configuredOrigins()) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password && trustedOrigins(extraOrigins).has(parsed.origin);
  } catch (_) { return false; }
}

export function normalizeMeetingUrl(value, extraOrigins = configuredOrigins()) {
  const text = String(value || '').trim().replace(/^org\.jitsi\.meet:\/\//i, 'https://meet.jit.si/');
  if (!text) return '';
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text.replace(/^\/+/, '')}`;
  if (!isTrustedMeetingUrl(candidate, extraOrigins)) return '';
  const parsed = new URL(candidate);
  if (ROOM_HOSTS.has(parsed.origin)) {
    const room = parsed.pathname.split('/').filter(Boolean).pop() || '';
    const safeRoom = room.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 90);
    return safeRoom ? `${PRIMARY_MEETING_ORIGIN}/${safeRoom}${JITSI_JOIN_OPTIONS}` : '';
  }
  return parsed.href;
}

export function isAllowedMeetingNavigation(value) {
  return value === 'about:blank' || isTrustedMeetingUrl(value);
}

/** Starts the room with the camera off for an audio-only call. */
export function applyCallTypeOptions(value, callType) {
  if (!value || callType !== 'audio') return value;
  const flag = 'config.startWithVideoMuted=true';
  return value.includes('#') ? `${value}&${flag}` : `${value}#${flag}`;
}

const CALL_ROOM_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const CALL_ROOM_SUFFIX_LENGTH = 8;

/** Builds a private Jitsi room for a one-to-one call in a conversation. */
export function createCallRoomUrl(companyId, random = Math.random) {
  const companyKey = String(companyId || '').toLowerCase().replace(/[^a-f0-9]/g, '').slice(0, 24) || '0';
  let suffix = '';
  for (let index = 0; index < CALL_ROOM_SUFFIX_LENGTH; index += 1) {
    const raw = Number(random());
    const bounded = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999999) : 0;
    suffix += CALL_ROOM_ALPHABET[Math.floor(bounded * CALL_ROOM_ALPHABET.length)];
  }
  return `${PRIMARY_MEETING_ORIGIN}/goon-${companyKey}-${suffix}`;
}