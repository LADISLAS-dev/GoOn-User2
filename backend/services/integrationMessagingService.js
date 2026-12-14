'use strict';

const mongoose = require('mongoose');
const IntegrationMessage = require('../models/IntegrationMessage');
const SmsConsent = require('../models/SmsConsent');
const ConnectorInstallation = require('../models/ConnectorInstallation');
const { decrypt } = require('./integrationCrypto');
const { logIntegration } = require('./integrationLogService');

const EMAIL_PROVIDERS = ['resend', 'sendgrid', 'amazon_ses'];
const SMS_PROVIDERS = ['twilio', 'vonage', 'messagebird'];
const EMAIL_TEMPLATES = ['test', 'welcome', 'receipt', 'campaign', 'password_reset'];
const SMS_TEMPLATES = ['test', 'verification', 'campaign', 'appointment_reminder'];

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function normalizeEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) throw invalid('Adresse e-mail invalide.');
  return email;
}

function normalizePhone(value) {
  const digits = String(value || '').replace(/[^\d+]/g, '');
  if (!/^\+?\d{8,15}$/.test(digits)) throw invalid('Numéro de téléphone invalide. Utilisez le format international.');
  return digits.startsWith('+') ? digits : `+${digits}`;
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function renderTemplate(template, channel, data = {}) {
  const key = String(template || 'test').trim();
  if (channel === 'sms' && !SMS_TEMPLATES.includes(key)) throw invalid('Template SMS inconnu.');
  if (channel === 'email' && !EMAIL_TEMPLATES.includes(key)) throw invalid('Template e-mail inconnu.');
  if (channel === 'sms') {
    const name = String(data.name || 'client').slice(0, 60);
    const body = key === 'verification'
      ? `GoOn : votre code est ${data.code || '------'}.`
      : key === 'appointment_reminder'
        ? `GoOn : rappel de votre rendez-vous ${data.date || ''}.`
        : key === 'campaign'
          ? String(data.message || 'Une nouveauté vous attend chez ce commerce.')
          : 'GoOn : votre configuration SMS fonctionne.';
    return body.slice(0, 480);
  }
  const name = escapeHtml(data.name || '');
  const greeting = name ? `Bonjour ${name},` : 'Bonjour,';
  const message = escapeHtml(data.message || 'Votre configuration e-mail GoOn fonctionne.');
  const subject = String(data.subject || (key === 'receipt' ? 'Votre reçu GoOn' : key === 'campaign' ? 'Une nouveauté GoOn' : 'GoOn')).slice(0, 180);
  return {
    subject,
    text: `${greeting}\n\n${message}\n\nL’équipe GoOn`,
    html: `<div><p>${greeting}</p><p>${message}</p><p>L’équipe GoOn</p></div>`,
  };
}

function envConfig(provider) {
  return {
    resend: { apiKey: process.env.RESEND_API_KEY, from: process.env.EMAIL_FROM },
    sendgrid: { apiKey: process.env.SENDGRID_API_KEY, from: process.env.EMAIL_FROM },
    amazon_ses: { region: process.env.AWS_REGION, accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY, from: process.env.EMAIL_FROM },
    twilio: { accountSid: process.env.TWILIO_ACCOUNT_SID, authToken: process.env.TWILIO_AUTH_TOKEN, from: process.env.TWILIO_FROM },
    vonage: { apiKey: process.env.VONAGE_API_KEY, apiSecret: process.env.VONAGE_API_SECRET, from: process.env.VONAGE_FROM },
    messagebird: { accessKey: process.env.MESSAGEBIRD_ACCESS_KEY, originator: process.env.MESSAGEBIRD_ORIGINATOR },
  }[provider] || {};
}

async function resolveProviderConfig({ companyId, channel, provider, installations = ConnectorInstallation } = {}) {
  if (companyId && installations) {
    const installation = await installations.findOne({
      companyId,
      connectorKey: provider,
      category: channel,
      enabled: true,
    }).select('+configCiphertext').lean();
    if (installation?.configCiphertext) {
      try {
        return decrypt(installation.configCiphertext);
      } catch (_) {
        throw invalid('Configuration du fournisseur illisible.', 500);
      }
    }
  }
  return envConfig(provider);
}

async function defaultProvider({ companyId, channel, installations = ConnectorInstallation } = {}) {
  const configured = channel === 'email' ? process.env.EMAIL_PROVIDER : process.env.SMS_PROVIDER;
  if (configured) {
    const value = String(configured).trim().toLowerCase();
    if ((channel === 'email' ? EMAIL_PROVIDERS : SMS_PROVIDERS).includes(value)) return value;
  }
  if (companyId) {
    const install = await installations.findOne({ companyId, category: channel, enabled: true, status: 'installed' }).sort({ updatedAt: -1 }).lean();
    if (install) return install.connectorKey;
  }
  return channel === 'email' ? 'resend' : 'twilio';
}

async function dispatchEmail({ provider, config, to, subject, text, html, fetchImpl = fetch }) {
  if (!config?.apiKey && provider !== 'amazon_ses') throw invalid(`Fournisseur e-mail ${provider} non configuré.`, 503);
  if (!config?.from) throw invalid('Adresse d’envoi e-mail non configurée.', 503);
  if (provider === 'amazon_ses') {
    throw invalid('Amazon SES est prévu dans l’architecture, mais le client SES n’est pas installé.', 501);
  }
  if (provider === 'resend') {
    const response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: config.from, to: [to], subject, text, html }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw invalid(payload?.message || 'Resend a refusé le message.', response.status >= 500 ? 502 : 400);
    return { providerMessageId: String(payload?.id || '') };
  }
  if (provider === 'sendgrid') {
    const response = await fetchImpl('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: to }] }],
        from: { email: config.from },
        subject,
        content: [{ type: 'text/plain', value: text }, { type: 'text/html', value: html }],
      }),
    });
    if (!response.ok) throw invalid(`SendGrid a refusé le message (${response.status}).`, response.status >= 500 ? 502 : 400);
    return { providerMessageId: String(response.headers?.get?.('x-message-id') || '') };
  }
  throw invalid('Fournisseur e-mail inconnu.', 400);
}

