const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isEligibleCommunicationRecipient,
  normalizeCommunicationInput,
} = require('../services/adminCommunicationService');
const { buildAuditLogRecord } = require('../services/auditLogService');
const Banner = require('../models/Banner');

test('banner visibility and ordering changes are included in platform audit records', () => {
  const record = buildAuditLogRecord({ ip: '127.0.0.1', get: () => 'admin-test' }, {
    scope: 'platform', actorId: '507f1f77bcf86cd799439011', action: 'banner.update',
    entityType: 'banner', entityId: '507f1f77bcf86cd799439012', changedFields: ['sortOrder', 'displayOptions'],
  });
  assert.equal(record.action, 'banner.update');
  assert.deepEqual(record.changedFields, ['sortOrder', 'displayOptions']);
});

test('banner preview visibility preserves existing banners and hidden content', () => {
  const banner = new Banner({ ownerId: '507f1f77bcf86cd799439011', title: 'Doncreati', subtitle: 'Graphic design', price: '$400' });
  for (const field of ['title', 'subtitle', 'price', 'button', 'media']) assert.equal(banner.displayOptions[field], true);
  banner.set('displayOptions.price', false);
  banner.set('displayOptions.button', false);
  assert.equal(banner.validateSync(), undefined);
  const restored = new Banner(banner.toObject());
  assert.equal(restored.displayOptions.price, false);
  assert.equal(restored.displayOptions.button, false);
  assert.equal(restored.displayOptions.title, true);
  assert.equal(restored.price, '$400');
  assert.equal(restored.subtitle, 'Graphic design');
});

test('push audiences include inbox-only accounts but respect general notification preferences', () => {
  assert.equal(isEligibleCommunicationRecipient({ _id: 'user-1' }, 'push'), true);
  assert.equal(isEligibleCommunicationRecipient({ _id: 'user-2', expoPushToken: 'ExpoPushToken[abc]', notificationPreferences: { allowGeneral: false } }, 'push'), false);
  assert.equal(isEligibleCommunicationRecipient({ _id: 'user-3', notificationPreferences: { allowGeneral: true } }, 'push'), true);
});

test('email campaigns fail closed until the Resend sender is configured', () => {
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.EMAIL_FROM;
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
  try {
    assert.throws(() => normalizeCommunicationInput({ channel: 'email', audience: 'all', title: 'News', message: 'Hello' }), { status: 503 });
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = oldFrom;
  }
});

test('communication campaigns have valid platform audit records without storing message content', () => {
  const record = buildAuditLogRecord({ ip: '127.0.0.1', get: () => 'admin-test' }, {
    scope: 'platform',
    actorId: '507f1f77bcf86cd799439011',
    action: 'communication.send_attempt',
    entityType: 'communication_campaign',
    entityId: '507f1f77bcf86cd799439012',
    changedFields: [],
  });
  assert.equal(record.action, 'communication.send_attempt');
  assert.equal(record.entityType, 'communication_campaign');
  assert.deepEqual(record.changedFields, []);
  assert.equal(Object.hasOwn(record, 'message'), false);
});

test('campaign input validates individual recipients and message lengths', () => {
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.EMAIL_FROM;
  process.env.RESEND_API_KEY = 'test-key';
  process.env.EMAIL_FROM = 'GoOn <updates@example.com>';
  try {
    assert.throws(() => normalizeCommunicationInput({ channel: 'email', audience: 'individual', title: 'News', message: 'Hello' }), { status: 400 });
    assert.throws(() => normalizeCommunicationInput({ channel: 'push', audience: 'all', title: 'News', message: 'x'.repeat(5001) }), { status: 400 });
    assert.throws(() => normalizeCommunicationInput({ channel: 'push', audience: 'all', title: 'News', message: 'Hello', mediaUrl: 'https://cdn.example.com/promo.mp4', mediaType: 'none' }), { status: 400 });
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = oldFrom;
  }
});