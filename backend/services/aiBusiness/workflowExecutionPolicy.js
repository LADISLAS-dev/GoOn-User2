const { ACTION_TYPES } = require('../aiAction/actionCore');
const { asArray, invalidInput } = require('./phase5Core');

const EXTERNAL_ACTION_TYPES = Object.freeze(['send_email', 'send_sms', 'send_notification']);
const ALLOWED_AUTONOMY_LEVELS = Object.freeze(['suggest_only', 'approval_required']);

function isExternalAction(actionType) {
  return EXTERNAL_ACTION_TYPES.includes(String(actionType || '').toLowerCase());
}

function normalizeWorkflowPolicy(workflow = {}, actor = {}, context = {}) {
  const settings = workflow?.settings && typeof workflow.settings === 'object' ? workflow.settings : {};
  const permissions = {
    allowExternalActions: actor?.permissions?.allowExternalActions === true
      || settings.allowExternalActions === true
      || context?.allowExternalActions === true,
    allowAutonomousExecution: actor?.permissions?.allowAutonomousExecution === true
      || settings.allowAutonomousExecution === true
      || context?.allowAutonomousExecution === true,
    requiredPermission: settings.requiredPermission || context?.requiredPermission || 'ai:workflows:manage',
  };
  const consentSource = context?.consent || settings.consent || actor?.consent || {};
  const consent = {
    granted: consentSource?.granted === true || consentSource?.externalActions === true || consentSource?.external === true,
    verified: consentSource?.verified === true || consentSource?.granted === true,
    version: consentSource?.version || '',
  };
  const autonomyLevel = ALLOWED_AUTONOMY_LEVELS.includes(String(settings.autonomyLevel))
    ? String(settings.autonomyLevel)
    : 'suggest_only';
  return { settings, permissions, consent, autonomyLevel };
}

