import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowUpRight, CalendarClock, CalendarDays, CheckSquare, CreditCard, FileText, Grid2X2, Package, Pencil, ShoppingBag, Sparkles, UsersRound } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { getAppointmentsByCompany, getBusinessTasks, getCompanyById, getProducts, getSalesOrders } from '../services/api';
import { getCategoryLabel } from '../utils/categoryLabels';
import { getCompanyCategoryVisual } from '../components/CompanyCategoryVisual';

const COLORS = {
  background: '#100D13', surface: '#19151D', surfaceRaised: '#211B2B', border: '#30283B',
  text: '#F6F2FA', muted: '#A9A1B3', accent: '#F47732', green: '#53D69A', amber: '#F5BD62',
  violetLight: '#C4B5FD',
};

function Metric({ label, value, detail, accent = COLORS.accent }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, { color: accent }]}>{value}</Text>
      <Text style={styles.metricDetail}>{detail}</Text>
    </View>
  );
}

function formatActivityDate(value, locale) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function ProBusinessDashboardScreen({ companyId, moduleConfigs = [], navigation }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const locale = isFrench ? 'fr-FR' : 'en-US';
  const [company, setCompany] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const [orders, setOrders] = useState([]);
  const [openTasks, setOpenTasks] = useState(0);
  const [productCount, setProductCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  const enabledModules = useMemo(() => new Set(
    (Array.isArray(moduleConfigs) ? moduleConfigs : [])
      .filter((module) => module.enabled !== false)
      .map((module) => module.key),
  ), [moduleConfigs]);
  const hasModule = (key) => enabledModules.has(key);
  const businessTypeKey = String(company?.businessTypeId || company?.categoryId || '').trim();
  const businessLabel = getCategoryLabel(businessTypeKey, activeLanguage);
  const categoryVisual = getCompanyCategoryVisual(businessTypeKey, [], businessLabel, company?.designPresetId);
  const copy = isFrench
    ? {
        eyebrow: `${businessLabel} · ESPACE PROFESSIONNEL`, greeting: 'Votre activité, en un coup d’œil.', today: 'AUJOURD’HUI',
        storefront: 'Voir ma vitrine', setup: 'Terminez votre vitrine', setupHint: 'Ajoutez vos informations et services pour accueillir vos clients.',
        bookingsToday: 'Rendez-vous du jour', bookingsTodayDetail: 'Planifiés aujourd’hui', requests: 'Demandes à traiter', requestsDetail: 'En attente de votre réponse',
        openOrders: 'Commandes ouvertes', ordersDetail: 'À traiter', openTasks: 'Tâches ouvertes', tasksDetail: 'À faire par votre équipe',
        services: 'Services actifs', servicesDetail: 'Dans votre vitrine', products: 'Produits actifs', productsDetail: 'Dans votre catalogue',
        activity: 'Activité', operations: 'Opérations', recent: 'Activité récente', empty: 'Aucune activité récente.',
        manageServices: 'Gérer les services', appointments: 'Rendez-vous', sales: 'Commandes', inventory: 'Stock et produits', tasks: 'Tâches', invoices: 'Factures',
        modules: 'Modules métier', payments: 'Paramétrer les paiements', edit: 'Modifier la vitrine', editInfo: 'Informations de l’entreprise', open: 'Ouvrir', loading: 'Actualisation…',
      }
    : {
        eyebrow: `${businessLabel} · BUSINESS WORKSPACE`, greeting: 'Your business, at a glance.', today: 'TODAY',
        storefront: 'View storefront', setup: 'Finish your storefront', setupHint: 'Add your business details and services to welcome customers.',
        bookingsToday: 'Today’s appointments', bookingsTodayDetail: 'Scheduled today', requests: 'Requests to review', requestsDetail: 'Waiting for your response',
        openOrders: 'Open orders', ordersDetail: 'To be processed', openTasks: 'Open tasks', tasksDetail: 'For your team to complete',
        services: 'Active services', servicesDetail: 'In your storefront', products: 'Active products', productsDetail: 'In your catalog',
        activity: 'Activity', operations: 'Operations', recent: 'Recent activity', empty: 'No recent activity.',
        manageServices: 'Manage services', appointments: 'Appointments', sales: 'Sales orders', inventory: 'Products & stock', tasks: 'Tasks', invoices: 'Invoices',
        modules: 'Business modules', payments: 'Set up payments', edit: 'Edit storefront', editInfo: 'Business information', open: 'Open', loading: 'Refreshing…',
      };

  const loadDashboard = useCallback(async () => {
    if (!companyId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const [companyResult, appointmentResult, orderResult, productResult, taskResult] = await Promise.allSettled([
      getCompanyById(companyId),
      hasModule('appointments') ? getAppointmentsByCompany(companyId) : Promise.resolve([]),
      hasModule('sales_orders') ? getSalesOrders(companyId, { page: 1, limit: 8 }) : Promise.resolve(null),
      hasModule('inventory') ? getProducts(companyId, { page: 1, limit: 1, status: 'active' }) : Promise.resolve(null),
      hasModule('tasks') ? getBusinessTasks(companyId, { page: 1, limit: 100 }) : Promise.resolve(null),
    ]);

    setCompany(companyResult.status === 'fulfilled' ? companyResult.value : null);
    setAppointments(appointmentResult.status === 'fulfilled' && Array.isArray(appointmentResult.value)
      ? [...appointmentResult.value].sort((a, b) => new Date(a.date || a.createdAt || 0) - new Date(b.date || b.createdAt || 0))
      : []);
    setOrders(orderResult.status === 'fulfilled' ? orderResult.value?.data || [] : []);
    setProductCount(productResult.status === 'fulfilled' ? productResult.value?.pagination?.total || 0 : 0);
    const taskPayload = taskResult.status === 'fulfilled' ? taskResult.value?.data : null;
    const tasks = Array.isArray(taskPayload) ? taskPayload : Array.isArray(taskPayload?.tasks) ? taskPayload.tasks : [];
    setOpenTasks(tasks.filter((task) => !['completed', 'cancelled'].includes(String(task.status || '').toLowerCase())).length);
    setIsLoading(false);
  }, [companyId, enabledModules]);

  useFocusEffect(useCallback(() => { loadDashboard(); }, [loadDashboard]));

  const now = new Date();
  const bookingsToday = appointments.filter((appointment) => {
    if (!appointment.date || ['cancelled', 'rejected'].includes(String(appointment.status).toLowerCase())) return false;
    const date = new Date(appointment.date);
    return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  });
  const pendingBookings = appointments.filter((appointment) => String(appointment.status || 'pending').toLowerCase() === 'pending').length;
  const openOrders = orders.filter((order) => ['draft', 'confirmed'].includes(String(order.status || '').toLowerCase())).length;
  const metrics = [];
  if (hasModule('appointments')) {
    metrics.push({ label: copy.bookingsToday, value: bookingsToday.length, detail: copy.bookingsTodayDetail, accent: COLORS.green });
    metrics.push({ label: copy.requests, value: pendingBookings, detail: copy.requestsDetail, accent: COLORS.amber });
  } else if (hasModule('sales_orders')) {
    metrics.push({ label: copy.openOrders, value: openOrders, detail: copy.ordersDetail, accent: COLORS.green });
  } else if (hasModule('tasks')) {
    metrics.push({ label: copy.openTasks, value: openTasks, detail: copy.tasksDetail, accent: COLORS.amber });
  }
  metrics.push(hasModule('inventory')
    ? { label: copy.products, value: productCount, detail: copy.productsDetail, accent: COLORS.accent }
    : { label: copy.services, value: company?.services?.length || 0, detail: copy.servicesDetail, accent: COLORS.accent });
  while (metrics.length < 3) metrics.push({ label: copy.services, value: company?.services?.length || 0, detail: copy.servicesDetail, accent: categoryVisual.accent });

  const goToStorefront = () => navigation.navigate('CompanyOverview', { companyId });
  const navigateToModule = (route) => navigation.getParent()?.navigate(route, { companyId });
  const operations = [
    { key: 'info', icon: Pencil, label: copy.editInfo, onPress: () => navigation.navigate('CompanyOverview', { companyId, editInfo: true }), color: categoryVisual.accent },
    { key: 'services', icon: Sparkles, label: copy.manageServices, onPress: goToStorefront, color: categoryVisual.accent },
    ...(hasModule('appointments') ? [{ key: 'appointments', icon: CalendarDays, label: copy.appointments, onPress: () => navigateToModule('Booking'), color: COLORS.green }] : []),
    ...(hasModule('appointments') ? [{ key: 'booking-settings', icon: CalendarClock, label: isFrench ? 'Horaires & réservations' : 'Hours & booking', onPress: () => navigation.navigate('ProBookingSettings', { companyId }), color: COLORS.violetLight }] : []),
    ...(hasModule('sales_orders') ? [{ key: 'sales', icon: ShoppingBag, label: copy.sales, onPress: () => navigateToModule('SalesOrders'), color: COLORS.amber }] : []),
    ...(hasModule('inventory') ? [{ key: 'inventory', icon: Package, label: copy.inventory, onPress: () => navigateToModule('Inventory'), color: COLORS.accent }] : []),
    ...(hasModule('tasks') ? [{ key: 'tasks', icon: CheckSquare, label: copy.tasks, onPress: () => navigateToModule('Tasks'), color: COLORS.green }] : []),
    ...(hasModule('invoices') ? [{ key: 'invoices', icon: FileText, label: copy.invoices, onPress: () => navigateToModule('Invoices'), color: COLORS.violetLight }] : []),
    { key: 'modules', icon: Grid2X2, label: copy.modules, onPress: () => navigation.navigate('BusinessModules', { companyId, returnScreen: 'BusinessDashboard' }), color: COLORS.violetLight },
    { key: 'payments', icon: CreditCard, label: copy.payments, onPress: () => navigation.navigate('CompanyPaymentSettings', { companyId }), color: COLORS.violetLight },
    { key: 'edit', icon: Pencil, label: copy.edit, onPress: goToStorefront, color: categoryVisual.accent },
  ];
  const activityItems = [
    ...appointments.map((item) => ({ ...item, activityType: 'appointment', activityDate: item.date || item.createdAt })),
    ...orders.map((item) => ({ ...item, activityType: 'order', activityDate: item.updatedAt || item.createdAt })),
  ].sort((a, b) => new Date(b.activityDate || 0) - new Date(a.activityDate || 0)).slice(0, 4);
  const statusLabel = (item) => String(item.status || '').toLowerCase() === 'pending'
    ? (isFrench ? 'À traiter' : 'To review')
    : (isFrench ? 'En cours' : 'In progress');
  const openActivityItem = (item) => {
    if (item.activityType === 'appointment') {
      navigation.navigate('AppointmentDetails', { id: item._id, appointmentId: item._id });
      return;
    }
    const parent = navigation.getParent?.();
    if (parent?.navigate) {
      parent.navigate('SalesOrders', {
        companyId,
        focusCompanyId: companyId,
        focusOrderId: String(item._id || ''),
        focusAt: Date.now(),
      });
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={isLoading} onRefresh={loadDashboard} tintColor={categoryVisual.accent} colors={[categoryVisual.accent]} />}
      >
        <View style={styles.topline}>
          <View style={[styles.brandMark, { backgroundColor: categoryVisual.accent }]}><Text style={styles.brandMarkText}>G</Text></View>
          <View style={styles.toplineCopy}>
            <Text style={[styles.eyebrow, { color: categoryVisual.accent }]} numberOfLines={1}>{copy.eyebrow}</Text>
            <Text style={styles.companyName} numberOfLines={1}>{company?.name || (isFrench ? 'Mon entreprise' : 'My business')}</Text>
          </View>
          <TouchableOpacity style={styles.profileButton} onPress={goToStorefront} accessibilityRole="button" accessibilityLabel={copy.edit}>
            <ArrowUpRight size={19} color={COLORS.text} />
          </TouchableOpacity>
        </View>

        <View style={styles.hero}>
          <View style={[styles.heroAccent, { backgroundColor: categoryVisual.accent }]} />
          <View style={styles.heroContent}>
            <Text style={styles.today}>{copy.today} · {now.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })}</Text>
            <Text style={styles.heroTitle}>{copy.greeting}</Text>
            <Text style={styles.heroDescription}>{company?.description || businessLabel}</Text>
            <TouchableOpacity style={[styles.heroButton, { backgroundColor: categoryVisual.accent }]} onPress={goToStorefront} accessibilityRole="button">
              <Text style={styles.heroButtonText}>{copy.storefront}</Text><ArrowUpRight size={16} color={COLORS.text} />
            </TouchableOpacity>
          </View>
          <View style={styles.heroTile}><Sparkles size={27} color={categoryVisual.accent} /></View>
          <Text style={styles.heroWatermark} numberOfLines={1}>{businessLabel.toUpperCase()}</Text>
        </View>

        {!company?.profileValidatedAt ? (
          <TouchableOpacity style={[styles.setupBanner, { borderColor: `${categoryVisual.accent}66` }]} onPress={goToStorefront} accessibilityRole="button">
            <View style={[styles.setupIcon, { backgroundColor: `${categoryVisual.accent}22` }]}><Sparkles size={17} color={categoryVisual.accent} /></View>
            <View style={styles.setupCopy}><Text style={styles.setupTitle}>{copy.setup}</Text><Text style={styles.setupDetail}>{copy.setupHint}</Text></View>
            <ArrowUpRight size={17} color={categoryVisual.accent} />
          </TouchableOpacity>
        ) : null}

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>{copy.activity}</Text>
          {isLoading ? <ActivityIndicator size="small" color={categoryVisual.accent} /> : null}
        </View>
        <View style={styles.metricsRow}>
          {metrics.slice(0, 3).map((metric, index) => <Metric key={`${metric.label}-${index}`} {...metric} />)}
        </View>

        <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>{copy.operations}</Text></View>
        <View style={styles.operationsGrid}>
          {operations.map((operation) => {
            const Icon = operation.icon;
            return (
              <TouchableOpacity key={operation.key} style={styles.operation} onPress={operation.onPress} accessibilityRole="button">
                <View style={[styles.operationIcon, { backgroundColor: `${operation.color}22` }]}><Icon size={18} color={operation.color} /></View>
                <Text style={styles.operationLabel} numberOfLines={2}>{operation.label}</Text>
                <ArrowUpRight size={15} color={COLORS.muted} />
              </TouchableOpacity>
            );
          })}
        </View>

        {activityItems.length ? (
          <>
            <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>{copy.recent}</Text></View>
            <View style={styles.activityPanel}>
              {activityItems.map((item, index) => (
                <TouchableOpacity
                  key={String(item._id || `${item.activityType}-${index}`)}
                  style={[styles.activityRow, index === activityItems.length - 1 && styles.activityRowLast]}
                  onPress={() => openActivityItem(item)}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.title || item.orderNumber || (item.activityType === 'appointment' ? copy.appointments : copy.sales)} · ${statusLabel(item)}`}
                >
                  <View style={[styles.activityIndicator, { backgroundColor: item.activityType === 'appointment' ? COLORS.green : COLORS.amber }]} />
                  <View style={styles.activityCopy}>
                    <Text style={styles.activityName} numberOfLines={1}>{item.title || item.orderNumber || item.message || (item.activityType === 'appointment' ? copy.appointments : copy.sales)}</Text>
                    <Text style={styles.activityDate}>{formatActivityDate(item.activityDate, locale)}</Text>
                  </View>
                  <Text style={styles.activityStatus}>{statusLabel(item)}</Text>
                  <ArrowUpRight size={15} color={COLORS.muted} />
                </TouchableOpacity>
              ))}
            </View>
          </>
        ) : null}
        <Text style={styles.footer}>{isFrench ? 'PROPULSÉ PAR GOON' : 'POWERED BY GOON'}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 18, paddingBottom: 36 },
  topline: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 20 },
  brandMark: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 13 },
  brandMarkText: { color: '#FFFFFF', fontSize: 24, fontWeight: '900' },
  toplineCopy: { flex: 1 },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  companyName: { color: COLORS.text, fontSize: 17, fontWeight: '800', marginTop: 3 },
  profileButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceRaised },
  hero: { minHeight: 208, overflow: 'hidden', justifyContent: 'center', padding: 20, borderRadius: 18, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  heroAccent: { position: 'absolute', top: 0, bottom: 0, left: 0, width: 4 },
  heroContent: { zIndex: 1, maxWidth: '78%' },
  today: { color: COLORS.muted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  heroTitle: { color: COLORS.text, fontSize: 25, lineHeight: 30, fontWeight: '900', marginTop: 10 },
  heroDescription: { color: COLORS.muted, fontSize: 13, lineHeight: 19, marginTop: 8 },
  heroButton: { minHeight: 40, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16, paddingHorizontal: 14, borderRadius: 10 },
  heroButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  heroTile: { position: 'absolute', right: 18, top: 20, width: 60, height: 60, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: COLORS.surfaceRaised },
  heroWatermark: { position: 'absolute', right: 16, bottom: 4, maxWidth: '70%', color: 'rgba(255,255,255,0.035)', fontSize: 30, fontWeight: '900' },
  setupBanner: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, padding: 14, borderRadius: 13, borderWidth: 1, backgroundColor: 'rgba(244,119,50,0.09)' },
  setupIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 11 },
  setupCopy: { flex: 1 },
  setupTitle: { color: COLORS.text, fontSize: 13, fontWeight: '800' },
  setupDetail: { color: COLORS.muted, fontSize: 11, lineHeight: 16, marginTop: 4 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22, marginBottom: 10 },
  sectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: '800' },
  metricsRow: { flexDirection: 'row', gap: 8 },
  metric: { flex: 1, minHeight: 118, justifyContent: 'space-between', padding: 12, borderRadius: 13, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  metricLabel: { color: COLORS.muted, fontSize: 10, fontWeight: '700' },
  metricValue: { fontSize: 24, fontWeight: '900', marginTop: 6 },
  metricDetail: { color: COLORS.muted, fontSize: 9, lineHeight: 13, marginTop: 4 },
  operationsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  operation: { width: '48%', minHeight: 112, justifyContent: 'space-between', padding: 12, borderRadius: 13, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  operationIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 11 },
  operationLabel: { color: COLORS.text, flex: 1, fontSize: 12, fontWeight: '700', marginTop: 10 },
  activityPanel: { paddingHorizontal: 14, borderRadius: 13, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  activityRow: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  activityRowLast: { borderBottomWidth: 0 },
  activityIndicator: { width: 8, height: 8, borderRadius: 4 },
  activityCopy: { flex: 1 },
  activityName: { color: COLORS.text, fontSize: 12, fontWeight: '700' },
  activityDate: { color: COLORS.muted, fontSize: 10, marginTop: 4 },
  activityStatus: { color: COLORS.amber, fontSize: 10, fontWeight: '700' },
  footer: { color: COLORS.muted, fontSize: 9, textAlign: 'center', marginTop: 24, letterSpacing: 0.8 },
});