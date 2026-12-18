import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { getMeetingAnalytics } from '../services/api';
import {
  MeetingBadge, MeetingCard, MeetingEmpty, MeetingParagraph, MeetingScreenShell,
  MeetingStatusBadge, MEETING_UI, loadMeetingSessionId, meetingCopy,
} from '../components/MeetingIntelligenceUI';

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes} min ${String(rest).padStart(2, '0')} s`;
}

export default function MeetingAnalyticsScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const sessionId = useMemo(() => loadMeetingSessionId(route), [route]);
  const [data, setData] = useState({ insights: {} });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!sessionId) {
      setError(meetingCopy(isFrench, 'Réunion introuvable.', 'Meeting not found.'));
      setLoading(false);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await getMeetingAnalytics(sessionId);
      setData(result || { insights: {} });
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || meetingCopy(isFrench, 'Impossible de charger les analyses.', 'Unable to load analytics.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isFrench, sessionId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const insights = data?.insights || {};
  const speakingTime = Array.isArray(insights.speakingTime) ? insights.speakingTime : [];
  const topics = Array.isArray(insights.topics) ? insights.topics : [];

  return (
    <MeetingScreenShell
      title={meetingCopy(isFrench, 'Analyses de réunion', 'Meeting analytics')}
      subtitle={meetingCopy(isFrench, 'Participation, temps de parole et score de réunion.', 'Participation, speaking time and meeting score.')}
      isFrench={isFrench}
      onRefresh={() => load(true)}
      loading={loading}
      refreshing={refreshing}
      error={error}
      onBack={navigation?.goBack ? () => navigation.goBack() : undefined}
    >
      <MeetingCard>
        <View style={styles.topRow}>
          <Text style={styles.cardTitle}>{meetingCopy(isFrench, 'Score de réunion', 'Meeting score')}</Text>
          <MeetingStatusBadge status={data?.status} isFrench={isFrench} />
        </View>
        <Text style={styles.score}>{insights.meetingScore ?? '—'}<Text style={styles.scoreUnit}> / 100</Text></Text>
        <MeetingParagraph>{insights.aiComment || meetingCopy(isFrench, 'Score calculé à partir des décisions, actions, participation et risques.', 'Score computed from decisions, actions, participation and risks.')}</MeetingParagraph>
      </MeetingCard>

      <View style={styles.metricsGrid}>
        <MeetingCard style={styles.metricCard}>
          <Text style={styles.metricValue}>{formatDuration(insights.durationSec)}</Text>
          <Text style={styles.metricLabel}>{meetingCopy(isFrench, 'Durée', 'Duration')}</Text>
        </MeetingCard>
        <MeetingCard style={styles.metricCard}>
          <Text style={styles.metricValue}>{insights.decisionsCount ?? 0}</Text>
          <Text style={styles.metricLabel}>{meetingCopy(isFrench, 'Décisions', 'Decisions')}</Text>
        </MeetingCard>
        <MeetingCard style={styles.metricCard}>
          <Text style={styles.metricValue}>{insights.actionsCount ?? 0}</Text>
          <Text style={styles.metricLabel}>{meetingCopy(isFrench, 'Actions', 'Actions')}</Text>
        </MeetingCard>
        <MeetingCard style={styles.metricCard}>
          <Text style={styles.metricValue}>{insights.risksCount ?? 0}</Text>
          <Text style={styles.metricLabel}>{meetingCopy(isFrench, 'Risques', 'Risks')}</Text>
        </MeetingCard>
        <MeetingCard style={styles.metricCard}>
          <Text style={styles.metricValue}>{insights.opportunitiesCount ?? 0}</Text>
          <Text style={styles.metricLabel}>{meetingCopy(isFrench, 'Opportunités', 'Opportunities')}</Text>
        </MeetingCard>
        <MeetingCard style={styles.metricCard}>
          <Text style={styles.metricValue}>{insights.speakingRateWpm ? `${Math.round(insights.speakingRateWpm)}` : '—'}</Text>
          <Text style={styles.metricLabel}>{meetingCopy(isFrench, 'Mots / min', 'Words / min')}</Text>
        </MeetingCard>
      </View>

      <MeetingCard>
        <View style={styles.topRow}>
          <Text style={styles.cardTitle}>{meetingCopy(isFrench, 'Participation', 'Participation')}</Text>
          {insights.participationLevel ? <MeetingBadge label={insights.participationLevel} tone={insights.participationLevel === 'élevée' ? 'success' : insights.participationLevel === 'moyenne' ? 'warning' : 'neutral'} /> : null}
        </View>
        {speakingTime.length ? speakingTime.map((speaker) => (
          <View key={speaker.speakerId || speaker.speakerName} style={styles.speakerRow}>
            <View style={styles.speakerHeader}>
              <Text style={styles.speakerName}>{speaker.speakerName || meetingCopy(isFrench, 'Intervenant', 'Speaker')}</Text>
              <Text style={styles.speakerMeta}>{`${Math.round(speaker.percentage || 0)} % · ${formatDuration(speaker.talkTimeSec)}`}</Text>
            </View>
            <View style={styles.barTrack}>
              <View style={[styles.barFill, { width: `${Math.max(2, Math.min(100, Number(speaker.percentage) || 0))}%` }]} />
            </View>
          </View>
        )) : <Text style={styles.empty}>{meetingCopy(isFrench, 'Données de participation indisponibles.', 'Participation data unavailable.')}</Text>}
      </MeetingCard>

      <Text style={styles.sectionTitle}>{meetingCopy(isFrench, `Sujets abordés (${topics.length})`, `Topics covered (${topics.length})`)}</Text>
      {topics.length ? topics.map((topic) => (
        <MeetingCard key={topic.topicId || topic.title}>
          <Text style={styles.topicTitle}>{topic.title}</Text>
          <MeetingParagraph muted>{(topic.keywords || []).join(', ')}</MeetingParagraph>
        </MeetingCard>
      )) : <MeetingEmpty text={meetingCopy(isFrench, 'Aucun sujet détecté.', 'No topic detected.')} />}
    </MeetingScreenShell>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitle: { color: MEETING_UI.text, fontSize: 15, fontWeight: '800' },
  score: { color: MEETING_UI.brand, fontSize: 34, fontWeight: '800' },
  scoreUnit: { color: MEETING_UI.muted, fontSize: 14, fontWeight: '600' },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metricCard: { width: '48%', flexGrow: 1 },
  metricValue: { color: MEETING_UI.text, fontSize: 20, fontWeight: '800' },
  metricLabel: { color: MEETING_UI.muted, fontSize: 12 },
  speakerRow: { marginTop: 8 },
  speakerHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  speakerName: { color: MEETING_UI.text, fontSize: 13, fontWeight: '700' },
  speakerMeta: { color: MEETING_UI.muted, fontSize: 12 },
  barTrack: { height: 6, borderRadius: 3, backgroundColor: MEETING_UI.raised, marginTop: 5, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3, backgroundColor: MEETING_UI.brand },
  sectionTitle: { color: MEETING_UI.text, fontSize: 15, fontWeight: '800', marginTop: 6 },
  topicTitle: { color: MEETING_UI.text, fontSize: 14, fontWeight: '700' },
  empty: { color: MEETING_UI.muted, fontSize: 12, marginTop: 4 },
});
