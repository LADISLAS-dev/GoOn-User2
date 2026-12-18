const COMMON_NAME_STOPWORDS = new Set([
  'réunion', 'reunion', 'commercial', 'commerciale', 'client', 'clients', 'projet', 'rapport',
  'compte', 'rendu', 'actions', 'decision', 'décision', 'décisions', 'points', 'prochaine',
  'étape', 'étapes', 'date', 'heure', 'téléphone', 'telephone', 'email', 'adresse', 'merci',
  'bonjour', 'cordialement', 'madame', 'monsieur', 'docteur', 'maître', 'maitre', 'patient',
  'patiente', 'dossier', 'facture', 'devis', 'commande', 'produit', 'service', 'équipe',
  'equipe', 'entreprise', 'société', 'societe', 'objectif', 'budget', 'planning', 'livraison',
  'contrat', 'générale', 'generale', 'compte', 'résumé', 'resume', 'synthèse', 'synthese',
  'séance', 'seance', 'suivi', 'contexte', 'risque', 'risques', 'opportunité', 'opportunité',
]);

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function safeRegex(pattern, flags = 'gi') {
  if (pattern instanceof RegExp) {
    const normalizedFlags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
    return new RegExp(pattern.source, normalizedFlags);
  }
  try {
    return new RegExp(String(pattern), flags);
  } catch (_) {
    return null;
  }
}

function collectMatches(text, regex, meta, bucket) {
  if (!regex) return;
  try {
    regex.lastIndex = 0;
    let match;
    while ((match = regex.exec(text)) !== null) {
      const raw = String(match[0] || '');
      if (!raw.trim()) {
        if (match.index === regex.lastIndex) regex.lastIndex += 1;
        continue;
      }
      bucket.push({
        category: meta.category,
        type: meta.type,
        label: meta.label,
        value: raw,
        start: match.index,
        end: match.index + raw.length,
        confidence: meta.confidence,
        severity: meta.severity || 'medium',
      });
      if (match.index === regex.lastIndex) regex.lastIndex += 1;
    }
  } catch (_) {
    // A malformed custom pattern must never break processing.
  }
}

