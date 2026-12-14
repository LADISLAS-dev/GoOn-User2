import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { Bell, Building2, CalendarDays, CheckCheck, MessageCircle, Package, Tag } from 'lucide-react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNotifications } from '../context/NotificationContext';
import NotificationCard from '../components/NotificationCard';
import { useLanguage } from '../context/LanguageContext';

const countSummaryByLanguage = {
  fr: (total, unread) => `${total} au total · ${unread} non lues`,
  en: (total, unread) => `${total} total · ${unread} unread`,
  es: (total, unread) => `${total} en total · ${unread} sin leer`,
  pt: (total, unread) => `${total} no total · ${unread} não lidas`,
  zh: (total, unread) => `${total} 条总计 · ${unread} 条未读`,
  hi: (total, unread) => `${total} कुल · ${unread} अपठित`,
  ar: (total, unread) => `${total} إجمالاً · ${unread} غير مقروءة`,
  bn: (total, unread) => `${total} মোট · ${unread} অপঠিত`,
  ru: (total, unread) => `${total} всего · ${unread} непрочитано`,
  ja: (total, unread) => `${total} 件合計 · 未読 ${unread} 件`,
  de: (total, unread) => `${total} insgesamt · ${unread} ungelesen`,
  id: (total, unread) => `${total} total · ${unread} belum dibaca`,
  ur: (total, unread) => `${total} کل · ${unread} غیر پڑھے ہوئے`,
};

const FILTERS = [
  { id: 'all', fr: 'Tout', en: 'All', icon: Bell },
  { id: 'business', fr: 'Entreprises', en: 'Businesses', icon: Building2 },
  { id: 'product', fr: 'Produits', en: 'Products', icon: Package },
  { id: 'promotion', fr: 'Promotions', en: 'Promotions', icon: Tag },
  { id: 'booking', fr: 'Réservations', en: 'Bookings', icon: CalendarDays },
  { id: 'message', fr: 'Messages', en: 'Messages', icon: MessageCircle },
];

function notificationCategory(notification) {
  const eventType = String(notification?.metadata?.eventType || notification?.eventType || '').toUpperCase();
  const type = String(notification?.type || '').toLowerCase();
  const promotionId = String(notification?.metadata?.promotionId || notification?.promotionId || '').trim();
  const title = String(notification?.title || notification?.metadata?.title || '').trim();
  if (eventType === 'PROMOTION_CREATED' || type.includes('promotion') || promotionId || /^(offer at |offre chez |promotion at |promotion chez )/i.test(title)) return 'promotion';

  const targetType = String(notification?.targetType || '').toUpperCase();
  if (targetType === 'PRODUCT') return 'product';
  if (targetType === 'PROMOTION') return 'promotion';
  if (targetType === 'APPOINTMENT') return 'booking';
  if (targetType === 'CONVERSATION') return 'message';

  if (type === 'message') return 'message';
  if (type === 'appointment' || type.includes('booking')) return 'booking';
  if (type.includes('product')) return 'product';
  if (type.includes('promotion')) return 'promotion';
  if (type === 'business_created' || type.includes('business') || notification?.businessId || notification?.companyId) return 'business';
  return 'all';
}

function NotificationSkeleton() {
  return (
    <View style={styles.skeletonList} accessibilityLabel="Loading notifications">
      {[0, 1, 2, 3].map((item) => (
        <View key={item} style={styles.skeletonRow}>
          <View style={styles.skeletonImage} />
          <View style={styles.skeletonCopy}>
            <View style={styles.skeletonTitle} />
            <View style={styles.skeletonMessage} />
            <View style={styles.skeletonMessageShort} />
          </View>
        </View>
      ))}
    </View>
  );
}

