const express = require('express');
const mongoose = require('mongoose');
const fs = require('fs').promises;
const SupportTicket = require('../models/SupportTicket');
const User = require('../models/User');
const Company = require('../models/company');
const superAdminMiddleware = require('../middleware/superAdminMiddleware');
const supportAttachmentUpload = require('../middleware/supportAttachmentUpload');
const notificationEngine = require('../services/notificationEngine').notificationEngine;
const { normalizeLanguage } = require('../utils/notificationLocalization');
const {
  normalizeAdminTicketPatch,
  normalizeReplyBody,
  serializeSupportTicket,
  statusAfterSupportReply,
  validateAdminTicketStatusTransition,
} = require('../services/supportTicketService');
const { downloadSupportAttachment, removePrivateDocument, storeSupportAttachment } = require('../services/supportAttachmentService');

const router = express.Router();
router.use(superAdminMiddleware);

function receiveAttachment(req, res, next) {
  supportAttachmentUpload.single('file')(req, res, (error) => {
    if (!error) return next();
    const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return res.status(status).json({ error: error.message || 'Impossible de recevoir la pièce jointe.' });
  });
}

async function loadAdminActor(req) {
  return User.findOne({ firebaseUid: req.user?.uid }).select('_id name email');
}

function addTicketEvent(ticket, { actorId, action, fromStatus = '', toStatus = '', details = '' }) {
  ticket.events.push({ actorId, actorType: 'support', action, fromStatus, toStatus, details });
  ticket.lastActivityAt = new Date();
}

const SUPPORT_STATUS_LABELS = {
  fr: {
    new: 'nouvelle',
    open: 'ouverte',
    awaiting_support: 'en attente de notre équipe',
    awaiting_requester: 'en attente de votre réponse',
    resolved: 'résolue',
    closed: 'fermée',
  },
  en: {
    new: 'new',
    open: 'open',
    awaiting_support: 'waiting for our team',
    awaiting_requester: 'waiting for your reply',
    resolved: 'resolved',
    closed: 'closed',
  },
};

const SUPPORT_COPY = {
  fr: {
    statusUpdate: ({ subject, statusLabel }) => ({
      title: 'Mise à jour de votre demande GoOn',
      message: `La demande « ${subject} » est maintenant ${statusLabel}.`,
    }),
    reply: ({ subject }) => ({
      title: 'Réponse de GoOn Support',
      message: `Une réponse est disponible pour « ${subject} ».`,
    }),
  },
  en: {
    statusUpdate: ({ subject, statusLabel }) => ({
      title: 'GoOn request update',
      message: `Your request “${subject}” is now ${statusLabel}.`,
    }),
    reply: ({ subject }) => ({
      title: 'Reply from GoOn Support',
      message: `A reply is available for “${subject}”.`,
    }),
  },
};

function supportLanguage(language) {
  return normalizeLanguage(language) === 'fr' ? 'fr' : 'en';
}

async function notifyRequester(ticket, buildCopy) {
  const receiver = await User.findById(ticket.requesterId).select('_id language');
  if (!receiver) return;
  const copy = buildCopy(supportLanguage(receiver.language));
  const title = copy.title;
  const body = copy.message;
  try {
    await notificationEngine.notify({
      receiver,
      notification: {
        title,
        message: body,
        type: 'support_reply',
        senderType: 'system',
        senderName: 'GoOn Support',
        priority: 'normal',
      },
      data: {
        targetType: 'SUPPORT',
        targetId: String(ticket._id),
        supportTicketId: String(ticket._id),
        requesterType: ticket.requesterType,
      },
      push: { title, body },
    });
  } catch (error) {
    console.warn('Support notification failed:', error?.message || error);
  }
}

