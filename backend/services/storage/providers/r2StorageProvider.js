const { createS3CompatibleProvider } = require('./s3CompatibleClient');

// Real Cloudflare R2 provider (S3-compatible API, private bucket, presigned URLs).
// R2 encrypts objects at rest by default; no SSE header is sent.
function createR2StorageProvider(options = {}) {
  const env = options.env && typeof options.env === 'object' ? options.env : process.env;
  const bucket = String(options.bucket || env.R2_BUCKET || '').trim();
  const accountId = String(options.accountId || env.R2_ACCOUNT_ID || '').trim();
  const endpoint = options.endpoint || env.R2_ENDPOINT || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');
  return createS3CompatibleProvider({
    name: 'r2',
    env,
    bucket,
    region: options.region || env.R2_REGION || 'auto',
    accessKeyId: options.accessKeyId || env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: options.secretAccessKey || env.R2_SECRET_ACCESS_KEY || '',
    endpoint,
    forcePathStyle: true,
    serverSideEncryption: false,
    fetch: options.fetch,
    now: options.now,
  });
}

module.exports = {
  createR2StorageProvider,
};
