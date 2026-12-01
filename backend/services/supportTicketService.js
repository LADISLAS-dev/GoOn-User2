const CLIENT_CATEGORIES = new Set(['account', 'order', 'payment', 'refund', 'store', 'general']);
const PROFESSIONAL_CATEGORIES = new Set(['store', 'products', 'services', 'payment', 'business_profile', 'technical', 'general']);
const TICKET_STATUSES = new Set(['new', 'open', 'awaiting_support', 'awaiting_requester', 'resolved', 'closed']);
const TICKET_PRIORITIES = new Set(['low', 'normal', 'high', 'urgent']);
const RELATED_ENTITY_TYPES = new Set(['', 'order', 'payment', 'store']);

function invalidInput(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function normalizeNewTicket(input = {}, requesterType) {
  if (!['client', 'professional'].includes(requesterType)) {
    throw invalidInput('Type de demande invalide.');
  }

  const categories = requesterType === 'professional' ? PROFESSIONAL_CATEGORIES : CLIENT_CATEGORIES;
  const subject = String(input.subject || '').trim();
  const body = String(input.body || '').trim();
  const category = String(input.category || '').trim().toLowerCase();
  const relatedEntityType = String(input.relatedEntityType || '').trim().toLowerCase();
  const relatedEntityId = String(input.relatedEntityId || '').trim();

  if (subject.length < 4 || subject.length > 120) throw invalidInput('Le sujet doit contenir entre 4 et 120 caractères.');
  if (body.length < 10 || body.length > 5000) throw invalidInput('Le message doit contenir entre 10 et 5000 caractères.');
  if (!categories.has(category)) throw invalidInput('La catégorie ne correspond pas au type de demande.');
  if (!RELATED_ENTITY_TYPES.has(relatedEntityType)) throw invalidInput('Le type de ressource associée est invalide.');
  if (relatedEntityId.length > 128 || (relatedEntityId && !relatedEntityType)) {
    throw invalidInput('La ressource associée est invalide.');
  }

  return { subject, body, category, relatedEntityType, relatedEntityId };
}

function normalizeReplyBody(value) {
  const body = String(value || '').trim();
  if (body.length < 1 || body.length > 5000) throw invalidInput('La réponse doit contenir entre 1 et 5000 caractères.');
  return body;
}

function statusAfterRequesterReply(currentStatus) {
  if (currentStatus === 'closed') {
    const error = new Error('Cette demande est fermée.');
    error.status = 409;
    throw error;
  }
  return 'awaiting_support';
}

function statusAfterSupportReply(currentStatus) {
  if (currentStatus === 'closed') {
    const error = new Error('Cette demande est fermée. Rouvrez-la avant de répondre.');
    error.status = 409;
    throw error;
  }
  return 'awaiting_requester';
}

function normalizeAdminTicketPatch(input = {}) {
  const patch = {};
  if (input.status !== undefined) {
    const status = String(input.status || '').trim().toLowerCase();
    if (!TICKET_STATUSES.has(status)) throw invalidInput('Statut de ticket invalide.');
    patch.status = status;
  }
  if (input.priority !== undefined) {
    const priority = String(input.priority || '').trim().toLowerCase();
    if (!TICKET_PRIORITIES.has(priority)) throw invalidInput('Priorité de ticket invalide.');
    patch.priority = priority;
  }
  if (input.assignToMe !== undefined) {
    if (typeof input.assignToMe !== 'boolean') throw invalidInput('La valeur d’assignation est invalide.');
    patch.assignToMe = input.assignToMe;
  }
  if (input.assignedTo !== undefined) {
    const assignedTo = input.assignedTo === null ? '' : String(input.assignedTo).trim();
    if (assignedTo && !/^[a-f\d]{24}$/i.test(assignedTo)) throw invalidInput('Identifiant d’agent invalide.');
    patch.assignedTo = assignedTo || null;
  }
  if (!Object.keys(patch).length) throw invalidInput('Aucune modification de ticket valide.');
  return patch;
}

function validateAdminTicketStatusTransition(currentStatus, nextStatus, { supportHasLastMessage = false } = {}) {
  if (currentStatus === nextStatus) return;
  if (currentStatus === 'closed' && nextStatus !== 'open') {
    throw invalidInput('Cette demande est fermée. Rouvrez-la avant de modifier son statut.');
  }
  if (nextStatus === 'closed' && currentStatus !== 'resolved') {
    throw invalidInput('Résolvez la demande avant de la clôturer.');
  }
  if (nextStatus === 'awaiting_requester' && !supportHasLastMessage) {
    throw invalidInput('Envoyez une réponse au demandeur avant d’attendre sa réponse.');
  }
}

function canAccessRequesterTicket(ticket, { userId, requesterType, companyId } = {}) {
  if (!ticket || !userId || ticket.requesterType !== requesterType) return false;
  if (requesterType === 'professional') {
    return Boolean(companyId && String(ticket.companyId || '') === String(companyId));
  }
  return String(ticket.requesterId || '') === String(userId);
}

function serializeSupportTicket(ticket) {
  if (!ticket) return null;
  const serialized = typeof ticket.toObject === 'function' ? ticket.toObject() : { ...ticket };
  serialized.messages = (serialized.messages || []).map((message) => ({
    ...message,
    attachments: (message.attachments || []).map(({ publicId, ...attachment }) => attachment),
  }));
  return serialized;
}

module.exports = {
  CLIENT_CATEGORIES,
  PROFESSIONAL_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  canAccessRequesterTicket,
  normalizeAdminTicketPatch,
  normalizeNewTicket,
  normalizeReplyBody,
  serializeSupportTicket,
  statusAfterRequesterReply,
  statusAfterSupportReply,
  validateAdminTicketStatusTransition,
};