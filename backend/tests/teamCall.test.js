const test = require('node:test');
const assert = require('node:assert/strict');

const {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  buildRoomCode,
  buildTeamCallUrl,
  isValidRoomCode,
  normalizeRoomCode,
  serializeTeamCallRoom,
} = require('../services/teamCallService');
const { resolveCompanyAccess, DEFAULT_ROLES } = require('../services/rbacService');
const User = require('../models/User');
const Company = require('../models/company');
const Employee = require('../models/Employee');

const companyId = '6a61c73f97d804be5b1c59de';

test('team call room code uses the company id and 8 safe characters', () => {
  const code = buildRoomCode(companyId);
  assert.match(code, /^goon-6a61c73f97d804be5b1c59de-[a-z0-9]{8}$/);
  assert.equal(code.split('-').pop().length, ROOM_CODE_LENGTH);
  for (const char of code.split('-').pop()) {
    assert.equal(ROOM_CODE_ALPHABET.includes(char), true);
  }
  assert.equal(isValidRoomCode(code), true);
  assert.equal(buildTeamCallUrl(code), `https://meet.systemli.org/${code}`);
});

test('team call room code changes on each generation', () => {
  assert.notEqual(buildRoomCode(companyId), buildRoomCode(companyId));
});

test('team call room code rejects bad input', () => {
  assert.throws(() => buildRoomCode(''));
  assert.throws(() => buildRoomCode('not-an-object-id!!'));
  assert.equal(isValidRoomCode('goon-short'), false);
  assert.equal(isValidRoomCode('goon-abc-1234567'), false);
  assert.equal(isValidRoomCode('goon-ABC-12345678'), true);
  assert.equal(normalizeRoomCode('  Goon-ABC-12345678 !! '), 'goon-abc-12345678');
  assert.equal(buildTeamCallUrl('goon-short'), '');
});

test('team call room serialization keeps only trusted Framatalk links', () => {
  const code = buildRoomCode(companyId);
  const payload = serializeTeamCallRoom({
    _id: 'room-1',
    companyId,
    roomCode: code,
    meetingUrl: 'https://evil.example/room',
    createdBy: 'user-1',
  });
  assert.equal(payload.meetingUrl, `https://meet.systemli.org/${code}`);
  assert.equal(payload.roomCode, code);
  assert.equal(serializeTeamCallRoom(null), null);
  assert.equal(serializeTeamCallRoom({ _id: 'room-2', roomCode: 'bad', meetingUrl: '' }), null);
});

test('any active employee can access the team call room, outsiders cannot', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: 'staff-user', name: 'Staff', email: 'staff@example.com' }) }));
  context.mock.method(Company, 'findById', () => ({ select: async () => ({ _id: companyId, ownerId: 'owner-user', name: 'Business' }) }));
  context.mock.method(Employee, 'findOne', () => ({ populate: async () => ({ _id: 'emp-1', status: 'active', roleId: { key: 'staff', permissions: ['products:read'] } }) }));

  const allowed = await resolveCompanyAccess({ firebaseUid: 'staff-uid', companyId, anyEmployee: true });
  assert.equal(Boolean(allowed.error), false);
  assert.equal(allowed.isOwner, false);

  const denied = await resolveCompanyAccess({ firebaseUid: 'staff-uid', companyId, permission: 'team:manage' });
  assert.equal(denied.error?.status, 403);
  // Default roles stay unchanged: staff has no team management permission.
  const staff = DEFAULT_ROLES.find((role) => role.key === 'staff');
  assert.equal(staff.permissions.includes('team:manage'), false);
});

test('a non-member cannot access the team call room', async (context) => {
  context.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: 'outsider', name: 'Outsider', email: 'out@example.com' }) }));
  context.mock.method(Company, 'findById', () => ({ select: async () => ({ _id: companyId, ownerId: 'owner-user', name: 'Business' }) }));
  context.mock.method(Employee, 'findOne', () => ({ populate: async () => null }));

  const access = await resolveCompanyAccess({ firebaseUid: 'outsider-uid', companyId, anyEmployee: true });
  assert.equal(access.error?.status, 403);
});
