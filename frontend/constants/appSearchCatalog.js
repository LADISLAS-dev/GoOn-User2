import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  CircleHelp,
  ClipboardList,
  CreditCard,
  Crown,
  FolderOpen,
  Gift,
  Heart,
  Home,
  LifeBuoy,
  Megaphone,
  MessageCircle,
  Package,
  Receipt,
  Share2,
  ShieldCheck,
  Shapes,
  SlidersHorizontal,
  Sparkles,
  SquareCheckBig,
  Store,
  Tag,
  Truck,
  User,
  Users,
  Video,
  Workflow,
} from 'lucide-react-native';

export const APP_SEARCH_GROUP_LABELS = {
  screens: { fr: 'Écrans et outils', en: 'Screens and tools' },
};

const both = ['client', 'pro'];

// Catalog of every screen and tool reachable from the app drawers.
// `buildTarget(ctx)` returns the navigation target for the current context.
export const APP_SEARCH_ENTRIES = [
  // ── Common screens ──────────────────────────────────────────────
  {
    id: 'home-client',
    Icon: Home,
    group: 'screens',
    label: { fr: 'Accueil', en: 'Home' },
    keywords: ['accueil', 'home', 'page principale', 'debut', 'start'],
    modes: ['client'],
    guest: true,
    buildTarget: () => ({ route: 'UserHome' }),
  },
  {
    id: 'home-pro',
    Icon: Home,
    group: 'screens',
    label: { fr: 'Accueil Pro', en: 'Pro home' },
    keywords: ['accueil', 'home', 'espace pro', 'pro workspace'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'ProHome' }),
  },
  {
    id: 'discover',
    Icon: Store,
    group: 'screens',
    label: { fr: 'Découvrir des boutiques', en: 'Discover businesses' },
    keywords: ['boutique', 'boutiques', 'shop', 'shops', 'decouvrir', 'discover', 'explorer', 'entreprise', 'entreprises', 'commerce', 'commerces', 'pres de moi', 'near me', 'restaurant', 'restaurants', 'beaute', 'beauty'],
    modes: both,
    guest: true,
    buildTarget: () => ({ route: 'BusinessDiscovery' }),
  },
  {
    id: 'categories',
    Icon: Shapes,
    group: 'screens',
    label: { fr: 'Toutes les catégories', en: 'All categories' },
    keywords: ['categories', 'category', 'domaines', 'secteurs', 'services'],
    modes: both,
    guest: true,
    buildTarget: (ctx) => ({
      route: 'AllCompanies',
      params: {
        categoryId: '',
        categoryName: ctx.isFrench ? 'Toutes les catégories' : 'All categories',
        categoryIcon: '🌐',
        categoryColor: ctx.accent,
      },
    }),
  },
  {
    id: 'marketplace',
    Icon: Tag,
    group: 'screens',
    label: { fr: 'Petites annonces', en: 'Classifieds' },
    keywords: ['annonce', 'annonces', 'marketplace', 'classifieds', 'emploi', 'job', 'jobs', 'immobilier', 'property', 'vehicule', 'vehicle', 'voiture', 'voitures', 'objets', 'items'],
    modes: both,
    guest: true,
    buildTarget: () => ({ route: 'MarketplaceBrowse' }),
  },
  {
    id: 'rewards',
    Icon: Gift,
    group: 'screens',
    label: { fr: 'GoOn Rewards', en: 'GoOn Rewards' },
    keywords: ['recompenses', 'rewards', 'points', 'cadeaux', 'cashback'],
    modes: both,
    guest: false,
    buildTarget: () => ({ route: 'GoOnRewards' }),
  },
  {
    id: 'premium',
    Icon: Crown,
    group: 'screens',
    label: { fr: 'GoOn Premium', en: 'GoOn Premium' },
    keywords: ['premium', 'abonnement', 'subscription', 'avantages', 'vip'],
    modes: both,
    guest: false,
    buildTarget: () => ({ route: 'GoOnPremium' }),
  },
  {
    id: 'notifications',
    Icon: Bell,
    group: 'screens',
    label: { fr: 'Notifications', en: 'Notifications' },
    keywords: ['notification', 'notifications', 'alertes', 'alerts', 'activite', 'activity'],
    modes: both,
    guest: true,
    buildTarget: () => ({ route: 'Notifications' }),
  },
  {
    id: 'profile',
    Icon: User,
    group: 'screens',
    label: { fr: 'Mon profil', en: 'My profile' },
    keywords: ['profil', 'profile', 'compte', 'account', 'avatar', 'photo'],
    modes: both,
    guest: true,
    buildTarget: () => ({ route: 'Profile' }),
  },
  {
    id: 'settings',
    Icon: SlidersHorizontal,
    group: 'screens',
    label: { fr: 'Paramètres', en: 'Settings' },
    keywords: ['parametres', 'settings', 'reglages', 'theme', 'langue', 'language', 'securite', 'security', 'compte'],
    modes: both,
    guest: true,
    buildTarget: () => ({ route: 'Settings' }),
  },
  {
    id: 'dashboard',
    Icon: BarChart3,
    group: 'screens',
    label: { fr: 'Tableau de bord', en: 'Dashboard' },
    keywords: ['tableau de bord', 'dashboard', 'statistiques', 'stats', 'analytics', 'revenus', 'ventes', 'performance'],
    modes: both,
    guest: false,
    buildTarget: () => ({ route: 'AnalyticsDashboard' }),
  },

  // ── Help ────────────────────────────────────────────────────────
  {
    id: 'support-center',
    Icon: LifeBuoy,
    group: 'screens',
    label: { fr: 'Centre d’aide', en: 'Help center' },
    keywords: ['aide', 'help', 'support', 'assistance', 'probleme', 'problem', 'plainte', 'reclamation', 'contact', 'conseiller'],
    modes: both,
    guest: true,
    buildTarget: (ctx) => ({
      route: 'SupportCenter',
      params: { audience: ctx.mode === 'pro' ? 'professional' : 'client' },
    }),
  },
  {
    id: 'faq',
    Icon: CircleHelp,
    group: 'screens',
    label: { fr: 'FAQ et guides', en: 'FAQ and guides' },
    keywords: ['faq', 'guides', 'guide', 'tutoriel', 'tutoriels', 'aide', 'help', 'questions'],
    modes: both,
    guest: true,
    buildTarget: () => ({ route: 'HelpCenter' }),
  },

  // ── Client space ────────────────────────────────────────────────
  {
    id: 'client-for-you',
    Icon: Sparkles,
    group: 'screens',
    label: { fr: 'Pour vous', en: 'For you' },
    keywords: ['pour vous', 'for you', 'recommandations', 'suggestions', 'decouverte'],
    modes: ['client'],
    guest: true,
    buildTarget: () => ({ route: 'ForYou' }),
  },
  {
    id: 'client-orders',
    Icon: ClipboardList,
    group: 'screens',
    label: { fr: 'Mes commandes', en: 'My orders' },
    keywords: ['commande', 'commandes', 'orders', 'achats', 'purchases', 'facture', 'factures'],
    modes: ['client'],
    guest: false,
    buildTarget: () => ({ route: 'MyOrders' }),
  },
  {
    id: 'client-cards',
    Icon: CreditCard,
    group: 'screens',
    label: { fr: 'Mes cartes', en: 'My cards' },
    keywords: ['carte', 'cartes', 'cards', 'paiement', 'payment', 'carte bancaire', 'moyens de paiement'],
    modes: ['client'],
    guest: false,
    buildTarget: () => ({ route: 'PaymentMethods' }),
  },
  {
    id: 'client-messages',
    Icon: MessageCircle,
    group: 'screens',
    label: { fr: 'Messages', en: 'Messages' },
    keywords: ['message', 'messages', 'chat', 'messagerie', 'conversation', 'discuter', 'parler', 'contact'],
    modes: ['client'],
    guest: false,
    buildTarget: (ctx) => ({
      route: 'MainTabs',
      params: {
        screen: 'Messages',
        ...(ctx.companyId ? { companyId: ctx.companyId, params: { companyId: ctx.companyId } } : {}),
      },
    }),
  },
  {
    id: 'client-bookings',
    Icon: CalendarDays,
    group: 'screens',
    label: { fr: 'Rendez-vous', en: 'Bookings' },
    keywords: ['rendez vous', 'bookings', 'appointments', 'reservation', 'reservations', 'reserver'],
    modes: ['client'],
    guest: false,
    buildTarget: (ctx) => ({
      route: 'MainTabs',
      params: {
        screen: 'Booking',
        ...(ctx.companyId ? { companyId: ctx.companyId, params: { companyId: ctx.companyId } } : {}),
      },
    }),
  },
  {
    id: 'client-personalize',
    Icon: SlidersHorizontal,
    group: 'screens',
    label: { fr: 'Personnaliser mon accueil', en: 'Personalize my home' },
    keywords: ['personnaliser', 'personnalisation', 'interets', 'centres d interet', 'preferences', 'accueil', 'onboarding'],
    modes: ['client'],
    guest: false,
    buildTarget: () => ({ route: 'GrowthOnboarding' }),
  },
  {
    id: 'client-referral',
    Icon: Share2,
    group: 'screens',
    label: { fr: 'Parrainage', en: 'Referrals' },
    keywords: ['parrainage', 'referral', 'referrals', 'inviter', 'amis', 'code'],
    modes: ['client'],
    guest: false,
    buildTarget: () => ({ route: 'Referral' }),
  },

  // ── Pro space ───────────────────────────────────────────────────
  {
    id: 'pro-company',
    Icon: Building2,
    group: 'screens',
    label: { fr: 'Ma boutique', en: 'My business' },
    keywords: ['entreprise', 'boutique', 'mon entreprise', 'ma boutique', 'profil entreprise', 'infos', 'modifier', 'company'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MyCompany' }),
  },
  {
    id: 'pro-modules',
    Icon: Shapes,
    group: 'screens',
    label: { fr: 'Modules de l’entreprise', en: 'Business modules' },
    keywords: ['modules', 'module', 'activer', 'desactiver', 'fonctionnalites', 'features'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'BusinessModules' }),
  },
  {
    id: 'pro-team',
    Icon: Users,
    group: 'screens',
    label: { fr: 'Équipe', en: 'Team' },
    keywords: ['equipe', 'team', 'membres', 'members', 'roles', 'staff', 'invitations', 'employes', 'employes'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'Team' } }),
  },
  {
    id: 'pro-video',
    Icon: Video,
    group: 'screens',
    label: { fr: 'Visio d’équipe', en: 'Team video call' },
    keywords: ['visio', 'video', 'appel video', 'video call', 'reunion', 'meeting', 'conference', 'call', 'equipe', 'team call'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'Team' } }),
  },
  {
    id: 'pro-customers',
    Icon: User,
    group: 'screens',
    label: { fr: 'Clients', en: 'Customers' },
    keywords: ['client', 'clients', 'customers', 'carnet', 'contacts'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'Customers' } }),
  },
  {
    id: 'pro-inventory',
    Icon: Package,
    group: 'screens',
    label: { fr: 'Inventaire', en: 'Inventory' },
    keywords: ['inventaire', 'inventory', 'stock', 'produit', 'produits', 'products', 'catalogue'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'Inventory' } }),
  },
  {
    id: 'pro-orders',
    Icon: ClipboardList,
    group: 'screens',
    label: { fr: 'Commandes clients', en: 'Sales orders' },
    keywords: ['commande', 'commandes', 'ventes', 'sales', 'orders', 'sales orders'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'SalesOrders' } }),
  },
  {
    id: 'pro-invoices',
    Icon: Receipt,
    group: 'screens',
    label: { fr: 'Factures', en: 'Invoices' },
    keywords: ['facture', 'factures', 'invoices', 'paiements'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'Invoices' } }),
  },
  {
    id: 'pro-procurement',
    Icon: Truck,
    group: 'screens',
    label: { fr: 'Approvisionnement', en: 'Procurement' },
    keywords: ['approvisionnement', 'achats', 'fournisseur', 'fournisseurs', 'procurement', 'commande fournisseur'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'Procurement' } }),
  },
  {
    id: 'pro-promotions',
    Icon: Megaphone,
    group: 'screens',
    label: { fr: 'Promotions', en: 'Promotions' },
    keywords: ['promotion', 'promotions', 'promo', 'promos', 'coupon', 'coupons', 'offres'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'Promotions' } }),
  },
  {
    id: 'pro-loyalty',
    Icon: Heart,
    group: 'screens',
    label: { fr: 'Fidélité', en: 'Loyalty' },
    keywords: ['fidelite', 'loyalty', 'recompense', 'recompenses', 'points'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'Loyalty' } }),
  },
  {
    id: 'pro-events',
    Icon: CalendarDays,
    group: 'screens',
    label: { fr: 'Événements', en: 'Events' },
    keywords: ['evenement', 'evenements', 'events', 'agenda', 'event'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'BusinessEvents' } }),
  },
  {
    id: 'pro-listings',
    Icon: Tag,
    group: 'screens',
    label: { fr: 'Annonces marketplace', en: 'Marketplace listings' },
    keywords: ['annonce', 'annonces', 'marketplace', 'listings', 'emploi', 'immobilier', 'vehicule'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'MarketplaceListings' } }),
  },
  {
    id: 'pro-bookings',
    Icon: CalendarDays,
    group: 'screens',
    label: { fr: 'Rendez-vous', en: 'Bookings' },
    keywords: ['rendez vous', 'bookings', 'appointments', 'reservation', 'reservations', 'planning'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'Booking' } }),
  },
  {
    id: 'pro-messages',
    Icon: MessageCircle,
    group: 'screens',
    label: { fr: 'Messages', en: 'Messages' },
    keywords: ['message', 'messages', 'chat', 'messagerie', 'conversation', 'clients', 'discuter'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'Messages' } }),
  },
  {
    id: 'pro-tasks',
    Icon: SquareCheckBig,
    group: 'screens',
    label: { fr: 'Tâches', en: 'Tasks' },
    keywords: ['tache', 'taches', 'tasks', 'todo', 'a faire', 'activites'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'Tasks' } }),
  },
  {
    id: 'pro-workflows',
    Icon: Workflow,
    group: 'screens',
    label: { fr: 'Workflows', en: 'Workflows' },
    keywords: ['workflow', 'workflows', 'automatisation', 'automatiser', 'automatisation'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'Workflows' } }),
  },
  {
    id: 'pro-documents',
    Icon: FolderOpen,
    group: 'screens',
    label: { fr: 'Documents', en: 'Documents' },
    keywords: ['document', 'documents', 'fichier', 'fichiers', 'contrat', 'contrats', 'devis', 'fichiers'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'Documents' } }),
  },
  {
    id: 'pro-audit',
    Icon: ShieldCheck,
    group: 'screens',
    label: { fr: 'Journal d’activité', en: 'Audit log' },
    keywords: ['audit', 'journal', 'historique', 'logs', 'activite', 'traçabilite'],
    modes: ['pro'],
    guest: false,
    buildTarget: () => ({ route: 'MainTabs', params: { screen: 'AuditLogs' } }),
  },
];

