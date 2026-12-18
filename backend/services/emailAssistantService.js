const TONES = ['professional', 'friendly', 'concise', 'formal'];
const LANGUAGES = ['fr', 'en'];
const AI_AUTHOR = 'GoOn AI';

function detectLanguage(text) {
  const value = String(text || '').toLowerCase();
  const french = ['bonjour', 'merci', 'cordialement', 'nous', 'vous', 'votre', 'réunion', 'devis'].filter((word) => value.includes(word)).length;
  const english = ['hello', 'thanks', 'regards', 'we', 'your', 'meeting', 'quote', 'follow'].filter((word) => value.includes(word)).length;
  if (english > french) return 'en';
  return 'fr';
}

function normalizeTone(value) {
  const tone = String(value || 'professional').trim().toLowerCase();
  return TONES.includes(tone) ? tone : 'professional';
}

function normalizeLanguage(value, fallbackText = '') {
  const language = String(value || '').trim().toLowerCase().slice(0, 2);
  if (LANGUAGES.includes(language)) return language;
  return detectLanguage(fallbackText);
}

function greeting(language, tone, recipientName) {
  const name = String(recipientName || '').trim();
  if (language === 'en') {
    if (tone === 'formal') return name ? `Dear ${name},` : 'Dear Sir or Madam,';
    if (tone === 'friendly') return name ? `Hi ${name},` : 'Hi,';
    return name ? `Hello ${name},` : 'Hello,';
  }
  if (tone === 'formal') return name ? `Madame, Monsieur ${name},` : 'Madame, Monsieur,';
  if (tone === 'friendly') return name ? `Bonjour ${name},` : 'Bonjour,';
  return name ? `Bonjour ${name},` : 'Bonjour,';
}

function closing(language, tone) {
  if (language === 'en') {
    if (tone === 'formal') return 'Kind regards,';
    if (tone === 'friendly') return 'Best,';
    return 'Best regards,';
  }
  if (tone === 'formal') return 'Veuillez agréer, Madame, Monsieur, l’expression de mes salutations distinguées.';
  if (tone === 'friendly') return 'À bientôt,';
  return 'Cordialement,';
}

function baseResult({ subject, body, language, tone, metadata = {} }) {
  return {
    subject: String(subject || '').trim().slice(0, 180),
    body: String(body || '').trim().slice(0, 8000),
    language,
    tone,
    aiAuthor: AI_AUTHOR,
    generatedAt: new Date().toISOString(),
    requiresValidation: true,
    externalSendPerformed: false,
    autoSend: false,
    aiDisclosure: 'Brouillon généré par GoOn AI. Aucun email externe n’est envoyé sans validation explicite de l’utilisateur.',
    ...metadata,
  };
}

function generateFollowUpEmail({
  meeting = null,
  customer = null,
  recipientName = '',
  senderName = '',
  summary = '',
  actions = [],
  decisions = [],
  language = '',
  tone = 'professional',
} = {}) {
  const title = String(meeting?.title || meeting?.subject || 'Réunion').trim().slice(0, 160);
  const lang = normalizeLanguage(language, `${title} ${summary}`);
  const normalizedTone = normalizeTone(tone);
  const recipient = String(recipientName || customer?.name || '').trim();
  const actionLines = (Array.isArray(actions) ? actions : [])
    .map((item) => String(item?.task || item?.title || item?.description || item || '').trim())
    .filter(Boolean)
    .slice(0, 8);
  const decisionLines = (Array.isArray(decisions) ? decisions : [])
    .map((item) => String(item?.decision || item?.title || item || '').trim())
    .filter(Boolean)
    .slice(0, 6);

  const subject = lang === 'en'
    ? `Follow-up: ${title}`
    : `Suivi de notre réunion : ${title}`;
  const intro = lang === 'en'
    ? `Thank you for your time during "${title}".${summary ? `\n\nSummary: ${String(summary).slice(0, 700)}` : ''}`
    : `Merci pour votre temps lors de « ${title} ».${summary ? `\n\nRésumé : ${String(summary).slice(0, 700)}` : ''}`;
  const nextStepsTitle = lang === 'en' ? 'Next steps' : 'Prochaines étapes';
  const decisionsTitle = lang === 'en' ? 'Decisions' : 'Décisions';
  const actionBlock = actionLines.length
    ? `\n\n${nextStepsTitle} :\n${actionLines.map((line) => `- ${line}`).join('\n')}`
    : '';
  const decisionBlock = decisionLines.length
    ? `\n\n${decisionsTitle} :\n${decisionLines.map((line) => `- ${line}`).join('\n')}`
    : '';
  const closingLine = lang === 'en'
    ? 'Do not hesitate to reply if anything needs clarification.'
    : 'N’hésitez pas à me répondre si un point doit être précisé.';
  const signature = String(senderName || '').trim();
  const body = [
    greeting(lang, normalizedTone, recipient),
    '',
    intro + decisionBlock + actionBlock,
    '',
    closingLine,
    '',
    closing(lang, normalizedTone),
    signature,
  ].filter((line) => line !== undefined).join('\n').trim();

  return baseResult({
    subject,
    body,
    language: lang,
    tone: normalizedTone,
    metadata: {
      type: 'meeting_follow_up',
      meetingId: meeting?._id ? String(meeting._id) : null,
      customerId: customer?._id ? String(customer._id) : null,
      recipient: String(customer?.email || '').trim(),
    },
  });
}

