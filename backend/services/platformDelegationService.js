const PlatformDelegation = require('../models/PlatformDelegation');
const User = require('../models/User');
const { DEFAULT_ROLES, hasPermission } = require('./rbacService');

function roleForDelegation(delegation) {
  return DEFAULT_ROLES.find((role) => role.key === delegation?.roleKey) || null;
}

function hasDelegatedPermission(delegation, permission) {
  return hasPermission(roleForDelegation(delegation), permission);
}

function hasAssignedCompany(delegation, companyId) {
  return Boolean(companyId && delegation?.companyIds?.some((id) => String(id) === String(companyId)));
}

async function findActiveDelegation(firebaseUid) {
  if (!firebaseUid) return null;
  const delegation = await PlatformDelegation.findOne({ firebaseUid, status: 'active' })
    .select('userId firebaseUid roleKey companyIds status')
    .lean();
  if (!delegation) return null;

  const user = await User.findById(delegation.userId).select('_id +adminAccessStatus').lean();
  if (!user || user.adminAccessStatus === 'suspended') return null;
  return delegation;
}

module.exports = {
  findActiveDelegation,
  hasAssignedCompany,
  hasDelegatedPermission,
  roleForDelegation,
};