const crypto = require('crypto');
const mongoose = require('mongoose');
const TeamCallRoom = require('../models/TeamCallRoom');

const ROOM_CODE_LENGTH = 8;
const ROOM_CODE_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const ROOM_URL_PREFIX = 'https://meet.systemli.org/';
const ROOM_CODE_PATTERN = /^goon-[a-f0-9]{1,24}-[a-z0-9]{8}$/;

function normalizeRoomCode(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 60);
}

function isValidRoomCode(value) {
  return ROOM_CODE_PATTERN.test(normalizeRoomCode(value));
}

function buildRoomCode(companyId, randomBytes) {
  const companyKey = String(companyId || '').trim().toLowerCase();
  if (!/^[a-f0-9]{1,24}$/.test(companyKey)) throw new Error('Identifiant d’entreprise invalide.');
  const bytes = randomBytes || crypto.randomBytes(ROOM_CODE_LENGTH);
  let suffix = '';
  for (let index = 0; index < ROOM_CODE_LENGTH; index += 1) {
    suffix += ROOM_CODE_ALPHABET[bytes[index] % ROOM_CODE_ALPHABET.length];
  }
  return `goon-${companyKey}-${suffix}`;
}

function buildTeamCallUrl(roomCode) {
  const code = normalizeRoomCode(roomCode);
  if (!isValidRoomCode(code)) return '';
  return `${ROOM_URL_PREFIX}${code}`;
}

function serializeTeamCallRoom(room) {
  if (!room) return null;
  const meetingUrl = buildTeamCallUrl(room.roomCode) || String(room.meetingUrl || '');
  if (!meetingUrl) return null;
  return {
    _id: String(room._id || ''),
    companyId: String(room.companyId || ''),
    roomCode: normalizeRoomCode(room.roomCode),
    meetingUrl,
    createdBy: room.createdBy ? String(room.createdBy._id || room.createdBy) : '',
    createdAt: room.createdAt || null,
    updatedAt: room.updatedAt || null,
    lastSharedAt: room.lastSharedAt || null,
  };
}

async function getActiveTeamCallRoom(companyId) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId || ''))) return null;
  const room = await TeamCallRoom.findOne({ companyId }).lean();
  return room && buildTeamCallUrl(room.roomCode) ? room : null;
}

async function getOrCreateTeamCallRoom(companyId, userId) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId || ''))) {
    throw Object.assign(new Error('Identifiant d’entreprise invalide.'), { status: 400 });
  }
  const existing = await getActiveTeamCallRoom(companyId);
  if (existing) return { room: existing, created: false };

  const roomCode = buildRoomCode(companyId);
  const meetingUrl = buildTeamCallUrl(roomCode);
  const room = await TeamCallRoom.findOneAndUpdate(
    { companyId },
    { $set: { roomCode, meetingUrl, createdBy: userId } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  ).lean();
  return { room, created: true };
}

module.exports = {
  ROOM_CODE_LENGTH,
  ROOM_CODE_ALPHABET,
  ROOM_URL_PREFIX,
  buildRoomCode,
  buildTeamCallUrl,
  getActiveTeamCallRoom,
  getOrCreateTeamCallRoom,
  isValidRoomCode,
  normalizeRoomCode,
  serializeTeamCallRoom,
};
