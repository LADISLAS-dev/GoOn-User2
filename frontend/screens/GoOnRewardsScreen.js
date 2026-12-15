import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { AlertTriangle, ArrowDownLeft, ArrowLeft, ArrowUpRight, Bell, ChevronDown, ChevronRight, Clock3, Gift, Search, Sparkles, Store, Ticket, WalletCards, X } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import { getGoOnRewardOffers, getGoOnRewardsHistory, getGoOnRewardsNotifications, getGoOnRewardsOverview } from '../services/api';
import TopStrip from '../components/TopStrip';

const BONUS_SOURCES = ['signup', 'profile_complete', 'visit_confirmed', 'review', 'referral', 'challenge'];
const PAGE_SIZE = 20;

export default function GoOnRewardsScreen({ navigation }) {
  const { activeLanguage } = useLanguage();
  const { colors, isDark } = useTheme();
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offers, setOffers] = useState([]);
  const [guideOpen, setGuideOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [offersError, setOffersError] = useState('');
  const [historyFilter, setHistoryFilter] = useState('all');
  const [historySearch, setHistorySearch] = useState('');
  const [history, setHistory] = useState(null);
  const [historyCursor, setHistoryCursor] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyDone, setHistoryDone] = useState(false);
  const [catalogFilter, setCatalogFilter] = useState('all');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const fade = useRef(new Animated.Value(0)).current;
  const french = activeLanguage === 'fr';
  const palette = GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'];
  const styles = createStyles(colors, palette);

  const copy = french
    ? {
      title: 'GoOn Rewards', balance: 'Points disponibles', earned: 'Points gagnés', spent: 'Points utilisés', expired: 'Points expirés', week: 'Cette semaine',
      lastActivity: 'Dernière activité', history: 'Historique', empty: 'Tes premiers points apparaîtront ici après un achat payé éligible.',
      offers: 'Récompenses des commerces', offersEmpty: 'Aucune récompense disponible pour le moment.', offersError: 'Impossible de charger les récompenses.',
      searchOffers: 'Rechercher une récompense', searchHistory: 'Rechercher une opération', redeem: 'Échanger', redeemConfirm: 'Réserver cette récompense avec tes GoOn Points ?',
      codeTitle: 'Présente ce code en boutique', reserved: 'Récompense réservée', alreadyReserved: 'Une réservation active existe déjà. Utilise le code précédemment affiché.',
      earn: 'Points gagnés', spend: 'Points utilisés', reverse: 'Points rendus', expire: 'Points expirés', adjust: 'Ajustement',
      retry: 'Réessayer', error: 'Impossible de charger GoOn Rewards.', redeemError: 'Impossible de réserver cette récompense.',
      insufficient: 'Points insuffisants', soldOut: 'Épuisé', reservations: 'Réservations en cours', validUntil: 'Valable jusqu’à', expiredReservation: 'Réservation expirée',
      rewardDetail: 'Récompense réservée', rewardReturned: 'Points rendus après expiration', adjustCredit: 'Ajustement crédité', adjustDebit: 'Ajustement débité',
      filters: { all: 'Tous', earn: 'Gains', spend: 'Dépenses', expire: 'Expirations', adjust: 'Ajustements', bonus: 'Bonus' },
      catalogAll: 'Toutes', catalogAffordable: 'Abordables', catalogSoldOut: 'Épuisées', catalogReserved: 'Réservée',
      conditions: 'Conditions', quantity: 'Quantité restante', validity: 'Validité', cost: 'Coût', hide: 'Masquer', details: 'Détails',
      loadMore: 'Charger plus', endOfHistory: 'Fin de l’historique', showCode: 'Code de réservation', guideTitle: 'Comment fonctionnent les Rewards ?',
      noResults: 'Aucune opération ne correspond à ce filtre.', historyError: 'Impossible de charger la suite de l’historique.',
    }
    : {
      title: 'GoOn Rewards', balance: 'Available points', earned: 'Points earned', spent: 'Points used', expired: 'Points expired', week: 'This week',
      lastActivity: 'Last activity', history: 'History', empty: 'Your first points will appear here after an eligible paid order.',
      offers: 'Rewards from businesses', offersEmpty: 'No rewards are available yet.', offersError: 'Unable to load rewards.',
      searchOffers: 'Search a reward', searchHistory: 'Search an operation', redeem: 'Redeem', redeemConfirm: 'Reserve this reward using your GoOn Points?',
      codeTitle: 'Show this code in store', reserved: 'Reward reserved', alreadyReserved: 'An active reservation already exists. Use the code previously shown.',
      earn: 'Points earned', spend: 'Points used', reverse: 'Points returned', expire: 'Points expired', adjust: 'Adjustment',
      retry: 'Retry', error: 'Unable to load GoOn Rewards.', redeemError: 'Unable to reserve this reward.',
      insufficient: 'Not enough points', soldOut: 'Sold out', reservations: 'Active reservations', validUntil: 'Valid until', expiredReservation: 'Reservation expired',
      rewardDetail: 'Reward reserved', rewardReturned: 'Points returned after expiry', adjustCredit: 'Points added by GoOn', adjustDebit: 'Points removed by GoOn',
      filters: { all: 'All', earn: 'Earned', spend: 'Spent', expire: 'Expired', adjust: 'Adjustments', bonus: 'Bonus' },
      catalogAll: 'All', catalogAffordable: 'Affordable', catalogSoldOut: 'Sold out', catalogReserved: 'Reserved',
      conditions: 'Conditions', quantity: 'Quantity left', validity: 'Validity', cost: 'Cost', hide: 'Hide', details: 'Details',
      loadMore: 'Load more', endOfHistory: 'End of history', showCode: 'Reservation code', guideTitle: 'How do Rewards work?',
      noResults: 'No operation matches this filter.', historyError: 'Unable to load more history.',
    };

  const guide = french ? {
    title: 'Comment fonctionnent les Rewards ?',
    steps: [
      { title: '1. Gagne des GoOn Points', body: 'Connecte-toi et paie dans GoOn une commande éligible de restaurant ou de boutique, ou un rendez-vous en ligne. Les points sont crédités après le paiement, selon les règles du programme et le montant éligible. Les frais de livraison et les pourboires ne comptent pas.' },
      { title: '2. Choisis une récompense', body: 'Consulte les offres des commerces, leur coût en points et leurs conditions. Ton solde GoOn Points est commun aux commerces participants. Les offres peuvent être limitées en quantité ou dans le temps.' },
      { title: '3. Réserve et présente ton code', body: 'Si tu as assez de points, appuie sur Échanger et confirme. Les points sont déduits et un code s’affiche : présente-le au commerce indiqué pour qu’il valide ta récompense. Le code reste visible dans « Réservations en cours ».' },
      { title: '4. Utilise-le dans les 30 minutes', body: 'La réservation expire après 30 minutes si le commerce ne valide pas le code. Les points sont alors rendus à ton solde lors de l’actualisation de Rewards. Un code expiré ou déjà utilisé ne peut pas être validé.' },
      { title: 'Suis ton activité', body: 'Ton solde indique les points disponibles. L’historique affiche les gains, les points utilisés, les expirations et les ajustements. Les GoOn Points sont distincts des points de fidélité propres à chaque commerce.' },
    ],
  } : {
    title: 'How do Rewards work?',
    steps: [
      { title: '1. Earn GoOn Points', body: 'Sign in and pay in GoOn for an eligible restaurant or retail order, or an online appointment. Points are credited after payment based on the program rules and eligible amount. Delivery fees and tips do not count.' },
      { title: '2. Choose a reward', body: 'Browse business offers, their points cost and conditions. Your GoOn Points balance can be used across participating businesses. Offers may be limited by quantity or time.' },
      { title: '3. Reserve and show your code', body: 'If you have enough points, tap Redeem and confirm. The points are deducted and a code appears: show it to the listed business to validate your reward. The code stays visible in Active reservations.' },
      { title: '4. Use it within 30 minutes', body: 'The reservation expires after 30 minutes if the business does not validate the code. Your points are returned to your balance when Rewards refreshes. An expired or already used code cannot be validated.' },
      { title: '5. Track your activity', body: 'Your balance shows the points available. History shows points earned, used, expired and adjusted. GoOn Points are separate from each business’s own loyalty points.' },
    ],
  };

  const load = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true); else setLoading(true);
    try {
      const [walletResult, offerResult, notificationResult] = await Promise.allSettled([
        getGoOnRewardsOverview(), getGoOnRewardOffers(), getGoOnRewardsNotifications({ limit: 1 }),
      ]);
      if (walletResult.status === 'rejected') throw walletResult.reason;
      setOverview(walletResult.value);
      setOffers(offerResult.status === 'fulfilled' ? offerResult.value : []);
      setOffersError(offerResult.status === 'rejected' ? (offerResult.reason?.response?.data?.error || copy.offersError) : '');
      setUnreadNotifications(notificationResult.status === 'fulfilled' ? Number(notificationResult.value?.unreadCount || 0) : 0);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || copy.error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [copy.error, copy.offersError]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  useEffect(() => {
    if (!overview) return;
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [overview, fade]);

  const transactions = [...(overview?.transactions || []), ...(history || [])];
  const activeFilter = historyFilter || 'all';
  const searchTerm = String(historySearch || '').trim().toLowerCase();
  const debitOf = (item) => ['spend', 'expire'].includes(item.type) || (item.type === 'adjust' && item.direction === 'debit');
  const labelOf = (item) => {
    if (item.type === 'adjust') return item.direction === 'debit' ? copy.adjustDebit : copy.adjustCredit;
    return { earn: copy.earn, spend: copy.spend, reverse: copy.reverse, expire: copy.expire }[item.type] || copy.adjust;
  };
  const detailOf = (item) => {
    if (item.sourceType === 'reward' && item.type === 'spend') return copy.rewardDetail;
    if (item.sourceType === 'reward' && item.type === 'reverse') return copy.rewardReturned;
    return item.description || 'GoOn Rewards';
  };
  const matchesFilter = (item) => {
    if (activeFilter === 'all') return true;
    if (activeFilter === 'bonus') return item.type === 'earn' && BONUS_SOURCES.includes(item.sourceType);
    return item.type === activeFilter;
  };
  const visibleTransactions = transactions.filter((item) => matchesFilter(item)
    && (!searchTerm || `${labelOf(item)} ${detailOf(item)} ${item.sourceType || ''}`.toLowerCase().includes(searchTerm)));

  const availablePoints = Number(overview?.availablePoints || 0);
  const lastActivity = transactions[0]?.createdAt;
  const pendingReservations = overview?.activeRedemptions || [];
  const reservedOfferIds = new Set(pendingReservations.map((reservation) => String(reservation.offerId || '')));
  const catalogTerm = String(catalogSearch || '').trim().toLowerCase();
  const offersList = (offers || []).filter((offer) => {
    const matchesCatalog = {
      all: true,
      affordable: availablePoints >= Number(offer.pointsCost || 0),
      soldOut: offer.quantityRemaining === 0,
    }[catalogFilter || 'all'];
    return matchesCatalog !== false && (!catalogTerm || `${offer.title || ''} ${offer.company?.name || ''}`.toLowerCase().includes(catalogTerm));
  });

  const loadMoreHistory = async () => {
    if (historyLoading || historyDone) return;
    const before = historyCursor || transactions.at(-1)?._id;
    if (!before) return;
    setHistoryLoading(true);
    try {
      const page = await getGoOnRewardsHistory({ before, limit: PAGE_SIZE });
      setHistory([...(history || []), ...(page.data || [])]);
      setHistoryCursor(page.nextCursor);
      if (!page.nextCursor) setHistoryDone(true);
    } catch (_) {
      setHistoryDone(true);
    } finally {
      setHistoryLoading(false);
    }
  };

  const header = (
    <>
      <Animated.View style={[styles.balancePanel, { opacity: fade }]}>
        <View style={styles.balanceHeading}><WalletCards size={19} color={colors.tintText} /><Text style={styles.balanceLabel}>{copy.balance}</Text></View>
        <Text accessibilityLabel={`${availablePoints} ${copy.balance}`} style={styles.balance}>{availablePoints.toLocaleString(french ? 'fr-FR' : 'en-US')}</Text>
        <Text style={styles.pointsUnit}>GoOn Points</Text>
        <View style={styles.metricsRow}>
          <View style={styles.metric}><Text style={styles.metricLabel}>{copy.earned}</Text><Text style={styles.metricValue}>{Number(overview?.lifetimeEarnedPoints || 0).toLocaleString(french ? 'fr-FR' : 'en-US')}</Text></View>
          <View style={styles.metric}><Text style={styles.metricLabel}>{copy.spent}</Text><Text style={styles.metricValue}>{Number(overview?.lifetimeSpentPoints || 0).toLocaleString(french ? 'fr-FR' : 'en-US')}</Text></View>
          <View style={styles.metric}><Text style={styles.metricLabel}>{copy.expired}</Text><Text style={styles.metricValue}>{Number(overview?.lifetimeExpiredPoints || 0).toLocaleString(french ? 'fr-FR' : 'en-US')}</Text></View>
          <View style={styles.metric}><Text style={styles.metricLabel}>{copy.week}</Text><Text style={[styles.metricValue, styles.metricGood]}>+{Number(overview?.earnedThisWeek || 0).toLocaleString(french ? 'fr-FR' : 'en-US')}</Text></View>
        </View>
        <View style={styles.panelFooter}><Clock3 size={15} color={colors.muted} /><Text style={styles.panelFooterText}>{copy.lastActivity} · {lastActivity ? new Date(lastActivity).toLocaleDateString(french ? 'fr-FR' : 'en-US', { day: 'numeric', month: 'short' }) : '—'}</Text></View>
        <Pressable onPress={() => navigation.navigate('GoOnRewardsClaims')} accessibilityRole="button" style={styles.missingLink}><Text style={styles.linkText}>{french ? 'Je n’ai pas reçu mes points' : 'I did not get my points'}</Text><ChevronRight size={15} color={colors.tintText} /></Pressable>
      </Animated.View>

      {pendingReservations.length ? <View style={styles.reservations}>
        <Text style={styles.sectionTitle}>{copy.reservations}</Text>
        {pendingReservations.map((reservation) => {
          const expired = new Date(reservation.expiresAt).getTime() <= Date.now();
          return <View key={String(reservation._id)} style={styles.reservation}>
            <View style={styles.reservationCopy}>
              <Text style={styles.reservationTitle}>{reservation.offerTitle || copy.reserved}</Text>
              <Text style={styles.reservationMeta}>{[reservation.companyName, `${Number(reservation.pointsSpent || 0)} pts`].filter(Boolean).join(' · ')}</Text>
              <Text style={expired ? styles.reservationExpired : styles.reservationMeta}>
                {expired ? copy.expiredReservation : `${copy.validUntil} ${new Date(reservation.expiresAt).toLocaleTimeString(french ? 'fr-FR' : 'en-US', { hour: '2-digit', minute: '2-digit' })}`}
              </Text>
            </View>
            {!expired && reservation.redemptionCode ? <View style={styles.codeBox}><Text style={styles.codeLabel}>{copy.showCode}</Text><Text style={styles.reservationCode}>{reservation.redemptionCode}</Text></View> : null}
          </View>;
        })}
      </View> : null}

      <View style={styles.guide}>
        <Pressable onPress={() => setGuideOpen((open) => !open)} accessibilityRole="button" accessibilityState={{ expanded: Boolean(guideOpen) }} style={styles.guideToggle}>
          <View style={styles.guideHeading}><Sparkles size={18} color={colors.tintText} /><Text style={styles.guideTitle}>{guide.title}</Text></View>
          <ChevronDown size={20} color={colors.muted} style={guideOpen ? styles.guideChevronOpen : undefined} />
        </Pressable>
        {guideOpen ? <View style={styles.guideContent}>{guide.steps.map((step) => <View key={step.title} style={styles.guideStep}><Text style={styles.guideStepTitle}>{step.title}</Text><Text style={styles.guideStepBody}>{step.body}</Text></View>)}</View> : null}
      </View>

      <View style={styles.sectionHead}><Text style={styles.sectionTitle}>{copy.offers}</Text><Text style={styles.sectionCount}>{offersList.length}</Text></View>
      <View style={styles.searchWrap}>
        <Search size={16} color={colors.muted} />
        <TextInput value={catalogSearch || ''} onChangeText={setCatalogSearch} placeholder={copy.searchOffers} placeholderTextColor={colors.muted} style={styles.searchInput} accessibilityLabel={copy.searchOffers} />
        {catalogSearch ? <Pressable onPress={() => setCatalogSearch('')} accessibilityRole="button" accessibilityLabel={french ? 'Effacer la recherche' : 'Clear search'}><X size={16} color={colors.muted} /></Pressable> : null}
      </View>
      <View style={styles.chipsRow}>
        {[['all', copy.catalogAll], ['affordable', copy.catalogAffordable], ['soldOut', copy.catalogSoldOut]].map(([key, label]) => <Pressable key={key} onPress={() => setCatalogFilter(key)} accessibilityRole="button" accessibilityState={{ selected: (catalogFilter || 'all') === key }} style={[styles.chip, (catalogFilter || 'all') === key && styles.chipActive]}>
          <Text style={[styles.chipText, (catalogFilter || 'all') === key && styles.chipTextActive]}>{label}</Text>
        </Pressable>)}
      </View>

      {offersError ? <View style={styles.inlineError}><AlertTriangle size={16} color={colors.muted} /><Text style={styles.inlineErrorText}>{offersError}</Text><Pressable onPress={() => load({ silent: true })} accessibilityRole="button"><Text style={styles.linkText}>{copy.retry}</Text></Pressable></View>
        : offersList.length ? offersList.map((offer) => {
          const cost = Number(offer.pointsCost || 0);
          const canRedeem = availablePoints >= cost;
          const soldOut = offer.quantityRemaining === 0;
          const reserved = reservedOfferIds.has(String(offer._id));
          const reason = reserved ? copy.catalogReserved : soldOut ? copy.soldOut : !canRedeem ? copy.insufficient : '';
          return <Pressable key={String(offer._id)} onPress={() => navigation.navigate('GoOnRewardDetail', { offerId: String(offer._id) })} accessibilityRole="button" accessibilityLabel={`${offer.title} · ${offer.company?.name || 'GoOn'}`} style={styles.offer}>
            <View style={styles.offerIcon}><Store size={18} color={colors.tintText} /></View>
            <View style={styles.offerCopy}>
              <Text style={styles.offerTitle}>{offer.title}</Text>
              <Text style={styles.offerBusiness}>{offer.company?.name || 'GoOn'}</Text>
              {offer.description ? <Text style={styles.offerDescription} numberOfLines={2}>{offer.description}</Text> : null}
              <View style={styles.offerBadges}>
                <View style={styles.offerCostPill}><Ticket size={12} color={colors.tintText} /><Text style={styles.offerCostText}>{cost.toLocaleString(french ? 'fr-FR' : 'en-US')} pts</Text></View>
                {reason ? <Text style={styles.offerReason}>{reason}</Text> : null}
              </View>
            </View>
            <ChevronRight size={18} color={colors.muted} />
          </Pressable>;
        }) : <Text style={styles.offersEmpty}>{copy.offersEmpty}</Text>}

      <View style={styles.sectionHead}><Text style={styles.sectionTitle}>{copy.history}</Text><Text style={styles.sectionCount}>{visibleTransactions.length}</Text></View>
      <View style={styles.searchWrap}>
        <Search size={16} color={colors.muted} />
        <TextInput value={historySearch || ''} onChangeText={setHistorySearch} placeholder={copy.searchHistory} placeholderTextColor={colors.muted} style={styles.searchInput} accessibilityLabel={copy.searchHistory} />
        {historySearch ? <Pressable onPress={() => setHistorySearch('')} accessibilityRole="button" accessibilityLabel={french ? 'Effacer la recherche' : 'Clear search'}><X size={16} color={colors.muted} /></Pressable> : null}
      </View>
      <View style={styles.chipsRow}>
        {Object.entries(copy.filters).map(([key, label]) => <Pressable key={key} onPress={() => setHistoryFilter(key)} accessibilityRole="button" accessibilityState={{ selected: activeFilter === key }} style={[styles.chip, activeFilter === key && styles.chipActive]}>
          <Text style={[styles.chipText, activeFilter === key && styles.chipTextActive]}>{label}</Text>
        </Pressable>)}
      </View>
    </>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <TopStrip color={colors.surface} />
      <View style={styles.header}>
        <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={french ? 'Retour' : 'Back'} style={styles.back}><ArrowLeft size={20} color={colors.text} /></Pressable>
        <View style={styles.headerCopy}><Text style={styles.title}>{copy.title}</Text></View>
        <Pressable onPress={() => navigation.navigate('GoOnRewardsNotifications')} accessibilityRole="button" accessibilityLabel={french ? 'Notifications Rewards' : 'Rewards notifications'} style={styles.bell}>
          <Bell size={20} color={colors.text} />
          {Number(unreadNotifications) > 0 ? <View style={styles.bellBadge}><Text style={styles.bellBadgeText}>{Number(unreadNotifications) > 9 ? '9+' : unreadNotifications}</Text></View> : null}
        </Pressable>
        <Pressable onPress={() => navigation.navigate('GoOnPremium')} accessibilityRole="button" accessibilityLabel={french ? 'Ouvrir GoOn Premium' : 'Open GoOn Premium'} style={styles.premiumEntry}>
          <Sparkles size={15} color={colors.tintText} />
          <Text style={styles.premiumEntryText}>Premium</Text>
        </Pressable>
      </View>
      {loading && !overview ? <WalletSkeleton styles={styles} colors={colors} /> : error ? (
        <View style={styles.emptyState}><AlertTriangle size={26} color={colors.muted} /><Text style={styles.emptyText}>{error}</Text><Pressable onPress={() => load()} style={styles.retry} accessibilityRole="button"><Text style={styles.linkText}>{copy.retry}</Text></Pressable></View>
      ) : (
        <FlatList
          data={visibleTransactions}
          keyExtractor={(item) => String(item._id)}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={Boolean(refreshing)} onRefresh={() => load({ silent: true })} tintColor={colors.pink} />}
          onEndReached={loadMoreHistory}
          onEndReachedThreshold={0.4}
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          windowSize={7}
          ListHeaderComponent={header}
          renderItem={({ item }) => {
            const debit = debitOf(item);
            const Icon = debit ? ArrowUpRight : ArrowDownLeft;
            return <View style={styles.transaction}>
              <View style={[styles.transactionIcon, debit ? styles.spentIcon : styles.earnedIcon]}><Icon size={17} color={debit ? colors.muted : colors.green} /></View>
              <View style={styles.transactionCopy}>
                <Text style={styles.transactionTitle}>{labelOf(item)}</Text>
                <Text style={styles.transactionDate}>{new Date(item.createdAt).toLocaleDateString(french ? 'fr-FR' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })} · {new Date(item.createdAt).toLocaleTimeString(french ? 'fr-FR' : 'en-US', { hour: '2-digit', minute: '2-digit' })}</Text>
                <Text style={styles.transactionDetail}>{detailOf(item)}</Text>
              </View>
              <View style={styles.transactionAmount}>
                <Text style={[styles.pointsDelta, debit && styles.pointsSpent]}>{debit ? '-' : '+'}{Number(item.points || 0).toLocaleString(french ? 'fr-FR' : 'en-US')}</Text>
                <Text style={styles.transactionBalance}>{Number(item.balanceAfter || 0).toLocaleString(french ? 'fr-FR' : 'en-US')}</Text>
              </View>
            </View>;
          }}
          ListEmptyComponent={<View style={styles.emptyState}><Gift size={26} color={colors.muted} /><Text style={styles.emptyText}>{transactions.length ? copy.noResults : copy.empty}</Text></View>}
          ListFooterComponent={transactions.length ? <View style={styles.footer}>
            {historyLoading ? <ActivityIndicator color={colors.pink} /> : historyDone ? <Text style={styles.footerText}>{copy.endOfHistory}</Text> : <Pressable onPress={loadMoreHistory} accessibilityRole="button" style={styles.loadMore}><Text style={styles.linkText}>{copy.loadMore}</Text></Pressable>}
          </View> : null}
        />
      )}
    </SafeAreaView>
  );
}

