import React from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { ChevronLeft, RefreshCw, Sparkles } from 'lucide-react-native';
import { GOON_DESIGN_TOKENS as T } from '../constants/designTokens';

export const MEETING_UI = {
  bg: T.color.light.background,
  surface: T.color.light.surface,
  raised: T.color.light.surfaceRaised,
  border: T.color.light.border,
  text: T.color.light.text,
  muted: T.color.light.textMuted,
  brand: T.color.brand,
  brandSoft: '#F2E9FA',
  success: T.color.success,
  successSoft: '#E8F4EE',
  warning: T.color.warning,
  warningSoft: '#FBF1E3',
  danger: T.color.danger,
  dangerSoft: '#FBECEA',
  info: T.color.info,
  infoSoft: '#E9F2F4',
};

export function meetingCopy(isFrench, fr, en) {
  return isFrench ? fr : en;
}

export function formatMeetingDate(value, isFrench = true) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString(isFrench ? 'fr-FR' : 'en-US', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export function formatConfidence(value) {
  if (value === undefined || value === null || !Number.isFinite(Number(value))) return '';
  return `${Math.round(Number(value) * 100)} %`;
}

export function loadMeetingSessionId(route) {
  return String(route?.params?.sessionId || route?.params?.meetingId || route?.params?.id || '').trim();
}

export function MeetingScreenShell({
  title,
  subtitle,
  isFrench,
  onBack,
  onRefresh,
  loading,
  refreshing,
  error,
  children,
  actions,
  variant = 'default',
  headerExtra = null,
  scrollRef = null,
  eyebrow = '',
}) {
  if (variant === 'assistant') {
    return (
      <SafeAreaView style={styles.assistantRoot} edges={['top']}>
        <StatusBar style="light" />
        <View style={styles.assistantHero}>
          <View pointerEvents="none" style={styles.heroOrbA} />
          <View pointerEvents="none" style={styles.heroOrbB} />
          <View style={styles.assistantTopRow}>
            <View style={styles.assistantSide}>
              {onBack ? (
                <TouchableOpacity
                  style={styles.assistantBackButton}
                  onPress={onBack}
                  accessibilityRole="button"
                  accessibilityLabel={meetingCopy(isFrench, 'Retour', 'Back')}
                >
                  <ChevronLeft size={20} color={T.color.brand} strokeWidth={2.6} />
                </TouchableOpacity>
              ) : null}
            </View>
            <View style={styles.assistantEyebrow}>
              <Sparkles size={12} color="#FFFFFF" strokeWidth={2.4} />
              <Text style={styles.assistantEyebrowText}>{eyebrow || meetingCopy(isFrench, 'GOON PERSONAL AI', 'GOON PERSONAL AI')}</Text>
            </View>
            <View style={[styles.assistantSide, styles.assistantSideRight]}>
              {actions}
              {onRefresh ? (
                <TouchableOpacity
                  style={styles.assistantIconButton}
                  onPress={onRefresh}
                  accessibilityRole="button"
                  accessibilityLabel={meetingCopy(isFrench, 'Actualiser', 'Refresh')}
                >
                  <RefreshCw size={17} color="#FFFFFF" strokeWidth={2.3} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
          <Text style={styles.assistantTitle} accessibilityRole="header">{title}</Text>
          {subtitle ? <Text style={styles.assistantSubtitle}>{subtitle}</Text> : null}
          {headerExtra ? <View style={styles.assistantHeaderExtra}>{headerExtra}</View> : null}
        </View>
        {error ? <Text style={styles.assistantError}>{error}</Text> : null}
        {loading ? (
          <View style={styles.assistantLoader}><ActivityIndicator color={MEETING_UI.brand} /></View>
        ) : (
          <ScrollView
            ref={scrollRef}
            style={styles.assistantScroll}
            contentContainerStyle={styles.assistantContent}
            refreshing={Boolean(refreshing)}
            onRefresh={onRefresh}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        )}
      </SafeAreaView>
    );
  }
  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <View style={styles.headerCopy}>
            <Text style={styles.title} accessibilityRole="header">{title}</Text>
          </View>
          <View style={styles.headerActions}>
            {actions}
            {onRefresh ? (
              <TouchableOpacity style={styles.ghostButton} onPress={onRefresh} accessibilityRole="button" accessibilityLabel={meetingCopy(isFrench, 'Actualiser', 'Refresh')}>
                <Text style={styles.ghostButtonText}>{meetingCopy(isFrench, 'Actualiser', 'Refresh')}</Text>
              </TouchableOpacity>
            ) : null}
            {onBack ? (
              <TouchableOpacity style={styles.ghostButton} onPress={onBack} accessibilityRole="button" accessibilityLabel={meetingCopy(isFrench, 'Retour', 'Back')}>
                <Text style={styles.ghostButtonText}>{meetingCopy(isFrench, 'Retour', 'Back')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? (
        <ActivityIndicator style={styles.loader} color={MEETING_UI.brand} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshing={Boolean(refreshing)}
          onRefresh={onRefresh}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

export function MeetingCard({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function MeetingBadge({ label, tone = 'neutral' }) {
  const palette = {
    neutral: { bg: MEETING_UI.raised, text: MEETING_UI.muted },
    brand: { bg: MEETING_UI.brandSoft, text: MEETING_UI.brand },
    success: { bg: MEETING_UI.successSoft, text: MEETING_UI.success },
    warning: { bg: MEETING_UI.warningSoft, text: MEETING_UI.warning },
    danger: { bg: MEETING_UI.dangerSoft, text: MEETING_UI.danger },
    info: { bg: MEETING_UI.infoSoft, text: MEETING_UI.info },
  };
  const colors = palette[tone] || palette.neutral;
  return (
    <View style={[styles.badge, { backgroundColor: colors.bg }]}>
      <Text style={[styles.badgeText, { color: colors.text }]}>{label}</Text>
    </View>
  );
}

export function MeetingEmpty({ text }) {
  return (
    <MeetingCard>
      <Text style={styles.empty}>{text}</Text>
    </MeetingCard>
  );
}

export function MeetingSectionTitle({ children }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

export function MeetingParagraph({ children, muted = false }) {
  return <Text style={[styles.paragraph, muted && styles.muted]}>{children}</Text>;
}

export function MeetingStatusBadge({ status, isFrench }) {
  const map = {
    ready: { label: meetingCopy(isFrench, 'Prêt', 'Ready'), tone: 'success' },
    processing: { label: meetingCopy(isFrench, 'En cours', 'Processing'), tone: 'info' },
    pending: { label: meetingCopy(isFrench, 'En attente', 'Pending'), tone: 'neutral' },
    failed: { label: meetingCopy(isFrench, 'Échec', 'Failed'), tone: 'danger' },
    applied: { label: meetingCopy(isFrench, 'Appliqué', 'Applied'), tone: 'success' },
    proposed: { label: meetingCopy(isFrench, 'À valider', 'To validate'), tone: 'warning' },
    rejected: { label: meetingCopy(isFrench, 'Refusé', 'Rejected'), tone: 'danger' },
  };
  const entry = map[status] || { label: status || '—', tone: 'neutral' };
  return <MeetingBadge label={entry.label} tone={entry.tone} />;
}

export function confidenceTone(confidence) {
  const value = Number(confidence);
  if (!Number.isFinite(value)) return 'neutral';
  if (value >= 0.75) return 'success';
  if (value >= 0.5) return 'warning';
  return 'danger';
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: MEETING_UI.bg },
  header: {
    paddingHorizontal: T.spacing.md, paddingTop: T.spacing.sm, paddingBottom: T.spacing.sm,
    backgroundColor: MEETING_UI.surface, borderBottomWidth: 1, borderBottomColor: MEETING_UI.border,
  },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: T.spacing.sm },
  headerCopy: { flex: 1, minWidth: 0 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: T.spacing.xs, flexShrink: 0 },
  title: { color: MEETING_UI.text, fontSize: T.type.subtitle, fontWeight: '800' },
  subtitle: { color: MEETING_UI.muted, fontSize: T.type.caption, lineHeight: 17, marginTop: 4 },
  ghostButton: {
    paddingHorizontal: T.spacing.sm, paddingVertical: T.spacing.xs,
    borderRadius: T.radius.pill, backgroundColor: MEETING_UI.brandSoft,
  },
  ghostButtonText: { color: MEETING_UI.brand, fontSize: T.type.caption, fontWeight: '700' },
  content: { padding: T.spacing.md, gap: T.spacing.sm, paddingBottom: T.spacing.xl },
  card: {
    padding: T.spacing.md, borderRadius: T.radius.card, backgroundColor: MEETING_UI.surface,
    borderWidth: 1, borderColor: MEETING_UI.border, gap: T.spacing.xs,
  },
  sectionTitle: { color: MEETING_UI.text, fontSize: T.type.cardTitle, fontWeight: '800', marginTop: T.spacing.xs },
  paragraph: { color: MEETING_UI.text, fontSize: T.type.body, lineHeight: 22 },
  muted: { color: MEETING_UI.muted },
  empty: { color: MEETING_UI.muted, fontSize: T.type.compact, textAlign: 'center', paddingVertical: T.spacing.md },
  error: { color: MEETING_UI.danger, marginHorizontal: T.spacing.md, marginTop: T.spacing.sm, fontSize: T.type.caption },
  loader: { marginTop: T.spacing.xl },
  badge: { alignSelf: 'flex-start', paddingHorizontal: T.spacing.xs, paddingVertical: 3, borderRadius: T.radius.pill },
  badgeText: { fontSize: 11, fontWeight: '800' },
  // Personal AI assistant shell: GoOn brand purple covers the status bar area.
  assistantRoot: { flex: 1, backgroundColor: T.color.brand },
  assistantHero: {
    backgroundColor: T.color.brand, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20,
    borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: 'hidden',
  },
  heroOrbA: {
    position: 'absolute', width: 220, height: 220, borderRadius: 110,
    backgroundColor: 'rgba(255, 255, 255, 0.13)', top: -110, right: -70,
  },
  heroOrbB: {
    position: 'absolute', width: 160, height: 160, borderRadius: 80,
    backgroundColor: 'rgba(106, 31, 160, 0.55)', bottom: -90, left: -50,
  },
  assistantTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  assistantSide: { width: 40, alignItems: 'center', justifyContent: 'center' },
  assistantSideRight: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  assistantEyebrow: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start',
    backgroundColor: 'rgba(255, 255, 255, 0.16)', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5,
  },
  assistantEyebrowText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800', letterSpacing: 1.1 },
  assistantActions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 'auto' },
  assistantIconButton: {
    width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.16)', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  assistantBackButton: {
    width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#FFFFFF',
    shadowColor: '#3B0F5C', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3,
  },
  assistantTitle: { color: '#FFFFFF', fontSize: 28, fontWeight: '900', letterSpacing: -0.6, marginTop: 12 },
  assistantSubtitle: { color: 'rgba(255, 255, 255, 0.82)', fontSize: 13, lineHeight: 19, marginTop: 6 },
  assistantHeaderExtra: { marginTop: 16 },
  assistantError: {
    color: '#FECACA', backgroundColor: 'rgba(127, 29, 29, 0.38)', marginHorizontal: 18,
    marginTop: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, fontSize: 12,
  },
  assistantScroll: { flex: 1, backgroundColor: '#F5F3FB' },
  assistantContent: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 48, gap: 12 },
  assistantLoader: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F5F3FB' },
});
