const path = require('path');
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');
const { DeleteObjectCommand, HeadObjectCommand, S3Client } = require('@aws-sdk/client-s3');
const { createPresignedPost } = require('@aws-sdk/s3-presigned-post');
const { SendMessageCommand, SQSClient } = require('@aws-sdk/client-sqs');
const MediaAsset = require('../models/MediaAsset');
const User = require('../models/User');
const { resolveCompanyAccess } = require('./rbacService');

const IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/heic']);
const VIDEO_MIME_TYPES = new Set(['video/mp4', 'video/quicktime']);
const EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/heic': 'heic',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
};
const PURPOSE_RULES = {
  avatar: { visibility: 'public', companyPermission: null, allowVideo: false },
  company_logo: { visibility: 'public', companyPermission: 'modules:manage', allowVideo: false },
  company_media: { visibility: 'public', companyPermission: 'events:manage', allowVideo: true },
  marketplace_listing: { visibility: 'public', companyPermission: 'marketplace:manage', allowVideo: false },
  product: { visibility: 'public', companyPermission: 'products:create', allowVideo: false },
  banner: { visibility: 'public', companyPermission: 'promotions:manage', allowVideo: true },
};
const IMAGE_SIZE_LIMIT = 10 * 1024 * 1024;
const VIDEO_SIZE_LIMIT = 50 * 1024 * 1024;

let s3Client;
let sqsClient;

function createServiceError(message, status = 400, code = 'MEDIA_UPLOAD_INVALID') {
  return Object.assign(new Error(message), { status, code });
}

function validateUploadMetadata({ purpose, originalName, mimeType, sizeBytes }) {
  const rule = PURPOSE_RULES[String(purpose || '')];
  if (!rule) throw createServiceError('Type de média non autorisé.');

  const normalizedMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const isImage = IMAGE_MIME_TYPES.has(normalizedMime);
  const isVideo = rule.allowVideo && VIDEO_MIME_TYPES.has(normalizedMime);
  if (!isImage && !isVideo) throw createServiceError('Format de média non autorisé.');

  const maxBytes = isVideo ? VIDEO_SIZE_LIMIT : IMAGE_SIZE_LIMIT;
  const parsedSize = Number(sizeBytes);
  if (!Number.isSafeInteger(parsedSize) || parsedSize < 1 || parsedSize > maxBytes) {
    throw createServiceError(`La taille du fichier doit être comprise entre 1 octet et ${maxBytes} octets.`);
  }

  const safeName = path.basename(String(originalName || '').replace(/[\u0000-\u001f]/g, '')).slice(0, 240);
  if (!safeName || safeName === '.' || safeName === '..') throw createServiceError('Nom de fichier invalide.');

  return { purpose, rule, mimeType: normalizedMime, sizeBytes: parsedSize, originalName: safeName, extension: EXTENSIONS[normalizedMime] };
}

function getMediaConfig() {
  const config = {
    region: String(process.env.AWS_REGION || '').trim(),
    bucket: String(process.env.AWS_S3_BUCKET || '').trim(),
    queueUrl: String(process.env.MEDIA_PROCESSING_QUEUE_URL || '').trim(),
  };
  if (!isMediaPipelineEnabled()) {
    throw createServiceError('Le pipeline S3 média n’est pas configuré.', 503, 'MEDIA_PIPELINE_NOT_CONFIGURED');
  }
  return config;
}

function isMediaPipelineEnabled(env = process.env) {
  return env.MEDIA_PIPELINE_ENABLED === 'true'
    && env.MEDIA_STORAGE_PROVIDER === 's3'
    && Boolean(env.AWS_REGION && env.AWS_S3_BUCKET && env.MEDIA_PROCESSING_QUEUE_URL)
    && Boolean(env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY)
    && Boolean(env.IMAGEKIT_URL_ENDPOINT && env.AWS_CLOUDFRONT_DOMAIN);
}

function getS3Client(region) {
  if (!s3Client) s3Client = new S3Client({ region });
  return s3Client;
}

function getSqsClient(region) {
  if (!sqsClient) sqsClient = new SQSClient({ region });
  return sqsClient;
}

