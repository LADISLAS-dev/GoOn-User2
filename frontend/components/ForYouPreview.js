import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ArrowRight, ArrowUpRight, CalendarDays, Gift, Percent, ShoppingBag, Sparkles, Store } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import PromotionCard, { PROMOTION_CARD_HEIGHT, PROMOTION_CARD_WIDTH } from './PromotionCard';
import { getForYouRecommendations, markForYouRecommendation } from '../services/api';
import { useUserPreferences } from '../hooks/useUserPreferences';
import { orderRecommendationsByPreference } from '../utils/userPreferences';

const ACCENT = '#8B2FC9';
const HOME_BG = '#F8F0FF';

const KIND_META = {
  promotion: { fr: 'Nouvelle promotion', en: 'New promotion', icon: Percent, tone: 'promo' },
  event: { fr: 'Nouvel événement', en: 'New event', icon: CalendarDays, tone: 'dark' },
  product: { fr: 'Nouveau produit', en: 'New product', icon: ShoppingBag, tone: 'dark' },
  reward: { fr: 'Récompense', en: 'Reward', icon: Gift, tone: 'dark' },
  merchant: { fr: 'Nouveau commerce', en: 'New business', icon: Store, tone: 'dark' },
  business: { fr: 'À découvrir', en: 'Discover', icon: Store, tone: 'dark' },
  restaurant: { fr: 'À découvrir', en: 'Discover', icon: Store, tone: 'dark' },
  service: { fr: 'Service à découvrir', en: 'Service to discover', icon: Sparkles, tone: 'dark' },
  trend: { fr: 'Tendance', en: 'Trend', icon: Sparkles, tone: 'dark' },
};

function companyIdFor(item) {
  return String(item?.metadata?.companyId || (['company', 'merchant'].includes(item?.targetType) ? item?.targetId : '') || '').trim();
}

function subtitleCompany(item) {
  return String(item?.subtitle || '').split(' · ')[0].trim();
}

function dateLabel(value, isFrench) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(isFrench ? 'fr-FR' : 'en-US', { day: '2-digit', month: 'short', year: 'numeric' });
}

function openRecommendation(navigation, item, language) {
  const id = String(item?._id || '');
  if (id) markForYouRecommendation(id, 'click').catch(() => {});
  const companyId = companyIdFor(item);
  if (['business', 'restaurant', 'merchant', 'service', 'product'].includes(item.kind) && companyId) {
    navigation.navigate('MainTabs', { screen: 'CompanyHome', params: { companyId } });
    return;
  }
  if (item.kind === 'reward') {
    navigation.navigate('GoOnRewardDetail', { offerId: item.targetId });
    return;
  }
  if (item.kind === 'promotion') {
    navigation.navigate('PromotionDetail', { promotionId: item.targetId, source: 'discovery' });
    return;
  }
  if (item.kind === 'event') {
    navigation.navigate('BusinessEventDetail', {
      eventId: item.targetId,
      language,
      event: { title: item.title, description: item.subtitle, companyName: item.metadata?.companyName || '' },
    });
    return;
  }
  navigation.navigate('ForYou');
}

const normalizeTitle = (value) => String(value || '').trim().toLowerCase();