function evaluateWorkflowExecutionPolicy({
  workflow = null,
  actor = {},
  context = {},
  featureFlags = {},
} = {}) {
  const checks = [];
  const deniedReasons = [];
  const { settings, permissions, consent, autonomyLevel } = normalizeWorkflowPolicy(workflow, actor, context);
  const steps = asArray(workflow?.steps);
  if (!workflow) {
    checks.push({ key: 'workflow_present', passed: false, detail: 'WORKFLOW_MISSING' });
    deniedReasons.push('WORKFLOW_MISSING');
  } else {
    checks.push({ key: 'workflow_present', passed: true });
  }
  if (workflow) {
    const approved = workflow.approvalStatus === 'approved';
    const enabled = workflow.enabled === true;
    checks.push({ key: 'workflow_approved', passed: approved, detail: approved ? '' : 'WORKFLOW_NOT_APPROVED' });
    checks.push({ key: 'workflow_enabled', passed: enabled, detail: enabled ? '' : 'WORKFLOW_DISABLED' });
    if (!approved) deniedReasons.push('WORKFLOW_NOT_APPROVED');
    if (!enabled) deniedReasons.push('WORKFLOW_DISABLED');
  }
  if (featureFlags && typeof featureFlags === 'object' && featureFlags.aiAutonomousWorkflows && featureFlags.aiAutonomousWorkflows.enabled === false) {
    checks.push({ key: 'feature_enabled', passed: false, detail: 'FEATURE_DISABLED' });
    deniedReasons.push('FEATURE_DISABLED');
  } else {
    checks.push({ key: 'feature_enabled', passed: true });
  }
  if (actor?.hasRequiredPermission === false) {
    checks.push({ key: 'permission', passed: false, detail: 'MISSING_PERMISSION' });
    deniedReasons.push('MISSING_PERMISSION');
  } else {
    checks.push({ key: 'permission', passed: true, requiredPermission: permissions.requiredPermission });
  }
  if (steps.length > 12) {
    checks.push({ key: 'step_limit', passed: false, detail: 'TOO_MANY_STEPS' });
    deniedReasons.push('TOO_MANY_STEPS');
  }
  const unknownActions = steps.filter((step) => !ACTION_TYPES.includes(String(step?.actionType || '').toLowerCase()));
  if (unknownActions.length) {
    checks.push({ key: 'action_types', passed: false, detail: 'UNKNOWN_ACTION_TYPE' });
    deniedReasons.push('UNKNOWN_ACTION_TYPE');
  } else {
    checks.push({ key: 'action_types', passed: true });
  }
  const externalSteps = steps.filter((step) => isExternalAction(step?.actionType));
  const requiresExternalPermission = externalSteps.length > 0;
  const externalActionsAllowed = !requiresExternalPermission || (permissions.allowExternalActions && consent.granted);
  if (requiresExternalPermission && !permissions.allowExternalActions) {
    checks.push({ key: 'external_permission', passed: false, detail: 'EXTERNAL_ACTION_PERMISSION_REQUIRED' });
    deniedReasons.push('EXTERNAL_ACTION_PERMISSION_REQUIRED');
  } else if (requiresExternalPermission) {
    checks.push({ key: 'external_permission', passed: true });
  }
  if (requiresExternalPermission && !consent.granted) {
    checks.push({ key: 'external_consent', passed: false, detail: 'EXTERNAL_ACTION_CONSENT_REQUIRED' });
    deniedReasons.push('EXTERNAL_ACTION_CONSENT_REQUIRED');
  } else if (requiresExternalPermission) {
    checks.push({ key: 'external_consent', passed: true, version: consent.version });
  }
  const autonomousExecutionRequested = settings.autoExecute === true || autonomyLevel === 'approval_required' && context?.autoExecute === true;
  if (autonomousExecutionRequested && requirementsMissing({ permissions, consent, requiresExternalPermission })) {
    checks.push({ key: 'autonomous_execution', passed: false, detail: 'AUTONOMOUS_EXECUTION_FORBIDDEN' });
    deniedReasons.push('AUTONOMOUS_EXECUTION_FORBIDDEN');
  } else if (autonomousExecutionRequested) {
    checks.push({ key: 'autonomous_execution', passed: true, detail: 'APPROVAL_CENTER_REQUIRED' });
  }
  const requiresApproval = true;
  const allowed = deniedReasons.length === 0;
  return {
    allowed,
    deniedReasons,
    checks,
    autonomyLevel,
    requiresApproval,
    requiresAudit: true,
    requiresConsent: requiresExternalPermission,
    externalActionRequired: requiresExternalPermission,
    externalActionsAllowed,
    externalSteps: externalSteps.map((step) => step.actionType),
    humanValidationRequired: true,
    autoExecutionAllowed: false,
    auditTrailRequired: true,
  };
}

function requirementsMissing({ permissions, consent, requiresExternalPermission }) {
  if (!requiresExternalPermission) return false;
  return !permissions.allowExternalActions || !consent.granted || !permissions.allowAutonomousExecution;
}

function assertWorkflowPolicyAllowed(input) {
  const result = evaluateWorkflowExecutionPolicy(input);
  if (!result.allowed) {
    const error = new Error('Exécution du workflow refusée par la politique de sécurité IA.');
    error.status = 403;
    error.code = result.deniedReasons[0] || 'WORKFLOW_POLICY_DENIED';
    error.details = result;
    throw error;
  }
  return result;
}

function normalizeActionType(value) {
  const actionType = String(value || '').trim().toLowerCase();
  if (!ACTION_TYPES.includes(actionType)) {
    throw invalidInput(`Type d’action invalide. Valeurs acceptées : ${ACTION_TYPES.join(', ')}.`, 'INVALID_WORKFLOW_ACTION_TYPE');
  }
  return actionType;
}

module.exports = {
  ALLOWED_AUTONOMY_LEVELS,
  EXTERNAL_ACTION_TYPES,
  assertWorkflowPolicyAllowed,
  evaluateWorkflowExecutionPolicy,
  isExternalAction,
  normalizeActionType,
  normalizeWorkflowPolicy,
};
