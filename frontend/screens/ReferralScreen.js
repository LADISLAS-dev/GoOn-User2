import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowRight, Check, ChevronLeft, Copy, Gift, Link2, Share2, ShieldCheck, Sparkles, Ticket, Users, Wallet, XCircle,
} from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useUser } from '../context/UserContext';
import {
  acceptGrowthInvite, cancelGrowthReferralPayoutRequest, createGrowthInvite, createGrowthReferralPayoutRequest,
  getGrowthInvites, getGrowthReferralPayouts, revokeGrowthInvite,
} from '../services/api';
import { inviteShareText, normalizeInviteCode, referralStatusLabel } from '../utils/growthFormat';

const ACCENT = '#8F2AC3';

function shortDate(value, isFrench) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(isFrench ? 'fr-FR' : 'en-US', { day: '2-digit', month: 'short' });
}

function friendlyFraudReasons(flags, copy) {
  const list = (Array.isArray(flags) ? flags : [])
    .map((flag) => copy.fraudReasons[flag])
    .filter(Boolean);
  return list.length ? list.join(', ') : copy.fraudUnknown;
}

export default function ReferralScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const { isDark } = useTheme();
  const { user, isGuest } = useUser();
  const isFrench = activeLanguage === 'fr';
  const [data, setData] = useState({ codes: [], stats: {}, referrals: [] });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [codeInput, setCodeInput] = useState(normalizeInviteCode(route?.params?.code || ''));
  const [showAcceptCode, setShowAcceptCode] = useState(Boolean(normalizeInviteCode(route?.params?.code || '')));
  const [showInactiveCodes, setShowInactiveCodes] = useState(false);
  const [payoutOptions, setPayoutOptions] = useState({ wallet: {}, minPayoutMinor: 1000, payoutRequests: [] });
  const [payoutMethod, setPayoutMethod] = useState('paypal');
  const [payoutDestination, setPayoutDestination] = useState('');
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutBusy, setPayoutBusy] = useState(false);

  const palette = useMemo(() => ({
    background: isDark ? '#100D13' : '#F8F0FF',
    surface: isDark ? '#19151D' : '#FFFFFF',
    surfaceSoft: isDark ? '#221B29' : '#FBF7FF',
    border: isDark ? '#30283B' : '#E9DDF5',
    text: isDark ? '#F6F2FA' : '#1A1A2E',
    muted: isDark ? '#A9A1B3' : '#6B6B8A',
    successBg: isDark ? '#153524' : '#E7F7EC',
    successText: isDark ? '#8FE0AE' : '#237A4A',
    warningBg: isDark ? '#3A2A12' : '#FFF4E5',
    warningText: isDark ? '#FFD08A' : '#9A5B00',
    dangerBg: isDark ? '#3A1B1B' : '#FDE8E7',
    dangerText: isDark ? '#FFB3AD' : '#8B2B24',
  }), [isDark]);

  const copy = isFrench ? {
    title: 'Parrainage', subtitle: 'Ton programme de parrainage GoOn',
    back: 'Retour', login: 'Connectez-vous pour parrainer vos proches.',
    error: 'Impossible de charger vos invitations.',
    noticeCreated: 'Ton code est prêt. Partage-le autour de toi !',
    accepted: 'Code accepté. Le parrainage est enregistré.',
    acceptedPending: 'Code accepté. Le parrainage sera vérifié par l’équipe GoOn.',
    revoked: 'Code révoqué.', shareError: 'Le partage n’est pas disponible sur cet appareil.',
    offerEyebrow: 'PROGRAMME DE PARRAINAGE',
    offerTitle: (amount) => `Gagne ${amount} par ami qui rejoint GoOn`,
    offerSubtitle: (amount) => `Partage ton code. Ton ami le valide, vérifie son compte et utilise l’app : ${amount} arrivent dans ton solde.`,
    perFriend: (amount) => `${amount} / ami`,
    dailyMax: (amount, limit) => `Jusqu’à ${amount} / jour · ${limit} amis max`,
    payoutFrom: (min) => `Retrait dès ${min}`,
    balanceLabel: 'Solde de parrainage',
    missingForPayout: (missing, min) => `Encore ${missing} pour atteindre le retrait minimum (${min}).`,
    readyForPayout: (min) => `Tu peux demander un retrait (minimum ${min}).`,
    miniInvited: 'Amis invités', miniActive: 'En cours', miniEarned: 'Total gagné',
    howTitle: 'Comment ça marche',
    step1Title: 'Partage ton code', step1Body: 'Envoie ton lien ou ton code à un ami.',
    step2Title: 'Ton ami rejoint GoOn', step2Body: 'Il crée son compte et accepte ton code.',
    step3Title: 'Il utilise l’app', step3Body: (amount) => `Son compte est vérifié et il utilise GoOn : ${amount} crédités automatiquement.`,
    conditionsTitle: 'Pour recevoir l’argent, ton filleul doit :',
    conditions: (maxInvites) => [
      'Créer son compte et accepter ton code.',
      'Avoir un compte vérifié (email ou téléphone).',
      'Se connecter et utiliser GoOn.',
      'Ne pas être toi : pas le même téléphone, appareil ou réseau.',
      `Respecter la limite de ${maxInvites} filleuls par jour.`,
    ],
    haveCode: 'J’ai reçu un code de parrainage',
    haveCodeHide: 'Masquer', acceptTitle: 'Utiliser un code reçu', acceptPlaceholder: 'Ex. GOON2026', accept: 'Utiliser le code',
    myCodeTitle: 'Mon code de parrainage', codeLabel: 'CODE',
    myCodeEmptyTitle: 'Crée ton code de parrainage', myCodeEmptyBody: 'Un seul code suffit. Partage-le autour de toi et suis tes filleuls ici.',
    create: 'Créer mon code', creating: 'Création…', createAnother: 'Créer un autre code',
    share: 'Partager mon lien', copyCode: 'Copier le code', revoke: 'Révoquer', shareLink: 'Lien de partage',
    uses: (used, max) => `${used} / ${max} utilisations`,
    inactiveTitle: (count) => `Anciens codes (${count})`, showInactive: 'Voir', hideInactive: 'Masquer',
    referralsTitle: 'Mes filleuls', friendFallback: 'Ami GoOn', codeWord: 'Code',
    noReferrals: 'Aucun filleul pour le moment. Partage ton code : dès qu’un ami le valide, tu le verras ici.',
    stepAccepted: 'Code accepté', stepVerified: 'Compte vérifié', stepConnected: 'S’est connecté', stepUsed: 'A utilisé l’app',
    rewardCredited: (amount, date) => `${amount} crédités${date ? ` · ${date}` : ''}`,
    rewardWaitingUse: (amount) => `${amount} seront crédités dès sa première utilisation de GoOn.`,
    rewardUnderReview: (reasons) => `En vérification : ${reasons}. L’équipe GoOn va valider ce parrainage.`,
    rewardRejected: (reason) => `Parrainage refusé${reason ? ` : ${reason}` : '.'}`,
    fraudReasons: {
      unverified_account: 'compte non vérifié', same_network: 'même réseau', same_device: 'même appareil',
      same_phone: 'même téléphone', disposable_email: 'email temporaire', daily_limit: 'limite quotidienne', code_limit: 'limite du code',
    },
    fraudUnknown: 'vérification en cours',
    payoutTitle: 'Retrait de tes gains', payoutAmount: 'Montant ($)',
    payoutDestination: 'Destination (email PayPal, IBAN, numéro mobile)',
    payoutDestinationPlaceholder: 'Ex. moi@email.com ou IBAN', payoutSubmit: 'Envoyer la demande', payoutSending: 'Envoi…',
    payoutSent: 'Demande de paiement envoyée à l’administration.', payoutCancelled: 'Demande de paiement annulée.',
    payoutHistory: 'Mes demandes', cancelRequest: 'Annuler',
    payoutHint: (available, min) => `Disponible : ${available} · minimum de retrait : ${min}`,
    payoutLocked: (missing, min) => `Le retrait est disponible à partir de ${min}. Il te manque ${missing} en attendant.`,
    payoutMethods: { paypal: 'PayPal', bank_transfer: 'Virement', mobile_money: 'Mobile money' },
    payoutStatuses: { pending: 'En attente', approved: 'Acceptée', rejected: 'Refusée', cancelled: 'Annulée', paid: 'Payée' },
    payoutError: 'Impossible d’enregistrer la demande de paiement.',
    signIn: 'Se connecter',
  } : {
    title: 'Referrals', subtitle: 'Your GoOn referral program',
    back: 'Back', login: 'Sign in to invite friends.',
    error: 'Unable to load your invites.',
    noticeCreated: 'Your code is ready. Share it with friends!',
    accepted: 'Code accepted. The referral is saved.',
    acceptedPending: 'Code accepted. The referral will be reviewed by the GoOn team.',
    revoked: 'Code revoked.', shareError: 'Sharing is not available on this device.',
    offerEyebrow: 'REFERRAL PROGRAM',
    offerTitle: (amount) => `Earn ${amount} for every friend who joins GoOn`,
    offerSubtitle: (amount) => `Share your code. Your friend uses it, verifies their account and uses the app: ${amount} lands in your balance.`,
    perFriend: (amount) => `${amount} / friend`,
    dailyMax: (amount, limit) => `Up to ${amount} / day · ${limit} friends max`,
    payoutFrom: (min) => `Cash out from ${min}`,
    balanceLabel: 'Referral balance',
    missingForPayout: (missing, min) => `${missing} to go before the minimum payout (${min}).`,
    readyForPayout: (min) => `You can request a payout (minimum ${min}).`,
    miniInvited: 'Friends invited', miniActive: 'In progress', miniEarned: 'Total earned',
    howTitle: 'How it works',
    step1Title: 'Share your code', step1Body: 'Send your link or code to a friend.',
    step2Title: 'Your friend joins GoOn', step2Body: 'They create an account and accept your code.',
    step3Title: 'They use the app', step3Body: (amount) => `Their account is verified and they use GoOn: ${amount} is credited automatically.`,
    conditionsTitle: 'To get paid, your friend must:',
    conditions: (maxInvites) => [
      'Create an account and accept your code.',
      'Have a verified account (email or phone).',
      'Sign in and use GoOn.',
      'Not be you: not the same phone, device or network.',
      `Stay within the limit of ${maxInvites} friends per day.`,
    ],
    haveCode: 'I received a referral code',
    haveCodeHide: 'Hide', acceptTitle: 'Use a received code', acceptPlaceholder: 'E.g. GOON2026', accept: 'Use code',
    myCodeTitle: 'My referral code', codeLabel: 'CODE',
    myCodeEmptyTitle: 'Create your referral code', myCodeEmptyBody: 'One code is enough. Share it and track your friends here.',
    create: 'Create my code', creating: 'Creating…', createAnother: 'Create another code',
    share: 'Share my link', copyCode: 'Copy code', revoke: 'Revoke', shareLink: 'Share link',
    uses: (used, max) => `${used} / ${max} uses`,
    inactiveTitle: (count) => `Previous codes (${count})`, showInactive: 'Show', hideInactive: 'Hide',
    referralsTitle: 'My referrals', friendFallback: 'GoOn friend', codeWord: 'Code',
    noReferrals: 'No referral yet. Share your code: when a friend accepts it, you will see them here.',
    stepAccepted: 'Code accepted', stepVerified: 'Account verified', stepConnected: 'Signed in', stepUsed: 'Used the app',
    rewardCredited: (amount, date) => `${amount} credited${date ? ` · ${date}` : ''}`,
    rewardWaitingUse: (amount) => `${amount} will be credited as soon as they first use GoOn.`,
    rewardUnderReview: (reasons) => `Under review: ${reasons}. The GoOn team will validate this referral.`,
    rewardRejected: (reason) => `Referral rejected${reason ? `: ${reason}` : '.'}`,
    fraudReasons: {
      unverified_account: 'account not verified', same_network: 'same network', same_device: 'same device',
      same_phone: 'same phone', disposable_email: 'temporary email', daily_limit: 'daily limit', code_limit: 'code limit',
    },
    fraudUnknown: 'review in progress',
    payoutTitle: 'Withdraw your earnings', payoutAmount: 'Amount ($)',
    payoutDestination: 'Destination (PayPal email, IBAN, mobile number)',
    payoutDestinationPlaceholder: 'E.g. me@email.com or IBAN', payoutSubmit: 'Send request', payoutSending: 'Sending…',
    payoutSent: 'Payout request sent to the admin.', payoutCancelled: 'Payout request cancelled.',
    payoutHistory: 'My requests', cancelRequest: 'Cancel',
    payoutHint: (available, min) => `Available: ${available} · minimum payout: ${min}`,
    payoutLocked: (missing, min) => `Payout is available from ${min}. You still need ${missing}.`,
    payoutMethods: { paypal: 'PayPal', bank_transfer: 'Bank transfer', mobile_money: 'Mobile money' },
    payoutStatuses: { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled', paid: 'Paid' },
    payoutError: 'Unable to save the payout request.',
    signIn: 'Sign in',
  };

  const load = useCallback(async ({ silent = false } = {}) => {
    if (isGuest || !user) { setLoading(false); return; }
    if (silent) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const [result, payouts] = await Promise.all([
        getGrowthInvites(),
        getGrowthReferralPayouts().catch(() => null),
      ]);
      setData({
        codes: Array.isArray(result?.codes) ? result.codes : [],
        stats: result?.stats || {},
        referrals: Array.isArray(result?.referrals) ? result.referrals : [],
      });
      if (payouts) {
        setPayoutOptions(payouts);
        setPayoutAmount((current) => {
          if (current) return current;
          const available = Number(payouts.wallet?.availableMinor || 0);
          const min = Number(payouts.minPayoutMinor || 1000);
          return available >= min ? (available / 100).toFixed(2) : current;
        });
      }
    } catch (loadError) {
      setError(loadError?.response?.data?.error || copy.error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [copy.error, isGuest, user]);

  useEffect(() => { load(); }, [load]);

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await createGrowthInvite({ rewardDescription: isFrench ? 'Invitation GoOn' : 'GoOn invite' });
      setNotice(copy.noticeCreated);
      await load({ silent: true });
      if (result?.data?.code) Share.share({ message: inviteShareText(result.data.code, isFrench) }).catch(() => setNotice(copy.shareError));
    } catch (createError) {
      setError(createError?.response?.data?.error || copy.error);
    } finally {
      setBusy(false);
    }
  };

  const share = async (code) => {
    try {
      await Share.share({ message: inviteShareText(code, isFrench) });
    } catch (_) {
      setNotice(copy.shareError);
    }
  };

  const revoke = async (codeId) => {
    setBusy(true);
    try {
      await revokeGrowthInvite(codeId);
      setNotice(copy.revoked);
      await load({ silent: true });
    } catch (revokeError) {
      setError(revokeError?.response?.data?.error || copy.error);
    } finally {
      setBusy(false);
    }
  };

  const accept = async () => {
    const code = normalizeInviteCode(codeInput);
    if (!code) return;
    setBusy(true);
    setError('');
    try {
      const accepted = await acceptGrowthInvite(code);
      setCodeInput('');
      setShowAcceptCode(false);
      setNotice(accepted?.status === 'pending' ? copy.acceptedPending : copy.accepted);
      await load({ silent: true });
    } catch (acceptError) {
      setError(acceptError?.response?.data?.error || copy.error);
    } finally {
      setBusy(false);
    }
  };

  const requestPayout = async () => {
    const amount = Number(String(payoutAmount).replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) {
      setError(copy.payoutError);
      return;
    }
    setPayoutBusy(true);
    setError('');
    try {
      await createGrowthReferralPayoutRequest({
        amountMinor: Math.round(amount * 100),
        method: payoutMethod,
        destination: payoutDestination.trim(),
      });
      setNotice(copy.payoutSent);
      setPayoutDestination('');
      setPayoutAmount('');
      await load({ silent: true });
    } catch (requestError) {
      setError(requestError?.response?.data?.error || copy.payoutError);
    } finally {
      setPayoutBusy(false);
    }
  };

  const cancelPayoutRequest = async (requestId) => {
    setPayoutBusy(true);
    setError('');
    try {
      await cancelGrowthReferralPayoutRequest(requestId);
      setNotice(copy.payoutCancelled);
      await load({ silent: true });
    } catch (cancelError) {
      setError(cancelError?.response?.data?.error || copy.payoutError);
    } finally {
      setPayoutBusy(false);
    }
  };

  const styles = useMemo(() => createStyles(palette), [palette]);
  const stats = data.stats || {};
  const referrals = data.referrals || [];
  const activeCodes = data.codes.filter((code) => code.status === 'active');
  const inactiveCodes = data.codes.filter((code) => code.status !== 'active');
  const wallet = payoutOptions.wallet || stats.wallet || {};
  const availableMinor = Number(wallet.availableMinor || 0);
  const minPayoutMinor = Number(payoutOptions.minPayoutMinor || stats.minPayoutMinor || 1000);
  const rewardAmountMinor = Number(stats.rewardAmountMinor || payoutOptions.rewardAmountMinor || 500);
  const maxInvitesPerDay = Number(stats.maxInvitesPerDay || 20);
  const payoutRequests = Array.isArray(payoutOptions.payoutRequests) ? payoutOptions.payoutRequests : [];
  const payoutMethods = ['paypal', 'bank_transfer', 'mobile_money'];
  const formatMoneyMinor = (minor) => `$${(Math.max(0, Number(minor) || 0) / 100).toFixed(2)}`;
  const rewardLabel = formatMoneyMinor(rewardAmountMinor);
  const payoutProgress = minPayoutMinor > 0 ? Math.min(1, availableMinor / minPayoutMinor) : 1;
  const missingForPayout = Math.max(0, minPayoutMinor - availableMinor);
  const inProgressCount = Number(stats.pending || 0) + Number(stats.qualified || 0);
  const totalEarnedMinor = Number(wallet.lifetimeEarnedMinor || 0);

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={copy.back}>
          <ChevronLeft size={21} color={palette.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.subtitle}>{copy.subtitle}</Text>
        </View>
        <View style={styles.headerIcon}><Gift size={20} color={ACCENT} /></View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load({ silent: true })} tintColor={ACCENT} />}
      >
        {isGuest || !user ? (
          <View style={styles.guestCard}>
            <Users size={26} color={ACCENT} />
            <Text style={styles.guestText}>{copy.login}</Text>
            <TouchableOpacity style={styles.primaryButton} onPress={() => navigation.navigate('Login')} accessibilityRole="button">
              <Text style={styles.primaryText}>{copy.signIn}</Text>
              <ArrowRight size={16} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {notice ? <Text style={styles.notice}>{notice}</Text> : null}
            {error ? <Text style={styles.error}>{error}</Text> : null}

            <View style={styles.heroCard}>
              <View style={styles.heroDecorA} />
              <View style={styles.heroDecorB} />
              <View style={styles.heroEyebrowRow}>
                <Sparkles size={14} color="#F6D8FF" />
                <Text style={styles.heroEyebrow}>{copy.offerEyebrow}</Text>
              </View>
              <Text style={styles.heroTitle}>{copy.offerTitle(rewardLabel)}</Text>
              <Text style={styles.heroSubtitle}>{copy.offerSubtitle(rewardLabel)}</Text>
              <View style={styles.chipRow}>
                <View style={styles.heroChip}><Text style={styles.heroChipText}>{copy.perFriend(rewardLabel)}</Text></View>
                <View style={styles.heroChip}><Text style={styles.heroChipText}>{copy.dailyMax(formatMoneyMinor(rewardAmountMinor * maxInvitesPerDay), maxInvitesPerDay)}</Text></View>
                <View style={styles.heroChip}><Text style={styles.heroChipText}>{copy.payoutFrom(formatMoneyMinor(minPayoutMinor))}</Text></View>
              </View>
              <View style={styles.heroBalanceBox}>
                <View style={styles.heroBalanceTop}>
                  <Text style={styles.heroBalanceLabel}>{copy.balanceLabel}</Text>
                  <Text style={styles.heroBalanceValue}>{formatMoneyMinor(availableMinor)}</Text>
                </View>
                <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${Math.round(payoutProgress * 100)}%` }]} /></View>
                <Text style={styles.heroBalanceHint}>{availableMinor >= minPayoutMinor ? copy.readyForPayout(formatMoneyMinor(minPayoutMinor)) : copy.missingForPayout(formatMoneyMinor(missingForPayout), formatMoneyMinor(minPayoutMinor))}</Text>
              </View>
            </View>

            <View style={styles.miniStatsRow}>
              <View style={styles.miniStat}>
                <Users size={16} color={ACCENT} />
                <Text style={styles.miniStatValue}>{Number(stats.total || referrals.length).toLocaleString(isFrench ? 'fr-FR' : 'en-US')}</Text>
                <Text style={styles.miniStatLabel}>{copy.miniInvited}</Text>
              </View>
              <View style={styles.miniStat}>
                <Ticket size={16} color={ACCENT} />
                <Text style={styles.miniStatValue}>{inProgressCount}</Text>
                <Text style={styles.miniStatLabel}>{copy.miniActive}</Text>
              </View>
              <View style={styles.miniStat}>
                <Gift size={16} color={ACCENT} />
                <Text style={styles.miniStatValue}>{formatMoneyMinor(totalEarnedMinor)}</Text>
                <Text style={styles.miniStatLabel}>{copy.miniEarned}</Text>
              </View>
            </View>

            {showAcceptCode ? (
              <View style={styles.acceptCard}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionTitle}>{copy.acceptTitle}</Text>
                  <TouchableOpacity onPress={() => setShowAcceptCode(false)} accessibilityRole="button">
                    <Text style={styles.linkButtonText}>{copy.haveCodeHide}</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.acceptRow}>
                  <TextInput
                    style={styles.input}
                    value={codeInput}
                    onChangeText={(value) => setCodeInput(normalizeInviteCode(value))}
                    placeholder={copy.acceptPlaceholder}
                    placeholderTextColor={palette.muted}
                    autoCapitalize="characters"
                    maxLength={16}
                  />
                  <TouchableOpacity style={styles.acceptButton} onPress={accept} disabled={busy || !normalizeInviteCode(codeInput)} accessibilityRole="button">
                    <Text style={styles.acceptText}>{copy.accept}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <TouchableOpacity style={styles.haveCodeButton} onPress={() => setShowAcceptCode(true)} accessibilityRole="button">
                <Text style={styles.haveCodeText}>{copy.haveCode}</Text>
                <ArrowRight size={15} color={ACCENT} />
              </TouchableOpacity>
            )}

            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>{copy.howTitle}</Text>
              {[
                { title: copy.step1Title, body: copy.step1Body },
                { title: copy.step2Title, body: copy.step2Body },
                { title: copy.step3Title, body: copy.step3Body(rewardLabel) },
              ].map((step, index) => (
                <View key={step.title} style={styles.stepRow}>
                  <View style={styles.stepNumber}><Text style={styles.stepNumberText}>{index + 1}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.stepTitle}>{step.title}</Text>
                    <Text style={styles.stepBody}>{step.body}</Text>
                  </View>
                </View>
              ))}
              <View style={styles.conditionsBox}>
                <View style={styles.conditionsHead}>
                  <ShieldCheck size={16} color={ACCENT} />
                  <Text style={styles.conditionsTitle}>{copy.conditionsTitle}</Text>
                </View>
                {copy.conditions(maxInvitesPerDay).map((item) => (
                  <View key={item} style={styles.conditionRow}>
                    <View style={styles.conditionCheck}><Check size={10} color={ACCENT} /></View>
                    <Text style={styles.conditionText}>{item}</Text>
                  </View>
                ))}
              </View>
            </View>

            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>{copy.myCodeTitle}</Text>
              {activeCodes.length ? (
                <TouchableOpacity onPress={create} disabled={busy} accessibilityRole="button">
                  <Text style={styles.linkButtonText}>{busy ? copy.creating : copy.createAnother}</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {activeCodes.map((code) => (
              <View key={code._id || code.code} style={styles.codeCard}>
                <View style={styles.codeTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.codeLabel}>{copy.codeLabel}</Text>
                    <Text style={styles.codeValue} selectable>{code.code}</Text>
                    <Text style={styles.codeMeta}>{copy.uses(code.uses || 0, code.maxUses || 0)} · {referralStatusLabel(code.status, isFrench)}</Text>
                  </View>
                  <View style={[styles.statusDot, { backgroundColor: '#2E9E5B' }]} />
                </View>
                <Text style={styles.shareLink} numberOfLines={1}>{copy.shareLink} · goon://invite/{code.code}</Text>
                <View style={styles.actions}>
                  <TouchableOpacity style={styles.sharePrimary} onPress={() => share(code.code)} accessibilityRole="button">
                    <Share2 size={15} color="#FFFFFF" /><Text style={styles.sharePrimaryText}>{copy.share}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.shareSecondary} onPress={() => Share.share({ message: code.code }).catch(() => setNotice(copy.shareError))} accessibilityRole="button">
                    <Copy size={15} color={ACCENT} /><Text style={styles.actionText}>{copy.copyCode}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.shareSecondary, styles.dangerButton]} onPress={() => revoke(code._id)} disabled={busy} accessibilityRole="button">
                    <XCircle size={15} color="#A33A32" /><Text style={[styles.actionText, { color: '#A33A32' }]}>{copy.revoke}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}

            {!activeCodes.length ? (
              <View style={styles.emptyCodeCard}>
                <Gift size={22} color={ACCENT} />
                <Text style={styles.emptyCodeTitle}>{copy.myCodeEmptyTitle}</Text>
                <Text style={styles.emptyCodeBody}>{copy.myCodeEmptyBody}</Text>
                <TouchableOpacity style={styles.primaryButton} onPress={create} disabled={busy} accessibilityRole="button">
                  {busy ? <ActivityIndicator color="#FFFFFF" /> : <><Link2 size={17} color="#FFFFFF" /><Text style={styles.primaryText}>{copy.create}</Text></>}
                </TouchableOpacity>
              </View>
            ) : null}

            {inactiveCodes.length ? (
              <>
                <TouchableOpacity style={styles.inactiveToggle} onPress={() => setShowInactiveCodes((value) => !value)} accessibilityRole="button">
                  <Text style={styles.linkButtonText}>{showInactiveCodes ? copy.hideInactive : copy.inactiveTitle(inactiveCodes.length)}</Text>
                </TouchableOpacity>
                {showInactiveCodes ? inactiveCodes.map((code) => (
                  <View key={code._id || code.code} style={styles.inactiveCodeRow}>
                    <View>
                      <Text style={styles.inactiveCode}>{code.code}</Text>
                      <Text style={styles.codeMeta}>{copy.uses(code.uses || 0, code.maxUses || 0)} · {referralStatusLabel(code.status, isFrench)}</Text>
                    </View>
                    <View style={[styles.statusDot, { backgroundColor: '#B7A9C9' }]} />
                  </View>
                )) : null}
              </>
            ) : null}

            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>{copy.referralsTitle}</Text>
              <Text style={styles.sectionCount}>{referrals.length}</Text>
            </View>
            {loading && !referrals.length ? <ActivityIndicator color={ACCENT} style={{ marginVertical: 16 }} /> : null}
            {!loading && !referrals.length ? (
              <View style={styles.emptyReferrals}>
                <Users size={23} color={ACCENT} />
                <Text style={styles.empty}>{copy.noReferrals}</Text>
              </View>
            ) : null}
            {referrals.slice(0, 20).map((item) => {
              const itemReward = formatMoneyMinor(item.rewardAmountMinor || rewardAmountMinor);
              const statusTone = item.status === 'rewarded' ? 'good' : item.status === 'rejected' ? 'bad' : 'wait';
              const steps = [
                { key: 'accepted', done: true, label: copy.stepAccepted },
                { key: 'verified', done: Boolean(item.inviteeVerified), label: copy.stepVerified },
                { key: 'connected', done: Boolean(item.inviteeConnected), label: copy.stepConnected },
                { key: 'used', done: Boolean(item.inviteeUsedApp), label: copy.stepUsed },
              ];
              return (
                <View key={String(item._id)} style={styles.referralCard}>
                  <View style={styles.referralTop}>
                    <View style={styles.referralAvatar}>
                      <Text style={styles.referralAvatarText}>{String(item.friendName || copy.friendFallback).slice(0, 1).toUpperCase()}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.referralName}>{item.friendName || copy.friendFallback}</Text>
                      <Text style={styles.codeMeta}>{copy.codeWord} {item.code} · {shortDate(item.acceptedAt, isFrench)}</Text>
                    </View>
                    <View style={[styles.rewardPill, statusTone === 'good' ? styles.rewardPillGood : statusTone === 'bad' ? styles.rewardPillBad : styles.rewardPillWait]}>
                      <Text style={[styles.rewardPillText, statusTone === 'good' ? styles.rewardPillTextGood : statusTone === 'bad' ? styles.rewardPillTextBad : styles.rewardPillTextWait]}>{itemReward}</Text>
                    </View>
                  </View>
                  <View style={styles.progressSteps}>
                    {steps.map((step) => (
                      <View key={step.key} style={styles.progressStep}>
                        <View style={[styles.progressStepDot, step.done && styles.progressStepDotDone]}>
                          {step.done ? <Check size={10} color="#FFFFFF" /> : null}
                        </View>
                        <Text style={[styles.progressStepText, step.done && styles.progressStepTextDone]}>{step.label}</Text>
                      </View>
                    ))}
                  </View>
                  {item.status === 'rewarded' ? <Text style={styles.rewardGood}>{copy.rewardCredited(itemReward, shortDate(item.rewardedAt, isFrench))}</Text> : null}
                  {item.status === 'qualified' ? <Text style={styles.rewardWait}>{copy.rewardWaitingUse(itemReward)}</Text> : null}
                  {item.status === 'pending' ? <Text style={styles.rewardPending}>{copy.rewardUnderReview(friendlyFraudReasons(item.fraudFlags, copy))}</Text> : null}
                  {item.status === 'rejected' ? <Text style={styles.rewardBad}>{copy.rewardRejected(item.rejectionReason)}</Text> : null}
                </View>
              );
            })}

            <View style={styles.payoutCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Wallet size={18} color={ACCENT} />
                  <Text style={styles.sectionTitle}>{copy.payoutTitle}</Text>
                </View>
              </View>
              <Text style={styles.codeMeta}>{copy.payoutHint(formatMoneyMinor(availableMinor), formatMoneyMinor(minPayoutMinor))}</Text>
              {availableMinor >= minPayoutMinor ? (
                <>
                  <Text style={styles.fieldLabel}>{copy.payoutAmount}</Text>
                  <TextInput
                    style={styles.payoutInput}
                    value={payoutAmount}
                    onChangeText={setPayoutAmount}
                    placeholder={(minPayoutMinor / 100).toFixed(2)}
                    placeholderTextColor={palette.muted}
                    keyboardType="decimal-pad"
                  />
                  <Text style={styles.fieldLabel}>{copy.payoutDestination}</Text>
                  <TextInput
                    style={styles.payoutInput}
                    value={payoutDestination}
                    onChangeText={setPayoutDestination}
                    placeholder={copy.payoutDestinationPlaceholder}
                    placeholderTextColor={palette.muted}
                    autoCapitalize="none"
                    maxLength={300}
                  />
                  <View style={styles.methodRow}>
                    {payoutMethods.map((method) => (
                      <TouchableOpacity
                        key={method}
                        style={[styles.methodChip, payoutMethod === method && styles.methodChipActive]}
                        onPress={() => setPayoutMethod(method)}
                        accessibilityRole="button"
                      >
                        <Text style={[styles.methodText, payoutMethod === method && styles.methodTextActive]}>{copy.payoutMethods[method]}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <TouchableOpacity
                    style={[styles.primaryButton, (payoutBusy || !payoutDestination.trim()) && { opacity: 0.6 }]}
                    onPress={requestPayout}
                    disabled={payoutBusy || !payoutDestination.trim()}
                    accessibilityRole="button"
                  >
                    {payoutBusy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>{copy.payoutSubmit}</Text>}
                  </TouchableOpacity>
                </>
              ) : (
                <Text style={styles.payoutLocked}>{copy.payoutLocked(formatMoneyMinor(missingForPayout), formatMoneyMinor(minPayoutMinor))}</Text>
              )}
              {payoutRequests.length ? (
                <>
                  <Text style={[styles.fieldLabel, { marginTop: 14 }]}>{copy.payoutHistory}</Text>
                  {payoutRequests.slice(0, 5).map((request) => (
                    <View key={String(request._id)} style={styles.payoutRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.payoutAmountText}>{formatMoneyMinor(request.amountMinor)} · {copy.payoutMethods[request.method] || request.method}</Text>
                        <Text style={styles.codeMeta}>{copy.payoutStatuses[request.status] || request.status}{request.destination ? ` · ${request.destination}` : ''}</Text>
                        {request.rejectionReason ? <Text style={styles.codeMeta}>{request.rejectionReason}</Text> : null}
                      </View>
                      {request.status === 'pending' ? (
                        <TouchableOpacity onPress={() => cancelPayoutRequest(request._id)} disabled={payoutBusy} accessibilityRole="button">
                          <Text style={styles.payoutCancelText}>{copy.cancelRequest}</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  ))}
                </>
              ) : null}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: palette.background },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 6 },
    back: { width: 40, height: 40, borderRadius: 20, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, alignItems: 'center', justifyContent: 'center' },
    headerIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, alignItems: 'center', justifyContent: 'center' },
    title: { color: palette.text, fontSize: 23, fontWeight: '800' },
    subtitle: { color: palette.muted, fontSize: 12, marginTop: 3 },
    content: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 40 },
    guestCard: { alignItems: 'center', backgroundColor: palette.surface, borderRadius: 22, borderWidth: 1, borderColor: palette.border, padding: 24, gap: 14 },
    guestText: { color: palette.muted, fontSize: 13, textAlign: 'center', lineHeight: 20 },
    notice: { color: '#2E7D4F', backgroundColor: palette.successBg, borderRadius: 12, padding: 11, fontSize: 12, marginBottom: 10, fontWeight: '600' },
    error: { color: palette.dangerText, backgroundColor: palette.dangerBg, borderRadius: 12, padding: 11, fontSize: 12, marginBottom: 10, fontWeight: '600' },
    heroCard: { backgroundColor: '#641A96', borderRadius: 26, padding: 20, overflow: 'hidden', marginBottom: 12 },
    heroDecorA: { position: 'absolute', width: 210, height: 210, borderRadius: 105, backgroundColor: 'rgba(255,255,255,0.08)', top: -90, right: -70 },
    heroDecorB: { position: 'absolute', width: 140, height: 140, borderRadius: 70, backgroundColor: 'rgba(255,255,255,0.06)', bottom: -70, left: -30 },
    heroEyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
    heroEyebrow: { color: '#F6D8FF', fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
    heroTitle: { color: '#FFFFFF', fontSize: 26, fontWeight: '900', lineHeight: 32 },
    heroSubtitle: { color: 'rgba(255,255,255,0.82)', fontSize: 12.5, lineHeight: 19, marginTop: 8 },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 14 },
    heroChip: { backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
    heroChipText: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '700' },
    heroBalanceBox: { backgroundColor: 'rgba(0,0,0,0.20)', borderRadius: 16, padding: 13, marginTop: 14 },
    heroBalanceTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    heroBalanceLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 11.5, fontWeight: '600' },
    heroBalanceValue: { color: '#FFFFFF', fontSize: 21, fontWeight: '900' },
    progressTrack: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.18)', overflow: 'hidden', marginTop: 9 },
    progressFill: { height: 6, borderRadius: 3, backgroundColor: '#D7A6FF' },
    heroBalanceHint: { color: 'rgba(255,255,255,0.76)', fontSize: 10.5, marginTop: 7, lineHeight: 15 },
    miniStatsRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
    miniStat: { flex: 1, backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.border, padding: 12, gap: 5 },
    miniStatValue: { color: palette.text, fontSize: 19, fontWeight: '900', marginTop: 2 },
    miniStatLabel: { color: palette.muted, fontSize: 10, fontWeight: '600' },
    haveCodeButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: 14, paddingVertical: 12, marginBottom: 14 },
    haveCodeText: { color: ACCENT, fontSize: 12.5, fontWeight: '700' },
    acceptCard: { backgroundColor: palette.surface, borderRadius: 18, borderWidth: 1, borderColor: palette.border, padding: 14, marginBottom: 14 },
    acceptRow: { flexDirection: 'row', gap: 8 },
    input: { flex: 1, borderWidth: 1, borderColor: palette.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, color: palette.text, fontSize: 13, letterSpacing: 1, backgroundColor: palette.surfaceSoft },
    acceptButton: { backgroundColor: '#F1E4FF', borderRadius: 12, paddingHorizontal: 13, justifyContent: 'center' },
    acceptText: { color: ACCENT, fontSize: 12, fontWeight: '800' },
    sectionCard: { backgroundColor: palette.surface, borderRadius: 20, borderWidth: 1, borderColor: palette.border, padding: 16, marginBottom: 16 },
    sectionTitle: { color: palette.text, fontSize: 16, fontWeight: '800' },
    sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, marginBottom: 10 },
    sectionCount: { color: palette.muted, fontSize: 12, fontWeight: '700' },
    linkButtonText: { color: ACCENT, fontSize: 12, fontWeight: '700' },
    stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, marginTop: 12 },
    stepNumber: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#F1E4FF', alignItems: 'center', justifyContent: 'center' },
    stepNumberText: { color: ACCENT, fontSize: 12, fontWeight: '900' },
    stepTitle: { color: palette.text, fontSize: 13, fontWeight: '800' },
    stepBody: { color: palette.muted, fontSize: 11.5, lineHeight: 17, marginTop: 2 },
    conditionsBox: { backgroundColor: palette.surfaceSoft, borderRadius: 14, borderWidth: 1, borderColor: palette.border, padding: 12, marginTop: 14 },
    conditionsHead: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 8 },
    conditionsTitle: { color: palette.text, fontSize: 12, fontWeight: '800', flex: 1 },
    conditionRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 6 },
    conditionCheck: { width: 17, height: 17, borderRadius: 9, backgroundColor: '#F1E4FF', alignItems: 'center', justifyContent: 'center', marginTop: 1 },
    conditionText: { color: palette.muted, fontSize: 11, lineHeight: 16, flex: 1 },
    primaryButton: { backgroundColor: ACCENT, minHeight: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
    primaryText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
    emptyCodeCard: { alignItems: 'center', backgroundColor: palette.surface, borderRadius: 20, borderWidth: 1, borderColor: palette.border, padding: 20, gap: 8, marginBottom: 10 },
    emptyCodeTitle: { color: palette.text, fontSize: 15, fontWeight: '800', marginTop: 2 },
    emptyCodeBody: { color: palette.muted, fontSize: 12, lineHeight: 18, textAlign: 'center', marginBottom: 6 },
    codeCard: { backgroundColor: palette.surface, borderRadius: 20, borderWidth: 1, borderColor: palette.border, padding: 16, marginBottom: 10 },
    codeTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
    codeLabel: { color: palette.muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
    codeValue: { color: palette.text, fontSize: 28, fontWeight: '900', letterSpacing: 2.5, marginTop: 4 },
    codeMeta: { color: palette.muted, fontSize: 11, marginTop: 4, lineHeight: 16 },
    statusDot: { width: 10, height: 10, borderRadius: 5, marginTop: 5 },
    shareLink: { color: palette.muted, fontSize: 11, marginTop: 10, backgroundColor: palette.surfaceSoft, borderRadius: 9, padding: 9 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    sharePrimary: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: ACCENT, borderRadius: 11, paddingHorizontal: 12, paddingVertical: 9 },
    sharePrimaryText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' },
    shareSecondary: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#F5EAFF', borderRadius: 11, paddingHorizontal: 11, paddingVertical: 9 },
    actionText: { color: ACCENT, fontSize: 11.5, fontWeight: '700' },
    dangerButton: { backgroundColor: palette.dangerBg },
    inactiveToggle: { alignSelf: 'flex-start', paddingVertical: 6, marginBottom: 2 },
    inactiveCodeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: palette.surface, borderRadius: 14, borderWidth: 1, borderColor: palette.border, padding: 12, marginBottom: 8 },
    inactiveCode: { color: palette.muted, fontSize: 16, fontWeight: '800', letterSpacing: 1.5 },
    emptyReferrals: { alignItems: 'center', backgroundColor: palette.surface, borderRadius: 20, borderWidth: 1, borderColor: palette.border, padding: 20, gap: 8, marginBottom: 8 },
    empty: { color: palette.muted, fontSize: 12.5, textAlign: 'center', lineHeight: 18 },
    referralCard: { backgroundColor: palette.surface, borderRadius: 20, borderWidth: 1, borderColor: palette.border, padding: 15, marginBottom: 10 },
    referralTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    referralAvatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#F1E4FF', alignItems: 'center', justifyContent: 'center' },
    referralAvatarText: { color: ACCENT, fontSize: 15, fontWeight: '900' },
    referralName: { color: palette.text, fontSize: 14.5, fontWeight: '800' },
    rewardPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
    rewardPillGood: { backgroundColor: palette.successBg },
    rewardPillWait: { backgroundColor: palette.warningBg },
    rewardPillBad: { backgroundColor: palette.dangerBg },
    rewardPillText: { fontSize: 12, fontWeight: '900' },
    rewardPillTextGood: { color: palette.successText },
    rewardPillTextWait: { color: palette.warningText },
    rewardPillTextBad: { color: palette.dangerText },
    progressSteps: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
    progressStep: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    progressStepDot: { width: 16, height: 16, borderRadius: 8, backgroundColor: palette.surfaceSoft, borderWidth: 1, borderColor: palette.border, alignItems: 'center', justifyContent: 'center' },
    progressStepDotDone: { backgroundColor: '#2E9E5B', borderColor: '#2E9E5B' },
    progressStepText: { color: palette.muted, fontSize: 10.5, fontWeight: '600' },
    progressStepTextDone: { color: palette.text },
    rewardGood: { color: palette.successText, backgroundColor: palette.successBg, borderRadius: 10, padding: 9, fontSize: 11.5, fontWeight: '700', marginTop: 11 },
    rewardWait: { color: palette.warningText, backgroundColor: palette.warningBg, borderRadius: 10, padding: 9, fontSize: 11.5, fontWeight: '600', marginTop: 11, lineHeight: 16 },
    rewardPending: { color: palette.warningText, backgroundColor: palette.warningBg, borderRadius: 10, padding: 9, fontSize: 11.5, fontWeight: '600', marginTop: 11, lineHeight: 16 },
    rewardBad: { color: palette.dangerText, backgroundColor: palette.dangerBg, borderRadius: 10, padding: 9, fontSize: 11.5, fontWeight: '600', marginTop: 11, lineHeight: 16 },
    payoutCard: { backgroundColor: palette.surface, borderRadius: 20, borderWidth: 1, borderColor: palette.border, padding: 16, marginTop: 8 },
    fieldLabel: { color: palette.muted, fontSize: 11, fontWeight: '700', marginTop: 10, marginBottom: 5 },
    payoutInput: { borderWidth: 1, borderColor: palette.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, color: palette.text, fontSize: 13, backgroundColor: palette.surfaceSoft },
    methodRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 10, marginBottom: 10 },
    methodChip: { borderWidth: 1, borderColor: palette.border, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 },
    methodChipActive: { borderColor: ACCENT, backgroundColor: '#F1E4FF' },
    methodText: { color: palette.muted, fontSize: 11, fontWeight: '600' },
    methodTextActive: { color: ACCENT, fontWeight: '800' },
    payoutLocked: { color: palette.muted, fontSize: 11.5, lineHeight: 17, marginTop: 10, backgroundColor: palette.surfaceSoft, borderRadius: 10, padding: 10 },
    payoutRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, borderTopWidth: 1, borderTopColor: palette.border },
    payoutAmountText: { color: palette.text, fontSize: 12, fontWeight: '700' },
    payoutCancelText: { color: '#A33A32', fontSize: 11, fontWeight: '700' },
  });
}