async function dispatchSms({ provider, config, to, body, fetchImpl = fetch }) {
  if (!config) throw invalid('Fournisseur SMS non configuré.', 503);
  if (provider === 'twilio') {
    if (!config.accountSid || !config.authToken || !config.from) throw invalid('Twilio n’est pas configuré.', 503);
    const response = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.accountSid)}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.accountSid}:${config.authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ To: to, From: config.from, Body: body }).toString(),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw invalid(payload?.message || 'Twilio a refusé le message.', response.status >= 500 ? 502 : 400);
    return { providerMessageId: String(payload?.sid || '') };
  }
  if (provider === 'vonage') {
    if (!config.apiKey || !config.apiSecret || !config.from) throw invalid('Vonage n’est pas configuré.', 503);
    const response = await fetchImpl('https://rest.nexmo.com/sms/json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ api_key: config.apiKey, api_secret: config.apiSecret, from: config.from, to, text: body }).toString(),
    });
    const payload = await response.json().catch(() => ({}));
    const message = payload?.messages?.[0];
    if (!response.ok || String(message?.status || '0') !== '0') throw invalid(message?.['error-text'] || 'Vonage a refusé le message.', 400);
    return { providerMessageId: String(message?.['message-id'] || '') };
  }
  if (provider === 'messagebird') {
    if (!config.accessKey || !config.originator) throw invalid('MessageBird n’est pas configuré.', 503);
    const response = await fetchImpl('https://rest.messagebird.com/messages', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.accessKey}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ originator: config.originator, recipients: to, body }).toString(),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw invalid(payload?.errors?.[0]?.description || 'MessageBird a refusé le message.', 400);
    return { providerMessageId: String(payload?.id || '') };
  }
  throw invalid('Fournisseur SMS inconnu.', 400);
}

