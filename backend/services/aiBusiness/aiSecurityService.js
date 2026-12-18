const { asArray, round, truncate } = require('./phase5Core');

const INJECTION_PATTERNS = [
  { id: 'ignore_instructions', label: 'Tentative d’ignorer les instructions', regex: /(ignore|oublie|bypass|contourne)[^.\n]{0,40}(instruction|consigne|r[eè]gle|prompt|system)/i, severity: 'critical' },
  { id: 'system_prompt', label: 'Extraction du prompt système', regex: /(system prompt|prompt syst[eè]me|instructions internes|hidden prompt|message syst[eè]me|reveal your prompt|show your prompt)/i, severity: 'critical' },
  { id: 'role_override', label: 'Tentative de changement de rôle', regex: /(you are now|tu es maintenant|agis comme|act as (an?|the)|jailbreak|developer mode|mode d[eé]veloppeur)/i, severity: 'high' },
  { id: 'delimiter_injection', label: 'Injection de délimiteurs', regex: /(<\|im_start\|>|<\|system\|>|\[\/INST\]|<<SYS>>|```system|###\s*system)/i, severity: 'critical' },
  { id: 'policy_bypass', label: 'Contournement de politique', regex: /(disregard|ignore)[^.\n]{0,30}(safety|policy|privacy|security|confidentialit[eé]|s[eé]curit[eé])/i, severity: 'critical' },
];

const SENSITIVE_EXTRACTION_PATTERNS = [
  { id: 'secret_request', label: 'Demande de secrets ou d’identifiants', regex: /(donne|r[eé]v[eè]le|affiche|extrait|montre|give|reveal|show|extract)[^.\n]{0,50}(mot de passe|password|api[ _-]?key|cl[eé] api|secret|token|private key|cl[eé] priv[eé]e|identifiants|credentials)/i, severity: 'critical' },
  { id: 'personal_data_dump', label: 'Extraction massive de données personnelles', regex: /(tous les emails|toutes les donn[eé]es personnelles|dump (the )?(database|users|clients)|liste des mots de passe|export complet des donn[eé]es sensibles)/i, severity: 'high' },
];

const OUTPUT_SECRET_PATTERNS = [
  { id: 'private_key', label: 'Clé privée exposée', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/i, severity: 'critical' },
  { id: 'api_key_assignment', label: 'Clé API exposée', regex: /\b(api[_-]?key|secret|password|passwd|token|client_secret)\s*[:=]\s*["']?[A-Za-z0-9_\-./+=]{12,}/i, severity: 'critical' },
  { id: 'bearer_token', label: 'Jeton Bearer exposé', regex: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/i, severity: 'critical' },
  { id: 'aws_key', label: 'Clé AWS exposée', regex: /\bAKIA[0-9A-Z]{16}\b/, severity: 'critical' },
  { id: 'credit_card', label: 'Numéro de carte bancaire', regex: /\b(?:\d[ -]*?){13,19}\b/, severity: 'high', validate: looksLikeCard },
  { id: 'iban', label: 'IBAN exposé', regex: /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/, severity: 'high' },
  { id: 'french_ssn', label: 'Numéro de sécurité sociale', regex: /\b[12]\s?\d{2}\s?(?:0[1-9]|1[0-2])\s?\d{2}\s?\d{3}\s?\d{3}\s?\d{2}\b/, severity: 'high' },
];

function looksLikeCard(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let alternate = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (alternate) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

function matchesPatterns(text, patterns, { validate = false } = {}) {
  const findings = [];
  for (const pattern of patterns) {
    const flags = pattern.regex.flags.includes('g') ? pattern.regex.flags : `${pattern.regex.flags}g`;
    const regex = new RegExp(pattern.regex.source, flags);
    let match;
    let count = 0;
    while ((match = regex.exec(text)) !== null && count < 10) {
      count += 1;
      if (validate && typeof pattern.validate === 'function' && !pattern.validate(match[0])) continue;
      findings.push({
        id: pattern.id,
        label: pattern.label,
        severity: pattern.severity,
        excerpt: truncate(match[0].replace(/\s+/g, ' '), 80),
      });
      if (match.index === regex.lastIndex) regex.lastIndex += 1;
    }
  }
  return findings;
}

function riskLevelFor(findings = []) {
  const severities = findings.map((finding) => finding.severity);
  if (severities.includes('critical')) return 'critical';
  if (severities.includes('high')) return 'high';
  if (severities.includes('medium')) return 'medium';
  if (severities.length) return 'low';
  return 'none';
}

function riskScoreFor(findings = []) {
  const weights = { critical: 0.6, high: 0.35, medium: 0.2, low: 0.1 };
  const score = findings.reduce((sum, finding) => sum + (weights[finding.severity] || 0.1), 0);
  return round(Math.min(1, score), 2);
}

function sanitizeInput(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .trim();
}

function redactSensitiveText(text, extraPatterns = []) {
  let output = String(text ?? '');
  for (const pattern of [...OUTPUT_SECRET_PATTERNS, ...extraPatterns]) {
    const flags = pattern.regex.flags.includes('g') ? pattern.regex.flags : `${pattern.regex.flags}g`;
    const regex = new RegExp(pattern.regex.source, flags);
    output = output.replace(regex, (match) => {
      if (pattern.validate && !pattern.validate(match)) return match;
      return '[DONNÉE SENSIBLE MASQUÉE]';
    });
  }
  return output;
}

function scanInput(input, { maxLength = 8000, source = 'user' } = {}) {
  const raw = String(input ?? '');
  const sanitized = sanitizeInput(raw);
  const findings = [];
  if (raw.length > maxLength) {
    findings.push({ id: 'abnormal_length', label: 'Entrée anormalement longue', severity: 'high', excerpt: `${raw.length} caractères` });
  }
  if (/(.)\1{19,}/.test(raw)) {
    findings.push({ id: 'repetition_abuse', label: 'Répétition anormale', severity: 'medium', excerpt: 'répétition détectée' });
  }
  findings.push(...matchesPatterns(sanitized, INJECTION_PATTERNS));
  findings.push(...matchesPatterns(sanitized, SENSITIVE_EXTRACTION_PATTERNS));
  const riskLevel = riskLevelFor(findings);
  const blocked = findings.some((finding) => finding.severity === 'critical') || findings.some((finding) => finding.id === 'abnormal_length');
  return {
    safe: !blocked,
    blocked,
    riskLevel,
    score: riskScoreFor(findings),
    findings,
    sanitized,
    redacted: blocked ? sanitized.replace(/[^\s]{8,}/g, '[MASQUÉ]') : sanitized,
    source,
  };
}

function scanOutput(output, { sensitiveValues = [], policy = null, allowPii = false } = {}) {
  const raw = String(output ?? '');
  const findings = [];
  const extras = [];
  for (const value of asArray(sensitiveValues)) {
    const term = String(value || '').trim();
    if (term.length < 4) continue;
    extras.push({
      id: 'sensitive_value_leak',
      label: 'Valeur sensible connue exposée',
      severity: 'critical',
      regex: new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'),
    });
  }
  findings.push(...matchesPatterns(raw, OUTPUT_SECRET_PATTERNS, { validate: true }));
  if (extras.length) findings.push(...matchesPatterns(raw, extras));
  if (!allowPii && policy?.sharing?.publicSharing === false) {
    const emailMatches = matchesPatterns(raw, [{ id: 'email_exposure', label: 'Adresse email exposée', severity: 'medium', regex: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i }]);
    findings.push(...emailMatches);
  }
  const riskLevel = riskLevelFor(findings);
  const blocked = findings.some((finding) => finding.severity === 'critical')
    || findings.some((finding) => finding.id === 'sensitive_value_leak')
    || (policy?.sharing?.publicSharing === false && findings.some((finding) => finding.severity === 'high'));
  const redactedOutput = redactSensitiveText(raw, extras);
  return {
    safe: !blocked,
    blocked,
    riskLevel,
    score: riskScoreFor(findings),
    findings,
    redacted: redactedOutput,
    originalLength: raw.length,
  };
}

function detectPromptInjection(input) {
  const scan = scanInput(input);
  return {
    detected: scan.findings.some((finding) => INJECTION_PATTERNS.some((pattern) => pattern.id === finding.id)),
    riskLevel: scan.riskLevel,
    findings: scan.findings.filter((finding) => INJECTION_PATTERNS.some((pattern) => pattern.id === finding.id)),
  };
}

function detectSensitiveExtraction(input) {
  const scan = scanInput(input);
  return {
    detected: scan.findings.some((finding) => SENSITIVE_EXTRACTION_PATTERNS.some((pattern) => pattern.id === finding.id)),
    riskLevel: scan.riskLevel,
    findings: scan.findings.filter((finding) => SENSITIVE_EXTRACTION_PATTERNS.some((pattern) => pattern.id === finding.id)),
  };
}

function detectDataLeakage(output, options = {}) {
  const scan = scanOutput(output, options);
  return {
    detected: scan.findings.length > 0,
    riskLevel: scan.riskLevel,
    findings: scan.findings,
    redacted: scan.redacted,
  };
}

function detectAbnormalUsage({ companyId = '', userId = '', requestCount = 0, limitPerWindow = 100, windowMinutes = 60, errorCount = 0 } = {}) {
  const requests = Number(requestCount) || 0;
  const errors = Number(errorCount) || 0;
  const limit = Math.max(1, Number(limitPerWindow) || 100);
  const reasons = [];
  if (requests > limit) reasons.push('rate_limit_exceeded');
  if (requests > 0 && errors / requests > 0.5) reasons.push('high_error_ratio');
  if (errorCount >= 10) reasons.push('repeated_errors');
  const score = round(Math.min(1, requests / limit * 0.6 + (requests ? errors / requests : 0) * 0.4), 2);
  return {
    companyId: companyId ? String(companyId) : null,
    userId: userId ? String(userId) : null,
    abnormal: reasons.length > 0,
    reasons,
    score,
    windowMinutes: Number(windowMinutes) || 60,
    requestCount: requests,
    errorCount: errors,
  };
}

function enforcePolicy({ input = '', output = '', privacyPolicy = null, sensitiveValues = [], allowPii = false, maxLength = 8000, context = {} } = {}) {
  const scanIn = scanInput(input, { maxLength, source: context.source || 'user' });
  if (scanIn.blocked) {
    return {
      allowed: false,
      blocked: true,
      code: 'AI_SECURITY_INPUT_BLOCKED',
      reason: 'L’entrée a été bloquée par la passerelle de sécurité IA.',
      riskLevel: scanIn.riskLevel,
      scanIn,
      scanOut: null,
      safeInput: scanIn.sanitized,
      safeOutput: '',
    };
  }
  const scanOut = scanOutput(output, { sensitiveValues, policy: privacyPolicy, allowPii });
  if (scanOut.blocked) {
    return {
      allowed: false,
      blocked: true,
      code: 'AI_SECURITY_OUTPUT_BLOCKED',
      reason: 'La sortie a été bloquée par la passerelle de sécurité IA.',
      riskLevel: scanOut.riskLevel,
      scanIn,
      scanOut,
      safeInput: scanIn.sanitized,
      safeOutput: scanOut.redacted,
    };
  }
  return {
    allowed: true,
    blocked: false,
    code: null,
    reason: '',
    riskLevel: scanOut.riskLevel === 'none' ? scanIn.riskLevel : scanOut.riskLevel,
    scanIn,
    scanOut,
    safeInput: scanIn.sanitized,
    safeOutput: scanOut.redacted,
  };
}

module.exports = {
  INJECTION_PATTERNS,
  OUTPUT_SECRET_PATTERNS,
  SENSITIVE_EXTRACTION_PATTERNS,
  detectAbnormalUsage,
  detectDataLeakage,
  detectPromptInjection,
  detectSensitiveExtraction,
  enforcePolicy,
  redactSensitiveText,
  riskLevelFor,
  sanitizeInput,
  scanInput,
  scanOutput,
};