export function normalizeSearchText(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function matchAppSearchEntries(query, { mode = 'client' } = {}) {
  const normalizedQuery = normalizeSearchText(query);
  if (normalizedQuery.length < 2) return [];
  const tokens = normalizedQuery.split(' ').filter(Boolean);
  return APP_SEARCH_ENTRIES
    .filter((entry) => !entry.modes || entry.modes.includes(mode))
    .map((entry) => {
      const labelFr = normalizeSearchText(entry.label.fr);
      const labelEn = normalizeSearchText(entry.label.en);
      const label = labelFr === labelEn ? labelFr : `${labelFr} ${labelEn}`;
      const keywords = (entry.keywords || []).map(normalizeSearchText);
      const haystack = `${label} ${keywords.join(' ')}`;
      if (!tokens.every((token) => haystack.includes(token))) return null;
      let score = 0;
      if (labelFr === normalizedQuery || labelEn === normalizedQuery) score += 6;
      else if (labelFr.startsWith(normalizedQuery) || labelEn.startsWith(normalizedQuery)) score += 4;
      else if (label.includes(normalizedQuery)) score += 3;
      else score += 1;
      if (keywords.some((keyword) => keyword === normalizedQuery)) score += 3;
      return { entry, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || a.entry.label.fr.localeCompare(b.entry.label.fr))
    .slice(0, 12)
    .map((match) => match.entry);
}