async function attemptMessage(row, { fetchImpl = fetch, config, leaseToken = null } = {}) {
  const resolvedConfig = config || await resolveProviderConfig({ companyId: row.companyId, channel: row.channel, provider: row.provider });
  const ownerFilter = leaseToken
    ? { _id: row._id, status: 'processing', leaseToken }
    : { _id: row._id };
  const attemptIncrement = leaseToken ? {} : { $inc: { attempts: 1 } };
  try {
    const result = row.channel === 'email'
      ? await dispatchEmail({ provider: row.provider, config: resolvedConfig, to: row.recipient, subject: row.subject, text: row.body, html: row.body, fetchImpl })
      : await dispatchSms({ provider: row.provider, config: resolvedConfig, to: row.recipient, body: row.body, fetchImpl });
    await IntegrationMessage.updateOne(
      ownerFilter,
      {
        $set: { status: 'sent', providerMessageId: result.providerMessageId || '', error: '', sentAt: new Date(), leaseToken: null, leaseUntil: null },
        ...attemptIncrement,
      },
    );
    return { sent: true, providerMessageId: result.providerMessageId || '' };
  } catch (error) {
    const status = Number(error?.status) || 0;
    const retryable = status === 0 || status === 429 || status >= 500;
    const attempts = Number(row.attempts || 0) + (leaseToken ? 0 : 1);
    const nextStatus = retryable && attempts < Number(row.maxAttempts || 3) ? 'retry' : 'failed';
    await IntegrationMessage.updateOne(
      ownerFilter,
      {
        $set: {
          status: nextStatus,
          error: String(error?.message || 'Envoi impossible').slice(0, 500),
          availableAt: new Date(Date.now() + Math.min(3600000, 30000 * (2 ** Math.max(0, attempts - 1)))),
          leaseToken: null,
          leaseUntil: null,
        },
        ...attemptIncrement,
      },
    );
    throw error;
  }
}

async function sendEmail({ companyId = null, provider, to, subject, template = 'test', data = {}, html, text, fetchImpl = fetch, config } = {}) {
  const selected = String(provider || await defaultProvider({ companyId, channel: 'email' })).toLowerCase();
  if (!EMAIL_PROVIDERS.includes(selected)) throw invalid('Fournisseur e-mail inconnu.');
  const recipient = normalizeEmail(to);
  const rendered = renderTemplate(template, 'email', data);
  const row = await IntegrationMessage.create({
    companyId,
    channel: 'email',
    provider: selected,
    recipient,
    template,
    subject: String(subject || rendered.subject || '').slice(0, 200),
    body: String(html || text || rendered.html || rendered.text).slice(0, 5000),
    status: 'queued',
    maxAttempts: 3,
    metadata: { mode: config ? 'explicit' : 'resolved' },
  });
  try {
    return await attemptMessage(row.toObject ? row.toObject() : row, { fetchImpl, config: config || await resolveProviderConfig({ companyId, channel: 'email', provider: selected }) });
  } catch (error) {
    await logIntegration('message.email_failed', {
      level: 'warn', companyId, message: String(error?.message || error), metadata: { provider: selected, recipient },
    });
    throw error;
  }
}

