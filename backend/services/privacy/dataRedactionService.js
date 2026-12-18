const encryptionService = require('../encryptionService');
const { detectRawEntities, maskPreview, mergeOverlaps } = require('./detectionRules');
const { normalizePolicy, SENSITIVE_CATEGORIES } = require('./privacyProfiles');
const { detectSensitiveData } = require('./sensitiveDataService');

const DEFAULT_TOKEN_LABELS = Object.freeze({
  email: 'EMAIL',
  phone: 'PHONE',
  address: 'ADDRESS',
  iban: 'ACCOUNT',
  bank_card: 'ACCOUNT',
  bank_account_fr: 'ACCOUNT',
  national_id: 'IDENTIFIER',
  identifier: 'IDENTIFIER',
  document_number: 'DOCUMENT',
  business_id: 'DOCUMENT',
  monetary_amount: 'FINANCIAL',
  medical_record: 'MEDICAL',
  medical_term: 'MEDICAL',
  name: 'NAME',
});

function normalizeCategories(value) {
  if (value === undefined) return [...SENSITIVE_CATEGORIES];
  if (typeof value === 'string') value = value.split(',');
  if (!Array.isArray(value)) return [...SENSITIVE_CATEGORIES];
  return [...new Set(value.map((item) => String(item || '').trim().toLowerCase()).filter(Boolean))];
}

function normalizeRedactionConfig(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  let base = source;
  if (source.profileKey || source.masking) {
    const policy = source.profileKey ? normalizePolicy(source) : source;
    base = {
      ...policy,
      ...(policy.masking || {}),
      customCategories: policy.customCategories || policy.masking?.customCategories || {},
    };
  }
  const modeRaw = String(base.mode || base.redactionMode || 'mask').trim().toLowerCase();
  const mode = ['mask', 'tokenize', 'report'].includes(modeRaw) ? modeRaw : 'mask';
  return {
    enabled: base.enabled !== false,
    mode,
    categories: normalizeCategories(base.categories),
    handling: base.handling && typeof base.handling === 'object' ? { ...base.handling } : {},
    knownNames: Array.isArray(base.knownNames) ? [...base.knownNames] : [],
    participants: Array.isArray(base.participants) ? base.participants : [],
    customCategories: base.customCategories && typeof base.customCategories === 'object' ? base.customCategories : {},
    tokenLabels: base.tokenLabels && typeof base.tokenLabels === 'object' ? base.tokenLabels : {},
    placeholder: typeof base.placeholder === 'string' && base.placeholder.trim() ? base.placeholder.trim() : '',
    useRedactedTextForAi: base.useRedactedTextForAi === true,
    keepOriginalEncrypted: base.keepOriginalEncrypted === true,
  };
}

function buildTokenLabel(entity, config) {
  const explicit = config.tokenLabels?.[entity.type] || config.tokenLabels?.[entity.category];
  if (explicit) return String(explicit).toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 30);
  if (DEFAULT_TOKEN_LABELS[entity.type]) return DEFAULT_TOKEN_LABELS[entity.type];
  return String(entity.category || 'CUSTOM').toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 30) || 'CUSTOM';
}

function resolveEntityHandling(entity, config) {
  const raw = config.handling?.[entity.category] || config.handling?.[entity.type];
  const mode = String(raw || config.mode || 'mask').toLowerCase();
  if (mode === 'ignore' || mode === 'report') return 'skip';
  return mode === 'tokenize' ? 'tokenize' : (mode === 'encrypt' ? 'encrypt' : 'mask');
}

