const {
  detectRawEntities,
  maskPreview,
} = require('./detectionRules');

const HANDLING_MODES = Object.freeze(['report', 'mask', 'tokenize', 'encrypt', 'ignore']);
const DEFAULT_HANDLING = 'report';

function normalizeHandling(value, fallback = DEFAULT_HANDLING) {
  const mode = String(value || '').trim().toLowerCase();
  return HANDLING_MODES.includes(mode) ? mode : fallback;
}

function resolveHandlingForCategory(options = {}, category = '') {
  const defaultMode = normalizeHandling(options.defaultHandling || options.handlingMode || DEFAULT_HANDLING);
  const handling = options.handling;
  if (typeof handling === 'string') return normalizeHandling(handling, defaultMode);
  const configHandling = options.config?.handling || options.masking?.handling || {};
  const categoryHandling = options.categoryHandling || {};
  return normalizeHandling(
    (handling && typeof handling === 'object' ? handling[category] : undefined)
      || categoryHandling[category]
      || configHandling[category],
    defaultMode
  );
}

function computeRiskLevel(findings = []) {
  if (!findings.length) return 'none';
  const highest = Math.max(...findings.map((finding) => Number(finding.confidence) || 0));
  const hasHighSeverity = findings.some((finding) => finding.severity === 'high' && finding.confidence >= 0.75);
  if (highest >= 0.92 && findings.length >= 3) return 'critical';
  if (highest >= 0.9 || hasHighSeverity) return 'high';
  if (highest >= 0.7) return 'medium';
  return 'low';
}

function detectSensitiveData(text, options = {}) {
  const source = typeof text === 'string' ? text : String(text ?? '');
  const rawEntities = detectRawEntities(source, options);
  const customCategories = options.customCategories || options.policy?.customCategories || options.config?.customCategories || {};
  const findings = rawEntities.map((entity) => {
    const custom = customCategories[entity.category];
    const handling = normalizeHandling(
      options.handling && typeof options.handling === 'object' ? options.handling[entity.category] : undefined,
      resolveHandlingForCategory(options, entity.category)
    ) || custom?.handling;
    const explicitHandling = custom?.handling || (
      options.handling && typeof options.handling === 'object' && options.handling[entity.category]
    );
    const finalHandling = normalizeHandling(explicitHandling, handling);
    const finding = {
      category: entity.category,
      type: entity.type,
      label: entity.label,
      start: entity.start,
      end: entity.end,
      confidence: Math.round(entity.confidence * 100) / 100,
      severity: entity.severity || 'medium',
      handling: finalHandling,
      preview: maskPreview(entity.value, entity.type),
    };
    if (options.includeRawValues === true) finding.value = entity.value;
    return finding;
  });

  const categorySummary = {};
  for (const finding of findings) {
    if (!categorySummary[finding.category]) {
      categorySummary[finding.category] = {
        count: 0,
        maxConfidence: 0,
        highestSeverity: 'low',
        handling: finding.handling,
      };
    }
    const entry = categorySummary[finding.category];
    entry.count += 1;
    entry.maxConfidence = Math.max(entry.maxConfidence, finding.confidence);
    const ranks = { low: 1, medium: 2, high: 3, critical: 4 };
    if ((ranks[finding.severity] || 2) > (ranks[entry.highestSeverity] || 1)) {
      entry.highestSeverity = finding.severity;
    }
  }

  return {
    hasSensitiveData: findings.length > 0,
    total: findings.length,
    highestConfidence: findings.length ? Math.max(...findings.map((finding) => finding.confidence)) : 0,
    riskLevel: computeRiskLevel(findings),
    findings,
    categories: categorySummary,
    configuredHandling: normalizeHandling(options.handlingMode || options.defaultHandling || DEFAULT_HANDLING),
    appliedHandling: {
      mode: normalizeHandling(options.handlingMode || options.defaultHandling || DEFAULT_HANDLING),
      categories: Object.fromEntries(Object.entries(categorySummary).map(([category, summary]) => [category, summary.handling])),
    },
    scannedLength: source.length,
    generatedAt: new Date().toISOString(),
  };
}

function summarizeSensitiveData(result = {}) {
  return {
    hasSensitiveData: Boolean(result.hasSensitiveData),
    total: Number(result.total) || 0,
    highestConfidence: Number(result.highestConfidence) || 0,
    riskLevel: result.riskLevel || 'none',
    categories: result.categories || {},
  };
}

module.exports = {
  DEFAULT_HANDLING,
  HANDLING_MODES,
  detectSensitiveData,
  normalizeHandling,
  resolveHandlingForCategory,
  summarizeSensitiveData,
};
