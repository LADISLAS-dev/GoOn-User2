const BusinessModule = require('../models/BusinessModule');
const { getBusinessTypeModuleKeys } = require('./businessTypeService');
const { getCompanyEntitlements, isModuleAllowed, requiredPlanForModule } = require('./subscriptionEntitlementsService');
const { hasPermission } = require('./rbacService');
const PRODUCT_CATALOG_CATEGORY_IDS = new Set(['12', '13', '15', '25', '36']);

const BUSINESS_MODULES = [
  {
    key: 'company',
    labels: { en: 'Company', fr: 'Entreprise', es: 'Empresa', pt: 'Empresa' },
    icon: '🏢',
    screen: 'CompanyHome',
    categoryIds: [],
    defaultEnabled: true,
    mandatory: true,
    active: true,
    sortOrder: 10,
  },
  {
    key: 'loyalty',
    labels: { en: 'Loyalty program', fr: 'Programme fidélité', es: 'Programa de fidelidad', pt: 'Programa de fidelidade' },
    icon: '🎁',
    screen: 'Loyalty',
    requiredPermission: 'loyalty:read',
    categoryIds: [],
    defaultEnabled: false,
    mandatory: false,
    active: true,
    sortOrder: 140,
  },
  {
    key: 'appointments',
    labels: { en: 'Bookings', fr: 'Rendez-vous', es: 'Citas', pt: 'Agendamentos' },
    icon: '📅',
    screen: 'Booking',
    requiredPermission: 'appointments:read',
    categoryIds: ['2', '3', '4', '8', '9', '11', '16', '29', '30'],
    defaultEnabled: true,
    mandatory: false,
    active: true,
    sortOrder: 20,
  },
  {
    key: 'messages',
    labels: { en: 'Messages', fr: 'Messages', es: 'Mensajes', pt: 'Mensagens' },
    icon: '💬',
    screen: 'Messages',
    categoryIds: [],
    defaultEnabled: true,
    mandatory: false,
    active: true,
    sortOrder: 30,
  },
  {
    key: 'business_info',
    labels: { en: 'About', fr: 'Informations', es: 'Informacion', pt: 'Informacoes' },
    icon: '👤',
    screen: 'About',
    categoryIds: [],
    defaultEnabled: true,
    mandatory: true,
    active: true,
    sortOrder: 40,
  },
  {
    key: 'analytics',
    labels: { en: 'Analytics', fr: 'Statistiques', es: 'Estadisticas', pt: 'Analise' },
    icon: '📊',
    screen: 'Analytics',
    requiredPermission: 'analytics:read',
    requiredPermissions: ['appointments:read'],
    categoryIds: [],
    defaultEnabled: false,
    mandatory: false,
    active: true,
    sortOrder: 50,
  },
  {
    key: 'customers',
    labels: { en: 'Customers', fr: 'Clients', es: 'Clientes', pt: 'Clientes' },
    icon: '👥',
    screen: 'Customers',
    requiredPermission: 'customers:read',
    categoryIds: [],
    defaultEnabled: false,
    mandatory: false,
    active: true,
    sortOrder: 60,
  },
  {
    key: 'team',
    labels: { en: 'Team', fr: 'Équipe', es: 'Equipo', pt: 'Equipa' },
    icon: '👤',
    screen: 'Team',
    requiredPermission: 'team:read',
    categoryIds: [],
    defaultEnabled: true,
    mandatory: false,
    active: true,
    sortOrder: 70,
  },
  {
    key: 'audit_logs',
    labels: { en: 'Activity history', fr: 'Journal d’activité', es: 'Historial de actividad', pt: 'Histórico de atividade' },
    icon: '📜',
    screen: 'AuditLogs',
    requiredPermission: 'audit:read',
    categoryIds: [],
    defaultEnabled: true,
    mandatory: false,
    active: true,
    sortOrder: 80,
  },
  {
    key: 'inventory',
    labels: { en: 'Products & stock', fr: 'Produits et stock', es: 'Productos e inventario', pt: 'Produtos e estoque' },
    icon: '📦',
    screen: 'Inventory',
    requiredPermission: 'products:read',
    categoryIds: [],
    defaultEnabled: false,
    mandatory: false,
    active: true,
    sortOrder: 90,
  },
  {
    key: 'procurement',
    labels: { en: 'Suppliers & purchasing', fr: 'Fournisseurs et achats', es: 'Proveedores y compras', pt: 'Fornecedores e compras' },
    icon: '🧾',
    screen: 'Procurement',
    requiredPermission: 'purchase_orders:read',
    categoryIds: [],
    defaultEnabled: false,
    mandatory: false,
    active: true,
    sortOrder: 100,
  },
  {
    key: 'invoices',
    labels: { en: 'Invoices', fr: 'Factures', es: 'Facturas', pt: 'Faturas' },
    icon: '🧾',
    screen: 'Invoices',
    requiredPermission: 'invoices:read',
    categoryIds: [],
    defaultEnabled: false,
    mandatory: false,
    active: true,
    sortOrder: 110,
  },
  {
    key: 'sales_orders',
    labels: { en: 'Sales orders', fr: 'Commandes de vente', es: 'Pedidos de venta', pt: 'Pedidos de venda' },
    icon: '🛍️',
    screen: 'SalesOrders',
    requiredPermission: 'orders:read',
    categoryIds: [],
    defaultEnabled: false,
    mandatory: false,
    active: true,
    sortOrder: 120,
  },
  {
    key: 'promotions',
    labels: { en: 'Promotions & coupons', fr: 'Promotions et coupons', es: 'Promociones y cupones', pt: 'Promoções e cupons' },
    icon: '🏷️',
    screen: 'Promotions',
    requiredPermission: 'promotions:read',
    categoryIds: ['2', '12', '13', '15', '25', '36'],
    defaultEnabled: false,
    mandatory: false,
    active: true,
    sortOrder: 130,
  },
  {
    key: 'marketplace_listings',
    labels: { en: 'Marketplace listings', fr: 'Annonces Marketplace', es: 'Anuncios Marketplace', pt: 'Anúncios Marketplace' },
    icon: '📍',
    screen: 'MarketplaceListings',
    requiredPermission: 'marketplace:read',
    categoryIds: ['7'],
    defaultEnabled: false,
    mandatory: false,
    active: true,
    sortOrder: 25,
  },
  {
    key: 'tasks',
    labels: { en: 'Tasks', fr: 'Tâches', es: 'Tareas', pt: 'Tarefas' },
    icon: '✅',
    screen: 'Tasks',
    requiredPermission: 'tasks:read',
    categoryIds: [],
    defaultEnabled: false,
    mandatory: false,
    active: true,
    sortOrder: 45,
  },
  {
    key: 'workflows',
    labels: { en: 'Workflows', fr: 'Workflows', es: 'Flujos de trabajo', pt: 'Fluxos de trabalho' },
    icon: '🔁',
    screen: 'Workflows',
    requiredPermission: 'workflows:read',
    categoryIds: [],
    defaultEnabled: false,
    mandatory: false,
    active: true,
    sortOrder: 45,
  },
  {
    key: 'documents',
    labels: { en: 'Documents', fr: 'Documents', es: 'Documentos', pt: 'Documentos' },
    icon: '📄',
    screen: 'Documents',
    requiredPermission: 'documents:read',
    categoryIds: [],
    defaultEnabled: false,
    mandatory: false,
    active: true,
    sortOrder: 46,
  },
];