function buildPublicDeliveryUrl(asset, { width = 800, quality = 80 } = {}, env = process.env) {
  if (asset.status !== 'READY' || asset.visibility !== 'public' || !String(asset.objectKey || '').startsWith('public/')) {
    throw createServiceError('Média public non disponible.', 404, 'MEDIA_NOT_FOUND');
  }

  const objectPath = asset.objectKey.split('/').map(encodeURIComponent).join('/');
  if (asset.mimeType.startsWith('image/')) {
    const endpoint = String(env.IMAGEKIT_URL_ENDPOINT || '').trim().replace(/\/+$/, '');
    if (!endpoint || !endpoint.startsWith('https://')) {
      throw createServiceError('ImageKit n’est pas configuré.', 503, 'IMAGE_DELIVERY_NOT_CONFIGURED');
    }
    const safeWidth = Math.max(64, Math.min(2048, Math.round(Number(width) || 800)));
    const safeQuality = Math.max(40, Math.min(90, Math.round(Number(quality) || 80)));
    return `${endpoint}/${objectPath}?tr=w-${safeWidth},q-${safeQuality},f-auto`;
  }

  const rawDomain = String(env.AWS_CLOUDFRONT_DOMAIN || '').trim();
  const domain = rawDomain.startsWith('https://') ? rawDomain : `https://${rawDomain}`;
  let parsedDomain;
  try { parsedDomain = new URL(domain); } catch (_) {
    throw createServiceError('CloudFront n’est pas configuré.', 503, 'VIDEO_DELIVERY_NOT_CONFIGURED');
  }
  if (parsedDomain.protocol !== 'https:' || !parsedDomain.hostname) {
    throw createServiceError('CloudFront n’est pas configuré en HTTPS.', 503, 'VIDEO_DELIVERY_NOT_CONFIGURED');
  }
  return `${parsedDomain.origin}/${objectPath}`;
}

async function getPublicDelivery({ assetId, width, quality, env = process.env }) {
  if (!mongoose.Types.ObjectId.isValid(assetId)) throw createServiceError('Identifiant média invalide.');
  const asset = await MediaAsset.findOne({ _id: assetId, visibility: 'public', status: 'READY' })
    .select('objectKey mimeType status visibility width height durationSeconds')
    .lean();
  if (!asset) throw createServiceError('Média public introuvable.', 404, 'MEDIA_NOT_FOUND');
  return {
    url: buildPublicDeliveryUrl(asset, { width, quality }, env),
    mimeType: asset.mimeType,
    width: asset.width || null,
    height: asset.height || null,
    durationSeconds: asset.durationSeconds || null,
  };
}

async function createUploadIntent({ firebaseUid, companyId, purpose, originalName, mimeType, sizeBytes }) {
  const metadata = validateUploadMetadata({ purpose, originalName, mimeType, sizeBytes });
  const config = getMediaConfig();
  const user = await User.findOne({ firebaseUid }).select('_id');
  if (!user) throw createServiceError('Utilisateur authentifié introuvable.', 401, 'MEDIA_USER_NOT_FOUND');

  let resolvedCompanyId = null;
  let ownerId = user._id;
  if (metadata.rule.companyPermission) {
    if (!mongoose.Types.ObjectId.isValid(companyId)) throw createServiceError('Identifiant d’entreprise invalide.');
    const access = await resolveCompanyAccess({ firebaseUid, companyId, permission: metadata.rule.companyPermission });
    if (access.error) throw createServiceError(access.error.message, access.error.status, 'MEDIA_COMPANY_ACCESS_DENIED');
    resolvedCompanyId = access.company._id;
    ownerId = access.company.ownerId;
  } else if (companyId) {
    throw createServiceError('Un avatar personnel ne peut pas être associé à une entreprise.');
  }

  const assetId = new mongoose.Types.ObjectId();
  const objectKey = `quarantine/${ownerId}/${assetId}/${randomUUID()}.${metadata.extension}`;
  const asset = await MediaAsset.create({
    _id: assetId,
    ownerId,
    companyId: resolvedCompanyId,
    uploadedBy: user._id,
    purpose: metadata.purpose,
    visibility: metadata.rule.visibility,
    provider: 's3',
    bucket: config.bucket,
    objectKey,
    originalName: metadata.originalName,
    extension: metadata.extension,
    mimeType: metadata.mimeType,
    sizeBytes: metadata.sizeBytes,
    status: 'UPLOADING',
    scanStatus: 'PENDING',
    processingStatus: 'PENDING',
  });

  try {
    const post = await createPresignedPost(getS3Client(config.region), {
      Bucket: config.bucket,
      Key: objectKey,
      Expires: 300,
      Fields: {
        'Content-Type': metadata.mimeType,
        'x-amz-server-side-encryption': 'AES256',
        'x-amz-meta-media-asset-id': String(asset._id),
      },
      Conditions: [
        { 'Content-Type': metadata.mimeType },
        { 'x-amz-server-side-encryption': 'AES256' },
        { 'x-amz-meta-media-asset-id': String(asset._id) },
        ['content-length-range', metadata.sizeBytes, metadata.sizeBytes],
      ],
    });
    return { assetId: String(asset._id), uploadUrl: post.url, fields: post.fields, expiresIn: 300 };
  } catch (error) {
    await MediaAsset.deleteOne({ _id: asset._id });
    throw createServiceError('Impossible de préparer l’upload sécurisé.', 503, 'MEDIA_PRESIGN_FAILED');
  }
}

