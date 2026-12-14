import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  ChevronRight,
  Crown,
  Flame,
  Gift,
  History,
  Lock,
  MapPin,
  ShoppingBag,
  Star,
  Target,
  Trophy,
  Users,
} from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import TopStrip from '../components/TopStrip';
import {
  getGamificationProfile,
  getGamificationMissions,
  claimGamificationMission,
  getGamificationChallenges,
  joinGamificationChallenge,
  claimGamificationChallenge,
  getGamificationHistory,
} from '../services/api';
import {
  PERIOD_ORDER,
  badgeState,
  challengeProgress,
  clampPercent,
  formatNumber,
  formatShortDate,
  missionProgress,
  nextStreakMilestone,
  periodLabel,
  pointsRemaining,
  rarityLabel,
} from '../utils/gamificationFormat';

const HISTORY_LABELS = {
  level: { fr: 'Niveau', en: 'Level' },
  badge: { fr: 'Badge', en: 'Badge' },
  mission: { fr: 'Mission', en: 'Mission' },
  streak: { fr: 'Série', en: 'Streak' },
  challenge: { fr: 'Défi', en: 'Challenge' },
  bonus: { fr: 'Bonus', en: 'Bonus' },
};

export default function GoOnPremiumScreen({ navigation }) {
  const { activeLanguage } = useLanguage();
  const { colors, isDark } = useTheme();
  const french = activeLanguage === 'fr';
  const palette = GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'];
  const styles = createStyles(colors, palette);
  const [profile, setProfile] = useState(null);
  const [missions, setMissions] = useState([]);
  const [challenges, setChallenges] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const copy = french ? {
    title: 'GoOn Premium',
    subtitle: 'Ton niveau, tes badges et tes missions',
    back: 'Retour',
    retry: 'Réessayer',
    error: 'Impossible de charger ton profil Premium.',
    level: 'Niveau',
    lifetime: 'points à vie',
    remaining: 'points avant le prochain niveau',
    maxLevel: 'Niveau maximal atteint',
    benefits: 'Tes avantages',
    nextLevel: 'Prochain niveau',
    streak: 'Série active',
    days: 'jours',
    current: 'Série actuelle',
    best: 'Meilleure série',
    nextMilestone: 'Prochain palier',
    streakNote: 'Une journée manquée ne casse pas ta série. Deux jours d’absence la terminent.',
    missionTitle: 'Missions',
    missionEmpty: 'Aucune mission disponible pour le moment.',
    challengeTitle: 'Défis',
    challengeEmpty: 'Aucun défi actif pour le moment.',
    badgesTitle: 'Badges',
    badgesEmpty: 'Aucun badge à afficher.',
    statsTitle: 'Tes statistiques',
    historyTitle: 'Historique',
    historyEmpty: 'Ton activité apparaîtra ici.',
    claim: 'Réclamer',
    claimed: 'Réclamée',
    inProgress: 'En cours',
    join: 'Rejoindre',
    joined: 'Inscrit',
    loading: 'Chargement de ton profil Premium',
    points: 'points',
    successTitle: 'Bravo',
    errorAction: 'Action impossible.',
    missionSuccess: 'Mission terminée. Tes points ont été ajoutés.',
    challengeJoined: 'Tu es inscrit au défi.',
    challengeSuccess: 'Défi terminé. Tes points ont été ajoutés.',
    personal: 'Personnel',
    city: 'Ville',
    neighborhood: 'Quartier',
    merchant: 'Commerçant',
    friends: 'Entre amis',
    orders: 'Commandes',
    visits: 'Visites',
    reviews: 'Avis',
    rewards: 'Récompenses',
    follows: 'Abonnements',
    missionsCount: 'Missions',
    badgesCount: 'Badges',
    locked: 'À débloquer',
    earnedOn: 'Obtenu le',
    expires: 'Expire le',
    maxBadge: 'Collection complète',
    sessionExpired: 'Ta session a expiré. Reconnecte-toi, puis réessaie.',
    serverUnavailable: 'Serveur injoignable. Vérifie ta connexion, puis réessaie.',
  } : {
    title: 'GoOn Premium',
    subtitle: 'Your level, badges and missions',
    back: 'Back',
    retry: 'Retry',
    error: 'Unable to load your Premium profile.',
    level: 'Level',
    lifetime: 'lifetime points',
    remaining: 'points to the next level',
    maxLevel: 'Maximum level reached',
    benefits: 'Your benefits',
    nextLevel: 'Next level',
    streak: 'Active streak',
    days: 'days',
    current: 'Current streak',
    best: 'Best streak',
    nextMilestone: 'Next milestone',
    streakNote: 'One missed day does not break your streak. Two days away end it.',
    missionTitle: 'Missions',
    missionEmpty: 'No mission available right now.',
    challengeTitle: 'Challenges',
    challengeEmpty: 'No active challenge right now.',
    badgesTitle: 'Badges',
    badgesEmpty: 'No badge to show.',
    statsTitle: 'Your statistics',
    historyTitle: 'History',
    historyEmpty: 'Your activity will appear here.',
    claim: 'Claim',
    claimed: 'Claimed',
    inProgress: 'In progress',
    join: 'Join',
    joined: 'Joined',
    loading: 'Loading your Premium profile',
    points: 'points',
    successTitle: 'Well done',
    errorAction: 'This action failed.',
    missionSuccess: 'Mission completed. Your points were added.',
    challengeJoined: 'You joined the challenge.',
    challengeSuccess: 'Challenge completed. Your points were added.',
    personal: 'Personal',
    city: 'City',
    neighborhood: 'Neighborhood',
    merchant: 'Merchant',
    friends: 'Friends',
    orders: 'Orders',
    visits: 'Visits',
    reviews: 'Reviews',
    rewards: 'Rewards',
    follows: 'Follows',
    missionsCount: 'Missions',
    badgesCount: 'Badges',
    locked: 'Locked',
    earnedOn: 'Earned on',
    expires: 'Ends',
    maxBadge: 'Collection complete',
    sessionExpired: 'Your session expired. Sign in again, then retry.',
    serverUnavailable: 'Cannot reach the server. Check your connection, then retry.',
  };

  const describeLoadError = useCallback((reason) => {
    const status = Number(reason?.response?.status || 0);
    if (status === 401 || status === 403) return copy.sessionExpired;
    if (!status || status >= 500) return copy.serverUnavailable;
    return reason?.response?.data?.error || copy.error;
  }, [copy.error, copy.serverUnavailable, copy.sessionExpired]);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true); else setLoading(true);
    try {
      let results = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        results = await Promise.allSettled([
          getGamificationProfile(),
          getGamificationMissions(),
          getGamificationChallenges(),
          getGamificationHistory({ limit: 20 }),
        ]);
        const status = Number(results[0]?.reason?.response?.status || 0);
        // One short retry: the server can be busy or just restarted.
        const retryable = results[0]?.status === 'rejected' && (!status || status >= 500 || status === 429);
        if (!retryable || attempt === 1) break;
        await new Promise((resolve) => setTimeout(resolve, 900));
      }
      const [profileResult, missionResult, challengeResult, historyResult] = results;
      if (profileResult.status === 'rejected') {
        setError(describeLoadError(profileResult.reason));
      } else {
        setProfile(profileResult.value || null);
        setError('');
      }
      setMissions(missionResult.status === 'fulfilled' && Array.isArray(missionResult.value) ? missionResult.value : []);
      setChallenges(challengeResult.status === 'fulfilled' && Array.isArray(challengeResult.value) ? challengeResult.value : []);
      setHistory(historyResult.status === 'fulfilled' && Array.isArray(historyResult.value) ? historyResult.value : []);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [describeLoadError]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const run = async (key, action, successMessage) => {
    if (busy) return;
    setBusy(key);
    try {
      await action();
      Alert.alert(copy.successTitle, successMessage);
      await load({ silent: true });
    } catch (actionError) {
      Alert.alert(copy.title, actionError?.response?.data?.error || copy.errorAction);
    } finally {
      setBusy('');
    }
  };

  const level = profile?.level || {};
  const nextLevel = profile?.nextLevel || null;
  const lifetimePoints = Number(profile?.lifetimePoints || 0);
  const levelPercent = clampPercent(level?.progress?.percent ?? (
    nextLevel?.threshold ? (lifetimePoints / Number(nextLevel.threshold)) * 100 : 100
  ));
  const remaining = pointsRemaining(lifetimePoints, nextLevel?.threshold);
  const streak = profile?.streak || {};
  const streakCurrent = Number(streak.current || 0);
  const streakBest = Number(streak.best || 0);
  const streakNext = streak.nextMilestone || nextStreakMilestone(streakCurrent);
  const badges = Array.isArray(profile?.badges) ? profile.badges : [];
  const stats = profile?.stats || {};
  const historyRows = (history.length ? history : (Array.isArray(profile?.history) ? profile.history : [])).slice(0, 20);
  const missionsByPeriod = PERIOD_ORDER
    .map((period) => ({ period, rows: missions.filter((mission) => String(mission?.period || '') === period) }))
    .filter((group) => group.rows.length);
  const otherMissions = missions.filter((mission) => !PERIOD_ORDER.includes(String(mission?.period || '')));

  if (loading && !profile) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
      <TopStrip color={colors.surface} />
        <View style={styles.header}>
          <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={copy.back} style={styles.back}>
            <ArrowLeft size={20} color={colors.text} />
          </Pressable>
          <View style={styles.headerCopy}>
            <Text style={styles.title}>{copy.title}</Text>
          </View>
        </View>
        <View style={styles.loadingWrap} accessibilityLabel={copy.loading}>
          <View style={[styles.skeleton, styles.skeletonHero]} />
          <View style={[styles.skeleton, styles.skeletonLine]} />
          <View style={[styles.skeleton, styles.skeletonTile]} />
          <ActivityIndicator color={colors.pink} style={styles.loader} />
        </View>
      </SafeAreaView>
    );
  }

  if (error && !profile) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={copy.back} style={styles.back}>
            <ArrowLeft size={20} color={colors.text} />
          </Pressable>
          <View style={styles.headerCopy}>
            <Text style={styles.title}>{copy.title}</Text>
          </View>
        </View>
        <View style={styles.errorState}>
          <Trophy size={30} color={colors.muted} />
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => load()} style={styles.retry} accessibilityRole="button">
            <Text style={styles.retryText}>{copy.retry}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={copy.back} style={styles.back}>
          <ArrowLeft size={20} color={colors.text} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.subtitle}>{copy.subtitle}</Text>
        </View>
        <Trophy size={22} color={colors.tintText} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load({ silent: true })} tintColor={colors.pink} />}
      >
        <View style={[styles.card, styles.levelCard, { borderColor: level.color || colors.border }]}>
          <View style={styles.levelTop}>
            <View style={[styles.levelIcon, { backgroundColor: `${level.color || colors.pink}22` }]}>
              <Text style={styles.levelEmoji}>{level.icon || '🌱'}</Text>
            </View>
            <View style={styles.levelCopy}>
              <Text style={styles.eyebrow}>{copy.level}</Text>
              <Text style={[styles.levelName, { color: level.color || colors.text }]}>{level.name || 'Explorer'}</Text>
              <Text style={styles.levelPoints}>
                {formatNumber(lifetimePoints, french)} {copy.lifetime}
              </Text>
            </View>
            {nextLevel ? <ChevronRight size={20} color={colors.muted} /> : <Crown size={20} color={level.color || colors.amber} />}
          </View>

          <View style={styles.progressTrack} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: levelPercent }}>
            <View style={[styles.progressFill, { width: `${levelPercent}%`, backgroundColor: level.color || colors.pink }]} />
          </View>
          <View style={styles.progressMeta}>
            <Text style={styles.progressText}>{copy.nextLevel} · {nextLevel?.name || copy.maxLevel}</Text>
            <Text style={styles.progressPercent}>{levelPercent}%</Text>
          </View>
          <Text style={styles.remaining}>
            {nextLevel ? `${formatNumber(remaining, french)} ${copy.remaining}` : copy.maxLevel}
          </Text>

          {Array.isArray(level.benefits) && level.benefits.length ? (
            <View style={styles.benefits}>
              <Text style={styles.cardLabel}>{copy.benefits}</Text>
              {level.benefits.map((benefit, index) => (
                <View key={`${benefit}-${index}`} style={styles.benefitRow}>
                  <CheckCircle2 size={15} color={colors.green} />
                  <Text style={styles.benefitText}>{benefit}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        <View style={[styles.card, styles.streakCard]}>
          <View style={styles.sectionHead}>
            <View style={styles.sectionHeading}>
              <Flame size={20} color={colors.amber} />
              <Text style={styles.cardTitle}>{copy.streak}</Text>
            </View>
            <Text style={styles.streakValue}>{streakCurrent} {copy.days}</Text>
          </View>
          <View style={styles.streakStats}>
            <View style={styles.streakTile}>
              <Text style={styles.statLabel}>{copy.current}</Text>
              <Text style={styles.streakNumber}>{streakCurrent}</Text>
            </View>
            <View style={styles.streakTile}>
              <Text style={styles.statLabel}>{copy.best}</Text>
              <Text style={styles.streakNumber}>{streakBest}</Text>
            </View>
            <View style={styles.streakTile}>
              <Text style={styles.statLabel}>{copy.nextMilestone}</Text>
              <Text style={styles.streakNumber}>{streakNext || '—'}</Text>
            </View>
          </View>
          <Text style={styles.note}>{copy.streakNote}</Text>
        </View>

        <View style={styles.sectionBlock}>
          <View style={styles.sectionHead}>
            <View style={styles.sectionHeading}>
              <Target size={20} color={colors.pink} />
              <Text style={styles.sectionTitle}>{copy.missionTitle}</Text>
            </View>
            <Text style={styles.sectionCount}>{missions.length}</Text>
          </View>
          {!missions.length ? <Text style={styles.emptyText}>{copy.missionEmpty}</Text> : null}
          {missionsByPeriod.map((group) => (
            <View key={group.period} style={styles.periodGroup}>
              <Text style={styles.periodTitle}>{periodLabel(group.period, french)}</Text>
              {group.rows.map((mission) => (
                <MissionCard
                  key={mission.key}
                  mission={mission}
                  copy={copy}
                  french={french}
                  colors={colors}
                  styles={styles}
                  busy={busy}
                  onClaim={() => run(`mission:${mission.key}`, () => claimGamificationMission(mission.key), copy.missionSuccess)}
                />
              ))}
            </View>
          ))}
          {otherMissions.map((mission) => (
            <MissionCard
              key={mission.key}
              mission={mission}
              copy={copy}
              french={french}
              colors={colors}
              styles={styles}
              busy={busy}
              onClaim={() => run(`mission:${mission.key}`, () => claimGamificationMission(mission.key), copy.missionSuccess)}
            />
          ))}
        </View>

        <View style={styles.sectionBlock}>
          <View style={styles.sectionHead}>
            <View style={styles.sectionHeading}>
              <Trophy size={20} color={colors.amber} />
              <Text style={styles.sectionTitle}>{copy.challengeTitle}</Text>
            </View>
            <Text style={styles.sectionCount}>{challenges.length}</Text>
          </View>
          {!challenges.length ? <Text style={styles.emptyText}>{copy.challengeEmpty}</Text> : null}
          {challenges.map((challenge) => {
            const progress = challengeProgress(challenge);
            const joined = Boolean(challenge.joined || challenge.joinedAt);
            const claimed = Boolean(challenge.claimed || challenge.claimedAt);
            const scopeLabel = copy[challenge.scope] || copy.personal;
            const actionKey = `challenge:${challenge.key}`;
            const action = !joined
              ? () => run(actionKey, () => joinGamificationChallenge(challenge.key), copy.challengeJoined)
              : () => run(actionKey, () => claimGamificationChallenge(challenge.key), copy.challengeSuccess);
            return (
              <View key={challenge.key} style={[styles.card, styles.missionCard]}>
                <View style={styles.missionTop}>
                  <View style={[styles.missionIcon, { backgroundColor: colors.tint }]}>
                    <Text style={styles.missionEmoji}>{challenge.icon || '🏆'}</Text>
                  </View>
                  <View style={styles.missionCopy}>
                    <View style={styles.missionHeading}>
                      <Text style={styles.missionName}>{challenge.name}</Text>
                      <View style={styles.scopeBadge}><Text style={styles.scopeText}>{scopeLabel}</Text></View>
                    </View>
                    {challenge.description ? <Text style={styles.missionDesc}>{challenge.description}</Text> : null}
                    {challenge.expiresAt ? <Text style={styles.missionExpiry}>{copy.expires} {formatShortDate(challenge.expiresAt, french)}</Text> : null}
                  </View>
                </View>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${progress.percent}%`, backgroundColor: colors.pink }]} />
                </View>
                <View style={styles.missionFooter}>
                  <Text style={styles.missionProgress}>{progress.current}/{progress.target} · +{challenge.rewardPoints || 0} {copy.points}</Text>
                  {claimed ? (
                    <View style={styles.claimedPill}><CheckCircle2 size={14} color={colors.green} /><Text style={styles.claimedText}>{copy.claimed}</Text></View>
                  ) : canActOnChallenge({ joined, complete: progress.complete }) ? (
                    <Pressable
                      onPress={action}
                      disabled={Boolean(busy)}
                      accessibilityRole="button"
                      accessibilityLabel={`${joined ? copy.claim : copy.join} ${challenge.name}`}
                      style={[styles.actionButton, busy === actionKey && styles.actionDisabled]}
                    >
                      {busy === actionKey ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={styles.actionText}>{joined ? copy.claim : copy.join}</Text>}
                    </Pressable>
                  ) : (
                    <Text style={styles.inProgress}>{joined ? copy.inProgress : copy.join}</Text>
                  )}
                </View>
              </View>
            );
          })}
        </View>

        <View style={styles.sectionBlock}>
          <View style={styles.sectionHead}>
            <View style={styles.sectionHeading}>
              <Award size={20} color={colors.pink} />
              <Text style={styles.sectionTitle}>{copy.badgesTitle}</Text>
            </View>
            <Text style={styles.sectionCount}>{badges.filter((badge) => badgeState(badge).earned).length}/{badges.length}</Text>
          </View>
          {!badges.length ? <Text style={styles.emptyText}>{copy.badgesEmpty}</Text> : null}
          <View style={styles.badgesGrid}>
            {badges.map((badge) => {
              const state = badgeState(badge);
              return (
                <View
                  key={badge.key}
                  style={[styles.badgeCard, !state.earned && styles.badgeLocked]}
                  accessibilityLabel={`${badge.name}${state.earned ? '' : ` — ${copy.locked}`}`}
                >
                  <View style={[styles.badgeIcon, { backgroundColor: state.earned ? `${colors.pink}1F` : colors.surfaceRaised }]}>
                    {state.earned ? <Text style={styles.badgeEmoji}>{badge.icon || '🏅'}</Text> : <Lock size={18} color={colors.muted} />}
                  </View>
                  <Text style={[styles.badgeName, !state.earned && styles.mutedText]} numberOfLines={2}>{badge.name}</Text>
                  {badge.description ? <Text style={styles.badgeDesc} numberOfLines={2}>{badge.description}</Text> : null}
                  <Text style={styles.badgeRarity}>{rarityLabel(badge.rarity, french)}</Text>
                  {state.earnedAt ? <Text style={styles.badgeDate}>{copy.earnedOn} {formatShortDate(state.earnedAt, french)}</Text> : <Text style={styles.badgeDate}>{copy.locked}</Text>}
                </View>
              );
            })}
          </View>
        </View>

        <View style={styles.sectionBlock}>
          <View style={styles.sectionHead}>
            <View style={styles.sectionHeading}>
              <Star size={20} color={colors.amber} />
              <Text style={styles.sectionTitle}>{copy.statsTitle}</Text>
            </View>
          </View>
          <View style={styles.statsGrid}>
            <StatTile icon={ShoppingBag} label={copy.orders} value={stats.orders} styles={styles} colors={colors} />
            <StatTile icon={MapPin} label={copy.visits} value={stats.visits} styles={styles} colors={colors} />
            <StatTile icon={Star} label={copy.reviews} value={stats.reviews} styles={styles} colors={colors} />
            <StatTile icon={Gift} label={copy.rewards} value={stats.rewardsUsed} styles={styles} colors={colors} />
            <StatTile icon={Users} label={copy.follows} value={stats.follows} styles={styles} colors={colors} />
            <StatTile icon={Target} label={copy.missionsCount} value={stats.missions} styles={styles} colors={colors} />
          </View>
        </View>

        <View style={styles.sectionBlock}>
          <View style={styles.sectionHead}>
            <View style={styles.sectionHeading}>
              <History size={20} color={colors.pink} />
              <Text style={styles.sectionTitle}>{copy.historyTitle}</Text>
            </View>
          </View>
          {!historyRows.length ? <Text style={styles.emptyText}>{copy.historyEmpty}</Text> : null}
          {historyRows.map((entry, index) => (
            <View key={`${entry.key || entry.title}-${entry.at}-${index}`} style={styles.historyRow}>
              <View style={styles.historyIcon}>
                <Text style={styles.historyEmoji}>{historyEmoji(entry.type)}</Text>
              </View>
              <View style={styles.historyCopy}>
                <Text style={styles.historyTitle}>{entry.title}</Text>
                <Text style={styles.historyDate}>
                  {HISTORY_LABELS[entry.type]?.[french ? 'fr' : 'en'] || entry.type}
                  {entry.at ? ` · ${formatShortDate(entry.at, french)}` : ''}
                </Text>
              </View>
              {Number(entry.points) > 0 ? <Text style={styles.historyPoints}>+{formatNumber(entry.points, french)}</Text> : null}
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function canActOnChallenge({ joined, complete }) {
  return !joined || complete;
}

function MissionCard({ mission, copy, french, colors, styles, busy, onClaim }) {
  const progress = missionProgress(mission);
  const claimed = Boolean(mission.claimed || mission.claimedAt);
  const actionKey = `mission:${mission.key}`;
  return (
    <View style={[styles.card, styles.missionCard]}>
      <View style={styles.missionTop}>
        <View style={[styles.missionIcon, { backgroundColor: colors.tint }]}>
          <Text style={styles.missionEmoji}>{mission.icon || '🎯'}</Text>
        </View>
        <View style={styles.missionCopy}>
          <View style={styles.missionHeading}>
            <Text style={styles.missionName}>{mission.name}</Text>
            <View style={styles.scopeBadge}><Text style={styles.scopeText}>{periodLabel(mission.period, french)}</Text></View>
          </View>
          {mission.description ? <Text style={styles.missionDesc}>{mission.description}</Text> : null}
          {mission.expiresAt ? <Text style={styles.missionExpiry}>{copy.expires} {formatShortDate(mission.expiresAt, french)}</Text> : null}
        </View>
      </View>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${progress.percent}%`, backgroundColor: progress.complete ? colors.green : colors.pink }]} />
      </View>
      <View style={styles.missionFooter}>
        <Text style={styles.missionProgress}>{progress.current}/{progress.target} · +{mission.rewardPoints || 0} {copy.points}</Text>
        {claimed ? (
          <View style={styles.claimedPill}><CheckCircle2 size={14} color={colors.green} /><Text style={styles.claimedText}>{copy.claimed}</Text></View>
        ) : progress.complete ? (
          <Pressable
            onPress={onClaim}
            disabled={Boolean(busy)}
            accessibilityRole="button"
            accessibilityLabel={`${copy.claim} ${mission.name}`}
            style={[styles.actionButton, busy === actionKey && styles.actionDisabled]}
          >
            {busy === actionKey ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={styles.actionText}>{copy.claim}</Text>}
          </Pressable>
        ) : (
          <Text style={styles.inProgress}>{copy.inProgress}</Text>
        )}
      </View>
    </View>
  );
}

function StatTile({ icon: Icon, label, value, styles, colors }) {
  return (
    <View style={styles.statTile}>
      <Icon size={16} color={colors.muted} />
      <Text style={styles.statValue}>{Number(value || 0)}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function historyEmoji(type) {
  return {
    level: '👑', badge: '🏅', mission: '🎯', streak: '🔥', challenge: '🏆', bonus: '🎁',
  }[type] || '✨';
}

function createStyles(colors, palette) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.background },
    header: {
      minHeight: 62,
      flexDirection: 'row',
      alignItems: 'center',
      gap: GOON_DESIGN_TOKENS.spacing.sm,
      paddingHorizontal: GOON_DESIGN_TOKENS.spacing.md,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    back: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: GOON_DESIGN_TOKENS.radius.control,
      backgroundColor: colors.surfaceRaised,
    },
    headerCopy: { flex: 1 },
    title: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.subtitle, fontWeight: '800' },
    subtitle: { color: colors.muted, fontSize: 11, marginTop: 1 },
    content: {
      width: '100%',
      maxWidth: 720,
      alignSelf: 'center',
      padding: GOON_DESIGN_TOKENS.spacing.md,
      paddingBottom: GOON_DESIGN_TOKENS.spacing.xl,
      gap: GOON_DESIGN_TOKENS.spacing.md,
    },
    card: {
      borderRadius: GOON_DESIGN_TOKENS.radius.panel,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      padding: GOON_DESIGN_TOKENS.spacing.md,
      gap: GOON_DESIGN_TOKENS.spacing.sm,
    },
    levelCard: { borderWidth: 1.5 },
    levelTop: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm },
    levelIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
    levelEmoji: { fontSize: 28 },
    levelCopy: { flex: 1, gap: 1 },
    eyebrow: { color: colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
    levelName: { fontSize: 24, fontWeight: '900' },
    levelPoints: { color: colors.muted, fontSize: 12 },
    progressTrack: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceRaised, overflow: 'hidden', marginTop: 2 },
    progressFill: { height: '100%', borderRadius: 4 },
    progressMeta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    progressText: { color: colors.text, fontSize: 12, fontWeight: '700' },
    progressPercent: { color: colors.muted, fontSize: 12, fontWeight: '800' },
    remaining: { color: colors.muted, fontSize: 12 },
    benefits: { gap: 4, marginTop: 4, paddingTop: GOON_DESIGN_TOKENS.spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
    cardLabel: { color: colors.text, fontSize: 12, fontWeight: '800', marginBottom: 2 },
    benefitRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    benefitText: { flex: 1, color: colors.muted, fontSize: 12, lineHeight: 18 },
    streakCard: { gap: 8 },
    sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    cardTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
    streakValue: { color: colors.amber, fontSize: 13, fontWeight: '800' },
    streakStats: { flexDirection: 'row', gap: 8 },
    streakTile: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 10,
      borderRadius: GOON_DESIGN_TOKENS.radius.control,
      backgroundColor: colors.surfaceRaised,
    },
    streakNumber: { color: colors.text, fontSize: 20, fontWeight: '900', marginTop: 2 },
    note: { color: colors.muted, fontSize: 11, lineHeight: 16 },
    sectionBlock: { gap: 10 },
    sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
    sectionCount: { color: colors.muted, fontSize: 12, fontWeight: '700' },
    periodGroup: { gap: 8 },
    periodTitle: { color: colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', marginTop: 4 },
    emptyText: { color: colors.muted, fontSize: 13, lineHeight: 19, paddingVertical: 4 },
    missionCard: { gap: 9, padding: GOON_DESIGN_TOKENS.spacing.sm },
    missionTop: { flexDirection: 'row', gap: GOON_DESIGN_TOKENS.spacing.sm },
    missionIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    missionEmoji: { fontSize: 20 },
    missionCopy: { flex: 1, gap: 3 },
    missionHeading: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
    missionName: { color: colors.text, fontSize: 14, fontWeight: '800', flexShrink: 1 },
    missionDesc: { color: colors.muted, fontSize: 12, lineHeight: 17 },
    missionExpiry: { color: colors.muted, fontSize: 10, fontStyle: 'italic' },
    scopeBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999, backgroundColor: colors.surfaceRaised },
    scopeText: { color: colors.muted, fontSize: 9, fontWeight: '800' },
    missionFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    missionProgress: { flex: 1, color: colors.muted, fontSize: 11, fontWeight: '700' },
    actionButton: {
      minWidth: 92,
      minHeight: 38,
      paddingHorizontal: 14,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: GOON_DESIGN_TOKENS.radius.control,
      backgroundColor: colors.pink,
    },
    actionDisabled: { opacity: 0.6 },
    actionText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
    claimedPill: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    claimedText: { color: colors.green, fontSize: 11, fontWeight: '800' },
    inProgress: { color: colors.muted, fontSize: 11, fontWeight: '700' },
    badgesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    badgeCard: {
      width: '48%',
      padding: 10,
      borderRadius: GOON_DESIGN_TOKENS.radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      gap: 4,
    },
    badgeLocked: { opacity: 0.62 },
    badgeIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
    badgeEmoji: { fontSize: 20 },
    badgeName: { color: colors.text, fontSize: 12, fontWeight: '800', minHeight: 30 },
    mutedText: { color: colors.muted },
    badgeDesc: { color: colors.muted, fontSize: 10, lineHeight: 14, minHeight: 28 },
    badgeRarity: { color: colors.muted, fontSize: 9, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
    badgeDate: { color: colors.muted, fontSize: 9 },
    statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    statTile: {
      flexBasis: '31%',
      flexGrow: 1,
      alignItems: 'center',
      gap: 2,
      paddingVertical: 10,
      borderRadius: GOON_DESIGN_TOKENS.radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    statValue: { color: colors.text, fontSize: 18, fontWeight: '900' },
    statLabel: { color: colors.muted, fontSize: 9, fontWeight: '700', textAlign: 'center' },
    historyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
    historyIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised },
    historyEmoji: { fontSize: 16 },
    historyCopy: { flex: 1, gap: 1 },
    historyTitle: { color: colors.text, fontSize: 12, fontWeight: '700' },
    historyDate: { color: colors.muted, fontSize: 10 },
    historyPoints: { color: colors.green, fontSize: 12, fontWeight: '800' },
    loadingWrap: { padding: GOON_DESIGN_TOKENS.spacing.md, gap: 10 },
    skeleton: { backgroundColor: colors.surfaceRaised, borderRadius: GOON_DESIGN_TOKENS.radius.card },
    skeletonHero: { height: 160 },
    skeletonLine: { height: 42 },
    skeletonTile: { height: 90 },
    loader: { marginTop: 16 },
    errorState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
    errorText: { color: colors.muted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
    retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
    retryText: { color: colors.tintText, fontSize: 14, fontWeight: '800' },
  });
}
