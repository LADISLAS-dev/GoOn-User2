const admin = require('../services/firebaseAdmin');
const User = require('../models/User');
const DeletedAccount = require('../models/DeletedAccount');
const crypto = require('crypto');
const CHECK_REVOKED_FIREBASE_TOKENS = process.env.FIREBASE_CHECK_REVOKED_TOKENS === 'true';
const INVALID_TOKEN_CODES = new Set([
  'auth/argument-error',
  'auth/invalid-argument',
  'auth/invalid-id-token',
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/user-disabled',
  'auth/user-not-found',
  'auth/tenant-id-mismatch',
  'auth/mismatching-tenant-id',
]);
const APP_LANGUAGE_CODES = new Set(['en', 'fr', 'es', 'pt', 'zh', 'hi', 'ar', 'bn', 'ru', 'ja', 'de', 'id', 'ur']);

function readAppLanguage(req) {
  const raw = String(req.headers?.['x-app-language'] || '').trim().toLowerCase();
  const base = raw.split(/[-_]/)[0];
  if (base === 'in') return 'id';
  return APP_LANGUAGE_CODES.has(base) ? base : '';
}

function readAppCountry(req) {
  const raw = String(req.headers?.['x-country-code'] || '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(raw) ? raw : '';
}

function readAppTimezone(req) {
  const raw = String(req.headers?.['x-timezone'] || '').trim();
  return /^[A-Za-z0-9_+\-/]{1,64}$/.test(raw) ? raw.slice(0, 64) : '';
}

function readAppDeviceId(req) {
  const raw = String(req.headers?.['x-device-id'] || '').trim();
  return /^[A-Za-z0-9_.:-]{6,128}$/.test(raw) ? raw : '';
}

function hashIdentifier(value = '') {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized) return '';
  const salt = String(process.env.DELETED_ACCOUNT_EMAIL_SALT || 'goon-referral-anti-fraud-salt');
  return crypto.createHash('sha256').update(`${salt}:${normalized}`).digest('hex');
}

const hashEmail = (value = '') => {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized) return '';
  const salt = String(process.env.DELETED_ACCOUNT_EMAIL_SALT || 'goon-deleted-account-salt');
  return crypto
    .createHash('sha256')
    .update(`${salt}:${normalized}`)
    .digest('hex');
};

module.exports = async (req, res, next) => {
  try {
    const raw = req.headers.authorization;
    const token = typeof raw === 'string' ? raw.trim().match(/^Bearer +(\S+)$/i)?.[1] : undefined;

    if (!token) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const appLanguage = readAppLanguage(req);
    const appCountry = readAppCountry(req);
    const appTimezone = readAppTimezone(req);
    const appDeviceIdHash = hashIdentifier(readAppDeviceId(req));
    const appIpHash = hashIdentifier(req.ip || '');
    const decodedToken = await admin.auth().verifyIdToken(token, CHECK_REVOKED_FIREBASE_TOKENS);

    const normalizedEmail = String(decodedToken?.email || '').trim().toLowerCase();
    const normalizedEmailHash = hashEmail(normalizedEmail);
    const deletedMarker = await DeletedAccount.findOne({
      $or: [
        { firebaseUid: decodedToken.uid },
        ...(normalizedEmailHash ? [{ emailHash: normalizedEmailHash }] : []),
        // Backward compatibility for legacy markers saved with plain email.
        ...(normalizedEmail ? [{ email: normalizedEmail }] : []),
      ],
    })
      .select('_id firebaseUid email deletedAt firebaseDeletedAt firebaseDeleteAttempts')
      .lean();

    if (deletedMarker) {
      if (!deletedMarker.firebaseDeletedAt) {
        try {
          await DeletedAccount.updateOne(
            { _id: deletedMarker._id },
            {
              $inc: { firebaseDeleteAttempts: 1 },
              $set: {
                firebaseDeleteLastAttemptAt: new Date(),
                firebaseDeleteLastError: '',
              },
            }
          );

          await admin.auth().deleteUser(decodedToken.uid);

          await DeletedAccount.updateOne(
            { _id: deletedMarker._id },
            {
              $set: {
                firebaseDeletedAt: new Date(),
                firebaseDeleteLastError: '',
              },
            }
          );
        } catch (cleanupError) {
          const code = cleanupError?.code;
          if (code === 'auth/user-not-found') {
            await DeletedAccount.updateOne(
              { _id: deletedMarker._id },
              {
                $set: {
                  firebaseDeletedAt: new Date(),
                  firebaseDeleteLastError: '',
                },
              }
            );
          } else {
            try {
              await admin.auth().updateUser(decodedToken.uid, { disabled: true });
              await DeletedAccount.updateOne(
                { _id: deletedMarker._id },
                {
                  $set: {
                    firebaseDeleteLastError: 'hard-delete-pending-disabled',
                  },
                }
              );
            } catch (_) {
              await DeletedAccount.updateOne(
                { _id: deletedMarker._id },
                {
                  $set: {
                    firebaseDeleteLastError: String(cleanupError?.message || code || 'cleanup-failed'),
                  },
                }
              );
            }
          }
        }
      }

      return res.status(403).json({
        error: 'Account deleted',
        code: 'ACCOUNT_DELETED',
      });
    }

    const userRecord = await User.findOneAndUpdate(
      { firebaseUid: decodedToken.uid },
      {
        lastActiveAt: new Date(),
        ...(appLanguage ? { language: appLanguage } : {}),
        ...(appCountry ? { country: appCountry } : {}),
        ...(appTimezone ? { timezone: appTimezone } : {}),
        ...(appDeviceIdHash ? { lastDeviceIdHash: appDeviceIdHash } : {}),
        ...(appIpHash ? { lastIpHash: appIpHash } : {}),
      },
      { new: false }
    ).select('+adminAccessStatus').lean();
    if (userRecord?.adminAccessStatus === 'suspended') {
      return res.status(403).json({ error: 'Le compte est suspendu par le support GoOn.', code: 'ACCOUNT_SUSPENDED' });
    }

    if (userRecord?._id) {
      try {
        require('../services/growthReferralRewardService')
          .recordInviteeActivity(userRecord._id, req.path || '')
          .catch(() => {});
      } catch (_) {
        // Referral activity tracking must never block authentication.
      }
    }

    req.user = decodedToken; // uid ici
    next();
  } catch (err) {
    const invalidToken = INVALID_TOKEN_CODES.has(err?.code);
    res.status(invalidToken ? 401 : 503).json({
      error: invalidToken ? 'Invalid token' : 'Authentication temporarily unavailable',
    });
  }
};