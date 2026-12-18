import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { getMeetingSummaries, getMeetingRisks, getMeetingOpportunities } from '../services/api';
import {
  MeetingBadge, MeetingCard, MeetingEmpty, MeetingParagraph, MeetingScreenShell, MeetingSectionTitle,
  MeetingStatusBadge, MEETING_UI, confidenceTone, formatConfidence, formatMeetingDate, loadMeetingSessionId, meetingCopy,
} from '../components/MeetingIntelligenceUI';

const SUMMARY_TABS = [
  { key: 'executive', fr: 'Exécutif', en: 'Executive' },
  { key: 'detailed', fr: 'Détaillé', en: 'Detailed' },
  { key: 'chronological', fr: 'Chronologique', en: 'Chronological' },
  { key: 'sales', fr: 'Commercial', en: 'Sales' },
  { key: 'client', fr: 'Client', en: 'Client' },
  { key: 'technical', fr: 'Technique', en: 'Technical' },
  { key: 'quick', fr: 'Rapide', en: 'Quick' },
];

export default function MeetingSummaryScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const sessionId = useMemo(() => loadMeetingSessionId(route), [route]);
  const [data, setData] = useState(null);
  const [risks, setRisks] = useState([]);
  const [opportunities, setOpportunities] = useState([]);
  const [activeTab, setActiveTab] = useState('executive');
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
      const result = await getMeetingSummaries(sessionId);
      setData(result);
      const [riskData, opportunityData] = await Promise.all([
        getMeetingRisks(sessionId).catch(() => ({ risks: [] })),
        getMeetingOpportunities(sessionId).catch(() => ({ opportunities: [] })),
      ]);
      setRisks(riskData?.risks || []);
      setOpportunities(opportunityData?.opportunities || []);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || meetingCopy(isFrench, 'Impossible de charger les résumés.', 'Unable to load summaries.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isFrench, sessionId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const understanding = data?.understanding || {};
  const summaries = data?.summaries || {};

  return (
    <MeetingScreenShell
      title={meetingCopy(isFrench, 'Résumé de réunion', 'Meeting summary')}
      subtitle={meetingCopy(isFrench, 'Comprendre l’essentiel en quelques secondes.', 'Understand the essentials in seconds.')}
      isFrench={isFrench}
      onRefresh={() => load(true)}
      loading={loading}
      refreshing={refreshing}
      error={error}
      onBack={navigation?.goBack ? () => navigation.goBack() : undefined}
    >
      <MeetingCard>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>{meetingCopy(isFrench, 'Compréhension', 'Understanding')}</Text>
          <MeetingStatusBadge status={data?.status} isFrench={isFrench} />
        </View>
        <Text style={styles.mainTopic}>{understanding.mainTopic || meetingCopy(isFrench, 'En attente d’analyse', 'Waiting for analysis')}</Text>
        {understanding.objective ? <MeetingParagraph muted>{understanding.objective}</MeetingParagraph> : null}
        <View style={styles.badges}>
          {understanding.meetingType ? <MeetingBadge label={String(understanding.meetingType)} tone="brand" /> : null}
          {understanding.sentiment ? <MeetingBadge label={String(understanding.sentiment)} tone={understanding.sentiment === 'positive' ? 'success' : understanding.sentiment === 'negative' ? 'danger' : 'neutral'} /> : null}
          {understanding.urgency ? <MeetingBadge label={`${meetingCopy(isFrench, 'Urgence', 'Urgency')} : ${understanding.urgency}`} tone={understanding.urgency === 'high' ? 'danger' : understanding.urgency === 'medium' ? 'warning' : 'neutral'} /> : null}
          {understanding.confidence !== undefined ? <MeetingBadge label={`${meetingCopy(isFrench, 'Confiance', 'Confidence')} ${formatConfidence(understanding.confidence)}`} tone={confidenceTone(understanding.confidence)} /> : null}
        </View>
        {understanding.context ? <MeetingParagraph muted>{understanding.context}</MeetingParagraph> : null}
      </MeetingCard>

      <MeetingCard>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>{meetingCopy(isFrench, 'Résultats', 'Outcome')}</Text>
          {data?.generatedAt ? <Text style={styles.date}>{formatMeetingDate(data.generatedAt, isFrench)}</Text> : null}
        </View>
        <MeetingParagraph>{understanding.outcome || meetingCopy(isFrench, 'Résultat à confirmer.', 'Outcome to confirm.')}</MeetingParagraph>
      </MeetingCard>

      <View style={styles.tabs}>
        {SUMMARY_TABS.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            style={[styles.tab, activeTab === tab.key && styles.tabActive]}
            onPress={() => setActiveTab(tab.key)}
            accessibilityRole="button"
          >
            <Text style={[styles.tabText, activeTab === tab.key && styles.tabTextActive]}>
              {meetingCopy(isFrench, tab.fr, tab.en)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <MeetingCard>
        <MeetingParagraph>
          {summaries[activeTab] || meetingCopy(isFrench, 'Ce résumé sera disponible après l’analyse de la transcription.', 'This summary will be available after transcript analysis.')}
        </MeetingParagraph>
      </MeetingCard>

      <MeetingSectionTitle>{meetingCopy(isFrench, `Risques détectés (${risks.length})`, `Detected risks (${risks.length})`)}</MeetingSectionTitle>
      {risks.length ? risks.slice(0, 5).map((risk) => (
        <MeetingCard key={risk.riskId || risk.description}>
          <View style={styles.rowBetween}>
            <MeetingBadge label={risk.category || 'autre'} tone={['high', 'critical'].includes(risk.severity) ? 'danger' : 'warning'} />
            <Text style={styles.date}>{risk.severity}</Text>
          </View>
          <MeetingParagraph>{risk.description}</MeetingParagraph>
        </MeetingCard>
      )) : <MeetingEmpty text={meetingCopy(isFrench, 'Aucun risque détecté.', 'No risk detected.')} />}

      <MeetingSectionTitle>{meetingCopy(isFrench, `Opportunités détectées (${opportunities.length})`, `Detected opportunities (${opportunities.length})`)}</MeetingSectionTitle>
      {opportunities.length ? opportunities.slice(0, 5).map((opportunity) => (
        <MeetingCard key={opportunity.opportunityId || opportunity.description}>
          <MeetingBadge label={opportunity.type || 'autre'} tone="success" />
          <MeetingParagraph>{opportunity.description}</MeetingParagraph>
          {opportunity.potentialValue ? <MeetingParagraph muted>{opportunity.potentialValue}</MeetingParagraph> : null}
        </MeetingCard>
      )) : <MeetingEmpty text={meetingCopy(isFrench, 'Aucune opportunité détectée.', 'No opportunity detected.')} />}
    </MeetingScreenShell>
  );
}

const styles = StyleSheet.create({
  cardTitle: { color: MEETING_UI.text, fontSize: 15, fontWeight: '800' },
  mainTopic: { color: MEETING_UI.text, fontSize: 19, fontWeight: '800', marginTop: 4 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 4 },
  date: { color: MEETING_UI.muted, fontSize: 11 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tab: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: MEETING_UI.raised },
  tabActive: { backgroundColor: MEETING_UI.brand },
  tabText: { color: MEETING_UI.muted, fontSize: 12, fontWeight: '700' },
  tabTextActive: { color: '#FFFFFF' },
});
