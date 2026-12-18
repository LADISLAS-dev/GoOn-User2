const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const User = require('../models/User');
const Company = require('../models/company');
const Message = require('../models/Message');
const CallSession = require('../models/CallSession');
const { notificationEngine } = require('../services/notificationEngine');
const { extractAllPushTokens } = require('../utils/pushTokenSelection');
const {
  createLiveKitAccessToken,
  endLiveKitRoom,
  getLiveKitConfig,
  isValidRoomName,
  roomNameFromUrl,
} = require('../services/livekitTokenService');

const router = express.Router();
router.use(authMiddleware);

const CALL_URL_PATTERN = /^https:\/\/(?:framatalk\.org|meet\.ffmuc\.net|meet\.systemli\.org)\/goon-[a-f0-9]{1,24}-[a-z0-9]{8}$/;
const RINGING_WINDOW_MS = 60 * 1000;

function serializeSession(session, extra = {}) {
  if (!session) return null;
  const plain = typeof session.toObject === 'function' ? session.toObject() : session;
  return {
    id: String(plain._id || plain.id || ''),
    companyId: String(plain.companyId || ''),
    callerId: String(plain.callerId || ''),
    receiverId: String(plain.receiverId || ''),
    callType: plain.callType === 'audio' ? 'audio' : 'video',
    roomUrl: plain.roomUrl || '',
    status: plain.status || 'ringing',
    messageId: plain.messageId ? String(plain.messageId) : '',
    invitedUserIds: (plain.invitedUserIds || []).map((id) => String(id)),
    createdAt: plain.createdAt || null,
    acceptedAt: plain.acceptedAt || null,
    declinedAt: plain.declinedAt || null,
    endedAt: plain.endedAt || null,
    ...extra,
  };
}

async function getCurrentMongoUser(req) {
  if (!req.user?.uid) return null;
  return User.findOne({ firebaseUid: req.user.uid });
}

function isParticipant(session, userId) {
  const id = String(userId || '');
  return String(session?.callerId || '') === id
    || String(session?.receiverId || '') === id
    || (session?.invitedUserIds || []).some((invitedId) => String(invitedId) === id);
}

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

// Start a one-to-one call: creates the chat call card, the ringing session and the push notification.
router.post('/sessions', async (req, res) => {
  try {
    const companyId = String(req.body?.companyId || '').trim();
    const receiverId = String(req.body?.receiverId || '').trim();
    const callType = String(req.body?.callType || 'video').trim().toLowerCase() === 'audio' ? 'audio' : 'video';
    const callUrl = String(req.body?.callUrl || '').trim();

    if (!companyId || !receiverId) {
      return res.status(400).json({ error: 'companyId and receiverId are required' });
    }
    if (!CALL_URL_PATTERN.test(callUrl)) {
      return res.status(400).json({ error: 'Invalid call URL' });
    }

    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const company = await Company.findById(companyId);
    if (!company) {
      return res.status(404).json({ error: 'Company not found' });
    }

    const receiver = await User.findById(receiverId);
    if (!receiver) {
      return res.status(404).json({ error: 'Receiver not found' });
    }

    if (String(receiver._id) === String(currentUser._id)) {
      return res.status(400).json({ error: 'Cannot call yourself' });
    }

    const receiverBlockedSender = (receiver.blockedUsers || []).some(
      (id) => String(id) === String(currentUser._id)
    );
    const senderBlockedReceiver = (currentUser.blockedUsers || []).some(
      (id) => String(id) === String(receiver._id)
    );
    if (receiverBlockedSender || senderBlockedReceiver) {
      return res.status(403).json({ error: 'Call blocked: you or the recipient has blocked the other user.' });
    }

    const ownerId = String(company.ownerId || '');
    const pairIncludesOwner = String(currentUser._id) === ownerId || String(receiver._id) === ownerId;
    if (!pairIncludesOwner) {
      return res.status(403).json({ error: 'Forbidden: call participants must include the company owner' });
    }

    const message = await Message.create({
      companyId: String(company._id),
      senderId: String(currentUser._id),
      receiverId: String(receiver._id),
      text: '',
      callUrl,
      callType,
    });

    const session = await CallSession.create({
      companyId: company._id,
      callerId: currentUser._id,
      receiverId: receiver._id,
      callType,
      roomUrl: callUrl,
      status: 'ringing',
      messageId: message._id,
    });

    const isFrench = String(receiver?.language || req.body?.language || 'fr').toLowerCase().startsWith('fr');
    const previewMessage = callType === 'audio'
      ? (isFrench ? 'Appel audio' : 'Audio call')
      : (isFrench ? 'Appel vidéo' : 'Video call');
    const senderTokens = new Set(extractAllPushTokens(currentUser));
    const receiverTokens = extractAllPushTokens(receiver);
    const targetTokens = receiverTokens.filter((token) => !senderTokens.has(token));
    const skipPushReason = targetTokens.length ? '' : receiverTokens.length
      ? 'Receiver tokens match sender tokens (same device/session), push skipped to avoid self-delivery'
      : 'No push tokens found for receiver user';

    try {
      await notificationEngine.notify({
        receiver,
        notification: {
          companyId: company._id,
          senderId: currentUser._id,
          title: currentUser.name,
          message: previewMessage,
          type: callType === 'audio' ? 'audio_call' : 'video_call',
          priority: 'high',
          metadata: {
            meetingUrl: callUrl,
            roomLabel: currentUser.name || 'GoOn',
            callType,
            callSessionId: String(session._id),
          },
          read: false,
          status: 'pending',
          idempotencyKey: `call-session:${session._id}:ringing`,
        },
        data: {
          type: callType === 'audio' ? 'audio_call' : 'video_call',
          companyId: String(company._id),
          senderId: String(currentUser._id),
          senderName: currentUser.name,
          messageId: String(message._id),
          meetingUrl: callUrl,
          roomLabel: currentUser.name || 'GoOn',
          callType,
          callSessionId: String(session._id),
        },
        pushOptions: { tokens: targetTokens },
        legacyDeliveryStatus: true,
        skipPushReason,
      });
    } catch (notifyError) {
      console.warn('Call notification failed:', notifyError?.message || notifyError);
    }

    return res.status(201).json({
      success: true,
      data: { session: serializeSession(session), message },
    });
  } catch (error) {
    return res.status(500).json({ error: error?.message || 'Unable to start the call.' });
  }
});

