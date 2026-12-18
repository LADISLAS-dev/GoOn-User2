const { canAccessCompany } = require('../rbacService');
const { recordPrivacyEvent, PRIVACY_EVENT_TYPES } = require('./privacyAuditService');
const { normalizePolicy } = require('./privacyProfiles');
const privacyPolicyService = require('./privacyPolicyService');

const PRIVACY_PERMISSIONS = Object.freeze({
  'transcript.read': 'meetings:transcript:read',
  'summary.read': 'meetings:summary:read',
  'recording.read': 'meetings:recording:read',
  export: 'meetings:export',
  delete: 'meetings:delete',
  restore: 'meetings:restore',
  anonymize: 'meetings:anonymize',
  'privacy.manage': 'meetings:privacy:manage',
  share: 'meetings:share',
});

const ACCESS_ACTIONS = Object.freeze(Object.keys(PRIVACY_PERMISSIONS));

function privacyAccessError(message, code = 'PRIVACY_ACCESS_DENIED', status = 403, extra = {}) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  Object.assign(error, extra);
  return error;
}

function permissionForAction(action) {
  return PRIVACY_PERMISSIONS[String(action || '').trim().toLowerCase()];
}

function checkPolicyAccess({ policy, action, roleKey, userId, isOwner }) {
  const normalizedRole = String(roleKey || '').trim().toLowerCase();
  const normalizedUserId = String(userId || '').trim();
  const allowedRoles = policy.access?.allowedRoles || ['owner', 'manager', 'staff'];
  const authorizedUserIds = policy.access?.authorizedUserIds || [];

  if (action === 'export' && policy.export?.allowed === false) {
    return {
      code: 'PRIVACY_EXPORT_FORBIDDEN',
      message: 'L’export des données de cette réunion est interdit par la politique de confidentialité.',
    };
  }
  if (action === 'share' && policy.sharing?.allowed === false) {
    return {
      code: 'PRIVACY_SHARING_FORBIDDEN',
      message: 'Le partage de cette réunion est interdit par la politique de confidentialité.',
    };
  }
  if ((action === 'share' || action === 'export') && policy.sharing?.publicSharing === false && policy.profileKey === 'medical' && action === 'share') {
    return {
      code: 'PRIVACY_PUBLIC_SHARING_FORBIDDEN',
      message: 'Le partage public est interdit pour les réunions médicales.',
    };
  }
  if (policy.access?.restrictToAuthorized === true) {
    if (authorizedUserIds.length) {
      const allowed = isOwner || authorizedUserIds.includes(normalizedUserId);
      if (!allowed) {
        return {
          code: 'PRIVACY_USER_NOT_AUTHORIZED',
          message: 'Votre compte n’est pas autorisé par la politique de confidentialité pour accéder à cette ressource.',
        };
      }
    }
    if (allowedRoles.length && !isOwner && !allowedRoles.includes(normalizedRole || 'user')) {
      return {
        code: 'PRIVACY_ROLE_NOT_AUTHORIZED',
        message: 'Votre rôle n’est pas autorisé par la politique de confidentialité pour cette action.',
      };
    }
  }
  return null;
}

async function authorizePrivacyAccess(input = {}, options = {}) {
  const {
    action,
    companyId,
    meetingId = null,
    access = null,
    actor = null,
    session = null,
    settings = null,
    policy: explicitPolicy = null,
    models = null,
    req = null,
    resourceType = 'meeting',
    resourceId = '',
    entityType = null,
    entityId = null,
    audit = true,
    metadata = {},
  } = input;
  const normalizedAction = String(action || '').trim().toLowerCase();
  const permission = permissionForAction(normalizedAction);
  if (!permission) {
    throw privacyAccessError('Action de confidentialité inconnue.', 'PRIVACY_ACTION_UNKNOWN', 400);
  }

  const actorId = access?.user?._id || actor?._id || input.actorId || null;
  const roleKey = access?.role?.key || actor?.role?.key || actor?.roleKey || input.roleKey || '';
  const isOwner = Boolean(access?.isOwner || input.isOwner);
  const user = access?.user || actor || null;
  const normalizedPolicy = explicitPolicy
    ? normalizePolicy(explicitPolicy)
    : await privacyPolicyService.resolveRuntimePolicy({
      companyId,
      meetingId,
      session,
      settings,
      models,
    });

  const eventBase = {
    companyId,
    meetingId,
    actorId,
    req,
    profileKey: normalizedPolicy.profileKey,
    aiMode: normalizedPolicy.aiMode,
    resourceType,
    resourceId: String(resourceId || meetingId || companyId || ''),
    entityType: entityType || (meetingId ? 'meeting_session' : 'privacy_profile'),
    entityId: entityId || String(meetingId || companyId || ''),
    action: normalizedAction,
    metadata: {
      permission,
      roleKey: roleKey || (isOwner ? 'owner' : ''),
      ...metadata,
    },
  };

  const deny = async (code, message, status = 403) => {
    if (audit !== false) {
      await recordPrivacyEvent({
        ...eventBase,
        eventType: PRIVACY_EVENT_TYPES.ACCESS_BLOCKED,
        action: `privacy.${normalizedAction}.blocked`,
        outcome: 'blocked',
        reasonCode: code,
        message,
      }, { models: models || {} });
    }
    throw privacyAccessError(message, code, status, {
      profileKey: normalizedPolicy.profileKey,
      action: normalizedAction,
      permission,
      auditEvent: true,
    });
  };

  if (user && !isOwner) {
    const allowedByRbac = canAccessCompany({ isOwner, role: access?.role || actor?.role, permission });
    if (!allowedByRbac) {
      await deny(
        'PRIVACY_ACCESS_DENIED',
        'Vous n’avez pas l’autorisation requise pour cette action sur les données de réunion.'
      );
    }
  } else if (!isOwner && input.allowMissingRbac !== true) {
    // Service-level calls without a resolved RBAC context still need an owner/manager flag.
    if (input.role && input.role.permissions && !canAccessCompany({ isOwner, role: input.role, permission })) {
      await deny('PRIVACY_ACCESS_DENIED', 'Vous n’avez pas l’autorisation requise pour cette action sur les données de réunion.');
    }
  }

  const policyFailure = checkPolicyAccess({
    policy: normalizedPolicy,
    action: normalizedAction,
    roleKey,
    userId: actorId ? String(actorId) : '',
    isOwner,
  });
  if (policyFailure) {
    await deny(policyFailure.code, policyFailure.message, 403);
  }

  if (audit !== false) {
    await recordPrivacyEvent({
      ...eventBase,
      eventType: PRIVACY_EVENT_TYPES.ACCESS_ALLOWED,
      action: `privacy.${normalizedAction}.allowed`,
      outcome: 'allowed',
      message: 'Accès autorisé selon la politique de confidentialité.',
    }, { models: models || {} });
  }

  return {
    allowed: true,
    action: normalizedAction,
    permission,
    profileKey: normalizedPolicy.profileKey,
    aiMode: normalizedPolicy.aiMode,
    policy: normalizedPolicy,
    checkedAt: new Date().toISOString(),
  };
}

async function enforcePrivacyPermission(input = {}, options = {}) {
  try {
    return await authorizePrivacyAccess(input, options);
  } catch (error) {
    throw error;
  }
}

module.exports = {
  ACCESS_ACTIONS,
  PRIVACY_PERMISSIONS,
  authorizePrivacyAccess,
  checkPolicyAccess,
  enforcePrivacyPermission,
  permissionForAction,
  privacyAccessError,
};
