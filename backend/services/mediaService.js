const legacyStorage = require('./mediaStorage');
const s3UploadPipeline = require('./mediaUploadService');

module.exports = {
  get createPrivateDocumentDownloadUrl() { return legacyStorage.createPrivateDocumentDownloadUrl; },
  get isCloudinaryConfigured() { return legacyStorage.isCloudinaryConfigured; },
  get removePrivateDocument() { return legacyStorage.removePrivateDocument; },
  get storePrivateDocument() { return legacyStorage.storePrivateDocument; },
  get storeUploadedFile() { return legacyStorage.storeUploadedFile; },
  ...s3UploadPipeline,
};