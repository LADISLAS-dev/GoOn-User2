import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { getMeetingActions } from '../services/api';
import {
  MeetingBadge, MeetingCard, MeetingEmpty, MeetingParagraph, MeetingScreenShell,
  MeetingStatusBadge, MEETING_UI, confidenceTone, formatConfidence, loadMeetingSessionId, meetingCopy,
} from '../components/MeetingIntelligenceUI';

const PRIORITY_TONES = { urgent: 'danger', high: 'warning', normal: 'info', low: 'neutral' };

export default function MeetingActionsScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const sessionId = useMemo(() => loadMeetingSessionId(route), [route]);
  const [data, setData] = useState({ actions: [] });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');

  const load = useCallback(async (silent = false) => {
    if (!sessionId) {
      setError(meetingCopy(isFrench, 'Réunion introuvable.', 'Meeting not found.'));
      setLoading(false);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await getMeetingActions(sessionId);
      setData(result || { actions: [] });
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || meetingCopy(isFrench, 'Impossible de charger les actions.', 'Unable to load actions.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isFrench, sessionId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const actions = data?.actions || [];
  const visible = filter === 'all' ? actions : actions.filter((action) => (action.priority || 'normal') === filter);

  return (
    <MeetingScreenShell
      title={meetingCopy(isFrench, 'Actions', 'Actions')}
      subtitle={meetingCopy(isFrench, 'Tâches extraites avec responsable, échéance et confiance.', 'Tasks extracted with owner, deadline and confidence.')}
      isFrench={isFrench}
      onRefresh={() => load(true)}
      loading={loading}
      refreshing={refreshing}
      error={error}
      onBack={navigation?.goBack ? () => navigation.goBack() : undefined}
    >
      <View style={styles.filters}>
        {['all', 'urgent', 'high', 'normal', 'low'].map((key) => (
          <TouchableOpacity
            key={key}
            style={[styles.chip, filter === key && styles.chipActive]}
            onPress={() => setFilter(key)}
            accessibilityRole="button"
          >
            <Text style={[styles.chipText, filter === key && styles.chipTextActive]}>
              {key === 'all' ? meetingCopy(isFrench, 'Toutes', 'All') : key}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.statusRow}>
        <MeetingStatusBadge status={data?.status} isFrench={isFrench} />
        <Text style={styles.count}>{meetingCopy(isFrench, `${actions.length} action(s)`, `${actions.length} action(s)`)}</Text>
      </View>
      {visible.length ? visible.map((action) => (
        <MeetingCard key={action.actionId || action.task}>
          <View style={styles.topRow}>
            <Text style={styles.task}>{action.task}</Text>
            <MeetingBadge label={action.priority || 'normal'} tone={PRIORITY_TONES[action.priority] || 'neutral'} />
          </View>
          <MeetingParagraph muted>
            {`${meetingCopy(isFrench, 'Responsable', 'Owner')} : ${action.owner || meetingCopy(isFrench, 'À définir', 'To assign')}`}
          </MeetingParagraph>
          <MeetingParagraph muted>
            {`${meetingCopy(isFrench, 'Échéance', 'Deadline')} : ${action.deadline || meetingCopy(isFrench, 'Non précisée', 'Not specified')}`}
          </MeetingParagraph>
          <View style={styles.badges}>
            <MeetingBadge label={action.status || 'todo'} tone={action.status === 'done' ? 'success' : action.status === 'blocked' ? 'danger' : 'neutral'} />
            {action.confidence !== undefined ? <MeetingBadge label={`${meetingCopy(isFrench, 'Confiance', 'Confidence')} ${formatConfidence(action.confidence)}`} tone={confidenceTone(action.confidence)} /> : null}
          </View>
          {action.evidence ? <MeetingParagraph muted>{`« ${action.evidence} »`}</MeetingParagraph> : null}
        </MeetingCard>
      )) : (
        <MeetingEmpty text={meetingCopy(isFrench, 'Aucune action détectée pour ce filtre.', 'No action detected for this filter.')} />
      )}
    </MeetingScreenShell>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: MEETING_UI.raised },
  chipActive: { backgroundColor: MEETING_UI.brand },
  chipText: { color: MEETING_UI.muted, fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: '#FFFFFF' },
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { color: MEETING_UI.muted, fontSize: 12 },
  topRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  task: { color: MEETING_UI.text, fontSize: 15, fontWeight: '800', flex: 1 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
});
