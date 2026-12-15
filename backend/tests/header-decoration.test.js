const test = require('node:test');
const assert = require('node:assert/strict');
const {
  activeHeaderDecorationFilter,
  getHeaderDecorationStatus,
  normalizeHeaderDecorationPayload,
  serializeHeaderDecoration,
} = require('../services/headerDecorationService');
const { buildAuditLogRecord } = require('../services/auditLogService');

test('header decoration payload fills the header with safe defaults', () => {
  const payload = normalizeHeaderDecorationPayload({
    name: 'Christmas garland',
    imageUrl: 'https://cdn.example.com/noel.gif',
  }, null);
  assert.equal(payload.name, 'Christmas garland');
  assert.equal(payload.mediaType, 'gif');
  assert.equal(payload.displayMode, 'cover');
  assert.equal(payload.fit, 'cover');
  assert.equal(payload.widthPercent, 100);
  assert.equal(payload.heightPercent, 100);
  assert.equal(payload.offsetXPercent, 0);
  assert.equal(payload.offsetYPercent, 0);
  assert.equal(payload.opacity, 1);
  assert.equal(payload.rotateDeg, 0);
  assert.equal(payload.isActive, true);
  assert.equal(payload.startAt, null);
  assert.equal(payload.endAt, null);
});

test('header decoration payload keeps custom size, position and schedule', () => {
  const payload = normalizeHeaderDecorationPayload({
    name: 'Valentine hearts',
    imageUrl: '/uploads/hearts.png',
    mediaType: 'image',
    displayMode: 'custom',
    fit: 'contain',
    widthPercent: 60,
    heightPercent: 120,
    offsetXPercent: 35,
    offsetYPercent: -10,
    opacity: 0.8,
    rotateDeg: 12,
    startAt: '2027-02-01T00:00:00.000Z',
    endAt: '2027-02-15T00:00:00.000Z',
    isActive: false,
    sortOrder: 4,
  }, null);
  assert.equal(payload.displayMode, 'custom');
  assert.equal(payload.fit, 'contain');
  assert.equal(payload.widthPercent, 60);
  assert.equal(payload.heightPercent, 120);
  assert.equal(payload.offsetXPercent, 35);
  assert.equal(payload.offsetYPercent, -10);
  assert.equal(payload.opacity, 0.8);
  assert.equal(payload.rotateDeg, 12);
  assert.equal(payload.startAt.toISOString(), '2027-02-01T00:00:00.000Z');
  assert.equal(payload.endAt.toISOString(), '2027-02-15T00:00:00.000Z');
  assert.equal(payload.isActive, false);
  assert.equal(payload.sortOrder, 4);
});

test('header decoration payload rejects missing media, bad dates and out-of-range values', () => {
  assert.throws(() => normalizeHeaderDecorationPayload({ imageUrl: 'https://cdn.example.com/a.png' }), /nom/);
  assert.throws(() => normalizeHeaderDecorationPayload({ name: 'Noel' }), /image ou un GIF/);
  assert.throws(() => normalizeHeaderDecorationPayload({ name: 'Noel', imageUrl: 'javascript:alert(1)' }), /URL/);
  assert.throws(() => normalizeHeaderDecorationPayload({ name: 'Noel', imageUrl: '/uploads/a.png', widthPercent: 400 }), /largeur/);
  assert.throws(() => normalizeHeaderDecorationPayload({ name: 'Noel', imageUrl: '/uploads/a.png', opacity: 0 }), /opacité/);
  assert.throws(() => normalizeHeaderDecorationPayload({
    name: 'Noel', imageUrl: '/uploads/a.png',
    startAt: '2027-12-26T00:00:00.000Z', endAt: '2027-12-20T00:00:00.000Z',
  }), /date de fin/);
});

test('public filter only keeps active decorations inside their date window', () => {
  const now = new Date('2026-12-15T12:00:00.000Z');
  const filter = activeHeaderDecorationFilter(now);
  assert.equal(filter.isActive, true);
  assert.ok(filter.$and.some((clause) => clause.$or.some((part) => part.startAt?.$lte === now)));
  assert.ok(filter.$and.some((clause) => clause.$or.some((part) => part.endAt?.$gt === now)));
  assert.equal(getHeaderDecorationStatus({ isActive: true, startAt: null, endAt: null }, now), 'active');
  assert.equal(getHeaderDecorationStatus({ isActive: false }, now), 'inactive');
  assert.equal(getHeaderDecorationStatus({ isActive: true, startAt: new Date('2026-12-20T00:00:00.000Z') }, now), 'scheduled');
  assert.equal(getHeaderDecorationStatus({ isActive: true, endAt: new Date('2026-12-10T00:00:00.000Z') }, now), 'expired');
});

test('header decoration serialization is stable and platform audit accepts it', () => {
  const serialized = serializeHeaderDecoration({
    _id: '507f1f77bcf86cd799439011',
    name: 'Snow',
    imageUrl: 'https://cdn.example.com/snow.gif',
    mediaType: 'gif',
    displayMode: 'custom',
    fit: 'stretch',
    widthPercent: 45,
    heightPercent: 80,
    offsetXPercent: -20,
    offsetYPercent: 15,
    opacity: 0.6,
    rotateDeg: -8,
  });
  assert.equal(serialized.mediaType, 'gif');
  assert.equal(serialized.displayMode, 'custom');
  assert.equal(serialized.widthPercent, 45);
  assert.equal(serialized.status, 'active');

  const record = buildAuditLogRecord(
    { ip: '127.0.0.1', get: () => 'admin-test' },
    {
      scope: 'platform',
      actorId: 'admin-user-id',
      action: 'header_decoration.update',
      entityType: 'header_decoration',
      entityId: '507f1f77bcf86cd799439011',
      changedFields: ['widthPercent', 'offsetXPercent', 'unknownField'],
    }
  );
  assert.equal(record.action, 'header_decoration.update');
  assert.equal(record.entityType, 'header_decoration');
  assert.deepEqual(record.changedFields, ['widthPercent', 'offsetXPercent']);
});
