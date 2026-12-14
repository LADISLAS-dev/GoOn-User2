'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const IntegrationMessage = require('../models/IntegrationMessage');
const SmsConsent = require('../models/SmsConsent');
const IntegrationLog = require('../models/IntegrationLog');
const { sendEmail, sendSms, setSmsConsent } = require('../services/integrationMessagingService');

function messageRow(overrides = {}) {
  return {
    _id: 'message-1', channel: 'email', provider: 'resend', recipient: 'user@example.com',
    subject: 'GoOn', body: '<p>Hello</p>', attempts: 0, maxAttempts: 3, status: 'queued',
    ...overrides,
    toObject() { return this; },
  };
}

test('email provider abstraction sends through Resend with resolved configuration', async (t) => {
  t.mock.method(IntegrationMessage, 'create', async (row) => messageRow(row));
  t.mock.method(IntegrationMessage, 'updateOne', async () => ({ modifiedCount: 1 }));
  t.mock.method(IntegrationLog, 'create', async () => ({}));
  let request;
  const result = await sendEmail({
    to: 'User@Example.com',
    template: 'test',
    provider: 'resend',
    config: { apiKey: 'resend-key', from: 'GoOn <hello@example.com>' },
    fetchImpl: async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return { ok: true, status: 200, json: async () => ({ id: 'email-1' }) };
    },
  });
  assert.equal(request.url, 'https://api.resend.com/emails');
  assert.equal(request.options.headers.Authorization, 'Bearer resend-key');
  assert.deepEqual(request.body.to, ['user@example.com']);
  assert.equal(request.body.from, 'GoOn <hello@example.com>');
  assert.equal(result.sent, true);
  assert.equal(result.providerMessageId, 'email-1');
});

test('SMS requires opt-in before calling the provider', async (t) => {
  t.mock.method(SmsConsent, 'findOne', () => ({ lean: async () => null }));
  await assert.rejects(
    sendSms({ to: '+15550102000', provider: 'twilio', config: { accountSid: 'a', authToken: 'b', from: '+15550000000' }, fetchImpl: async () => { throw new Error('must not call'); } }),
    { status: 403 },
  );
});

test('SMS provider abstraction sends Twilio form data after consent', async (t) => {
  t.mock.method(SmsConsent, 'findOne', () => ({ lean: async () => ({ optedIn: true }) }));
  t.mock.method(IntegrationMessage, 'create', async (row) => messageRow({ ...row, channel: 'sms' }));
  t.mock.method(IntegrationMessage, 'updateOne', async () => ({ modifiedCount: 1 }));
  t.mock.method(IntegrationLog, 'create', async () => ({}));
  let request;
  const result = await sendSms({
    to: '+1 (555) 010-2000',
    body: 'Hello',
    provider: 'twilio',
    config: { accountSid: 'AC123', authToken: 'token', from: '+15550000000' },
    fetchImpl: async (url, options) => {
      request = { url, options, form: new URLSearchParams(options.body) };
      return { ok: true, status: 201, json: async () => ({ sid: 'SM123' }) };
    },
  });
  assert.match(request.url, /Accounts\/AC123\/Messages\.json$/);
  assert.equal(request.form.get('To'), '+15550102000');
  assert.equal(request.form.get('Body'), 'Hello');
  assert.equal(result.providerMessageId, 'SM123');
});

test('SMS opt-in and opt-out are stored with a normalized phone number', async (t) => {
  let update;
  t.mock.method(SmsConsent, 'findOneAndUpdate', (filter, mutation) => {
    update = { filter, mutation };
    return { lean: async () => ({ ...filter, ...mutation.$set }) };
  });
  const result = await setSmsConsent({ companyId: '507f1f77bcf86cd799439011', phone: '33612345678', optedIn: true });
  assert.equal(result.phone, '+33612345678');
  assert.equal(update.mutation.$set.optedIn, true);
  assert.ok(update.mutation.$set.consentAt instanceof Date);
  await setSmsConsent({ companyId: '507f1f77bcf86cd799439011', phone: '+33612345678', optedIn: false, reason: 'STOP' });
  assert.equal(update.mutation.$set.optedIn, false);
  assert.ok(update.mutation.$set.optOutAt instanceof Date);
});
