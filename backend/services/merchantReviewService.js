const mongoose = require('mongoose');
const AppointmentAppreciation = require('../models/AppointmentAppreciation');
const User = require('../models/User');
const Report = require('../models/Report');

function validationError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function normalizePagination(page, limit) {
  const parsedPage = Number.parseInt(page, 10);
  const parsedLimit = Number.parseInt(limit, 10);
  return {
    page: Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
    limit: Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 25,
  };
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function toObjectId(value, label = 'Identifiant invalide.') {
  const text = String(value || '').trim();
  if (!mongoose.Types.ObjectId.isValid(text)) throw validationError(label);
  return new mongoose.Types.ObjectId(text);
}

function buildReviewRecord(row) {
  const reviewer = row.reviewerId && typeof row.reviewerId === 'object' ? row.reviewerId : null;
  return {
    _id: String(row._id),
    appointmentId: row.appointmentId ? String(row.appointmentId) : '',
    rating: Number(row.rating) || null,
    liked: Boolean(row.liked),
    comment: String(row.comment || ''),
    businessResponse: String(row.businessResponse || ''),
    businessRespondedAt: row.businessRespondedAt || null,
    hidden: Boolean(row.hiddenAt),
    reported: Boolean(row.reportedAt),
    reportReason: String(row.reportReason || ''),
    createdAt: row.createdAt || null,
    reviewer: {
      _id: reviewer ? String(reviewer._id || '') : String(row.reviewerId || ''),
      name: String(reviewer?.name || ''),
      email: String(reviewer?.email || ''),
      photo: String(reviewer?.avatar || ''),
    },
  };
}

function normalizeDistribution(rows = []) {
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let total = 0;
  let sum = 0;
  for (const row of asArray(rows)) {
    const rating = Number(row?._id);
    const count = Number(row?.count);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) continue;
    if (!Number.isFinite(count) || count < 0) continue;
    distribution[rating] = count;
    total += count;
    sum += rating * count;
  }
  return {
    distribution,
    total,
    average: total ? Number((sum / total).toFixed(2)) : 0,
    satisfied: distribution[4] + distribution[5],
    unsatisfied: distribution[1] + distribution[2],
  };
}

function normalizeTrend(rows = []) {
  return asArray(rows).map((row) => ({
    month: String(row?._id || ''),
    average: Number(Number(row?.average || 0).toFixed(2)),
    count: Number(row?.count) || 0,
  })).filter((row) => row.month);
}

