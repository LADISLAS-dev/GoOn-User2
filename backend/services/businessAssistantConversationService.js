const mongoose = require('mongoose');
const AIConversation = require('../models/AIConversation');
const AIMessage = require('../models/AIMessage');

const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_CONVERSATIONS_PER_USER = 50;
const MAX_STORED_MESSAGES = 100;

function conversationError(status, message) {
  return Object.assign(new Error(message), { status });
}

async function listAssistantConversations({ companyId, ownerId, now = new Date() }) {
  return AIConversation.find({ companyId, ownerId, retentionExpiresAt: { $gt: now } })
    .select('title lastMessagePreview createdAt updatedAt')
    .sort({ updatedAt: -1 })
    .limit(MAX_CONVERSATIONS_PER_USER)
    .lean();
}

async function loadAssistantConversation({ companyId, ownerId, conversationId, now = new Date() }) {
  const conversation = await AIConversation.findOne({
    _id: conversationId,
    companyId,
    ownerId,
    retentionExpiresAt: { $gt: now },
  }).lean();
  if (!conversation) return null;

  const messages = await AIMessage.find({
    conversationId,
    companyId,
    ownerId,
    retentionExpiresAt: { $gt: now },
  }).sort({ createdAt: 1, _id: 1 }).limit(MAX_STORED_MESSAGES).lean();
  return { conversation, messages };
}

async function persistAssistantTurn({ companyId, ownerId, conversationId, question, answer }) {
  const session = await mongoose.startSession();
  let conversation;
  try {
    await session.withTransaction(async () => {
      const now = new Date();
      const retentionExpiresAt = new Date(now.getTime() + RETENTION_MS);
      if (conversationId) {
        conversation = await AIConversation.findOne({
          _id: conversationId,
          companyId,
          ownerId,
          retentionExpiresAt: { $gt: now },
        }).session(session);
        if (!conversation) throw conversationError(404, 'Cette conversation est introuvable ou expirée.');
        const messageCount = await AIMessage.countDocuments({ conversationId, companyId, ownerId }).session(session);
        if (messageCount + 2 > MAX_STORED_MESSAGES) {
          throw conversationError(409, 'Cette conversation a atteint sa limite. Démarrez un nouveau sujet.');
        }
        conversation.lastMessagePreview = answer.slice(0, 180);
        conversation.retentionExpiresAt = retentionExpiresAt;
        await conversation.save({ session });
      } else {
        const conversationCount = await AIConversation.countDocuments({
          companyId,
          ownerId,
          retentionExpiresAt: { $gt: now },
        }).session(session);
        if (conversationCount >= MAX_CONVERSATIONS_PER_USER) {
          throw conversationError(409, 'Supprimez une ancienne conversation avant d’en créer une nouvelle.');
        }
        [conversation] = await AIConversation.create([{
          companyId,
          ownerId,
          title: question.slice(0, 80),
          lastMessagePreview: answer.slice(0, 180),
          retentionExpiresAt,
        }], { session });
      }

      await AIMessage.create([
        { companyId, conversationId: conversation._id, ownerId, role: 'user', content: question, retentionExpiresAt },
        { companyId, conversationId: conversation._id, ownerId, role: 'assistant', content: answer, retentionExpiresAt },
      ], { session });
    });
    return conversation;
  } finally {
    await session.endSession();
  }
}

async function deleteAssistantConversation({ companyId, ownerId, conversationId }) {
  const session = await mongoose.startSession();
  let deleted = false;
  try {
    await session.withTransaction(async () => {
      const conversation = await AIConversation.findOneAndDelete({ _id: conversationId, companyId, ownerId }).session(session);
      if (!conversation) return;
      await AIMessage.deleteMany({ conversationId, companyId, ownerId }, { session });
      deleted = true;
    });
    return deleted;
  } finally {
    await session.endSession();
  }
}

module.exports = {
  deleteAssistantConversation,
  listAssistantConversations,
  loadAssistantConversation,
  persistAssistantTurn,
};