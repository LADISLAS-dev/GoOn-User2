const { asArray, invalidInput, normalizeNumber, normalizeText } = require('./phase5Core');

const OPERATORS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'nin', 'contains', 'not_contains', 'exists', 'between'];

function resolvePath(source, path) {
  if (!source || typeof source !== 'object') return undefined;
  const segments = String(path || '').split('.').filter(Boolean);
  let current = source;
  for (const segment of segments) {
    if (current === null || current === undefined) return undefined;
    current = current[segment];
  }
  return current;
}

function toComparableNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function compareValues(actual, operator, expected) {
  const op = String(operator || 'eq').toLowerCase();
  if (!OPERATORS.includes(op)) throw invalidInput(`Opérateur de condition invalide : ${operator}.`, 'INVALID_WORKFLOW_CONDITION_OPERATOR');
  if (op === 'exists') {
    const expectedBool = expected === undefined ? true : Boolean(expected);
    const exists = actual !== undefined && actual !== null && actual !== '';
    return exists === expectedBool;
  }
  if (op === 'eq' || op === 'neq') {
    let equal;
    if (typeof actual === 'string' || typeof expected === 'string') equal = String(actual ?? '').trim().toLowerCase() === String(expected ?? '').trim().toLowerCase();
    else equal = actual === expected;
    return op === 'eq' ? equal : !equal;
  }
  if (op === 'in' || op === 'nin') {
    const list = asArray(expected).map((item) => (typeof item === 'string' ? item.trim().toLowerCase() : item));
    const needle = typeof actual === 'string' ? actual.trim().toLowerCase() : actual;
    const found = list.includes(needle);
    return op === 'in' ? found : !found;
  }
  if (op === 'contains' || op === 'not_contains') {
    if (Array.isArray(actual)) {
      const found = actual.some((item) => String(item).toLowerCase() === String(expected).toLowerCase());
      return op === 'contains' ? found : !found;
    }
    const found = normalizeText(actual).includes(normalizeText(expected));
    return op === 'contains' ? found : !found;
  }
  const a = toComparableNumber(actual);
  if (op === 'between') {
    const range = asArray(expected);
    const min = toComparableNumber(range[0]);
    const max = toComparableNumber(range[1]);
    if (a === null || min === null || max === null) return false;
    return a >= Math.min(min, max) && a <= Math.max(min, max);
  }
  const b = toComparableNumber(expected);
  if (a === null || b === null) return false;
  if (op === 'gt') return a > b;
  if (op === 'gte') return a >= b;
  if (op === 'lt') return a < b;
  if (op === 'lte') return a <= b;
  return false;
}

function evaluateCondition(condition = {}, context = {}) {
  if (!condition || typeof condition !== 'object' || Array.isArray(condition)) {
    throw invalidInput('Condition métier invalide.', 'INVALID_WORKFLOW_CONDITION');
  }
  if (Array.isArray(condition.all)) {
    const results = condition.all.map((item) => evaluateCondition(item, context));
    return { matched: results.every((item) => item.matched), results };
  }
  if (Array.isArray(condition.any)) {
    const results = condition.any.map((item) => evaluateCondition(item, context));
    return { matched: results.some((item) => item.matched), results };
  }
  if (condition.not) {
    const result = evaluateCondition(condition.not, context);
    return { matched: !result.matched, results: [result] };
  }
  const field = condition.field || condition.path;
  if (!field) throw invalidInput('Champ de condition manquant.', 'INVALID_WORKFLOW_CONDITION_FIELD');
  const actual = condition.valueFrom ? resolvePath(context, condition.valueFrom) : resolvePath(context, field);
  const operator = condition.operator || condition.op || 'eq';
  const expected = condition.value !== undefined ? condition.value : condition.expected;
  const matched = compareValues(actual, operator, expected);
  return { matched, field, operator, actual, expected, results: [] };
}

function evaluateConditions(conditions = {}, context = {}) {
  const list = asArray(conditions);
  if (!list.length && conditions && typeof conditions === 'object' && !Array.isArray(conditions) && Object.keys(conditions).length) {
    const result = evaluateCondition(conditions, context);
    return { matched: result.matched, results: result.results?.length ? result.results : [result], evaluated: 1 };
  }
  if (!list.length) return { matched: true, results: [], evaluated: 0 };
  const results = list.map((condition) => evaluateCondition(condition, context));
  return { matched: results.every((item) => item.matched), results, evaluated: results.length };
}

const BUILT_IN_ANOMALIES = Object.freeze([
  {
    key: 'overdue_invoice',
    label: 'Facture en retard',
    evaluate: (context = {}) => {
      const amount = normalizeNumber(context.overdueAmount ?? context.amountDue, 0);
      const days = normalizeNumber(context.overdueDays, 0);
      return { detected: amount > 0 && days >= 1, severity: days > 30 ? 'high' : 'medium', metric: amount };
    },
  },
  {
    key: 'high_risk_customer',
    label: 'Client à risque',
    evaluate: (context = {}) => {
      const score = normalizeNumber(context.riskScore ?? context.customer?.riskScore, 0);
      return { detected: score >= 70, severity: score >= 85 ? 'high' : 'medium', metric: score };
    },
  },
  {
    key: 'revenue_drop',
    label: 'Baisse du chiffre d’affaires',
    evaluate: (context = {}) => {
      const variation = normalizeNumber(context.revenueVariationPercent ?? context.revenueDropPercent, 0);
      return { detected: variation <= -20, severity: variation <= -35 ? 'high' : 'medium', metric: variation };
    },
  },
  {
    key: 'inactive_customer',
    label: 'Client inactif',
    evaluate: (context = {}) => {
      const days = normalizeNumber(context.inactiveDays ?? context.daysSinceLastContact, 0);
      return { detected: days >= 30, severity: days >= 60 ? 'high' : 'medium', metric: days };
    },
  },
  {
    key: 'stockout_risk',
    label: 'Risque de rupture de stock',
    evaluate: (context = {}) => {
      const stock = normalizeNumber(context.stockOnHand ?? context.stock, Infinity);
      const threshold = normalizeNumber(context.reorderPoint ?? context.threshold, 0);
      return { detected: Number.isFinite(stock) && stock <= threshold, severity: stock <= 0 ? 'high' : 'medium', metric: stock };
    },
  },
  {
    key: 'upcoming_appointment',
    label: 'Rendez-vous imminent',
    evaluate: (context = {}) => {
      const hours = normalizeNumber(context.hoursUntilAppointment ?? context.hoursUntil, 999);
      return { detected: hours >= 0 && hours <= 24, severity: hours <= 3 ? 'high' : 'low', metric: hours };
    },
  },
]);

function evaluateAnomaly({ type = null, context = {}, types = [] } = {}) {
  const requested = new Set(asArray(types || (type ? [type] : [])).map(String));
  const definitions = requested.size
    ? BUILT_IN_ANOMALIES.filter((item) => requested.has(item.key))
    : BUILT_IN_ANOMALIES;
  const detected = definitions
    .map((definition) => ({ key: definition.key, label: definition.label, ...definition.evaluate(context) }))
    .filter((item) => item.detected);
  const highest = detected.find((item) => item.severity === 'high') || detected[0] || null;
  return {
    detected: detected.length > 0,
    count: detected.length,
    anomalies: detected,
    severity: highest ? highest.severity : 'none',
  };
}

module.exports = {
  BUILT_IN_ANOMALIES,
  OPERATORS,
  compareValues,
  evaluateAnomaly,
  evaluateCondition,
  evaluateConditions,
  resolvePath,
};
