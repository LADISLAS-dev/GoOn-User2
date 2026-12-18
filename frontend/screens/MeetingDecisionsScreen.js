import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { getMeetingDecisions } from '../services/api';
import {
  MeetingBadge, MeetingCard, MeetingEmpty, MeetingParagraph, MeetingScreenShell,
  MeetingStatusBadge, MEETING_UI, confidenceTone, formatConfidence, formatMeetingDate, loadMeetingSessionId, meetingCopy,
} from '../components/MeetingIntelligenceUI';

export default function MeetingDecisionsScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const sessionId = useMemo(() => loadMeetingSessionId(route), [route]);
  const [data, setData] = useState({ decisions: [] });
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
      const result = await getMeetingDecisions(sessionId);
      setData(result || { decisions: [] });
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || meetingCopy(isFrench, 'Impossible de charger les décisions.', 'Unable to load decisions.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isFrench, sessionId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const decisions = data?.decisions || [];

  return (
    <MeetingScreenShell
      title={meetingCopy(isFrench, 'Décisions', 'Decisions')}
      subtitle={meetingCopy(isFrench, 'Décisions actées pendant la réunion.', 'Decisions made during the meeting.')}
      isFrench={isFrench}
      onRefresh={() => load(true)}
      loading={loading}
      refreshing={refreshing}
      error={error}
      onBack={navigation?.goBack ? () => navigation.goBack() : undefined}
    >
      <View style={styles.statusRow}>
        <MeetingStatusBadge status={data?.status} isFrench={isFrench} />
        <Text style={styles.count}>{meetingCopy(isFrench, `${decisions.length} décision(s)`, `${decisions.length} decision(s)`)}</Text>
      </View>
      {decisions.length ? decisions.map((decision) => (
        <MeetingCard key={decision.decisionId || decision.decision}>
          <Text style={styles.decision}>{decision.decision}</Text>
          <View style={styles.badges}>
            {decision.confidence !== undefined ? (
              <MeetingBadge label={`${meetingCopy(isFrench, 'Confiance', 'Confidence')} ${formatConfidence(decision.confidence)}`} tone={confidenceTone(decision.confidence)} />
            ) : null}
            {decision.date ? <MeetingBadge label={formatMeetingDate(decision.date, isFrench)} /> : null}
          </View>
          <MeetingParagraph muted>
            {`${meetingCopy(isFrench, 'Participants', 'Participants')} : ${(decision.participants || []).length ? decision.participants.join(', ') : meetingCopy(isFrench, 'Non précisés', 'Not specified')}`}
          </MeetingParagraph>
          {decision.evidence ? <MeetingParagraph muted>{`« ${decision.evidence} »`}</MeetingParagraph> : null}
        </MeetingCard>
      )) : (
        <MeetingEmpty text={meetingCopy(isFrench, 'Aucune décision détectée pour le moment.', 'No decision detected yet.')} />
      )}
    </MeetingScreenShell>
  );
}

const styles = StyleSheet.create({
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { color: MEETING_UI.muted, fontSize: 12 },
  decision: { color: MEETING_UI.text, fontSize: 15, fontWeight: '800' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
});
