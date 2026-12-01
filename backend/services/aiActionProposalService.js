const crypto = require('crypto');

const DESCRIPTION_ACTION_TYPE = 'company.description.update';
const DESCRIPTION_MAX_LENGTH = 180;

function normalizeDescriptionProposal(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Le contenu de la proposition est invalide.');
  }
  const keys = Object.keys(input);
  if (keys.length !== 1 || keys[0] !== 'description') {
    throw new Error('La proposition doit uniquement modifier la description.');
  }
  if (typeof input.description !== 'string') {
    throw new Error('La description doit etre du texte.');
  }
  const description = input.description.trim();
  if (description.length > DESCRIPTION_MAX_LENGTH) {
    throw new Error(`La description ne peut pas depasser ${DESCRIPTION_MAX_LENGTH} caracteres.`);
  }
  return { description };
}

function hashDescriptionProposal(payload) {
  const normalized = normalizeDescriptionProposal(payload);
  return crypto.createHash('sha256')
    .update(JSON.stringify({ actionType: DESCRIPTION_ACTION_TYPE, payload: normalized }))
    .digest('hex');
}

function matchesDescriptionProposalHash(payload, expectedHash) {
  if (typeof expectedHash !== 'string' || !/^[a-f0-9]{64}$/i.test(expectedHash)) return false;
  const actual = Buffer.from(hashDescriptionProposal(payload), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  return crypto.timingSafeEqual(actual, expected);
}

module.exports = {
  DESCRIPTION_ACTION_TYPE,
  DESCRIPTION_MAX_LENGTH,
  hashDescriptionProposal,
  matchesDescriptionProposalHash,
  normalizeDescriptionProposal,
};