const BUILTIN_RULES = [
  {
    category: 'contact',
    type: 'email',
    label: 'E-mail',
    confidence: 0.98,
    severity: 'medium',
    regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
  },
  {
    category: 'contact',
    type: 'phone',
    label: 'Téléphone',
    confidence: 0.94,
    severity: 'medium',
    regex: /(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{1,4}\)?[\s.-]?){2,4}\d{2,4}\b/g,
    validate: (value) => {
      const digits = value.replace(/\D/g, '');
      if (digits.length < 8 || digits.length > 15) return false;
      return /(?:\+|0)\d/.test(value) || /^0[1-9]/.test(value) || /[\s.-]/.test(value);
    },
  },
  {
    category: 'contact',
    type: 'phone',
    label: 'Téléphone',
    confidence: 0.96,
    severity: 'medium',
    regex: /\b0[1-9](?:[\s.-]?\d{2}){4}\b/g,
  },
  {
    category: 'account',
    type: 'iban',
    label: 'IBAN',
    confidence: 0.97,
    severity: 'high',
    regex: /\b[A-Z]{2}\d{2}(?:[\s.-]?[A-Z0-9]{4}){2,7}(?:[\s.-]?[A-Z0-9]{1,4})?\b/g,
  },
  {
    category: 'account',
    type: 'bank_card',
    label: 'Numéro de carte',
    confidence: 0.92,
    severity: 'high',
    regex: /\b(?:4\d{3}|5[1-5]\d{2}|3[47]\d{2}|6(?:011|5\d{2}))(?:[\s-]?\d{4}){2,3}(?:[\s-]?\d{1,4})?\b/g,
    validate: (value) => {
      const digits = value.replace(/\D/g, '');
      return digits.length >= 13 && digits.length <= 19;
    },
  },
  {
    category: 'personal_identifiers',
    type: 'national_id',
    label: 'Numéro de sécurité sociale',
    confidence: 0.93,
    severity: 'high',
    regex: /\b[12][\s.-]?\d{2}[\s.-]?\d{2}[\s.-]?\d{2}[\s.-]?\d{3}[\s.-]?\d{3}[\s.-]?\d{2}\b/g,
  },
  {
    category: 'personal_identifiers',
    type: 'identifier',
    label: 'Identifiant',
    confidence: 0.82,
    severity: 'medium',
    regex: /\b(?:identifiant|matricule|id\s+client|id\s+patient|num[ée]ro\s+de\s+dossier|n[°o]\s+de\s+dossier)\s*[:#-]?\s*[A-Z0-9][A-Z0-9._/-]{2,30}\b/gi,
  },
  {
    category: 'documents',
    type: 'document_number',
    label: 'Numéro de document',
    confidence: 0.9,
    severity: 'high',
    regex: /\b(?:passeport|passport|carte\s+nationale\s+d['’]identit[ée]|cni|permis\s+de\s+conduire|titre\s+de\s+s[ée]jour|num[ée]ro\s+de\s+s[ée]curit[ée]\s+sociale|n[°o]\s+s[ée]cu)\s*(?:n[°o]|num[ée]ro|:)?\s*[A-Z0-9][A-Z0-9-]{3,24}\b/gi,
  },
  {
    category: 'documents',
    type: 'business_id',
    label: 'Identifiant d’entreprise',
    confidence: 0.86,
    severity: 'medium',
    regex: /\b(?:SIRET|SIREN|TVA)\s*[:#-]?\s*(?:FR\s?)?\d[\d\s]{7,16}\d\b/gi,
  },
  {
    category: 'financial',
    type: 'monetary_amount',
    label: 'Montant financier',
    confidence: 0.8,
    severity: 'medium',
    regex: /\b(?:\d{1,3}(?:[\s.,]\d{3})+|\d+)(?:[.,]\d{2})?\s?(?:€|EUR|USD|\$)(?!\w)/gi,
  },
  {
    category: 'financial',
    type: 'monetary_amount',
    label: 'Montant financier',
    confidence: 0.8,
    severity: 'medium',
    regex: /(?<![A-Za-z])(?:€|EUR|USD|\$)\s?(?:\d{1,3}(?:[\s.,]\d{3})+|\d+)(?:[.,]\d{2})?(?!\w)/gi,
  },
  {
    category: 'financial',
    type: 'bank_account_fr',
    label: 'Compte bancaire',
    confidence: 0.9,
    severity: 'high',
    regex: /\b(?:RIB|IBAN|BIC|compte\s+bancaire|num[ée]ro\s+de\s+compte)\s*[:#-]?\s*[A-Z0-9][A-Z0-9\s-]{6,32}\b/gi,
  },
  {
    category: 'medical',
    type: 'medical_record',
    label: 'Donnée médicale',
    confidence: 0.93,
    severity: 'high',
    regex: /\b(?:diagnostic|pathologie|traitement\s+m[ée]dical|ordonnance|posologie|m[ée]dicament|prescription|ant[ée]c[ée]dent\s+m[ée]dical|sympt[ôo]me|hospitalisation|arr[êe]t\s+maladie)\s*[:=*-]\s*[^\n.;]{2,90}/gi,
  },
  {
    category: 'medical',
    type: 'medical_term',
    label: 'Terme médical',
    confidence: 0.78,
    severity: 'high',
    regex: /\b(?:diagnostic|ordonnance|ant[ée]c[ée]dent|sympt[ôo]me|pathologie|traitement\s+m[ée]dical|posologie|m[ée]dicament|prescription|arr[êe]t\s+maladie|hospitalisation|chimioth[ée]rapie|diab[èe]te|cancer|VIH|d[ée]pression|anxi[ée]t[ée]|grossesse|allergie|infection|fracture|tension\s+art[ée]rielle|glyc[ée]mie|groupe\s+sanguin|patient\s+suivi)\b/gi,
  },
  {
    category: 'contact',
    type: 'address',
    label: 'Adresse',
    confidence: 0.86,
    severity: 'medium',
    regex: /\b\d{1,4}\s?(?:bis|ter|quater)?\s?(?:rue|avenue|av\.|boulevard|bd|place|chemin|impasse|all[ée]e|route|quai)\s+[^\n,;]{2,60}/gi,
  },
  {
    category: 'contact',
    type: 'address',
    label: 'Adresse postale',
    confidence: 0.72,
    severity: 'low',
    regex: /\b\d{5}\s+[A-ZÀ-Ý][a-zà-ÿ]+(?:[\s'-][A-ZÀ-Ý]?[a-zà-ÿ]+){0,4}\b/g,
  },
];

function buildCustomRules(customCategories = {}) {
  const rules = [];
  if (!customCategories || typeof customCategories !== 'object') return rules;
  for (const [key, category] of Object.entries(customCategories)) {
    if (!category || typeof category !== 'object') continue;
    const confidence = Number.isFinite(Number(category.confidence)) ? Math.min(Math.max(Number(category.confidence), 0), 1) : 0.8;
    const label = String(category.label || key).slice(0, 80);
    for (const keyword of Array.isArray(category.keywords) ? category.keywords : []) {
      const value = String(keyword || '').trim();
      if (!value) continue;
      rules.push({
        category: String(key).toLowerCase(),
        type: `custom_${String(key).toLowerCase()}`,
        label,
        confidence,
        severity: 'medium',
        regex: new RegExp(`\\b${escapeRegExp(value)}\\b`, 'gi'),
      });
    }
    for (const pattern of Array.isArray(category.patterns) ? category.patterns : []) {
      const regex = safeRegex(pattern, 'gi');
      if (!regex) continue;
      rules.push({
        category: String(key).toLowerCase(),
        type: `custom_${String(key).toLowerCase()}`,
        label,
        confidence,
        severity: 'medium',
        regex,
      });
    }
  }
  return rules;
}

function buildNameRules(knownNames = []) {
  const rules = [];
  const names = [...new Set(
    (Array.isArray(knownNames) ? knownNames : [])
      .map((name) => String(typeof name === 'string' ? name : (name?.name || name?.displayName || '')).trim())
      .filter((name) => name.length >= 2 && name.length <= 120)
  )].slice(0, 100);
  for (const name of names) {
    rules.push({
      category: 'names',
      type: 'name',
      label: 'Nom',
      confidence: 0.96,
      severity: 'medium',
      regex: new RegExp(`\\b${escapeRegExp(name)}\\b`, 'gi'),
    });
  }
  rules.push({
    category: 'names',
    type: 'name',
    label: 'Nom',
    confidence: 0.88,
    severity: 'medium',
    regex: /\b(?:M|Mme|Mlle|Dr|Me|Maître|Pr|Professeur|Docteur)\s+[A-ZÀ-Ý][\wÀ-ÿ'’-]+(?:\s+[A-ZÀ-Ý][\wÀ-ÿ'’-]+)?/g,
  });
  rules.push({
    category: 'names',
    type: 'name',
    label: 'Nom',
    confidence: 0.64,
    severity: 'low',
    regex: /\b[A-ZÀ-Ý][a-zà-ÿ]{1,}(?:-[A-ZÀ-Ý]?[a-zà-ÿ]+)?\s+[A-ZÀ-Ý][a-zà-ÿ]{1,}(?:-[A-ZÀ-Ý]?[a-zà-ÿ]+)?\b/g,
    validate: (value) => {
      const tokens = value.toLowerCase().split(/\s+/);
      return tokens.length === 2 && tokens.every((token) => !COMMON_NAME_STOPWORDS.has(token));
    },
  });
  return rules;
}

function mergeOverlaps(entities) {
  const sorted = [...entities].sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return (b.end - b.start) - (a.end - a.start);
  });
  const selected = [];
  for (const entity of sorted) {
    const last = selected[selected.length - 1];
    if (last && entity.start < last.end) {
      // Prefer the higher-confidence entity, or the longer one when confidence is close.
      if (!last || entity.start >= last.end) {
        selected.push(entity);
      } else if (entity.confidence > last.confidence + 0.05 || (Math.abs(entity.confidence - last.confidence) <= 0.05 && (entity.end - entity.start) > (last.end - last.start))) {
        selected[selected.length - 1] = entity;
      }
      continue;
    }
    selected.push(entity);
  }
  return selected;
}

function detectRawEntities(text, options = {}) {
  const source = typeof text === 'string' ? text : String(text ?? '');
  if (!source) return [];
  const entities = [];
  for (const rule of BUILTIN_RULES) {
    const regex = rule.regex instanceof RegExp ? new RegExp(rule.regex.source, rule.regex.flags) : safeRegex(rule.regex);
    if (rule.validate) {
      const before = entities.length;
      collectMatches(source, regex, rule, entities);
      for (let index = before; index < entities.length; index += 1) {
        if (!rule.validate(entities[index].value)) {
          entities[index] = null;
        }
      }
      for (let index = entities.length - 1; index >= before; index -= 1) {
        if (entities[index] === null) entities.splice(index, 1);
      }
    } else {
      collectMatches(source, regex, rule, entities);
    }
  }
  const knownNames = options.knownNames
    || options.participants?.map((participant) => participant?.name || participant?.displayName).filter(Boolean)
    || [];
  for (const rule of buildNameRules(knownNames)) {
    const regex = new RegExp(rule.regex.source, rule.regex.flags);
    const before = entities.length;
    collectMatches(source, regex, rule, entities);
    if (rule.validate) {
      for (let index = before; index < entities.length; index += 1) {
        if (!rule.validate(entities[index].value)) entities[index] = null;
      }
      for (let index = entities.length - 1; index >= before; index -= 1) {
        if (entities[index] === null) entities.splice(index, 1);
      }
    }
  }
  const customCategories = options.customCategories
    || options.policy?.customCategories
    || options.config?.customCategories
    || {};
  for (const rule of buildCustomRules(customCategories)) {
    collectMatches(source, new RegExp(rule.regex.source, rule.regex.flags), rule, entities);
  }
  return mergeOverlaps(entities);
}

function maskPreview(value, type = 'default') {
  const raw = String(value ?? '');
  if (!raw) return '';
  if (type === 'email') {
    const [local, domain] = raw.split('@');
    if (domain) return `${(local || '').slice(0, 1)}***@***.${domain.split('.').pop() || ''}`;
  }
  if (raw.length <= 2) return '*'.repeat(raw.length);
  return `${raw.slice(0, 1)}${'*'.repeat(Math.min(6, raw.length - 2))}${raw.slice(-1)}`;
}

module.exports = {
  BUILTIN_RULES,
  COMMON_NAME_STOPWORDS,
  buildCustomRules,
  buildNameRules,
  detectRawEntities,
  escapeRegExp,
  maskPreview,
  mergeOverlaps,
  safeRegex,
};
