const Permission = require('../models/Permission');
const Role = require('../models/Role');
const Company = require('../models/company');
const Employee = require('../models/Employee');
const User = require('../models/User');

const PERMISSIONS = [
  { key: 'customers:read', labels: { en: 'View customers', fr: 'Voir les clients' } },
  { key: 'customers:create', labels: { en: 'Create customers', fr: 'Créer des clients' } },
  { key: 'customers:update', labels: { en: 'Edit customers', fr: 'Modifier les clients' } },
  { key: 'customers:delete', labels: { en: 'Delete customers', fr: 'Supprimer les clients' } },
  { key: 'products:read', labels: { en: 'View products', fr: 'Voir les produits' } },
  { key: 'products:create', labels: { en: 'Create products', fr: 'Créer des produits' } },
  { key: 'products:update', labels: { en: 'Edit products', fr: 'Modifier les produits' } },
  { key: 'products:archive', labels: { en: 'Archive products', fr: 'Archiver les produits' } },
  { key: 'inventory:manage', labels: { en: 'Manage stock', fr: 'Gérer le stock' } },
  { key: 'suppliers:read', labels: { en: 'View suppliers', fr: 'Voir les fournisseurs' } },
  { key: 'suppliers:manage', labels: { en: 'Manage suppliers', fr: 'Gérer les fournisseurs' } },
  { key: 'purchase_orders:read', labels: { en: 'View purchase orders', fr: 'Voir les commandes fournisseurs' } },
  { key: 'purchase_orders:create', labels: { en: 'Create purchase orders', fr: 'Créer des commandes fournisseurs' } },
  { key: 'purchase_orders:receive', labels: { en: 'Receive purchase orders', fr: 'Réceptionner les commandes' } },
  { key: 'invoices:read', labels: { en: 'View invoices', fr: 'Voir les factures' } },
  { key: 'invoices:create', labels: { en: 'Create invoices', fr: 'Créer des factures' } },
  { key: 'invoices:update', labels: { en: 'Edit invoice drafts', fr: 'Modifier les brouillons' } },
  { key: 'invoices:issue', labels: { en: 'Issue invoices', fr: 'Émettre des factures' } },
  { key: 'invoices:pay', labels: { en: 'Record invoice payments', fr: 'Enregistrer les règlements' } },
  { key: 'orders:read', labels: { en: 'View sales orders', fr: 'Voir les commandes de vente' } },
  { key: 'orders:create', labels: { en: 'Create sales orders', fr: 'Créer des commandes de vente' } },
  { key: 'orders:manage', labels: { en: 'Manage sales orders', fr: 'Gérer les commandes de vente' } },
  { key: 'appointments:read', labels: { en: 'View appointments', fr: 'Voir les rendez-vous' } },
  { key: 'appointments:manage', labels: { en: 'Manage appointments', fr: 'Gérer les rendez-vous' } },
  { key: 'team:read', labels: { en: 'View team', fr: 'Voir l’équipe' } },
  { key: 'team:manage', labels: { en: 'Manage team', fr: 'Gérer l’équipe' } },
  { key: 'modules:read', labels: { en: 'View modules', fr: 'Voir les modules' } },
  { key: 'modules:manage', labels: { en: 'Manage modules', fr: 'Gérer les modules' } },
  { key: 'analytics:read', labels: { en: 'View analytics', fr: 'Voir les statistiques' } },
  { key: 'audit:read', labels: { en: 'View activity history', fr: 'Voir le journal d’activité' } },
  { key: 'marketplace:read', labels: { en: 'View marketplace listings', fr: 'Voir les annonces Marketplace' } },
  { key: 'marketplace:manage', labels: { en: 'Manage marketplace listings', fr: 'Gérer les annonces Marketplace' } },
  { key: 'tasks:read', labels: { en: 'View business tasks', fr: 'Voir les tâches métier' } },
  { key: 'tasks:manage', labels: { en: 'Manage business tasks', fr: 'Gérer les tâches métier' } },
  { key: 'documents:read', labels: { en: 'View business documents', fr: 'Voir les documents métier' } },
  { key: 'documents:manage', labels: { en: 'Manage business documents', fr: 'Gérer les documents métier' } },
  { key: 'workflows:read', labels: { en: 'View business workflows', fr: 'Voir les workflows métier' } },
  { key: 'workflows:manage', labels: { en: 'Manage business workflows', fr: 'Gérer les workflows métier' } },
  { key: 'promotions:read', labels: { en: 'View promotions', fr: 'Voir les promotions' } },
  { key: 'promotions:manage', labels: { en: 'Manage promotions', fr: 'Gérer les promotions' } },
  { key: 'events:manage', labels: { en: 'Manage business events', fr: 'Gérer les événements' } },
  { key: 'loyalty:read', labels: { en: 'View loyalty program', fr: 'Voir le programme fidélité' } },
  { key: 'loyalty:manage', labels: { en: 'Manage loyalty program', fr: 'Gérer le programme fidélité' } },
  { key: 'meetings:read', labels: { en: 'View AI meetings', fr: 'Voir les réunions IA' } },
  { key: 'meetings:manage', labels: { en: 'Manage AI meetings', fr: 'Gérer les réunions IA' } },
  { key: 'meetings:memory:manage', labels: { en: 'Manage AI meeting memory', fr: 'Gérer la mémoire des réunions IA' } },
  { key: 'meetings:settings:manage', labels: { en: 'Manage AI meeting settings', fr: 'Gérer les réglages des réunions IA' } },
  { key: 'meetings:transcript:read', labels: { en: 'Read AI meeting transcripts', fr: 'Lire les transcriptions des réunions IA' } },
  { key: 'meetings:summary:read', labels: { en: 'Read AI meeting summaries', fr: 'Lire les résumés des réunions IA' } },
  { key: 'meetings:recording:read', labels: { en: 'Access AI meeting recordings', fr: 'Accéder aux enregistrements des réunions IA' } },
  { key: 'meetings:share', labels: { en: 'Share AI meetings', fr: 'Partager les réunions IA' } },
  { key: 'meetings:export', labels: { en: 'Export AI meeting data', fr: 'Exporter les données des réunions IA' } },
  { key: 'meetings:delete', labels: { en: 'Delete AI meeting data', fr: 'Supprimer les données des réunions IA' } },
  { key: 'meetings:restore', labels: { en: 'Restore AI meeting data', fr: 'Restaurer les données des réunions IA' } },
  { key: 'meetings:anonymize', labels: { en: 'Anonymize AI meeting data', fr: 'Anonymiser les données des réunions IA' } },
  { key: 'meetings:privacy:manage', labels: { en: 'Manage AI meeting privacy and compliance', fr: 'Gérer la confidentialité et la conformité des réunions IA' } },
  { key: 'ai:home:read', labels: { en: 'View the AI Home dashboard', fr: 'Voir le tableau de bord IA' } },
  { key: 'ai:home:configure', labels: { en: 'Configure AI Home widgets', fr: 'Configurer les widgets du tableau de bord IA' } },
  { key: 'ai:brief:read', labels: { en: 'View daily briefs', fr: 'Consulter les briefings quotidiens' } },
  { key: 'ai:brief:generate', labels: { en: 'Generate daily briefs', fr: 'Générer les briefings quotidiens' } },
  { key: 'ai:brain:query', labels: { en: 'Query the Business Brain', fr: 'Interroger le Business Brain' } },
  { key: 'ai:search:query', labels: { en: 'Run conversational searches', fr: 'Lancer des recherches conversationnelles' } },
  { key: 'ai:search:global', labels: { en: 'Run global enterprise searches', fr: 'Lancer des recherches globales' } },
  { key: 'ai:premeeting:read', labels: { en: 'Prepare meetings with AI', fr: 'Préparer les réunions avec l’IA' } },
  { key: 'ai:postmeeting:generate', labels: { en: 'Generate post-meeting assistance', fr: 'Générer l’assistance post-réunion' } },
  { key: 'ai:postmeeting:validate', labels: { en: 'Validate follow-up drafts', fr: 'Valider les brouillons de suivi' } },
  { key: 'ai:coach:use', labels: { en: 'Use the real-time AI coach', fr: 'Utiliser le coach IA en temps réel' } },
  { key: 'ai:memory:read', labels: { en: 'Read enterprise memory', fr: 'Lire la mémoire d’entreprise' } },
  { key: 'ai:memory:manage', labels: { en: 'Manage enterprise memory', fr: 'Gérer la mémoire d’entreprise' } },
  { key: 'ai:automations:manage', labels: { en: 'Manage smart automations', fr: 'Gérer les automatisations intelligentes' } },
  { key: 'ai:analytics:read', labels: { en: 'View executive AI analytics', fr: 'Voir les analyses exécutives IA' } },
  { key: 'ai:actions:read', labels: { en: 'View AI actions and approval center', fr: 'Voir les actions IA et le centre de validation' } },
  { key: 'ai:actions:plan', labels: { en: 'Plan AI actions', fr: 'Planifier les actions IA' } },
  { key: 'ai:actions:approve', labels: { en: 'Approve, edit, reject or postpone AI actions', fr: 'Approuver, modifier, refuser ou reporter les actions IA' } },
  { key: 'ai:actions:execute', labels: { en: 'Execute approved AI actions', fr: 'Exécuter les actions IA approuvées' } },
  { key: 'ai:actions:rollback', labels: { en: 'Rollback AI actions', fr: 'Annuler les actions IA' } },
  { key: 'ai:workflows:read', labels: { en: 'View AI workflows', fr: 'Voir les workflows IA' } },
  { key: 'ai:workflows:manage', labels: { en: 'Manage AI workflows', fr: 'Gérer les workflows IA' } },
  { key: 'ai:communications:draft', labels: { en: 'Generate email and SMS drafts', fr: 'Générer des brouillons email et SMS' } },
  { key: 'ai:calendar:manage', labels: { en: 'Use AI calendar assistance', fr: 'Utiliser l’assistance calendrier IA' } },
  { key: 'ai:crm:suggest', labels: { en: 'Get CRM autopilot suggestions', fr: 'Obtenir les suggestions CRM IA' } },
  { key: 'ai:crm:autopilot', labels: { en: 'Configure CRM autopilot', fr: 'Configurer le CRM autopilot' } },
  { key: 'ai:documents:generate', labels: { en: 'Generate AI documents', fr: 'Générer des documents IA' } },
  // Phase 5 — Autonomous Business AI Platform.
  { key: 'ai:rag:query', labels: { en: 'Query enterprise knowledge with RAG', fr: 'Interroger la base de connaissances avec RAG' } },
  { key: 'ai:knowledge:index', labels: { en: 'Index enterprise knowledge documents', fr: 'Indexer les documents de connaissance' } },
  { key: 'ai:executive:copilot:read', labels: { en: 'Read the executive copilot and CEO brief', fr: 'Lire le copilot exécutif et le brief CEO' } },
  { key: 'ai:workflows:schedule', labels: { en: 'Schedule autonomous AI workflows', fr: 'Planifier les workflows IA autonomes' } },
  { key: 'ai:quality:read', labels: { en: 'View AI quality and learning insights', fr: 'Voir la qualité IA et les apprentissages' } },
  { key: 'ai:quality:write', labels: { en: 'Record AI feedback and corrections', fr: 'Enregistrer les retours et corrections IA' } },
  { key: 'ai:security:scan', labels: { en: 'Run AI security gateway scans', fr: 'Lancer les contrôles de la passerelle de sécurité IA' } },
  { key: 'ai:business:analytics:read', labels: { en: 'View AI business analytics and ROI', fr: 'Voir les analyses business IA et le ROI' } },
  { key: 'ai:insight:manage', labels: { en: 'Manage business insights', fr: 'Gérer les insights métier' } },
];

