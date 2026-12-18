import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { getMeetingCoach } from '../services/api';
import {
  MeetingBadge, MeetingCard, MeetingEmpty, MeetingParagraph, MeetingScreenShell,
  MeetingStatusBadge, MEETING_UI, loadMeetingSessionId, meetingCopy,
} from '../components/MeetingIntelligenceUI';

const SECTIONS = [
  { key: 'strengths', fr: 'Points forts', en: 'Strengths', tone: 'success' },
  { key: 'mistakes', fr: 'Points à améliorer', en: 'Mistakes', tone: 'warning' },
  { key: 'improvements', fr: 'Améliorations', en: 'Improvements', tone: 'info' },
  { key: 'missedObjections', fr: 'Objections oubliées', en: 'Missed objections', tone: 'warning' },
  { key: 'questionsToAsk', fr: 'Questions à poser', en: 'Questions to ask', tone: 'brand' },
  { key: 'recommendations', fr: 'Recommandations', en: 'Recommendations', tone: 'brand' },
];

export default function MeetingCoachScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const sessionId = useMemo(() => loadMeetingSessionId(route), [route]);
  const [data, setData] = useState({ coach: {} });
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
      const result = await getMeetingCoach(sessionId);
      setData(result || { coach: {} });
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || meetingCopy(isFrench, 'Impossible de charger le coach.', 'Unable to load the coach.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isFrench, sessionId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const coach = data?.coach || {};

  return (
    <MeetingScreenShell
      title={meetingCopy(isFrench, 'Coach de réunion', 'Meeting coach')}
      subtitle={meetingCopy(isFrench, 'Suggestions pour vos prochaines réunions.', 'Suggestions for your next meetings.')}
      isFrench={isFrench}
      onRefresh={() => load(true)}
      loading={loading}
      refreshing={refreshing}
      error={error}
      onBack={navigation?.goBack ? () => navigation.goBack() : undefined}
    >
      <MeetingCard>
        <View style={styles.topRow}>
          <Text style={styles.cardTitle}>{meetingCopy(isFrench, 'Synthèse du coach', 'Coach summary')}</Text>
          <MeetingStatusBadge status={data?.status} isFrench={isFrench} />
        </View>
        <MeetingBadge label={meetingCopy(isFrench, 'Suggestions — à valider', 'Suggestions — to validate')} tone="brand" />
        <MeetingParagraph>
          {coach.summary || meetingCopy(isFrench, 'Aucune suggestion disponible pour le moment.', 'No suggestion available yet.')}
        </MeetingParagraph>
        <MeetingParagraph muted>
          {coach.disclaimer || meetingCopy(isFrench, 'Ces éléments sont des suggestions générées automatiquement, à valider avec votre jugement.', 'These items are automatically generated suggestions, to validate with your judgment.')}
        </MeetingParagraph>
      </MeetingCard>

      {SECTIONS.map((section) => {
        const items = Array.isArray(coach[section.key]) ? coach[section.key] : [];
        return (
          <View key={section.key} style={styles.section}>
            <Text style={styles.sectionTitle}>{meetingCopy(isFrench, `${section.fr} (${items.length})`, `${section.en} (${items.length})`)}</Text>
            {items.length ? items.map((item, index) => (
              <MeetingCard key={`${section.key}-${index}`}>
                <MeetingBadge label={section.fr} tone={section.tone} />
                <MeetingParagraph>{item}</MeetingParagraph>
              </MeetingCard>
            )) : <MeetingEmpty text={meetingCopy(isFrench, 'Rien à signaler ici.', 'Nothing to report here.')} />}
          </View>
        );
      })}
    </MeetingScreenShell>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitle: { color: MEETING_UI.text, fontSize: 15, fontWeight: '800' },
  section: { gap: 8 },
  sectionTitle: { color: MEETING_UI.text, fontSize: 15, fontWeight: '800', marginTop: 6 },
});
