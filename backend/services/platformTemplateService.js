const { BUSINESS_MODULES } = require('./businessModuleService');

const PLATFORM_TEMPLATE_FAMILIES = Object.freeze({
  commerce: {
    businessModel: 'product_sales',
    categoryIds: ['2', '12', '13', '15', '25', '36'],
    requiredModules: ['inventory', 'sales_orders'],
    optionalModules: ['appointments', 'invoices', 'customers', 'messages', 'promotions', 'loyalty'],
    navigation: ['inventory', 'sales_orders', 'customers', 'messages', 'business_info'],
  },
  services: {
    businessModel: 'appointments',
    categoryIds: ['1', '3', '4', '5', '8', '9', '10', '11', '14', '16', '17', '18', '20', '21', '22', '24', '26', '27', '28', '29', '30', '31', '32', '33', '34', '35', '37', '38', '39', '40'],
    requiredModules: ['appointments'],
    optionalModules: ['team', 'invoices', 'customers', 'messages', 'analytics', 'inventory', 'sales_orders'],
    navigation: ['business_info', 'appointments', 'team', 'messages', 'customers'],
  },
  marketplace: {
    businessModel: 'listings',
    categoryIds: ['7'],
    requiredModules: ['marketplace_listings', 'messages'],
    optionalModules: ['appointments', 'customers', 'invoices', 'analytics'],
    navigation: ['company', 'marketplace_listings', 'business_info', 'messages', 'customers'],
  },
  back_office: {
    businessModel: 'internal_operations',
    categoryIds: ['6', '19', '23'],
    requiredModules: ['tasks', 'workflows', 'documents', 'analytics', 'customers', 'team'],
    optionalModules: ['inventory', 'procurement', 'invoices', 'audit_logs', 'messages'],
    navigation: ['tasks', 'workflows', 'documents', 'analytics', 'team', 'customers', 'inventory', 'audit_logs'],
  },
});

const PLATFORM_TEMPLATE_FAMILY_IDS = Object.freeze(Object.keys(PLATFORM_TEMPLATE_FAMILIES));

function classifyBusinessTemplateFamily(businessTypeKey) {
  const key = String(businessTypeKey || '').trim();
  return PLATFORM_TEMPLATE_FAMILY_IDS.find((family) => (
    PLATFORM_TEMPLATE_FAMILIES[family].categoryIds.includes(key)
  )) || 'services';
}

function cleanNavigationLabel(value, fallback) {
  const label = String(value || '')
    .replace(/<[^>]*>/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 36);
  return label || fallback;
}

function normalizePlatformConfig(raw, businessTypeKey, language = 'fr', moduleCatalog = BUSINESS_MODULES, businessTypeModuleKeys = []) {
  const requestedFamily = String(raw?.family || raw?.templateFamily || '').trim().toLowerCase();
  const categoryKey = String(businessTypeKey || '').trim();
  const family = PLATFORM_TEMPLATE_FAMILIES[requestedFamily]?.categoryIds.includes(categoryKey)
    ? requestedFamily
    : classifyBusinessTemplateFamily(categoryKey);
  const definition = PLATFORM_TEMPLATE_FAMILIES[family];
  const locale = language === 'fr' ? 'fr' : 'en';
  const activeCatalog = moduleCatalog.length ? moduleCatalog : BUSINESS_MODULES;
  const modulesByKey = new Map(
    activeCatalog.filter((module) => module.active !== false).map((module) => [module.key, module])
  );
  const requiredModuleKeys = [...new Set(definition.requiredModules)]
    .filter((key) => modulesByKey.has(key));
  const allowedOptionalKeys = new Set(definition.optionalModules);
  const requestedOptionalKeys = [
    ...(Array.isArray(raw?.modules?.optional) ? raw.modules.optional : []),
    ...(Array.isArray(businessTypeModuleKeys) ? businessTypeModuleKeys : []),
  ];
  const optionalModuleKeys = [...new Set(requestedOptionalKeys.map((key) => String(key || '').trim()))]
    .filter((key) => allowedOptionalKeys.has(key) && modulesByKey.has(key) && !requiredModuleKeys.includes(key));
  const allowedNavigationKeys = new Set([
    ...requiredModuleKeys,
    ...optionalModuleKeys,
    ...activeCatalog.filter((module) => module.mandatory).map((module) => module.key),
  ]);
  const requestedNavigation = Array.isArray(raw?.navigation) ? raw.navigation : [];
  const navigation = [];
  const seenNavigationKeys = new Set();
  for (const item of requestedNavigation) {
    const moduleKey = String(item?.moduleKey || item?.key || item || '').trim();
    const module = modulesByKey.get(moduleKey);
    if (!module || !allowedNavigationKeys.has(moduleKey) || seenNavigationKeys.has(moduleKey)) continue;
    seenNavigationKeys.add(moduleKey);
    navigation.push({
      moduleKey,
      label: cleanNavigationLabel(item?.label || item?.title, module.labels?.[locale] || moduleKey),
    });
  }
  if (!navigation.length) {
    for (const moduleKey of definition.navigation.filter((key) => allowedNavigationKeys.has(key))) {
      const module = modulesByKey.get(moduleKey);
      if (!module) continue;
      navigation.push({ moduleKey, label: module.labels?.[locale] || moduleKey });
    }
  }

  return {
    version: 1,
    family,
    businessModel: definition.businessModel,
    modules: {
      required: requiredModuleKeys,
      optional: optionalModuleKeys,
    },
    navigation: navigation.slice(0, 8),
  };
}

module.exports = {
  PLATFORM_TEMPLATE_FAMILIES,
  PLATFORM_TEMPLATE_FAMILY_IDS,
  classifyBusinessTemplateFamily,
  normalizePlatformConfig,
};