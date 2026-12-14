'use strict';

const { verifyWebhookSignature } = require('../services/integrationCrypto');
const { recordBounce } = require('../services/integrationMessagingService');

async function handleEmailBounce(req, res) {
  const secret = String(process.env.EMAIL_BOUNCE_WEBHOOK_SECRET || '').trim();
  if (!secret) return res.status(503).json({ error: 'Le webhook de bounce e-mail n’est pas configuré.' });
  const signature = req.get('x-goon-signature') || req.get('x-webhook-signature') || '';
  if (!verifyWebhookSignature(secret, signature, req.body)) {
    return res.status(401).json({ error: 'Signature de bounce invalide.' });
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '{}'));
  } catch (_) {
    return res.status(400).json({ error: 'Corps JSON invalide.' });
  }
  const type = String(payload.type || payload.event || '').toLowerCase();
  if (!['email.bounced', 'email.bounce', 'bounce', 'complaint'].includes(type)) {
    return res.json({ received: true, ignored: true });
  }
  const email = payload.data?.email || payload.data?.to || payload.email || payload.recipient;
  const messageId = payload.data?.message_id || payload.data?.id || payload.message_id || payload.provider_message_id;
  if (!email && !messageId) return res.status(400).json({ error: 'Destinataire ou identifiant de message requis.' });
  await recordBounce({
    providerMessageId: messageId,
    recipient: email,
    reason: payload.data?.reason || payload.reason || type,
  });
  return res.json({ received: true });
}

module.exports = { handleEmailBounce };
