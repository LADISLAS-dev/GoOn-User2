const test = require('node:test');
const assert = require('node:assert/strict');

const {
  BUSINESS_MODULES,
  buildCompanyModuleAssignments,
  buildDefaultModuleAssignments,
  getCategoryRequiredModuleKeys,
  getCompanyModuleKeys,
  getCompanyModules,
  getDefaultModuleKeys,
} = require('../services/businessModuleService');
const Company = require('../models/company');
const BusinessModule = require('../models/BusinessModule');
const CompanySubscription = require('../models/CompanySubscription');
const { PLAN_MODULE_KEYS, isModuleAllowed, requiredPlanForModule } = require('../services/subscriptionEntitlementsService');

test('default modules include booking for appointment-oriented categories', () => {
  const modules = getDefaultModuleKeys(['3']);

  assert.deepEqual(modules, ['company', 'appointments', 'messages', 'business_info', 'team', 'audit_logs']);
});

test('default modules omit booking for categories without a booking template', () => {
  const modules = getDefaultModuleKeys(['1']);

  assert.deepEqual(modules, ['company', 'messages', 'business_info', 'team', 'audit_logs']);
});

test('companies without saved module choices open the whole active catalog', () => {
  const modules = getCompanyModuleKeys({ categoryId: '9' });

  assert.deepEqual(modules, [
    'company', 'appointments', 'marketplace_listings', 'messages', 'business_info',
    'tasks', 'workflows', 'documents', 'analytics', 'customers', 'team', 'audit_logs',
    'inventory', 'procurement', 'invoices', 'sales_orders', 'promotions', 'loyalty',
  ]);
});

test('companies without saved module choices keep the legacy fallback', () => {
  const company = new Company({ name: 'Legacy company', ownerId: '507f1f77bcf86cd799439011' });

  assert.equal(company.enabledModules, undefined);
});

test('explicit company configuration takes precedence over defaults', () => {
  const modules = getCompanyModuleKeys({
    categoryIds: ['3'],
    enabledModules: [
      { key: 'company' },
      { key: 'appointments', enabled: false },
      { key: 'messages', enabled: false },
    ],
  });

  assert.deepEqual(modules, [
    'company', 'marketplace_listings', 'business_info', 'tasks', 'workflows', 'documents',
    'analytics', 'customers', 'team', 'audit_logs', 'inventory', 'procurement',
    'invoices', 'sales_orders', 'promotions', 'loyalty',
  ]);
});

test('product catalog modules stay enabled even when an old company disabled them', () => {
  const company = {
    categoryIds: ['12'],
    enabledModules: [{ key: 'inventory', enabled: false }, { key: 'sales_orders', enabled: false }],
  };
  const modules = getCompanyModuleKeys(company);

  assert.equal(getCategoryRequiredModuleKeys(company).has('inventory'), true);
  assert.equal(getCategoryRequiredModuleKeys(company).has('sales_orders'), true);
  assert.equal(modules.includes('inventory'), true);
  assert.equal(modules.includes('sales_orders'), true);
  assert.equal(getCategoryRequiredModuleKeys({ categoryId: '2' }).has('inventory'), true);
});

test('job listing access is available to marketplace and other businesses', () => {
  const marketplace = getCompanyModuleKeys({ categoryId: '7', enabledModules: [] });
  const serviceBusiness = getCompanyModuleKeys({ categoryId: '3', enabledModules: [] });

  assert.equal(marketplace.includes('marketplace_listings'), true);
  assert.equal(serviceBusiness.includes('marketplace_listings'), true);
});

test('Back Office tasks are required only for Back Office companies', () => {
  const backOffice = { categoryId: '19', platformConfig: { family: 'back_office' } };
  const serviceBusiness = { categoryId: '3' };

  for (const key of ['tasks', 'workflows', 'documents']) {
    assert.equal(getCategoryRequiredModuleKeys(backOffice).has(key), true);
    assert.equal(getCategoryRequiredModuleKeys(serviceBusiness).has(key), false);
  }
  const disabledChoice = [{ key: 'tasks', enabled: false }, { key: 'workflows', enabled: false }, { key: 'documents', enabled: false }];
  const serviceModules = getCompanyModuleKeys({ ...serviceBusiness, enabledModules: disabledChoice });
  const backOfficeModules = getCompanyModuleKeys({ ...backOffice, enabledModules: disabledChoice });

  assert.equal(serviceModules.includes('tasks'), false);
  assert.equal(serviceModules.includes('workflows'), false);
  assert.equal(serviceModules.includes('documents'), false);
  assert.equal(backOfficeModules.includes('tasks'), true);
  assert.equal(backOfficeModules.includes('workflows'), true);
  assert.equal(backOfficeModules.includes('documents'), true);
});

test('Back Office documents are required only for Back Office companies', () => {
  const backOffice = { platformConfig: { family: 'back_office' } };
  const serviceBusiness = { categoryId: '3' };

  assert.equal(getCategoryRequiredModuleKeys(backOffice).has('documents'), true);
  assert.equal(getCategoryRequiredModuleKeys(serviceBusiness).has('documents'), false);
  assert.equal(getCompanyModuleKeys({
    ...backOffice,
    enabledModules: [{ key: 'documents', enabled: false }],
  }).includes('documents'), true);
  assert.equal(getCompanyModuleKeys({
    ...serviceBusiness,
    enabledModules: [{ key: 'documents', enabled: false }],
  }).includes('documents'), false);
});