const DEFAULT_ROLES = [
  {
    key: 'manager',
    name: 'Manager',
    isSystem: true,
    permissions: [
      'customers:read',
      'customers:create',
      'customers:update',
      'customers:delete',
      'products:read',
      'products:create',
      'products:update',
      'products:archive',
      'inventory:manage',
      'suppliers:read',
      'suppliers:manage',
      'purchase_orders:read',
      'purchase_orders:create',
      'purchase_orders:receive',
      'invoices:read',
      'invoices:create',
      'invoices:update',
      'invoices:issue',
      'invoices:pay',
      'orders:read',
      'orders:create',
      'orders:manage',
      'appointments:read',
      'appointments:manage',
      'team:read',
      'team:manage',
      'modules:read',
      'analytics:read',
      'audit:read',
      'marketplace:read',
      'marketplace:manage',
      'tasks:read',
      'tasks:manage',
      'documents:read',
      'documents:manage',
      'workflows:read',
      'workflows:manage',
      'promotions:read',
      'promotions:manage',
      'events:manage',
      'loyalty:read',
      'loyalty:manage',
      'meetings:read',
      'meetings:manage',
      'meetings:memory:manage',
      'meetings:settings:manage',
      'meetings:transcript:read',
      'meetings:summary:read',
      'meetings:recording:read',
      'meetings:share',
      'meetings:export',
      'meetings:delete',
      'meetings:restore',
      'meetings:anonymize',
      'meetings:privacy:manage',
      'ai:home:read',
      'ai:home:configure',
      'ai:brief:read',
      'ai:brief:generate',
      'ai:brain:query',
      'ai:search:query',
      'ai:search:global',
      'ai:premeeting:read',
      'ai:postmeeting:generate',
      'ai:postmeeting:validate',
      'ai:coach:use',
      'ai:memory:read',
      'ai:memory:manage',
      'ai:automations:manage',
      'ai:analytics:read',
      'ai:actions:read',
      'ai:actions:plan',
      'ai:actions:approve',
      'ai:actions:execute',
      'ai:actions:rollback',
      'ai:workflows:read',
      'ai:workflows:manage',
      'ai:communications:draft',
      'ai:calendar:manage',
      'ai:crm:suggest',
      'ai:crm:autopilot',
      'ai:documents:generate',
      'ai:rag:query',
      'ai:knowledge:index',
      'ai:executive:copilot:read',
      'ai:workflows:schedule',
      'ai:quality:read',
      'ai:quality:write',
      'ai:security:scan',
      'ai:business:analytics:read',
      'ai:insight:manage',
    ],
  },
  {
    key: 'staff',
    name: 'Staff',
    isSystem: true,
    permissions: ['customers:read', 'customers:create', 'customers:update', 'products:read', 'modules:read'],
  },
];
const DEFAULT_ROLE_VERSION = 22;