export default function ForYouPreview({ navigation, excludeTitles = [] }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const [items, setItems] = useState([]);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const preferredCategoryIds = useUserPreferences();

  useEffect(() => {
    let active = true;
    setLoading(true);
    getForYouRecommendations({ language: activeLanguage })
      .then((result) => {
        if (!active) return;
        setEnabled(result?.enabled !== false);
        setItems(Array.isArray(result?.data?.items) ? result.data.items : []);
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [activeLanguage]);

  const cards = useMemo(() => {
    const usable = items.filter((item) => item && KIND_META[item.kind]);
    // Promotions first, then the categories the user picked.
    const ordered = orderRecommendationsByPreference(usable, preferredCategoryIds);
    // What's new already shows these promotions: do not repeat them here.
    const seen = new Set((Array.isArray(excludeTitles) ? excludeTitles : []).map(normalizeTitle));
    const unique = seen.size ? ordered.filter((item) => !seen.has(normalizeTitle(item?.title))) : ordered;
    // Keep a full rail: if almost everything is a duplicate, keep the original order.
    return (unique.length >= 2 ? unique : ordered).slice(0, 6);
  }, [items, preferredCategoryIds, excludeTitles]);

  if (loading || !enabled) return null;

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.heading}>{isFrench ? 'Pour vous' : 'For you'}</Text>
        <TouchableOpacity
          onPress={() => navigation.navigate('ForYou')}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={isFrench ? 'Voir toutes les suggestions' : 'See all suggestions'}
        >
          <Text style={styles.seeAll}>{isFrench ? 'Tout voir' : 'See all'}</Text>
        </TouchableOpacity>
      </View>

      {cards.length ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.rail}
          decelerationRate="fast"
          snapToInterval={PROMOTION_CARD_WIDTH + 12}
        >
          {cards.map((item) => {
            const meta = KIND_META[item.kind];
            if (meta.tone === 'promo') {
              const discount = String(item.subtitle || '').match(/-(\d+)\s*%/)?.[1];
              const title = discount ? `-${discount}% · ${item.title}` : item.title;
              const company = subtitleCompany(item);
              // Same card as the What's new rail: it is the same promotion.
              return (
                <PromotionCard
                  key={String(item._id)}
                  title={item.title}
                  company={company}
                  discountPercent={Number(discount) || 0}
                  eyebrow={meta[isFrench ? 'fr' : 'en']}
                  onPress={() => openRecommendation(navigation, item, activeLanguage)}
                  accessibilityLabel={`${meta[isFrench ? 'fr' : 'en']}. ${item.title}`}
                />
              );
            }

            const Icon = meta.icon;
            const company = item.metadata?.companyName || subtitleCompany(item);
            const eventDate = dateLabel(item.metadata?.startsAt, isFrench);
            const expiryDate = dateLabel(item.metadata?.expiresAt, isFrench);
            const detail = String(item.subtitle || '').split(' · ').slice(1).join(' · ').trim();
            const footer = eventDate || expiryDate || detail;
            return (
              <TouchableOpacity
                key={String(item._id)}
                style={[styles.card, styles.darkCard]}
                activeOpacity={0.88}
                onPress={() => openRecommendation(navigation, item, activeLanguage)}
                accessibilityRole="button"
                accessibilityLabel={`${meta[isFrench ? 'fr' : 'en']}. ${item.title}`}
              >
                <View style={styles.darkTop}>
                  <View style={styles.darkIcon}><Icon size={19} color={ACCENT} /></View>
                  {company ? <Text style={styles.darkCompany} numberOfLines={1}>{company}</Text> : null}
                </View>
                <Text style={styles.darkEyebrow}>{meta[isFrench ? 'fr' : 'en']}</Text>
                <Text style={styles.darkTitle} numberOfLines={2}>{item.title}</Text>
                {footer ? <Text style={styles.darkFooter} numberOfLines={1}>{footer}</Text> : null}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : (
        <TouchableOpacity
          style={styles.fallback}
          activeOpacity={0.86}
          onPress={() => navigation.navigate('ForYou')}
          accessibilityRole="button"
          accessibilityLabel={isFrench ? 'Découvrir vos suggestions' : 'Discover your suggestions'}
        >
          <View style={styles.fallbackIcon}><Sparkles size={18} color={ACCENT} /></View>
          <View style={styles.fallbackCopy}>
            <Text style={styles.fallbackTitle}>{isFrench ? 'Découvrir vos suggestions' : 'Discover your suggestions'}</Text>
            <Text style={styles.fallbackText}>{isFrench ? 'Commerces, récompenses et nouveautés adaptés à vos goûts.' : 'Businesses, rewards and news picked for you.'}</Text>
          </View>
          <ArrowRight size={18} color={ACCENT} />
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 14 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, marginBottom: 9 },
  heading: { color: '#1A1A2E', fontSize: 22, fontWeight: '900', letterSpacing: -0.4 },
  seeAll: { color: ACCENT, fontSize: 13, fontWeight: '800' },
  rail: { paddingHorizontal: 16, paddingBottom: 4, gap: 10 },
  card: { width: PROMOTION_CARD_WIDTH, height: PROMOTION_CARD_HEIGHT, borderRadius: 16, overflow: 'hidden' },
  promoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: '#FBE3D7',
    borderWidth: 1,
    borderColor: '#F2CDBB',
  },
  notch: { position: 'absolute', left: 46, width: 12, height: 12, borderRadius: 6, backgroundColor: HOME_BG },
  notchTop: { top: -9 },
  notchBottom: { bottom: -9 },
  promoBadge: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 17, backgroundColor: '#D71111' },
  promoCopy: { flex: 1, minWidth: 0, gap: 1 },
  promoEyebrow: { color: '#9A3412', fontSize: 10, fontWeight: '800' },
  promoTitle: { color: '#1A1A2E', fontSize: 14, lineHeight: 17, fontWeight: '900' },
  promoCompany: { color: '#6B6B8A', fontSize: 11, lineHeight: 14 },
  darkCard: { padding: 14, backgroundColor: GOON_DESIGN_TOKENS.color.dark.surface, justifyContent: 'space-between', gap: 4 },
  darkTop: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 1 },
  darkIcon: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#F3E8FF' },
  darkCompany: { flex: 1, minWidth: 0, color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  darkEyebrow: { color: '#C084FC', fontSize: 11, fontWeight: '800' },
  darkTitle: { color: '#FFFFFF', fontSize: 14, lineHeight: 17, fontWeight: '800' },
  darkFooter: { color: '#B9B3C2', fontSize: 10, marginTop: 'auto' },
  fallback: {
    marginHorizontal: 16,
    padding: 14,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E9DDF5',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  fallbackIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21, backgroundColor: '#F3E8FF' },
  fallbackCopy: { flex: 1 },
  fallbackTitle: { color: '#1A1A2E', fontSize: 16, fontWeight: '800' },
  fallbackText: { color: '#6B6B8A', fontSize: 12, lineHeight: 17, marginTop: 2 },
});
