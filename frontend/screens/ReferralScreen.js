import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowRight, ChevronLeft, Copy, Gift, Link2, Share2, Ticket, Users, XCircle,
} from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useUser } from '../context/UserContext';
import {
  acceptGrowthInvite, createGrowthInvite, getGrowthInvites, revokeGrowthInvite,
} from '../services/api';
import { inviteShareText, normalizeInviteCode, referralStatusLabel } from '../utils/growthFormat';

const ACCENT = '#8F2AC3';

export default function ReferralScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const { isDark } = useTheme();
  const { user, isGuest } = useUser();
  const isFrench = activeLanguage === 'fr';
  const [data, setData] = useState({ codes: [], stats: {} });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [codeInput, setCodeInput] = useState(normalizeInviteCode(route?.params?.code || ''));
  const palette = useMemo(() => ({
    background: isDark ? '#100D13' : '#F8F0FF',
    surface: isDark ? '#19151D' : '#FFFFFF',
    border: isDark ? '#30283B' : '#E9DDF5',
    text: isDark ? '#F6F2FA' : '#1A1A2E',
    muted: isDark ? '#A9A1B3' : '#6B6B8A',
  }), [isDark]);
  const copy = isFrench ? {
    title: 'Parrainage', subtitle: 'Invitez vos proches et suivez vos récompenses.',
    create: 'Créer un code', creating: 'Création…', share: 'Partager', revoke: 'Révoquer',
    acceptTitle: 'J’ai un code', acceptPlaceholder: 'Ex. GOON2026', accept: 'Utiliser le code',
    codes: 'Mes codes', noCodes: 'Aucun code pour le moment. Créez votre premier code.',
    total: 'Invitations', qualified: 'Qualifiés', rewarded: 'Récompensés', points: 'Points gagnés',
    uses: (used, max) => `${used} / ${max} utilisations`, expires: 'Expire le',
    error: 'Impossible de charger vos invitations.', login: 'Connectez-vous pour parrainer vos proches.',
    created: 'Votre code est prêt.', accepted: 'Code accepté. Le parrainage est enregistré.',
    revoked: 'Code révoqué.', shareError: 'Le partage n’est pas disponible sur cet appareil.',
    back: 'Retour', shareLink: 'Lien de partage', code: 'Code',
  } : {
    title: 'Referrals', subtitle: 'Invite friends and track your rewards.',
    create: 'Create a code', creating: 'Creating…', share: 'Share', revoke: 'Revoke',
    acceptTitle: 'I have a code', acceptPlaceholder: 'E.g. GOON2026', accept: 'Use code',
    codes: 'My codes', noCodes: 'No code yet. Create your first code.',
    total: 'Invites', qualified: 'Qualified', rewarded: 'Rewarded', points: 'Points earned',
    uses: (used, max) => `${used} / ${max} uses`, expires: 'Expires',
    error: 'Unable to load your invites.', login: 'Sign in to invite friends.',
    created: 'Your code is ready.', accepted: 'Code accepted. The referral is saved.',
    revoked: 'Code revoked.', shareError: 'Sharing is not available on this device.',
    back: 'Back', shareLink: 'Share link', code: 'Code',
  };

  const load = useCallback(async ({ silent = false } = {}) => {
    if (isGuest || !user) { setLoading(false); return; }
    if (silent) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const result = await getGrowthInvites();
      setData({ codes: Array.isArray(result?.codes) ? result.codes : [], stats: result?.stats || {} });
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
      setNotice(copy.created);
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
      await acceptGrowthInvite(code);
      setCodeInput('');
      setNotice(copy.accepted);
      await load({ silent: true });
    } catch (acceptError) {
      setError(acceptError?.response?.data?.error || copy.error);
    } finally {
      setBusy(false);
    }
  };

  const styles = useMemo(() => createStyles(palette), [palette]);
  const stats = data.stats || {};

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
        <Gift size={23} color={ACCENT} />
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
              <Text style={styles.primaryText}>{isFrench ? 'Se connecter' : 'Sign in'}</Text>
              <ArrowRight size={16} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.statsGrid}>
              {[
                { key: 'total', value: stats.total || 0, icon: Ticket },
                { key: 'qualified', value: stats.qualified || 0, icon: Users },
                { key: 'rewarded', value: stats.rewarded || 0, icon: Gift },
                { key: 'points', value: stats.points || 0, icon: Copy },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <View key={item.key} style={styles.statCard}>
                    <Icon size={16} color={ACCENT} />
                    <Text style={styles.statValue}>{Number(item.value).toLocaleString('fr-FR')}</Text>
                    <Text style={styles.statLabel}>{copy[item.key]}</Text>
                  </View>
                );
              })}
            </View>

            <TouchableOpacity style={[styles.primaryButton, busy && { opacity: 0.6 }]} onPress={create} disabled={busy} accessibilityRole="button">
              {busy ? <ActivityIndicator color="#FFFFFF" /> : <><Link2 size={17} color="#FFFFFF" /><Text style={styles.primaryText}>{copy.create}</Text></>}
            </TouchableOpacity>

            {notice ? <Text style={styles.notice}>{notice}</Text> : null}
            {error ? <Text style={styles.error}>{error}</Text> : null}

            <View style={styles.acceptCard}>
              <Text style={styles.sectionTitle}>{copy.acceptTitle}</Text>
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

            <Text style={styles.sectionTitle}>{copy.codes}</Text>
            {loading ? <ActivityIndicator color={ACCENT} style={{ marginTop: 18 }} /> : null}
            {!loading && !data.codes.length ? <Text style={styles.empty}>{copy.noCodes}</Text> : null}
            {data.codes.map((code) => (
              <View key={code._id || code.code} style={styles.codeCard}>
                <View style={styles.codeTop}>
                  <View>
                    <Text style={styles.codeLabel}>{copy.code}</Text>
                    <Text style={styles.codeValue} selectable>{code.code}</Text>
                    <Text style={styles.codeMeta}>{copy.uses(code.uses || 0, code.maxUses || 0)} · {referralStatusLabel(code.status, isFrench)}</Text>
                    {code.expiresAt ? <Text style={styles.codeMeta}>{copy.expires} {new Date(code.expiresAt).toLocaleDateString('fr-FR')}</Text> : null}
                  </View>
                  <View style={[styles.statusDot, { backgroundColor: code.status === 'active' ? '#2E9E5B' : '#B7A9C9' }]} />
                </View>
                <Text style={styles.shareLink} numberOfLines={1}>{copy.shareLink} · goon://invite/{code.code}</Text>
                <View style={styles.actions}>
                  <TouchableOpacity style={styles.actionButton} onPress={() => share(code.code)} accessibilityRole="button">
                    <Share2 size={15} color={ACCENT} /><Text style={styles.actionText}>{copy.share}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.actionButton} onPress={() => Share.share({ message: code.code }).catch(() => setNotice(copy.shareError))} accessibilityRole="button">
                    <Copy size={15} color={ACCENT} /><Text style={styles.actionText}>{copy.code}</Text>
                  </TouchableOpacity>
                  {code.status === 'active' ? (
                    <TouchableOpacity style={[styles.actionButton, styles.dangerButton]} onPress={() => revoke(code._id)} disabled={busy} accessibilityRole="button">
                      <XCircle size={15} color="#A33A32" /><Text style={[styles.actionText, { color: '#A33A32' }]}>{copy.revoke}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: palette.background },
    header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 18, paddingTop: 10 },
    back: { width: 38, height: 38, borderRadius: 19, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, alignItems: 'center', justifyContent: 'center' },
    title: { color: palette.text, fontSize: 23, fontWeight: '800' },
    subtitle: { color: palette.muted, fontSize: 12, marginTop: 4 },
    content: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 30 },
    statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginBottom: 16 },
    statCard: { width: '48%', backgroundColor: palette.surface, borderRadius: 15, borderWidth: 1, borderColor: palette.border, padding: 13 },
    statValue: { color: palette.text, fontSize: 22, fontWeight: '800', marginTop: 7 },
    statLabel: { color: palette.muted, fontSize: 11, marginTop: 2 },
    primaryButton: { backgroundColor: ACCENT, minHeight: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
    primaryText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
    guestCard: { alignItems: 'center', backgroundColor: palette.surface, borderRadius: 18, borderWidth: 1, borderColor: palette.border, padding: 24, gap: 14 },
    guestText: { color: palette.muted, fontSize: 13, textAlign: 'center', lineHeight: 20 },
    notice: { color: '#2E7D4F', backgroundColor: '#E7F7EC', borderRadius: 10, padding: 10, fontSize: 12, marginTop: 12 },
    error: { color: '#8B2B24', backgroundColor: '#FDE8E7', borderRadius: 10, padding: 10, fontSize: 12, marginTop: 12 },
    acceptCard: { backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.border, padding: 14, marginTop: 18, marginBottom: 20 },
    sectionTitle: { color: palette.text, fontSize: 16, fontWeight: '800', marginBottom: 9 },
    acceptRow: { flexDirection: 'row', gap: 8 },
    input: { flex: 1, borderWidth: 1, borderColor: palette.border, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 9, color: palette.text, fontSize: 13, letterSpacing: 1 },
    acceptButton: { backgroundColor: '#F1E4FF', borderRadius: 11, paddingHorizontal: 12, justifyContent: 'center' },
    acceptText: { color: ACCENT, fontSize: 12, fontWeight: '700' },
    empty: { color: palette.muted, fontSize: 13, textAlign: 'center', marginVertical: 24 },
    codeCard: { backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.border, padding: 14, marginBottom: 10 },
    codeTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
    codeLabel: { color: palette.muted, fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
    codeValue: { color: palette.text, fontSize: 24, fontWeight: '800', letterSpacing: 2, marginTop: 3 },
    codeMeta: { color: palette.muted, fontSize: 11, marginTop: 4 },
    statusDot: { width: 9, height: 9, borderRadius: 5, marginTop: 5 },
    shareLink: { color: palette.muted, fontSize: 11, marginTop: 9, backgroundColor: palette.background, borderRadius: 8, padding: 8 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 10 },
    actionButton: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#F5EAFF', borderRadius: 9, paddingHorizontal: 9, paddingVertical: 7 },
    actionText: { color: ACCENT, fontSize: 11, fontWeight: '700' },
    dangerButton: { backgroundColor: '#FDE8E7' },
  });
}
