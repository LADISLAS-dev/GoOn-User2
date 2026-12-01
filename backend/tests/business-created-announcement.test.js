const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildBusinessCreatedCopy,
  selectActiveBusinessAnnouncementUsers,
} = require('../services/businessCreatedAnnouncementService');

test('business announcement copy distinguishes one arrival from a grouped digest', () => {
  assert.match(buildBusinessCreatedCopy('fr', 1, 'Atelier Awa').message, /Atelier Awa/);
  assert.match(buildBusinessCreatedCopy('fr', 8).message, /8 nouvelles entreprises/);
  assert.match(buildBusinessCreatedCopy('en', 8).message, /8 new businesses/);
});

test('global audience includes active Firebase users with general notifications enabled only', () => {
  const users = [
    { firebaseUid: 'active', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
    { firebaseUid: 'master-off', notificationPreferences: { masterEnabled: false, allowGeneral: true } },
    { firebaseUid: 'general-off', notificationPreferences: { masterEnabled: true, allowGeneral: false } },
    { firebaseUid: 'deleted', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
    { firebaseUid: 'disabled', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
    { firebaseUid: 'missing', notificationPreferences: { masterEnabled: true, allowGeneral: true } },
  ];
  const active = selectActiveBusinessAnnouncementUsers(users, {
    deletedUids: ['deleted'],
    firebaseUsers: [{ uid: 'active' }, { uid: 'master-off' }, { uid: 'general-off' }, { uid: 'disabled', disabled: true }],
    notFoundUids: ['missing'],
  });
  assert.deepEqual(active.map((user) => user.firebaseUid), ['active']);
});
