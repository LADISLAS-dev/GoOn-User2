const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const { completeUpload, createUploadIntent, getPublicDelivery, getUploadStatus, isMediaPipelineEnabled } = require('../services/mediaService');

const router = express.Router();

router.get('/config', (_req, res) => {
  return res.json({ success: true, data: { s3UploadEnabled: isMediaPipelineEnabled() } });
});

function sendMediaError(res, error) {
  const knownStatus = Number.isInteger(error?.status);
  return res.status(knownStatus ? error.status : 500).json({
    error: knownStatus ? error.message : 'Le service média est temporairement indisponible.',
    ...(error?.code ? { code: error.code } : {}),
  });
}

router.post('/upload-intents', authMiddleware, async (req, res) => {
  try {
    const data = await createUploadIntent({
      firebaseUid: req.user.uid,
      companyId: req.body?.companyId,
      purpose: req.body?.purpose,
      originalName: req.body?.originalName,
      mimeType: req.body?.mimeType,
      sizeBytes: req.body?.sizeBytes,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return sendMediaError(res, error);
  }
});

router.post('/:assetId/complete', authMiddleware, async (req, res) => {
  try {
    const data = await completeUpload({ firebaseUid: req.user.uid, assetId: req.params.assetId });
    return res.json({ success: true, data });
  } catch (error) {
    return sendMediaError(res, error);
  }
});

router.get('/:assetId/delivery', async (req, res) => {
  try {
    const data = await getPublicDelivery({
      assetId: req.params.assetId,
      width: req.query.width,
      quality: req.query.quality,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendMediaError(res, error);
  }
});

router.get('/:assetId', authMiddleware, async (req, res) => {
  try {
    const data = await getUploadStatus({ firebaseUid: req.user.uid, assetId: req.params.assetId });
    return res.json({ success: true, data });
  } catch (error) {
    return sendMediaError(res, error);
  }
});

module.exports = router;