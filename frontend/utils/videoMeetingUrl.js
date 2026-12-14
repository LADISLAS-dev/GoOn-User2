const defaultOrigins = ['https://talky.io', 'https://meet.jit.si'];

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
  if (parsed.origin === 'https://meet.jit.si') {
    const room = parsed.pathname.split('/').filter(Boolean).pop() || '';
    const safeRoom = room.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 90);
    return safeRoom ? `https://talky.io/room/${safeRoom}` : '';
  }
  return parsed.href;
}

export function isAllowedMeetingNavigation(value) {
  return value === 'about:blank' || isTrustedMeetingUrl(value);
}