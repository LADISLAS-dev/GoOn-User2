'use strict';

const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const User = require('../models/User');
const { notificationEngine } = require('./notificationEngine');

function formatMoney(amountMinor) {
  return `$${(Math.max(0, Number(amountMinor) || 0) / 100).toFixed(2)}`;
}

function isFrench(user) {
  return String(user?.language || '').trim().toLowerCase().startsWith('fr');
}

async function notifyReferralEvent({ userId, kind, dedupeKey, sourceId, title, message, priority = 'normal' }) {
  try {
    if (!userId || !dedupeKey || mongoose.connection.readyState !== 1) return null;
    const user = await User.findById(userId).select('_id language notificationPreferences').lean();
    if (!user) return null;
    const preferences = user.notificationPreferences || {};
    if (preferences.masterEnabled === false || preferences.allowGeneral === false) return null;
    const french = isFrench(user);
    const resolvedTitle = french ? title.fr : title.en;
    const resolvedMessage = french ? message.fr : message.en;
    if (!resolvedTitle || !resolvedMessage) return null;
    return await notificationEngine.notify({
      receiver: user,
      notification: {
        title: String(resolvedTitle).slice(0, 120),
        message: String(resolvedMessage).slice(0, 500),
        type: 'referral',
        senderType: 'system',
        senderName: 'GoOn Referral',
        deepLink: 'Referral',
        priority,
        idempotencyKey: `referral:${dedupeKey}`,
        metadata: {
          category: 'referral',
          kind,
          sourceType: 'referral',
          sourceId: String(sourceId || ''),
        },
      },
    });
  } catch (error) {
    console.error('Referral notification failed:', error?.message || error);
    return null;
  }
}

async function notifyReferralReward({ inviterId, referralId, amountMinor }) {
  const amount = formatMoney(amountMinor);
  return notifyReferralEvent({
    userId: inviterId,
    kind: 'reward',
    dedupeKey: `reward:${String(referralId)}`,
    sourceId: referralId,
    title: { fr: 'Parrainage récompensé', en: 'Referral reward' },
    message: {
      fr: `Vous avez gagné ${amount} grâce à un parrainage accepté.`,
      en: `You earned ${amount} from an accepted referral.`,
    },
  });
}

async function notifyReferralInviteeUsed({ inviterId, referralId }) {
  return notifyReferralEvent({
    userId: inviterId,
    kind: 'invitee_used',
    dedupeKey: `used:${String(referralId)}`,
    sourceId: referralId,
    title: { fr: 'Votre filleul a utilisé GoOn', en: 'Your referral used GoOn' },
    message: {
      fr: 'La personne que vous avez parrainée s’est connectée et a utilisé l’application.',
      en: 'The person you referred signed in and used the app.',
    },
  });
}

async function notifyReferralPayoutPaid({ userId, payoutId, amountMinor, method = '' }) {
  const amount = formatMoney(amountMinor);
  return notifyReferralEvent({
    userId,
    kind: 'payout_paid',
    dedupeKey: `payout-paid:${String(payoutId)}`,
    sourceId: payoutId,
    priority: 'high',
    title: { fr: 'Paiement de parrainage envoyé', en: 'Referral payout sent' },
    message: {
      fr: `Votre paiement de ${amount} a été envoyé${method ? ` (${method})` : ''}.`,
      en: `Your payout of ${amount} has been sent${method ? ` (${method})` : ''}.`,
    },
  });
}

async function notifyReferralPayoutCancelled({ userId, payoutId, amountMinor }) {
  const amount = formatMoney(amountMinor);
  return notifyReferralEvent({
    userId,
    kind: 'payout_cancelled',
    dedupeKey: `payout-cancelled:${String(payoutId)}`,
    sourceId: payoutId,
    title: { fr: 'Paiement de parrainage annulé', en: 'Referral payout cancelled' },
    message: {
      fr: `Le paiement de ${amount} a été annulé. Le montant est de nouveau dans votre solde.`,
      en: `The payout of ${amount} was cancelled. The amount is back in your balance.`,
    },
  });
}

async function notifyReferralPayoutRequestDecision({ userId, requestId, approved, amountMinor, reason = '' }) {
  const amount = formatMoney(amountMinor);
  return notifyReferralEvent({
    userId,
    kind: approved ? 'request_approved' : 'request_rejected',
    dedupeKey: `request-decision:${String(requestId)}:${approved ? 'approved' : 'rejected'}`,
    sourceId: requestId,
    title: approved
      ? { fr: 'Demande de paiement acceptée', en: 'Payout request approved' }
      : { fr: 'Demande de paiement refusée', en: 'Payout request rejected' },
    message: approved
      ? {
        fr: `Votre demande de paiement de ${amount} a été acceptée.`,
        en: `Your payout request of ${amount} was approved.`,
      }
      : {
        fr: `Votre demande de paiement de ${amount} a été refusée${reason ? ` : ${reason}` : '.'}`,
        en: `Your payout request of ${amount} was rejected${reason ? `: ${reason}` : '.'}`,
      },
  });
}

module.exports = {
  notifyReferralInviteeUsed,
  notifyReferralPayoutCancelled,
  notifyReferralPayoutPaid,
  notifyReferralPayoutRequestDecision,
  notifyReferralReward,
};