function hasPermission(role, permission) {
  return Array.isArray(role?.permissions) && role.permissions.includes(permission);
}

function canAccessCompany({ isOwner = false, role, permission }) {
  return Boolean(isOwner || hasPermission(role, permission));
}

function canAssignRole({ isOwner = false, actorRole, targetRole }) {
  if (!targetRole || targetRole.key === 'owner') return false;
  if (isOwner) return true;

  const actorPermissions = new Set(actorRole?.permissions || []);
  return (targetRole.permissions || []).every((permission) => actorPermissions.has(permission));
}

function validateRolePermissions(inputPermissions, availablePermissions = PERMISSIONS) {
  if (!Array.isArray(inputPermissions)) {
    throw new Error('Les permissions doivent être une liste.');
  }

  const availableKeys = new Set(availablePermissions.map((permission) => permission.key));
  const requested = [...new Set(inputPermissions.map((key) => String(key || '').trim()).filter(Boolean))];
  const unknown = requested.filter((key) => !availableKeys.has(key));

  if (unknown.length) {
    throw new Error(`Permissions inconnues : ${unknown.join(', ')}`);
  }

  return requested;
}

async function syncPermissionCatalog() {
  await Permission.bulkWrite(
    PERMISSIONS.map((permission) => ({
      updateOne: {
        filter: { key: permission.key },
        update: { $setOnInsert: permission },
        upsert: true,
      },
    }))
  );
}

