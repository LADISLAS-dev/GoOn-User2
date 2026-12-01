const fetch = require('node-fetch');

const RESEND_BATCH_URL = 'https://api.resend.com/emails/batch';
const MAX_EMAIL_BATCH_SIZE = 100;

function resolvePublicMediaUrl(mediaUrl, publicApiUrl = process.env.PUBLIC_API_URL || process.env.ONLINE_PAYMENT_API_BASE_URL) {
  if (!String(mediaUrl || '').startsWith('/uploads/')) return mediaUrl;
  if (!publicApiUrl) {
    const error = new Error('Une URL publique PUBLIC_API_URL est requise pour joindre un média local à un e-mail.');
    error.status = 503;
    throw error;
  }
  return new URL(mediaUrl, `${String(publicApiUrl).replace(/\/$/, '')}/`).toString();
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildEmailPayload({ from, recipient, subject, message, mediaUrl = '', mediaType = 'none' }) {
  const name = escapeHtml(recipient?.name || '');
  const greeting = name ? `<p>Bonjour ${name},</p>` : '<p>Bonjour,</p>';
  const paragraphs = escapeHtml(message).split(/\r?\n/).map((line) => `<p>${line || '&nbsp;'}</p>`).join('');
  const mediaBlock = mediaUrl && mediaType === 'image'
    ? `<p><img src="${escapeHtml(mediaUrl)}" alt="Visuel GoOn" style="display:block;max-width:100%;height:auto;border-radius:8px" /></p>`
    : mediaUrl && mediaType === 'video'
      ? `<p><a href="${escapeHtml(mediaUrl)}">Regarder la vidéo</a></p>`
      : '';
  const textMedia = mediaUrl && mediaType === 'video' ? `\n\nRegarder la vidéo : ${mediaUrl}` : '';
  return {
    from,
    to: [recipient.email],
    subject,
    text: `${recipient?.name ? `Bonjour ${recipient.name},\n\n` : 'Bonjour,\n\n'}${message}${textMedia}`,
    html: `<div>${greeting}${paragraphs}${mediaBlock}<p>L’équipe GoOn</p></div>`,
  };
}

async function sendEmailBatch(recipients, {
  apiKey = process.env.RESEND_API_KEY,
  from = process.env.EMAIL_FROM,
  subject,
  message,
  mediaUrl = '',
  mediaType = 'none',
  publicApiUrl,
  fetchImpl = fetch,
} = {}) {
  if (!apiKey || !from) {
    const error = new Error('E-mail indisponible : configure RESEND_API_KEY et EMAIL_FROM dans backend/.env.');
    error.status = 503;
    throw error;
  }
  if (!Array.isArray(recipients) || !recipients.length || recipients.length > MAX_EMAIL_BATCH_SIZE) {
    const error = new Error(`Un lot doit contenir entre 1 et ${MAX_EMAIL_BATCH_SIZE} destinataires.`);
    error.status = 400;
    throw error;
  }
  const resolvedMediaUrl = resolvePublicMediaUrl(mediaUrl, publicApiUrl);

  const response = await fetchImpl(RESEND_BATCH_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(recipients.map((recipient) => buildEmailPayload({
      from,
      recipient,
      subject,
      message,
      mediaUrl: resolvedMediaUrl,
      mediaType,
    }))),
    timeout: 20000,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload?.message || 'Le fournisseur e-mail a refusé le lot.');
    error.status = response.status >= 500 ? 502 : 400;
    throw error;
  }
  const acceptedCount = Array.isArray(payload?.data) ? payload.data.length : recipients.length;
  return {
    sentCount: Math.min(acceptedCount, recipients.length),
    failedCount: Math.max(0, recipients.length - acceptedCount),
  };
}

module.exports = {
  MAX_EMAIL_BATCH_SIZE,
  RESEND_BATCH_URL,
  buildEmailPayload,
  escapeHtml,
  resolvePublicMediaUrl,
  sendEmailBatch,
};