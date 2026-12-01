const express = require('express');
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');
const authMiddleware = require('../middleware/authMiddleware');
const { generateBusinessDraft, MAX_BRIEF_LENGTH } = require('../services/aiBusinessDraftService');
const {
  generateBusinessAnswer,
  generateMarketingDraftCopy,
  normalizeBusinessConversation,
  normalizeMarketingDraftInput,
  normalizeSalesSummary,
} = require('../services/businessAssistantService');
const { hasPermission, resolveCompanyAccess } = require('../services/rbacService');
const Company = require('../models/company');
const Appointment = require('../models/Appointment');
const SalesOrder = require('../models/SalesOrder');
const Product = require('../models/Product');
const BusinessType = require('../models/BusinessType');
const User = require('../models/User');
const AIMarketingDraft = require('../models/AIMarketingDraft');
const AIActionProposal = require('../models/AIActionProposal');
const { logAuditEvent } = require('../services/auditLogService');
const {
  DESCRIPTION_ACTION_TYPE,
  hashDescriptionProposal,
  matchesDescriptionProposalHash,
  normalizeDescriptionProposal,
} = require('../services/aiActionProposalService');
const {
  deleteAssistantConversation,
  listAssistantConversations,
  loadAssistantConversation,
  persistAssistantTurn,
} = require('../services/businessAssistantConversationService');
const { normalizeAssistantQuestion } = require('../services/businessAssistantService');
const { INSIGHT_WINDOW_DAYS, buildBusinessInsights } = require('../services/businessInsightsService');

const router = express.Router();
const requestWindows = new Map();
const RATE_LIMIT = 8;
const RATE_WINDOW_MS = 60 * 1000;

async function resolveAssistantOwner(req, res, companyId) {
  const access = await resolveCompanyAccess({
    firebaseUid: req.user.uid,
    companyId,
    permission: 'analytics:read',
  });
  if (access.error) {
    res.status(access.error.status).json({ error: access.error.message });
    return null;
  }
  const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id');
  if (!user) {
    res.status(401).json({ error: 'Utilisateur introuvable.' });
    return null;
  }
  return { access, user };
}

async function resolveAssistantCompanyOwner(req, res, companyId) {
  const resolved = await resolveAssistantOwner(req, res, companyId);
  if (!resolved) return null;
  if (!resolved.access.isOwner) {
    res.status(403).json({ error: 'Seul le propriétaire peut gérer les propositions IA.' });
    return null;
  }
  return resolved;
}

function allowRequest(uid) {
  const now = Date.now();
  const window = requestWindows.get(uid);
  if (!window || now - window.startedAt >= RATE_WINDOW_MS) {
    if (requestWindows.size >= 5000 && !requestWindows.has(uid)) {
      requestWindows.delete(requestWindows.keys().next().value);
    }
    requestWindows.set(uid, { startedAt: now, count: 1 });
    return true;
  }
  if (window.count >= RATE_LIMIT) return false;
  window.count += 1;
  return true;
}

router.post('/business-draft', authMiddleware, async (req, res) => {
  const brief = String(req.body?.brief || '').trim();
  if (brief.length < 10 || brief.length > MAX_BRIEF_LENGTH) {
    return res.status(400).json({ error: `La description doit contenir entre 10 et ${MAX_BRIEF_LENGTH} caractères.` });
  }

  if (!allowRequest(req.user.uid)) {
    return res.status(429).json({ error: 'Trop de demandes. Réessayez dans une minute.' });
  }

  const requestedLanguage = String(req.body?.language || 'fr').trim().toLowerCase();
  const language = /^[a-z]{2,3}$/.test(requestedLanguage) ? requestedLanguage : 'fr';

  try {
    const data = await generateBusinessDraft({ brief, language });
    return res.json({ success: true, data });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 502;
    return res.status(status).json({ error: error.message || 'Impossible de générer la proposition.' });
  }
});

