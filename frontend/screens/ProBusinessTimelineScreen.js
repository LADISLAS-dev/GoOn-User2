import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowLeft, CalendarDays, Camera, Clock, MapPin, MessageCircle, Package, Tag, Truck, UserRound } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { getCompanyBusinessTimeline } from '../services/api';

const COLORS = {
  background: '#F7F5F1',
  border: '#E8E1D7',
  text: '#17161D',
  muted: '#6F6A63',
  accent: '#176B55',
  danger: '#A83232',
};

const ICON_BY_EVENT = {
  BUSINESS_CREATED: CalendarDays,
  BUSINESS_EVENT_CREATED: CalendarDays,
  BUSINESS_EVENT_CANCELLED: CalendarDays,
  BUSINESS_LOCATION_CHANGED: MapPin,
  BUSINESS_HOURS_CHANGED: Clock,
  REVIEW_RESPONDED: MessageCircle,
  BUSINESS_MEDIA_UPDATED: Camera,
  DELIVERY_ENABLED: Truck,
  PRODUCT_CREATED: Package,
  PRODUCT_RESTOCKED: Package,
  SERVICE_CREATED: CalendarDays,
  PROMOTION_CREATED: Tag,
  ORDER_CREATED: Package,
  ORDER_COMPLETED: Package,
  APPOINTMENT_CREATED: CalendarDays,
  MESSAGE_RECEIVED: UserRound,
  REVIEW_CREATED: UserRound,
  USER_FOLLOWED_BUSINESS: UserRound,
  USER_UNFOLLOWED_BUSINESS: UserRound,
  USER_VISITED_BUSINESS: MapPin,
};

function timelineCopy(item, isFrench) {
  const detail = item?.details || {};
  const labels = isFrench ? {
    BUSINESS_CREATED: 'Entreprise publiée',
    BUSINESS_EVENT_CREATED: 'Événement publié',
    BUSINESS_EVENT_CANCELLED: 'Événement annulé',
    BUSINESS_LOCATION_CHANGED: 'Adresse modifiée',
    BUSINESS_HOURS_CHANGED: 'Horaires modifiés',
    REVIEW_RESPONDED: 'Réponse à un avis',
    BUSINESS_MEDIA_UPDATED: 'Photos mises à jour',
    DELIVERY_ENABLED: 'Livraison activée',
    PRODUCT_CREATED: 'Produit ajouté',
    PRODUCT_RESTOCKED: 'Produit réapprovisionné',
    SERVICE_CREATED: 'Service ajouté',
    PROMOTION_CREATED: 'Promotion créée',
    ORDER_CREATED: 'Commande créée',
    ORDER_COMPLETED: 'Commande terminée',
    APPOINTMENT_CREATED: 'Rendez-vous créé',
    MESSAGE_RECEIVED: 'Message reçu',
    REVIEW_CREATED: 'Avis reçu',
    USER_FOLLOWED_BUSINESS: 'Nouvel abonné',
    USER_UNFOLLOWED_BUSINESS: 'Désabonnement',
    USER_VISITED_BUSINESS: 'Visite de la boutique',
  } : {
    BUSINESS_CREATED: 'Business published',
    BUSINESS_EVENT_CREATED: 'Event published',
    BUSINESS_EVENT_CANCELLED: 'Event cancelled',
    BUSINESS_LOCATION_CHANGED: 'Address changed',
    BUSINESS_HOURS_CHANGED: 'Hours changed',
    REVIEW_RESPONDED: 'Review reply',
    BUSINESS_MEDIA_UPDATED: 'Photos updated',
    DELIVERY_ENABLED: 'Delivery enabled',
    PRODUCT_CREATED: 'Product added',
    PRODUCT_RESTOCKED: 'Product restocked',
    SERVICE_CREATED: 'Service added',
    PROMOTION_CREATED: 'Promotion created',
    ORDER_CREATED: 'Order created',
    ORDER_COMPLETED: 'Order completed',
    APPOINTMENT_CREATED: 'Booking created',
    MESSAGE_RECEIVED: 'Message received',
    REVIEW_CREATED: 'Review received',
    USER_FOLLOWED_BUSINESS: 'New follower',
    USER_UNFOLLOWED_BUSINESS: 'Unfollowed',
    USER_VISITED_BUSINESS: 'Store visit',
  };
  const description = {
    BUSINESS_CREATED: detail.name,
    BUSINESS_EVENT_CREATED: [detail.title, detail.startsAt ? new Date(detail.startsAt).toLocaleString(isFrench ? 'fr-FR' : 'en-US') : ''].filter(Boolean).join(' · '),
    BUSINESS_EVENT_CANCELLED: detail.title,
    BUSINESS_LOCATION_CHANGED: detail.location,
    BUSINESS_HOURS_CHANGED: detail.openingHours,
    REVIEW_RESPONDED: isFrench ? 'Réponse publiée' : 'Reply posted',
    BUSINESS_MEDIA_UPDATED: detail.photoCount ? `${detail.photoCount} ${isFrench ? 'photos' : 'photos'}` : '',
    DELIVERY_ENABLED: detail.deliveryZoneCount ? `${detail.deliveryZoneCount} ${isFrench ? 'zones' : 'zones'}` : '',
    PRODUCT_CREATED: [detail.name, detail.category].filter(Boolean).join(' · '),
    PRODUCT_RESTOCKED: detail.name,
    SERVICE_CREATED: [detail.name, detail.category].filter(Boolean).join(' · '),
    PROMOTION_CREATED: [detail.title, detail.discountPercent ? `-${detail.discountPercent}%` : ''].filter(Boolean).join(' · '),
    ORDER_CREATED: detail.orderNumber,
    ORDER_COMPLETED: detail.orderNumber,
    APPOINTMENT_CREATED: detail.serviceCount ? `${detail.serviceCount} ${isFrench ? 'services' : 'services'}` : '',
    REVIEW_CREATED: detail.rating ? `${detail.rating}/5` : '',
  }[item?.eventType] || '';
  return { title: labels[item?.eventType] || (isFrench ? 'Activité' : 'Activity'), description };
}