const NotificationsScreen = () => {
  const { t, language } = useLanguage();
  const {
    notifications,
    unreadCount,
    total,
    isLoading,
    isLoadingMore,
    hasMore,
    fetchNotifications,
    loadMoreNotifications,
    markAllRead,
  } = useNotifications();
  const [activeFilter, setActiveFilter] = useState('all');
  const insets = useSafeAreaInsets();

  useEffect(() => {
    fetchNotifications();
  }, []);

  const filteredNotifications = useMemo(() => activeFilter === 'all'
    ? notifications
    : notifications.filter((notification) => notificationCategory(notification) === activeFilter), [activeFilter, notifications]);

  const renderItem = ({ item }) => {
    const eventType = String(item?.metadata?.eventType || item?.eventType || '').toUpperCase();
    const title = String(item?.title || item?.metadata?.promotionTitle || '').trim();
    const isPromotion = eventType === 'PROMOTION_CREATED'
      || Boolean(item?.compactPromotion)
      || String(item?.targetType || '').toUpperCase() === 'PROMOTION'
      || Boolean(item?.metadata?.promotionId)
      || /^(offer at |offre chez |promotion at |promotion chez )/i.test(title);

    const normalizedItem = isPromotion
      ? {
          ...item,
          targetType: 'PROMOTION',
          compactPromotion: true,
          metadata: {
            ...(item?.metadata || {}),
            eventType: 'PROMOTION_CREATED',
            promotionTitle: item?.metadata?.promotionTitle || title,
          },
        }
      : item;

    return <NotificationCard notification={normalizedItem} />;
  };

  const renderEmpty = () => (
    <View style={styles.emptyContainer}>
      <Bell size={30} color="#8A7F96" />
      <Text style={styles.emptyTitle}>{activeFilter === 'all' ? t('noNotifications') : (language === 'fr' ? 'Rien à afficher ici' : 'Nothing to show here')}</Text>
      <Text style={styles.emptyText}>{activeFilter === 'all' ? t('noNotificationsSub') : (language === 'fr' ? 'Les nouvelles notifications de cette catégorie apparaîtront ici.' : 'New notifications in this category will appear here.')}</Text>
      {hasMore ? <TouchableOpacity onPress={loadMoreNotifications} style={styles.loadMoreButton}><Text style={styles.loadMoreText}>{language === 'fr' ? 'Charger plus' : 'Load more'}</Text></TouchableOpacity> : null}
    </View>
  );

  const renderHeader = () => (
    <View style={styles.listHeader}>
      <Text style={styles.count}>
        {(countSummaryByLanguage[language] || countSummaryByLanguage.en)(total, unreadCount)}
      </Text>
      {unreadCount > 0 && (
        <TouchableOpacity onPress={markAllRead} style={styles.markAllButton} accessibilityRole="button" accessibilityLabel={t('markAllRead')}>
          <CheckCheck size={16} color="#8B2FC9" />
          <Text style={styles.markAllText}>{t('markAllRead')}</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  if (isLoading && notifications.length === 0) {
    return (
      <SafeAreaView style={styles.container} edges={['bottom']}>
        <View style={[styles.loadingContainer, { paddingTop: insets.top + 8 }]}>
          <Text style={styles.title}>{language === 'fr' ? 'Notifications' : 'Notifications'}</Text>
          <NotificationSkeleton />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.titleRow}>
          <Text style={styles.title}>{language === 'fr' ? 'Notifications' : 'Notifications'}</Text>
          {unreadCount > 0 ? <View style={styles.unreadCount}><Text style={styles.unreadCountText}>{unreadCount}</Text></View> : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          {FILTERS.map((filter) => {
            const Icon = filter.icon;
            const selected = activeFilter === filter.id;
            return (
              <TouchableOpacity
                key={filter.id}
                onPress={() => setActiveFilter(filter.id)}
                style={[styles.filterButton, selected && styles.filterButtonSelected]}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
              >
                <Icon size={15} color={selected ? '#FFFFFF' : '#68636F'} />
                <Text style={[styles.filterText, selected && styles.filterTextSelected]}>{language === 'fr' ? filter.fr : filter.en}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
      <FlatList
        data={filteredNotifications}
        keyExtractor={(item) => item._id}
        renderItem={renderItem}
        ListHeaderComponent={renderHeader}
        ListEmptyComponent={renderEmpty}
        ListFooterComponent={isLoadingMore ? <ActivityIndicator style={styles.footerLoader} color="#8B2FC9" /> : null}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        onEndReached={loadMoreNotifications}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl
            refreshing={isLoading}
            onRefresh={() => fetchNotifications()}
            tintColor="#8B2FC9"
            colors={['#8B2FC9']}
          />
        }
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F7F2FB' },
  header: { paddingTop: 0, paddingHorizontal: 20, paddingBottom: 4, backgroundColor: '#F7F2FB' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 12 },
  title: { color: '#19171D', fontSize: 26, lineHeight: 32, fontWeight: '900', letterSpacing: -0.5 },
  unreadCount: { minWidth: 24, height: 24, paddingHorizontal: 6, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#8B2FC9' },
  unreadCountText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  filters: { gap: 8, paddingRight: 20, paddingBottom: 10 },
  filterButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 13, borderWidth: 1, borderColor: '#EBDFF7', borderRadius: 999, backgroundColor: '#FFFFFF' },
  filterButtonSelected: { borderColor: '#8B2FC9', backgroundColor: '#8B2FC9' },
  filterText: { color: '#68636F', fontSize: 12, fontWeight: '800' },
  filterTextSelected: { color: '#FFFFFF' },
  loadingContainer: {
    flex: 1,
    justifyContent: 'flex-start',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 20,
  },
  loadingText: { color: '#666', fontSize: 14 },
  skeletonList: { width: '100%', gap: 9, marginTop: 10 },
  skeletonRow: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, backgroundColor: '#FFFFFF' },
  skeletonImage: { width: 52, height: 52, borderRadius: 12, backgroundColor: '#EFE4F8' },
  skeletonCopy: { flex: 1, gap: 7 },
  skeletonTitle: { width: '54%', height: 11, borderRadius: 6, backgroundColor: '#EFE4F8' },
  skeletonMessage: { width: '88%', height: 9, borderRadius: 5, backgroundColor: '#F1EAF9' },
  skeletonMessageShort: { width: '62%', height: 9, borderRadius: 5, backgroundColor: '#F1EAF9' },
  list: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32 },
  listHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    marginBottom: 4,
  },
  count: { fontSize: 12, color: '#68636F' },
  markAllButton: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    borderRadius: 8,
    backgroundColor: '#F3E9FB',
  },
  markAllText: { color: '#8B2FC9', fontSize: 11, fontWeight: '700' },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 80,
    gap: 8,
  },
  emptyEmoji: { fontSize: 48, marginBottom: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: '#19171D' },
  emptyText: { maxWidth: 280, fontSize: 12, lineHeight: 18, color: '#68636F', textAlign: 'center' },
  loadMoreButton: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 12, marginTop: 10 },
  loadMoreText: { color: '#8B2FC9', fontSize: 12, fontWeight: '800' },
  footerLoader: { marginVertical: 14 },
});

export default NotificationsScreen;
