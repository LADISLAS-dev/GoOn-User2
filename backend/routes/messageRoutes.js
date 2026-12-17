const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const Message = require('../models/Message');
const Appointment = require('../models/Appointment');
const Company = require('../models/company');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');
const { messageFileFilter } = require('../middleware/upload');
const { extractAllPushTokens } = require('../utils/pushTokenSelection');
const { notificationEngine } = require('../services/notificationEngine');
const { businessEventEngine } = require('../services/businessEventEngine');
const { buildMessageReceivedEvent } = require('../services/businessEventPayloads');


const CALL_URL_PATTERN = /^https:\/\/(?:framatalk\.org|meet\.ffmuc\.net|meet\.systemli\.org)\/goon-[a-f0-9]{1,24}-[a-z0-9]{8}$/;
const normalizeLanguage = (value) => (String(value || '').toLowerCase().startsWith('fr') ? 'fr' : 'en');

const typingMap = new Map();
const typingKey = (companyId, senderId, receiverId) => `${companyId}:${senderId}:${receiverId}`;

const MESSAGE_UPLOAD_DIR = path.join(__dirname, '../uploads/messages-media');
fs.mkdirSync(MESSAGE_UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, MESSAGE_UPLOAD_DIR),
  filename: (req, file, cb) => {
    const uniqueName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  fileFilter: messageFileFilter,
  limits: {
    fileSize: 15 * 1024 * 1024,
  },
});

async function getCurrentMongoUser(req) {
  if (!req.user?.uid) return null;
  return User.findOne({ firebaseUid: req.user.uid });
}

async function hasCompanyMessagingAccess({ companyId, currentUserId, peerId }) {
  const company = await Company.findById(companyId);
  if (!company) return { allowed: false, company: null };

  if (String(company.ownerId) === String(currentUserId)) {
    return { allowed: true, company };
  }

  if (!peerId) {
    return { allowed: false, company };
  }

  const [hasAppointment, hasMessageThread] = await Promise.all([
    Appointment.exists({
      companyId: company._id,
      $or: [
        { senderId: currentUserId, receiverId: peerId },
        { senderId: peerId, receiverId: currentUserId },
      ],
    }),
    Message.exists({
      companyId: company._id,
      $or: [
        { senderId: currentUserId, receiverId: peerId },
        { senderId: peerId, receiverId: currentUserId },
      ],
    }),
  ]);

  return { allowed: !!hasAppointment || !!hasMessageThread, company };
}