async function ensureCompanyDefaultRoles(companyId) {
  await Role.bulkWrite(
    DEFAULT_ROLES.map((role) => ({
      updateOne: {
        filter: { companyId, key: role.key, isSystem: true },
        update: {
          $set: { name: role.name, permissions: role.permissions, defaultVersion: DEFAULT_ROLE_VERSION },
          $setOnInsert: { companyId, key: role.key, isSystem: true },
        },
        upsert: true,
      },
    }))
  );
}

async function resolveCompanyAccess({ firebaseUid, companyId, permission, anyEmployee = false }) {
  const user = await User.findOne({ firebaseUid }).select('_id name email');
  if (!user) return { error: { status: 401, message: 'Utilisateur authentifié introuvable.' } };

  const company = await Company.findById(companyId)
    .select('_id ownerId name email categoryId categoryIds businessTypeId platformConfig enabledModules paymentAccounts setupStatus profileValidatedAt archive bookingSettings timezone services');
  if (!company) return { error: { status: 404, message: 'Entreprise introuvable.' } };
  if (company.archive?.archivedAt) return { error: { status: 403, message: 'Cette entreprise est archivée.' } };

  const isOwner = String(company.ownerId) === String(user._id);
  if (isOwner) return { user, company, role: null, employee: null, isOwner: true };

  const employee = await Employee.findOne({
    companyId: company._id,
    userId: user._id,
    status: 'active',
  }).populate('roleId', 'key name permissions');
  const role = employee?.roleId || null;

  if (!employee || (!anyEmployee && !canAccessCompany({ role, permission }))) {
    return { error: { status: 403, message: 'Permission insuffisante pour cette entreprise.' } };
  }

  return { user, company, role, employee, isOwner: false };
}

module.exports = {
  DEFAULT_ROLES,
  DEFAULT_ROLE_VERSION,
  PERMISSIONS,
  canAccessCompany,
  canAssignRole,
  ensureCompanyDefaultRoles,
  hasPermission,
  resolveCompanyAccess,
  syncPermissionCatalog,
  validateRolePermissions,
};