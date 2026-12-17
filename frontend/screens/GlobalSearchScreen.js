import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ArrowLeft, ArrowRight, Building2, Package, Search, Sparkles, Tag, Users, X } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useUser } from '../context/UserContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import { APP_SEARCH_GROUP_LABELS, matchAppSearchEntries } from '../constants/appSearchCatalog';
import { discoverCompanies, getCustomers, getProducts, getPublicMarketplaceListings, semanticSearchBusinesses } from '../services/api';

const EMPTY_RESULTS = { businesses: [], listings: [], customers: [], products: [] };
const MIN_QUERY_LENGTH = 2;

function metaLine(values) {
  return values.map((value) => String(value || '').trim()).filter(Boolean).join(' · ');
}

export default function GlobalSearchScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const { colors, isDark } = useTheme();
  const palette = useMemo(() => ({
    ...GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'],
    accent: colors.pink,
    accentSoft: colors.tint,
    accentText: colors.tintText,
  }), [colors, isDark]);
  const styles = useMemo(() => createStyles(palette), [palette]);
  const companyId = String(route?.params?.companyId || '').trim();
  const { isGuest } = useUser();
  const [mode, setMode] = useState(route?.params?.mode === 'pro' ? 'pro' : 'client');

  useEffect(() => {
    if (route?.params?.mode === 'pro' || route?.params?.mode === 'client') return undefined;
    let active = true;
    AsyncStorage.getItem('@goon:app-mode')
      .then((stored) => { if (active && stored === 'pro') setMode('pro'); })
      .catch(() => {});
    return () => { active = false; };
  }, [route?.params?.mode]);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState(EMPTY_RESULTS);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [error, setError] = useState('');
  const requestIdRef = useRef(0);
  const [searchMode, setSearchMode] = useState('standard');
  const [aiResults, setAiResults] = useState([]);
  const [aiMode, setAiMode] = useState('semantic');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSearched, setAiSearched] = useState(false);
  const [aiError, setAiError] = useState('');
  const aiRequestIdRef = useRef(0);

  const copy = isFrench
    ? {
        title: 'Recherche',
        placeholder: 'Rechercher un écran, une boutique, un produit…',
        clear: 'Effacer la recherche',
        back: 'Retour',
        hint: 'Tapez au moins 2 lettres : écrans, outils, boutiques, produits, annonces et plus.',
        appSection: APP_SEARCH_GROUP_LABELS.screens.fr,
        quickTitle: 'Suggestions',
        quickBusinesses: 'Découvrir des boutiques',
        quickListings: 'Petites annonces',
        quickCategories: 'Toutes les catégories',
        businesses: 'Boutiques',
        listings: 'Petites annonces',
        customers: 'Clients',
        products: 'Produits',
        seeAll: 'Voir tout',
        loading: 'Recherche en cours…',
        empty: 'Aucun résultat pour cette recherche.',
        error: 'La recherche a échoué. Réessayez.',
        resultLabel: 'Ouvrir le résultat',
        modeLabel: 'Mode de recherche',
        modeStandard: 'Standard',
        modeAi: 'Recherche IA',
        aiHint: 'Décrivez ce que vous cherchez : l’IA comprend le sens de votre demande.',
        aiSectionTitle: 'Résultats IA',
        aiSectionKeyword: 'IA · Mots-clés',
        aiLoading: 'Recherche intelligente…',
        aiEmpty: 'Aucune entreprise trouvée par l’IA.',
        aiError: 'La recherche IA a échoué. Réessayez.',
        aiLimitError: 'Trop de recherches IA. Patientez une minute.',
        aiRetry: 'Réessayer',
        aiResultLabel: 'Résultat IA',
        aiKeywordBadge: 'Mots-clés',
      }
    : {
        title: 'Search',
        placeholder: 'Search a screen, a business, a product…',
        clear: 'Clear search',
        back: 'Back',
        hint: 'Type at least 2 letters: screens, tools, businesses, products, listings and more.',
        appSection: APP_SEARCH_GROUP_LABELS.screens.en,
        quickTitle: 'Suggestions',
        quickBusinesses: 'Discover businesses',
        quickListings: 'Classifieds',
        quickCategories: 'All categories',
        businesses: 'Businesses',
        listings: 'Classifieds',
        customers: 'Customers',
        products: 'Products',
        seeAll: 'See all',
        loading: 'Searching…',
        empty: 'No result for this search.',
        error: 'The search failed. Try again.',
        resultLabel: 'Open result',
        modeLabel: 'Search mode',
        modeStandard: 'Standard',
        modeAi: 'AI search',
        aiHint: 'Describe what you are looking for: AI understands the meaning of your request.',
        aiSectionTitle: 'AI results',
        aiSectionKeyword: 'AI · Keywords',
        aiLoading: 'Smart search…',
        aiEmpty: 'No business found by AI.',
        aiError: 'AI search failed. Try again.',
        aiLimitError: 'Too many AI searches. Wait one minute.',
        aiRetry: 'Retry',
        aiResultLabel: 'AI result',
        aiKeywordBadge: 'Keywords',
      };

  const runSearch = useCallback(async (text) => {
    const term = String(text || '').trim();
    const requestId = ++requestIdRef.current;
    if (term.length < MIN_QUERY_LENGTH) {
      setResults(EMPTY_RESULTS);
      setLoading(false);
      setHasSearched(false);
      setError('');
      return;
    }
    setLoading(true);
    setError('');
    const tasks = [
      discoverCompanies({ q: term, limit: 8 }).then((response) => ({ key: 'businesses', items: Array.isArray(response?.data) ? response.data : [] })),
      getPublicMarketplaceListings({ search: term, limit: 8 }).then((response) => ({ key: 'listings', items: Array.isArray(response?.data) ? response.data : [] })),
    ];
    if (companyId) {
      tasks.push(getCustomers(companyId, { q: term, limit: 6 }).then((response) => ({ key: 'customers', items: Array.isArray(response?.data) ? response.data : [] })));
      tasks.push(getProducts(companyId, { q: term, limit: 6 }).then((response) => ({ key: 'products', items: Array.isArray(response?.data) ? response.data : [] })));
    }
    const settled = await Promise.allSettled(tasks);
    if (requestId !== requestIdRef.current) return;
    const next = { ...EMPTY_RESULTS };
    let failed = 0;
    settled.forEach((entry) => {
      if (entry.status === 'fulfilled') next[entry.value.key] = entry.value.items;
      else failed += 1;
    });
    setResults(next);
    setLoading(false);
    setHasSearched(true);
    setError(failed === settled.length ? copy.error : '');
  }, [companyId, copy.error]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < MIN_QUERY_LENGTH) {
      requestIdRef.current += 1;
      setResults(EMPTY_RESULTS);
      setLoading(false);
      setHasSearched(false);
      setError('');
      return undefined;
    }
    const timer = setTimeout(() => { runSearch(term); }, 320);
    return () => clearTimeout(timer);
  }, [query, runSearch]);

  const runAiSearch = useCallback(async (text) => {
    const term = String(text || '').trim();
    const requestId = ++aiRequestIdRef.current;
    if (term.length < MIN_QUERY_LENGTH) {
      setAiResults([]);
      setAiLoading(false);
      setAiSearched(false);
      setAiError('');
      return;
    }
    setAiLoading(true);
    setAiError('');
    try {
      const response = await semanticSearchBusinesses({ query: term, limit: 8, language: activeLanguage });
      if (requestId !== aiRequestIdRef.current) return;
      setAiMode(response?.mode === 'keyword' ? 'keyword' : 'semantic');
      setAiResults(Array.isArray(response?.data) ? response.data : []);
    } catch (searchError) {
      if (requestId !== aiRequestIdRef.current) return;
      setAiResults([]);
      setAiError(
        searchError?.response?.status === 429
          ? copy.aiLimitError
          : searchError?.response?.data?.error || copy.aiError
      );
    } finally {
      if (requestId === aiRequestIdRef.current) {
        setAiLoading(false);
        setAiSearched(true);
      }
    }
  }, [activeLanguage, copy.aiError, copy.aiLimitError]);

  useEffect(() => {
    const term = query.trim();
    if (searchMode !== 'ai' || term.length < MIN_QUERY_LENGTH) {
      aiRequestIdRef.current += 1;
      setAiResults([]);
      setAiLoading(false);
      setAiSearched(false);
      setAiError('');
      return undefined;
    }
    const timer = setTimeout(() => { runAiSearch(term); }, 320);
    return () => clearTimeout(timer);
  }, [query, runAiSearch, searchMode]);

  const goBack = () => {
    if (navigation?.canGoBack?.()) {
      navigation.goBack();
      return;
    }
    navigation.navigate('UserHome');
  };

  const openBusiness = (item) => {
    const id = String(item?._id || '').trim();
    if (!id) return;
    navigation.navigate('PublicBusiness', { screen: 'PublicBusinessOverview', params: { companyId: id } });
  };
  const openListing = () => navigation.navigate('MarketplaceBrowse', { search: query.trim() });
  const openCustomer = () => navigation.navigate('MainTabs', { screen: 'Customers' });
  const openProduct = () => navigation.navigate('MainTabs', { screen: 'Inventory' });
  const openBusinessesList = () => navigation.navigate('BusinessDiscovery', { query: query.trim() });
  const openListingsList = () => navigation.navigate('MarketplaceBrowse', { search: query.trim() });

  const sections = [
    {
      key: 'businesses',
      title: copy.businesses,
      Icon: Building2,
      items: results.businesses,
      onOpen: openBusiness,
      titleOf: (item) => item?.name || (isFrench ? 'Boutique GoOn' : 'GoOn business'),
      metaOf: (item) => metaLine([item?.businessTypeLabel, item?.city, item?.neighborhood, item?.location]),
      seeAll: openBusinessesList,
    },
    {
      key: 'listings',
      title: copy.listings,
      Icon: Tag,
      items: results.listings,
      onOpen: openListing,
      titleOf: (item) => item?.title || copy.listings,
      metaOf: (item) => metaLine([item?.category, item?.location]),
      seeAll: openListingsList,
    },
    {
      key: 'customers',
      title: copy.customers,
      Icon: Users,
      items: results.customers,
      onOpen: openCustomer,
      titleOf: (item) => item?.name || item?.email || copy.customers,
      metaOf: (item) => metaLine([item?.email, item?.phone]),
      seeAll: null,
    },
    {
      key: 'products',
      title: copy.products,
      Icon: Package,
      items: results.products,
      onOpen: openProduct,
      titleOf: (item) => item?.name || copy.products,
      metaOf: (item) => metaLine([item?.sku, item?.category]),
      seeAll: null,
    },
  ].filter((section) => section.items.length > 0);

  const trimmedQuery = query.trim();
  const appMatches = useMemo(() => matchAppSearchEntries(trimmedQuery, { mode }), [trimmedQuery, mode]);
  const searchContext = useMemo(() => ({
    mode,
    companyId,
    isGuest,
    isFrench,
    accent: palette.accent,
  }), [mode, companyId, isGuest, isFrench, palette.accent]);
  const openAppEntry = (entry) => {
    if (!entry.guest && isGuest) {
      navigation.navigate('Login');
      return;
    }
    const target = entry.buildTarget?.(searchContext);
    if (!target?.route) return;
    if (target.params) navigation.navigate(target.route, target.params);
    else navigation.navigate(target.route);
  };
  const contentResults = sections.reduce((sum, section) => sum + section.items.length, 0);
  const totalResults = appMatches.length + contentResults;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={copy.back} style={styles.backButton} onPress={goBack}>
          <ArrowLeft size={20} color={palette.text} />
        </TouchableOpacity>
        <Text style={styles.title}>{copy.title}</Text>
      </View>

      <View style={styles.searchBar}>
        <Search size={18} color={palette.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={copy.placeholder}
          placeholderTextColor={palette.textMuted}
          style={styles.searchInput}
          autoFocus
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          accessibilityLabel={copy.placeholder}
          onSubmitEditing={() => runSearch(query)}
        />
        {trimmedQuery ? (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={copy.clear} onPress={() => setQuery('')} style={styles.clearButton}>
            <X size={16} color={palette.textMuted} />
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.modeRow} accessibilityRole="tablist" accessibilityLabel={copy.modeLabel}>
        <TouchableOpacity
          style={[styles.modePill, searchMode === 'standard' && styles.modePillActive]}
          accessibilityRole="tab"
          accessibilityState={{ selected: searchMode === 'standard' }}
          onPress={() => setSearchMode('standard')}
          activeOpacity={0.85}
        >
          <Search size={14} color={searchMode === 'standard' ? '#FFFFFF' : palette.textMuted} />
          <Text style={[styles.modePillText, searchMode === 'standard' && styles.modePillTextActive]}>{copy.modeStandard}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.modePill, searchMode === 'ai' && styles.modePillActive]}
          accessibilityRole="tab"
          accessibilityState={{ selected: searchMode === 'ai' }}
          onPress={() => setSearchMode('ai')}
          activeOpacity={0.85}
        >
          <Sparkles size={14} color={searchMode === 'ai' ? '#FFFFFF' : palette.textMuted} />
          <Text style={[styles.modePillText, searchMode === 'ai' && styles.modePillTextActive]}>{copy.modeAi}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {trimmedQuery.length < MIN_QUERY_LENGTH ? (
          <View style={styles.introBlock}>
            <Text style={styles.hint}>{copy.hint}</Text>
            {searchMode === 'ai' ? (
              <View style={styles.aiHintCard}>
                <Sparkles size={16} color={palette.accent} />
                <Text style={styles.aiHintText}>{copy.aiHint}</Text>
              </View>
            ) : null}
            <Text style={styles.quickTitle}>{copy.quickTitle}</Text>
            <TouchableOpacity style={styles.quickRow} accessibilityRole="button" onPress={() => navigation.navigate('BusinessDiscovery')}>
              <View style={styles.quickIcon}><Building2 size={18} color={palette.accent} /></View>
              <Text style={styles.quickLabel}>{copy.quickBusinesses}</Text>
              <ArrowRight size={16} color={palette.textMuted} />
            </TouchableOpacity>
            <TouchableOpacity style={styles.quickRow} accessibilityRole="button" onPress={() => navigation.navigate('MarketplaceBrowse')}>
              <View style={styles.quickIcon}><Tag size={18} color={palette.accent} /></View>
              <Text style={styles.quickLabel}>{copy.quickListings}</Text>
              <ArrowRight size={16} color={palette.textMuted} />
            </TouchableOpacity>
            <TouchableOpacity style={styles.quickRow} accessibilityRole="button" onPress={() => navigation.navigate('AllCompanies', { categoryId: '', categoryName: copy.quickCategories, categoryIcon: '🌐', categoryColor: palette.accent })}>
              <View style={styles.quickIcon}><Search size={18} color={palette.accent} /></View>
              <Text style={styles.quickLabel}>{copy.quickCategories}</Text>
              <ArrowRight size={16} color={palette.textMuted} />
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {searchMode === 'ai' ? (
              <View style={styles.section}>
                <View style={styles.sectionHead}>
                  <View style={styles.aiTitleRow}>
                    <Sparkles size={16} color={palette.accent} />
                    <Text style={styles.sectionTitle}>
                      {aiMode === 'keyword' && aiSearched && !aiLoading ? copy.aiSectionKeyword : copy.aiSectionTitle}
                    </Text>
                  </View>
                  {aiLoading ? <ActivityIndicator size="small" color={palette.accent} /> : null}
                  {!aiLoading && aiResults.length > 0 ? (
                    <View style={styles.sectionCount}><Text style={styles.sectionCountText}>{aiResults.length}</Text></View>
                  ) : null}
                  {!aiLoading && aiSearched && aiMode === 'keyword' ? (
                    <View style={styles.aiModeBadge}><Text style={styles.aiModeBadgeText}>{copy.aiKeywordBadge}</Text></View>
                  ) : null}
                </View>
                {aiLoading ? (
                  <View style={styles.stateBlock}>
                    <ActivityIndicator color={palette.accent} />
                    <Text style={styles.stateText}>{copy.aiLoading}</Text>
                  </View>
                ) : aiError ? (
                  <View style={styles.aiErrorCard}>
                    <Text style={styles.aiErrorText}>{aiError}</Text>
                    <TouchableOpacity
                      style={styles.aiRetryButton}
                      accessibilityRole="button"
                      accessibilityLabel={copy.aiRetry}
                      onPress={() => runAiSearch(trimmedQuery)}
                    >
                      <Text style={styles.aiRetryText}>{copy.aiRetry}</Text>
                    </TouchableOpacity>
                  </View>
                ) : aiResults.length > 0 ? (
                  aiResults.map((item, index) => {
                    const score = Number(item?.score);
                    const relevance = aiMode === 'semantic' && Number.isFinite(score) && score > 0
                      ? `${Math.min(99, Math.max(1, Math.round(score * 100)))}%`
                      : '';
                    const meta = metaLine([item?.city, item?.location]);
                    return (
                      <TouchableOpacity
                        key={`ai-${item?._id || index}`}
                        style={styles.aiCard}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityLabel={`${copy.aiResultLabel}: ${item?.name || copy.businesses}`}
                        onPress={() => openBusiness(item)}
                      >
                        <View style={styles.aiCardIcon}><Sparkles size={18} color={palette.accent} /></View>
                        <View style={styles.aiCardBody}>
                          <View style={styles.aiCardTop}>
                            <Text style={styles.rowTitle} numberOfLines={1}>{item?.name || copy.businesses}</Text>
                            {relevance ? (
                              <View style={styles.aiScoreBadge}><Text style={styles.aiScoreText}>{relevance}</Text></View>
                            ) : null}
                          </View>
                          {item?.description ? (
                            <Text style={styles.aiDescription} numberOfLines={2}>{item.description}</Text>
                          ) : null}
                          {meta ? <Text style={styles.rowMeta} numberOfLines={1}>{meta}</Text> : null}
                        </View>
                        <ArrowRight size={16} color={palette.textMuted} />
                      </TouchableOpacity>
                    );
                  })
                ) : aiSearched ? (
                  <View style={styles.stateBlock}>
                    <Sparkles size={22} color={palette.textMuted} />
                    <Text style={styles.stateText}>{copy.aiEmpty}</Text>
                  </View>
                ) : null}
              </View>
            ) : null}

            {appMatches.length > 0 ? (
              <View style={styles.section}>
                <View style={styles.sectionHead}>
                  <Text style={styles.sectionTitle}>{copy.appSection}</Text>
                  <View style={styles.sectionCount}><Text style={styles.sectionCountText}>{appMatches.length}</Text></View>
                </View>
                {appMatches.map((entry) => {
                  const Icon = entry.Icon;
                  return (
                    <TouchableOpacity
                      key={entry.id}
                      style={styles.row}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityLabel={`${copy.resultLabel}: ${entry.label[isFrench ? 'fr' : 'en']}`}
                      onPress={() => openAppEntry(entry)}
                    >
                      <View style={styles.rowIcon}><Icon size={18} color={palette.accent} /></View>
                      <View style={styles.rowBody}>
                        <Text style={styles.rowTitle} numberOfLines={1}>{entry.label[isFrench ? 'fr' : 'en']}</Text>
                      </View>
                      <ArrowRight size={16} color={palette.textMuted} />
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}

            {loading ? (
              <View style={styles.stateBlock}>
                <ActivityIndicator color={palette.accent} />
                <Text style={styles.stateText}>{copy.loading}</Text>
              </View>
            ) : hasSearched && totalResults === 0 && (searchMode !== 'ai' || (aiSearched && !aiLoading && aiResults.length === 0)) ? (
              <View style={styles.stateBlock}>
                <Search size={24} color={palette.textMuted} />
                <Text style={styles.stateText}>{error || copy.empty}</Text>
              </View>
            ) : (
              sections.map((section) => (
                <View key={section.key} style={styles.section}>
                  <View style={styles.sectionHead}>
                    <Text style={styles.sectionTitle}>{section.title}</Text>
                    <View style={styles.sectionCount}><Text style={styles.sectionCountText}>{section.items.length}</Text></View>
                    {section.seeAll ? (
                      <TouchableOpacity accessibilityRole="button" onPress={section.seeAll} style={styles.seeAllButton}>
                        <Text style={styles.seeAllText}>{copy.seeAll}</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  {section.items.map((item, index) => {
                    const Icon = section.Icon;
                    const meta = section.metaOf(item);
                    return (
                      <TouchableOpacity
                        key={`${section.key}-${item?._id || index}`}
                        style={styles.row}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityLabel={`${copy.resultLabel}: ${section.titleOf(item)}`}
                        onPress={() => section.onOpen(item)}
                      >
                        <View style={styles.rowIcon}><Icon size={18} color={palette.accent} /></View>
                        <View style={styles.rowBody}>
                          <Text style={styles.rowTitle} numberOfLines={1}>{section.titleOf(item)}</Text>
                          {meta ? <Text style={styles.rowMeta} numberOfLines={1}>{meta}</Text> : null}
                        </View>
                        <ArrowRight size={16} color={palette.textMuted} />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))
            )}
          </>
        )}
        {!!error && hasSearched && totalResults > 0 ? <Text style={styles.errorText}>{error}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (palette) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12 },
  backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
  title: { color: palette.text, fontSize: 21, fontWeight: '800' },
  searchBar: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, paddingHorizontal: 14, minHeight: 48, borderRadius: 14, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
  modeRow: { flexDirection: 'row', gap: 8, marginHorizontal: 16, marginTop: 12 },
  modePill: { flex: 1, minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 12, borderRadius: 12, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
  modePillActive: { backgroundColor: palette.accent, borderColor: palette.accent },
  modePillText: { color: palette.textMuted, fontSize: 13, fontWeight: '700' },
  modePillTextActive: { color: '#FFFFFF', fontWeight: '800' },
  aiHintCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 13, borderRadius: 14, backgroundColor: palette.accentSoft, borderWidth: 1, borderColor: palette.border },
  aiHintText: { flex: 1, color: palette.text, fontSize: 12, lineHeight: 18, fontWeight: '600' },
  aiTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  aiModeBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: palette.accentSoft },
  aiModeBadgeText: { color: palette.accentText, fontSize: 10, fontWeight: '800' },
  aiCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14, marginBottom: 10, borderRadius: 16, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
  aiCardIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: palette.accentSoft },
  aiCardBody: { flex: 1, minWidth: 0 },
  aiCardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  aiDescription: { color: palette.textMuted, fontSize: 12, lineHeight: 17, marginTop: 4 },
  aiScoreBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: palette.accentSoft },
  aiScoreText: { color: palette.accentText, fontSize: 10, fontWeight: '800' },
  aiErrorCard: { alignItems: 'center', gap: 10, padding: 16, borderRadius: 14, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
  aiErrorText: { color: '#B42318', fontSize: 13, textAlign: 'center' },
  aiRetryButton: { minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 10, backgroundColor: palette.accent },
  aiRetryText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  searchInput: { flex: 1, color: palette.text, fontSize: 15, paddingVertical: 10 },
  clearButton: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: palette.surfaceRaised },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 },
  introBlock: { gap: 10 },
  hint: { color: palette.textMuted, fontSize: 13, lineHeight: 19 },
  quickTitle: { color: palette.text, fontSize: 13, fontWeight: '800', marginTop: 8, textTransform: 'uppercase', letterSpacing: 0.6 },
  quickRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, borderRadius: 14, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
  quickIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: palette.accentSoft },
  quickLabel: { flex: 1, color: palette.text, fontSize: 14, fontWeight: '700' },
  stateBlock: { alignItems: 'center', gap: 10, paddingVertical: 32 },
  stateText: { color: palette.textMuted, fontSize: 14, textAlign: 'center' },
  section: { marginBottom: 18 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8, paddingHorizontal: 2 },
  sectionTitle: { color: palette.text, fontSize: 16, fontWeight: '800' },
  sectionCount: { minWidth: 22, height: 22, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: palette.accentSoft },
  sectionCountText: { color: palette.accentText, fontSize: 11, fontWeight: '800' },
  seeAllButton: { marginLeft: 'auto', minHeight: 32, justifyContent: 'center', paddingHorizontal: 8 },
  seeAllText: { color: palette.accent, fontSize: 12, fontWeight: '800' },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 8, borderRadius: 14, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
  rowIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: palette.accentSoft },
  rowBody: { flex: 1, minWidth: 0 },
  rowTitle: { color: palette.text, fontSize: 14, fontWeight: '700' },
  rowMeta: { color: palette.textMuted, fontSize: 12, marginTop: 2 },
  errorText: { color: '#B42318', fontSize: 12, textAlign: 'center', marginTop: 8 },
});
