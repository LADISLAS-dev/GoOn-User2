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

async function findActiveDelegation(firebaseUid, email = '') {
  if (!firebaseUid) return null;
  const delegation = await PlatformDelegation.findOne({ firebaseUid, status: 'active' })
    .select('userId firebaseUid roleKey companyIds status')
    .lean();
  if (delegation) {
    const user = await User.findById(delegation.userId).select('_id +adminAccessStatus').lean();
    if (!user || user.adminAccessStatus === 'suspended') return null;
    return delegation;
  }

  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail) return null;
  const pending = await PlatformDelegation.findOne({ firebaseUid: `pending:${normalizedEmail}`, status: 'active' })
    .select('_id userId firebaseUid roleKey companyIds status name email')
    .lean();
  if (!pending) return null;

  let user = await User.findOne({ firebaseUid }).select('_id firebaseUid +adminAccessStatus');
  if (user && user.adminAccessStatus === 'suspended') return null;
  if (!user) {
    const emailOwner = await User.findOne({ email: normalizedEmail }).select('_id firebaseUid +adminAccessStatus');
    if (emailOwner) {
      if (emailOwner.firebaseUid !== firebaseUid || emailOwner.adminAccessStatus === 'suspended') return null;
      user = emailOwner;
    }
  }
  if (!user) {
    try {
      user = await User.create({ firebaseUid, name: pending.name || normalizedEmail, email: normalizedEmail });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      user = await User.findOne({ firebaseUid }).select('_id firebaseUid +adminAccessStatus');
    }
  }
  if (!user) return null;

  const duplicate = await PlatformDelegation.exists({ firebaseUid, _id: { $ne: pending._id } });
  if (duplicate) return null;
  return PlatformDelegation.findOneAndUpdate(
    { _id: pending._id, firebaseUid: pending.firebaseUid, status: 'active' },
    { $set: { firebaseUid, userId: user._id } },
    { new: true }
  )
    .select('userId firebaseUid roleKey companyIds status')
    .lean();
}

module.exports = {
  findActiveDelegation,
  hasAssignedCompany,
  hasDelegatedPermission,
  roleForDelegation,
};