function generateReply({
  incomingMessage = '',
  intent = 'acknowledge',
  customerName = '',
  senderName = '',
  language = '',
  tone = 'professional',
} = {}) {
  const incoming = String(incomingMessage || '').trim().slice(0, 4000);
  const lang = normalizeLanguage(language, incoming);
  const normalizedTone = normalizeTone(tone);
  const intents = {
    acknowledge: lang === 'en'
      ? 'Thank you for your message. We confirm that it has been received and reviewed.'
      : 'Merci pour votre message. Nous confirmons sa bonne réception et l’avons bien pris en compte.',
    accept: lang === 'en'
      ? 'Thank you for your message. We are pleased to accept your request and will confirm the next steps shortly.'
      : 'Merci pour votre message. Nous acceptons favorablement votre demande et revenons vers vous rapidement pour les prochaines étapes.',
    decline: lang === 'en'
      ? 'Thank you for your message. After review, we are unable to accept this request at this time.'
      : 'Merci pour votre message. Après vérification, nous ne sommes pas en mesure de donner une suite favorable à cette demande.',
    schedule: lang === 'en'
      ? 'Thank you for your message. We would be happy to schedule a meeting and will propose available time slots shortly.'
      : 'Merci pour votre message. Nous sommes disponibles pour organiser une réunion et vous proposerons rapidement des créneaux.',
  };
  const selected = intents[String(intent || 'acknowledge').toLowerCase()] || intents.acknowledge;
  const body = [
    greeting(lang, normalizedTone, customerName),
    '',
    selected,
    '',
    closing(lang, normalizedTone),
    String(senderName || '').trim(),
  ].join('\n').trim();
  return baseResult({
    subject: lang === 'en' ? 'Re: Your message' : 'Re : votre message',
    body,
    language: lang,
    tone: normalizedTone,
    metadata: { type: 'smart_reply', intent, incomingExcerpt: incoming.slice(0, 220) },
  });
}

function summarizeBeforeSend({ subject = '', body = '', recipient = '', language = '' } = {}) {
  const text = `${String(subject || '')}\n${String(body || '')}`.trim();
  const lang = normalizeLanguage(language, text);
  const sentences = text.split(/(?<=[.!?])\s+/).map((item) => item.trim()).filter(Boolean);
  const summary = sentences.slice(0, 3).join(' ').slice(0, 500);
  const riskFlags = [];
  if (/(password|mot de passe|api[_-]?key|secret|token)/i.test(text)) riskFlags.push('secret_or_credential');
  if (/\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/.test(text)) riskFlags.push('bank_account');
  if (/\b\d{13,19}\b/.test(text)) riskFlags.push('card_or_long_number');
  if (!String(recipient || '').trim()) riskFlags.push('missing_recipient');
  return {
    summary: summary || (lang === 'en' ? 'Empty message.' : 'Message vide.'),
    wordCount: text.split(/\s+/).filter(Boolean).length,
    language: lang,
    recipient: String(recipient || '').trim(),
    riskFlags,
    blocked: riskFlags.some((flag) => flag !== 'missing_recipient'),
    requiresValidation: true,
    externalSendPerformed: false,
    aiDisclosure: 'Résumé indicatif avant envoi. Vérifiez le destinataire et le contenu avant validation.',
  };
}

function adaptTone({ text = '', subject = '', tone = 'professional', language = '' } = {}) {
  const content = String(text || '').trim().slice(0, 8000);
  const normalizedTone = normalizeTone(tone);
  const lang = normalizeLanguage(language, content);
  let adapted = content;
  if (lang === 'fr') {
    if (normalizedTone === 'friendly' && !adapted.startsWith('Bonjour')) adapted = `Bonjour,\n\n${adapted}`;
    if (normalizedTone === 'formal') adapted = adapted.replace(/^Bonjour( [^,\n]+)?,/, 'Madame, Monsieur,');
    if (normalizedTone === 'concise') adapted = adapted.split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 8).join('\n');
  } else {
    if (normalizedTone === 'friendly' && !adapted.startsWith('Hi')) adapted = `Hi,\n\n${adapted}`;
    if (normalizedTone === 'formal') adapted = adapted.replace(/^Hi( [^,\n]+)?,/, 'Dear Sir or Madam,');
    if (normalizedTone === 'concise') adapted = adapted.split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 8).join('\n');
  }
  return baseResult({
    subject: String(subject || '').trim(),
    body: adapted,
    language: lang,
    tone: normalizedTone,
    metadata: { type: 'tone_adaptation', adapted: true },
  });
}

module.exports = {
  AI_AUTHOR,
  LANGUAGES,
  TONES,
  adaptTone,
  detectLanguage,
  generateFollowUpEmail,
  generateReply,
  normalizeLanguage,
  normalizeTone,
  summarizeBeforeSend,
};
