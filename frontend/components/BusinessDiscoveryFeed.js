import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowUpRight, BadgePercent, Percent } from 'lucide-react-native';
import { getPersonalizedBusinessFeed, subscribeOfflineApiCache } from '../services/api';
import { getEntryCopy } from './BusinessActivityFeed';
import PromotionCard, { PROMOTION_CARD_HEIGHT, PROMOTION_CARD_WIDTH } from './PromotionCard';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';

// Keep the last feed in memory. Without it, the block disappears while it reloads
// and every section below jumps up and down.
const FEED_CACHE = { entries: [], fetchedAt: 0 };
const FEED_FRESH_MS = 60 * 1000;

export default function BusinessDiscoveryFeed({ onOpenCompany, onOpenEvent, onOpenLocation, onOpenPromotion, locationContext = null, headingColor, headingLabel, onEntriesChange }) {
  const { activeLanguage } = useLanguage();
  const { colors } = useTheme();
  const isFrench = activeLanguage === 'fr';
  const [entries, setEntries] = useState(() => FEED_CACHE.entries);
  const [loading, setLoading] = useState(() => FEED_CACHE.entries.length === 0);
  const { latitude, longitude, city, state, country, respectServiceArea } = locationContext || {};

  const load = useCallback(async (force = false) => {
    const isFresh = FEED_CACHE.entries.length > 0 && Date.now() - FEED_CACHE.fetchedAt < FEED_FRESH_MS;
    if (!force && isFresh) {
      setEntries(FEED_CACHE.entries);
      setLoading(false);
      return;
    }
    try {
      let coordinates = Number.isFinite(latitude) && Number.isFinite(longitude)
        ? { latitude, longitude, city, state, country, respectServiceArea }
        : null;
      if (!coordinates && Platform.OS !== 'web') {
        const permission = await Location.getForegroundPermissionsAsync();
        if (permission.status === 'granted') {
          const lastKnown = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 }).catch(() => null);
          if (Number.isFinite(lastKnown?.coords?.latitude) && Number.isFinite(lastKnown?.coords?.longitude)) {
            coordinates = { latitude: lastKnown.coords.latitude, longitude: lastKnown.coords.longitude };
          }
        }
      }
      const nextEntries = await getPersonalizedBusinessFeed(20, coordinates);
      FEED_CACHE.entries = Array.isArray(nextEntries) ? nextEntries : [];
      FEED_CACHE.fetchedAt = Date.now();
      setEntries(FEED_CACHE.entries);
    } catch (error) {
      console.warn('personalized business feed failed:', error?.message || error);
      if (error?.response?.status >= 400 && error.response.status < 500) {
        FEED_CACHE.entries = [];
        setEntries([]);
      }
    } finally {
      setLoading(false);
    }
  }, [latitude, longitude, city, state, country, respectServiceArea]);

  useFocusEffect(useCallback(() => {
    load();
    return subscribeOfflineApiCache(({ url }) => {
      if (url === '/business-activity/feed/personalized') void load(true);
    });
  }, [load]));

  // Tell the home screen which promotions are already shown, so the next section
  // does not show the same ones again.
  useEffect(() => {
    if (typeof onEntriesChange !== 'function') return;
    onEntriesChange(entries.map((entry) => entry?.snapshot?.title || entry?.title || '').filter(Boolean));
  }, [entries, onEntriesChange]);

  // Nothing to show and nothing loading: hide the whole block, so no empty gap stays.
  if (!entries.length && !loading) return null;
  const showSkeleton = loading && !entries.length;

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeading}>
        <Text style={[styles.sectionTitle, { color: headingColor || colors.text }]}>{headingLabel || (isFrench ? 'Pour vous' : 'For you')}</Text>
      </View>
      {showSkeleton ? (
        <View style={styles.skeletonRow} pointerEvents="none">
          {[0, 1].map((key) => (
            <View key={key} style={styles.skeletonCard}>
              <View style={styles.skeletonLineShort} />
              <View style={styles.skeletonLine} />
              <View style={styles.skeletonLineTiny} />
            </View>
          ))}
        </View>
      ) : (
      <FlatList
        data={entries}
        horizontal
        showsHorizontalScrollIndicator={false}
        keyExtractor={(entry) => String(entry._id)}
        contentContainerStyle={styles.cards}
        renderItem={({ item }) => {
          const copy = getEntryCopy(item, isFrench);
          const isPromotion = item.eventType === 'PROMOTION_CREATED';
          const isEvent = item.eventType === 'BUSINESS_EVENT_CREATED' || item.eventType === 'BUSINESS_EVENT_CANCELLED';
          const timestamp = item.eventAt || item.createdAt;
          const entryDate = timestamp ? new Date(timestamp) : null;
          const dateLabel = entryDate && !Number.isNaN(entryDate.getTime())
            ? entryDate.toLocaleDateString(isFrench ? 'fr-FR' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })
            : '';
          if (isPromotion || isEvent) {
            const title = String(item.snapshot?.title || copy.title);
            const eventDate = item.snapshot?.startsAt ? new Date(item.snapshot.startsAt) : null;
            const eventDateLabel = eventDate && !Number.isNaN(eventDate.getTime())
              ? eventDate.toLocaleString(isFrench ? 'fr-FR' : 'en-US', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
              : '';
            const subtitle = [item.company?.name, isEvent ? eventDateLabel : null, isEvent ? item.snapshot?.venue : null].filter(Boolean).join(' · ');
            const openEntry = () => {
              if (isPromotion && item.entityId && onOpenPromotion) {
                onOpenPromotion(String(item.entityId), item);
                return;
              }
              if (isEvent && item.entityId) {
                onOpenEvent?.(String(item.entityId), item);
                return;
              }
              if (item.company?._id) onOpenCompany?.(String(item.company._id));
            };
            // Same card as the For you rail: it is the same promotion.
            return (
              <PromotionCard
                title={title}
                company={isPromotion ? item.company?.name : subtitle}
                discountPercent={isPromotion ? Number(item.snapshot?.discountPercent) || 0 : 0}
                eyebrow={copy.title}
                onPress={openEntry}
                accessibilityLabel={`${copy.title}: ${title}`}
              />
            );
          }
          return (
            <Pressable
              style={[styles.activityCard, { borderColor: colors.border, backgroundColor: colors.surface }]}
              onPress={() => {
                if (!item.company?._id) return;
                if (item.eventType === 'BUSINESS_LOCATION_CHANGED' && onOpenLocation) {
                  onOpenLocation(String(item.company._id));
                  return;
                }
                onOpenCompany?.(String(item.company._id));
              }}
              accessibilityRole="button"
              accessibilityLabel={[item.company?.name, copy.title, copy.detail, item.eventType === 'BUSINESS_LOCATION_CHANGED' ? (isFrench ? 'Voir sur la carte' : 'View on map') : ''].filter(Boolean).join(', ')}
            >
              <View style={styles.activityHeader}>
                <copy.Icon size={15} color={colors.pinkSoft} />
                <Text style={[styles.activityCompany, { color: colors.text }]} numberOfLines={1}>{item.company?.name || ''}</Text>
                <ArrowUpRight size={14} color={colors.muted} />
              </View>
              <Text style={[styles.activityTitle, { color: colors.pinkSoft }]} numberOfLines={1}>{copy.title}</Text>
              {copy.detail ? <Text style={[styles.activityDetail, { color: colors.text }]} numberOfLines={2}>{copy.detail}</Text> : null}
              <View style={styles.activityFooter}>
                {!!dateLabel && <Text style={[styles.activityDate, { color: colors.muted }]}>{dateLabel}</Text>}
                {item.eventType === 'BUSINESS_LOCATION_CHANGED' && onOpenLocation ? (
                  <Text style={[styles.mapAction, { color: colors.pinkSoft }]}>{isFrench ? 'Voir la carte' : 'View map'}</Text>
                ) : null}
              </View>
            </Pressable>
          );
        }}
      />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 20, marginBottom: 4 },
  skeletonRow: { flexDirection: 'row', paddingHorizontal: 16, gap: 12 },
  skeletonCard: { width: PROMOTION_CARD_WIDTH, height: PROMOTION_CARD_HEIGHT, padding: 14, borderRadius: 16, backgroundColor: '#EFE7F7', gap: 8, justifyContent: 'center' },
  skeletonLineShort: { width: '45%', height: 10, borderRadius: 5, backgroundColor: '#E2D6EE' },
  skeletonLine: { width: '85%', height: 10, borderRadius: 5, backgroundColor: '#E2D6EE' },
  skeletonLineTiny: { width: '60%', height: 10, borderRadius: 5, backgroundColor: '#E2D6EE' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginBottom: 12, gap: 8 },
  cards: { paddingHorizontal: 16, gap: 12 },
  sectionTitle: { color: '#1A1A2E', fontSize: 17, lineHeight: 22, fontWeight: '800' },
  activityCard: { width: PROMOTION_CARD_WIDTH, height: PROMOTION_CARD_HEIGHT, padding: 14, borderWidth: 1, borderRadius: 16 },
  activityHeader: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  activityCompany: { fontSize: 12, fontWeight: '800', flex: 1 },
  activityTitle: { fontSize: 12, fontWeight: '800', marginTop: 9 },
  activityDetail: { fontSize: 11, lineHeight: 15, marginTop: 3 },
  activityFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 'auto', paddingTop: 5 },
  activityDate: { fontSize: 10 },
  mapAction: { fontSize: 10, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
  featureCard: {
    width: 300,
    height: 116,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    borderColor: '#E8C6C1',
    backgroundColor: '#FBDAD4',
    paddingVertical: 8,
    paddingRight: 10,
    overflow: 'hidden',
    alignSelf: 'flex-start',
  },
  ticketNotch: { position: 'absolute', left: 52, width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: '#E8C6C1', backgroundColor: '#F8F0FF', zIndex: 1 },
  ticketNotchTop: { top: -8 },
  ticketNotchBottom: { bottom: -8 },
  featureIconColumn: { width: 59, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch', borderRightWidth: 1, borderStyle: 'dashed', borderRightColor: '#E8C6C1' },
  featureIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  featureIconSymbol: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  featureCopy: { flex: 1, minWidth: 0, paddingHorizontal: 12 },
  featureLabel: { color: '#A03628', fontSize: 10, lineHeight: 12, fontWeight: '700' },
  featureTitle: { color: '#171311', fontSize: 13, lineHeight: 16, fontWeight: '800' },
  featureDetail: { color: '#77716F', fontSize: 11, lineHeight: 15, marginTop: 2 },
});