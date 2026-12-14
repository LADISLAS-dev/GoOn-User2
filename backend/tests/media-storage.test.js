const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { storeUploadedFile } = require('../services/mediaStorage');

async function createTempUpload() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'goon-media-storage-'));
  const filePath = path.join(directory, 'upload.jpg');
  await fs.writeFile(filePath, 'test-media');
  return { directory, file: { path: filePath } };
}

test('production upload fails closed and removes the temp file when Cloudinary is not configured', async () => {
  const previous = {
    nodeEnv: process.env.NODE_ENV,
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    cloudKey: process.env.CLOUDINARY_API_KEY,
    cloudSecret: process.env.CLOUDINARY_API_SECRET,
  };
  const { directory, file } = await createTempUpload();
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;
    await assert.rejects(storeUploadedFile(file), { status: 503, code: 'PUBLIC_MEDIA_STORAGE_NOT_CONFIGURED' });
    await assert.rejects(fs.stat(file.path), { code: 'ENOENT' });
  } finally {
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous.nodeEnv;
    if (previous.cloudName === undefined) delete process.env.CLOUDINARY_CLOUD_NAME; else process.env.CLOUDINARY_CLOUD_NAME = previous.cloudName;
    if (previous.cloudKey === undefined) delete process.env.CLOUDINARY_API_KEY; else process.env.CLOUDINARY_API_KEY = previous.cloudKey;
    if (previous.cloudSecret === undefined) delete process.env.CLOUDINARY_API_SECRET; else process.env.CLOUDINARY_API_SECRET = previous.cloudSecret;
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('development upload keeps the existing local-file fallback', async () => {
  const previous = {
    nodeEnv: process.env.NODE_ENV,
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    cloudKey: process.env.CLOUDINARY_API_KEY,
    cloudSecret: process.env.CLOUDINARY_API_SECRET,
  };
  const { directory, file } = await createTempUpload();
  try {
    process.env.NODE_ENV = 'development';
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;
    assert.equal(await storeUploadedFile(file), '/uploads/upload.jpg');
    await fs.access(file.path);
  } finally {
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous.nodeEnv;
    if (previous.cloudName === undefined) delete process.env.CLOUDINARY_CLOUD_NAME; else process.env.CLOUDINARY_CLOUD_NAME = previous.cloudName;
    if (previous.cloudKey === undefined) delete process.env.CLOUDINARY_API_KEY; else process.env.CLOUDINARY_API_KEY = previous.cloudKey;
    if (previous.cloudSecret === undefined) delete process.env.CLOUDINARY_API_SECRET; else process.env.CLOUDINARY_API_SECRET = previous.cloudSecret;
    await fs.rm(directory, { recursive: true, force: true });
  }
});