function normalizeCategoryIds(categoryIds = []) {
  const values = Array.isArray(categoryIds) ? categoryIds : [categoryIds];
  return [...new Set(values.map((id) => String(id || '').trim()).filter(Boolean))];
}

function getDefaultModuleKeys(categoryIds, catalog = BUSINESS_MODULES, businessTypeModuleKeys = null) {
  const selectedCategories = new Set(normalizeCategoryIds(categoryIds));
  const selectedModules = businessTypeModuleKeys === null
    ? null
    : new Set(businessTypeModuleKeys);

  return catalog
    .filter((module) => {
      if (module.active === false) return false;
      if (module.mandatory) return true;
      if (selectedModules) {
        if (selectedModules.has(module.key)) return true;
        if (module.defaultEnabled === false) return false;
        return !Array.isArray(module.categoryIds) || module.categoryIds.length === 0;
      }
      if (module.defaultEnabled === false) return false;
      if (!Array.isArray(module.categoryIds) || module.categoryIds.length === 0) return true;
      return module.categoryIds.some((id) => selectedCategories.has(String(id)));
    })
    .sort((left, right) => (left.sortOrder || 0) - (right.sortOrder || 0))
    .map((module) => module.key);
}

function getCategoryRequiredModuleKeys(company) {
  const categoryIds = normalizeCategoryIds([
    ...(Array.isArray(company?.categoryIds) ? company.categoryIds : []),
    company?.categoryId,
    company?.businessTypeId,
  ]);
  if (categoryIds.includes('2')) return new Set(['inventory', 'marketplace_listings']);
  if (categoryIds.some((id) => PRODUCT_CATALOG_CATEGORY_IDS.has(id))) {
    return new Set(['inventory', 'sales_orders', 'marketplace_listings']);
  }
  if (company?.platformConfig?.family === 'marketplace' || categoryIds.includes('7')) {
    return new Set(['marketplace_listings']);
  }
  if (company?.platformConfig?.family === 'back_office') return new Set(['tasks', 'workflows', 'documents', 'marketplace_listings']);
  return new Set(['marketplace_listings']);
}

