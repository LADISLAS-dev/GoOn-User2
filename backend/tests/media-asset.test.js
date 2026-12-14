const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const MediaAsset = require('../models/MediaAsset');

function validAsset(overrides = {}) {
  const ownerId = new mongoose.Types.ObjectId();
  return new MediaAsset({
    ownerId,
    uploadedBy: ownerId,
    purpose: 'message_attachment',
    visibility: 'private',
    provider: 's3',
    bucket: 'goon-media',
    objectKey: 'quarantine/user-1/asset-1.jpg',
    originalName: 'photo.jpg',
    extension: 'jpg',
    mimeType: 'image/jpeg',
    sizeBytes: 1234,
    status: 'UPLOADING',
    scanStatus: 'PENDING',
    ...overrides,
  });
}

test('MediaAsset accepts a private quarantined upload with separate scan and processing states', async () => {
  const asset = validAsset();
  await assert.doesNotReject(asset.validate());
  assert.equal(asset.status, 'UPLOADING');
  assert.equal(asset.scanStatus, 'PENDING');
  assert.equal(asset.processingStatus, 'PENDING');
});

test('MediaAsset rejects invalid state, provider, and checksum values', async () => {
  await assert.rejects(validAsset({ status: 'PUBLIC' }).validate());
  await assert.rejects(validAsset({ provider: 'filesystem' }).validate());
  await assert.rejects(validAsset({ checksumSha256: 'not-a-sha256' }).validate());
});

test('MediaAsset indexes support owner history, company history, processing, and unique object keys', () => {
  const indexes = MediaAsset.schema.indexes().map(([fields, options]) => ({ fields, options }));
  assert.ok(indexes.some(({ fields }) => fields.ownerId === 1 && fields.createdAt === -1));
  assert.ok(indexes.some(({ fields }) => fields.companyId === 1 && fields.createdAt === -1));
  assert.ok(indexes.some(({ fields }) => fields.status === 1 && fields.scanStatus === 1));
  assert.ok(indexes.some(({ fields, options }) => fields.provider === 1 && fields.bucket === 1 && fields.objectKey === 1 && options.unique));
});
