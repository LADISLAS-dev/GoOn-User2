require('dotenv').config();
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const mongoose = require('mongoose');
const {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} = require('@aws-sdk/client-s3');
const { DeleteMessageCommand, ReceiveMessageCommand, SQSClient } = require('@aws-sdk/client-sqs');
const connectDB = require('../config/database');
const MediaAsset = require('../models/MediaAsset');
const { isMediaPipelineEnabled } = require('../services/mediaUploadService');

const region = String(process.env.AWS_REGION || '').trim();
const bucket = String(process.env.AWS_S3_BUCKET || '').trim();
const queueUrl = String(process.env.MEDIA_PROCESSING_QUEUE_URL || '').trim();
const pollWaitSeconds = 20;
const visibilityTimeoutSeconds = 900;
const s3 = new S3Client({ region });
const sqs = new SQSClient({ region });
let stopping = false;

function runCommand(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) return resolve({ stdout, stderr });
      const error = new Error(`${command} exited with code ${code}: ${stderr.slice(-2000)}`);
      error.exitCode = code;
      reject(error);
    });
  });
}

async function downloadToPath(objectKey, filePath) {
  const response = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: objectKey }));
  if (!response.Body) throw new Error('S3 returned an empty media object.');
  await pipeline(response.Body, fs.createWriteStream(filePath, { flags: 'wx' }));
}

async function uploadFile(filePath, objectKey, contentType, mediaAssetId) {
  const stat = await fs.promises.stat(filePath);
  await s3.send(new PutObjectCommand({
    Bucket: bucket,
    Key: objectKey,
    Body: fs.createReadStream(filePath),
    ContentLength: stat.size,
    ContentType: contentType,
    ServerSideEncryption: 'AES256',
    Metadata: { 'media-asset-id': mediaAssetId },
  }));
  return stat.size;
}

function copySource(objectKey) {
  return `${bucket}/${objectKey.split('/').map(encodeURIComponent).join('/')}`;
}

async function promoteOriginal(asset) {
  const objectKey = `public/${asset.ownerId}/${asset._id}/original.${asset.extension}`;
  await s3.send(new CopyObjectCommand({
    Bucket: bucket,
    Key: objectKey,
    CopySource: copySource(asset.objectKey),
    ContentType: asset.mimeType,
    MetadataDirective: 'REPLACE',
    Metadata: { 'media-asset-id': String(asset._id) },
    ServerSideEncryption: 'AES256',
  }));
  return { objectKey, sizeBytes: asset.sizeBytes };
}

async function processImage(asset, localPath, actualType) {
  const promoted = await promoteOriginal(asset);
  asset.objectKey = promoted.objectKey;
  asset.mimeType = actualType;
}

async function processVideo(asset, localPath, quarantineKey) {
  const originalMimeType = asset.mimeType;
  const workDir = path.dirname(localPath);
  const outputPath = path.join(workDir, 'optimized.mp4');
  const thumbnailPath = path.join(workDir, 'thumbnail.jpg');
  await runCommand('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', localPath,
    '-vf', 'scale=w=min(1280\\,iw):h=-2', '-c:v', 'libx264', '-preset', 'veryfast',
    '-crf', '27', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outputPath,
  ]);
  await runCommand('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-ss', '00:00:00', '-i', localPath,
    '-frames:v', '1', '-vf', 'scale=w=min(640\\,iw):h=-2', thumbnailPath,
  ]);

  const durationResult = await runCommand('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', localPath,
  ]);
  const duration = Number(durationResult.stdout.trim());
  if (Number.isFinite(duration) && duration >= 0) asset.durationSeconds = duration;

  const originalKey = `private/${asset.ownerId}/${asset._id}/original.${asset.extension}`;
  const videoKey = `public/${asset.ownerId}/${asset._id}/video.mp4`;
  const thumbnailKey = `public/${asset.ownerId}/${asset._id}/thumbnail.jpg`;
  const originalSizeBytes = await uploadFile(localPath, originalKey, asset.mimeType, String(asset._id));
  const videoSizeBytes = await uploadFile(outputPath, videoKey, 'video/mp4', String(asset._id));
  const thumbnailSizeBytes = await uploadFile(thumbnailPath, thumbnailKey, 'image/jpeg', String(asset._id));

  asset.sourceObjectKey = originalKey;
  asset.objectKey = videoKey;
  asset.mimeType = 'video/mp4';
  asset.variants = [
    { name: 'original', bucket, objectKey: originalKey, mimeType: originalMimeType, sizeBytes: originalSizeBytes },
    { name: 'thumbnail', bucket, objectKey: thumbnailKey, mimeType: 'image/jpeg', sizeBytes: thumbnailSizeBytes },
  ];
  asset.sizeBytes = videoSizeBytes;
}

