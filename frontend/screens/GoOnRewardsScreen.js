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
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.background },
    header: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm, paddingHorizontal: GOON_DESIGN_TOKENS.spacing.md, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
    back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.surfaceRaised },
    headerCopy: { flex: 1 },
    title: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.subtitle, fontWeight: '800' },
    content: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: GOON_DESIGN_TOKENS.spacing.md, paddingBottom: GOON_DESIGN_TOKENS.spacing.xl, gap: GOON_DESIGN_TOKENS.spacing.sm, flexGrow: 1 },
    balancePanel: { padding: GOON_DESIGN_TOKENS.spacing.lg, borderRadius: GOON_DESIGN_TOKENS.radius.panel, backgroundColor: isDarkPalette(palette) ? palette.surfaceRaised : palette.surface, borderWidth: 1, borderColor: palette.border },
    bell: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.surfaceRaised },
    premiumEntry: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, borderRadius: GOON_DESIGN_TOKENS.radius.pill, backgroundColor: colors.tint },
    premiumEntryText: { color: colors.tintText, fontSize: 11, fontWeight: '800' },
    bellBadge: { position: 'absolute', top: 6, right: 4, minWidth: 16, height: 16, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: colors.pink },
    bellBadgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '800' },
    missingLink: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 2 },
    balanceHeading: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.xs },
    balanceLabel: { color: palette.textMuted, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '600' },
    balance: { marginTop: GOON_DESIGN_TOKENS.spacing.xs, color: colors.text, fontSize: 44, lineHeight: 52, fontWeight: '800' },
    pointsUnit: { color: palette.textMuted, fontSize: GOON_DESIGN_TOKENS.type.caption },
    metricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: GOON_DESIGN_TOKENS.spacing.xs, marginTop: GOON_DESIGN_TOKENS.spacing.md },
    metric: { flexGrow: 1, flexBasis: '45%', paddingVertical: GOON_DESIGN_TOKENS.spacing.xs, paddingHorizontal: GOON_DESIGN_TOKENS.spacing.sm, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.surfaceRaised },
    metricLabel: { color: palette.textMuted, fontSize: 11, fontWeight: '600' },
    metricValue: { marginTop: 2, color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '800' },
    metricGood: { color: colors.green },
    panelFooter: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.xs, paddingTop: GOON_DESIGN_TOKENS.spacing.md, marginTop: GOON_DESIGN_TOKENS.spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
    panelFooterText: { color: palette.text, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '600' },
    reservations: { gap: GOON_DESIGN_TOKENS.spacing.xs },
    reservation: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm, padding: GOON_DESIGN_TOKENS.spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: GOON_DESIGN_TOKENS.radius.card, backgroundColor: colors.surface },
    reservationCopy: { flex: 1, gap: 3 },
    reservationTitle: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '700' },
    reservationMeta: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption },
    reservationExpired: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '700' },
    codeBox: { alignItems: 'flex-end', gap: 2 },
    codeLabel: { color: colors.muted, fontSize: 10, fontWeight: '600' },
    reservationCode: { color: colors.tintText, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '800', letterSpacing: 1 },
    guide: { borderWidth: 1, borderColor: colors.border, borderRadius: GOON_DESIGN_TOKENS.radius.card, backgroundColor: colors.surface },
    guideToggle: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: GOON_DESIGN_TOKENS.spacing.sm, paddingHorizontal: GOON_DESIGN_TOKENS.spacing.md },
    guideHeading: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm },
    guideTitle: { flex: 1, color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '700' },
    guideChevronOpen: { transform: [{ rotate: '180deg' }] },
    guideContent: { paddingHorizontal: GOON_DESIGN_TOKENS.spacing.md, paddingBottom: GOON_DESIGN_TOKENS.spacing.md, gap: GOON_DESIGN_TOKENS.spacing.md },
    guideStep: { gap: 4 },
    guideStepTitle: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '700' },
    guideStepBody: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.body, lineHeight: 21 },
    sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: GOON_DESIGN_TOKENS.spacing.sm },
    sectionTitle: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.subtitle, fontWeight: '800' },
    sectionCount: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '700' },
    searchWrap: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.xs, paddingHorizontal: GOON_DESIGN_TOKENS.spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.surface },
    searchInput: { flex: 1, minHeight: 42, color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body },
    chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: GOON_DESIGN_TOKENS.spacing.xs },
    chip: { minHeight: 34, justifyContent: 'center', paddingHorizontal: GOON_DESIGN_TOKENS.spacing.sm, borderRadius: GOON_DESIGN_TOKENS.radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    chipActive: { backgroundColor: colors.tint, borderColor: colors.tintText },
    chipText: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '700' },
    chipTextActive: { color: colors.tintText },
    offersEmpty: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.body, lineHeight: 22, paddingVertical: GOON_DESIGN_TOKENS.spacing.md },
    inlineError: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.xs, padding: GOON_DESIGN_TOKENS.spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: GOON_DESIGN_TOKENS.radius.card, backgroundColor: colors.surface },
    inlineErrorText: { flex: 1, color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption },
    offer: { borderWidth: 1, borderColor: colors.border, borderRadius: GOON_DESIGN_TOKENS.radius.card, backgroundColor: colors.surface, overflow: 'hidden' },
    offerTop: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm, padding: GOON_DESIGN_TOKENS.spacing.md },
    offerIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.tint },
    offerCopy: { flex: 1, gap: 3 },
    offerTitle: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '700' },
    offerBusiness: { color: colors.tintText, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '700' },
    offerDescription: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption, lineHeight: 17 },
    offerBadges: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.xs, marginTop: 2 },
    offerCostPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: GOON_DESIGN_TOKENS.spacing.xs, paddingVertical: 3, borderRadius: GOON_DESIGN_TOKENS.radius.pill, backgroundColor: colors.tint },
    offerCostText: { color: colors.tintText, fontSize: 11, fontWeight: '800' },
    offerReason: { color: colors.muted, fontSize: 11, fontWeight: '600' },
    offerDetail: { paddingHorizontal: GOON_DESIGN_TOKENS.spacing.md, paddingBottom: GOON_DESIGN_TOKENS.spacing.md, gap: 4 },
    offerDetailLine: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption, lineHeight: 18 },
    offerDetailKey: { color: colors.text, fontWeight: '700' },
    offerActions: { alignItems: 'flex-end', marginTop: GOON_DESIGN_TOKENS.spacing.xs },
    redeemButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: GOON_DESIGN_TOKENS.spacing.md, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.pink },
    redeemDisabled: { opacity: 0.45 },
    redeemText: { color: '#FFFFFF', fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '700' },
    transaction: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm, paddingVertical: GOON_DESIGN_TOKENS.spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
    transactionIcon: { width: 38, height: 38, justifyContent: 'center', alignItems: 'center', borderRadius: GOON_DESIGN_TOKENS.radius.control },
    earnedIcon: { backgroundColor: colors.tint },
    spentIcon: { backgroundColor: colors.surfaceRaised },
    transactionCopy: { flex: 1, gap: 2 },
    transactionTitle: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '700' },
    transactionDate: { color: colors.muted, fontSize: 11 },
    transactionDetail: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption },
    transactionAmount: { alignItems: 'flex-end', gap: 2 },
    pointsDelta: { color: colors.green, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '800' },
    pointsSpent: { color: colors.muted },
    transactionBalance: { color: colors.muted, fontSize: 10 },
    emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: GOON_DESIGN_TOKENS.spacing.md, padding: GOON_DESIGN_TOKENS.spacing.xl },
    emptyText: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.body, lineHeight: 24, textAlign: 'center' },
    retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: GOON_DESIGN_TOKENS.spacing.md },
    linkText: { color: colors.tintText, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '700' },
    footer: { alignItems: 'center', paddingVertical: GOON_DESIGN_TOKENS.spacing.md },
    footerText: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption },
    loadMore: { minHeight: 44, justifyContent: 'center', paddingHorizontal: GOON_DESIGN_TOKENS.spacing.md },
    skeletonWrap: { padding: GOON_DESIGN_TOKENS.spacing.md, gap: GOON_DESIGN_TOKENS.spacing.sm },
    skeletonBlock: { height: 72, borderRadius: GOON_DESIGN_TOKENS.radius.card, backgroundColor: colors.surfaceRaised },
    skeletonBalance: { height: 190 },
    skeletonRow: { flexDirection: 'row', gap: GOON_DESIGN_TOKENS.spacing.xs },
    skeletonTile: { flex: 1, height: 54, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.surfaceRaised },
  });
}

function isDarkPalette(palette) { return palette.background === GOON_DESIGN_TOKENS.color.dark.background; }