router.get('/companies/:companyId/insights', authMiddleware, async (req, res) => {
  const { companyId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
  }

  try {
    const resolved = await resolveAssistantOwner(req, res, companyId);
    if (!resolved) return;
    const { access } = resolved;
    const calculatedAt = new Date();
    const periodStart = new Date(calculatedAt.getTime() - (INSIGHT_WINDOW_DAYS * 24 * 60 * 60 * 1000));
    const objectCompanyId = new mongoose.Types.ObjectId(companyId);
    const canReadSales = access.isOwner || hasPermission(access.role, 'orders:read');
    const [company, appointmentRows, salesRows] = await Promise.all([
      Company.findById(companyId).select('appreciationSummary').lean(),
      Appointment.aggregate([
        { $match: { companyId: objectCompanyId, createdAt: { $gte: periodStart, $lte: calculatedAt } } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      canReadSales ? SalesOrder.aggregate([
        {
          $match: {
            companyId: objectCompanyId,
            createdAt: { $gte: periodStart, $lte: calculatedAt },
            status: { $ne: 'cancelled' },
          },
        },
        {
          $group: {
            _id: '$currency',
            orderCount: { $sum: 1 },
            paidOrderCount: {
              $sum: { $cond: [{ $in: ['$paymentStatus', ['paid', 'partially_paid']] }, 1, 0] },
            },
            collectedMinor: {
              $sum: {
                $cond: [
                  { $in: ['$paymentStatus', ['paid', 'partially_paid']] },
                  { $ifNull: ['$paidMinor', 0] },
                  0,
                ],
              },
            },
          },
        },
      ]) : Promise.resolve([]),
    ]);
    if (!company) return res.status(404).json({ error: 'Entreprise introuvable.' });

    const data = buildBusinessInsights({
      appointmentRows,
      salesRows,
      feedback: company.appreciationSummary,
      canReadSales,
      periodStart,
      calculatedAt,
      language: String(req.query.language || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr',
    });
    return res.json({ success: true, data });
  } catch {
    return res.status(500).json({ error: 'Impossible de calculer les informations métier.' });
  }
});

router.get('/companies/:companyId/marketing/drafts', authMiddleware, async (req, res) => {
  const { companyId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
  }
  try {
    const resolved = await resolveAssistantOwner(req, res, companyId);
    if (!resolved) return;
    if (!resolved.access.isOwner) return res.status(403).json({ error: 'Seul le propriétaire peut gérer les brouillons marketing.' });
    const data = await AIMarketingDraft.find({ companyId, createdBy: resolved.user._id, status: 'draft' })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();
    return res.json({ success: true, data });
  } catch {
    return res.status(500).json({ error: 'Impossible de charger les brouillons marketing.' });
  }
});

router.post('/companies/:companyId/marketing/drafts', authMiddleware, async (req, res) => {
  const { companyId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
  }
  let input;
  try {
    input = normalizeMarketingDraftInput(req.body);
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message });
  }

  try {
    const resolved = await resolveAssistantOwner(req, res, companyId);
    if (!resolved) return;
    if (!resolved.access.isOwner) return res.status(403).json({ error: 'Seul le propriétaire peut créer des brouillons marketing.' });
    if (!allowRequest(req.user.uid)) return res.status(429).json({ error: 'Trop de demandes. Réessayez dans une minute.' });
    const company = await Company.findById(companyId).select('name description location services').lean();
    if (!company) return res.status(404).json({ error: 'Entreprise introuvable.' });

    const requestedLanguage = String(req.body?.language || 'fr').trim().toLowerCase();
    const language = /^[a-z]{2,3}$/.test(requestedLanguage) ? requestedLanguage : 'fr';
    const content = await generateMarketingDraftCopy({ ...input, company, language });
    const [draft] = await AIMarketingDraft.create([{
      companyId,
      createdBy: resolved.user._id,
      ...input,
      content,
      status: 'draft',
    }]);
    return res.status(201).json({ success: true, data: draft });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 502;
    return res.status(status).json({ error: error.message || 'Impossible de générer le brouillon marketing.' });
  }
});

router.post('/public/companies/:companyId/chat', async (req, res) => {
  const { companyId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
  }

  let messages;
  try {
    messages = normalizeBusinessConversation(req.body?.messages);
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message });
  }

  const requester = req.ip || req.socket?.remoteAddress || 'unknown';
  if (!allowRequest(`public:${companyId}:${requester}`)) {
    return res.status(429).json({ error: 'Trop de questions. Réessaie dans une minute.' });
  }

  const requestedLanguage = String(req.body?.language || 'fr').trim().toLowerCase();
  const language = /^[a-z]{2,3}$/.test(requestedLanguage) ? requestedLanguage : 'fr';

  try {
    const company = await Company.findOne({
      _id: companyId,
      $or: [
        { setupStatus: 'ready' },
        { profileValidatedAt: { $type: 'date' } },
      ],
    })
      .select('name description location phone email website businessTypeId categoryId categoryIds services')
      .lean();
    if (!company) return res.status(404).json({ error: 'Entreprise introuvable.' });

    const [businessType, products] = await Promise.all([
      BusinessType.findOne({ key: String(company.businessTypeId || company.categoryId || ''), active: true })
        .select('labels')
        .lean(),
      Product.find({ companyId, status: 'active', isAvailable: { $ne: false } })
        .select('name description category priceMinor currency tags allergens')
        .sort({ isFeatured: -1, name: 1 })
        .limit(12)
        .lean(),
    ]);

    const context = {
      business: {
        name: String(company.name || '').slice(0, 100),
        description: String(company.description || '').slice(0, 500),
        location: String(company.location || '').slice(0, 120),
        phone: String(company.phone || '').slice(0, 40),
        email: String(company.email || '').slice(0, 254),
        website: String(company.website || '').slice(0, 500),
        businessType: businessType?.labels?.[language] || businessType?.labels?.en || String(company.businessTypeId || company.categoryId || ''),
        services: (Array.isArray(company.services) ? company.services : [])
          .slice(0, 12)
          .map((service) => ({
            name: String(service?.name || '').slice(0, 80),
            description: String(service?.description || '').slice(0, 180),
            priceOnRequest: service?.price == null || Number(service.price) <= 0,
          }))
          .filter((service) => service.name),
        menu: products.map((product) => ({
          name: String(product?.name || '').slice(0, 100),
          description: String(product?.description || '').slice(0, 240),
          category: String(product?.category || '').slice(0, 80),
          priceMinor: Number.isSafeInteger(product?.priceMinor) ? product.priceMinor : null,
          currency: String(product?.currency || '').slice(0, 3),
          tags: (Array.isArray(product?.tags) ? product.tags : []).slice(0, 8),
          allergens: (Array.isArray(product?.allergens) ? product.allergens : []).slice(0, 8),
        })),
      },
    };

    const answer = await generateBusinessAnswer({ messages, context, language, audience: 'customer' });
    return res.json({ success: true, data: { answer } });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 502;
    return res.status(status).json({ error: error.message || 'Impossible de répondre pour le moment.' });
  }
});