export default function ProBusinessTimelineScreen({ route, navigation }) {
  const companyId = route?.params?.companyId;
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const [entries, setEntries] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const copy = isFrench
    ? { title: 'Chronologie métier', subtitle: 'Historique des événements de cette entreprise.', empty: 'Aucun événement enregistré.', loadingError: 'Impossible de charger la chronologie.', retry: 'Réessayer', loadMore: 'Charger plus', back: 'Retour' }
    : { title: 'Business timeline', subtitle: 'Event history for this business.', empty: 'No events recorded.', loadingError: 'Unable to load the timeline.', retry: 'Retry', loadMore: 'Load more', back: 'Back' };

  const loadPage = useCallback(async (page = 1, append = false) => {
    if (!companyId) {
      setError(copy.loadingError);
      setIsLoading(false);
      return;
    }
    if (append) setIsLoadingMore(true);
    else setIsLoading(true);
    setError('');
    try {
      const result = await getCompanyBusinessTimeline(companyId, { page, limit: 25 });
      setEntries((current) => append ? [...current, ...(result.data || [])] : (result.data || []));
      setPagination(result.pagination || { page: 1, pages: 1 });
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || copy.loadingError);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
      setIsLoadingMore(false);
    }
  }, [companyId, copy.loadingError]);

  useFocusEffect(useCallback(() => {
    loadPage(1);
  }, [loadPage]));

  const renderEntry = ({ item }) => {
    const Icon = ICON_BY_EVENT[item.eventType] || CalendarDays;
    const formatted = timelineCopy(item, isFrench);
    const date = item.occurredAt ? new Date(item.occurredAt) : null;
    const dateText = date && !Number.isNaN(date.getTime())
      ? date.toLocaleString(isFrench ? 'fr-FR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' })
      : '';
    return (
      <View style={styles.row}>
        <View style={styles.timelineColumn}>
          <View style={styles.dot} />
          <View style={styles.line} />
        </View>
        <View style={styles.entry}>
          <View style={styles.heading}>
            <View style={styles.titleRow}><Icon size={15} color={COLORS.accent} /><Text style={styles.titleText}>{formatted.title}</Text></View>
            <Text style={styles.date}>{dateText}</Text>
          </View>
          {formatted.description ? <Text style={styles.description}>{formatted.description}</Text> : null}
          {item.actorName ? <Text style={styles.actor}>{item.actorName}</Text> : null}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation?.goBack?.()} accessibilityRole="button" accessibilityLabel={copy.back} style={styles.backButton}>
          <ArrowLeft size={18} color={COLORS.text} />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>{isFrench ? 'ESPACE PROFESSIONNEL' : 'BUSINESS WORKSPACE'}</Text>
          <Text style={styles.pageTitle}>{copy.title}</Text>
          <Text style={styles.subtitle}>{copy.subtitle}</Text>
        </View>
      </View>
      {!!error && <View style={styles.errorRow}><Text accessibilityRole="alert" style={styles.errorText}>{error}</Text><TouchableOpacity onPress={() => loadPage(1)}><Text style={styles.retry}>{copy.retry}</Text></TouchableOpacity></View>}
      {isLoading ? <ActivityIndicator size="large" color={COLORS.accent} style={styles.loader} /> : entries.length ? (
        <FlatList
          data={entries}
          keyExtractor={(item) => String(item._id)}
          renderItem={renderEntry}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => { setIsRefreshing(true); loadPage(1); }} />}
          onEndReached={() => { if (!isLoadingMore && pagination.page < pagination.pages) loadPage(pagination.page + 1, true); }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={isLoadingMore ? <ActivityIndicator color={COLORS.accent} style={styles.footer} /> : null}
        />
      ) : <View style={styles.empty}><Text style={styles.emptyText}>{copy.empty}</Text></View>}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  backButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: COLORS.border },
  headerCopy: { flex: 1 },
  eyebrow: { color: COLORS.muted, fontSize: 10, fontWeight: '800', marginBottom: 4 },
  pageTitle: { color: COLORS.text, fontSize: 21, fontWeight: '900' },
  subtitle: { color: COLORS.muted, fontSize: 12, marginTop: 4 },
  list: { paddingHorizontal: 18, paddingVertical: 8 },
  row: { flexDirection: 'row', minHeight: 76 },
  timelineColumn: { width: 18, alignItems: 'center' },
  dot: { width: 9, height: 9, marginTop: 17, borderRadius: 5, backgroundColor: COLORS.accent },
  line: { flex: 1, width: 1, marginTop: 4, backgroundColor: COLORS.border },
  entry: { flex: 1, minWidth: 0, paddingVertical: 12, paddingLeft: 9, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  titleRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7 },
  titleText: { color: COLORS.text, fontSize: 13, fontWeight: '800' },
  date: { color: COLORS.muted, fontSize: 10, textAlign: 'right' },
  description: { color: COLORS.text, fontSize: 12, marginTop: 5 },
  actor: { color: COLORS.muted, fontSize: 11, marginTop: 4 },
  errorRow: { flexDirection: 'row', gap: 12, marginHorizontal: 18, marginTop: 10 },
  errorText: { flex: 1, color: COLORS.danger, fontSize: 12 },
  retry: { color: COLORS.accent, fontSize: 12, fontWeight: '800' },
  loader: { marginTop: 48 },
  footer: { marginVertical: 14 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  emptyText: { color: COLORS.muted, fontSize: 14 },
});