function WalletSkeleton({ styles }) {
  return <View style={styles.skeletonWrap} accessibilityLabel="Chargement du portefeuille">
    <View style={[styles.skeletonBlock, styles.skeletonBalance]} />
    <View style={styles.skeletonRow}><View style={styles.skeletonTile} /><View style={styles.skeletonTile} /><View style={styles.skeletonTile} /><View style={styles.skeletonTile} /></View>
    <View style={styles.skeletonBlock} />
    <View style={styles.skeletonBlock} />
  </View>;
}

function createStyles(colors, palette) {
  const dark = isDarkPalette(palette);
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.background },
    header: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
    back: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.surfaceRaised },
    headerCopy: { flex: 1 },
    title: { color: colors.text, fontSize: 18, fontWeight: '800', letterSpacing: -0.2 },
    content: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 40, gap: 10, flexGrow: 1 },
    balancePanel: { padding: 20, borderRadius: 20, backgroundColor: dark ? palette.surfaceRaised : palette.surface, borderWidth: 1, borderColor: palette.border },
    bell: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.surfaceRaised },
    premiumEntry: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, borderRadius: 999, backgroundColor: colors.tint },
    premiumEntryText: { color: colors.tintText, fontSize: 12, fontWeight: '800' },
    bellBadge: { position: 'absolute', top: 4, right: 3, minWidth: 17, height: 17, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: colors.pink },
    bellBadgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '800' },
    missingLink: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
    balanceHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    balanceLabel: { color: palette.textMuted, fontSize: 14, fontWeight: '600' },
    balance: { marginTop: 8, color: colors.text, fontSize: 46, lineHeight: 52, fontWeight: '800', letterSpacing: -0.6 },
    pointsUnit: { marginTop: 2, color: palette.textMuted, fontSize: 13 },
    metricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 18 },
    metric: { flexGrow: 1, flexBasis: '45%', gap: 4, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 12, backgroundColor: dark ? palette.surface : palette.surfaceRaised },
    metricLabel: { color: palette.textMuted, fontSize: 12, fontWeight: '600' },
    metricValue: { color: colors.text, fontSize: 16, fontWeight: '800' },
    metricGood: { color: colors.green },
    panelFooter: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 16, marginTop: 18, borderTopWidth: 1, borderTopColor: colors.border },
    panelFooterText: { color: palette.text, fontSize: 12.5, fontWeight: '600' },
    reservations: { gap: 8, marginTop: 12 },
    reservation: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 16, backgroundColor: colors.surface },
    reservationCopy: { flex: 1, gap: 3 },
    reservationTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
    reservationMeta: { color: colors.muted, fontSize: 12 },
    reservationExpired: { color: colors.muted, fontSize: 12, fontWeight: '700' },
    codeBox: { alignItems: 'flex-end', gap: 2 },
    codeLabel: { color: colors.muted, fontSize: 10, fontWeight: '600' },
    reservationCode: { color: colors.tintText, fontSize: 15, fontWeight: '800', letterSpacing: 1 },
    guide: { marginTop: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 16, backgroundColor: colors.surface, overflow: 'hidden' },
    guideToggle: { minHeight: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    guideHeading: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
    guideTitle: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700' },
    guideChevronOpen: { transform: [{ rotate: '180deg' }] },
    guideContent: { paddingHorizontal: 16, paddingBottom: 16, paddingTop: 14, gap: 14, borderTopWidth: 1, borderTopColor: colors.border },
    guideStep: { gap: 4 },
    guideStepTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
    guideStepBody: { color: colors.muted, fontSize: 13, lineHeight: 20 },
    sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22, marginBottom: 0, paddingHorizontal: 2 },
    sectionTitle: { color: colors.text, fontSize: 19, fontWeight: '800', letterSpacing: -0.2 },
    sectionCount: { minWidth: 26, textAlign: 'center', overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: colors.surfaceRaised, color: colors.muted, fontSize: 12, fontWeight: '700' },
    searchWrap: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.surface },
    searchInput: { flex: 1, minHeight: 46, color: colors.text, fontSize: 14, paddingVertical: 8 },
    chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    chip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    chipActive: { backgroundColor: colors.tint, borderColor: colors.tintText },
    chipText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
    chipTextActive: { color: colors.tintText },
    offersEmpty: { color: colors.muted, fontSize: 14, lineHeight: 21, paddingVertical: 18, marginTop: 12, textAlign: 'center' },
    inlineError: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.surface },
    inlineErrorText: { flex: 1, color: colors.muted, fontSize: 12 },
    offer: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12, padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 16, backgroundColor: colors.surface },
    offerIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.tint },
    offerCopy: { flex: 1, minWidth: 0, gap: 3 },
    offerTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
    offerBusiness: { color: colors.tintText, fontSize: 12, fontWeight: '700' },
    offerDescription: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 2 },
    offerBadges: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
    offerCostPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.tint },
    offerCostText: { color: colors.tintText, fontSize: 11, fontWeight: '800' },
    offerReason: { color: colors.muted, fontSize: 11, fontWeight: '600' },
    offerDetail: { paddingHorizontal: 16, paddingBottom: 16, gap: 6 },
    offerDetailLine: { color: colors.muted, fontSize: 12, lineHeight: 18 },
    offerDetailKey: { color: colors.text, fontWeight: '700' },
    offerActions: { alignItems: 'flex-end', marginTop: 8 },
    redeemButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.pink },
    redeemDisabled: { opacity: 0.45 },
    redeemText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
    transaction: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 16, backgroundColor: colors.surface },
    transactionIcon: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center', borderRadius: 12 },
    earnedIcon: { backgroundColor: colors.tint },
    spentIcon: { backgroundColor: colors.surfaceRaised },
    transactionCopy: { flex: 1, minWidth: 0, gap: 3 },
    transactionTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
    transactionDate: { color: colors.muted, fontSize: 11 },
    transactionDetail: { color: colors.muted, fontSize: 12, lineHeight: 17 },
    transactionAmount: { alignItems: 'flex-end', gap: 3 },
    pointsDelta: { color: colors.green, fontSize: 15, fontWeight: '800' },
    pointsSpent: { color: colors.muted },
    transactionBalance: { color: colors.muted, fontSize: 11 },
    emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, paddingVertical: 40, paddingHorizontal: 24 },
    emptyText: { color: colors.muted, fontSize: 14, lineHeight: 22, textAlign: 'center' },
    retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
    linkText: { color: colors.tintText, fontSize: 14, fontWeight: '700' },
    footer: { alignItems: 'center', paddingVertical: 18 },
    footerText: { color: colors.muted, fontSize: 12 },
    loadMore: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
    skeletonWrap: { padding: 16, gap: 12 },
    skeletonBlock: { height: 72, borderRadius: 16, backgroundColor: colors.surfaceRaised },
    skeletonBalance: { height: 200 },
    skeletonRow: { flexDirection: 'row', gap: 10 },
    skeletonTile: { flex: 1, height: 58, borderRadius: 12, backgroundColor: colors.surfaceRaised },
  });
}

function isDarkPalette(palette) { return palette.background === GOON_DESIGN_TOKENS.color.dark.background; }