function createMerchantReviewService({
  appreciations = AppointmentAppreciation,
  users = User,
  reports = Report,
  now = () => new Date(),
} = {}) {
  function reviewFilter(companyId, { rating, replied, hidden, q } = {}) {
    const filter = { companyId: toObjectId(companyId, 'Identifiant d’entreprise invalide.') };
    const safeRating = Number.parseInt(rating, 10);
    if (Number.isInteger(safeRating) && safeRating >= 1 && safeRating <= 5) filter.rating = safeRating;
    if (replied === '1' || replied === 'true') filter.businessResponse = { $nin: ['', null] };
    if (replied === '0' || replied === 'false') filter.businessResponse = { $in: ['', null] };
    if (hidden === '1' || hidden === 'true' || hidden === true) filter.hiddenAt = { $ne: null };
    if (hidden === '0' || hidden === 'false' || hidden === false) filter.hiddenAt = null;
    const query = String(q || '').trim().slice(0, 100);
    if (query) filter.comment = new RegExp(escapeRegex(query), 'i');
    return filter;
  }

  return {
    async listReviews({ companyId, rating, replied, hidden, q, page, limit } = {}) {
      const { page: safePage, limit: safeLimit } = normalizePagination(page, limit);
      const filter = reviewFilter(companyId, { rating, replied, hidden, q });
      let query = appreciations.find(filter)
        .populate('reviewerId', 'name email avatar')
        .sort({ createdAt: -1, _id: -1 })
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit);
      if (query && typeof query.lean === 'function') query = query.lean();
      const rows = asArray(await query);
      const total = typeof appreciations.countDocuments === 'function' ? await appreciations.countDocuments(filter) : rows.length;
      return {
        data: rows.map(buildReviewRecord),
        pagination: { page: safePage, limit: safeLimit, total: Number(total) || 0, pages: Math.ceil((Number(total) || 0) / safeLimit) },
      };
    },

    async getSummary({ companyId } = {}) {
      const companyObjectId = toObjectId(companyId, 'Identifiant d’entreprise invalide.');
      const distributionRows = typeof appreciations.aggregate === 'function'
        ? await appreciations.aggregate([
          { $match: { companyId: companyObjectId, hiddenAt: null } },
          { $group: { _id: '$rating', count: { $sum: 1 } } },
          { $sort: { _id: 1 } },
        ])
        : [];
      const trendRows = typeof appreciations.aggregate === 'function'
        ? await appreciations.aggregate([
          { $match: { companyId: companyObjectId, hiddenAt: null, rating: { $gte: 1, $lte: 5 } } },
          { $group: {
            _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: 'UTC' } },
            average: { $avg: '$rating' },
            count: { $sum: 1 },
          } },
          { $sort: { _id: 1 } },
          { $limit: 12 },
        ])
        : [];
      const [replied, total] = typeof appreciations.countDocuments === 'function'
        ? await Promise.all([
          appreciations.countDocuments({ companyId: companyObjectId, hiddenAt: null, businessResponse: { $nin: ['', null] } }),
          appreciations.countDocuments({ companyId: companyObjectId, hiddenAt: null }),
        ])
        : [0, 0];
      const normalized = normalizeDistribution(distributionRows);
      return {
        ...normalized,
        repliedRate: Number(total) ? Number(((Number(replied) / Number(total)) * 100).toFixed(1)) : 0,
        trend: normalizeTrend(trendRows),
        generatedAt: now(),
      };
    },

    async reply({ companyId, reviewId, responderId, response } = {}) {
      const companyObjectId = toObjectId(companyId, 'Identifiant d’entreprise invalide.');
      const id = toObjectId(reviewId, 'Identifiant d’avis invalide.');
      const text = String(response || '').trim();
      if (text.length < 2) throw validationError('La réponse doit contenir au moins 2 caractères.');
      if (text.length > 500) throw validationError('La réponse ne peut pas dépasser 500 caractères.');
      const review = await appreciations.findOne({ _id: id, companyId: companyObjectId });
      if (!review) throw validationError('Avis introuvable.', 404);
      review.businessResponse = text;
      review.businessRespondedAt = now();
      review.businessResponderId = toObjectId(responderId, 'Identifiant du répondant invalide.');
      if (typeof review.save === 'function') await review.save();
      else if (typeof appreciations.updateOne === 'function') {
        await appreciations.updateOne({ _id: id }, { $set: { businessResponse: text, businessRespondedAt: review.businessRespondedAt, businessResponderId: review.businessResponderId } });
      }
      return buildReviewRecord(review);
    },

    async report({ companyId, reviewId, reporterId, reason } = {}) {
      const companyObjectId = toObjectId(companyId, 'Identifiant d’entreprise invalide.');
      const id = toObjectId(reviewId, 'Identifiant d’avis invalide.');
      const text = String(reason || '').trim();
      if (text.length < 2) throw validationError('Le motif du signalement est obligatoire.');
      if (text.length > 500) throw validationError('Le motif ne peut pas dépasser 500 caractères.');
      let query = appreciations.findOne({ _id: id, companyId: companyObjectId });
      if (query && typeof query.lean === 'function') query = query.lean();
      const review = await query;
      if (!review) throw validationError('Avis introuvable.', 404);
      const report = await reports.create({
        reporterId: toObjectId(reporterId, 'Identifiant du signalant invalide.'),
        targetType: 'review',
        targetId: String(id),
        reason: text,
      });
      if (typeof appreciations.updateOne === 'function') {
        await appreciations.updateOne({ _id: id, companyId: companyObjectId }, { $set: { reportedAt: now(), reportReason: text } });
      }
      return { reported: true, reportId: String(report?._id || ''), reviewedAt: now() };
    },

    async setVisibility({ companyId, reviewId, hidden, actorId } = {}) {
      const companyObjectId = toObjectId(companyId, 'Identifiant d’entreprise invalide.');
      const id = toObjectId(reviewId, 'Identifiant d’avis invalide.');
      const hide = hidden === true || hidden === '1' || hidden === 'true';
      let query = appreciations.findOneAndUpdate(
        { _id: id, companyId: companyObjectId },
        { $set: { hiddenAt: hide ? now() : null, hiddenBy: hide ? toObjectId(actorId, 'Identifiant de l’auteur invalide.') : null } },
        { new: true },
      );
      if (query && typeof query.lean === 'function') query = query.lean();
      const review = await query;
      if (!review) throw validationError('Avis introuvable.', 404);
      return buildReviewRecord(review);
    },
  };
}

module.exports = {
  buildReviewRecord,
  createMerchantReviewService,
  normalizeDistribution,
  normalizeTrend,
  merchantReviewService: createMerchantReviewService(),
};