async function processAsset(mediaAssetId) {
  const asset = await MediaAsset.findById(mediaAssetId);
  if (!asset || ['READY', 'FAILED', 'DELETED'].includes(asset.status)) return;
  if (asset.provider !== 's3' || !['UPLOADED', 'SCANNING', 'PROCESSING'].includes(asset.status)) return;
  if (asset.visibility !== 'public') throw new Error('Private media processing is not enabled in this worker version.');
  const quarantineKey = asset.objectKey;

  asset.status = 'SCANNING';
  asset.scanStatus = 'PENDING';
  asset.failureCode = '';
  await asset.save();

  const workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'goon-media-'));
  const localPath = path.join(workDir, `upload.${asset.extension}`);
  try {
    await downloadToPath(asset.objectKey, localPath);
    const { fileTypeFromFile } = await import('file-type');
    const detectedType = await fileTypeFromFile(localPath);
    if (!detectedType || detectedType.mime !== asset.mimeType) {
      asset.status = 'FAILED';
      asset.scanStatus = 'ERROR';
      asset.failureCode = 'CONTENT_TYPE_MISMATCH';
      await asset.save();
      return;
    }

    try {
      await runCommand('clamscan', ['--no-summary', '--infected', localPath]);
    } catch (scanError) {
      if (scanError.exitCode === 1) {
        asset.status = 'FAILED';
        asset.scanStatus = 'INFECTED';
        asset.failureCode = 'VIRUS_DETECTED';
        await asset.save();
        return;
      }
      throw scanError;
    }

    asset.scanStatus = 'CLEAN';
    asset.status = 'PROCESSING';
    asset.processingStatus = 'PROCESSING';
    await asset.save();

    if (asset.mimeType.startsWith('video/')) await processVideo(asset, localPath, quarantineKey);
    else await processImage(asset, localPath, detectedType.mime);

    asset.status = 'READY';
    asset.processingStatus = 'COMPLETE';
    asset.readyAt = new Date();
    asset.failureCode = '';
    await asset.save();
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: quarantineKey })).catch(() => {});
  } catch (error) {
    asset.status = 'PROCESSING';
    asset.processingStatus = 'ERROR';
    asset.scanStatus = asset.scanStatus === 'PENDING' ? 'ERROR' : asset.scanStatus;
    asset.failureCode = String(error?.code || error?.exitCode || 'MEDIA_WORKER_RETRY').slice(0, 100);
    await asset.save();
    throw error;
  } finally {
    await fs.promises.rm(workDir, { recursive: true, force: true });
  }
}

async function handleMessage(message) {
  const body = JSON.parse(message.Body || '{}');
  if (body.type !== 'MEDIA_ASSET_UPLOADED' || !mongoose.isValidObjectId(body.mediaAssetId)) {
    throw new Error('Invalid media queue message.');
  }
  await processAsset(body.mediaAssetId);
}

async function runWorker() {
  if (!isMediaPipelineEnabled() || !region || !bucket || !queueUrl) {
    throw new Error('Configure MEDIA_PIPELINE_ENABLED, S3, SQS, AWS credentials, ImageKit, and CloudFront before starting the media worker.');
  }
  await connectDB();
  await Promise.all([
    runCommand('clamscan', ['--version']),
    runCommand('ffmpeg', ['-version']),
    runCommand('ffprobe', ['-version']),
  ]);
  console.log('Media worker started.');

  while (!stopping) {
    const response = await sqs.send(new ReceiveMessageCommand({
      QueueUrl: queueUrl,
      MaxNumberOfMessages: 1,
      WaitTimeSeconds: pollWaitSeconds,
      VisibilityTimeout: visibilityTimeoutSeconds,
    }));

    for (const message of response.Messages || []) {
      if (stopping) break;
      try {
        await handleMessage(message);
        await sqs.send(new DeleteMessageCommand({ QueueUrl: queueUrl, ReceiptHandle: message.ReceiptHandle }));
      } catch (error) {
        console.error('Media job failed; SQS will retry it:', error?.message || error);
      }
    }
  }

  await mongoose.disconnect();
}

process.once('SIGINT', () => { stopping = true; });
process.once('SIGTERM', () => { stopping = true; });

runWorker().catch((error) => {
  console.error('Media worker failed to start:', error?.message || error);
  process.exitCode = 1;
});
