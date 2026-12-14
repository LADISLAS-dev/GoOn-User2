import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowLeft, ChevronRight, Sparkles } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import {
  askEnterpriseCopilot,
  createMyEnterpriseGoal,
  getMyEnterpriseExport,
  getMyEnterpriseGoals,
  getMyEnterpriseOverview,
  syncMyEnterpriseGoals,
} from '../services/enterpriseApi';
import {
  formatMoneyMinor,
  formatNumber,
  formatShortDate,
  goalPercent,
  safeArray,
  segmentLabel,
  timelineTitle,
} from '../utils/enterpriseFormat';

function Section({ title, children, styles }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Metric({ label, value, styles }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

export default function EnterpriseScreen({ navigation }) {
  const { activeLanguage } = useLanguage();
  const { colors, isDark } = useTheme();
  const palette = GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'];
  const styles = createStyles(colors, palette);
  const french = activeLanguage === 'fr';
  const [overview, setOverview] = useState(null);
  const [goals, setGoals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [question, setQuestion] = useState('');
  const [copilot, setCopilot] = useState(null);
  const [asking, setAsking] = useState(false);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [savingGoal, setSavingGoal] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(async (refresh = false) => {
    try {
      if (refresh) setRefreshing(true);
      else setLoading(true);
      setError('');
      const [profile, goalRows] = await Promise.all([getMyEnterpriseOverview(), getMyEnterpriseGoals()]);
      setOverview(profile);
      setGoals(safeArray(goalRows));
    } catch (loadError) {
      setError(loadError?.response?.data?.error || (french ? 'Impossible de charger votre évolution.' : 'Unable to load your progress.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [french]);

  useFocusEffect(useCallback(() => {
    load();
  }, [load]));

  const summary = overview?.summary || {};
  const scores = overview?.scores || {};
  const gamification = overview?.gamification || {};
  const rewards = overview?.rewards || {};
  const wallet = rewards.account || {};
  const transactions = safeArray(rewards.transactions);
  const badges = safeArray(gamification.badges);
  const missions = safeArray(gamification.missions);
  const suggestions = safeArray(overview?.suggestions);
  const timeline = safeArray(overview?.timeline);
  const favorites = safeArray(overview?.favorites);

  const ask = async () => {
    const clean = question.trim();
    if (clean.length < 2) {
      Alert.alert(french ? 'Question trop courte' : 'Question too short', french ? 'Écrivez au moins deux caractères.' : 'Enter at least two characters.');
      return;
    }
    try {
      setAsking(true);
      const answer = await askEnterpriseCopilot(clean);
      setCopilot(answer);
    } catch (askError) {
      Alert.alert(french ? 'Copilote indisponible' : 'Copilot unavailable', askError?.response?.data?.error || (french ? 'Réessayez plus tard.' : 'Try again later.'));
    } finally {
      setAsking(false);
    }
  };

  const addGoal = async () => {
    const title = goalTitle.trim();
    const target = Number(goalTarget);
    if (title.length < 2 || !Number.isFinite(target) || target <= 0) {
      Alert.alert(french ? 'Objectif incomplet' : 'Incomplete goal', french ? 'Ajoutez un titre et une cible positive.' : 'Add a title and a positive target.');
      return;
    }
    try {
      setSavingGoal(true);
      await createMyEnterpriseGoal({ title, metric: 'orders', targetValue: target });
      setGoalTitle('');
      setGoalTarget('');
      setGoals(safeArray(await getMyEnterpriseGoals()));
    } catch (goalError) {
      Alert.alert(french ? 'Création impossible' : 'Could not create', goalError?.response?.data?.error || (french ? 'Vérifiez les informations.' : 'Check the information.'));
    } finally {
      setSavingGoal(false);
    }
  };

  const syncGoals = async () => {
    try {
      setSyncing(true);
      await syncMyEnterpriseGoals();
      setGoals(safeArray(await getMyEnterpriseGoals()));
    } catch (_) {
      Alert.alert(french ? 'Synchronisation impossible' : 'Sync failed', french ? 'Réessayez plus tard.' : 'Try again later.');
    } finally {
      setSyncing(false);
    }
  };

  const exportJson = async () => {
    try {
      const content = await getMyEnterpriseExport('json');
      await Share.share({ message: String(content || '') });
    } catch (_) {
      Alert.alert(french ? 'Export indisponible' : 'Export unavailable', french ? 'Réessayez plus tard.' : 'Try again later.');
    }
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.pink} />}
      >
        <View style={styles.header}>
          <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={french ? 'Retour' : 'Back'}>
            <ArrowLeft size={21} color={palette.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{french ? 'Mon évolution' : 'My progress'}</Text>
            <Text style={styles.subtitle}>{french ? 'Vos résultats, objectifs et conseils GoOn.' : 'Your results, goals and GoOn advice.'}</Text>
          </View>
        </View>

        {loading ? (
          <View style={styles.center}><ActivityIndicator color={colors.pink} /><Text style={styles.muted}>{french ? 'Chargement de votre évolution…' : 'Loading your progress…'}</Text></View>
        ) : error ? (
          <View style={styles.center}>
            <Text style={styles.error}>{error}</Text>
            <TouchableOpacity style={styles.primaryButton} onPress={() => load()}><Text style={styles.primaryText}>{french ? 'Réessayer' : 'Retry'}</Text></TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.hero}>
              <Text style={styles.heroLabel}>{french ? 'Votre segment' : 'Your segment'}</Text>
              <Text style={styles.heroValue}>{segmentLabel(summary.segment)}</Text>
              <View style={styles.heroRow}>
                <Text style={styles.heroMeta}>{french ? 'Score d’engagement' : 'Engagement score'} · {formatNumber(scores.engagement)}/100</Text>
                <Text style={styles.heroMeta}>{french ? 'Valeur cumulée' : 'Lifetime value'} · {formatMoneyMinor(summary.lifetimeValueMinor)}</Text>
              </View>
            </View>

            <Section title={french ? 'Mes statistiques' : 'My statistics'} styles={styles}>
              <View style={styles.metricsRow}>
                <Metric label={french ? 'Commandes' : 'Orders'} value={formatNumber(summary.orders)} styles={styles} />
                <Metric label={french ? 'Panier moyen' : 'Average basket'} value={formatMoneyMinor(summary.averageBasketMinor)} styles={styles} />
                <Metric label={french ? 'Récompenses' : 'Rewards'} value={formatNumber(summary.rewardsUsed)} styles={styles} />
              </View>
              <Text style={styles.line}>{french ? 'Dernière commande' : 'Last order'} : {summary.lastOrderAt ? formatShortDate(summary.lastOrderAt) : (french ? 'aucune' : 'none')}</Text>
              <Text style={styles.line}>{french ? 'Rendez-vous' : 'Appointments'} : {formatNumber(summary.appointments)} · {french ? 'Points fidélité' : 'Loyalty points'} : {formatNumber(summary.rewardsBalance)}</Text>
            </Section>

            <Section title={french ? 'Mon score' : 'My score'} styles={styles}>
              <View style={styles.metricsRow}>
                <Metric label={french ? 'Santé' : 'Health'} value={`${formatNumber(scores.health)}/100`} styles={styles} />
                <Metric label={french ? 'Engagement' : 'Engagement'} value={`${formatNumber(scores.engagement)}/100`} styles={styles} />
                <Metric label={french ? 'Risque de départ' : 'Churn risk'} value={`${formatNumber(scores.churnProbability)} %`} styles={styles} />
              </View>
              <Text style={styles.muted}>{french ? 'Ces scores sont estimés à partir de vos commandes, rendez-vous et activité. Ils ne déclenchent aucune action.' : 'These scores use your orders, appointments and activity. They trigger no action.'}</Text>
            </Section>

            <Section title={french ? 'Mes objectifs' : 'My goals'} styles={styles}>
              {goals.length ? goals.map((goal) => {
                const percent = goalPercent(goal);
                return (
                  <View key={String(goal._id)} style={styles.goal}>
                    <View style={styles.goalHeader}>
                      <Text style={styles.goalTitle}>{goal.title}</Text>
                      <Text style={styles.goalPercent}>{Math.round(percent)} %</Text>
                    </View>
                    <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${percent}%` }]} /></View>
                    <Text style={styles.muted}>{formatNumber(goal.currentValue)} / {formatNumber(goal.targetValue)} · {goal.status === 'completed' ? (french ? 'Atteint' : 'Completed') : (french ? 'En cours' : 'In progress')}</Text>
                  </View>
                );
              }) : <Text style={styles.muted}>{french ? 'Aucun objectif pour le moment.' : 'No goals yet.'}</Text>}
              <TextInput style={styles.input} value={goalTitle} onChangeText={setGoalTitle} placeholder={french ? 'Titre de l’objectif' : 'Goal title'} placeholderTextColor={palette.textMuted} maxLength={120} />
              <TextInput style={styles.input} value={goalTarget} onChangeText={setGoalTarget} placeholder={french ? 'Nombre de commandes visé' : 'Target order count'} placeholderTextColor={palette.textMuted} keyboardType="number-pad" />
              <View style={styles.actionsRow}>
                <TouchableOpacity style={[styles.primaryButton, savingGoal && styles.disabled]} onPress={addGoal} disabled={savingGoal}>
                  <Text style={styles.primaryText}>{savingGoal ? '…' : (french ? 'Ajouter' : 'Add')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.secondaryButton, syncing && styles.disabled]} onPress={syncGoals} disabled={syncing}>
                  <Text style={styles.secondaryText}>{syncing ? '…' : (french ? 'Actualiser la progression' : 'Refresh progress')}</Text>
                </TouchableOpacity>
              </View>
            </Section>

            <Section title={french ? 'Mes badges' : 'My badges'} styles={styles}>
              <Text style={styles.line}>{french ? 'Niveau' : 'Level'} : {gamification.levelKey || 'explorer'} · {formatNumber(gamification.lifetimePoints)} points</Text>
              {badges.length ? badges.map((badge) => (
                <Text key={String(badge.key || badge._id)} style={styles.listItem}>• {badge.name || badge.key || (french ? 'Badge' : 'Badge')}</Text>
              )) : <Text style={styles.muted}>{french ? 'Vos badges apparaîtront ici.' : 'Your badges will appear here.'}</Text>}
            </Section>

            <Section title={french ? 'Mes habitudes' : 'My habits'} styles={styles}>
              <Text style={styles.line}>{french ? 'Série actuelle' : 'Current streak'} : {formatNumber(gamification.streak?.current)} · {french ? 'record' : 'best'} : {formatNumber(gamification.streak?.best)}</Text>
              <Text style={styles.line}>{french ? 'Missions terminées' : 'Completed missions'} : {formatNumber(missions.length)}</Text>
              {favorites.length ? favorites.map((favorite) => (
                <Text key={String(favorite.companyId)} style={styles.listItem}>• {french ? 'Commerce favori' : 'Favourite business'} · {formatNumber(favorite.orders)} {french ? 'commandes' : 'orders'}</Text>
              )) : <Text style={styles.muted}>{french ? 'Aucune habitude détectée pour le moment.' : 'No habit detected yet.'}</Text>}
            </Section>

            <Section title={french ? 'Mon portefeuille' : 'My wallet'} styles={styles}>
              <Text style={styles.balance}>{formatNumber(wallet.availablePoints ?? summary.rewardsBalance)} points</Text>
              {transactions.slice(0, 8).map((transaction) => (
                <View key={String(transaction._id)} style={styles.transaction}>
                  <Text style={styles.listItem}>{transaction.description || transaction.type || 'Points'}</Text>
                  <Text style={styles.transactionValue}>{formatNumber(transaction.points)}</Text>
                </View>
              ))}
              {!transactions.length ? <Text style={styles.muted}>{french ? 'Aucune opération récente.' : 'No recent activity.'}</Text> : null}
            </Section>

            <Section title={french ? 'Mes conseils' : 'My advice'} styles={styles}>
              {suggestions.length ? suggestions.map((suggestion) => (
                <View key={suggestion.key} style={styles.advice}>
                  <Text style={styles.adviceTitle}>{suggestion.title}</Text>
                  <Text style={styles.muted}>{suggestion.body}</Text>
                </View>
              )) : <Text style={styles.muted}>{french ? 'Aucun conseil pour le moment.' : 'No advice yet.'}</Text>}
            </Section>

            <Section title={french ? 'Mon IA' : 'My AI'} styles={styles}>
              <View style={styles.aiHeader}><Sparkles size={17} color={colors.pink} /><Text style={styles.aiTitle}>{french ? 'Assistant GoOn' : 'GoOn assistant'}</Text></View>
              <Text style={styles.muted}>{french ? 'Il propose et explique. Il ne fait jamais une action tout seul.' : 'It proposes and explains. It never acts on its own.'}</Text>
              <TextInput
                style={styles.input}
                value={question}
                onChangeText={setQuestion}
                placeholder={french ? 'Ex. : que puis-je améliorer ?' : 'E.g. what can I improve?'}
                placeholderTextColor={palette.textMuted}
                maxLength={500}
                multiline
              />
              <TouchableOpacity style={[styles.primaryButton, asking && styles.disabled]} onPress={ask} disabled={asking}>
                {asking ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>{french ? 'Demander' : 'Ask'}</Text>}
              </TouchableOpacity>
              {copilot ? (
                <View style={styles.answer}>
                  <Text style={styles.answerText}>{copilot.answer}</Text>
                  {copilot.why ? <Text style={styles.muted}>{copilot.why}</Text> : null}
                  {safeArray(copilot.evidence).map((item) => (
                    <Text key={`${item.label}-${item.value}`} style={styles.listItem}>• {item.label} : {item.value}</Text>
                  ))}
                  {safeArray(copilot.proposals).map((proposal) => (
                    <View key={proposal.label} style={styles.proposal}>
                      <ChevronRight size={15} color={colors.pink} />
                      <Text style={styles.proposalText}>{proposal.label} · {french ? 'confirmation requise' : 'confirmation required'}</Text>
                    </View>
                  ))}
                  <Text style={styles.muted}>{french ? 'Aucune proposition n’est exécutée automatiquement.' : 'No proposal is executed automatically.'}</Text>
                </View>
              ) : null}
            </Section>

            <Section title={french ? 'Mon historique complet' : 'Full history'} styles={styles}>
              {timeline.length ? timeline.map((entry, index) => (
                <View key={`${entry.type}-${entry.ref || index}`} style={styles.historyRow}>
                  <Text style={styles.listItem}>{timelineTitle(entry)}</Text>
                  <Text style={styles.muted}>{formatShortDate(entry.at)}</Text>
                </View>
              )) : <Text style={styles.muted}>{french ? 'Aucun historique disponible.' : 'No history available.'}</Text>}
            </Section>

            <TouchableOpacity style={styles.exportButton} onPress={exportJson}>
              <Text style={styles.secondaryText}>{french ? 'Partager mes données (JSON)' : 'Share my data (JSON)'}</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(colors, palette) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: palette.background },
    container: { width: '100%', maxWidth: 720, alignSelf: 'center', padding: 20, paddingBottom: 36 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
    backButton: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
    title: { fontSize: 25, fontWeight: '800', color: palette.text },
    subtitle: { fontSize: 13, color: palette.textMuted, marginTop: 2 },
    center: { paddingVertical: 48, alignItems: 'center', gap: 12 },
    error: { color: '#B42318', textAlign: 'center', lineHeight: 20 },
    muted: { color: palette.textMuted, fontSize: 13, lineHeight: 19 },
    hero: { backgroundColor: colors.pink, borderRadius: 18, padding: 18, marginBottom: 16 },
    heroLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 12, fontWeight: '700', textTransform: 'uppercase' },
    heroValue: { color: '#FFFFFF', fontSize: 28, fontWeight: '800', marginTop: 4 },
    heroRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 10 },
    heroMeta: { color: 'rgba(255,255,255,0.9)', fontSize: 12 },
    section: { backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.border, padding: 16, marginBottom: 14 },
    sectionTitle: { color: palette.text, fontSize: 17, fontWeight: '800', marginBottom: 12 },
    metricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 10 },
    metric: { flex: 1, minWidth: 96, backgroundColor: palette.surfaceRaised, borderRadius: 12, padding: 12 },
    metricValue: { color: palette.text, fontSize: 18, fontWeight: '800' },
    metricLabel: { color: palette.textMuted, fontSize: 11, marginTop: 3 },
    line: { color: palette.text, fontSize: 13, marginTop: 5 },
    listItem: { color: palette.text, fontSize: 13, lineHeight: 20, flexShrink: 1 },
    goal: { marginBottom: 12 },
    goalHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginBottom: 5 },
    goalTitle: { color: palette.text, fontWeight: '700', flex: 1 },
    goalPercent: { color: colors.tintText || colors.pink, fontWeight: '800' },
    progressTrack: { height: 7, borderRadius: 4, backgroundColor: palette.surfaceRaised, overflow: 'hidden', marginBottom: 4 },
    progressFill: { height: 7, borderRadius: 4, backgroundColor: colors.pink },
    input: { backgroundColor: palette.background, borderWidth: 1, borderColor: palette.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, color: palette.text, fontSize: 14, marginTop: 9 },
    actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 10 },
    primaryButton: { minHeight: 44, paddingHorizontal: 18, borderRadius: 12, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center', flexGrow: 1 },
    primaryText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
    secondaryButton: { minHeight: 44, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: palette.border, alignItems: 'center', justifyContent: 'center', flexGrow: 1 },
    secondaryText: { color: palette.text, fontWeight: '700', fontSize: 13 },
    disabled: { opacity: 0.55 },
    balance: { color: palette.text, fontSize: 22, fontWeight: '800', marginBottom: 6 },
    transaction: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingVertical: 5, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
    transactionValue: { color: colors.pink, fontWeight: '800' },
    advice: { borderLeftWidth: 3, borderLeftColor: colors.pink, paddingLeft: 10, marginBottom: 10 },
    adviceTitle: { color: palette.text, fontWeight: '700', marginBottom: 2 },
    aiHeader: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 4 },
    aiTitle: { color: palette.text, fontWeight: '800', fontSize: 15 },
    answer: { marginTop: 12, backgroundColor: palette.surfaceRaised, borderRadius: 12, padding: 12, gap: 5 },
    answerText: { color: palette.text, fontSize: 14, lineHeight: 21, fontWeight: '600' },
    proposal: { flexDirection: 'row', gap: 4, alignItems: 'flex-start', marginTop: 4 },
    proposalText: { color: palette.text, fontSize: 12, flex: 1, lineHeight: 18 },
    historyRow: { paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
    exportButton: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: palette.border, marginTop: 4 },
  });
}