// POST /messages/typing
router.post('/typing', authMiddleware, async (req, res) => {
  try {
    const { companyId, receiverId, isTyping } = req.body;

    if (!companyId || !receiverId || typeof isTyping !== 'boolean') {
      return res.status(400).json({ error: 'companyId, receiverId and isTyping are required' });
    }

    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const access = await hasCompanyMessagingAccess({
      companyId,
      currentUserId: currentUser._id,
      peerId: receiverId,
    });
    if (!access.company) {
      return res.status(404).json({ error: 'Company not found' });
    }
    if (!access.allowed) {
      return res.status(403).json({ error: 'Forbidden: no access to this company conversation' });
    }

    const key = typingKey(String(companyId), String(currentUser._id), String(receiverId));

    if (isTyping) {
      typingMap.set(key, Date.now());
    } else {
      typingMap.delete(key);
    }

    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /messages/typing/:companyId/:peerId
router.get('/typing/:companyId/:peerId', authMiddleware, async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const access = await hasCompanyMessagingAccess({
      companyId: req.params.companyId,
      currentUserId: currentUser._id,
      peerId: req.params.peerId,
    });
    if (!access.company) {
      return res.status(404).json({ error: 'Company not found' });
    }
    if (!access.allowed) {
      return res.status(403).json({ error: 'Forbidden: no access to this company conversation' });
    }

    const key = typingKey(
      String(req.params.companyId),
      String(req.params.peerId),
      String(currentUser._id)
    );

    const lastSeen = typingMap.get(key);
    const isTyping = !!lastSeen && Date.now() - lastSeen < 5000;

    if (!isTyping && lastSeen) {
      typingMap.delete(key);
    }

    return res.json({ isTyping });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/* ──────────────────────────────────────────────
   POST /messages/block → bloquer un utilisateur
   Body: { userId }
────────────────────────────────────────────── */
router.post('/block', authMiddleware, async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const { userId } = req.body || {};
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }
    if (String(userId) === String(currentUser._id)) {
      return res.status(400).json({ error: 'Cannot block yourself' });
    }

    const target = await User.findById(userId);
    if (!target) {
      return res.status(404).json({ error: 'User not found' });
    }

    const alreadyBlocked = (currentUser.blockedUsers || []).some(
      (id) => String(id) === String(userId)
    );
    if (!alreadyBlocked) {
      currentUser.blockedUsers.push(userId);
      await currentUser.save();
    }

    return res.json({ ok: true, blockedUsers: currentUser.blockedUsers });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/* ──────────────────────────────────────────────
   POST /messages/unblock → débloquer un utilisateur
   Body: { userId }
────────────────────────────────────────────── */
router.post('/unblock', authMiddleware, async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const { userId } = req.body || {};
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    currentUser.blockedUsers = (currentUser.blockedUsers || []).filter(
      (id) => String(id) !== String(userId)
    );
    await currentUser.save();

    return res.json({ ok: true, blockedUsers: currentUser.blockedUsers });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/* ──────────────────────────────────────────────
   GET /messages/blocked → liste des utilisateurs bloqués
────────────────────────────────────────────── */
router.get('/blocked', authMiddleware, async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }
    return res.json({ blockedUsers: currentUser.blockedUsers || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});


// GET /messages/:companyId
router.get('/:companyId', authMiddleware, async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const company = await Company.findById(req.params.companyId);
    if (!company) {
      return res.status(404).json({ error: 'Company not found' });
    }

    const ownerId = String(company.ownerId || '');

    const messages = await Message.find({
      companyId: req.params.companyId,
      $and: [
        {
          $or: [
            { senderId: currentUser._id },
            { receiverId: currentUser._id },
          ],
        },
        {
          $or: [
            { senderId: ownerId },
            { receiverId: ownerId },
          ],
        },
      ],
    })
      .sort({ createdAt: 1 });

    res.json(messages);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /messages
router.post('/', authMiddleware, upload.single('attachment'), async (req, res) => {
  try {
    const { companyId, receiverId, text } = req.body;
    const cleanedText = (text || '').trim();
    const hasAttachment = !!req.file;
    const replyToId = String(req.body?.replyToId || '').trim();
    const callUrl = String(req.body?.callUrl || '').trim();
    const hasCall = !!callUrl;
    const requestedCallType = String(req.body?.callType || '').trim().toLowerCase();
    const callType = requestedCallType === 'audio' ? 'audio' : 'video';

    if (!companyId || !receiverId) {
      return res.status(400).json({ error: 'companyId and receiverId are required' });
    }

    if (replyToId && !mongoose.isValidObjectId(replyToId)) {
      return res.status(400).json({ error: 'Invalid reply target' });
    }

    if (callUrl && !CALL_URL_PATTERN.test(callUrl)) {
      return res.status(400).json({ error: 'Invalid call URL' });
    }

    if (hasCall && requestedCallType && !['video', 'audio'].includes(requestedCallType)) {
      return res.status(400).json({ error: 'Invalid call type' });
    }

    if (!cleanedText && !hasAttachment && !hasCall) {
      return res.status(400).json({ error: 'text, attachment or callUrl is required' });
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

    const sameMongoUser = String(receiver._id) === String(currentUser._id);
    const sameFirebaseUser =
      !!receiver?.firebaseUid &&
      !!currentUser?.firebaseUid &&
      String(receiver.firebaseUid) === String(currentUser.firebaseUid);

    if (sameMongoUser || sameFirebaseUser) {
      return res.status(400).json({ error: 'Cannot send a message to yourself' });
    }

    // Bloquer l'envoi si l'un des deux utilisateurs a bloqué l'autre.
    const receiverBlockedSender = (receiver.blockedUsers || []).some(
      (id) => String(id) === String(currentUser._id)
    );
    const senderBlockedReceiver = (currentUser.blockedUsers || []).some(
      (id) => String(id) === String(receiver._id)
    );
    if (receiverBlockedSender || senderBlockedReceiver) {
      return res.status(403).json({ error: 'Message blocked: you or the recipient has blocked the other user.' });
    }

    const ownerId = String(company.ownerId || '');
    const currentUserId = String(currentUser._id || '');
    const receiverMongoId = String(receiver._id || '');
    const pairIncludesOwner = currentUserId === ownerId || receiverMongoId === ownerId;

    if (!pairIncludesOwner) {
      return res.status(403).json({
        error: 'Forbidden: message participants must include the company owner',
      });
    }

    let replyTo = null;
    if (replyToId) {
      const original = await Message.findById(replyToId);
      if (!original || String(original.companyId) !== String(company._id)) {
        return res.status(400).json({ error: 'Reply target message not found' });
      }
      const originalSender = await User.findById(original.senderId).select('name').lean();
      replyTo = {
        messageId: original._id,
        senderName: String(originalSender?.name || '').slice(0, 80),
        text: String(original.text || '').slice(0, 280),
        callUrl: original.callUrl || null,
        callType: original.callType || null,
        attachmentName: original.attachmentName || null,
        attachmentMime: original.attachmentMime || null,
      };
    }

    const message = await Message.create({
      companyId: String(company._id),
      senderId: String(currentUser._id),
      receiverId: String(receiver._id),
      text: cleanedText,
      callUrl: hasCall ? callUrl : null,
      ...(hasCall ? { callType } : {}),
      ...(replyTo ? { replyTo } : {}),
      attachmentUrl: hasAttachment ? `/uploads/messages-media/${req.file.filename}` : null,
      attachmentName: hasAttachment ? req.file.originalname : null,
      attachmentMime: hasAttachment ? req.file.mimetype : null,
      attachmentSize: hasAttachment ? req.file.size : null,
    });

    try {
      await businessEventEngine.publish(buildMessageReceivedEvent(message, receiver._id));
    } catch (eventError) {
      console.error('MESSAGE_RECEIVED event persistence failed:', eventError?.message || eventError);
    }

    const isFrenchPreview = normalizeLanguage(receiver?.language || req.body?.language) === 'fr';
    const isAudioCall = hasCall && callType === 'audio';
    const previewMessage = hasCall
      ? (isAudioCall
        ? (isFrenchPreview ? 'Appel audio' : 'Audio call')
        : (isFrenchPreview ? 'Appel vidéo' : 'Video call'))
      : hasAttachment
        ? `${req.file.mimetype?.startsWith('image/') ? 'Photo' : 'Document'}: ${req.file.originalname}`
        : cleanedText;

    const senderTokens = new Set(extractAllPushTokens(currentUser));
    const receiverTokens = extractAllPushTokens(receiver);
    const targetTokens = receiverTokens.filter((token) => !senderTokens.has(token));
    const skipPushReason = targetTokens.length ? '' : receiverTokens.length
      ? 'Receiver tokens match sender tokens (same device/session), push skipped to avoid self-delivery'
      : 'No push tokens found for receiver user';

    await notificationEngine.notify({
      receiver,
      notification: {
        companyId: company._id,
        senderId: currentUser._id,
        title: currentUser.name,
        message: previewMessage,
        type: hasCall ? (isAudioCall ? 'audio_call' : 'video_call') : 'message',
        ...(hasCall ? {
          priority: 'high',
          metadata: { meetingUrl: callUrl, roomLabel: currentUser.name || 'GoOn', callType },
        } : {}),
        read: false,
        status: 'pending',
        idempotencyKey: `message:${message._id}:created`,
      },
      data: {
        messageId: String(message._id),
        companyId: String(company._id),
        senderId: String(currentUser._id),
        senderName: currentUser.name,
        ...(hasCall ? { meetingUrl: callUrl, roomLabel: currentUser.name || 'GoOn', callType } : {}),
      },
      pushOptions: { tokens: targetTokens },
      legacyDeliveryStatus: true,
      skipPushReason,
    });

    res.status(201).json(message);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /messages/:messageId
router.patch('/:messageId', authMiddleware, async (req, res) => {
  try {
    const { text } = req.body;
    const cleanedText = (text || '').trim();

    if (!cleanedText) {
      return res.status(400).json({ error: 'text is required' });
    }

    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const message = await Message.findById(req.params.messageId);
    if (!message) {
      return res.status(404).json({ error: 'Message not found' });
    }

    if (String(message.senderId) !== String(currentUser._id)) {
      return res.status(403).json({ error: 'Only the sender can edit this message' });
    }

    message.text = cleanedText;
    message.editedAt = new Date();
    await message.save();

    return res.json(message);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /messages/:messageId
router.delete('/:messageId', authMiddleware, async (req, res) => {
  try {
    const currentUser = await getCurrentMongoUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Authenticated user not found in MongoDB' });
    }

    const message = await Message.findById(req.params.messageId);
    if (!message) {
      return res.status(404).json({ error: 'Message not found' });
    }

    if (String(message.senderId) !== String(currentUser._id)) {
      return res.status(403).json({ error: 'Only the sender can delete this message' });
    }

    if (message.attachmentUrl) {
      const attachmentPath = path.join(MESSAGE_UPLOAD_DIR, path.basename(message.attachmentUrl));
      fs.unlink(attachmentPath, () => {});
    }

    await Message.deleteOne({ _id: message._id });

    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
