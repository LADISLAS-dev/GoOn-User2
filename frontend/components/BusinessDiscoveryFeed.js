import React, { useCallback, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowUpRight, BadgePercent, Percent } from 'lucide-react-native';
import { getPersonalizedBusinessFeed } from '../services/api';
import { getEntryCopy } from './BusinessActivityFeed';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';

export default function BusinessDiscoveryFeed({ onOpenCompany, onOpenEvent, onOpenLocation, onOpenPromotion, locationContext = null, headingColor }) {
  const { activeLanguage } = useLanguage();
  const { colors } = useTheme();
  const isFrench = activeLanguage === 'fr';
  const [entries, setEntries] = useState([]);
  const { latitude, longitude, city, state, country, respectServiceArea } = locationContext || {};

  const load = useCallback(async () => {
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
      setEntries(await getPersonalizedBusinessFeed(20, coordinates));
    } catch (error) {
      console.warn('personalized business feed failed:', error?.message || error);
      setEntries([]);
    }
  }, [latitude, longitude, city, state, country, respectServiceArea]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!entries.length) return null;

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeading}>
        <Text style={[styles.sectionTitle, { color: headingColor || colors.text }]}>{isFrench ? 'Pour vous' : 'For you'}</Text>
      </View>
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
            const discount = Number(item.snapshot?.discountPercent);
            const eventDate = item.snapshot?.startsAt ? new Date(item.snapshot.startsAt) : null;
            const eventDateLabel = eventDate && !Number.isNaN(eventDate.getTime())
              ? eventDate.toLocaleString(isFrench ? 'fr-FR' : 'en-US', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
              : '';
            const headline = isPromotion && discount > 0 ? `-${discount}% · ${title}` : title;
            const subtitle = [item.company?.name, isEvent ? eventDateLabel : null, isEvent ? item.snapshot?.venue : null].filter(Boolean).join(' · ');
            return (
              <Pressable
                style={styles.featureCard}
                onPress={() => {
                  if (isPromotion && item.entityId && onOpenPromotion) {
                    onOpenPromotion(String(item.entityId), item);
                    return;
                  }
                  if (isEvent && item.entityId) {
                    onOpenEvent?.(String(item.entityId), item);
                    return;
                  }
                  if (item.company?._id) onOpenCompany?.(String(item.company._id));
                }}
                accessibilityRole="button"
                accessibilityLabel={`${copy.title}: ${title}`}
              >
                <View pointerEvents="none" style={[styles.ticketNotch, styles.ticketNotchTop]} />
                <View pointerEvents="none" style={[styles.ticketNotch, styles.ticketNotchBottom]} />
                <View style={styles.featureIconColumn}>
                  <View style={styles.featureIcon}>
                    <BadgePercent size={38} color="#E60012" fill="#E60012" />
                    <View style={styles.featureIconSymbol}>
                      {isPromotion ? <Percent size={19} color="#FFFFFF" /> : <copy.Icon size={19} color="#FFFFFF" />}
                    </View>
                  </View>
                </View>
                <View style={styles.featureCopy}>
                  <Text style={styles.featureLabel} numberOfLines={1}>{copy.title}</Text>
                  <Text style={styles.featureTitle} numberOfLines={2}>{headline}</Text>
                  {!!subtitle && <Text style={styles.featureDetail} numberOfLines={2}>{subtitle}</Text>}
                </View>
                <ArrowUpRight size={17} color="#81372F" />
              </Pressable>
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
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 20, marginBottom: 4 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginBottom: 12, gap: 8 },
  cards: { paddingHorizontal: 16, gap: 12 },
  sectionTitle: { color: '#1A1A2E', fontSize: 17, lineHeight: 22, fontWeight: '800' },
  activityCard: { width: 235, height: 116, padding: 12, borderWidth: 1, borderRadius: 8 },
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