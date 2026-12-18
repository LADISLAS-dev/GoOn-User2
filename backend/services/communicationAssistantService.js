const { checkSmsConsent } = require('./integrationMessagingService');
const {
  asArray,
  findOneLean,
  isValidObjectId,
  normalizeNow,
  safeFindOneLean,
  toPlain,
} = require('./aiAction/actionCore');

function normalizePhoneDigits(value) {
  return String(value || '').replace(/[^\d+]/g, '');
}

function buildSmsBody({ body = '', template = '', customerName = '', meetingTitle = '', date = '', language = 'fr' } = {}) {
  const explicit = String(body || '').trim();
  if (explicit) return explicit.slice(0, 480);
  const lang = String(language || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr';
  if (template === 'appointment_reminder') {
    return (lang === 'en'
      ? `Hello ${customerName || ''}, reminder of your appointment${date ? ` on ${date}` : ''}.`.trim()
      : `Bonjour ${customerName || ''}, rappel de votre rendez-vous${date ? ` le ${date}` : ''}.`.trim()).slice(0, 480);
  }
  if (template === 'meeting_follow_up') {
    return (lang === 'en'
      ? `Hello ${customerName || ''}, thank you for the meeting${meetingTitle ? ` "${meetingTitle}"` : ''}. We will follow up shortly.`
      : `Bonjour ${customerName || ''}, merci pour la réunion${meetingTitle ? ` « ${meetingTitle} »` : ''}. Nous revenons vers vous rapidement.`).slice(0, 480);
  }
  return (lang === 'en'
    ? 'Hello, a follow-up from GoOn is waiting for you.'
    : 'Bonjour, un suivi GoOn vous attend.').slice(0, 480);
}

async function resolveConsent({ companyId, phone, checkConsent = checkSmsConsent }) {
  if (typeof checkConsent !== 'function') return { optedIn: false, consentAt: null, optOutAt: null };
  try {
    return await checkConsent({ companyId, phone }) || { optedIn: false, consentAt: null, optOutAt: null };
  } catch (_) {
    return { optedIn: false, consentAt: null, optOutAt: null };
  }
}

async function createSmsDraft({
  companyId,
  userId,
  customer = null,
  customerId = null,
  to = '',
  body = '',
  template = 'meeting_follow_up',
  language = 'fr',
  consentRequired = true,
  consentGranted = false,
  strict = false,
  checkConsent = null,
  models = null,
  now = new Date(),
} = {}) {
  const at = normalizeNow(now);
  const recipient = normalizePhoneDigits(to || customer?.phone || '');
  const message = buildSmsBody({
    body,
    template,
    customerName: customer?.name || '',
    meetingTitle: '',
    date: '',
    language,
  });
  if (!recipient) {
    const error = new Error('Un numéro de téléphone est requis pour le brouillon SMS.');
    error.status = 400;
    error.code = 'SMS_RECIPIENT_REQUIRED';
    throw error;
  }
  let consent = { optedIn: false, consentAt: null, optOutAt: null };
  if (typeof checkConsent === 'function') {
    consent = await resolveConsent({ companyId, phone: recipient, checkConsent });
  } else if (models?.SmsConsent && typeof models.SmsConsent.findOne === 'function') {
    try {
      let query = models.SmsConsent.findOne({ companyId: String(companyId), phone: recipient });
      if (query && typeof query.lean === 'function') query = query.lean();
      const row = await query;
      if (row) consent = { optedIn: row.optedIn === true, consentAt: row.consentAt || null, optOutAt: row.optOutAt || null };
    } catch (_) {
      consent = { optedIn: false, consentAt: null, optOutAt: null };
    }
  } else {
    consent = await resolveConsent({ companyId, phone: recipient, checkConsent: checkSmsConsent });
  }
  const consentVerified = Boolean(consent.optedIn || consentGranted === true);
  if (consentRequired && strict && !consentVerified) {
    const error = new Error('Le destinataire n’a pas donné son accord pour recevoir des SMS.');
    error.status = 403;
    error.code = 'SMS_CONSENT_REQUIRED';
    throw error;
  }
  return {
    channel: 'sms',
    to: recipient,
    body: message,
    language: String(language || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr',
    customerId: customerId || customer?._id || null,
    consent: {
      required: consentRequired === true,
      verified: consentVerified,
      optedIn: Boolean(consent.optedIn),
      consentAt: consent.consentAt || null,
      optOutAt: consent.optOutAt || null,
    },
    warning: consentRequired && !consentVerified
      ? 'Consentement SMS manquant : l’envoi sera bloqué tant que le destinataire n’a pas donné son accord.'
      : '',
    requiresValidation: true,
    externalSendPerformed: false,
    autoSend: false,
    aiAuthor: 'GoOn AI',
    generatedAt: at.toISOString(),
    aiDisclosure: 'Brouillon SMS généré par GoOn AI. Consentement et validation explicite obligatoires avant envoi.',
  };
}

function createNotificationDraft({
  companyId,
  userId,
  receiverId = '',
  title = '',
  message = '',
  priority = 'normal',
  channel = 'notification',
  language = 'fr',
  now = new Date(),
} = {}) {
  const at = normalizeNow(now);
  const cleanTitle = String(title || (channel === 'reminder' ? 'Rappel GoOn AI' : 'Notification GoOn AI')).trim().slice(0, 120);
  const cleanMessage = String(message || '').trim().slice(0, 1000);
  if (!cleanMessage) {
    const error = new Error('Le message de la notification est obligatoire.');
    error.status = 400;
    error.code = 'NOTIFICATION_MESSAGE_REQUIRED';
    throw error;
  }
  return {
    channel: channel === 'push' ? 'push' : channel === 'reminder' ? 'reminder' : 'notification',
    companyId: String(companyId || ''),
    userId: String(userId || ''),
    receiverId: receiverId || userId || null,
    title: cleanTitle,
    message: cleanMessage,
    priority: ['low', 'normal', 'high', 'critical'].includes(priority) ? priority : 'normal',
    language: String(language || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr',
    requiresConsent: false,
    consentNote: 'Notification interne GoOn : aucun envoi externe sans validation.',
    requiresValidation: true,
    externalSendPerformed: false,
    autoSend: false,
    aiAuthor: 'GoOn AI',
    generatedAt: at.toISOString(),
    aiDisclosure: 'Brouillon de notification interne généré par GoOn AI.',
  };
}

async function listCommunicationHistory({
  companyId,
  userId = null,
  channel = '',
  limit = 50,
  models = {},
} = {}) {
  const Model = models.AIAgentAction;
  if (!Model || typeof Model.find !== 'function') return [];
  const filter = {
    companyId: String(companyId),
    actionType: { $in: ['send_email', 'send_sms', 'send_notification', 'create_reminder'] },
  };
  if (userId) filter.userId = String(userId);
  if (['email', 'sms', 'push', 'notification', 'reminder'].includes(channel)) {
    filter['metadata.channel'] = channel;
  }
  let query = Model.find(filter);
  if (query && typeof query.sort === 'function') query = query.sort({ createdAt: -1 });
  if (query && typeof query.limit === 'function') query = query.limit(Math.min(Math.max(Number(limit) || 50, 1), 200));
  if (query && typeof query.lean === 'function') query = query.lean();
  const rows = await query;
  return asArray(rows).map(toPlain).map((action) => ({
    id: action._id ? String(action._id) : null,
    actionType: action.actionType,
    channel: action.metadata?.channel || (action.actionType === 'send_email' ? 'email' : action.actionType === 'send_sms' ? 'sms' : 'notification'),
    status: action.status,
    title: action.title || action.payload?.subject || '',
    draft: action.payload || {},
    approvedBy: action.approvedBy || null,
    approvedAt: action.approvedAt || null,
    executedAt: action.executedAt || null,
    externalSendPerformed: action.result?.externalSendPerformed === true,
    createdAt: action.createdAt || null,
  }));
}

module.exports = {
  buildSmsBody,
  createNotificationDraft,
  createSmsDraft,
  listCommunicationHistory,
  normalizePhoneDigits,
  resolveConsent,
};