function getCompanyModuleKeys(company, catalog = BUSINESS_MODULES) {
  const categoryRequiredKeys = getCategoryRequiredModuleKeys(company);
  const activeCatalog = catalog.filter((module) => module.active !== false);
  // The Pro space opens with the whole catalog on: the merchant turns off what they do not use.
  if (!Array.isArray(company?.enabledModules)) {
    return [...activeCatalog]
      .sort((left, right) => (left.sortOrder || 0) - (right.sortOrder || 0))
      .map((module) => module.key);
  }

  const savedChoices = new Map(
    company.enabledModules
      .filter((module) => module && module.key)
      .map((module) => [String(module.key).trim(), module.enabled !== false])
  );

  return activeCatalog
    .filter((module) => (
      module.mandatory || categoryRequiredKeys.has(module.key) || (savedChoices.has(module.key)
        ? savedChoices.get(module.key)
        : true)
    ))
    .sort((left, right) => (left.sortOrder || 0) - (right.sortOrder || 0))
    .map((module) => module.key);
}

function buildDefaultModuleAssignments(categoryIds, catalog = BUSINESS_MODULES, businessTypeModuleKeys = null) {
  return getDefaultModuleKeys(categoryIds, catalog, businessTypeModuleKeys).map((key) => ({
    key,
    enabled: true,
  }));
}

function buildCompanyModuleAssignments(selection, catalog = BUSINESS_MODULES) {
  const requested = Array.isArray(selection) ? selection : [];
  const requestedKeys = new Set(
    requested
      .filter((module) => module && module.enabled !== false)
      .map((module) => String(module.key || '').trim())
      .filter(Boolean)
  );
  const activeCatalog = catalog.filter((module) => module.active !== false);
  const availableKeys = new Set(activeCatalog.map((module) => module.key));
  const unknownKeys = [...requestedKeys].filter((key) => !availableKeys.has(key));

  return {
    unknownKeys,
    assignments: activeCatalog
      .sort((left, right) => (left.sortOrder || 0) - (right.sortOrder || 0))
      .map((module) => ({
        key: module.key,
        enabled: module.mandatory || requestedKeys.has(module.key),
      })),
  };
}

