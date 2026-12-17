const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const User = require('../models/User');
const {
  createLiveKitAccessToken,
  getLiveKitConfig,
  isValidRoomName,
} = require('../services/livekitTokenService');

const router = express.Router();
router.use(authMiddleware);

router.get('/livekit/status', (_req, res) => {
  const { configured } = getLiveKitConfig();
  res.json({ success: true, data: { configured } });
});

router.post('/livekit/token', async (req, res) => {
  try {
    const roomName = String(req.body?.roomName || '').trim();
    const callType = String(req.body?.callType || 'video').trim().toLowerCase();

    if (!isValidRoomName(roomName)) {
      return res.status(400).json({ error: 'Invalid call room.', code: 'LIVEKIT_INVALID_ROOM' });
    }
    if (callType !== 'audio' && callType !== 'video') {
      return res.status(400).json({ error: 'Invalid call type.', code: 'LIVEKIT_INVALID_CALL_TYPE' });
    }
    if (!getLiveKitConfig().configured) {
      return res.status(503).json({
        error: 'LiveKit calls are not configured on the server.',
        code: 'LIVEKIT_NOT_CONFIGURED',
      });
    }

    const user = await User.findOne({ firebaseUid: req.user?.uid })
      .select('name email')
      .lean();
    const identity = String(user?._id || req.user?.uid || '').trim();
    const displayName = String(
      user?.name || req.user?.name || user?.email || req.user?.email || 'GoOn user'
    ).trim();

    const payload = await createLiveKitAccessToken({
      identity,
      name: displayName,
      roomName,
      callType,
    });

    return res.json({ success: true, data: payload });
  } catch (error) {
    const status = error?.status || 500;
    return res.status(status).json({
      error: error?.message || 'Unable to create call token.',
      code: error?.code || 'LIVEKIT_TOKEN_FAILED',
    });
  }
});

module.exports = router;