async function completeUpload({ firebaseUid, assetId }) {
  const config = getMediaConfig();
  if (!mongoose.Types.ObjectId.isValid(assetId)) throw createServiceError('Identifiant média invalide.');
  const user = await User.findOne({ firebaseUid }).select('_id');
  if (!user) throw createServiceError('Utilisateur authentifié introuvable.', 401, 'MEDIA_USER_NOT_FOUND');
  const asset = await MediaAsset.findOne({ _id: assetId, uploadedBy: user._id, provider: 's3' });
  if (!asset) throw createServiceError('Média introuvable.', 404, 'MEDIA_NOT_FOUND');
  if (['PROCESSING', 'READY'].includes(asset.status) || (asset.status === 'UPLOADED' && asset.processingQueuedAt)) {
    return { assetId: String(asset._id), status: asset.status, scanStatus: asset.scanStatus };
  }
  if (!['UPLOADING', 'UPLOADED'].includes(asset.status)) {
    throw createServiceError('Cet upload ne peut plus être finalisé.', 409, 'MEDIA_STATE_CONFLICT');
  }

  const s3 = getS3Client(config.region);
  let head;
  try {
    head = await s3.send(new HeadObjectCommand({ Bucket: asset.bucket, Key: asset.objectKey }));
  } catch (error) {
    const notFound = error?.name === 'NotFound' || error?.$metadata?.httpStatusCode === 404;
    if (notFound) throw createServiceError('Le fichier n’a pas encore été reçu par le stockage.', 409, 'MEDIA_UPLOAD_NOT_FOUND');
    throw createServiceError('Impossible de vérifier le fichier dans le stockage.', 503, 'MEDIA_STORAGE_UNAVAILABLE');
  }
  const actualSize = Number(head.ContentLength || 0);
  const actualMime = String(head.ContentType || '').toLowerCase();
  const assetMetadataId = String(head.Metadata?.['media-asset-id'] || '');
  if (actualSize !== asset.sizeBytes || actualMime !== asset.mimeType || assetMetadataId !== String(asset._id)) {
    asset.status = 'FAILED';
    asset.failureCode = 'UPLOADED_OBJECT_MISMATCH';
    await asset.save();
    await s3.send(new DeleteObjectCommand({ Bucket: asset.bucket, Key: asset.objectKey })).catch(() => {});
    throw createServiceError('Le fichier envoyé ne correspond pas aux métadonnées validées.', 400, 'MEDIA_UPLOAD_MISMATCH');
  }

  asset.status = 'UPLOADED';
  asset.uploadedAt = new Date();
  await asset.save();

  const queueUrl = config.queueUrl;
  const fifo = queueUrl.endsWith('.fifo');
  let queueResponse;
  try {
    queueResponse = await getSqsClient(config.region).send(new SendMessageCommand({
      QueueUrl: queueUrl,
      MessageBody: JSON.stringify({ type: 'MEDIA_ASSET_UPLOADED', mediaAssetId: String(asset._id) }),
      ...(fifo ? { MessageGroupId: String(asset.ownerId), MessageDeduplicationId: String(asset._id) } : {}),
    }));
  } catch (_) {
    throw createServiceError('Le fichier est reçu, mais le traitement média est temporairement indisponible. Réessayez la confirmation.', 503, 'MEDIA_QUEUE_UNAVAILABLE');
  }
  asset.processingQueuedAt = new Date();
  await asset.save();

  return {
    assetId: String(asset._id),
    status: asset.status,
    scanStatus: asset.scanStatus,
    processingJobId: queueResponse.MessageId || String(asset._id),
  };
}

async function getUploadStatus({ firebaseUid, assetId }) {
  if (!mongoose.Types.ObjectId.isValid(assetId)) throw createServiceError('Identifiant média invalide.');
  const user = await User.findOne({ firebaseUid }).select('_id');
  if (!user) throw createServiceError('Utilisateur authentifié introuvable.', 401, 'MEDIA_USER_NOT_FOUND');
  const asset = await MediaAsset.findOne({ _id: assetId, uploadedBy: user._id })
    .select('_id purpose visibility status scanStatus processingStatus failureCode createdAt uploadedAt readyAt')
    .lean();
  if (!asset) throw createServiceError('Média introuvable.', 404, 'MEDIA_NOT_FOUND');
  return asset;
}

module.exports = {
  buildPublicDeliveryUrl,
  completeUpload,
  createUploadIntent,
  getMediaConfig,
  getPublicDelivery,
  getUploadStatus,
  isMediaPipelineEnabled,
  validateUploadMetadata,
};