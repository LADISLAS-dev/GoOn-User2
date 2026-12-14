import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import GoonSwitch from '../components/GoonSwitch';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowLeft, Bell, Check, ChevronLeft, ChevronRight, Gift, Info, Search, ShieldCheck, Sparkles, Ticket, Trash2, X } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import TopStrip from '../components/TopStrip';
import {
  deleteGoOnRewardsNotification, deleteGoOnRewardsNotifications, getGoOnRewardsNotifications,
  getGoOnRewardsPreferences, markAllGoOnRewardsNotificationsRead, markGoOnRewardsNotificationRead, updateGoOnRewardsPreferences,
} from '../services/api';

const CATEGORIES = ['all', 'points', 'bonus', 'rewards', 'verification', 'promotions', 'system'];
const PREFERENCE_ROWS = [
  ['rewardsPush', 'Notifications push', 'Push notifications'],
  ['rewardsInApp', 'Dans l’application', 'In the app'],
  ['rewardsPromotions', 'Promotions', 'Promotions'],
  ['rewardsExpiryReminders', 'Rappels d’expiration', 'Expiry reminders'],
  ['rewardsBonus', 'Bonus', 'Bonus'],
  ['rewardsNewRewards', 'Nouvelles récompenses', 'New rewards'],
];

function iconFor(category) {
  if (category === 'points' || category === 'bonus') return Sparkles;
  if (category === 'rewards') return Ticket;
  if (category === 'verification') return ShieldCheck;
  if (category === 'promotions') return Gift;
  return Bell;
}