router.get('/companies/:companyId/conversations', authMiddleware, async (req, res) => {
  const { companyId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
  }
  try {
    const resolved = await resolveAssistantOwner(req, res, companyId);
    if (!resolved) return;
    const data = await listAssistantConversations({ companyId, ownerId: resolved.user._id });
    return res.json({ success: true, data });
  } catch {
    return res.status(500).json({ error: 'Impossible de charger les conversations.' });
  }
});

router.get('/companies/:companyId/conversations/:conversationId', authMiddleware, async (req, res) => {
  const { companyId, conversationId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(companyId) || !mongoose.Types.ObjectId.isValid(conversationId)) {
    return res.status(400).json({ error: 'Identifiant invalide.' });
  }
  try {
    const resolved = await resolveAssistantOwner(req, res, companyId);
    if (!resolved) return;
    const result = await loadAssistantConversation({ companyId, ownerId: resolved.user._id, conversationId });
    if (!result) return res.status(404).json({ error: 'Conversation introuvable ou expirée.' });
    return res.json({ success: true, data: result });
  } catch {
    return res.status(500).json({ error: 'Impossible de charger cette conversation.' });
  }
});

router.delete('/companies/:companyId/conversations/:conversationId', authMiddleware, async (req, res) => {
  const { companyId, conversationId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(companyId) || !mongoose.Types.ObjectId.isValid(conversationId)) {
    return res.status(400).json({ error: 'Identifiant invalide.' });
  }
  try {
    const resolved = await resolveAssistantOwner(req, res, companyId);
    if (!resolved) return;
    const deleted = await deleteAssistantConversation({ companyId, ownerId: resolved.user._id, conversationId });
    if (!deleted) return res.status(404).json({ error: 'Conversation introuvable.' });
    return res.json({ success: true });
  } catch {
    return res.status(500).json({ error: 'Impossible de supprimer cette conversation.' });
  }
});

