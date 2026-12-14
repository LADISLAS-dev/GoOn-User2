const express = require('express');
const mongoose = require('mongoose');
const fs = require('fs').promises;
const SupportTicket = require('../models/SupportTicket');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');
const supportAttachmentUpload = require('../middleware/supportAttachmentUpload');
const { resolveCompanyAccess } = require('../services/rbacService');
const {
  downloadSupportAttachment,
  removePrivateDocument,
  storeSupportAttachment,
} = require('../services/supportAttachmentService');
const {
  canAccessRequesterTicket,
  normalizeNewTicket,
  normalizeReplyBody,
  serializeSupportTicket,
  statusAfterRequesterReply,
} = require('../services/supportTicketService');

const router = express.Router();
router.use(authMiddleware);

function receiveAttachment(req, res, next) {
  supportAttachmentUpload.single('file')(req, res, (error) => {
    if (!error) return next();
    const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return res.status(status).json({ error: error.message || 'Impossible de recevoir la pièce jointe.' });
  });
}

async function loadRequester(req, res) {
  const requester = await User.findOne({ firebaseUid: req.user?.uid }).select('_id name email');
  if (!requester) res.status(401).json({ error: 'Le compte doit être initialisé dans GoOn.' });
  return requester;
}

async function loadCompanyAccess(req, res, companyId) {
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    return null;
  }
  const access = await resolveCompanyAccess({
    firebaseUid: req.user?.uid,
    companyId,
    permission: 'modules:read',
  });
  if (access.error) {
    res.status(access.error.status).json({ error: access.error.message });
    return null;
  }
  return access;
}

async function loadRequesterTicket(req, res, ticketId) {
  if (!mongoose.Types.ObjectId.isValid(ticketId)) {
    res.status(400).json({ error: 'Identifiant de ticket invalide.' });
    return null;
  }
  const ticket = await SupportTicket.findById(ticketId).select('+messages.attachments.publicId');
  if (!ticket) {
    res.status(404).json({ error: 'Ticket introuvable.' });
    return null;
  }
  const requester = await loadRequester(req, res);
  if (!requester) return null;

  if (ticket.requesterType === 'professional') {
    const access = await loadCompanyAccess(req, res, ticket.companyId);
    if (!access || String(access.company._id) !== String(ticket.companyId)) return null;
    if (!canAccessRequesterTicket(ticket, {
      userId: requester._id,
      requesterType: 'professional',
      companyId: access.company._id,
    })) {
      res.status(403).json({ error: 'Accès refusé à ce ticket.' });
      return null;
    }
  } else if (!canAccessRequesterTicket(ticket, { userId: requester._id, requesterType: 'client' })) {
    res.status(403).json({ error: 'Accès refusé à ce ticket.' });
    return null;
  }

  return { ticket, requester };
}

function addTicketEvent(ticket, { actorId, actorType, action, fromStatus = '', toStatus = '', details = '' }) {
  ticket.events.push({ actorId, actorType, action, fromStatus, toStatus, details });
  ticket.lastActivityAt = new Date();
}

router.get('/tickets/mine', async (req, res) => {
  try {
    const requesterType = String(req.query.requesterType || 'client').trim().toLowerCase();
    if (!['client', 'professional'].includes(requesterType)) {
      return res.status(400).json({ error: 'Type de demande invalide.' });
    }
    const requester = await loadRequester(req, res);
    if (!requester) return;

    const filter = { requesterType };
    if (requesterType === 'professional') {
      const access = await loadCompanyAccess(req, res, req.query.companyId);
      if (!access) return;
      filter.companyId = access.company._id;
    } else {
      filter.requesterId = requester._id;
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const [tickets, total] = await Promise.all([
      SupportTicket.find(filter).sort({ lastActivityAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      SupportTicket.countDocuments(filter),
    ]);
    return res.json({
      success: true,
      data: tickets.map(serializeSupportTicket),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible de charger les demandes.' });
  }
});

router.post('/tickets', async (req, res) => {
  try {
    const requesterType = String(req.body?.requesterType || 'client').trim().toLowerCase();
    const requester = await loadRequester(req, res);
    if (!requester) return;

    let companyId = null;
    if (requesterType === 'professional') {
      const access = await loadCompanyAccess(req, res, req.body?.companyId);
      if (!access) return;
      companyId = access.company._id;
    }

    const input = normalizeNewTicket(req.body, requesterType);
    const ticket = await SupportTicket.create({
      requesterId: requester._id,
      requesterType,
      companyId,
      ...input,
      messages: [{ authorId: requester._id, authorType: requesterType, body: input.body }],
      events: [{ actorId: requester._id, actorType: requesterType, action: 'ticket.created' }],
      lastActivityAt: new Date(),
    });
    return res.status(201).json({ success: true, data: serializeSupportTicket(ticket) });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible de créer la demande.' });
  }
});

router.get('/tickets/:ticketId', async (req, res) => {
  try {
    const result = await loadRequesterTicket(req, res, req.params.ticketId);
    if (!result) return;
    return res.json({ success: true, data: serializeSupportTicket(result.ticket) });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible de charger la demande.' });
  }
});

router.post('/tickets/:ticketId/messages', async (req, res) => {
  try {
    const result = await loadRequesterTicket(req, res, req.params.ticketId);
    if (!result) return;
    const { ticket, requester } = result;
    const body = normalizeReplyBody(req.body?.body);
    const fromStatus = ticket.status;
    ticket.messages.push({ authorId: requester._id, authorType: ticket.requesterType, body });
    ticket.status = statusAfterRequesterReply(ticket.status);
    ticket.resolvedAt = null;
    ticket.closedAt = null;
    addTicketEvent(ticket, {
      actorId: requester._id,
      actorType: ticket.requesterType,
      action: 'message.added',
      fromStatus,
      toStatus: ticket.status,
    });
    await ticket.save();
    const messageId = ticket.messages[ticket.messages.length - 1]._id;
    return res.status(201).json({ success: true, data: serializeSupportTicket(ticket), messageId });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible d’envoyer la réponse.' });
  }
});

router.post('/tickets/:ticketId/messages/:messageId/attachments', receiveAttachment, async (req, res) => {
  let storedAttachment;
  try {
    const result = await loadRequesterTicket(req, res, req.params.ticketId);
    if (!result) return;
    const message = result.ticket.messages.id(req.params.messageId);
    if (!message || String(message.authorId || '') !== String(result.requester._id)) {
      return res.status(404).json({ error: 'Message introuvable.' });
    }
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' });
    if (message.attachments.length >= 5) return res.status(400).json({ error: 'Maximum 5 pièces jointes par message.' });

    storedAttachment = await storeSupportAttachment(req.file);
    message.attachments.push(storedAttachment);
    addTicketEvent(result.ticket, {
      actorId: result.requester._id,
      actorType: result.ticket.requesterType,
      action: 'attachment.added',
    });
    await result.ticket.save();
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
    const result = await loadRequesterTicket(req, res, req.params.ticketId);
    if (!result) return;
    const message = result.ticket.messages.id(req.params.messageId);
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