// Invite one or more GoOn users into an active call room.
router.post('/invite', async (req, res) => {
  try {
    const roomUrl = String(req.body?.roomUrl || '').trim();
    const rawUserIds = Array.isArray(req.body?.userIds) ? req.body.userIds : [req.body?.userId];
    const userIds = [...new Set(rawUserIds.map((value) => String(value || '').trim()).filter(Boolean))].slice(0, 20);

    if (!CALL_URL_PATTERN.test(roomUrl)) {
      return res.status(400).json({ error: 'Invalid call URL' });
    }
    if (!userIds.length) {
      return res.status(400).json({ error: 'userIds are required' });
    }

    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const session = await CallSession.findOne({
      roomUrl,
      status: { $in: ['ringing', 'accepted'] },
    }).sort({ createdAt: -1 });
    if (!session) {
      return res.status(404).json({ error: 'Active call not found' });
    }
    if (!isParticipant(session, currentUser._id)) {
      return res.status(403).json({ error: 'Forbidden: only call participants can invite users' });
    }

    const alreadyInCall = new Set([
      String(session.callerId),
      String(session.receiverId),
      ...(session.invitedUserIds || []).map((id) => String(id)),
    ]);
    const senderTokens = new Set(extractAllPushTokens(currentUser));
    const invited = [];
    const skipped = [];

    for (const userId of userIds) {
      if (alreadyInCall.has(userId)) {
        skipped.push({ userId, reason: 'already_in_call' });
        continue;
      }
      const target = await User.findById(userId);
      if (!target) {
        skipped.push({ userId, reason: 'not_found' });
        continue;
      }
      const targetBlockedSender = (target.blockedUsers || []).some((id) => String(id) === String(currentUser._id));
      const senderBlockedTarget = (currentUser.blockedUsers || []).some((id) => String(id) === String(target._id));
      if (targetBlockedSender || senderBlockedTarget) {
        skipped.push({ userId, reason: 'blocked' });
        continue;
      }
      session.invitedUserIds.push(target._id);
      alreadyInCall.add(String(target._id));
      invited.push(target);
    }

    if (invited.length) {
      await session.save();
      const callType = session.callType === 'audio' ? 'audio' : 'video';
      for (const target of invited) {
        const isFrench = String(target.language || 'fr').toLowerCase().startsWith('fr');
        const previewMessage = callType === 'audio'
          ? (isFrench ? 'Invitation à un appel audio' : 'Audio call invitation')
          : (isFrench ? 'Invitation à un appel vidéo' : 'Video call invitation');
        const allTargetTokens = extractAllPushTokens(target);
        const targetTokens = allTargetTokens.filter((token) => !senderTokens.has(token));
        const skipPushReason = targetTokens.length ? '' : allTargetTokens.length
          ? 'Target tokens match sender tokens (same device/session), push skipped to avoid self-delivery'
          : 'No push tokens found for invited user';
        try {
          await notificationEngine.notify({
            receiver: target,
            notification: {
              companyId: session.companyId,
              senderId: currentUser._id,
              title: currentUser.name || 'GoOn',
              message: previewMessage,
              type: 'call_invite',
              priority: 'high',
              metadata: {
                meetingUrl: roomUrl,
                roomLabel: currentUser.name || 'GoOn',
                callType,
                callSessionId: String(session._id),
                companyId: String(session.companyId),
                callInvite: true,
              },
              read: false,
              status: 'pending',
              idempotencyKey: `call-invite:${session._id}:${target._id}`,
            },
            data: {
              type: 'call_invite',
              companyId: String(session.companyId),
              senderId: String(currentUser._id),
              senderName: currentUser.name,
              meetingUrl: roomUrl,
              roomLabel: currentUser.name || 'GoOn',
              callType,
              callSessionId: String(session._id),
              callInvite: true,
            },
            pushOptions: { tokens: targetTokens },
            legacyDeliveryStatus: true,
            skipPushReason,
          });
        } catch (notifyError) {
          console.warn('Call invite notification failed:', notifyError?.message || notifyError);
        }
      }
    }

    return res.json({
      success: true,
      data: {
        invited: invited.map((target) => ({ id: String(target._id), name: target.name || '' })),
        skipped,
        session: serializeSession(session),
      },
    });
  } catch (error) {
    return res.status(500).json({ error: error?.message || 'Unable to invite users to the call.' });
  }
});