function redactText(text, configInput = {}, options = {}) {
  const config = normalizeRedactionConfig(configInput);
  const source = typeof text === 'string' ? text : String(text ?? '');
  const report = detectSensitiveData(source, {
    knownNames: config.knownNames,
    participants: config.participants,
    customCategories: config.customCategories,
    handling: config.handling,
    handlingMode: config.mode === 'report' ? 'report' : (config.mode === 'tokenize' ? 'tokenize' : 'mask'),
  });
  if (!config.enabled || config.mode === 'report') {
    return {
      redactedText: source,
      originalLength: source.length,
      redactedLength: source.length,
      count: 0,
      entities: [],
      tokens: {},
      report,
      applied: false,
      mode: config.mode,
    };
  }

  const rawEntities = detectRawEntities(source, {
    knownNames: config.knownNames,
    participants: config.participants,
    customCategories: config.customCategories,
  });
  const allowed = new Set(config.categories);
  const selected = mergeOverlaps(rawEntities).filter((entity) => {
    const isConfiguredCustom = Boolean(config.customCategories?.[entity.category]);
    const customAllowed = isConfiguredCustom && (allowed.has(entity.category) || allowed.has('custom'));
    if (!allowed.has(entity.category) && !allowed.has(entity.type) && !customAllowed) return false;
    const handling = resolveEntityHandling(entity, config);
    if (handling === 'skip') return false;
    entity._handling = handling;
    return true;
  });

  const counters = {};
  const tokenByValue = new Map();
  const tokens = {};
  const entities = [];
  const replacements = [];
  for (const entity of selected) {
    const label = buildTokenLabel(entity, config);
    const valueKey = `${label}:${String(entity.value).toLowerCase()}`;
    let token = tokenByValue.get(valueKey);
    if (!token) {
      counters[label] = (counters[label] || 0) + 1;
      token = config.placeholder
        ? config.placeholder
        : `[${label}_${counters[label]}]`;
      tokenByValue.set(valueKey, token);
      tokens[label] = (tokens[label] || 0) + 1;
    }
    replacements.push({
      start: entity.start,
      end: entity.end,
      token,
      category: entity.category,
      type: entity.type,
      label: entity.label,
      confidence: Math.round(entity.confidence * 100) / 100,
      handling: entity._handling,
    });
    entities.push({
      category: entity.category,
      type: entity.type,
      label: entity.label,
      start: entity.start,
      end: entity.end,
      confidence: Math.round(entity.confidence * 100) / 100,
      severity: entity.severity || 'medium',
      handling: entity._handling,
      replacement: token,
      preview: maskPreview(entity.value, entity.type),
    });
  }

  let redactedText = source;
  for (let index = replacements.length - 1; index >= 0; index -= 1) {
    const replacement = replacements[index];
    redactedText = `${redactedText.slice(0, replacement.start)}${replacement.token}${redactedText.slice(replacement.end)}`;
  }

  return {
    redactedText,
    originalLength: source.length,
    redactedLength: redactedText.length,
    count: entities.length,
    entities,
    tokens,
    report,
    applied: entities.length > 0,
    mode: config.mode,
  };
}

function redactSegments(segments = [], configInput = {}, options = {}) {
  const config = normalizeRedactionConfig(configInput);
  const list = Array.isArray(segments) ? segments : [];
  const redactedSegments = [];
  const entities = [];
  const tokens = {};
  let count = 0;
  for (const segment of list) {
    const plain = typeof segment?.toObject === 'function' ? segment.toObject() : { ...(segment || {}) };
    const result = redactText(plain.text || '', config, options);
    count += result.count;
    for (const entity of result.entities) {
      entities.push({ ...entity, segmentIndex: redactedSegments.length });
    }
    for (const [label, amount] of Object.entries(result.tokens || {})) {
      tokens[label] = (tokens[label] || 0) + amount;
    }
    redactedSegments.push({ ...plain, text: result.redactedText });
  }
  return {
    segments: redactedSegments,
    count,
    entities,
    tokens,
    mode: config.mode,
  };
}

function redactValue(value, configInput = {}, depth = 0) {
  if (depth > 8) return value;
  if (typeof value === 'string') {
    return redactText(value, configInput).redactedText;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, configInput, depth + 1));
  }
  if (value && typeof value === 'object') {
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = redactValue(item, configInput, depth + 1);
    }
    return result;
  }
  return value;
}

function encryptOriginalText(text, options = {}) {
  const source = typeof text === 'string' ? text : String(text ?? '');
  const envelope = encryptionService.encrypt(source, { env: options.env || process.env });
  return {
    encrypted: true,
    envelope,
    algorithm: 'AES-256-GCM',
    keyId: encryptionService.generateKeyId(options.version),
  };
}

function decryptOriginalText(envelope, options = {}) {
  if (!encryptionService.isEncrypted(envelope)) return String(envelope ?? '');
  return encryptionService.decrypt(envelope, { env: options.env || process.env });
}

function redactTranscriptText(segments = [], policyOrConfig = {}, options = {}) {
  return redactSegments(segments, policyOrConfig, options);
}

module.exports = {
  DEFAULT_TOKEN_LABELS,
  decryptOriginalText,
  encryptOriginalText,
  normalizeRedactionConfig,
  redactSegments,
  redactText,
  redactTranscriptText,
  redactValue,
};