export default function GoOnRewardsNotificationsScreen({ navigation }) {
  const { activeLanguage } = useLanguage();
  const { colors, isDark } = useTheme();
  const french = activeLanguage === 'fr';
  const palette = GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'];
  const styles = createStyles(colors, palette);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [unreadCount, setUnreadCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [preferences, setPreferences] = useState(null);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [selected, setSelected] = useState([]);
  const [busyId, setBusyId] = useState('');

  const copy = french ? {
    title: 'Notifications Rewards', back: 'Retour', all: 'Toutes', unread: 'Non lues', search: 'Rechercher', retry: 'Réessayer',
    empty: 'Aucune notification pour le moment.', emptyFiltered: 'Aucune notification ne correspond à ce filtre.',
    emptyHint: 'Tes gains et tes réservations apparaîtront ici.', clear: 'Effacer les filtres', error: 'Impossible de charger les notifications.',
    markAll: 'Tout marquer comme lu', preferences: 'Préférences', deleteOne: 'Supprimer', select: 'Sélectionner', cancel: 'Annuler',
    deleteSelected: 'Supprimer la sélection', read: 'Lue', page: 'Page', of: 'sur', deleteError: 'Impossible de supprimer cette notification.',
    prefsError: 'Impossible d’enregistrer cette préférence.', categories: { all: 'Toutes', points: 'Points', bonus: 'Bonus', rewards: 'Récompenses', verification: 'Vérifications', promotions: 'Promotions', system: 'Système' },
  } : {
    title: 'Rewards notifications', back: 'Back', all: 'All', unread: 'Unread', search: 'Search', retry: 'Retry',
    empty: 'No notification yet.', emptyFiltered: 'No notification matches this filter.', emptyHint: 'Your points and reservations will appear here.',
    clear: 'Clear filters', error: 'Unable to load notifications.', markAll: 'Mark all as read', preferences: 'Preferences', deleteOne: 'Delete',
    select: 'Select', cancel: 'Cancel', deleteSelected: 'Delete selected', read: 'Read', page: 'Page', of: 'of',
    deleteError: 'Unable to delete this notification.', prefsError: 'Unable to save this preference.',
    categories: { all: 'All', points: 'Points', bonus: 'Bonus', rewards: 'Rewards', verification: 'Verifications', promotions: 'Promotions', system: 'System' },
  };

  const load = useCallback(async ({ silent = false, nextPage = page, nextCategory = category, nextSearch = search, nextUnread = unreadOnly } = {}) => {
    if (silent) setRefreshing(true); else setLoading(true);
    try {
      const result = await getGoOnRewardsNotifications({
        page: nextPage, limit: 20,
        ...(nextCategory !== 'all' ? { category: nextCategory } : {}),
        ...(nextSearch ? { q: nextSearch } : {}),
        ...(nextUnread ? { unread: 1 } : {}),
      });
      setItems(result.notifications || []);
      setPages(result.pagination?.pages || 1);
      setPage(result.pagination?.page || nextPage);
      setUnreadCount(result.unreadCount || 0);
      setError('');
      setSelected([]);
    } catch (loadError) {
      setError(loadError?.response?.data?.error || copy.error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [page, category, search, unreadOnly, copy.error]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const openPreferences = async () => {
    if (preferences) { setPreferences(null); return; }
    try { setPreferences(await getGoOnRewardsPreferences()); } catch (_) { setPreferences({}); }
  };

  const togglePreference = async (key) => {
    if (savingPreferences) return;
    const next = { ...(preferences || {}), [key]: !(preferences || {})[key] };
    setPreferences(next);
    setSavingPreferences(true);
    try {
      setPreferences(await updateGoOnRewardsPreferences({ [key]: next[key] }));
    } catch (preferenceError) {
      Alert.alert(copy.preferences, preferenceError?.response?.data?.error || copy.prefsError);
      await openPreferences();
    } finally { setSavingPreferences(false); }
  };

  const openNotification = async (item) => {
    if (!item.read) {
      setItems((current) => current.map((row) => (String(row._id) === String(item._id) ? { ...row, read: true } : row)));
      setUnreadCount((count) => Math.max(0, count - 1));
      markGoOnRewardsNotificationRead(item._id).catch(() => {});
    }
    const offerId = item.metadata?.offerId;
    if (item.deepLink === 'GoOnRewardDetail' && offerId) navigation.navigate('GoOnRewardDetail', { offerId: String(offerId) });
    else if (item.deepLink === 'GoOnRewardsClaims') navigation.navigate('GoOnRewardsClaims');
    else navigation.navigate('GoOnRewards');
  };

  const removeOne = async (item) => {
    if (busyId) return;
    setBusyId(String(item._id));
    try {
      await deleteGoOnRewardsNotification(item._id);
      setItems((current) => current.filter((row) => String(row._id) !== String(item._id)));
      if (!item.read) setUnreadCount((count) => Math.max(0, count - 1));
    } catch (deleteError) {
      Alert.alert(copy.title, deleteError?.response?.data?.error || copy.deleteError);
    } finally { setBusyId(''); }
  };

  const removeSelected = async () => {
    if (!selected.length) return;
    try {
      await deleteGoOnRewardsNotifications(selected);
      setSelected([]);
      await load({ silent: true });
    } catch (deleteError) {
      Alert.alert(copy.title, deleteError?.response?.data?.error || copy.deleteError);
    }
  };

  const filterChips = (
    <View style={styles.chipsRow}>
      {CATEGORIES.map((key) => <Pressable key={key} onPress={() => { setCategory(key); load({ nextPage: 1, nextCategory: key }); }} accessibilityRole="button" accessibilityState={{ selected: category === key }} style={[styles.chip, category === key && styles.chipActive]}>
        <Text style={[styles.chipText, category === key && styles.chipTextActive]}>{copy.categories[key]}</Text>
      </Pressable>)}
      <Pressable onPress={() => { setUnreadOnly(!unreadOnly); load({ nextPage: 1, nextUnread: !unreadOnly }); }} accessibilityRole="button" accessibilityState={{ selected: unreadOnly }} style={[styles.chip, unreadOnly && styles.chipActive]}>
        <Text style={[styles.chipText, unreadOnly && styles.chipTextActive]}>{copy.unread}{unreadCount ? ` · ${unreadCount}` : ''}</Text>
      </Pressable>
    </View>
  );

  const header = (
    <>
      <View style={styles.toolbar}>
        <View style={styles.searchWrap}>
          <Search size={16} color={colors.muted} />
          <TextInput value={search} onChangeText={setSearch} onSubmitEditing={() => load({ nextPage: 1, nextSearch: search })} placeholder={copy.search} placeholderTextColor={colors.muted} style={styles.searchInput} accessibilityLabel={copy.search} returnKeyType="search" />
          {search ? <Pressable onPress={() => { setSearch(''); load({ nextPage: 1, nextSearch: '' }); }} accessibilityRole="button" accessibilityLabel={copy.clear}><X size={16} color={colors.muted} /></Pressable> : null}
        </View>
        <Pressable onPress={openPreferences} accessibilityRole="button" accessibilityLabel={copy.preferences} style={styles.iconButton}><Info size={18} color={colors.text} /></Pressable>
      </View>
      {preferences ? <View style={styles.prefs}>
        {PREFERENCE_ROWS.map(([key, labelFr, labelEn]) => <View key={key} style={styles.prefRow}>
          <Text style={styles.prefLabel}>{french ? labelFr : labelEn}</Text>
          <GoonSwitch value={preferences[key] !== false} onValueChange={() => togglePreference(key)} disabled={savingPreferences} accessibilityLabel={french ? labelFr : labelEn} />
        </View>)}
      </View> : null}
      {filterChips}
      <View style={styles.actions}>
        <Pressable onPress={async () => { await markAllGoOnRewardsNotificationsRead().catch(() => {}); setItems((current) => current.map((row) => ({ ...row, read: true }))); setUnreadCount(0); }} accessibilityRole="button" style={styles.linkButton}><Check size={14} color={colors.tintText} /><Text style={styles.linkText}>{copy.markAll}</Text></Pressable>
        <Pressable onPress={() => setSelected(selected.length ? [] : items.filter((row) => !row.read).map((row) => String(row._id)))} accessibilityRole="button" style={styles.linkButton}><Text style={styles.linkText}>{selected.length ? copy.cancel : copy.select}</Text></Pressable>
      </View>
      {selected.length ? <Pressable onPress={removeSelected} accessibilityRole="button" style={styles.deleteBar}><Trash2 size={15} color={colors.text} /><Text style={styles.deleteBarText}>{copy.deleteSelected} ({selected.length})</Text></Pressable> : null}
    </>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <TopStrip color={colors.surface} />
      <View style={styles.header}>
        <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={copy.back} style={styles.iconButton}><ArrowLeft size={20} color={colors.text} /></Pressable>
        <Text style={styles.title}>{copy.title}</Text>
        <View style={styles.badge}><Text style={styles.badgeText}>{unreadCount}</Text></View>
      </View>
      {loading && !items.length ? <ActivityIndicator style={styles.loader} color={colors.pink} /> : error ? (
        <View style={styles.state}><Text style={styles.stateText}>{error}</Text><Pressable onPress={() => load()} accessibilityRole="button" style={styles.primary}><Text style={styles.primaryText}>{copy.retry}</Text></Pressable></View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => String(item._id)}
          contentContainerStyle={styles.content}
          ListHeaderComponent={header}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load({ silent: true })} tintColor={colors.pink} />}
          renderItem={({ item }) => {
            const Icon = iconFor(item.category);
            const isSelected = selected.includes(String(item._id));
            return <Pressable onPress={() => (selected.length ? setSelected((current) => current.includes(String(item._id)) ? current.filter((id) => id !== String(item._id)) : [...current, String(item._id)]) : openNotification(item))} accessibilityRole="button" accessibilityLabel={`${item.title}${item.read ? '' : ` · ${copy.unread}`}`} style={[styles.row, !item.read && styles.rowUnread]}>
              <View style={[styles.rowIcon, !item.read && styles.rowIconUnread]}><Icon size={18} color={colors.tintText} /></View>
              <View style={styles.rowCopy}>
                <Text style={styles.rowTitle}>{item.title}</Text>
                <Text style={styles.rowMessage} numberOfLines={2}>{item.message}</Text>
                <Text style={styles.rowDate}>{new Date(item.createdAt).toLocaleString(french ? 'fr-FR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' })}</Text>
              </View>
              {isSelected ? <Check size={18} color={colors.tintText} /> : <Pressable onPress={() => removeOne(item)} accessibilityRole="button" accessibilityLabel={copy.deleteOne} hitSlop={8}><Trash2 size={16} color={colors.muted} /></Pressable>}
            </Pressable>;
          }}
          ListEmptyComponent={<View style={styles.state}>
            <Bell size={26} color={colors.muted} />
            <Text style={styles.stateText}>{category === 'all' && !search && !unreadOnly ? copy.empty : copy.emptyFiltered}</Text>
            <Text style={styles.stateHint}>{copy.emptyHint}</Text>
            {category !== 'all' || search || unreadOnly ? <Pressable onPress={() => { setCategory('all'); setSearch(''); setUnreadOnly(false); load({ nextPage: 1, nextCategory: 'all', nextSearch: '', nextUnread: false }); }} accessibilityRole="button" style={styles.primary}><Text style={styles.primaryText}>{copy.clear}</Text></Pressable> : null}
          </View>}
          ListFooterComponent={pages > 1 ? <View style={styles.pager}>
            <Pressable onPress={() => load({ nextPage: Math.max(1, page - 1) })} disabled={page <= 1} accessibilityRole="button" style={[styles.pagerButton, page <= 1 && styles.disabled]}><ChevronLeft size={16} color={colors.text} /></Pressable>
            <Text style={styles.pagerText}>{copy.page} {page} {copy.of} {pages}</Text>
            <Pressable onPress={() => load({ nextPage: Math.min(pages, page + 1) })} disabled={page >= pages} accessibilityRole="button" style={[styles.pagerButton, page >= pages && styles.disabled]}><ChevronRight size={16} color={colors.text} /></Pressable>
          </View> : null}
        />
      )}
    </SafeAreaView>
  );
}

function createStyles(colors, palette) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.background },
    header: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm, paddingHorizontal: GOON_DESIGN_TOKENS.spacing.md, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
    iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.surfaceRaised },
    title: { flex: 1, color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.subtitle, fontWeight: '800' },
    badge: { minWidth: 26, height: 26, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center', borderRadius: GOON_DESIGN_TOKENS.radius.pill, backgroundColor: colors.pink },
    badgeText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
    content: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: GOON_DESIGN_TOKENS.spacing.md, gap: GOON_DESIGN_TOKENS.spacing.xs, flexGrow: 1 },
    toolbar: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.xs, marginBottom: GOON_DESIGN_TOKENS.spacing.xs },
    searchWrap: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.xs, paddingHorizontal: GOON_DESIGN_TOKENS.spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.surface },
    searchInput: { flex: 1, minHeight: 42, color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body },
    prefs: { padding: GOON_DESIGN_TOKENS.spacing.sm, borderRadius: GOON_DESIGN_TOKENS.radius.card, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginBottom: GOON_DESIGN_TOKENS.spacing.xs },
    prefRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    prefLabel: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body },
    chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: GOON_DESIGN_TOKENS.spacing.xs },
    chip: { minHeight: 34, justifyContent: 'center', paddingHorizontal: GOON_DESIGN_TOKENS.spacing.sm, borderRadius: GOON_DESIGN_TOKENS.radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    chipActive: { backgroundColor: colors.tint, borderColor: colors.tintText },
    chipText: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '700' },
    chipTextActive: { color: colors.tintText },
    actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: GOON_DESIGN_TOKENS.spacing.xs },
    linkButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4 },
    linkText: { color: colors.tintText, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '700' },
    deleteBar: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.surfaceRaised },
    deleteBarText: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '700' },
    row: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm, minHeight: 74, padding: GOON_DESIGN_TOKENS.spacing.sm, borderRadius: GOON_DESIGN_TOKENS.radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    rowUnread: { borderColor: colors.tintText },
    rowIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.surfaceRaised },
    rowIconUnread: { backgroundColor: colors.tint },
    rowCopy: { flex: 1, gap: 2 },
    rowTitle: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '700' },
    rowMessage: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption, lineHeight: 17 },
    rowDate: { color: colors.muted, fontSize: 11 },
    state: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm, padding: GOON_DESIGN_TOKENS.spacing.xl },
    stateText: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, textAlign: 'center', fontWeight: '700' },
    stateHint: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption, textAlign: 'center', lineHeight: 18 },
    primary: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: GOON_DESIGN_TOKENS.spacing.md, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.pink },
    primaryText: { color: '#FFFFFF', fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '800' },
    pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm, paddingVertical: GOON_DESIGN_TOKENS.spacing.md },
    pagerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: GOON_DESIGN_TOKENS.radius.control, borderWidth: 1, borderColor: colors.border },
    pagerText: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption },
    disabled: { opacity: 0.4 },
    loader: { marginTop: GOON_DESIGN_TOKENS.spacing.xl },
  });
}
