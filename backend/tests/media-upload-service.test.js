const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPublicDeliveryUrl, getMediaConfig, isMediaPipelineEnabled, validateUploadMetadata } = require('../services/mediaUploadService');

test('upload intent accepts supported public images and returns a sanitized name', () => {
  const result = validateUploadMetadata({
    purpose: 'avatar',
    originalName: '../../portrait.jpg',
    mimeType: 'image/jpeg',
    sizeBytes: 1200,
  });
  assert.equal(result.originalName, 'portrait.jpg');
  assert.equal(result.extension, 'jpg');
  assert.equal(result.rule.visibility, 'public');
});

test('upload intent accepts video only for video-enabled purposes and respects its cap', () => {
  const result = validateUploadMetadata({
    purpose: 'company_media',
    originalName: 'clip.mov',
    mimeType: 'video/quicktime',
    sizeBytes: 50 * 1024 * 1024,
  });
  assert.equal(result.extension, 'mov');
  assert.throws(() => validateUploadMetadata({
    purpose: 'product', originalName: 'clip.mp4', mimeType: 'video/mp4', sizeBytes: 10,
  }), { code: 'MEDIA_UPLOAD_INVALID' });
  assert.throws(() => validateUploadMetadata({
    purpose: 'company_media', originalName: 'large.mp4', mimeType: 'video/mp4', sizeBytes: 50 * 1024 * 1024 + 1,
  }), { code: 'MEDIA_UPLOAD_INVALID' });
});

test('upload intent rejects executable content, invalid size, and path/control-character names', () => {
  for (const input of [
    { purpose: 'avatar', originalName: 'x.svg', mimeType: 'image/svg+xml', sizeBytes: 10 },
    { purpose: 'avatar', originalName: 'x.jpg', mimeType: 'image/jpeg', sizeBytes: 0 },
    { purpose: 'avatar', originalName: '../\u0000', mimeType: 'image/jpeg', sizeBytes: 10 },
    { purpose: 'unsupported', originalName: 'x.jpg', mimeType: 'image/jpeg', sizeBytes: 10 },
  ]) {
    assert.throws(() => validateUploadMetadata(input), { code: 'MEDIA_UPLOAD_INVALID' });
  }
});

test('public images use bounded ImageKit transforms and never expose quarantine keys', () => {
  const asset = { status: 'READY', visibility: 'public', mimeType: 'image/jpeg', objectKey: 'public/user-1/asset-1/original.jpg' };
  const url = buildPublicDeliveryUrl(asset, { width: 9000, quality: 1 }, { IMAGEKIT_URL_ENDPOINT: 'https://ik.imagekit.io/goon' });
  assert.equal(url, 'https://ik.imagekit.io/goon/public/user-1/asset-1/original.jpg?tr=w-2048,q-40,f-auto');
  assert.throws(() => buildPublicDeliveryUrl({ ...asset, status: 'PROCESSING' }, {}, { IMAGEKIT_URL_ENDPOINT: 'https://ik.imagekit.io/goon' }), { code: 'MEDIA_NOT_FOUND' });
  assert.throws(() => buildPublicDeliveryUrl({ ...asset, objectKey: 'quarantine/user-1/asset-1/original.jpg' }, {}, { IMAGEKIT_URL_ENDPOINT: 'https://ik.imagekit.io/goon' }), { code: 'MEDIA_NOT_FOUND' });
});

test('public videos use HTTPS CloudFront delivery', () => {
  const asset = { status: 'READY', visibility: 'public', mimeType: 'video/mp4', objectKey: 'public/user-1/asset-1/video.mp4' };
  assert.equal(buildPublicDeliveryUrl(asset, {}, { AWS_CLOUDFRONT_DOMAIN: 'media.goonapp.com' }), 'https://media.goonapp.com/public/user-1/asset-1/video.mp4');
  assert.throws(() => buildPublicDeliveryUrl(asset, {}, {}), { code: 'VIDEO_DELIVERY_NOT_CONFIGURED' });
});

test('S3 upload pipeline fails closed until provider, bucket, region, and queue are configured', () => {
  const keys = ['MEDIA_PIPELINE_ENABLED', 'MEDIA_STORAGE_PROVIDER', 'AWS_REGION', 'AWS_S3_BUCKET', 'MEDIA_PROCESSING_QUEUE_URL', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'IMAGEKIT_URL_ENDPOINT', 'AWS_CLOUDFRONT_DOMAIN'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    keys.forEach((key) => { delete process.env[key]; });
    assert.throws(getMediaConfig, { status: 503, code: 'MEDIA_PIPELINE_NOT_CONFIGURED' });
    process.env.MEDIA_STORAGE_PROVIDER = 's3';
    process.env.AWS_REGION = 'us-east-1';
    process.env.AWS_S3_BUCKET = 'goon-media-test';
    process.env.MEDIA_PIPELINE_ENABLED = 'true';
    process.env.AWS_ACCESS_KEY_ID = 'test-key';
    process.env.AWS_SECRET_ACCESS_KEY = 'test-secret';
    process.env.IMAGEKIT_URL_ENDPOINT = 'https://ik.imagekit.io/goon';
    process.env.AWS_CLOUDFRONT_DOMAIN = 'media.goonapp.com';
    assert.throws(getMediaConfig, { status: 503, code: 'MEDIA_PIPELINE_NOT_CONFIGURED' });
  } finally {
    keys.forEach((key) => {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    });
  }
});

test('public media config reports enabled only when the complete S3 pipeline is explicitly switched on', () => {
  const ready = {
    MEDIA_PIPELINE_ENABLED: 'true',
    MEDIA_STORAGE_PROVIDER: 's3',
    AWS_REGION: 'us-east-1',
    AWS_S3_BUCKET: 'goon-media-test',
    MEDIA_PROCESSING_QUEUE_URL: 'https://sqs.us-east-1.amazonaws.com/123/media',
    AWS_ACCESS_KEY_ID: 'test-key',
    AWS_SECRET_ACCESS_KEY: 'test-secret',
    IMAGEKIT_URL_ENDPOINT: 'https://ik.imagekit.io/goon',
    AWS_CLOUDFRONT_DOMAIN: 'media.goonapp.com',
  };
  assert.equal(isMediaPipelineEnabled(ready), true);
  assert.equal(isMediaPipelineEnabled({ ...ready, MEDIA_PIPELINE_ENABLED: 'false' }), false);
  assert.equal(isMediaPipelineEnabled({ ...ready, MEDIA_PROCESSING_QUEUE_URL: '' }), false);
});