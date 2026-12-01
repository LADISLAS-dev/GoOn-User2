const mongoose = require('mongoose');
const AdminAssistanceSession = require('../models/AdminAssistanceSession');

async function findActiveAssistanceSession({ sessionId, actorId, companyId, userId, now = new Date() }) {
  const targetId = companyId || userId;
  if (![sessionId, actorId, targetId].every((id) => mongoose.Types.ObjectId.isValid(id))) return null;
  const targetFilter = companyId
    ? { companyId, $or: [{ targetType: 'company' }, { targetType: { $exists: false } }] }
    : { userId, targetType: 'user' };
  return AdminAssistanceSession.findOne({
    _id: sessionId,
    actorId,
    ...targetFilter,
    endedAt: null,
    expiresAt: { $gt: now },
  }).lean();
}

module.exports = { findActiveAssistanceSession };