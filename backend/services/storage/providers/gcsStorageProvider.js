const { disabledProvider } = require('./providerUtils');

// Prepared for Google Cloud Storage (plug in during Phase 2).
function createGcsStorageProvider(options = {}) {
  const env = options.env && typeof options.env === 'object' ? options.env : process.env;
  const bucket = String(options.bucket || env.GCS_BUCKET || '').trim();
  const provider = disabledProvider('gcs');
  provider.bucket = bucket;
  provider.isConfigured = () => Boolean(bucket && env.GCS_PROJECT_ID && env.GCS_CLIENT_EMAIL);
  return provider;
}

module.exports = {
  createGcsStorageProvider,
};
