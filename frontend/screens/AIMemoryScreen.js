import React, { useCallback, useState } from 'react';
import { Alert, View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import {
  archiveEnterpriseMemory,
  createEnterpriseMemory,
  getEnterpriseMemory,
  getEnterpriseMemoryLevels,
} from '../services/api';
import {
  AIButton,
  AIBadge,
  AICard,
  AIEmpty,
  AIInput,
  AINotice,
  AIParagraph,
  AIPill,
  AIRow,
  AIScreenShell,
  AISectionTitle,
  MEETING_UI,
  aiCopy,
} from '../components/AIExperienceUI';

const LEVELS = ['personal', 'team', 'company', 'client'];

export default function AIMemoryScreen({ route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [memories, setMemories] = useState([]);
  const [summary, setSummary] = useState(null);
  const [levelFilter, setLevelFilter] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [memoryLevel, setMemoryLevel] = useState('company');
  const [teamId, setTeamId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [sensitive, setSensitive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!cid) {
      setError(aiCopy(isFrench, 'Entreprise active introuvable.', 'Active company not found.'));
      setLoading(false);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const [list, levels] = await Promise.all([
        getEnterpriseMemory(cid, levelFilter ? { level: levelFilter } : {}),
        getEnterpriseMemoryLevels(cid),
      ]);
      setMemories(Array.isArray(list?.memories) ? list.memories : []);
      setSummary(levels || null);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || aiCopy(isFrench, 'Impossible de charger la mémoire d’entreprise.', 'Unable to load enterprise memory.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cid, levelFilter, isFrench]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const create = async () => {
    if (!cid || !title.trim() || !content.trim()) {
      setError(aiCopy(isFrench, 'Titre et contenu obligatoires.', 'Title and content are required.'));
      return;
    }
    if (memoryLevel === 'team' && !teamId.trim()) {
      setError(aiCopy(isFrench, 'Identifiant d’équipe obligatoire pour une mémoire d’équipe.', 'Team identifier is required for team memory.'));
      return;
    }
    if (memoryLevel === 'client' && !customerId.trim()) {
      setError(aiCopy(isFrench, 'Identifiant client obligatoire pour une mémoire client.', 'Customer identifier is required for customer memory.'));
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await createEnterpriseMemory(cid, {
        title: title.trim(),
        content: content.trim(),
        memoryLevel,
        sensitive,
        kind: 'note',
        ...(memoryLevel === 'team' ? { teamId: teamId.trim() } : {}),
        ...(memoryLevel === 'client' ? { customerId: customerId.trim() } : {}),
      });
      setTitle('');
      setContent('');
      setSensitive(false);
      setNotice(aiCopy(isFrench, 'Mémoire enregistrée. Les contenus sensibles restent chiffrés au repos.', 'Memory saved. Sensitive content stays encrypted at rest.'));
      await load(true);
    } catch (saveError) {
      setError(saveError?.response?.data?.error || saveError?.message || aiCopy(isFrench, 'Impossible d’enregistrer la mémoire.', 'Unable to save memory.'));
    } finally {
      setSaving(false);
    }
  };

  const archive = (memory) => {
    if (!cid || !memory?._id) return;
    Alert.alert(
      aiCopy(isFrench, 'Archiver cette mémoire ?', 'Archive this memory?'),
      aiCopy(isFrench, 'Elle ne sera plus visible dans les listes actives.', 'It will no longer appear in active lists.'),
      [
        { text: aiCopy(isFrench, 'Annuler', 'Cancel'), style: 'cancel' },
        {
          text: aiCopy(isFrench, 'Archiver', 'Archive'),
          style: 'destructive',
          onPress: async () => {
            try {
              await archiveEnterpriseMemory(memory._id, cid);
              await load(true);
            } catch (archiveError) {
              setError(archiveError?.response?.data?.error || archiveError?.message || aiCopy(isFrench, 'Archivage impossible.', 'Archive failed.'));
            }
          },
        },
      ],
    );
  };

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Mémoire d’entreprise', 'Enterprise Memory')}
      subtitle={aiCopy(isFrench, 'Personnelle, équipe, entreprise ou client — selon vos droits.', 'Personal, team, company or customer — according to your rights.')}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      error={error}
    >
      <AINotice text={summary?.encryptionNotice || aiCopy(isFrench, 'Les mémoires sensibles sont chiffrées au repos ; les mémoires personnelles restent privées.', 'Sensitive memories are encrypted at rest; personal memories stay private.')} />

      {summary ? (
        <AICard>
          <AISectionTitle>{aiCopy(isFrench, 'Répartition par niveau', 'Breakdown by level')}</AISectionTitle>
          <AIRow>
            {LEVELS.map((level) => (
              <AIBadge key={level} label={`${level} : ${summary.counts?.[level] ?? 0}`} tone={level === 'personal' ? 'brand' : 'neutral'} />
            ))}
          </AIRow>
          <Text style={styles.muted}>{aiCopy(isFrench, 'Mémoires sensibles chiffrées :', 'Encrypted sensitive memories:')} {summary.sensitive?.encrypted ?? 0}/{summary.sensitive?.total ?? 0}</Text>
        </AICard>
      ) : null}

      <AIRow>
        <AIPill label={aiCopy(isFrench, 'Tous', 'All')} active={!levelFilter} onPress={() => setLevelFilter('')} />
        {LEVELS.map((level) => (
          <AIPill key={level} label={level} active={levelFilter === level} onPress={() => setLevelFilter(level)} />
        ))}
      </AIRow>

      <AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Ajouter une mémoire', 'Add a memory')}</AISectionTitle>
        <AIInput value={title} onChangeText={setTitle} placeholder={aiCopy(isFrench, 'Titre', 'Title')} />
        <AIInput value={content} onChangeText={setContent} placeholder={aiCopy(isFrench, 'Contenu (contexte, engagement, information client…)', 'Content (context, commitment, customer information…)')} multiline />
        <AIRow>
          {LEVELS.map((level) => (
            <AIPill key={level} label={level} active={memoryLevel === level} onPress={() => setMemoryLevel(level)} />
          ))}
          <AIPill label={sensitive ? aiCopy(isFrench, '🔒 Sensible', '🔒 Sensitive') : aiCopy(isFrench, 'Sensible', 'Sensitive')} active={sensitive} onPress={() => setSensitive((value) => !value)} />
        </AIRow>
        {memoryLevel === 'team' ? <AIInput value={teamId} onChangeText={setTeamId} placeholder={aiCopy(isFrench, 'Identifiant d’équipe', 'Team identifier')} autoCapitalize="none" /> : null}
        {memoryLevel === 'client' ? <AIInput value={customerId} onChangeText={setCustomerId} placeholder={aiCopy(isFrench, 'Identifiant client', 'Customer identifier')} autoCapitalize="none" /> : null}
        <AIButton label={saving ? aiCopy(isFrench, 'Enregistrement…', 'Saving…') : aiCopy(isFrench, 'Enregistrer la mémoire', 'Save memory')} onPress={create} disabled={saving || !cid} />
      </AICard>

      {notice ? <AINotice tone="success" text={notice} /> : null}

      <AISectionTitle>{aiCopy(isFrench, `Mémoires actives (${memories.length})`, `Active memories (${memories.length})`)}</AISectionTitle>
      {memories.length ? memories.map((memory) => (
        <AICard key={memory._id || memory.id}>
          <AIRow style={styles.between}>
            <Text style={styles.cardTitle}>{memory.title || aiCopy(isFrench, 'Mémoire', 'Memory')}</Text>
            <AIBadge label={memory.memoryLevel || 'company'} tone="brand" />
          </AIRow>
          <AIParagraph>{memory.content || ''}</AIParagraph>
          <AIRow>
            {memory.sensitive || memory.encrypted ? <AIBadge label={aiCopy(isFrench, '🔒 Chiffrée', '🔒 Encrypted')} tone="success" /> : null}
            {memory.source ? <AIBadge label={memory.source} tone="neutral" /> : null}
          </AIRow>
          <AIButton label={aiCopy(isFrench, 'Archiver', 'Archive')} variant="danger" onPress={() => archive(memory)} />
        </AICard>
      )) : <AIEmpty text={aiCopy(isFrench, 'Aucune mémoire active pour ce niveau.', 'No active memory for this level.')} />}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between', width: '100%' },
  cardTitle: { color: MEETING_UI.text, fontSize: 14, fontWeight: '800', flex: 1 },
  muted: { color: MEETING_UI.muted, fontSize: 12 },
});
