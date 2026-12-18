const { AccessToken, RoomServiceClient } = require('livekit-server-sdk');

const ROOM_NAME_PATTERN = /^goon-[a-z0-9-]{4,64}$/;
const CALL_TYPES = new Set(['audio', 'video']);
const DEFAULT_TOKEN_TTL = '2h';

function normalizeLiveKitUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (!parsed.host) return '';
    const path = parsed.pathname.replace(/\/+$/, '');
    if (parsed.protocol === 'https:') return `wss://${parsed.host}${path}`;
    if (parsed.protocol === 'http:') return `ws://${parsed.host}${path}`;
    if (parsed.protocol === 'wss:' || parsed.protocol === 'ws:') return `${parsed.protocol}//${parsed.host}${path}`;
    return '';
  } catch (_) {
    return '';
  }
}

function normalizeRoomName(value) {
  return String(value || '').trim().toLowerCase();
}

function isValidRoomName(value) {
  return ROOM_NAME_PATTERN.test(normalizeRoomName(value));
}

function getLiveKitConfig(env = process.env) {
  const apiKey = String(env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = String(env.LIVEKIT_API_SECRET || '').trim();
  const url = normalizeLiveKitUrl(env.LIVEKIT_URL || env.LIVEKIT_HOST || '');
  return {
    apiKey,
    apiSecret,
    url,
    configured: Boolean(apiKey && apiSecret && url),
  };
}

async function createLiveKitAccessToken({
  identity,
  name,
  roomName,
  callType = 'video',
  ttl = DEFAULT_TOKEN_TTL,
  env = process.env,
  AccessTokenClass = AccessToken,
} = {}) {
  const normalizedIdentity = String(identity || '').trim();
  if (!normalizedIdentity) {
    throw Object.assign(new Error('Identité utilisateur requise.'), {
      status: 400,
      code: 'LIVEKIT_IDENTITY_REQUIRED',
    });
  }

  const normalizedRoom = normalizeRoomName(roomName);
  if (!isValidRoomName(normalizedRoom)) {
    throw Object.assign(new Error('Salle d’appel invalide.'), {
      status: 400,
      code: 'LIVEKIT_INVALID_ROOM',
    });
  }

  const normalizedCallType = String(callType || 'video').trim().toLowerCase();
  if (!CALL_TYPES.has(normalizedCallType)) {
    throw Object.assign(new Error('Type d’appel invalide.'), {
      status: 400,
      code: 'LIVEKIT_INVALID_CALL_TYPE',
    });
  }

  const config = getLiveKitConfig(env);
  if (!config.configured) {
    throw Object.assign(new Error('Les appels LiveKit ne sont pas configurés sur le serveur.'), {
      status: 503,
      code: 'LIVEKIT_NOT_CONFIGURED',
    });
  }

  const token = new AccessTokenClass(config.apiKey, config.apiSecret, {
    identity: normalizedIdentity,
    name: String(name || normalizedIdentity).trim().slice(0, 60),
    ttl,
  });
  token.addGrant({
    roomJoin: true,
    room: normalizedRoom,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });

  const jwt = await token.toJwt();
  return {
    token: jwt,
    url: config.url,
    roomName: normalizedRoom,
    callType: normalizedCallType,
  };
}

function roomNameFromUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let candidate = raw;
  try {
    candidate = decodeURIComponent(new URL(raw).pathname.split('/').filter(Boolean).pop() || '');
  } catch (_) {
    candidate = raw.split('/').filter(Boolean).pop() || raw;
  }
  const normalized = normalizeRoomName(candidate.replace(/[^a-zA-Z0-9-]/g, ''));
  return isValidRoomName(normalized) ? normalized : '';
}

// Closes a LiveKit room so every connected participant is disconnected.
async function endLiveKitRoom(roomName, { env = process.env } = {}) {
  const normalizedRoom = normalizeRoomName(roomName);
  if (!isValidRoomName(normalizedRoom)) return { ended: false, reason: 'invalid_room' };
  const config = getLiveKitConfig(env);
  if (!config.configured) return { ended: false, reason: 'not_configured' };
  try {
    const httpUrl = config.url.replace(/^ws/i, 'http');
    const client = new RoomServiceClient(httpUrl, config.apiKey, config.apiSecret);
    await client.deleteRoom(normalizedRoom);
    return { ended: true };
  } catch (error) {
    return { ended: false, reason: error?.message || 'delete_failed' };
  }
}

module.exports = {
  CALL_TYPES,
  DEFAULT_TOKEN_TTL,
  ROOM_NAME_PATTERN,
  createLiveKitAccessToken,
  endLiveKitRoom,
  getLiveKitConfig,
  isValidRoomName,
  normalizeLiveKitUrl,
  normalizeRoomName,
  roomNameFromUrl,
};
