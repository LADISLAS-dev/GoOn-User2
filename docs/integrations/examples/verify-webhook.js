'use strict';

const crypto = require('crypto');

function verifyGoonWebhook(secret, header, rawBody, toleranceSeconds = 300) {
  const match = String(header || '').match(/^t=(\d+),v1=([a-f0-9]{64})$/);
  if (!match) return false;
  const timestamp = Number(match[1]);
  if (Math.abs(Math.floor(Date.now() / 1000) - timestamp) > toleranceSeconds) return false;
  const expected = crypto.createHmac('sha256', secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(match[2]));
}

module.exports = { verifyGoonWebhook };
