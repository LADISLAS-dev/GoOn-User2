const LIVEKIT_ROOM_PATTERN = /^goon-[a-z0-9-]{4,64}$/;

/** Extracts the GoOn LiveKit room name from a meeting URL (or a raw room name). */
export function getLiveKitRoomName(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let candidate = raw;
  try {
    const parsed = new URL(raw);
    candidate = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() || '');
  } catch (_) {
    candidate = raw.split('/').filter(Boolean).pop() || raw;
  }
  const normalized = String(candidate).trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
  return LIVEKIT_ROOM_PATTERN.test(normalized) ? normalized : '';
}

export { LIVEKIT_ROOM_PATTERN };