async function syncBusinessModuleCatalog() {
  await BusinessModule.bulkWrite(
    BUSINESS_MODULES.map((module) => {
      const { active, ...managedFields } = module;
      return {
        updateOne: {
          filter: { key: module.key },
          update: {
            $set: managedFields,
            $setOnInsert: { active },
          },
          upsert: true,
        },
      };
    })
  );
}

async function buildDefaultModuleAssignmentsFromDatabase(categoryIds) {
  const [catalog, businessTypeModuleKeys] = await Promise.all([
    BusinessModule.find({ active: true }).lean(),
    getBusinessTypeModuleKeys(categoryIds),
  ]);
  return buildDefaultModuleAssignments(
    categoryIds,
    catalog.length ? catalog : BUSINESS_MODULES,
    businessTypeModuleKeys
  );
}

async function buildCompanyModuleAssignmentsFromDatabase(moduleKeys) {
  const catalog = await BusinessModule.find({ active: true }).lean();
  const requested = [...new Set((Array.isArray(moduleKeys) ? moduleKeys : [])
    .map((key) => String(key || '').trim())
    .filter(Boolean))]
    .map((key) => ({ key, enabled: true }));
  return buildCompanyModuleAssignments(requested, catalog.length ? catalog : BUSINESS_MODULES).assignments;
}

async function getCompanyModules(company, access = {}) {
  const catalog = await BusinessModule.find({ active: true }).sort({ sortOrder: 1 }).lean();
  const availableModules = catalog.length ? catalog : BUSINESS_MODULES;
  const enabledKeys = new Set(getCompanyModuleKeys(company, availableModules));
  const categoryRequiredKeys = getCategoryRequiredModuleKeys(company);

  const navigationOrder = new Map(
    (company?.platformConfig?.navigation || []).map((item, index) => [item.moduleKey, index])
  );
  const navigationLabels = new Map(
    (company?.platformConfig?.navigation || []).map((item) => [item.moduleKey, item.label])
  );
  const entitlements = await getCompanyEntitlements(company._id);
  return availableModules
    .filter((module) => module.active !== false)
    .sort((left, right) => {
      const leftNavigationIndex = navigationOrder.has(left.key) ? navigationOrder.get(left.key) : Number.MAX_SAFE_INTEGER;
      const rightNavigationIndex = navigationOrder.has(right.key) ? navigationOrder.get(right.key) : Number.MAX_SAFE_INTEGER;
      return leftNavigationIndex - rightNavigationIndex || (left.sortOrder || 0) - (right.sortOrder || 0);
    })
    .map(({ key, labels, icon, screen, mandatory, requiredPermission, requiredPermissions = [] }) => {
      const subscriptionAllowed = isModuleAllowed(entitlements, key);
      const requiredPlan = requiredPlanForModule(key);
      const enabledByConfiguration = enabledKeys.has(key);
      const permissionAllowed = access.isOwner || [requiredPermission, ...requiredPermissions]
        .filter(Boolean)
        .every((permission) => hasPermission(access.role, permission));
      return {
        key,
        labels,
        navigationLabel: navigationLabels.get(key) || '',
        icon,
        screen,
        mandatory: Boolean(mandatory || categoryRequiredKeys.has(key)),
        enabled: subscriptionAllowed && enabledByConfiguration && permissionAllowed,
        subscriptionAllowed,
        requiredPlan,
      };
    });
}

module.exports = {
  BUSINESS_MODULES,
  buildCompanyModuleAssignments,
  buildCompanyModuleAssignmentsFromDatabase,
  buildDefaultModuleAssignments,
  buildDefaultModuleAssignmentsFromDatabase,
  getCompanyModuleKeys,
  getCategoryRequiredModuleKeys,
  getCompanyModules,
  getDefaultModuleKeys,
  syncBusinessModuleCatalog,
};