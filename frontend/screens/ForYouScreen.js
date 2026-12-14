import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronLeft, EyeOff, Sparkles } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import {
  getForYouRecommendations,
  hideForYouRecommendation,
  markForYouRecommendation,
} from '../services/api';
import { confidenceLabel, groupRecommendations, kindLabel, safeReason } from '../utils/aiFormat';

const ACCENT = '#8B2FC9';

function recommendationCompanyId(item) {
  return String(item?.metadata?.companyId || (['company', 'merchant'].includes(item?.targetType) ? item?.targetId : '') || '').trim();
}

export default function ForYouScreen({ navigation }) {
  const { activeLanguage } = useLanguage();
  const { colors, isDark } = useTheme();
  const isFrench = activeLanguage === 'fr';
  const [items, setItems] = useState([]);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [hiddenIds, setHiddenIds] = useState([]);
  const palette = useMemo(() => ({
    background: isDark ? '#100D13' : '#F8F0FF',
    surface: isDark ? '#19151D' : '#FFFFFF',
    border: isDark ? '#30283B' : '#E9DDF5',
    text: isDark ? '#F6F2FA' : '#1A1A2E',
    muted: isDark ? '#A9A1B3' : '#6B6B8A',
    accent: ACCENT,
  }), [isDark]);
  const styles = useMemo(() => createStyles(palette), [palette]);
  const copy = isFrench
    ? {
        title: 'Pour vous', subtitle: 'Des suggestions calculées à partir de votre activité GoOn.',
        loading: 'Préparation de vos suggestions…', empty: 'Aucune suggestion pour le moment.',
        error: 'Impossible de charger vos suggestions.', retry: 'Réessayer', hide: 'Masquer',
        hidden: 'Suggestion masquée.', disabled: 'Le module de recommandations est désactivé par l’administration.',
        sources: 'Sources', back: 'Retour',
      }
    : {
        title: 'For you', subtitle: 'Suggestions calculated from your GoOn activity.',
        loading: 'Preparing your suggestions…', empty: 'No suggestions yet.',
        error: 'Unable to load your suggestions.', retry: 'Retry', hide: 'Hide',
        hidden: 'Suggestion hidden.', disabled: 'The recommendation module is disabled by the administrator.',
        sources: 'Sources', back: 'Back',
      };

  const load = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const result = await getForYouRecommendations({ language: activeLanguage });
      setEnabled(result?.enabled !== false);
      setItems(Array.isArray(result?.data?.items) ? result.data.items : []);
    } catch (loadError) {
      setError(loadError?.response?.data?.error || copy.error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [activeLanguage, copy.error]);

  useEffect(() => { load(); }, [load]);

  const visibleItems = items.filter((item) => !hiddenIds.includes(String(item._id)));
  const groups = groupRecommendations(visibleItems);

  const hide = async (item) => {
    const id = String(item?._id || '');
    if (!id) return;
    setHiddenIds((current) => [...current, id]);
    try {
      await hideForYouRecommendation(id);
    } catch (hideError) {
      setHiddenIds((current) => current.filter((value) => value !== id));
      setError(hideError?.response?.data?.error || copy.error);
    }
  };

  const open = async (item) => {
    const id = String(item?._id || '');
    if (id) markForYouRecommendation(id, 'click').catch(() => {});
    const companyId = recommendationCompanyId(item);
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
        language: activeLanguage,
        event: { title: item.title, description: item.subtitle, companyName: item.metadata?.companyName || '' },
      });
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={copy.back}>
          <ChevronLeft size={22} color={palette.text} />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.subtitle}>{copy.subtitle}</Text>
        </View>
        <Sparkles size={22} color={palette.accent} />
      </View>

      {!enabled ? <View style={styles.notice}><Text style={styles.noticeText}>{copy.disabled}</Text></View> : null}
      {error ? <View style={styles.errorBox}><Text style={styles.errorText}>{error}</Text><TouchableOpacity onPress={() => load()} accessibilityRole="button"><Text style={styles.retry}>{copy.retry}</Text></TouchableOpacity></View> : null}
      {loading && !items.length ? <ActivityIndicator style={styles.loader} color={palette.accent} /> : null}
      {!loading && enabled && !visibleItems.length ? <Text style={styles.empty}>{copy.empty}</Text> : null}

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load({ silent: true })} tintColor={palette.accent} />}
      >
        {groups.map((group) => (
          <View key={group.kind} style={styles.section}>
            <Text style={styles.sectionTitle}>{kindLabel(group.kind, isFrench)}</Text>
            {group.items.map((item) => (
              <TouchableOpacity
                key={String(item._id)}
                style={styles.card}
                activeOpacity={0.85}
                onPress={() => open(item)}
                accessibilityRole="button"
                accessibilityLabel={`${item.title}. ${safeReason(item)}`}
              >
                <View style={styles.cardTop}>
                  <View style={styles.cardTitleWrap}>
                    <Text style={styles.cardTitle} numberOfLines={2}>{item.title}</Text>
                    {item.subtitle ? <Text style={styles.cardSubtitle} numberOfLines={1}>{item.subtitle}</Text> : null}
                  </View>
                  <TouchableOpacity
                    style={styles.hideButton}
                    onPress={() => hide(item)}
                    accessibilityRole="button"
                    accessibilityLabel={copy.hide}
                  >
                    <EyeOff size={16} color={palette.muted} />
                  </TouchableOpacity>
                </View>
                <Text style={styles.reason}>{safeReason(item)}</Text>
                <View style={styles.metaRow}>
                  <Text style={styles.confidence}>{confidenceLabel(item.confidence, isFrench)}</Text>
                  {Array.isArray(item.dataSources) && item.dataSources.length ? (
                    <Text style={styles.sources}>{copy.sources}: {item.dataSources.slice(0, 3).join(', ')}</Text>
                  ) : null}
                </View>
              </TouchableOpacity>
            ))}
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: palette.background },
    header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12 },
    backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: palette.surface },
    headerCopy: { flex: 1 },
    title: { color: palette.text, fontSize: 24, fontWeight: '800' },
    subtitle: { color: palette.muted, fontSize: 13, marginTop: 2 },
    content: { paddingHorizontal: 16, paddingBottom: 40 },
    section: { marginTop: 18 },
    sectionTitle: { color: palette.text, fontSize: 16, fontWeight: '800', marginBottom: 8 },
    card: { backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: 16, padding: 14, marginBottom: 10 },
    cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    cardTitleWrap: { flex: 1 },
    cardTitle: { color: palette.text, fontSize: 16, fontWeight: '800' },
    cardSubtitle: { color: palette.muted, fontSize: 12, marginTop: 2 },
    hideButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 17, backgroundColor: palette.background },
    reason: { color: palette.text, fontSize: 13, lineHeight: 19, marginTop: 8 },
    metaRow: { marginTop: 10, gap: 3 },
    confidence: { color: palette.accent, fontSize: 12, fontWeight: '700' },
    sources: { color: palette.muted, fontSize: 11 },
    notice: { marginHorizontal: 16, marginBottom: 8, padding: 12, borderRadius: 12, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
    noticeText: { color: palette.muted, fontSize: 13 },
    errorBox: { marginHorizontal: 16, marginBottom: 8, padding: 12, borderRadius: 12, backgroundColor: palette.surface, borderWidth: 1, borderColor: '#E8A0A0' },
    errorText: { color: '#B42318', fontSize: 13 },
    retry: { color: palette.accent, fontWeight: '800', marginTop: 6 },
    loader: { marginTop: 30 },
    empty: { color: palette.muted, textAlign: 'center', marginTop: 40, paddingHorizontal: 30 },
  });
}
