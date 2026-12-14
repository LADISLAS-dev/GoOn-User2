import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { AlertTriangle, ArrowLeft, Check, ChevronDown, Clock3, Gift, ShieldCheck, Store, X } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import { createGoOnRewardsClaim, getGoOnRewardsClaimSources, getGoOnRewardsClaims } from '../services/api';
import TopStrip from '../components/TopStrip';

const STATUS_COLORS = { pending: 'warning', in_review: 'warning', resolved: 'good', rejected: 'neutral' };

export default function GoOnRewardsClaimsScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const { colors, isDark } = useTheme();
  const french = activeLanguage === 'fr';
  const palette = GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'];
  const styles = createStyles(colors, palette);
  const [sources, setSources] = useState([]);
  const [claims, setClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [comment, setComment] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [result, setResult] = useState(null);
  const [ineligibleKeys, setIneligibleKeys] = useState([]);
  const [expanded, setExpanded] = useState('');

  const copy = french ? {
    title: 'Points manquants', back: 'Retour',
    intro: 'Vérifie une opération payée. Le serveur contrôle le paiement, l’éligibilité et le registre des points. Tu ne peux pas modifier ton solde.',
    sources: 'Mes opérations récentes', claims: 'Mes demandes', none: 'Aucune opération payée récente.', noneHint: 'Tes commandes et rendez-vous payés apparaîtront ici.',
    noClaims: 'Aucune demande envoyée.', noClaimsHint: 'Une demande sert à faire vérifier une opération.', error: 'Impossible de charger tes opérations.',
    retry: 'Réessayer', check: 'Vérifier', checking: 'Vérification…', hasPoints: 'Points reçus', claimPending: 'Vérification en cours',
    comment: 'Commentaire (facultatif)', commentPlaceholder: 'Explique brièvement le problème', claimError: 'Impossible d’envoyer la demande.',
    already: 'Points déjà attribués', notEligible: 'Transaction non éligible', sent: 'Demande envoyée', inProgress: 'Vérification en cours',
    resolved: 'Résolue', rejected: 'Refusée', updates: 'Historique', close: 'Fermer', noAnomaly: 'Aucune anomalie détectée',
    pointsAdded: 'Points ajoutés', pending: 'Demande envoyée', review: 'En cours',
    notEligibleHint: 'Aucune demande n’est créée pour cette opération.',
    reasons: {
      program_disabled: 'Cette entreprise n’a pas activé GoOn Rewards. Cette opération ne donne pas de points.',
      payment_not_completed: 'Le paiement n’est pas terminé. Les points arrivent après le paiement complet.',
      channel_not_eligible: 'Cette commande ne fait pas partie du programme GoOn Rewards.',
      payment_method_not_eligible: 'Ce moyen de paiement ne donne pas de GoOn Points.',
      source_not_found: 'Cette opération est introuvable.',
      outside_recovery_window: 'Cette opération est trop ancienne pour une correction automatique.',
    },
  } : {
    title: 'Missing points', back: 'Back',
    intro: 'Check a paid operation. The server verifies the payment, the eligibility and the points ledger. You cannot change your balance.',
    sources: 'My recent operations', claims: 'My requests', none: 'No recent paid operation.', noneHint: 'Your paid orders and appointments will appear here.',
    noClaims: 'No request sent.', noClaimsHint: 'A request asks the team to verify an operation.', error: 'Unable to load your operations.',
    retry: 'Retry', check: 'Check', checking: 'Checking…', hasPoints: 'Points received', claimPending: 'Verification in progress',
    comment: 'Comment (optional)', commentPlaceholder: 'Briefly explain the issue', claimError: 'Unable to send the request.',
    already: 'Points already awarded', notEligible: 'Operation not eligible', sent: 'Request sent', inProgress: 'Verification in progress',
    resolved: 'Resolved', rejected: 'Rejected', updates: 'History', close: 'Close', noAnomaly: 'No anomaly detected',
    pointsAdded: 'Points added', pending: 'Request sent', review: 'In review',
    notEligibleHint: 'No request is created for this operation.',
    reasons: {
      program_disabled: 'This business does not run GoOn Rewards. This operation gives no points.',
      payment_not_completed: 'The payment is not finished. Points arrive after the full payment.',
      channel_not_eligible: 'This order is not part of the GoOn Rewards program.',
      payment_method_not_eligible: 'This payment method does not give GoOn Points.',
      source_not_found: 'This operation cannot be found.',
      outside_recovery_window: 'This operation is too old for an automatic correction.',
    },
  };

  const load = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true); else setLoading(true);
    try {
      const [sourceList, claimPage] = await Promise.allSettled([getGoOnRewardsClaimSources(), getGoOnRewardsClaims({ limit: 10 })]);
      if (sourceList.status === 'fulfilled') setSources(sourceList.value);
      if (claimPage.status === 'fulfilled') setClaims(claimPage.value.claims || []);
      setError(sourceList.status === 'rejected' ? (sourceList.reason?.response?.data?.error || copy.error) : '');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [copy.error]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Coming from an order or appointment: the server checks (and fixes) that source at once.
  const autoChecked = useRef(false);
  useEffect(() => {
    const params = route?.params;
    if (!params?.sourceId || autoChecked.current) return;
    autoChecked.current = true;
    check({
      sourceType: params.sourceType === 'appointment' ? 'appointment' : 'order',
      sourceId: String(params.sourceId),
    });
  }, [route?.params]);

  const check = async (source) => {
    if (busyKey) return;
    const key = `${source.sourceType}:${source.sourceId}`;
    setBusyKey(key);
    setResult(null);
    try {
      const data = await createGoOnRewardsClaim({ sourceType: source.sourceType, sourceId: source.sourceId, comment });
      const status = data?.check?.status || 'pending_award';
      setResult({
        status,
        key,
        points: data?.check?.points || 0,
        reason: data?.check?.reason || '',
        message: data?.check?.message || '',
        created: Boolean(data?.created),
      });
      if (status === 'not_eligible') setIneligibleKeys((current) => [...new Set([...current, key])]);
      setComment('');
      await load({ silent: true });
    } catch (claimError) {
      Alert.alert(copy.title, claimError?.response?.data?.error || copy.claimError);
    } finally { setBusyKey(''); }
  };

  const resultMessage = () => {
    if (!result) return '';
    if (result.status === 'already_awarded') return `${copy.already} · ${result.points} pts`;
    if (result.status === 'not_eligible') {
      return copy.reasons[result.reason] || result.message || copy.notEligible;
    }
    return result.created ? copy.sent : (result.message || copy.inProgress);
  };

  const formatAmount = (minor, currency) => {
    const code = currency || 'USD';
    try {
      const digits = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits;
      return new Intl.NumberFormat(french ? 'fr-FR' : 'en-US', { style: 'currency', currency: code }).format(Number(minor || 0) / (10 ** digits));
    } catch (_) {
      return `${Number(minor || 0) / 100} ${code}`;
    }
  };
  const statusLabel = (status) => ({ pending: copy.pending, in_review: copy.review, resolved: copy.resolved, rejected: copy.rejected }[status] || status);
  const outcomeLabel = (outcome) => ({ points_added: copy.pointsAdded, no_anomaly: copy.noAnomaly, not_eligible: copy.notEligible }[outcome] || '');

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <TopStrip color={colors.surface} />
      <View style={styles.header}>
        <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={copy.back} style={styles.iconButton}><ArrowLeft size={20} color={colors.text} /></Pressable>
        <Text style={styles.title}>{copy.title}</Text>
        <ShieldCheck size={20} color={colors.tintText} />
      </View>
      {loading && !sources.length ? <ActivityIndicator style={styles.loader} color={colors.pink} /> : (
        <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load({ silent: true })} tintColor={colors.pink} />}>
          {error ? <View style={styles.state}><AlertTriangle size={22} color={colors.muted} /><Text style={styles.stateText}>{error}</Text><Pressable onPress={() => load()} accessibilityRole="button" style={styles.primary}><Text style={styles.primaryText}>{copy.retry}</Text></Pressable></View> : null}
          <Text style={styles.intro}>{copy.intro}</Text>
          {result ? <View style={[styles.resultCard, result.status === 'already_awarded' ? styles.resultGood : result.status === 'not_eligible' ? styles.resultWarn : styles.resultNeutral]}>
            <View style={styles.resultCopy}>
              <Text style={styles.resultTitle}>{resultMessage()}</Text>
              {result.status === 'not_eligible' ? <Text style={styles.resultHint}>{copy.notEligibleHint}</Text> : null}
            </View>
            <Pressable onPress={() => setResult(null)} accessibilityRole="button" accessibilityLabel={copy.close}><X size={16} color={colors.muted} /></Pressable>
          </View> : null}

          <Text style={styles.sectionTitle}>{copy.sources}</Text>
          {sources.length ? sources.map((source) => {
            const key = `${source.sourceType}:${source.sourceId}`;
            return <View key={key} style={styles.row}>
              <View style={styles.rowIcon}><Store size={18} color={colors.tintText} /></View>
              <View style={styles.rowCopy}>
                <Text style={styles.rowTitle}>{source.reference || source.sourceId}</Text>
                <Text style={styles.rowMeta}>{source.sourceType === 'order' ? (french ? 'Commande' : 'Order') : (french ? 'Rendez-vous' : 'Appointment')} · {new Date(source.createdAt).toLocaleDateString(french ? 'fr-FR' : 'en-US')} · {formatAmount(source.amountMinor, source.currency)}</Text>
              </View>
              {source.hasPoints ? <Text style={styles.goodTag}>{copy.hasPoints}</Text>
                : source.claimPending ? <Text style={styles.warnTag}>{copy.claimPending}</Text>
                  : ineligibleKeys.includes(key) ? <Text style={styles.neutralTag}>{copy.notEligible}</Text>
                  : <Pressable onPress={() => check(source)} disabled={Boolean(busyKey)} accessibilityRole="button" accessibilityLabel={`${copy.check} ${source.reference || source.sourceId}`} style={[styles.smallButton, Boolean(busyKey) && styles.disabled]}>
                    <Text style={styles.smallButtonText}>{busyKey === key ? copy.checking : copy.check}</Text>
                  </Pressable>}
            </View>;
          }) : <View style={styles.state}><Gift size={22} color={colors.muted} /><Text style={styles.stateText}>{copy.none}</Text><Text style={styles.stateHint}>{copy.noneHint}</Text></View>}
          {sources.length ? <TextInput value={comment} onChangeText={setComment} placeholder={copy.commentPlaceholder} placeholderTextColor={colors.muted} style={styles.input} accessibilityLabel={copy.comment} maxLength={500} /> : null}

          <Text style={styles.sectionTitle}>{copy.claims}</Text>
          {claims.length ? claims.map((claim) => {
            const isOpen = String(expanded) === String(claim._id);
            return <View key={String(claim._id)} style={styles.claimCard}>
              <Pressable onPress={() => setExpanded(isOpen ? '' : String(claim._id))} accessibilityRole="button" accessibilityState={{ expanded: isOpen }} style={styles.claimHead}>
                <View style={styles.rowCopy}>
                  <Text style={styles.rowTitle}>{claim.reference || claim.sourceId}</Text>
                  <Text style={styles.rowMeta}>{new Date(claim.createdAt).toLocaleDateString(french ? 'fr-FR' : 'en-US')}{claim.outcome ? ` · ${outcomeLabel(claim.outcome)}` : ''}</Text>
                </View>
                <Text style={claim.status === 'resolved' ? styles.goodTag : claim.status === 'rejected' ? styles.neutralTag : styles.warnTag}>{statusLabel(claim.status)}</Text>
                <ChevronDown size={16} color={colors.muted} style={isOpen ? styles.chevronOpen : undefined} />
              </Pressable>
              {isOpen ? <View style={styles.updates}>
                <Text style={styles.updatesTitle}>{copy.updates}</Text>
                {(claim.updates || []).map((update, index) => <View key={`${claim._id}-${index}`} style={styles.updateRow}>
                  <Clock3 size={13} color={colors.muted} />
                  <Text style={styles.updateText}>{new Date(update.at).toLocaleString(french ? 'fr-FR' : 'en-US', { dateStyle: 'short', timeStyle: 'short' })} · {statusLabel(update.status)}{update.message ? ` — ${update.message}` : ''}</Text>
                </View>)}
              </View> : null}
            </View>;
          }) : <View style={styles.state}><Check size={22} color={colors.muted} /><Text style={styles.stateText}>{copy.noClaims}</Text><Text style={styles.stateHint}>{copy.noClaimsHint}</Text></View>}
        </ScrollView>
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
    content: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: GOON_DESIGN_TOKENS.spacing.md, paddingBottom: GOON_DESIGN_TOKENS.spacing.xl, gap: GOON_DESIGN_TOKENS.spacing.sm },
    intro: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption, lineHeight: 19 },
    sectionTitle: { marginTop: GOON_DESIGN_TOKENS.spacing.sm, color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.subtitle, fontWeight: '800' },
    resultCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: GOON_DESIGN_TOKENS.spacing.sm, padding: GOON_DESIGN_TOKENS.spacing.sm, borderRadius: GOON_DESIGN_TOKENS.radius.control, borderWidth: 1 },
    resultGood: { borderColor: colors.green, backgroundColor: colors.tint },
    resultWarn: { borderColor: colors.border, backgroundColor: colors.surfaceRaised },
    resultNeutral: { borderColor: colors.border, backgroundColor: colors.surface },
    resultCopy: { flex: 1, gap: 3 },
    resultTitle: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '700' },
    resultHint: { color: colors.muted, fontSize: 11, lineHeight: 15 },
    row: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm, minHeight: 64, padding: GOON_DESIGN_TOKENS.spacing.sm, borderRadius: GOON_DESIGN_TOKENS.radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    rowIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.tint },
    rowCopy: { flex: 1, gap: 2 },
    rowTitle: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '700' },
    rowMeta: { color: colors.muted, fontSize: 11 },
    goodTag: { color: colors.green, fontSize: 11, fontWeight: '800' },
    warnTag: { color: colors.text, fontSize: 11, fontWeight: '700' },
    neutralTag: { color: colors.muted, fontSize: 11, fontWeight: '700' },
    smallButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: GOON_DESIGN_TOKENS.spacing.sm, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.pink },
    smallButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
    disabled: { opacity: 0.5 },
    input: { minHeight: 44, paddingHorizontal: GOON_DESIGN_TOKENS.spacing.sm, borderRadius: GOON_DESIGN_TOKENS.radius.control, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.caption },
    claimCard: { borderRadius: GOON_DESIGN_TOKENS.radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    claimHead: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm, minHeight: 60, padding: GOON_DESIGN_TOKENS.spacing.sm },
    chevronOpen: { transform: [{ rotate: '180deg' }] },
    updates: { paddingHorizontal: GOON_DESIGN_TOKENS.spacing.sm, paddingBottom: GOON_DESIGN_TOKENS.spacing.sm, gap: 4 },
    updatesTitle: { color: colors.text, fontSize: 11, fontWeight: '700' },
    updateRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
    updateText: { flex: 1, color: colors.muted, fontSize: 11, lineHeight: 16 },
    state: { alignItems: 'center', gap: 6, paddingVertical: GOON_DESIGN_TOKENS.spacing.lg },
    stateText: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '700', textAlign: 'center' },
    stateHint: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption, textAlign: 'center' },
    primary: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: GOON_DESIGN_TOKENS.spacing.md, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.pink, marginTop: 6 },
    primaryText: { color: '#FFFFFF', fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '800' },
    loader: { marginTop: GOON_DESIGN_TOKENS.spacing.xl },
  });
}
