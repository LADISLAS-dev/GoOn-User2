import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { getMeetingMemory } from '../services/api';
import {
  MeetingBadge, MeetingCard, MeetingEmpty, MeetingParagraph, MeetingScreenShell,
  MEETING_UI, formatMeetingDate, loadMeetingSessionId, meetingCopy,
} from '../components/MeetingIntelligenceUI';

export default function MeetingMemoryScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const sessionId = useMemo(() => loadMeetingSessionId(route), [route]);
  const [data, setData] = useState({ memory: [] });
  const [scope, setScope] = useState('meeting');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (silent = false, nextScope = scope) => {
    if (!sessionId) {
      setError(meetingCopy(isFrench, 'Réunion introuvable.', 'Meeting not found.'));
      setLoading(false);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await getMeetingMemory(sessionId, { scope: nextScope });
      setData(result || { memory: [] });
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || meetingCopy(isFrench, 'Impossible de charger la mémoire.', 'Unable to load memory.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isFrench, scope, sessionId]);

  useFocusEffect(useCallback(() => { load(false, scope); }, [load, scope]));

  const entries = data?.memory || [];

  return (
    <MeetingScreenShell
      title={meetingCopy(isFrench, 'Mémoire de réunion', 'Meeting memory')}
      subtitle={meetingCopy(isFrench, 'Faits, décisions, préférences et contraintes mémorisés.', 'Memorized facts, decisions, preferences and constraints.')}
      isFrench={isFrench}
      onRefresh={() => load(true, scope)}
      loading={loading}
      refreshing={refreshing}
      error={error}
      onBack={navigation?.goBack ? () => navigation.goBack() : undefined}
    >
      <View style={styles.filters}>
        {[
          { key: 'meeting', label: meetingCopy(isFrench, 'Cette réunion', 'This meeting') },
          { key: 'customer', label: meetingCopy(isFrench, 'Mémoire client', 'Customer memory') },
        ].map((item) => (
          <TouchableOpacity
            key={item.key}
            style={[styles.chip, scope === item.key && styles.chipActive]}
            onPress={() => setScope(item.key)}
            accessibilityRole="button"
          >
            <Text style={[styles.chipText, scope === item.key && styles.chipTextActive]}>{item.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {entries.length ? entries.map((entry) => (
        <MeetingCard key={String(entry._id || entry.contentHash || entry.title)}>
          <View style={styles.topRow}>
            <MeetingBadge label={entry.kind || 'summary'} tone="brand" />
            <Text style={styles.date}>{formatMeetingDate(entry.createdAt || entry.validFrom, isFrench)}</Text>
          </View>
          {entry.title ? <Text style={styles.entryTitle}>{entry.title}</Text> : null}
          <MeetingParagraph>
            {entry.decryptionFailed
              ? meetingCopy(isFrench, 'Contenu chiffré : déchiffrement indisponible.', 'Encrypted content: decryption unavailable.')
              : entry.content}
          </MeetingParagraph>
          <View style={styles.badges}>
            {(entry.tags || []).slice(0, 5).map((tag) => <MeetingBadge key={tag} label={tag} />)}
            {entry.encrypted ? <MeetingBadge label={meetingCopy(isFrench, 'Chiffré', 'Encrypted')} tone="success" /> : null}
          </View>
        </MeetingCard>
      )) : (
        <MeetingEmpty text={meetingCopy(isFrench, 'Aucun élément de mémoire pour le moment.', 'No memory entry yet.')} />
      )}
    </MeetingScreenShell>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: MEETING_UI.raised },
  chipActive: { backgroundColor: MEETING_UI.brand },
  chipText: { color: MEETING_UI.muted, fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: '#FFFFFF' },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  date: { color: MEETING_UI.muted, fontSize: 11 },
  entryTitle: { color: MEETING_UI.text, fontSize: 14, fontWeight: '800' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
});