test('default assignments store stable module keys', () => {
  const assignments = buildDefaultModuleAssignments(['1'], BUSINESS_MODULES);

  assert.deepEqual(assignments, [
    { key: 'company', enabled: true },
    { key: 'messages', enabled: true },
    { key: 'business_info', enabled: true },
    { key: 'team', enabled: true },
    { key: 'audit_logs', enabled: true },
  ]);
});

test('mandatory modules cannot be disabled by company settings', () => {
  const result = buildCompanyModuleAssignments([
    { key: 'company', enabled: false },
    { key: 'appointments', enabled: true },
  ]);

  assert.deepEqual(result.unknownKeys, []);
  assert.equal(result.assignments.find((module) => module.key === 'company').enabled, true);
  assert.equal(result.assignments.find((module) => module.key === 'business_info').enabled, true);
  assert.equal(result.assignments.find((module) => module.key === 'appointments').enabled, true);
  assert.equal(result.assignments.find((module) => module.key === 'messages').enabled, false);
});

test('module settings reject keys outside the active catalog', () => {
  const result = buildCompanyModuleAssignments([{ key: 'future_pos', enabled: true }]);

  assert.deepEqual(result.unknownKeys, ['future_pos']);
  assert.equal(result.assignments.find((module) => module.key === 'company').enabled, true);
  assert.equal(result.assignments.find((module) => module.key === 'business_info').enabled, true);
});

test('analytics module stays disabled by default', () => {
  const modules = getDefaultModuleKeys(['3']);

  assert.equal(modules.includes('analytics'), false);
});

test('procurement stays optional until an administrator or owner enables it', () => {
  const modules = getDefaultModuleKeys(['15']);
  assert.equal(modules.includes('procurement'), false);

  const result = buildCompanyModuleAssignments([{ key: 'procurement', enabled: true }]);
  assert.equal(result.unknownKeys.length, 0);
  assert.equal(result.assignments.find((module) => module.key === 'procurement').enabled, true);
});

test('Commerce promotions stay optional and can be disabled by the owner', () => {
  const defaults = getCompanyModuleKeys({ categoryId: '15' });
  const disabled = getCompanyModuleKeys({ categoryId: '15', enabledModules: [{ key: 'promotions', enabled: false }] });
  const enabled = getCompanyModuleKeys({ categoryId: '15', enabledModules: [{ key: 'promotions', enabled: true }] });
  assert.equal(defaults.includes('promotions'), true);
  assert.equal(disabled.includes('promotions'), false);
  assert.equal(enabled.includes('promotions'), true);
});

test('Commerce loyalty stays optional and can be disabled by the owner', () => {
  const defaults = getCompanyModuleKeys({ categoryId: '15' });
  const disabled = getCompanyModuleKeys({ categoryId: '15', enabledModules: [{ key: 'loyalty', enabled: false }] });
  const enabled = getCompanyModuleKeys({ categoryId: '15', enabledModules: [{ key: 'loyalty', enabled: true }] });
  assert.equal(defaults.includes('loyalty'), true);
  assert.equal(disabled.includes('loyalty'), false);
  assert.equal(enabled.includes('loyalty'), true);
});

test('loyalty can be enabled for any business category and is included in active Starter', () => {
  assert.deepEqual(BUSINESS_MODULES.find((module) => module.key === 'loyalty').categoryIds, []);
  for (const categoryId of ['2', '3', '7', '15', '19', '1']) {
    assert.equal(getCompanyModuleKeys({ categoryId, enabledModules: [{ key: 'loyalty', enabled: true }] }).includes('loyalty'), true);
  }
  assert.equal(isModuleAllowed({ active: true, plan: 'starter', allowedModuleKeys: PLAN_MODULE_KEYS.starter }, 'loyalty'), true);
  assert.equal(isModuleAllowed({ active: false, plan: 'starter', allowedModuleKeys: PLAN_MODULE_KEYS.starter }, 'loyalty'), false);
  assert.equal(requiredPlanForModule('loyalty'), 'starter');
});

test('loyalty module visibility respects employee read permission', async (context) => {
  const loyalty = BUSINESS_MODULES.find((module) => module.key === 'loyalty');
  context.mock.method(BusinessModule, 'find', () => ({ sort() { return this; }, lean: async () => [loyalty] }));
  context.mock.method(CompanySubscription, 'findOne', () => ({ lean: async () => ({ status: 'active', plan: 'starter' }) }));
  const company = { _id: '507f1f77bcf86cd799439011', enabledModules: [{ key: 'loyalty', enabled: true }] };
  const allowed = await getCompanyModules(company, { role: { permissions: ['loyalty:read'] } });
  const denied = await getCompanyModules(company, { role: { permissions: [] } });
  assert.equal(allowed[0].enabled, true);
  assert.equal(denied[0].enabled, false);
});

test('company can explicitly enable the analytics module', () => {
  const result = buildCompanyModuleAssignments([{ key: 'analytics', enabled: true }]);

  assert.deepEqual(result.unknownKeys, []);
  assert.equal(result.assignments.some((module) => module.key === 'analytics'), true);
});