async function setSmsConsent({ companyId = null, userId = null, phone, optedIn, source = 'merchant', reason = '' } = {}) {
  const normalizedPhone = normalizePhone(phone);
  const now = new Date();
  return SmsConsent.findOneAndUpdate(
    { companyId, phone: normalizedPhone },
    {
      $set: {
        userId,
        optedIn: Boolean(optedIn),
        source: String(source || 'merchant').slice(0, 80),
        reason: String(reason || '').slice(0, 300),
        ...(optedIn ? { consentAt: now, optOutAt: null } : { optOutAt: now }),
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  ).lean();
}

async function checkSmsConsent({ companyId = null, phone } = {}) {
  const normalizedPhone = normalizePhone(phone);
  const row = await SmsConsent.findOne({ companyId, phone: normalizedPhone }).lean();
  return { optedIn: Boolean(row?.optedIn), consentAt: row?.consentAt || null, optOutAt: row?.optOutAt || null };
}

async function sendSms({ companyId = null, provider, to, body, template = 'test', data = {}, consentRequired = true, fetchImpl = fetch, config } = {}) {
  const selected = String(provider || await defaultProvider({ companyId, channel: 'sms' })).toLowerCase();
  if (!SMS_PROVIDERS.includes(selected)) throw invalid('Fournisseur SMS inconnu.');
  const recipient = normalizePhone(to);
  if (consentRequired) {
    const consent = await checkSmsConsent({ companyId, phone: recipient });
    if (!consent.optedIn) throw invalid('Le destinataire n’a pas donné son accord pour recevoir des SMS.', 403);
  }
  const message = String(body || renderTemplate(template, 'sms', data)).slice(0, 480);
  const row = await IntegrationMessage.create({
    companyId,
    channel: 'sms',
    provider: selected,
    recipient,
    template,
    body: message,
    status: 'queued',
    maxAttempts: 3,
    metadata: { consentRequired: Boolean(consentRequired) },
  });
  try {
    return await attemptMessage(row.toObject ? row.toObject() : row, { fetchImpl, config: config || await resolveProviderConfig({ companyId, channel: 'sms', provider: selected }) });
  } catch (error) {
    await logIntegration('message.sms_failed', {
      level: 'warn', companyId, message: String(error?.message || error), metadata: { provider: selected },
    });
    throw error;
  }
}

async function processMessageRetries({ limit = 25, fetchImpl = fetch } = {}) {
  const now = new Date();
  const rows = await IntegrationMessage.find({
    $or: [
      { status: 'retry', availableAt: { $lte: now }, $expr: { $lt: ['$attempts', '$maxAttempts'] } },
      { status: 'processing', leaseUntil: { $lte: now }, $expr: { $lt: ['$attempts', '$maxAttempts'] } },
    ],
  }).sort({ availableAt: 1 }).limit(Math.max(1, Math.min(100, Number(limit) || 25))).select('_id').lean();
  let sent = 0;
  let failed = 0;
  let processed = 0;
  for (const candidate of rows) {
    const leaseToken = require('crypto').randomUUID();
    const row = await IntegrationMessage.findOneAndUpdate(
      {
        _id: candidate._id,
        $or: [
          { status: 'retry', availableAt: { $lte: now } },
          { status: 'processing', leaseUntil: { $lte: now } },
        ],
        $expr: { $lt: ['$attempts', '$maxAttempts'] },
      },
      { $set: { status: 'processing', leaseToken, leaseUntil: new Date(now.getTime() + 2 * 60 * 1000) }, $inc: { attempts: 1 } },
      { new: true },
    ).lean();
    if (!row) continue;
    processed += 1;
    try {
      await attemptMessage(row, { fetchImpl, leaseToken });
      sent += 1;
    } catch (_) {
      failed += 1;
    }
  }
  return { processed, sent, failed };
}

async function recordBounce({ providerMessageId, recipient, reason = '' } = {}) {
  const query = providerMessageId ? { providerMessageId } : { recipient: String(recipient || '').toLowerCase() };
  const row = await IntegrationMessage.findOneAndUpdate(
    { ...query, channel: 'email' },
    { $set: { status: 'bounced', bouncedAt: new Date(), error: String(reason || 'Bounce fournisseur').slice(0, 500) } },
    { new: true },
  ).lean();
  return row;
}

async function listMessages({ companyId, channel, status, limit = 100 } = {}) {
  const filter = {};
  if (companyId) filter.companyId = companyId;
  if (['email', 'sms'].includes(channel)) filter.channel = channel;
  if (status) filter.status = status;
  return IntegrationMessage.find(filter).sort({ createdAt: -1 }).limit(Math.max(1, Math.min(500, Number(limit) || 100))).lean();
}

async function getMessageStats({ companyId, days = 30 } = {}) {
  const since = new Date(Date.now() - Math.max(1, Math.min(365, Number(days) || 30)) * 86400000);
  const match = { createdAt: { $gte: since } };
  if (companyId) match.companyId = new mongoose.Types.ObjectId(companyId);
  const rows = await IntegrationMessage.aggregate([
    { $match: match },
    { $group: { _id: { channel: '$channel', provider: '$provider', status: '$status' }, total: { $sum: 1 } } },
    { $sort: { '_id.channel': 1, '_id.provider': 1, '_id.status': 1 } },
  ]);
  return rows.map((row) => ({ channel: row._id.channel, provider: row._id.provider, status: row._id.status, total: row.total }));
}

module.exports = {
  EMAIL_PROVIDERS,
  EMAIL_TEMPLATES,
  SMS_PROVIDERS,
  SMS_TEMPLATES,
  attemptMessage,
  checkSmsConsent,
  defaultProvider,
  dispatchEmail,
  dispatchSms,
  getMessageStats,
  listMessages,
  normalizeEmail,
  normalizePhone,
  processMessageRetries,
  recordBounce,
  renderTemplate,
  resolveProviderConfig,
  sendEmail,
  sendSms,
  setSmsConsent,
};
