const CompanySubscription = require('../models/CompanySubscription');
const AccountSubscription = require('../models/AccountSubscription');
const Company = require('../models/company');
const { effectiveSubscription } = require('./subscriptionGraceService');

const ACTIVE_STATUSES = new Set(['trialing', 'active']);

const PLAN_MODULE_KEYS = {
  starter: new Set([
    'company', 'business_info', 'appointments', 'messages', 'marketplace_listings', 'loyalty',
  ]),
  growth: new Set([
    'company', 'business_info', 'appointments', 'messages', 'marketplace_listings',
    'analytics', 'customers', 'inventory', 'promotions', 'sales_orders', 'loyalty', 'tasks',
  ]),
  business: null,
};

async function getCompanyEntitlements(companyId) {
  let subscription = await CompanySubscription.findOne({ companyId }).lean();
  if (!ACTIVE_STATUSES.has(String(subscription?.status || 'inactive'))) {
    const company = await Company.findById(companyId).select('ownerId').lean();
    if (company?.ownerId) {
      const accountSubscription = effectiveSubscription(await AccountSubscription.findOne({ userId: company.ownerId }).lean());
      if (ACTIVE_STATUSES.has(String(accountSubscription?.status || 'inactive'))) {
        subscription = accountSubscription;
      }
    }
  }

  const status = String(subscription?.status || 'inactive');
  const plan = String(subscription?.plan || 'starter');
  const active = ACTIVE_STATUSES.has(status);

  if (!active) {
    return { active: false, status, plan: null, allowedModuleKeys: new Set(), moduleLimit: null };
  }

  return {
    active: true,
    status,
    plan,
    allowedModuleKeys: PLAN_MODULE_KEYS[plan] || PLAN_MODULE_KEYS.starter,
    moduleLimit: plan === 'starter' ? 5 : plan === 'growth' ? 12 : null,
  };
}

function isModuleAllowed(entitlements, moduleKey) {
  if (!entitlements?.active) return false;
  if (entitlements.plan === 'business') return true;
  return entitlements.allowedModuleKeys?.has(moduleKey) === true;
}

function requiredPlanForModule(moduleKey) {
  if (PLAN_MODULE_KEYS.starter.has(moduleKey)) return 'starter';
  if (PLAN_MODULE_KEYS.growth.has(moduleKey)) return 'growth';
  return 'business';
}

module.exports = {
  ACTIVE_STATUSES,
  PLAN_MODULE_KEYS,
  getCompanyEntitlements,
  isModuleAllowed,
  requiredPlanForModule,
};
