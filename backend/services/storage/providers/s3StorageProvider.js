const { createS3CompatibleProvider } = require('./s3CompatibleClient');

// Real AWS S3 provider (Signature V4, private bucket, presigned URLs, server-side encryption).
function createS3StorageProvider(options = {}) {
  const env = options.env && typeof options.env === 'object' ? options.env : process.env;
  const bucket = String(options.bucket || env.AWS_BUCKET || env.AWS_S3_BUCKET || '').trim();
  const region = String(options.region || env.AWS_REGION || 'us-east-1').trim();
  return createS3CompatibleProvider({
    name: 's3',
    env,
    bucket,
    region,
    accessKeyId: options.accessKeyId || env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: options.secretAccessKey || env.AWS_SECRET_ACCESS_KEY || '',
    endpoint: options.endpoint || env.AWS_S3_ENDPOINT || '',
    forcePathStyle: options.forcePathStyle ?? false,
    serverSideEncryption: options.serverSideEncryption ?? 'AES256',
    fetch: options.fetch,
    now: options.now,
  });
}

module.exports = {
  createS3StorageProvider,
};
