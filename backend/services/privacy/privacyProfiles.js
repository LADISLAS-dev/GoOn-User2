const PROFILE_KEYS = Object.freeze([
  'standard',
  'medical',
  'legal',
  'financial',
  'hr',
  'government',
  'custom',
]);

const AI_PRIVACY_MODES = Object.freeze([
  'local_only',
  'private_cloud',
  'approved_providers',
  'standard',
]);

const LOCAL_PROVIDERS = Object.freeze(['local', 'private', 'local_model', 'ollama', 'internal']);
const MASKING_MODES = Object.freeze(['report', 'mask', 'tokenize']);
const SENSITIVE_CATEGORIES = Object.freeze([
  'medical',
  'financial',
  'personal_identifiers',
  'contact',
  'documents',
  'account',
  'names',
  'address',
  'custom',
]);

const NOTICE = 'Des mécanismes techniques de protection sont appliqués selon la politique configurée par votre organisation. '
  + 'Ce profil ne certifie pas une conformité réglementaire particulière : votre organisation doit configurer, vérifier et valider ses obligations applicables.';

const ALL_PROVIDERS = Object.freeze(['local', 'openai', 'gemini', 'claude', 'deepseek']);

function clone(value) {
  return JSON.parse(JSON.stringify(value ?? null));
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function deepMerge(base, override) {
  if (!isPlainObject(override)) return clone(base);
  const result = isPlainObject(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    if (isPlainObject(value) && isPlainObject(result[key])) {
      result[key] = deepMerge(result[key], value);
    } else {
      result[key] = Array.isArray(value) ? [...value] : clone(value);
    }
  }
  return result;
}

function normalizeProviderList(value, fallback = []) {
  const list = Array.isArray(value) ? value : (typeof value === 'string' ? value.split(',') : fallback);
  return [...new Set(
    (Array.isArray(list) ? list : [])
      .map((item) => String(item || '').trim().toLowerCase())
      .filter((item) => item && /^[a-z0-9_-]{1,40}$/.test(item))
  )].slice(0, 30);
}

function normalizeDays(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return fallback;
  return Math.min(Math.round(number), 3650);
}

function baseProfile(overrides = {}) {
  return {
    profileKey: 'standard',
    label: 'Standard',
    sector: 'general',
    description: 'Profil par défaut pour les usages généraux avec protection raisonnable des données.',
    retention: {
      transcriptDays: 30,
      recordingDays: 30,
      memoryDays: 30,
    },
    encryption: {
      required: false,
      scope: [],
      originalStorage: 'policy',
    },
    masking: {
      enabled: false,
      mode: 'report',
      categories: ['contact', 'personal_identifiers', 'account', 'documents'],
      handling: {},
      useRedactedTextForAi: false,
      keepOriginalEncrypted: false,
    },
    access: {
      allowedRoles: ['owner', 'manager', 'staff'],
      authorizedUserIds: [],
      restrictToAuthorized: false,
      logAllAccess: false,
    },
    sharing: {
      allowed: true,
      publicSharing: false,
      externalSharing: true,
    },
    export: {
      allowed: true,
      requireAudit: true,
    },
    ai: {
      externalAllowed: true,
      localOnly: false,
      allowedProviders: [...ALL_PROVIDERS],
      mode: 'standard',
    },
    consent: {
      required: true,
      requireAllParticipants: false,
      requireExplicit: true,
    },
    complianceNotice: NOTICE,
    ...overrides,
  };
}

const BUILTIN_PROFILES = Object.freeze({
  standard: () => baseProfile(),
  medical: () => baseProfile({
    profileKey: 'medical',
    label: 'Médical',
    sector: 'sante',
    description: 'Protection renforcée pour les professionnels de santé : chiffrement obligatoire, accès restreint et pas de partage public.',
    retention: { transcriptDays: 30, recordingDays: 7, memoryDays: 30 },
    encryption: {
      required: true,
      scope: ['transcript', 'summary', 'memory', 'audio'],
      originalStorage: 'encrypted',
    },
    masking: {
      enabled: true,
      mode: 'mask',
      categories: ['medical', 'names', 'contact', 'personal_identifiers', 'documents', 'account', 'financial', 'address'],
      handling: {},
      useRedactedTextForAi: true,
      keepOriginalEncrypted: true,
    },
    access: {
      allowedRoles: ['owner', 'manager'],
      authorizedUserIds: [],
      restrictToAuthorized: true,
      logAllAccess: true,
    },
    sharing: { allowed: false, publicSharing: false, externalSharing: false },
    export: { allowed: true, requireAudit: true },
    ai: {
      externalAllowed: false,
      localOnly: true,
      allowedProviders: ['local'],
      mode: 'local_only',
    },
    consent: { required: true, requireAllParticipants: true, requireExplicit: true },
  }),
  legal: () => baseProfile({
    profileKey: 'legal',
    label: 'Juridique',
    sector: 'juridique',
    description: 'Protection renforcée pour les cabinets et services juridiques.',
    retention: { transcriptDays: 90, recordingDays: 30, memoryDays: 90 },
    encryption: {
      required: true,
      scope: ['transcript', 'summary', 'memory', 'audio'],
      originalStorage: 'encrypted',
    },
    masking: {
      enabled: true,
      mode: 'mask',
      categories: ['names', 'contact', 'personal_identifiers', 'documents', 'account', 'financial', 'address'],
      handling: {},
      useRedactedTextForAi: true,
      keepOriginalEncrypted: true,
    },
    access: {
      allowedRoles: ['owner', 'manager'],
      authorizedUserIds: [],
      restrictToAuthorized: true,
      logAllAccess: true,
    },
    sharing: { allowed: false, publicSharing: false, externalSharing: false },
    export: { allowed: true, requireAudit: true },
    ai: {
      externalAllowed: true,
      localOnly: false,
      allowedProviders: ['local', 'openai', 'gemini', 'claude', 'deepseek'],
      mode: 'approved_providers',
    },
    consent: { required: true, requireAllParticipants: true, requireExplicit: true },
  }),
  financial: () => baseProfile({
    profileKey: 'financial',
    label: 'Financier',
    sector: 'finance',
    description: 'Protection des données bancaires, comptables et financières.',
    retention: { transcriptDays: 60, recordingDays: 30, memoryDays: 60 },
    encryption: {
      required: true,
      scope: ['transcript', 'summary', 'memory', 'audio'],
      originalStorage: 'encrypted',
    },
    masking: {
      enabled: true,
      mode: 'mask',
      categories: ['financial', 'account', 'personal_identifiers', 'contact', 'names', 'documents', 'address'],
      handling: {},
      useRedactedTextForAi: true,
      keepOriginalEncrypted: true,
    },
    access: {
      allowedRoles: ['owner', 'manager'],
      authorizedUserIds: [],
      restrictToAuthorized: true,
      logAllAccess: true,
    },
    sharing: { allowed: false, publicSharing: false, externalSharing: false },
    export: { allowed: true, requireAudit: true },
    ai: {
      externalAllowed: true,
      localOnly: false,
      allowedProviders: ['local', 'openai', 'gemini', 'claude', 'deepseek'],
      mode: 'approved_providers',
    },
    consent: { required: true, requireAllParticipants: true, requireExplicit: true },
  }),
  hr: () => baseProfile({
    profileKey: 'hr',
    label: 'Ressources humaines',
    sector: 'rh',
    description: 'Protection des entretiens, évaluations et données personnelles des collaborateurs.',
    retention: { transcriptDays: 60, recordingDays: 30, memoryDays: 60 },
    encryption: {
      required: true,
      scope: ['transcript', 'summary', 'memory', 'audio'],
      originalStorage: 'encrypted',
    },
    masking: {
      enabled: true,
      mode: 'mask',
      categories: ['names', 'contact', 'personal_identifiers', 'documents', 'financial', 'account', 'medical', 'address'],
      handling: {},
      useRedactedTextForAi: true,
      keepOriginalEncrypted: true,
    },
    access: {
      allowedRoles: ['owner', 'manager'],
      authorizedUserIds: [],
      restrictToAuthorized: true,
      logAllAccess: true,
    },
    sharing: { allowed: false, publicSharing: false, externalSharing: false },
    export: { allowed: true, requireAudit: true },
    ai: {
      externalAllowed: true,
      localOnly: false,
      allowedProviders: ['local', 'openai', 'gemini', 'claude', 'deepseek'],
      mode: 'approved_providers',
    },
    consent: { required: true, requireAllParticipants: true, requireExplicit: true },
  }),
  government: () => baseProfile({
    profileKey: 'government',
    label: 'Gouvernement',
    sector: 'public',
    description: 'Protection renforcée pour les administrations et organismes publics.',
    retention: { transcriptDays: 90, recordingDays: 30, memoryDays: 90 },
    encryption: {
      required: true,
      scope: ['transcript', 'summary', 'memory', 'audio'],
      originalStorage: 'encrypted',
    },
    masking: {
      enabled: true,
      mode: 'mask',
      categories: ['medical', 'financial', 'personal_identifiers', 'contact', 'documents', 'account', 'names', 'address'],
      handling: {},
      useRedactedTextForAi: true,
      keepOriginalEncrypted: true,
    },
    access: {
      allowedRoles: ['owner', 'manager'],
      authorizedUserIds: [],
      restrictToAuthorized: true,
      logAllAccess: true,
    },
    sharing: { allowed: false, publicSharing: false, externalSharing: false },
    export: { allowed: true, requireAudit: true },
    ai: {
      externalAllowed: false,
      localOnly: true,
      allowedProviders: ['local'],
      mode: 'local_only',
    },
    consent: { required: true, requireAllParticipants: true, requireExplicit: true },
  }),
  custom: () => baseProfile({
    profileKey: 'custom',
    label: 'Personnalisé',
    description: 'Profil défini par l’organisation à partir des mécanismes disponibles.',
  }),
});

function normalizeProfileKey(value, fallback = 'standard') {
  const key = String(value || '').trim().toLowerCase();
  return PROFILE_KEYS.includes(key) ? key : fallback;
}

function normalizeAiMode(value, fallback = undefined) {
  if (value === undefined || value === null) return fallback;
  const mode = String(value).trim().toLowerCase();
  if (mode === '') return '';
  return AI_PRIVACY_MODES.includes(mode) ? mode : fallback;
}

function getBuiltinProfile(key) {
  const normalized = normalizeProfileKey(key);
  return clone((BUILTIN_PROFILES[normalized] || BUILTIN_PROFILES.standard)());
}

function normalizeCustomConfig(input = {}) {
  if (!isPlainObject(input)) return {};
  const clean = {};
  if (input.retention && isPlainObject(input.retention)) {
    clean.retention = {};
    for (const field of ['transcriptDays', 'recordingDays', 'memoryDays']) {
      const days = normalizeDays(input.retention[field], undefined);
      if (days !== undefined) clean.retention[field] = days;
    }
  }
  if (input.retentionDays !== undefined) {
    clean.retention = { ...(clean.retention || {}), transcriptDays: normalizeDays(input.retentionDays, 30) };
  }
  if (input.recordingRetentionDays !== undefined) {
    clean.retention = { ...(clean.retention || {}), recordingDays: normalizeDays(input.recordingRetentionDays, 30) };
  }
  if (input.memoryRetentionDays !== undefined) {
    clean.retention = { ...(clean.retention || {}), memoryDays: normalizeDays(input.memoryRetentionDays, 30) };
  }

  if (isPlainObject(input.encryption)) {
    clean.encryption = {};
    if (input.encryption.required !== undefined) clean.encryption.required = Boolean(input.encryption.required);
    if (Array.isArray(input.encryption.scope)) {
      const allowedScope = new Set(['transcript', 'summary', 'memory', 'audio']);
      clean.encryption.scope = [...new Set(input.encryption.scope.map(String).filter((item) => allowedScope.has(item)))];
    }
  }

  if (isPlainObject(input.masking)) {
    clean.masking = {};
    if (input.masking.enabled !== undefined) clean.masking.enabled = Boolean(input.masking.enabled);
    if (input.masking.mode !== undefined) {
      const mode = String(input.masking.mode || '').trim().toLowerCase();
      if (MASKING_MODES.includes(mode)) clean.masking.mode = mode;
    }
    if (Array.isArray(input.masking.categories)) {
      clean.masking.categories = [...new Set(
        input.masking.categories.map((item) => String(item || '').trim().toLowerCase()).filter(Boolean)
      )].slice(0, 40);
    }
    if (isPlainObject(input.masking.handling)) {
      const allowed = new Set(['report', 'mask', 'tokenize', 'encrypt', 'ignore']);
      clean.masking.handling = {};
      for (const [category, handling] of Object.entries(input.masking.handling)) {
        const value = String(handling || '').trim().toLowerCase();
        if (allowed.has(value)) clean.masking.handling[category] = value;
      }
    }
    if (input.masking.useRedactedTextForAi !== undefined) {
      clean.masking.useRedactedTextForAi = Boolean(input.masking.useRedactedTextForAi);
    }
    if (input.masking.keepOriginalEncrypted !== undefined) {
      clean.masking.keepOriginalEncrypted = Boolean(input.masking.keepOriginalEncrypted);
    }
  }
  if (input.maskingEnabled !== undefined) {
    clean.masking = { ...(clean.masking || {}), enabled: Boolean(input.maskingEnabled) };
  }
  if (input.redactionMode !== undefined) {
    const mode = String(input.redactionMode || '').trim().toLowerCase();
    if (MASKING_MODES.includes(mode)) clean.masking = { ...(clean.masking || {}), mode };
  }

  if (isPlainObject(input.access)) {
    clean.access = {};
    if (Array.isArray(input.access.allowedRoles)) {
      clean.access.allowedRoles = [...new Set(
        input.access.allowedRoles.map((role) => String(role || '').trim().toLowerCase()).filter(Boolean)
      )].slice(0, 20);
    }
    if (Array.isArray(input.access.authorizedUserIds)) {
      clean.access.authorizedUserIds = [...new Set(
        input.access.authorizedUserIds.map((id) => String(id || '').trim()).filter(Boolean)
      )].slice(0, 200);
    }
    if (input.access.restrictToAuthorized !== undefined) {
      clean.access.restrictToAuthorized = Boolean(input.access.restrictToAuthorized);
    }
    if (input.access.logAllAccess !== undefined) clean.access.logAllAccess = Boolean(input.access.logAllAccess);
  }

  if (isPlainObject(input.sharing)) {
    clean.sharing = {};
    for (const field of ['allowed', 'publicSharing', 'externalSharing']) {
      if (input.sharing[field] !== undefined) clean.sharing[field] = Boolean(input.sharing[field]);
    }
  }
  if (input.sharingAllowed !== undefined) clean.sharing = { ...(clean.sharing || {}), allowed: Boolean(input.sharingAllowed) };
  if (input.publicSharingAllowed !== undefined) clean.sharing = { ...(clean.sharing || {}), publicSharing: Boolean(input.publicSharingAllowed) };

  if (isPlainObject(input.export)) {
    clean.export = {};
    if (input.export.allowed !== undefined) clean.export.allowed = Boolean(input.export.allowed);
    if (input.export.requireAudit !== undefined) clean.export.requireAudit = Boolean(input.export.requireAudit);
  }
  if (input.exportAllowed !== undefined) clean.export = { ...(clean.export || {}), allowed: Boolean(input.exportAllowed) };

  if (isPlainObject(input.ai)) {
    clean.ai = {};
    if (input.ai.externalAllowed !== undefined) clean.ai.externalAllowed = Boolean(input.ai.externalAllowed);
    if (input.ai.localOnly !== undefined) clean.ai.localOnly = Boolean(input.ai.localOnly);
    if (input.ai.allowedProviders !== undefined) clean.ai.allowedProviders = normalizeProviderList(input.ai.allowedProviders);
    if (input.ai.mode !== undefined) {
      const mode = normalizeAiMode(input.ai.mode);
      if (mode) clean.ai.mode = mode;
    }
  }
  if (input.externalAiAllowed !== undefined) clean.ai = { ...(clean.ai || {}), externalAllowed: Boolean(input.externalAiAllowed) };
  if (input.allowedAiProviders !== undefined) clean.ai = { ...(clean.ai || {}), allowedProviders: normalizeProviderList(input.allowedAiProviders) };
  if (input.aiMode !== undefined) {
    const mode = normalizeAiMode(input.aiMode);
    if (mode) clean.ai = { ...(clean.ai || {}), mode };
  }

  if (isPlainObject(input.consent)) {
    clean.consent = {};
    for (const field of ['required', 'requireAllParticipants', 'requireExplicit']) {
      if (input.consent[field] !== undefined) clean.consent[field] = Boolean(input.consent[field]);
    }
  }

  if (isPlainObject(input.customCategories)) {
    clean.customCategories = {};
    for (const [key, category] of Object.entries(input.customCategories).slice(0, 20)) {
      const normalizedKey = String(key || '').trim().toLowerCase();
      if (!/^[a-z0-9_:-]{1,40}$/.test(normalizedKey)) continue;
      if (!isPlainObject(category)) continue;
      clean.customCategories[normalizedKey] = {
        label: String(category.label || normalizedKey).trim().slice(0, 80),
        keywords: (Array.isArray(category.keywords) ? category.keywords : [])
          .map((item) => String(item || '').trim()).filter(Boolean).slice(0, 100),
        patterns: (Array.isArray(category.patterns) ? category.patterns : [])
          .map((item) => String(item || '').trim()).filter(Boolean).slice(0, 50),
        confidence: Math.min(Math.max(Number(category.confidence) || 0.8, 0), 1),
        handling: ['report', 'mask', 'tokenize', 'encrypt', 'ignore'].includes(String(category.handling || '').toLowerCase())
          ? String(category.handling).toLowerCase()
          : undefined,
      };
      if (clean.customCategories[normalizedKey].handling === undefined) {
        delete clean.customCategories[normalizedKey].handling;
      }
    }
  }
  return clean;
}

function normalizePolicy(policyInput = {}) {
  const source = isPlainObject(policyInput) ? policyInput : {};
  const profileKey = normalizeProfileKey(source.profileKey, 'standard');
  let policy = getBuiltinProfile(profileKey);
  const customConfig = normalizeCustomConfig(source.customConfig || source.config || {});
  if (Object.keys(customConfig).length) {
    policy = deepMerge(policy, customConfig);
  }
  // Allow direct top-level config fields when callers provide a raw policy.
  const direct = normalizeCustomConfig(source);
  if (Object.keys(direct).length) {
    policy = deepMerge(policy, direct);
  }

  const aiMode = normalizeAiMode(source.aiMode, policy.ai?.mode || 'standard') || 'standard';
  policy.profileKey = profileKey;
  policy.aiMode = aiMode;
  policy.ai = { ...(policy.ai || {}) };
  policy.ai.mode = aiMode;
  if (Array.isArray(source.allowedAiProviders) && source.allowedAiProviders.length) {
    policy.ai.allowedProviders = normalizeProviderList(source.allowedAiProviders, policy.ai.allowedProviders);
  }
  policy.ai.allowedProviders = normalizeProviderList(policy.ai?.allowedProviders, []);
  policy.ai.externalAllowed = policy.ai?.externalAllowed !== false;
  policy.ai.localOnly = Boolean(policy.ai?.localOnly) || aiMode === 'local_only';
  if (aiMode === 'local_only') {
    // local_only always blocks external providers even if the allowed list includes them.
    policy.ai.externalAllowed = false;
    policy.ai.localOnly = true;
    policy.ai.allowedProviders = policy.ai.allowedProviders.filter((provider) => LOCAL_PROVIDERS.includes(provider));
    if (!policy.ai.allowedProviders.length) policy.ai.allowedProviders = ['local'];
  }

  policy.retention = {
    transcriptDays: normalizeDays(policy.retention?.transcriptDays, 30),
    recordingDays: normalizeDays(policy.retention?.recordingDays, 30),
    memoryDays: normalizeDays(policy.retention?.memoryDays, 30),
  };
  policy.encryption = {
    required: policy.encryption?.required === true,
    scope: Array.isArray(policy.encryption?.scope)
      ? [...new Set(policy.encryption.scope.map(String).filter((item) => ['transcript', 'summary', 'memory', 'audio'].includes(item)))]
      : [],
    originalStorage: policy.encryption?.originalStorage === 'encrypted' ? 'encrypted' : 'policy',
  };
  policy.masking = {
    enabled: policy.masking?.enabled === true,
    mode: MASKING_MODES.includes(policy.masking?.mode) ? policy.masking.mode : 'report',
    categories: Array.isArray(policy.masking?.categories) && policy.masking.categories.length
      ? [...new Set(policy.masking.categories.map(String))]
      : ['contact', 'personal_identifiers', 'account', 'documents'],
    handling: isPlainObject(policy.masking?.handling) ? { ...policy.masking.handling } : {},
    useRedactedTextForAi: policy.masking?.useRedactedTextForAi === true
      || (policy.masking?.enabled === true && ['mask', 'tokenize'].includes(policy.masking?.mode) && policy.masking?.useRedactedTextForAi !== false),
    keepOriginalEncrypted: policy.masking?.keepOriginalEncrypted === true,
    customCategories: isPlainObject(policy.masking?.customCategories)
      ? policy.masking.customCategories
      : (customConfig.customCategories || direct.customCategories || {}),
  };
  // Keep custom categories reachable from the top-level policy too.
  if (customConfig.customCategories || direct.customCategories) {
    policy.customCategories = { ...(customConfig.customCategories || {}), ...(direct.customCategories || {}) };
  } else if (isPlainObject(policy.customCategories)) {
    policy.customCategories = { ...policy.customCategories };
  } else {
    policy.customCategories = {};
  }
  policy.access = {
    allowedRoles: Array.isArray(policy.access?.allowedRoles) && policy.access.allowedRoles.length
      ? [...new Set(policy.access.allowedRoles.map((role) => String(role).toLowerCase()))]
      : ['owner', 'manager', 'staff'],
    authorizedUserIds: Array.isArray(policy.access?.authorizedUserIds)
      ? [...new Set(policy.access.authorizedUserIds.map((id) => String(id).trim()).filter(Boolean))]
      : [],
    restrictToAuthorized: policy.access?.restrictToAuthorized === true,
    logAllAccess: policy.access?.logAllAccess === true,
  };
  policy.sharing = {
    allowed: policy.sharing?.allowed !== false,
    publicSharing: policy.sharing?.publicSharing === true,
    externalSharing: policy.sharing?.externalSharing !== false,
  };
  policy.export = {
    allowed: policy.export?.allowed !== false,
    requireAudit: policy.export?.requireAudit !== false,
  };
  policy.consent = {
    required: policy.consent?.required !== false,
    requireAllParticipants: policy.consent?.requireAllParticipants === true,
    requireExplicit: policy.consent?.requireExplicit !== false,
  };

  // Medical safeguards are mandatory for the Medical profile.
  if (profileKey === 'medical') {
    policy.encryption.required = true;
    policy.encryption.scope = ['transcript', 'summary', 'memory', 'audio'];
    policy.encryption.originalStorage = 'encrypted';
    policy.sharing.allowed = false;
    policy.sharing.publicSharing = false;
    policy.sharing.externalSharing = false;
    policy.access.logAllAccess = true;
    policy.consent.required = true;
    policy.consent.requireAllParticipants = true;
    policy.masking.enabled = true;
    if (!policy.masking.categories.length) {
      policy.masking.categories = ['medical', 'names', 'contact', 'personal_identifiers', 'documents', 'account', 'financial', 'address'];
    }
    if (!policy.masking.mode || policy.masking.mode === 'report') policy.masking.mode = 'mask';
    policy.masking.useRedactedTextForAi = true;
  }

  // Always derive explicit top-level flags from normalized blocks.
  policy.retentionDays = policy.retention.transcriptDays;
  policy.recordingRetentionDays = policy.retention.recordingDays;
  policy.memoryRetentionDays = policy.retention.memoryDays;
  policy.encryptionRequired = policy.encryption.required;
  policy.maskingEnabled = policy.masking.enabled;
  policy.exportAllowed = policy.export.allowed;
  policy.sharingAllowed = policy.sharing.allowed;
  policy.publicSharingAllowed = policy.sharing.publicSharing;
  policy.externalAiAllowed = policy.ai.externalAllowed;
  policy.allowedAiProviders = [...policy.ai.allowedProviders];
  policy.aiAllowedProviders = [...policy.ai.allowedProviders];
  policy.complianceNotice = policy.complianceNotice || NOTICE;
  policy.notice = NOTICE;
  policy.isMedical = profileKey === 'medical';
  return policy;
}

function buildPolicyFromDocument(profileKey, document = {}) {
  return normalizePolicy({
    profileKey: profileKey || document.profileKey || 'standard',
    aiMode: document.aiMode || undefined,
    allowedAiProviders: Array.isArray(document.allowedAiProviders) && document.allowedAiProviders.length
      ? document.allowedAiProviders
      : undefined,
    customConfig: document.customConfig || {},
  });
}

function mergePolicyDocuments({ companyDocument = null, meetingDocument = null, session = null, settings = null } = {}) {
  const companyProfileKey = companyDocument?.profileKey
    || session?.privacyProfileKey
    || settings?.privacyProfileKey
    || 'standard';
  const companyConfig = {
    ...(companyDocument?.customConfig || {}),
    ...(settings?.privacyCustomConfig || {}),
    ...(session?.privacyCustomConfig || {}),
  };
  const meetingConfig = meetingDocument?.customConfig || {};
  const customConfig = deepMerge(companyConfig, meetingConfig);

  const companyAllowedProviders = Array.isArray(companyDocument?.allowedAiProviders) && companyDocument.allowedAiProviders.length
    ? companyDocument.allowedAiProviders
    : (Array.isArray(settings?.allowedAiProviders) && settings.allowedAiProviders.length ? settings.allowedAiProviders : undefined);
  const meetingAllowedProviders = Array.isArray(meetingDocument?.allowedAiProviders) && meetingDocument.allowedAiProviders.length
    ? meetingDocument.allowedAiProviders
    : (Array.isArray(session?.allowedAiProviders) && session.allowedAiProviders.length ? session.allowedAiProviders : undefined);
  const allowedAiProviders = meetingAllowedProviders || companyAllowedProviders;

  const profileKey = normalizeProfileKey(meetingDocument?.profileKey || companyProfileKey);
  const aiMode = normalizeAiMode(
    meetingDocument?.aiMode || session?.aiPrivacyMode || companyDocument?.aiMode || settings?.aiPrivacyMode,
    undefined
  );

  const policy = normalizePolicy({
    profileKey,
    aiMode: aiMode || undefined,
    allowedAiProviders,
    customConfig,
  });
  policy.source = meetingDocument ? 'meeting' : (companyDocument ? 'company' : 'default');
  policy.companyProfileId = companyDocument?._id ? String(companyDocument._id) : null;
  policy.meetingProfileId = meetingDocument?._id ? String(meetingDocument._id) : null;
  policy.hasMeetingOverride = Boolean(meetingDocument);
  return policy;
}

function isLocalProvider(provider) {
  return LOCAL_PROVIDERS.includes(String(provider || '').trim().toLowerCase());
}

function resolveAiProviderAuthorization(policyInput, provider = 'openai') {
  const policy = normalizePolicy(policyInput || {});
  const requested = String(provider || 'openai').trim().toLowerCase() || 'openai';
  const local = isLocalProvider(requested);
  const allowedProviders = policy.ai.allowedProviders || [];
  const mode = policy.aiMode || 'standard';

  if (mode === 'local_only' && !local) {
    return {
      allowed: false,
      code: 'PRIVACY_EXTERNAL_AI_FORBIDDEN',
      message: 'Le mode de confidentialité « Local Only » interdit l’utilisation d’un fournisseur IA externe.',
      provider: requested,
      mode,
    };
  }
  if (local) {
    if (allowedProviders.length && !allowedProviders.includes(requested) && !allowedProviders.includes('local')) {
      return {
        allowed: false,
        code: 'PRIVACY_AI_PROVIDER_NOT_ALLOWED',
        message: 'Le fournisseur IA local n’est pas autorisé par la politique de confidentialité.',
        provider: requested,
        mode,
      };
    }
    return { allowed: true, provider: requested, mode };
  }
  if (policy.ai.externalAllowed === false) {
    return {
      allowed: false,
      code: 'PRIVACY_EXTERNAL_AI_FORBIDDEN',
      message: 'Les fournisseurs IA externes sont désactivés par la politique de confidentialité.',
      provider: requested,
      mode,
    };
  }
  if (!allowedProviders.includes(requested)) {
    return {
      allowed: false,
      code: 'PRIVACY_AI_PROVIDER_NOT_ALLOWED',
      message: `Le fournisseur IA « ${requested} » n’est pas autorisé par la politique de confidentialité.`,
      provider: requested,
      mode,
    };
  }
  return { allowed: true, provider: requested, mode };
}

function describeProfiles() {
  return {
    profiles: PROFILE_KEYS.map((key) => {
      const profile = getBuiltinProfile(key);
      return {
        key: profile.profileKey,
        label: profile.label,
        sector: profile.sector,
        description: profile.description,
        retention: profile.retention,
        encryption: profile.encryption,
        masking: profile.masking,
        access: profile.access,
        sharing: profile.sharing,
        export: profile.export,
        ai: profile.ai,
        consent: profile.consent,
      };
    }),
    aiPrivacyModes: AI_PRIVACY_MODES,
    defaultProfile: 'standard',
    notice: NOTICE,
    complianceClaim: false,
  };
}

module.exports = {
  AI_PRIVACY_MODES,
  ALL_PROVIDERS,
  BUILTIN_PROFILES,
  LOCAL_PROVIDERS,
  MASKING_MODES,
  NOTICE,
  PROFILE_KEYS,
  SENSITIVE_CATEGORIES,
  buildPolicyFromDocument,
  describeProfiles,
  deepMerge,
  getBuiltinProfile,
  isLocalProvider,
  isPlainObject,
  mergePolicyDocuments,
  normalizeAiMode,
  normalizeCustomConfig,
  normalizePolicy,
  normalizeProfileKey,
  normalizeProviderList,
  resolveAiProviderAuthorization,
};