router.get('/companies/:companyId/action-proposals', authMiddleware, async (req, res) => {
  const { companyId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
  }
  try {
    const resolved = await resolveAssistantCompanyOwner(req, res, companyId);
    if (!resolved) return;
    const traceId = randomUUID();
    const proposals = await AIActionProposal.find({ companyId, ownerId: resolved.user._id })
      .select('_id actionType baseDescription payload payloadHash status expiresAt createdAt approvedAt executedAt traceId')
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();
    return res.json({ success: true, data: { version: 1, traceId, proposals } });
  } catch {
    return res.status(500).json({ error: 'Impossible de charger les propositions IA.' });
  }
});

router.post('/companies/:companyId/action-proposals', authMiddleware, async (req, res) => {
  const { companyId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
  }
  let payload;
  try {
    payload = normalizeDescriptionProposal(req.body?.payload);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }

  try {
    const resolved = await resolveAssistantCompanyOwner(req, res, companyId);
    if (!resolved) return;
    const company = await Company.findById(companyId).select('_id ownerId description').lean();
    if (!company) return res.status(404).json({ error: 'Entreprise introuvable.' });
    if (String(company.ownerId) !== String(resolved.user._id)) {
      return res.status(403).json({ error: 'Seul le propriétaire peut proposer cette modification.' });
    }
    const baseDescription = String(company.description || '').trim();
    if (payload.description === baseDescription) {
      return res.status(400).json({ error: 'La description proposée est identique à la description actuelle.' });
    }

    const traceId = randomUUID();
    const proposal = await AIActionProposal.create({
      companyId,
      ownerId: resolved.user._id,
      actionType: DESCRIPTION_ACTION_TYPE,
      traceId,
      baseDescription,
      payload,
      payloadHash: hashDescriptionProposal(payload),
      expiresAt: new Date(Date.now() + (24 * 60 * 60 * 1000)),
    });
    return res.status(201).json({ success: true, data: { version: 1, traceId, proposal } });
  } catch {
    return res.status(500).json({ error: 'Impossible de créer la proposition.' });
  }
});

router.post('/companies/:companyId/action-proposals/:proposalId/reject', authMiddleware, async (req, res) => {
  const { companyId, proposalId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(companyId) || !mongoose.Types.ObjectId.isValid(proposalId)) {
    return res.status(400).json({ error: 'Identifiant invalide.' });
  }
  try {
    const resolved = await resolveAssistantCompanyOwner(req, res, companyId);
    if (!resolved) return;
    const proposal = await AIActionProposal.findOne({ _id: proposalId, companyId, ownerId: resolved.user._id });
    if (!proposal) return res.status(404).json({ error: 'Proposition introuvable.' });
    if (!matchesDescriptionProposalHash(proposal.payload, req.body?.payloadHash)
      || proposal.payloadHash !== req.body?.payloadHash) {
      return res.status(409).json({ error: 'Le contenu de la proposition a changé; rechargez-la avant de décider.' });
    }
    if (proposal.status === 'pending' && proposal.expiresAt <= new Date()) {
      proposal.status = 'expired';
      await proposal.save();
      return res.status(410).json({ error: 'Cette proposition a expiré.' });
    }
    if (!['pending', 'rejected'].includes(proposal.status)) {
      return res.status(409).json({ error: 'Cette proposition a déjà été traitée.' });
    }
    if (proposal.status === 'pending') {
      const rejected = await AIActionProposal.findOneAndUpdate(
        { _id: proposal._id, status: 'pending', payloadHash: proposal.payloadHash, expiresAt: { $gt: new Date() } },
        { $set: { status: 'rejected' } },
        { new: true },
      );
      if (!rejected) return res.status(409).json({ error: 'Cette proposition a déjà été traitée.' });
    }

    const audited = await logAuditEvent(req, {
      companyId,
      actorId: resolved.user._id,
      action: 'ai_action_proposal.reject',
      entityType: 'ai_action_proposal',
      entityId: proposal._id,
      actionProposalId: proposal._id,
      changedFields: ['status'],
    });
    if (!audited) return res.status(503).json({ error: 'Décision enregistrée; journalisation en attente.' });
    return res.json({ success: true, data: { version: 1, traceId: proposal.traceId, status: 'rejected' } });
  } catch {
    return res.status(500).json({ error: 'Impossible de rejeter cette proposition.' });
  }
});

