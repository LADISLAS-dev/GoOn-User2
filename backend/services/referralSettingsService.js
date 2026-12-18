'use strict';

const mongoose = require('mongoose');
const ReferralSettings = require('../models/ReferralSettings');

const SETTINGS_KEY = 'default';
const DEFAULT_REFERRAL_SETTINGS = Object.freeze({
  rewardAmountMinor: 500,
  currency: 'USD',
  minPayoutMinor: 1000,
  maxInvitesPerDay: 20,
  requireVerifiedAccount: true,
  autoPayoutEnabled: false,
});

function settingsError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function normalizeSettings(doc = {}) {
  const rewardAmountMinor = Number(doc.rewardAmountMinor);
  const minPayoutMinor = Number(doc.minPayoutMinor);
  const maxInvitesPerDay = Number(doc.maxInvitesPerDay);
  return {
    rewardAmountMinor: Number.isSafeInteger(rewardAmountMinor) && rewardAmountMinor > 0
      ? rewardAmountMinor
      : DEFAULT_REFERRAL_SETTINGS.rewardAmountMinor,
    currency: String(doc.currency || DEFAULT_REFERRAL_SETTINGS.currency).trim().toUpperCase().slice(0, 3) || 'USD',
    minPayoutMinor: Number.isSafeInteger(minPayoutMinor) && minPayoutMinor > 0
      ? minPayoutMinor
      : DEFAULT_REFERRAL_SETTINGS.minPayoutMinor,
    maxInvitesPerDay: Number.isSafeInteger(maxInvitesPerDay) && maxInvitesPerDay > 0
      ? maxInvitesPerDay
      : DEFAULT_REFERRAL_SETTINGS.maxInvitesPerDay,
    requireVerifiedAccount: doc.requireVerifiedAccount !== false,
    autoPayoutEnabled: doc.autoPayoutEnabled === true,
  };
}

async function getReferralSettings() {
  if (mongoose.connection.readyState !== 1) return { ...DEFAULT_REFERRAL_SETTINGS };
  const doc = await ReferralSettings.findOne({ key: SETTINGS_KEY }).lean();
  return normalizeSettings(doc || {});
}

function readMoneyValue(input, minorKey, amountKey) {
  if (input[minorKey] !== undefined && input[minorKey] !== null && input[minorKey] !== '') {
    const value = Number(input[minorKey]);
    if (!Number.isSafeInteger(value)) throw settingsError('Le montant doit être un nombre entier de cents.');
    return value;
  }
  if (input[amountKey] !== undefined && input[amountKey] !== null && input[amountKey] !== '') {
    const value = Number(input[amountKey]);
    if (!Number.isFinite(value)) throw settingsError('Le montant est invalide.');
    return Math.round(value * 100);
  }
  return undefined;
}

async function updateReferralSettings({ input = {}, actorId = null } = {}) {
  if (mongoose.connection.readyState !== 1) throw settingsError('Base de données indisponible.', 503);
  const patch = {};

  const rewardAmountMinor = readMoneyValue(input, 'rewardAmountMinor', 'rewardAmount');
  if (rewardAmountMinor !== undefined) {
    if (rewardAmountMinor < 1 || rewardAmountMinor > 1000000) {
      throw settingsError('La récompense doit être comprise entre 0,01 $ et 10 000 $.');
    }
    patch.rewardAmountMinor = rewardAmountMinor;
  }

  const minPayoutMinor = readMoneyValue(input, 'minPayoutMinor', 'minPayoutAmount');
  if (minPayoutMinor !== undefined) {
    if (minPayoutMinor < 1 || minPayoutMinor > 1000000) {
      throw settingsError('Le seuil de paiement doit être compris entre 0,01 $ et 10 000 $.');
    }
    patch.minPayoutMinor = minPayoutMinor;
  }

  if (input.maxInvitesPerDay !== undefined) {
    const value = Number(input.maxInvitesPerDay);
    if (!Number.isSafeInteger(value) || value < 1 || value > 1000) {
      throw settingsError('La limite quotidienne doit être un entier entre 1 et 1000.');
    }
    patch.maxInvitesPerDay = value;
  }
  if (input.requireVerifiedAccount !== undefined) {
    patch.requireVerifiedAccount = Boolean(input.requireVerifiedAccount);
  }
  if (input.autoPayoutEnabled !== undefined) {
    patch.autoPayoutEnabled = Boolean(input.autoPayoutEnabled);
  }

  if (!Object.keys(patch).length) throw settingsError('Aucune modification valide.');
  patch.updatedBy = actorId || null;
  const saved = await ReferralSettings.findOneAndUpdate(
    { key: SETTINGS_KEY },
    { $set: patch, $setOnInsert: { key: SETTINGS_KEY } },
    { upsert: true, new: true, runValidators: true },
  ).lean();
  return normalizeSettings(saved);
}

module.exports = {
  DEFAULT_REFERRAL_SETTINGS,
  getReferralSettings,
  normalizeSettings,
  updateReferralSettings,
};
