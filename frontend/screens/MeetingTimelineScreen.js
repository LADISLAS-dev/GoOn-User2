import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { getMeetingTimeline } from '../services/api';
import {
  MeetingBadge, MeetingCard, MeetingEmpty, MeetingParagraph, MeetingScreenShell,
  MEETING_UI, formatMeetingDate, loadMeetingSessionId, meetingCopy,
} from '../components/MeetingIntelligenceUI';

const TYPE_TONES = {
  stage: 'neutral',
  action: 'brand',
  decision: 'success',
  risk: 'danger',
  opportunity: 'success',
  next_meeting: 'warning',
  crm: 'info',
  meeting: 'neutral',
};

const TYPE_LABELS = {
  stage: { fr: 'Étape', en: 'Stage' },
  action: { fr: 'Action', en: 'Action' },
  decision: { fr: 'Décision', en: 'Decision' },
  risk: { fr: 'Risque', en: 'Risk' },
  opportunity: { fr: 'Opportunité', en: 'Opportunity' },
  next_meeting: { fr: 'Prochaine réunion', en: 'Next meeting' },
  crm: { fr: 'CRM', en: 'CRM' },
  meeting: { fr: 'Réunion', en: 'Meeting' },
};

export default function MeetingTimelineScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const sessionId = useMemo(() => loadMeetingSessionId(route), [route]);
  const [data, setData] = useState({ timeline: [] });
  const [order, setOrder] = useState('desc');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (silent = false, nextOrder = order) => {
    if (!sessionId) {
      setError(meetingCopy(isFrench, 'Réunion introuvable.', 'Meeting not found.'));
      setLoading(false);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await getMeetingTimeline(sessionId, { order: nextOrder });
      setData(result || { timeline: [] });
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || meetingCopy(isFrench, 'Impossible de charger la chronologie.', 'Unable to load timeline.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isFrench, order, sessionId]);

  useFocusEffect(useCallback(() => { load(false, order); }, [load, order]));

  const toggleOrder = () => {
    const next = order === 'desc' ? 'asc' : 'desc';
    setOrder(next);
    load(false, next);
  };

  const items = data?.timeline || [];

  return (
    <MeetingScreenShell
      title={meetingCopy(isFrench, 'Chronologie', 'Timeline')}
      subtitle={meetingCopy(isFrench, 'Étapes, décisions, actions et échéances de la réunion.', 'Stages, decisions, actions and deadlines of the meeting.')}
      isFrench={isFrench}
      onRefresh={() => load(true, order)}
      loading={loading}
      refreshing={refreshing}
      error={error}
      onBack={navigation?.goBack ? () => navigation.goBack() : undefined}
      actions={(
        <TouchableOpacity style={styles.orderButton} onPress={toggleOrder} accessibilityRole="button">
          <Text style={styles.orderText}>
            {order === 'desc' ? meetingCopy(isFrench, 'Plus récent', 'Newest') : meetingCopy(isFrench, 'Plus ancien', 'Oldest')}
          </Text>
        </TouchableOpacity>
      )}
    >
      {items.length ? items.map((item) => (
        <MeetingCard key={item.id || `${item.type}-${item.title}`}>
          <View style={styles.topRow}>
            <MeetingBadge label={meetingCopy(isFrench, TYPE_LABELS[item.type]?.fr || item.type, TYPE_LABELS[item.type]?.en || item.type)} tone={TYPE_TONES[item.type] || 'neutral'} />
            <Text style={styles.date}>{formatMeetingDate(item.at, isFrench)}</Text>
          </View>
          <Text style={styles.itemTitle}>{item.title}</Text>
          {item.description ? <MeetingParagraph muted>{item.description}</MeetingParagraph> : null}
          {item.status ? <MeetingParagraph muted>{`${meetingCopy(isFrench, 'Statut', 'Status')} : ${item.status}`}</MeetingParagraph> : null}
        </MeetingCard>
      )) : (
        <MeetingEmpty text={meetingCopy(isFrench, 'Aucun événement dans la chronologie.', 'No event in the timeline.')} />
      )}
    </MeetingScreenShell>
  );
}

const styles = StyleSheet.create({
  orderButton: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: MEETING_UI.raised },
  orderText: { color: MEETING_UI.muted, fontSize: 11, fontWeight: '700' },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  date: { color: MEETING_UI.muted, fontSize: 11 },
  itemTitle: { color: MEETING_UI.text, fontSize: 14, fontWeight: '800' },
});