router.post('/companies/:companyId/action-proposals/:proposalId/approve', authMiddleware, async (req, res) => {
  const { companyId, proposalId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(companyId) || !mongoose.Types.ObjectId.isValid(proposalId)) {
    return res.status(400).json({ error: 'Identifiant invalide.' });
  }
  try {
    const resolved = await resolveAssistantCompanyOwner(req, res, companyId);
    if (!resolved) return;
    let proposal = await AIActionProposal.findOne({ _id: proposalId, companyId, ownerId: resolved.user._id });
    if (!proposal) return res.status(404).json({ error: 'Proposition introuvable.' });
    if (!matchesDescriptionProposalHash(proposal.payload, req.body?.payloadHash)
      || proposal.payloadHash !== req.body?.payloadHash) {
      return res.status(409).json({ error: 'Le contenu de la proposition a changé; rechargez-la avant de décider.' });
    }
    if (proposal.status === 'executed') {
      return res.json({ success: true, data: { version: 1, traceId: proposal.traceId, status: 'executed' } });
    }
    if (proposal.status === 'pending') {
      const now = new Date();
      if (proposal.expiresAt <= now) {
        proposal.status = 'expired';
        await proposal.save();
        return res.status(410).json({ error: 'Cette proposition a expiré.' });
      }
      proposal = await AIActionProposal.findOneAndUpdate(
        { _id: proposal._id, status: 'pending', payloadHash: proposal.payloadHash, expiresAt: { $gt: now } },
        { $set: { status: 'approved', approvedAt: now, approvedBy: resolved.user._id } },
        { new: true },
      );
      if (!proposal) return res.status(409).json({ error: 'Cette proposition a déjà été traitée.' });
    } else if (proposal.status !== 'approved') {
      return res.status(409).json({ error: 'Cette proposition ne peut plus être approuvée.' });
    }

    let updatedCompany = await Company.findOneAndUpdate(
      { _id: companyId, ownerId: resolved.user._id, description: proposal.baseDescription },
      { $set: { description: proposal.payload.description } },
      { new: true, runValidators: true },
    ).select('_id description').lean();
    if (!updatedCompany) {
      const currentCompany = await Company.findById(companyId).select('_id description').lean();
      if (String(currentCompany?.description || '').trim() !== proposal.payload.description) {
        await AIActionProposal.updateOne(
          { _id: proposal._id, status: 'approved' },
          { $set: { status: 'failed', lastErrorCode: 'DESCRIPTION_CHANGED' } },
        );
        return res.status(409).json({ error: 'La description a changé depuis la proposition; créez-en une nouvelle.' });
      }
      updatedCompany = currentCompany;
    }

    const audited = await logAuditEvent(req, {
      companyId,
      actorId: resolved.user._id,
      action: 'company.update',
      entityType: 'company',
      entityId: companyId,
      actionProposalId: proposal._id,
      changedFields: ['description'],
    });
    if (!audited) return res.status(503).json({ error: 'Modification appliquée; journalisation en attente.' });

    const completed = await AIActionProposal.findOneAndUpdate(
      { _id: proposal._id, status: 'approved' },
      { $set: { status: 'executed', executedAt: new Date(), lastErrorCode: '' } },
      { new: true },
    );
    if (!completed) {
      const latest = await AIActionProposal.findById(proposal._id).select('status traceId').lean();
      if (latest?.status !== 'executed') return res.status(409).json({ error: 'La proposition a changé pendant son exécution.' });
    }
    return res.json({ success: true, data: { version: 1, traceId: proposal.traceId, status: 'executed', description: updatedCompany.description } });
  } catch {
    return res.status(500).json({ error: 'Impossible d’appliquer cette proposition.' });
  }
});