function buildTicketFilter(query) {
  const filter = {};
  for (const field of ['requesterType', 'status', 'priority', 'category']) {
    if (query[field]) filter[field] = String(query[field]).trim();
  }
  if (query.companyId) {
    if (!mongoose.Types.ObjectId.isValid(query.companyId)) throw Object.assign(new Error('Identifiant d’entreprise invalide.'), { status: 400 });
    filter.companyId = new mongoose.Types.ObjectId(query.companyId);
  }
  if (query.assignedTo === 'unassigned') {
    filter.assignedTo = null;
  } else if (query.assignedTo) {
    if (!mongoose.Types.ObjectId.isValid(query.assignedTo)) throw Object.assign(new Error('Identifiant d’agent invalide.'), { status: 400 });
    filter.assignedTo = new mongoose.Types.ObjectId(query.assignedTo);
  }
  const dateRange = {};
  for (const [field, operator] of [['dateFrom', '$gte'], ['dateTo', '$lt']]) {
    if (!query[field]) continue;
    const rawDate = String(query[field]).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) throw Object.assign(new Error('Format de date invalide.'), { status: 400 });
    const date = new Date(`${rawDate}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime())) throw Object.assign(new Error('Date invalide.'), { status: 400 });
    if (operator === '$lt') date.setUTCDate(date.getUTCDate() + 1);
    dateRange[operator] = date;
  }
  if (dateRange.$gte && dateRange.$lt && dateRange.$gte >= dateRange.$lt) throw Object.assign(new Error('La période de dates est invalide.'), { status: 400 });
  if (Object.keys(dateRange).length) filter.lastActivityAt = dateRange;
  const search = String(query.q || '').trim().slice(0, 100);
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { subject: new RegExp(escaped, 'i') },
      { relatedEntityId: new RegExp(escaped, 'i') },
    ];
  }
  return filter;
}

router.get('/summary', async (_req, res) => {
  try {
    const [total, newTickets, awaitingSupport, awaitingRequester, urgent] = await Promise.all([
      SupportTicket.countDocuments(),
      SupportTicket.countDocuments({ status: 'new' }),
      SupportTicket.countDocuments({ status: { $in: ['new', 'open', 'awaiting_support'] } }),
      SupportTicket.countDocuments({ status: 'awaiting_requester' }),
      SupportTicket.countDocuments({ priority: 'urgent', status: { $nin: ['resolved', 'closed'] } }),
    ]);
    return res.json({ success: true, data: { total, newTickets, awaitingSupport, awaitingRequester, urgent } });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les indicateurs du support.' });
  }
});

router.get('/filters', async (req, res) => {
  try {
    const [companyIds, assignedIds] = await Promise.all([
      SupportTicket.distinct('companyId', { companyId: { $ne: null } }),
      SupportTicket.distinct('assignedTo', { assignedTo: { $ne: null } }),
    ]);
    const adminUids = [...new Set([
      ...superAdminMiddleware.parseSuperAdminUids(),
      String(req.user?.uid || ''),
    ].filter(Boolean))];
    const [companies, assignedAgents, superAdmins] = await Promise.all([
      Company.find({ _id: { $in: companyIds } }).select('_id name').sort({ name: 1 }).limit(200).lean(),
      User.find({ _id: { $in: assignedIds } }).select('_id name email').sort({ name: 1 }).lean(),
      User.find({ firebaseUid: { $in: adminUids } }).select('_id name email').sort({ name: 1 }).lean(),
    ]);
    const agentsById = new Map([...assignedAgents, ...superAdmins].map((agent) => [String(agent._id), agent]));
    return res.json({ success: true, data: { companies, agents: [...agentsById.values()] } });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les filtres du support.' });
  }
});

router.get('/tickets', async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
    const filter = buildTicketFilter(req.query);
    const [tickets, total] = await Promise.all([
      SupportTicket.find(filter)
        .populate('requesterId', 'name email')
        .populate('companyId', 'name')
        .populate('assignedTo', 'name email')
        .sort({ lastActivityAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      SupportTicket.countDocuments(filter),
    ]);
    return res.json({
      success: true,
      data: tickets.map(serializeSupportTicket),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les tickets.' });
  }
});

router.get('/tickets/:ticketId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.ticketId)) return res.status(400).json({ error: 'Identifiant de ticket invalide.' });
    const ticket = await SupportTicket.findById(req.params.ticketId)
      .select('+messages.attachments.publicId')
      .populate('requesterId', 'name email')
      .populate('companyId', 'name')
      .populate('assignedTo', 'name email')
      .lean();
    if (!ticket) return res.status(404).json({ error: 'Ticket introuvable.' });
    return res.json({ success: true, data: serializeSupportTicket(ticket) });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger le ticket.' });
  }
});

router.patch('/tickets/:ticketId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.ticketId)) return res.status(400).json({ error: 'Identifiant de ticket invalide.' });
    const patch = normalizeAdminTicketPatch(req.body);
    const actor = await loadAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Le compte administrateur doit être initialisé dans GoOn.' });
    const ticket = await SupportTicket.findById(req.params.ticketId);
    if (!ticket) return res.status(404).json({ error: 'Ticket introuvable.' });

    const fromStatus = ticket.status;
    const statusChanged = Boolean(patch.status && patch.status !== ticket.status);
    const priorityChanged = Boolean(patch.priority && patch.priority !== ticket.priority);
    const currentAssigneeId = String(ticket.assignedTo || '');
    let nextAssigneeId = currentAssigneeId;
    if (patch.assignToMe !== undefined) nextAssigneeId = patch.assignToMe ? String(actor._id) : '';
    if (patch.assignedTo !== undefined) nextAssigneeId = String(patch.assignedTo || '');
    const assigneeChanged = nextAssigneeId !== currentAssigneeId;

    if (!statusChanged && !priorityChanged && !assigneeChanged) {
      await ticket.populate('assignedTo', 'name email');
      return res.json({ success: true, data: serializeSupportTicket(ticket) });
    }
    if (statusChanged) {
      validateAdminTicketStatusTransition(ticket.status, patch.status, {
        supportHasLastMessage: ticket.messages[ticket.messages.length - 1]?.authorType === 'support',
      });
      ticket.status = patch.status;
    }
    if (priorityChanged) ticket.priority = patch.priority;
    if (patch.assignToMe !== undefined) ticket.assignedTo = patch.assignToMe ? actor._id : null;
    if (patch.assignedTo !== undefined) {
      if (patch.assignedTo === null) {
        ticket.assignedTo = null;
      } else {
        const allowedUids = [...new Set([
          ...superAdminMiddleware.parseSuperAdminUids(),
          String(req.user?.uid || ''),
        ].filter(Boolean))];
        const assignee = await User.findOne({ _id: patch.assignedTo, firebaseUid: { $in: allowedUids } }).select('_id');
        if (!assignee) return res.status(400).json({ error: 'Cet agent Super Admin est introuvable.' });
        ticket.assignedTo = assignee._id;
      }
    }
    if (statusChanged && patch.status === 'resolved') {
      ticket.resolvedAt = ticket.resolvedAt || new Date();
      ticket.closedAt = null;
    } else if (statusChanged && patch.status === 'closed') {
      ticket.resolvedAt = ticket.resolvedAt || new Date();
      ticket.closedAt = ticket.closedAt || new Date();
    } else if (statusChanged) {
      ticket.resolvedAt = null;
      ticket.closedAt = null;
    }

    addTicketEvent(ticket, {
      actorId: actor._id,
      action: 'ticket.updated',
      fromStatus,
      toStatus: ticket.status,
      details: [statusChanged && 'status', priorityChanged && 'priority', assigneeChanged && 'assignment'].filter(Boolean).join(', '),
    });
    await ticket.save();
    await ticket.populate('assignedTo', 'name email');
    if (statusChanged) {
      await notifyRequester(ticket, (language) => SUPPORT_COPY[language].statusUpdate({
        subject: ticket.subject,
        statusLabel: SUPPORT_STATUS_LABELS[language][ticket.status] || ticket.status,
      }));
    }
    return res.json({ success: true, data: serializeSupportTicket(ticket) });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible de mettre à jour le ticket.' });
  }
});

router.post('/tickets/:ticketId/messages', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.ticketId)) return res.status(400).json({ error: 'Identifiant de ticket invalide.' });
    const actor = await loadAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Le compte administrateur doit être initialisé dans GoOn.' });
    const ticket = await SupportTicket.findById(req.params.ticketId);
    if (!ticket) return res.status(404).json({ error: 'Ticket introuvable.' });
    const body = normalizeReplyBody(req.body?.body);
    const fromStatus = ticket.status;
    ticket.messages.push({ authorId: actor._id, authorType: 'support', body });
    ticket.status = statusAfterSupportReply(ticket.status);
    ticket.resolvedAt = null;
    ticket.closedAt = null;
    addTicketEvent(ticket, { actorId: actor._id, action: 'message.added', fromStatus, toStatus: ticket.status });
    await ticket.save();
    await notifyRequester(ticket, (language) => SUPPORT_COPY[language].reply({ subject: ticket.subject }));
    return res.status(201).json({ success: true, data: serializeSupportTicket(ticket) });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible d’envoyer la réponse.' });
  }
});

router.post('/tickets/:ticketId/messages/:messageId/attachments', receiveAttachment, async (req, res) => {
  let storedAttachment;
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.ticketId)) return res.status(400).json({ error: 'Identifiant de ticket invalide.' });
    const actor = await loadAdminActor(req);
    if (!actor) return res.status(401).json({ error: 'Le compte administrateur doit être initialisé dans GoOn.' });
    const ticket = await SupportTicket.findById(req.params.ticketId).select('+messages.attachments.publicId');
    if (!ticket) return res.status(404).json({ error: 'Ticket introuvable.' });
    const message = ticket.messages.id(req.params.messageId);
    if (!message || String(message.authorId || '') !== String(actor._id)) return res.status(404).json({ error: 'Message introuvable.' });
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' });
    if (message.attachments.length >= 5) return res.status(400).json({ error: 'Maximum 5 pièces jointes par message.' });

    storedAttachment = await storeSupportAttachment(req.file);
    message.attachments.push(storedAttachment);
    addTicketEvent(ticket, { actorId: actor._id, action: 'attachment.added' });
    await ticket.save();
    const { publicId, ...safeAttachment } = message.attachments[message.attachments.length - 1].toObject();
    return res.status(201).json({ success: true, data: safeAttachment });
  } catch (error) {
    if (storedAttachment?.publicId) await removePrivateDocument(storedAttachment.publicId).catch(() => {});
    return res.status(error.status || 500).json({ error: error.message || 'Impossible d’ajouter la pièce jointe.' });
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
  }
});

router.get('/tickets/:ticketId/messages/:messageId/attachments/:attachmentId/download', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.ticketId)) return res.status(400).json({ error: 'Identifiant de ticket invalide.' });
    const ticket = await SupportTicket.findById(req.params.ticketId).select('+messages.attachments.publicId');
    if (!ticket) return res.status(404).json({ error: 'Ticket introuvable.' });
    const message = ticket.messages.id(req.params.messageId);
    const attachment = message?.attachments.id(req.params.attachmentId);
    if (!attachment) return res.status(404).json({ error: 'Pièce jointe introuvable.' });
    const download = await downloadSupportAttachment(attachment.publicId, attachment.format);
    const filename = String(attachment.name || `piece-jointe.${attachment.format || 'bin'}`).replace(/[\r\n]/g, '_');
    res.set({
      'Cache-Control': 'private, no-store',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Content-Length': String(download.buffer.length),
      'Content-Type': attachment.mimeType || download.contentType,
      'X-Content-Type-Options': 'nosniff',
    });
    return res.send(download.buffer);
  } catch (error) {
    return res.status(error.status || 503).json({ error: error.message || 'Impossible de préparer le téléchargement.' });
  }
});

module.exports = router;