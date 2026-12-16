import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import GoonSwitch from '../components/GoonSwitch';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import {
  createAdminBusinessType,
  getAdminAuditLogs,
  getAdminBusinesses,
  getAdminCatalog,
  getAdminLiveUsers,
  getAdminOverview,
  getAdminRestaurantPayments,
  getAdminStoreDownloads,
  getAdminUser,
  getAdminUsers,
  updateAdminBusinessModule,
  updateAdminBusinessType,
  updateAdminUserAccess,
} from '../services/api';

const COLORS = {
  background: '#F7F5F1',
  surface: '#FFFFFF',
  border: '#E8E1D7',
  text: '#17161D',
  textSoft: '#6F6A63',
  accent: '#7C3AED',
  danger: '#A83232',
  success: '#18794E',
};

const EMPTY_TYPE = { key: '', en: '', fr: '', icon: '🏢', moduleKeys: [], active: true, sortOrder: 100 };

function formatLiveAgo(value, isFrench) {
  if (!value) return '—';
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (Number.isNaN(minutes)) return '—';
  if (minutes < 1) return isFrench ? 'à l’instant' : 'just now';
  if (minutes < 60) return isFrench ? `il y a ${minutes} min` : `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return isFrench ? `il y a ${hours} h` : `${hours} h ago`;
}

function formatPaymentAmount(amountMinor, currency, locale) {
  const code = currency || 'XOF';
  try {
    const digits = new Intl.NumberFormat(locale, { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits;
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code }).format((amountMinor || 0) / (10 ** digits));
  } catch (_) {
    return `${((amountMinor || 0) / 100).toFixed(2)} ${code}`;
  }
}

export default function ProAdminCatalogScreen() {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const locale = isFrench ? 'fr-FR' : 'en-US';
  const [catalog, setCatalog] = useState({ businessTypes: [], businessModules: [] });
  const [auditLogs, setAuditLogs] = useState([]);
  const [restaurantPayments, setRestaurantPayments] = useState([]);
  const [paymentTotals, setPaymentTotals] = useState([]);
  const [paymentPagination, setPaymentPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [paymentMethodFilter, setPaymentMethodFilter] = useState('all');
  const [isLoadingPayments, setIsLoadingPayments] = useState(false);
  const [overview, setOverview] = useState({ totals: {}, companiesByType: [], revenueByCurrency: [] });
  const [businesses, setBusinesses] = useState([]);
  const [businessSearch, setBusinessSearch] = useState('');
  const [businessPagination, setBusinessPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [isLoadingBusinesses, setIsLoadingBusinesses] = useState(false);
  const [users, setUsers] = useState([]);
  const [userSearch, setUserSearch] = useState('');
  const [userAccessFilter, setUserAccessFilter] = useState('all');
  const [userPagination, setUserPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);
  const [storeDownloads, setStoreDownloads] = useState(null);
  const [isLoadingDownloads, setIsLoadingDownloads] = useState(false);
  const [liveData, setLiveData] = useState(null);
  const [isLoadingLive, setIsLoadingLive] = useState(false);
  const [liveError, setLiveError] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [userDetailLoading, setUserDetailLoading] = useState(false);
  const [userReason, setUserReason] = useState('');
  const [isSavingUser, setIsSavingUser] = useState(false);
  const [activeSection, setActiveSection] = useState('types');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingKey, setEditingKey] = useState(null);
  const [form, setForm] = useState(EMPTY_TYPE);

  const copy = isFrench
    ? {
        title: 'Administration GoOn', subtitle: 'Domaines métier, modules et historique plateforme.',
        overview: 'Vue globale', live: 'Connectés', downloads: 'Téléchargements', users: 'Utilisateurs', businesses: 'Entreprises', types: 'Domaines', modules: 'Modules', audit: 'Historique', payments: 'Paiements restaurant', addType: 'Nouveau domaine',
        liveTitle: 'Utilisateurs connectés', liveAuto: 'Actualisation auto : 15 s', liveUpdated: 'Mis à jour', liveNow: 'Connectés (5 min)', liveHour: 'Dernière heure', liveDay: '24 heures', liveWeek: '7 jours', liveMonth: '30 jours', liveTotal: 'Comptes', liveNewToday: 'Nouveaux aujourd’hui', liveListTitle: 'Personnes connectées', liveLanguages: 'Langues actives (30 j)', liveEmpty: 'Aucun utilisateur actif dans les 5 dernières minutes.', liveSuspended: 'Suspendu', liveNote: 'Un utilisateur est compté connecté quand son application a envoyé une requête dans les 5 dernières minutes.',
        downloadsTitle: 'Téléchargements de l’app', refresh: 'Actualiser', appStore: 'App Store', playStore: 'Play Store', totalDownloads: 'Téléchargements sur la période', installs: 'Installations', configured: 'Configuré',
        firstTime: 'Premiers téléchargements', redownloads: 'Retéléchargements', userInstalls: 'Installations utilisateurs', uninstalls: 'Désinstallations', period: 'Période',
        downloadsPerDay: 'Téléchargements par jour', installsPerDay: 'Installations par jour', maxPerDay: 'Max',
        statusOk: 'Connecté', pending: 'En attente', notConfigured: 'Non configuré', errorStatus: 'Erreur',
        storeConfigTitle: 'Configuration des identifiants', missingVars: 'Variables backend à définir :',
        appleSteps: [
          'Crée une clé dans App Store Connect > Utilisateurs et accès > Intégrations > API App Store Connect (rôle Admin).',
          'Copie l’Issuer ID, le Key ID et le contenu du fichier .p8.',
          'Ajoute APP_STORE_ISSUER_ID, APP_STORE_KEY_ID et APP_STORE_PRIVATE_KEY dans le backend.',
          'Redémarre le backend, puis actualise. Les premiers rapports Apple arrivent sous 24 à 48 h.',
        ],
        googleSteps: [
          'Crée une clé de compte de service dans Google Cloud (API Cloud Storage activée).',
          'Dans Play Console > Utilisateurs et permissions, invite l’e-mail du compte de service avec « Afficher les informations sur l’application et télécharger les rapports en masse ».',
          'Ajoute GOOGLE_PLAY_SERVICE_ACCOUNT_JSON et GOOGLE_PLAY_REPORTS_BUCKET dans le backend.',
          'Vérifie GOOGLE_PLAY_PACKAGE_NAME. Les rapports Google Play sont mensuels.',
        ],
        companies: 'Entreprises', customers: 'Clients', appointments: 'Rendez-vous',
        orders: 'Commandes', products: 'Produits / plats', messages: 'Messages', notifications: 'Notifications',
        activeSubscriptions: 'Abonnements actifs', rewardsAccounts: 'Comptes Rewards', rewardsPoints: 'Points Rewards disponibles',
        capturedPayments: 'Encaissements', pendingReports: 'Signalements en attente', unverifiedCompanies: 'Entreprises à vérifier',
        supportWaiting: 'Tickets en attente', supportUrgent: 'Tickets urgents', newUsers30Days: 'Nouveaux comptes (30 j)', newCompanies30Days: 'Nouvelles entreprises (30 j)',
        todoTitle: 'À traiter', revenueTitle: 'Encaissements par devise', noRevenue: 'Aucun encaissement enregistré.', growthTitle: 'Croissance sur 30 jours', activityTitle: 'Activité de l’application',
        userSearch: 'Rechercher un nom ou un e-mail', filterAll: 'Tous', filterActive: 'Actifs', filterSuspended: 'Suspendus',
        accountActive: 'Actif', accountSuspended: 'Suspendu', businessCount: 'entreprises',
        userDetails: 'Compte utilisateur', suspend: 'Suspendre le compte', reactivate: 'Réactiver le compte',
        reasonLabel: 'Motif (8 caractères minimum)', reasonTooShort: 'Indique un motif de 8 caractères minimum.',
        suspendConfirmTitle: 'Suspendre ce compte ?', suspendConfirmBody: 'Ce compte ne pourra plus utiliser GoOn.', reactivateConfirmTitle: 'Réactiver ce compte ?', reactivateConfirmBody: 'Ce compte pourra de nouveau utiliser GoOn.',
        userLoadError: 'Impossible de charger les utilisateurs.', userUpdated: 'Compte mis à jour.', currentAdmin: 'Compte administrateur actuel',
        linkedBusinesses: 'Entreprises liées', appointmentsStat: 'Rendez-vous', messagesStat: 'Messages', notificationsStat: 'Notifications',
        sent: 'envoyés', received: 'reçus', unread: 'non lues',
        edit: 'Modifier', create: 'Créer le domaine', save: 'Enregistrer',
        key: 'Clé stable (ex. clinique)', en: 'Nom en anglais', fr: 'Nom en français',
        icon: 'Icône', defaults: 'Modules par défaut', enabled: 'Actif', inactive: 'Désactivé',
        active: 'Actif', empty: 'Aucun élément.', loading: 'Chargement du catalogue…',
        cancel: 'Annuler', loadError: 'Impossible de charger le catalogue.',
        saved: 'Modifications enregistrées.', moduleError: 'Impossible de modifier ce module.',
        created: 'Domaine créé.', fields: 'Champs modifiés', actor: 'Administrateur',
        searchBusiness: 'Rechercher une entreprise', loadMore: 'Charger plus', owner: 'Propriétaire',
        paymentCount: 'Règlements', paymentOrder: 'Commande', paymentCompany: 'Restaurant', paymentMethod: 'Mode', paymentReference: 'Référence',
        paymentMethodFilter: 'Filtrer par mode', allPaymentMethods: 'Tous', cash: 'Espèces', bank_transfer: 'Virement', mobile_money_manual: 'Mobile money', card_manual: 'Carte (manuel)', other: 'Autre',
        actions: {
          'business_type.create': 'Domaine créé', 'business_type.update': 'Domaine modifié',
          'business_module.update': 'Module modifié',
        },
      }
    : {
        title: 'GoOn administration', subtitle: 'Business types, modules and platform history.',
        overview: 'Overview', live: 'Online', downloads: 'Downloads', users: 'Users', businesses: 'Businesses', types: 'Business types', modules: 'Modules', audit: 'History', payments: 'Restaurant payments', addType: 'New business type',
        liveTitle: 'Online users', liveAuto: 'Auto refresh: 15 s', liveUpdated: 'Updated', liveNow: 'Online (5 min)', liveHour: 'Last hour', liveDay: '24 hours', liveWeek: '7 days', liveMonth: '30 days', liveTotal: 'Accounts', liveNewToday: 'New today', liveListTitle: 'People online', liveLanguages: 'Active languages (30d)', liveEmpty: 'No user was active in the last 5 minutes.', liveSuspended: 'Suspended', liveNote: 'A user counts as online when their app sent a request in the last 5 minutes.',
        downloadsTitle: 'App downloads', refresh: 'Refresh', appStore: 'App Store', playStore: 'Play Store', totalDownloads: 'Downloads in period', installs: 'Installs', configured: 'Configured',
        firstTime: 'First-time downloads', redownloads: 'Redownloads', userInstalls: 'User installs', uninstalls: 'Uninstalls', period: 'Period',
        downloadsPerDay: 'Downloads per day', installsPerDay: 'Installs per day', maxPerDay: 'Max',
        statusOk: 'Connected', pending: 'Pending', notConfigured: 'Not configured', errorStatus: 'Error',
        storeConfigTitle: 'Credential setup', missingVars: 'Backend variables to set:',
        appleSteps: [
          'Create a key in App Store Connect > Users and Access > Integrations > App Store Connect API (Admin role).',
          'Copy the Issuer ID, the Key ID and the content of the .p8 file.',
          'Add APP_STORE_ISSUER_ID, APP_STORE_KEY_ID and APP_STORE_PRIVATE_KEY to the backend.',
          'Restart the backend, then refresh. First Apple reports arrive in 24 to 48 hours.',
        ],
        googleSteps: [
          'Create a service account key in Google Cloud (Cloud Storage API enabled).',
          'In Play Console > Users and permissions, invite the service account email with “View app information and download bulk reports”.',
          'Add GOOGLE_PLAY_SERVICE_ACCOUNT_JSON and GOOGLE_PLAY_REPORTS_BUCKET to the backend.',
          'Check GOOGLE_PLAY_PACKAGE_NAME. Google Play reports are monthly.',
        ],
        companies: 'Businesses', customers: 'Customers', appointments: 'Bookings',
        orders: 'Orders', products: 'Products / dishes', messages: 'Messages', notifications: 'Notifications',
        activeSubscriptions: 'Active subscriptions', rewardsAccounts: 'Rewards accounts', rewardsPoints: 'Available Rewards points',
        capturedPayments: 'Payments', pendingReports: 'Pending reports', unverifiedCompanies: 'Businesses to verify',
        supportWaiting: 'Waiting tickets', supportUrgent: 'Urgent tickets', newUsers30Days: 'New accounts (30d)', newCompanies30Days: 'New businesses (30d)',
        todoTitle: 'To handle', revenueTitle: 'Payments by currency', noRevenue: 'No payment recorded.', growthTitle: '30-day growth', activityTitle: 'App activity',
        userSearch: 'Search a name or email', filterAll: 'All', filterActive: 'Active', filterSuspended: 'Suspended',
        accountActive: 'Active', accountSuspended: 'Suspended', businessCount: 'businesses',
        userDetails: 'User account', suspend: 'Suspend account', reactivate: 'Reactivate account',
        reasonLabel: 'Reason (at least 8 characters)', reasonTooShort: 'Enter a reason of at least 8 characters.',
        suspendConfirmTitle: 'Suspend this account?', suspendConfirmBody: 'This account will no longer be able to use GoOn.', reactivateConfirmTitle: 'Reactivate this account?', reactivateConfirmBody: 'This account will be able to use GoOn again.',
        userLoadError: 'Unable to load users.', userUpdated: 'Account updated.', currentAdmin: 'Current administrator account',
        linkedBusinesses: 'Linked businesses', appointmentsStat: 'Appointments', messagesStat: 'Messages', notificationsStat: 'Notifications',
        sent: 'sent', received: 'received', unread: 'unread',
        edit: 'Edit', create: 'Create business type', save: 'Save',
        key: 'Stable key (e.g. clinic)', en: 'English name', fr: 'French name',
        icon: 'Icon', defaults: 'Default modules', enabled: 'Active', inactive: 'Disabled',
        active: 'Active', empty: 'Nothing here yet.', loading: 'Loading catalog…',
        cancel: 'Cancel', loadError: 'Unable to load catalog.',
        saved: 'Changes saved.', moduleError: 'Unable to update module.',
        created: 'Business type created.', fields: 'Changed fields', actor: 'Administrator',
        searchBusiness: 'Search business', loadMore: 'Load more', owner: 'Owner',
        paymentCount: 'Payments', paymentOrder: 'Order', paymentCompany: 'Restaurant', paymentMethod: 'Method', paymentReference: 'Reference',
        paymentMethodFilter: 'Filter by method', allPaymentMethods: 'All', cash: 'Cash', bank_transfer: 'Bank transfer', mobile_money_manual: 'Mobile money', card_manual: 'Card (manual)', other: 'Other',
        actions: {
          'business_type.create': 'Business type created', 'business_type.update': 'Business type updated',
          'business_module.update': 'Module updated',
        },
      };

  const loadCatalog = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const [nextCatalog, logs, nextOverview] = await Promise.all([
        getAdminCatalog(),
        getAdminAuditLogs({ page: 1, limit: 30 }),
        getAdminOverview(),
      ]);
      setCatalog(nextCatalog);
      setAuditLogs(logs?.data || []);
      setOverview({ totals: {}, companiesByType: [], revenueByCurrency: [], ...nextOverview });
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || copy.loadError);
    } finally {
      setIsLoading(false);
    }
  }, [copy.loadError]);

  const loadBusinesses = useCallback(async (page = 1, append = false) => {
    setIsLoadingBusinesses(true);
    setError('');
    try {
      const result = await getAdminBusinesses({ page, limit: 25, q: businessSearch });
      setBusinesses((current) => append ? [...current, ...(result.data || [])] : (result.data || []));
      setBusinessPagination(result.pagination || { page: 1, pages: 1, total: result.data?.length || 0 });
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || copy.loadError);
    } finally {
      setIsLoadingBusinesses(false);
    }
  }, [businessSearch, copy.loadError]);

  const loadRestaurantPayments = useCallback(async (page = 1, append = false) => {
    setIsLoadingPayments(true);
    setError('');
    try {
      const result = await getAdminRestaurantPayments({
        page,
        limit: 25,
        ...(paymentMethodFilter !== 'all' ? { method: paymentMethodFilter } : {}),
      });
      setRestaurantPayments((current) => append ? [...current, ...(result.data || [])] : (result.data || []));
      setPaymentTotals(result.totalsByCurrency || []);
      setPaymentPagination(result.pagination || { page: 1, pages: 1, total: result.data?.length || 0 });
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || copy.loadError);
    } finally {
      setIsLoadingPayments(false);
    }
  }, [copy.loadError, paymentMethodFilter]);

  const loadStoreDownloads = useCallback(async (refresh = false) => {
    setIsLoadingDownloads(true);
    setError('');
    try {
      const result = await getAdminStoreDownloads(refresh ? { refresh: '1' } : {});
      setStoreDownloads(result);
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || copy.loadError);
    } finally {
      setIsLoadingDownloads(false);
    }
  }, [copy.loadError]);

  const loadLive = useCallback(async (silent = false) => {
    if (!silent) setIsLoadingLive(true);
    setLiveError('');
    try {
      const result = await getAdminLiveUsers();
      setLiveData(result);
    } catch (loadError) {
      setLiveError(loadError?.response?.data?.error || loadError?.message || copy.loadError);
    } finally {
      setIsLoadingLive(false);
    }
  }, [copy.loadError]);

  const loadUsers = useCallback(async (page = 1, append = false) => {
    setIsLoadingUsers(true);
    setError('');
    try {
      const result = await getAdminUsers({
        page,
        limit: 25,
        ...(userSearch.trim() ? { q: userSearch.trim() } : {}),
        ...(userAccessFilter !== 'all' ? { status: userAccessFilter } : {}),
      });
      setUsers((current) => append ? [...current, ...(result.data || [])] : (result.data || []));
      setUserPagination(result.pagination || { page: 1, pages: 1, total: result.data?.length || 0 });
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || copy.userLoadError);
    } finally {
      setIsLoadingUsers(false);
    }
  }, [copy.userLoadError, userAccessFilter, userSearch]);

  useEffect(() => {
    if (activeSection !== 'businesses') return undefined;
    const timer = setTimeout(() => loadBusinesses(1), 300);
    return () => clearTimeout(timer);
  }, [activeSection, loadBusinesses]);

  useEffect(() => {
    if (activeSection !== 'downloads' || storeDownloads) return undefined;
    loadStoreDownloads(false);
    return undefined;
  }, [activeSection, loadStoreDownloads, storeDownloads]);

  useEffect(() => {
    if (activeSection !== 'live') return undefined;
    loadLive(false);
    const timer = setInterval(() => loadLive(true), 15000);
    return () => clearInterval(timer);
  }, [activeSection, loadLive]);

  useEffect(() => {
    if (activeSection !== 'users') return undefined;
    const timer = setTimeout(() => loadUsers(1), 300);
    return () => clearTimeout(timer);
  }, [activeSection, loadUsers]);

  useEffect(() => {
    if (activeSection !== 'payments') return undefined;
    loadRestaurantPayments(1);
    return undefined;
  }, [activeSection, loadRestaurantPayments]);

  useFocusEffect(useCallback(() => {
    loadCatalog();
  }, [loadCatalog]));

  const openEditor = (businessType = null) => {
    setEditingKey(businessType?.key || null);
    setForm(businessType
      ? {
          key: businessType.key,
          en: businessType.labels?.en || '',
          fr: businessType.labels?.fr || '',
          icon: businessType.icon || '🏢',
          moduleKeys: businessType.moduleKeys || [],
          active: businessType.active !== false,
          sortOrder: businessType.sortOrder || 100,
        }
      : EMPTY_TYPE);
    setEditorVisible(true);
    setError('');
  };

  const saveBusinessType = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setError('');
    setNotice('');
    const payload = {
      key: form.key.trim().toLowerCase(),
      labels: { en: form.en.trim(), fr: form.fr.trim() },
      icon: form.icon.trim(),
      moduleKeys: form.moduleKeys,
      active: form.active,
      sortOrder: Number(form.sortOrder) || 100,
    };

    try {
      if (editingKey) {
        await updateAdminBusinessType(editingKey, payload);
        setNotice(copy.saved);
      } else {
        await createAdminBusinessType(payload);
        setNotice(copy.created);
      }
      setEditorVisible(false);
      await loadCatalog();
    } catch (saveError) {
      setError(saveError?.response?.data?.error || saveError?.message || copy.loadError);
    } finally {
      setIsSaving(false);
    }
  };

  const toggleModuleKey = (key, enabled) => {
    setForm((current) => ({
      ...current,
      moduleKeys: enabled
        ? [...new Set([...current.moduleKeys, key])]
        : current.moduleKeys.filter((moduleKey) => moduleKey !== key),
    }));
  };

  const toggleModuleActive = async (module) => {
    try {
      await updateAdminBusinessModule(module.key, !module.active);
      await loadCatalog();
      setNotice(copy.saved);
    } catch (toggleError) {
      setError(toggleError?.response?.data?.error || toggleError?.message || copy.moduleError);
    }
  };

  const openUser = async (user) => {
    setSelectedUser({ ...user, statistics: {}, businesses: [] });
    setUserReason('');
    setError('');
    setNotice('');
    setUserDetailLoading(true);
    try {
      const detail = await getAdminUser(user._id);
      setSelectedUser((current) => (current && String(current._id) === String(user._id) ? detail : current));
    } catch (detailError) {
      setError(detailError?.response?.data?.error || detailError?.message || copy.userLoadError);
    } finally {
      setUserDetailLoading(false);
    }
  };

  const changeUserAccess = () => {
    if (!selectedUser || isSavingUser) return;
    const nextStatus = selectedUser.adminAccessStatus === 'suspended' ? 'active' : 'suspended';
    const reason = userReason.trim();
    if (reason.length < 8) {
      setError(copy.reasonTooShort);
      return;
    }
    const apply = async () => {
      setIsSavingUser(true);
      setError('');
      setNotice('');
      try {
        const updated = await updateAdminUserAccess(selectedUser._id, { status: nextStatus, reason });
        setSelectedUser((current) => (current ? { ...current, ...updated } : current));
        setUserReason('');
        setNotice(copy.userUpdated);
        await Promise.all([loadUsers(1), loadCatalog()]);
      } catch (saveError) {
        setError(saveError?.response?.data?.error || saveError?.message || copy.userLoadError);
      } finally {
        setIsSavingUser(false);
      }
    };
    Alert.alert(
      nextStatus === 'suspended' ? copy.suspendConfirmTitle : copy.reactivateConfirmTitle,
      nextStatus === 'suspended' ? copy.suspendConfirmBody : copy.reactivateConfirmBody,
      [
        { text: copy.cancel, style: 'cancel' },
        { text: nextStatus === 'suspended' ? copy.suspend : copy.reactivate, style: nextStatus === 'suspended' ? 'destructive' : 'default', onPress: apply },
      ],
    );
  };

  const renderBusinessType = ({ item }) => (
    <TouchableOpacity style={styles.itemRow} activeOpacity={0.85} onPress={() => openEditor(item)}>
      <View style={styles.itemIcon}><Text style={styles.itemIconText}>{item.icon}</Text></View>
      <View style={styles.itemCopy}>
        <Text style={styles.itemTitle}>{item.labels?.[activeLanguage] || item.labels?.en || item.key}</Text>
        <Text style={styles.itemMeta}>{item.key} · {(item.moduleKeys || []).length} {copy.modules.toLowerCase()}</Text>
      </View>
      <Text style={[styles.status, item.active ? styles.statusActive : styles.statusInactive]}>
        {item.active ? copy.active : copy.inactive}
      </Text>
    </TouchableOpacity>
  );

  const renderModule = ({ item }) => (
    <View style={styles.itemRow}>
      <View style={styles.itemIcon}><Text style={styles.itemIconText}>{item.icon}</Text></View>
      <View style={styles.itemCopy}>
        <Text style={styles.itemTitle}>{item.labels?.[activeLanguage] || item.labels?.en || item.key}</Text>
        <Text style={styles.itemMeta}>{item.key}{item.mandatory ? ' · required' : ''}</Text>
      </View>
      <GoonSwitch
        value={item.active}
        onValueChange={() => toggleModuleActive(item)}
        disabled={item.mandatory}
        trackColor={{ false: '#D6D1CA', true: '#BFA0F3' }}
        thumbColor={item.active ? COLORS.accent : '#FFFFFF'}
        accessibilityLabel={item.labels?.[activeLanguage] || item.key}
      />
    </View>
  );

  const renderAuditLog = ({ item }) => {
    const date = item.createdAt ? new Date(item.createdAt) : null;
    const dateLabel = date && !Number.isNaN(date.getTime())
      ? date.toLocaleString(isFrench ? 'fr-FR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' })
      : '';
    return (
      <View style={styles.auditRow}>
        <Text style={styles.itemTitle}>{copy.actions[item.action] || item.action}</Text>
        <Text style={styles.itemMeta}>{item.actorId?.name || item.actorId?.email || copy.actor} · {dateLabel}</Text>
        {!!item.changedFields?.length && <Text style={styles.auditFields}>{copy.fields}: {item.changedFields.join(', ')}</Text>}
      </View>
    );
  };

  const renderRestaurantPayment = ({ item }) => {
    const receivedAt = item.receivedAt ? new Date(item.receivedAt) : null;
    const dateLabel = receivedAt && !Number.isNaN(receivedAt.getTime())
      ? receivedAt.toLocaleString(isFrench ? 'fr-FR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' })
      : '';
    const order = item.salesOrderId || {};
    return (
      <View style={styles.paymentRow}>
        <View style={styles.paymentRowTop}>
          <Text style={styles.paymentAmount}>{formatPaymentAmount(item.amountMinor, item.currency, isFrench ? 'fr-FR' : 'en-US')}</Text>
          <Text style={styles.paymentMethod}>{copy[item.method] || item.method}</Text>
        </View>
        <Text style={styles.paymentCompany}>{item.companyId?.name || copy.paymentCompany}</Text>
        <Text style={styles.paymentMeta}>
          {copy.paymentOrder}: {order.orderNumber || '—'}
          {order.fulfillmentType === 'takeaway' ? ' · À emporter / Take away' : ''}
          {order.tableNumber ? ` · Table ${order.tableNumber}` : ''}
          {order.customer?.name ? ` · ${order.customer.name}` : ''}
        </Text>
        <Text style={styles.paymentMeta}>
          {copy.receivedAt}: {dateLabel}{item.reference ? ` · ${copy.paymentReference}: ${item.reference}` : ''}
        </Text>
        <Text style={styles.paymentActor}>{item.recordedBy?.name || item.recordedBy?.email || copy.actor}</Text>
      </View>
    );
  };

  const storeStatusLabel = (status) => (
    status === 'ok' ? copy.statusOk : status === 'pending' ? copy.pending : status === 'not_configured' ? copy.notConfigured : copy.errorStatus
  );

  const renderDailyChart = (platform, isApple) => {
    const days = Array.isArray(platform?.daily) ? platform.daily : [];
    if (!days.length) return null;
    const series = days.map((day) => ({
      date: day.date,
      value: Math.max(0, Number(isApple ? (day.downloads ?? ((day.firstTimeDownloads || 0) + (day.redownloads || 0))) : day.installs) || 0),
    }));
    const maxValue = Math.max(1, ...series.map((item) => item.value));
    const chartTitle = isApple ? copy.downloadsPerDay : copy.installsPerDay;
    return (
      <View style={styles.dailyChart}>
        <View style={styles.dailyChartHead}>
          <Text style={styles.dailyChartTitle}>{chartTitle}</Text>
          <Text style={styles.dailyChartMax}>{copy.maxPerDay} {maxValue.toLocaleString(locale)}</Text>
        </View>
        <View style={styles.dailyBars} accessible accessibilityLabel={`${chartTitle}: ${series.map((item) => `${item.date} ${item.value}`).join(', ')}`}>
          {series.map((item) => (
            <View key={item.date} style={styles.dailyBarSlot}>
              <View style={[styles.dailyBar, isApple ? styles.dailyBarApple : styles.dailyBarGoogle, item.value === 0 && styles.dailyBarZero, { height: Math.max(3, Math.round((item.value / maxValue) * 44)) }]} />
            </View>
          ))}
        </View>
        <View style={styles.dailyChartAxis}>
          <Text style={styles.dailyChartAxisLabel}>{series[0].date}</Text>
          <Text style={styles.dailyChartAxisLabel}>{series[series.length - 1].date}</Text>
        </View>
      </View>
    );
  };

  const renderStoreConfig = (title, platform, steps) => {
    const missing = platform?.missing || [];
    return (
      <View style={styles.configBox}>
        <Text style={styles.configTitle}>{title}</Text>
        <Text style={styles.configMeta}>
          {platform?.configured ? copy.configured : copy.notConfigured}
          {platform?.appId ? ` · App ID ${platform.appId}` : ''}
          {platform?.packageName ? ` · ${platform.packageName}` : ''}
        </Text>
        {missing.length ? (
          <>
            <Text style={styles.configMeta}>{copy.missingVars}</Text>
            {missing.map((name) => <Text key={name} style={styles.codeText}>{name}</Text>)}
          </>
        ) : null}
        {steps.map((step, index) => (
          <Text key={step} style={styles.stepText}>{index + 1}. {step}</Text>
        ))}
      </View>
    );
  };

  const renderUser = ({ item }) => {
    const suspended = item.adminAccessStatus === 'suspended';
    const joined = item.createdAt ? new Date(item.createdAt) : null;
    const joinedLabel = joined && !Number.isNaN(joined.getTime())
      ? joined.toLocaleDateString(isFrench ? 'fr-FR' : 'en-US', { dateStyle: 'medium' })
      : '';
    return (
      <TouchableOpacity style={styles.itemRow} activeOpacity={0.85} onPress={() => openUser(item)} accessibilityRole="button">
        <View style={styles.itemIcon}><Text style={styles.itemIconText}>{suspended ? '⛔' : '👤'}</Text></View>
        <View style={styles.itemCopy}>
          <Text style={styles.itemTitle} numberOfLines={1}>{item.name || item.email}</Text>
          <Text style={styles.itemMeta} numberOfLines={1}>{item.email}</Text>
          <Text style={styles.itemMeta} numberOfLines={1}>{item.businessCount || 0} {copy.businessCount}{joinedLabel ? ` · ${joinedLabel}` : ''}</Text>
        </View>
        <Text style={[styles.status, suspended ? styles.statusInactive : styles.statusActive]}>
          {suspended ? copy.accountSuspended : copy.accountActive}
        </Text>
      </TouchableOpacity>
    );
  };

  const renderBusiness = ({ item }) => {
    const typeKey = String(item.businessTypeId || item.categoryId || '');
    const businessType = catalog.businessTypes.find((type) => type.key === typeKey);
    return (
      <View style={styles.itemRow}>
        <View style={styles.itemIcon}><Text style={styles.itemIconText}>{businessType?.icon || '🏢'}</Text></View>
        <View style={styles.itemCopy}>
          <Text style={styles.itemTitle} numberOfLines={1}>{item.name}</Text>
          <Text style={styles.itemMeta} numberOfLines={1}>
            {businessType?.labels?.[activeLanguage] || businessType?.labels?.en || typeKey || (isFrench ? 'Sans domaine' : 'No type')}
            {' · '}{item.ownerId?.name || copy.owner}
          </Text>
        </View>
        <Text style={[styles.status, item.setupStatus === 'ready' ? styles.statusActive : styles.statusInactive]}>
          {item.setupStatus || (item.isVerified ? copy.active : copy.inactive)}
        </Text>
      </View>
    );
  };

  const liveStats = liveData?.stats || {};
  const liveUsers = Array.isArray(liveData?.onlineUsers) ? liveData.onlineUsers : [];
  const liveLanguages = Array.isArray(liveData?.languages) ? liveData.languages : [];
  const liveWindows = [
    { key: 'online', label: copy.liveNow, value: Number(liveStats.online || 0) },
    { key: 'hour', label: copy.liveHour, value: Number(liveStats.lastHour || 0) },
    { key: 'day', label: copy.liveDay, value: Number(liveStats.last24h || 0) },
    { key: 'week', label: copy.liveWeek, value: Number(liveStats.last7d || 0) },
    { key: 'month', label: copy.liveMonth, value: Number(liveStats.last30d || 0) },
  ];
  const liveUpdatedLabel = liveData?.generatedAt
    ? new Date(liveData.generatedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '';

  const sectionData = activeSection === 'users'
    ? users
    : activeSection === 'businesses'
      ? businesses
      : activeSection === 'types'
        ? catalog.businessTypes
        : activeSection === 'modules'
          ? catalog.businessModules
          : activeSection === 'payments'
            ? restaurantPayments
            : auditLogs;

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>SUPER ADMIN</Text>
        <Text style={styles.title}>{copy.title}</Text>
        <Text style={styles.subtitle}>{copy.subtitle}</Text>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.sectionTabs} contentContainerStyle={styles.sectionTabsContent}>
        {['overview', 'live', 'downloads', 'users', 'businesses', 'types', 'modules', 'payments', 'audit'].map((section) => (
          <TouchableOpacity key={section} style={[styles.sectionTab, activeSection === section && styles.sectionTabActive]} onPress={() => setActiveSection(section)}>
            <Text style={[styles.sectionTabText, activeSection === section && styles.sectionTabTextActive]}>{copy[section]}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {activeSection === 'types' && (
        <TouchableOpacity style={styles.addButton} onPress={() => openEditor()}>
          <Text style={styles.addButtonText}>＋ {copy.addType}</Text>
        </TouchableOpacity>
      )}

      {!!notice && <Text style={styles.notice}>{notice}</Text>}
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}

      {activeSection === 'live' && (
        <ScrollView contentContainerStyle={styles.overviewContent}>
          <View style={styles.downloadsHeaderRow}>
            <Text style={styles.permissionsHeading}>{copy.liveTitle}</Text>
            <TouchableOpacity style={styles.refreshButton} onPress={() => loadLive(false)} disabled={isLoadingLive} accessibilityRole="button">
              <Text style={styles.refreshButtonText}>{isLoadingLive ? '…' : copy.refresh}</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.liveAuto}>{copy.liveAuto}{liveUpdatedLabel ? ` · ${copy.liveUpdated} ${liveUpdatedLabel}` : ''}</Text>
          {!!liveError && <Text accessibilityRole="alert" style={styles.error}>{liveError}</Text>}
          {isLoadingLive && !liveData ? (
            <ActivityIndicator color={COLORS.accent} style={styles.loader} />
          ) : liveData ? (
            <>
              <View style={styles.statGrid}>
                {liveWindows.map((item) => (
                  <View key={item.key} style={styles.statItem}>
                    <Text style={styles.statValue}>{item.value.toLocaleString(locale)}</Text>
                    <Text style={styles.statLabel}>{item.label}</Text>
                  </View>
                ))}
                <View style={styles.statItem}>
                  <Text style={styles.statValue}>{Number(liveStats.totalUsers || 0).toLocaleString(locale)}</Text>
                  <Text style={styles.statLabel}>{copy.liveTotal}</Text>
                </View>
                <View style={styles.statItem}>
                  <Text style={styles.statValue}>{Number(liveStats.newToday || 0).toLocaleString(locale)}</Text>
                  <Text style={styles.statLabel}>{copy.liveNewToday}</Text>
                </View>
              </View>
              <Text style={styles.permissionsHeading}>{copy.liveListTitle}</Text>
              {liveUsers.length ? liveUsers.map((user) => (
                <View key={String(user._id)} style={styles.liveUserRow}>
                  <View style={styles.liveUserIcon}><Text style={styles.liveUserInitial}>{(user.name || user.email || '?').slice(0, 1).toUpperCase()}</Text></View>
                  <View style={styles.itemCopy}>
                    <Text style={styles.itemTitle} numberOfLines={1}>{user.name || user.email}</Text>
                    <Text style={styles.itemMeta} numberOfLines={1}>{user.email}</Text>
                    <Text style={styles.itemMeta}>{user.language ? String(user.language).toUpperCase() : '—'}{user.adminAccessStatus === 'suspended' ? ` · ${copy.liveSuspended}` : ''}</Text>
                  </View>
                  <Text style={styles.liveUserTime}>{formatLiveAgo(user.lastActiveAt, isFrench)}</Text>
                </View>
              )) : <Text style={styles.empty}>{copy.liveEmpty}</Text>}
              {!!liveLanguages.length && (
                <>
                  <Text style={styles.permissionsHeading}>{copy.liveLanguages}</Text>
                  <View style={styles.paymentTotalsRow}>
                    {liveLanguages.map((item) => (
                      <View key={item.language} style={styles.liveLanguageChip}>
                        <Text style={styles.liveLanguageText}>{String(item.language || 'inconnu').toUpperCase()} · {Number(item.count || 0).toLocaleString(locale)}</Text>
                      </View>
                    ))}
                  </View>
                </>
              )}
              <Text style={styles.liveNote}>{copy.liveNote}</Text>
            </>
          ) : null}
        </ScrollView>
      )}

      {activeSection === 'downloads' && (
        <ScrollView contentContainerStyle={styles.overviewContent}>
          <View style={styles.downloadsHeaderRow}>
            <Text style={styles.permissionsHeading}>{copy.downloadsTitle}</Text>
            <TouchableOpacity
              style={styles.refreshButton}
              onPress={() => loadStoreDownloads(true)}
              disabled={isLoadingDownloads}
              accessibilityRole="button"
            >
              <Text style={styles.refreshButtonText}>{isLoadingDownloads ? '…' : copy.refresh}</Text>
            </TouchableOpacity>
          </View>
          {isLoadingDownloads && !storeDownloads ? (
            <ActivityIndicator color={COLORS.accent} style={styles.loader} />
          ) : storeDownloads ? (
            <>
              <View style={styles.storeCard}>
                <View style={styles.storeHeader}>
                  <Text style={styles.storeName}>{copy.appStore}</Text>
                  <Text style={[styles.storeStatus, storeDownloads.apple?.status === 'ok' ? styles.statusActive : storeDownloads.apple?.status === 'pending' ? styles.storeStatusPending : styles.statusInactive]}>
                    {storeStatusLabel(storeDownloads.apple?.status)}
                  </Text>
                </View>
                {storeDownloads.apple?.status === 'ok' ? (
                  <>
                    <Text style={styles.storeValue}>{Number(storeDownloads.apple.totalDownloads || 0).toLocaleString(locale)}</Text>
                    <Text style={styles.storeMeta}>{copy.totalDownloads}</Text>
                    <Text style={styles.storeMeta}>{copy.firstTime}: {Number(storeDownloads.apple.firstTimeDownloads || 0).toLocaleString(locale)} · {copy.redownloads}: {Number(storeDownloads.apple.redownloads || 0).toLocaleString(locale)}</Text>
                    {!!storeDownloads.apple.periodStart && <Text style={styles.storeMeta}>{copy.period}: {storeDownloads.apple.periodStart} → {storeDownloads.apple.periodEnd}</Text>}
                    {renderDailyChart(storeDownloads.apple, true)}
                  </>
                ) : <Text style={styles.storeMeta}>{storeDownloads.apple?.message}</Text>}
              </View>
              <View style={styles.storeCard}>
                <View style={styles.storeHeader}>
                  <Text style={styles.storeName}>{copy.playStore}</Text>
                  <Text style={[styles.storeStatus, storeDownloads.google?.status === 'ok' ? styles.statusActive : storeDownloads.google?.status === 'pending' ? styles.storeStatusPending : styles.statusInactive]}>
                    {storeStatusLabel(storeDownloads.google?.status)}
                  </Text>
                </View>
                {storeDownloads.google?.status === 'ok' ? (
                  <>
                    <Text style={styles.storeValue}>{Number(storeDownloads.google.totalInstalls || 0).toLocaleString(locale)}</Text>
                    <Text style={styles.storeMeta}>{copy.installs}</Text>
                    <Text style={styles.storeMeta}>{copy.userInstalls}: {Number(storeDownloads.google.totalUserInstalls || 0).toLocaleString(locale)} · {copy.uninstalls}: {Number(storeDownloads.google.totalUninstalls || 0).toLocaleString(locale)}</Text>
                    {!!storeDownloads.google.periodStart && <Text style={styles.storeMeta}>{copy.period}: {storeDownloads.google.periodStart} → {storeDownloads.google.periodEnd}</Text>}
                    {renderDailyChart(storeDownloads.google, false)}
                  </>
                ) : <Text style={styles.storeMeta}>{storeDownloads.google?.message}</Text>}
              </View>
              <Text style={styles.permissionsHeading}>{copy.storeConfigTitle}</Text>
              {renderStoreConfig(copy.appStore, storeDownloads.apple, copy.appleSteps)}
              {renderStoreConfig(copy.playStore, storeDownloads.google, copy.googleSteps)}
            </>
          ) : null}
        </ScrollView>
      )}

      {activeSection === 'overview' && (
        <ScrollView contentContainerStyle={styles.overviewContent}>
          <Text style={styles.permissionsHeading}>{copy.todoTitle}</Text>
          <View style={styles.statGrid}>
            {[
              ['pendingReports', overview.totals?.pendingReports],
              ['unverifiedCompanies', overview.totals?.unverifiedCompanies],
              ['supportWaiting', overview.totals?.supportWaiting],
              ['supportUrgent', overview.totals?.supportUrgent],
            ].map(([label, value]) => (
              <View key={label} style={styles.statItem}>
                <Text style={styles.statValue}>{Number(value || 0).toLocaleString(locale)}</Text>
                <Text style={styles.statLabel}>{copy[label] || label}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.permissionsHeading}>{copy.activityTitle}</Text>
          <View style={styles.statGrid}>
            {[
              ['users', overview.totals?.users],
              ['companies', overview.totals?.companies],
              ['customers', overview.totals?.customers],
              ['appointments', overview.totals?.appointments],
              ['orders', overview.totals?.orders],
              ['products', overview.totals?.products],
              ['messages', overview.totals?.messages],
              ['notifications', overview.totals?.notifications],
              ['activeSubscriptions', overview.totals?.activeSubscriptions],
              ['capturedPayments', overview.totals?.capturedPayments],
              ['rewardsAccounts', overview.totals?.rewardsAccounts],
              ['rewardsPoints', overview.totals?.rewardsAvailablePoints],
            ].map(([label, value]) => (
              <View key={label} style={styles.statItem}>
                <Text style={styles.statValue}>{Number(value || 0).toLocaleString(locale)}</Text>
                <Text style={styles.statLabel}>{copy[label] || label}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.permissionsHeading}>{copy.revenueTitle}</Text>
          {overview.revenueByCurrency?.length ? (
            <View style={styles.paymentTotalsRow}>
              {overview.revenueByCurrency.map((total) => (
                <View key={total.currency} style={styles.paymentTotalChip}>
                  <Text style={styles.paymentTotalAmount}>{formatPaymentAmount(total.amountMinor, total.currency, locale)}</Text>
                  <Text style={styles.paymentTotalCount}>{total.count} {copy.capturedPayments.toLowerCase()}</Text>
                </View>
              ))}
            </View>
          ) : <Text style={styles.itemMeta}>{copy.noRevenue}</Text>}
          <Text style={styles.permissionsHeading}>{copy.growthTitle}</Text>
          <View style={styles.statGrid}>
            {[
              ['newUsers30Days', overview.totals?.newUsers30Days],
              ['newCompanies30Days', overview.totals?.newCompanies30Days],
              ['types', overview.totals?.activeBusinessTypes],
              ['modules', overview.totals?.activeModules],
            ].map(([label, value]) => (
              <View key={label} style={styles.statItem}>
                <Text style={styles.statValue}>{Number(value || 0).toLocaleString(locale)}</Text>
                <Text style={styles.statLabel}>{copy[label] || label}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.permissionsHeading}>{isFrench ? 'Entreprises par domaine' : 'Businesses by type'}</Text>
          {(overview.companiesByType || []).map((item) => (
            <View key={item.key} style={styles.typeStatRow}>
              <Text style={styles.typeStatIcon}>{item.icon}</Text>
              <Text style={styles.typeStatLabel}>{item.label}</Text>
              <Text style={styles.typeStatValue}>{item.count}</Text>
            </View>
          ))}
        </ScrollView>
      )}

      {activeSection === 'businesses' && (
        <TextInput
          value={businessSearch}
          onChangeText={setBusinessSearch}
          placeholder={copy.searchBusiness}
          placeholderTextColor="#8F8980"
          style={styles.searchInput}
        />
      )}

      {activeSection === 'users' && (
        <View>
          <TextInput
            value={userSearch}
            onChangeText={setUserSearch}
            placeholder={copy.userSearch}
            placeholderTextColor="#8F8980"
            style={styles.searchInput}
          />
          <View style={styles.paymentFilters}>
            {['all', 'active', 'suspended'].map((filter) => (
              <TouchableOpacity
                key={filter}
                accessibilityRole="button"
                accessibilityState={{ selected: userAccessFilter === filter }}
                onPress={() => setUserAccessFilter(filter)}
                style={[styles.paymentFilter, userAccessFilter === filter && styles.paymentFilterActive]}
              >
                <Text style={[styles.paymentFilterText, userAccessFilter === filter && styles.paymentFilterTextActive]}>
                  {filter === 'all' ? copy.filterAll : filter === 'active' ? copy.filterActive : copy.filterSuspended}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      {activeSection === 'payments' ? (
        <View>
          <Text style={styles.paymentFilterLabel}>{copy.paymentMethodFilter}</Text>
          <View style={styles.paymentFilters}>
            {['all', 'cash', 'mobile_money_manual', 'bank_transfer', 'card_manual', 'other'].map((method) => (
              <TouchableOpacity
                key={method}
                accessibilityRole="button"
                accessibilityState={{ selected: paymentMethodFilter === method }}
                onPress={() => setPaymentMethodFilter(method)}
                style={[styles.paymentFilter, paymentMethodFilter === method && styles.paymentFilterActive]}
              >
                <Text style={[styles.paymentFilterText, paymentMethodFilter === method && styles.paymentFilterTextActive]}>
                  {method === 'all' ? copy.allPaymentMethods : copy[method]}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={styles.paymentSummary}>
            <Text style={styles.paymentSummaryTitle}>{copy.paymentCount}: {paymentPagination.total}</Text>
            <View style={styles.paymentTotalsRow}>
              {paymentTotals.length ? paymentTotals.map((total) => (
                <View key={total.currency} style={styles.paymentTotalChip}>
                  <Text style={styles.paymentTotalAmount}>{formatPaymentAmount(total.amountMinor, total.currency, isFrench ? 'fr-FR' : 'en-US')}</Text>
                  <Text style={styles.paymentTotalCount}>{total.count} {copy.paymentCount.toLowerCase()}</Text>
                </View>
              )) : <Text style={styles.itemMeta}>{copy.empty}</Text>}
            </View>
          </View>
        </View>
      ) : null}

      {isLoading || (activeSection === 'payments' && isLoadingPayments && !restaurantPayments.length) || (activeSection === 'users' && isLoadingUsers && !users.length) ? (
        <ActivityIndicator size="large" color={COLORS.accent} style={styles.loader} />
      ) : !['overview', 'downloads', 'live'].includes(activeSection) && (
        <FlatList
          key={activeSection}
          data={sectionData}
          keyExtractor={(item) => String(item._id || item.key)}
          renderItem={activeSection === 'users' ? renderUser : activeSection === 'businesses' ? renderBusiness : activeSection === 'types' ? renderBusinessType : activeSection === 'modules' ? renderModule : activeSection === 'payments' ? renderRestaurantPayment : renderAuditLog}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          ListEmptyComponent={<Text style={styles.empty}>{copy.empty}</Text>}
          onEndReached={() => {
            if (activeSection === 'users' && !isLoadingUsers && userPagination.page < userPagination.pages) {
              loadUsers(userPagination.page + 1, true);
            }
            if (
              activeSection === 'businesses' &&
              !isLoadingBusinesses &&
              businessPagination.page < businessPagination.pages
            ) {
              loadBusinesses(businessPagination.page + 1, true);
            }
            if (activeSection === 'payments' && !isLoadingPayments && paymentPagination.page < paymentPagination.pages) {
              loadRestaurantPayments(paymentPagination.page + 1, true);
            }
          }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={(
            (activeSection === 'users' && isLoadingUsers) || (activeSection === 'businesses' && isLoadingBusinesses) || (activeSection === 'payments' && isLoadingPayments)
              ? <ActivityIndicator color={COLORS.accent} style={styles.footerLoader} />
              : null
          )}
        />
      )}

      <Modal visible={editorVisible} transparent animationType="slide" onRequestClose={() => setEditorVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{editingKey ? copy.edit : copy.create}</Text>
              <TouchableOpacity accessibilityRole="button" onPress={() => setEditorVisible(false)}><Text style={styles.closeText}>×</Text></TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              <TextInput style={styles.input} value={form.key} onChangeText={(key) => setForm((current) => ({ ...current, key }))} placeholder={copy.key} editable={!editingKey} autoCapitalize="none" maxLength={48} />
              <TextInput style={styles.input} value={form.en} onChangeText={(en) => setForm((current) => ({ ...current, en }))} placeholder={copy.en} maxLength={100} />
              <TextInput style={styles.input} value={form.fr} onChangeText={(fr) => setForm((current) => ({ ...current, fr }))} placeholder={copy.fr} maxLength={100} />
              <View style={styles.iconAndActive}>
                <TextInput style={[styles.input, styles.iconInput]} value={form.icon} onChangeText={(icon) => setForm((current) => ({ ...current, icon }))} placeholder={copy.icon} maxLength={12} />
                <View style={styles.activeToggle}>
                  <Text style={styles.itemMeta}>{copy.active}</Text>
                  <GoonSwitch value={form.active} onValueChange={(active) => setForm((current) => ({ ...current, active }))} />
                </View>
              </View>
              <Text style={styles.permissionsHeading}>{copy.defaults}</Text>
              {catalog.businessModules.map((module) => (
                <View key={module.key} style={styles.permissionRow}>
                  <Text style={styles.permissionLabel}>{module.icon} {module.labels?.[activeLanguage] || module.labels?.en || module.key}</Text>
                  <GoonSwitch
                    value={form.moduleKeys.includes(module.key)}
                    onValueChange={(enabled) => toggleModuleKey(module.key, enabled)}
                    disabled={!module.active}
                  />
                </View>
              ))}
              <TouchableOpacity style={[styles.saveButton, isSaving && styles.disabled]} onPress={saveBusinessType} disabled={isSaving}>
                <Text style={styles.saveButtonText}>{isSaving ? '…' : copy.save}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={!!selectedUser} transparent animationType="slide" onRequestClose={() => setSelectedUser(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{copy.userDetails}</Text>
              <TouchableOpacity accessibilityRole="button" onPress={() => setSelectedUser(null)}><Text style={styles.closeText}>×</Text></TouchableOpacity>
            </View>
            {selectedUser && (
              <ScrollView keyboardShouldPersistTaps="handled">
                <Text style={styles.detailName}>{selectedUser.name || selectedUser.email}</Text>
                <Text style={styles.itemMeta}>{selectedUser.email}</Text>
                <Text style={[styles.status, selectedUser.adminAccessStatus === 'suspended' ? styles.statusInactive : styles.statusActive, styles.detailStatus]}>
                  {selectedUser.adminAccessStatus === 'suspended' ? copy.accountSuspended : copy.accountActive}
                </Text>
                {userDetailLoading ? (
                  <ActivityIndicator color={COLORS.accent} style={styles.detailLoader} />
                ) : (
                  <>
                    {selectedUser.isCurrentAdmin ? <Text style={styles.detailNote}>{copy.currentAdmin}</Text> : null}
                    <View style={styles.detailStats}>
                      {[
                        [copy.linkedBusinesses, selectedUser.businesses?.length || 0, ''],
                        [copy.appointmentsStat, (selectedUser.statistics?.appointmentsSent || 0) + (selectedUser.statistics?.appointmentsReceived || 0), `${selectedUser.statistics?.appointmentsSent || 0} ${copy.sent} · ${selectedUser.statistics?.appointmentsReceived || 0} ${copy.received}`],
                        [copy.messagesStat, (selectedUser.statistics?.messagesSent || 0) + (selectedUser.statistics?.messagesReceived || 0), `${selectedUser.statistics?.messagesSent || 0} ${copy.sent} · ${selectedUser.statistics?.messagesReceived || 0} ${copy.received}`],
                        [copy.notificationsStat, selectedUser.statistics?.notificationsTotal || 0, `${selectedUser.statistics?.notificationsUnread || 0} ${copy.unread}`],
                      ].map(([label, value, note]) => (
                        <View key={label} style={styles.detailStat}>
                          <Text style={styles.statValue}>{Number(value || 0).toLocaleString(locale)}</Text>
                          <Text style={styles.statLabel}>{label}</Text>
                          {!!note && <Text style={styles.detailStatNote}>{note}</Text>}
                        </View>
                      ))}
                    </View>
                    {(selectedUser.businesses || []).length ? (
                      <>
                        <Text style={styles.permissionsHeading}>{copy.linkedBusinesses}</Text>
                        {selectedUser.businesses.map((business) => (
                          <View key={String(business._id)} style={styles.detailBusinessRow}>
                            <Text style={styles.detailBusinessName} numberOfLines={1}>{business.name}</Text>
                            <Text style={styles.detailBusinessRole}>{business.accessRole === 'Owner' ? copy.owner : business.accessRole || ''}</Text>
                          </View>
                        ))}
                      </>
                    ) : null}
                  </>
                )}
                {!!notice && <Text style={styles.notice}>{notice}</Text>}
                {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
                <Text style={styles.permissionsHeading}>{copy.reasonLabel}</Text>
                <TextInput
                  style={[styles.input, styles.reasonInput]}
                  value={userReason}
                  onChangeText={setUserReason}
                  placeholder={copy.reasonLabel}
                  placeholderTextColor="#8F8980"
                  maxLength={500}
                  multiline
                />
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={isSavingUser || userReason.trim().length < 8 || (selectedUser.isCurrentAdmin && selectedUser.adminAccessStatus !== 'suspended')}
                  onPress={changeUserAccess}
                  style={[
                    styles.saveButton,
                    selectedUser.adminAccessStatus !== 'suspended' && styles.suspendButton,
                    (isSavingUser || userReason.trim().length < 8 || (selectedUser.isCurrentAdmin && selectedUser.adminAccessStatus !== 'suspended')) && styles.disabled,
                  ]}
                >
                  <Text style={styles.saveButtonText}>
                    {isSavingUser ? '…' : selectedUser.adminAccessStatus === 'suspended' ? copy.reactivate : copy.suspend}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.closeModalButton} onPress={() => setSelectedUser(null)} accessibilityRole="button">
                  <Text style={styles.closeModalButtonText}>{copy.cancel}</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  header: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 13 },
  eyebrow: { color: COLORS.accent, fontSize: 10, fontWeight: '900', marginBottom: 5 },
  title: { color: COLORS.text, fontSize: 24, fontWeight: '900' },
  subtitle: { color: COLORS.textSoft, fontSize: 13, marginTop: 4 },
  sectionTabs: { flexGrow: 0 },
  sectionTabsContent: { flexDirection: 'row', paddingHorizontal: 18, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  sectionTab: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  sectionTabActive: { borderBottomColor: COLORS.accent },
  sectionTabText: { color: COLORS.textSoft, fontSize: 12, fontWeight: '700' },
  sectionTabTextActive: { color: COLORS.accent },
  addButton: { minHeight: 42, justifyContent: 'center', alignItems: 'center', marginHorizontal: 18, marginVertical: 12, backgroundColor: COLORS.accent, borderRadius: 9 },
  addButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  notice: { color: COLORS.success, fontSize: 12, marginHorizontal: 18, marginBottom: 8 },
  error: { color: COLORS.danger, fontSize: 12, marginHorizontal: 18, marginBottom: 8 },
  loader: { marginTop: 48 },
  listContent: { paddingHorizontal: 18, paddingBottom: 26 },
  itemRow: { minHeight: 68, flexDirection: 'row', alignItems: 'center', paddingVertical: 9 },
  itemIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#EEE7FA', marginRight: 11 },
  itemIconText: { fontSize: 19 },
  itemCopy: { flex: 1, minWidth: 0 },
  itemTitle: { color: COLORS.text, fontSize: 13, fontWeight: '800' },
  itemMeta: { color: COLORS.textSoft, fontSize: 11, marginTop: 3 },
  status: { fontSize: 10, fontWeight: '800' },
  statusActive: { color: COLORS.success },
  statusInactive: { color: COLORS.danger },
  separator: { height: 1, backgroundColor: COLORS.border },
  auditRow: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  paymentFilterLabel: { color: COLORS.textSoft, fontSize: 11, fontWeight: '700', marginHorizontal: 18, marginTop: 8, marginBottom: 6 },
  paymentFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginHorizontal: 18, marginBottom: 8 },
  paymentFilter: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  paymentFilterActive: { borderColor: COLORS.accent, backgroundColor: '#F1EAFE' },
  paymentFilterText: { color: COLORS.textSoft, fontSize: 11, fontWeight: '600' },
  paymentFilterTextActive: { color: COLORS.accent },
  paymentSummary: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 8 },
  paymentSummaryTitle: { color: COLORS.text, fontSize: 12, fontWeight: '800', marginBottom: 8 },
  paymentTotalsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  paymentTotalChip: { minWidth: 130, padding: 10, borderRadius: 9, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  paymentTotalAmount: { color: COLORS.success, fontSize: 13, fontWeight: '900' },
  paymentTotalCount: { color: COLORS.textSoft, fontSize: 10, marginTop: 3 },
  paymentRow: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  paymentRowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  paymentAmount: { color: COLORS.text, fontSize: 14, fontWeight: '900' },
  paymentMethod: { color: COLORS.success, fontSize: 10, fontWeight: '800' },
  paymentCompany: { color: COLORS.text, fontSize: 12, fontWeight: '700', marginTop: 5 },
  paymentMeta: { color: COLORS.textSoft, fontSize: 10, marginTop: 3 },
  paymentActor: { color: COLORS.accent, fontSize: 10, fontWeight: '700', marginTop: 4 },
  auditFields: { color: COLORS.accent, fontSize: 11, marginTop: 4 },
  empty: { color: COLORS.textSoft, textAlign: 'center', marginTop: 40 },
  overviewContent: { padding: 18, paddingBottom: 28 },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  statItem: { width: '48%', minHeight: 82, justifyContent: 'center', paddingHorizontal: 13, backgroundColor: COLORS.surface, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border },
  statValue: { color: COLORS.text, fontSize: 22, fontWeight: '900' },
  statLabel: { color: COLORS.textSoft, fontSize: 11, marginTop: 4 },
  typeStatRow: { minHeight: 42, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: COLORS.border },
  typeStatIcon: { fontSize: 16, width: 30 },
  typeStatLabel: { flex: 1, color: COLORS.text, fontSize: 12 },
  typeStatValue: { color: COLORS.text, fontSize: 12, fontWeight: '800' },
  searchInput: { height: 42, marginHorizontal: 18, marginBottom: 8, paddingHorizontal: 11, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, color: COLORS.text },
  footerLoader: { marginVertical: 14 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(20,18,30,0.42)' },
  modalSheet: { maxHeight: '90%', backgroundColor: COLORS.background, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 18, paddingTop: 17, paddingBottom: 24 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  modalTitle: { color: COLORS.text, fontSize: 18, fontWeight: '900' },
  closeText: { color: COLORS.textSoft, fontSize: 26 },
  input: { minHeight: 44, paddingHorizontal: 11, marginBottom: 9, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, backgroundColor: COLORS.surface, color: COLORS.text },
  iconAndActive: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconInput: { width: 85, textAlign: 'center' },
  activeToggle: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 8 },
  permissionsHeading: { color: COLORS.textSoft, fontSize: 10, fontWeight: '900', marginTop: 8, marginBottom: 6 },
  permissionRow: { minHeight: 45, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: COLORS.border },
  permissionLabel: { flex: 1, color: COLORS.text, fontSize: 12, paddingRight: 8 },
  saveButton: { minHeight: 46, justifyContent: 'center', alignItems: 'center', marginTop: 16, backgroundColor: COLORS.accent, borderRadius: 9 },
  disabled: { opacity: 0.55 },
  saveButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  downloadsHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  refreshButton: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 12, marginBottom: 8, borderRadius: 7, borderWidth: 1, borderColor: COLORS.accent, backgroundColor: '#F1EAFE' },
  refreshButtonText: { color: COLORS.accent, fontSize: 11, fontWeight: '800' },
  storeCard: { padding: 14, marginBottom: 10, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  storeHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  storeName: { color: COLORS.text, fontSize: 14, fontWeight: '900' },
  storeStatus: { fontSize: 10, fontWeight: '800' },
  storeStatusPending: { color: '#A45D20' },
  storeValue: { color: COLORS.text, fontSize: 28, fontWeight: '900', marginTop: 8 },
  storeMeta: { color: COLORS.textSoft, fontSize: 11, lineHeight: 16, marginTop: 3 },
  dailyChart: { marginTop: 10, padding: 10, borderRadius: 9, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  dailyChartHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 },
  dailyChartTitle: { color: COLORS.text, fontSize: 10, fontWeight: '800' },
  dailyChartMax: { color: COLORS.textSoft, fontSize: 9 },
  dailyBars: { height: 46, flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  dailyBarSlot: { flex: 1, height: 46, justifyContent: 'flex-end' },
  dailyBar: { width: '100%', borderRadius: 2 },
  dailyBarApple: { backgroundColor: '#3D8393' },
  dailyBarGoogle: { backgroundColor: '#3E9B65' },
  dailyBarZero: { opacity: 0.35 },
  dailyChartAxis: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  dailyChartAxisLabel: { color: COLORS.textSoft, fontSize: 8 },
  liveAuto: { color: COLORS.textSoft, fontSize: 10, marginBottom: 8 },
  liveUserRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  liveUserIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1EAFE' },
  liveUserInitial: { color: COLORS.accent, fontSize: 12, fontWeight: '900' },
  liveUserTime: { color: COLORS.textSoft, fontSize: 9, fontWeight: '700' },
  liveLanguageChip: { paddingHorizontal: 9, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  liveLanguageText: { color: COLORS.text, fontSize: 10, fontWeight: '700' },
  liveNote: { color: COLORS.textSoft, fontSize: 10, lineHeight: 15, marginTop: 12 },
  configBox: { padding: 12, marginBottom: 10, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  configTitle: { color: COLORS.text, fontSize: 13, fontWeight: '900', marginBottom: 4 },
  configMeta: { color: COLORS.textSoft, fontSize: 11, lineHeight: 16, marginTop: 4 },
  codeText: { color: COLORS.accent, fontSize: 11, fontWeight: '800', marginTop: 3 },
  stepText: { color: COLORS.textSoft, fontSize: 11, lineHeight: 16, marginTop: 5 },
  detailName: { color: COLORS.text, fontSize: 18, fontWeight: '900' },
  detailStatus: { marginTop: 6 },
  detailLoader: { marginVertical: 20 },
  detailNote: { color: COLORS.textSoft, fontSize: 11, marginTop: 8 },
  detailStats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  detailStat: { width: '48%', minHeight: 76, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  detailStatNote: { color: COLORS.textSoft, fontSize: 10, marginTop: 3 },
  detailBusinessRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  detailBusinessName: { flex: 1, color: COLORS.text, fontSize: 12, fontWeight: '700' },
  detailBusinessRole: { color: COLORS.textSoft, fontSize: 11 },
  reasonInput: { minHeight: 78, paddingTop: 10, textAlignVertical: 'top' },
  suspendButton: { backgroundColor: COLORS.danger },
  closeModalButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center', marginTop: 8, marginBottom: 8 },
  closeModalButtonText: { color: COLORS.textSoft, fontSize: 12, fontWeight: '700' },
});