router.post('/companies/:companyId/chat', authMiddleware, async (req, res) => {
  const { companyId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
  }
  const conversationId = String(req.body?.conversationId || '').trim();
  if (conversationId && !mongoose.Types.ObjectId.isValid(conversationId)) {
    return res.status(400).json({ error: 'Identifiant de conversation invalide.' });
  }
  let question;
  try {
    question = normalizeAssistantQuestion({ message: req.body?.message, messages: req.body?.messages });
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message });
  }

  if (!allowRequest(req.user.uid)) {
    return res.status(429).json({ error: 'Trop de demandes. Réessayez dans une minute.' });
  }

  const requestedLanguage = String(req.body?.language || 'fr').trim().toLowerCase();
  const language = /^[a-z]{2,3}$/.test(requestedLanguage) ? requestedLanguage : 'fr';

  try {
    const resolved = await resolveAssistantOwner(req, res, companyId);
    if (!resolved) return;
    const { access, user } = resolved;
    let history = [];
    if (conversationId) {
      const saved = await loadAssistantConversation({ companyId, ownerId: user._id, conversationId });
      if (!saved) return res.status(404).json({ error: 'Conversation introuvable ou expirée.' });
      history = saved.messages.map((item) => ({ role: item.role, content: item.content }));
    }

    const company = await Company.findById(companyId)
      .select('name description location categoryId categoryIds businessTypeId services')
      .lean();
    if (!company) return res.status(404).json({ error: 'Entreprise introuvable.' });

    const businessTypeKey = String(company.businessTypeId || company.categoryId || '').trim();
    const since = new Date(Date.now() - (90 * 24 * 60 * 60 * 1000));
    const canReadSales = access.isOwner || hasPermission(access.role, 'orders:read');
    const [businessType, appointmentRows, salesRows] = await Promise.all([
      BusinessType.findOne({ key: businessTypeKey, active: true }).select('labels').lean(),
      Appointment.aggregate([
        {
          $match: {
            companyId: new mongoose.Types.ObjectId(companyId),
            createdAt: { $gte: since },
          },
        },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      canReadSales ? SalesOrder.aggregate([
        {
          $match: {
            companyId: new mongoose.Types.ObjectId(companyId),
            createdAt: { $gte: since },
            status: { $ne: 'cancelled' },
          },
        },
        {
          $group: {
            _id: '$currency',
            orderCount: { $sum: 1 },
            paidOrderCount: {
              $sum: {
                $cond: [{ $in: ['$paymentStatus', ['paid', 'partially_paid']] }, 1, 0],
              },
            },
            collectedMinor: {
              $sum: {
                $cond: [
                  { $in: ['$paymentStatus', ['paid', 'partially_paid']] },
                  { $ifNull: ['$paidMinor', 0] },
                  0,
                ],
              },
            },
          },
        },
      ]) : Promise.resolve([]),
    ]);

    const appointments = { total: 0, pending: 0, accepted: 0, completed: 0, rejected: 0, cancelled: 0 };
    appointmentRows.forEach((row) => {
      const status = String(row?._id || 'pending').toLowerCase();
      const count = Number(row?.count) || 0;
      appointments.total += count;
      if (Object.prototype.hasOwnProperty.call(appointments, status)) appointments[status] += count;
    });

    const context = {
      business: {
        name: String(company.name || '').slice(0, 100),
        description: String(company.description || '').slice(0, 500),
        location: String(company.location || '').slice(0, 120),
        businessType: businessType?.labels?.[language] || businessType?.labels?.en || businessTypeKey,
        services: (Array.isArray(company.services) ? company.services : [])
          .slice(0, 12)
          .map((service) => ({
            name: String(service?.name || '').slice(0, 80),
            description: String(service?.description || '').slice(0, 180),
          }))
          .filter((service) => service.name),
      },
      period: 'last 90 days',
      appointments,
      ...(canReadSales ? { sales: normalizeSalesSummary(salesRows) } : {}),
    };

    const messages = [...history, { role: 'user', content: question }];
    const answer = await generateBusinessAnswer({ messages, context, language });
    const conversation = await persistAssistantTurn({
      companyId,
      ownerId: user._id,
      conversationId: conversationId || null,
      question,
      answer,
    });
    return res.json({ success: true, data: { answer, conversationId: conversation._id } });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 502;
    return res.status(status).json({ error: error.message || 'Impossible de répondre pour le moment.' });
  }
});

module.exports = router;