// Polling fallback for devices without push tokens: list ringing calls for the current user.
router.get('/sessions/incoming', async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }
    const since = new Date(Date.now() - RINGING_WINDOW_MS);
    const sessions = await CallSession.find({
      receiverId: currentUser._id,
      status: 'ringing',
      createdAt: { $gte: since },
    })
      .sort({ createdAt: -1 })
      .limit(5)
      .lean();

    const callerIds = [...new Set(sessions.map((session) => String(session.callerId)))];
    const callers = callerIds.length
      ? await User.find({ _id: { $in: callerIds } }).select('name').lean()
      : [];
    const callerNames = new Map(callers.map((user) => [String(user._id), user.name || '']));

    return res.json({
      success: true,
      data: sessions.map((session) => serializeSession(session, {
        callerName: callerNames.get(String(session.callerId)) || '',
      })),
    });
  } catch (error) {
    return res.status(500).json({ error: error?.message || 'Unable to load incoming calls.' });
  }
});

router.get('/sessions/:sessionId', async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }
    const session = await CallSession.findById(req.params.sessionId).lean();
    if (!session) {
      return res.status(404).json({ error: 'Call session not found' });
    }
    if (!isParticipant(session, currentUser._id)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const [caller, receiver] = await Promise.all([
      User.findById(session.callerId).select('name').lean(),
      User.findById(session.receiverId).select('name').lean(),
    ]);
    return res.json({
      success: true,
      data: serializeSession(session, {
        callerName: caller?.name || '',
        receiverName: receiver?.name || '',
      }),
    });
  } catch (error) {
    return res.status(500).json({ error: error?.message || 'Unable to load the call.' });
  }
});

router.post('/sessions/:sessionId/accept', async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }
    const session = await CallSession.findById(req.params.sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Call session not found' });
    }
    if (String(session.receiverId) !== String(currentUser._id)) {
      return res.status(403).json({ error: 'Only the receiver can accept this call' });
    }
    if (session.status === 'ringing') {
      session.status = 'accepted';
      session.acceptedAt = new Date();
      await session.save();
    }
    return res.json({ success: true, data: serializeSession(session) });
  } catch (error) {
    return res.status(500).json({ error: error?.message || 'Unable to accept the call.' });
  }
});

router.post('/sessions/:sessionId/decline', async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }
    const session = await CallSession.findById(req.params.sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Call session not found' });
    }
    if (String(session.receiverId) !== String(currentUser._id)) {
      return res.status(403).json({ error: 'Only the receiver can decline this call' });
    }
    if (session.status === 'ringing') {
      session.status = 'declined';
      session.declinedAt = new Date();
      await session.save();
    }
    return res.json({ success: true, data: serializeSession(session) });
  } catch (error) {
    return res.status(500).json({ error: error?.message || 'Unable to decline the call.' });
  }
});

router.post('/sessions/:sessionId/end', async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }
    const session = await CallSession.findById(req.params.sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Call session not found' });
    }
    if (!isParticipant(session, currentUser._id)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    // During an active call, only the host (caller) ends the call for everyone.
    // An invited participant who leaves does not end the call for others.
    if (session.status === 'accepted' && String(session.callerId) !== String(currentUser._id)) {
      return res.json({ success: true, data: serializeSession(session, { left: true }) });
    }
    if (['ringing', 'accepted'].includes(session.status)) {
      const wasAccepted = session.status === 'accepted';
      const roomName = roomNameFromUrl(session.roomUrl);
      session.status = 'ended';
      session.endedAt = new Date();
      await session.save();
      if (wasAccepted && roomName) {
        await endLiveKitRoom(roomName).catch(() => {});
      }
    }
    return res.json({ success: true, data: serializeSession(session) });
  } catch (error) {
    return res.status(500).json({ error: error?.message || 'Unable to end the call.' });
  }
});

module.exports = router;
