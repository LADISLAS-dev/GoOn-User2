'use strict';

const crypto = require('crypto');
const admin = require('./firebaseAdmin');
const PhoneVerification = require('../models/PhoneVerification');
const {
  defaultProvider,
  dispatchSms,
  normalizePhone,
  resolveProviderConfig,
} = require('./integrationMessagingService');

const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 30 * 1000;
const MAX_ATTEMPTS = 5;

function makeError(message, status, code) {
  return Object.assign(new Error(message), { status, code });
}

function hashCode(phoneNumber, code) {
  const secret = process.env.PHONE_OTP_SECRET || 'goon-phone-otp';
  return crypto
    .createHash('sha256')
    .update(`${phoneNumber}:${code}:${secret}`)
    .digest('hex');
}

function normalizePhoneNumber(value) {
  try {
    return normalizePhone(value);
  } catch (_) {
    throw makeError('Invalid phone number', 400, 'INVALID_PHONE');
  }
}

async function startPhoneVerification(rawPhone) {
  const phoneNumber = normalizePhoneNumber(rawPhone);
  const now = Date.now();
  const existing = await PhoneVerification.findOne({ phoneNumber })
    .sort({ createdAt: -1 })
    .lean();

  if (existing && now - new Date(existing.createdAt).getTime() < RESEND_COOLDOWN_MS) {
    throw makeError('Please wait before requesting a new code.', 429, 'RESEND_COOLDOWN');
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const provider = await defaultProvider({ channel: 'sms' });
  const config = await resolveProviderConfig({ channel: 'sms', provider });

  try {
    await dispatchSms({
      provider,
      config,
      to: phoneNumber,
      body: `GoOn: votre code de connexion est ${code}. Valable 5 minutes.`,
    });
  } catch (error) {
    if (error?.status === 503) {
      throw makeError('SMS provider is not configured.', 503, 'SMS_NOT_CONFIGURED');
    }
    throw error;
  }

  await PhoneVerification.deleteMany({ phoneNumber });
  await PhoneVerification.create({
    phoneNumber,
    codeHash: hashCode(phoneNumber, code),
    expiresAt: new Date(Date.now() + OTP_TTL_MS),
  });

  return {
    phoneNumber,
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
  };
}

async function verifyPhoneCode(rawPhone, rawCode) {
  const phoneNumber = normalizePhoneNumber(rawPhone);
  const code = String(rawCode || '').trim();

  if (!/^\d{6}$/.test(code)) {
    throw makeError('Invalid code', 400, 'INVALID_CODE');
  }

  const record = await PhoneVerification.findOne({ phoneNumber }).sort({ createdAt: -1 });
  if (!record || record.expiresAt.getTime() < Date.now()) {
    throw makeError('Code expired', 400, 'CODE_EXPIRED');
  }

  if (record.attempts >= MAX_ATTEMPTS) {
    await PhoneVerification.deleteOne({ _id: record._id });
    throw makeError('Too many attempts', 429, 'TOO_MANY_ATTEMPTS');
  }

  const expected = Buffer.from(record.codeHash, 'hex');
  const actual = Buffer.from(hashCode(phoneNumber, code), 'hex');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    record.attempts += 1;
    await record.save();
    throw makeError('Invalid code', 400, 'INVALID_CODE');
  }

  await PhoneVerification.deleteOne({ _id: record._id });

  let userRecord;
  try {
    userRecord = await admin.auth().getUserByPhoneNumber(phoneNumber);
  } catch (error) {
    if (error?.code === 'auth/user-not-found') {
      userRecord = await admin.auth().createUser({ phoneNumber });
    } else {
      throw error;
    }
  }

  let customToken;
  try {
    customToken = await admin.auth().createCustomToken(userRecord.uid);
  } catch (_) {
    throw makeError('Phone auth is not configured on the server.', 503, 'PHONE_AUTH_NOT_CONFIGURED');
  }

  return { customToken, uid: userRecord.uid };
}

module.exports = {
  startPhoneVerification,
  verifyPhoneCode,
  normalizePhoneNumber,
};
