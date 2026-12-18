import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { archiveAIMemoryNode, createAIMemoryNode, getAIMemoryGraph, getAIMemoryQuality } from '../services/api';
import {
  AIBadge,
  AIButton,
  AICard,
  AIEmpty,
  AIInput,
  AINotice,
  AIParagraph,
  AIPill,
  AIRow,
  AIScreenShell,
  AISectionTitle,
  AIStat,
  aiCopy,
} from '../components/AIExperienceUI';

const NODE_TYPES = ['client', 'meeting', 'decision', 'task', 'document', 'action', 'outcome', 'process', 'preference', 'insight'];
const TYPE_LABELS = {
  client: { fr: 'Client', en: 'Client' },
  meeting: { fr: 'Réunion', en: 'Meeting' },
  decision: { fr: 'Décision', en: 'Decision' },
  task: { fr: 'Tâche', en: 'Task' },
  document: { fr: 'Document', en: 'Document' },
  action: { fr: 'Action', en: 'Action' },
  outcome: { fr: 'Résultat', en: 'Outcome' },
  process: { fr: 'Processus', en: 'Process' },
  preference: { fr: 'Préférence', en: 'Preference' },
  insight: { fr: 'Insight', en: 'Insight' },
};

function typeLabel(type, isFrench) {
  const entry = TYPE_LABELS[type];
  return entry ? (isFrench ? entry.fr : entry.en) : type;
}

export default function MemoryGraphScreen({ navigation, route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [graph, setGraph] = useState(null);
  const [quality, setQuality] = useState(null);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [nodeTitle, setNodeTitle] = useState('');
  const [nodeSummary, setNodeSummary] = useState('');
  const [nodeType, setNodeType] = useState('insight');
  const [sensitive, setSensitive] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!cid) {
      setError(aiCopy(isFrench, 'Entreprise active introuvable.', 'Active company not found.'));
      setLoading(false);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const [graphResult, qualityResult] = await Promise.all([
        getAIMemoryGraph(cid, { limit: 120 }),
        getAIMemoryQuality(cid).catch(() => null),
      ]);
      setGraph(graphResult || null);
      setQuality(qualityResult || null);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || aiCopy(isFrench, 'Impossible de charger le graphe mémoire.', 'Unable to load the memory graph.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cid, isFrench]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const createNode = async () => {
    if (!cid || !nodeTitle.trim()) return;
    setBusyId('create');
    try {
      await createAIMemoryNode(cid, {
        nodeType,
        title: nodeTitle.trim(),
        summary: nodeSummary.trim(),
        content: nodeSummary.trim(),
        sensitive,
        sourceType: 'manual',
      });
      setNodeTitle('');
      setNodeSummary('');
      setSensitive(false);
      setShowCreate(false);
      await load(true);
      setError('');
    } catch (createError) {
      setError(createError?.response?.data?.error || createError?.message || aiCopy(isFrench, 'Création impossible.', 'Creation failed.'));
    } finally {
      setBusyId('');
    }
  };

  const archiveNode = async (nodeId) => {
    if (!cid || !nodeId) return;
    setBusyId(nodeId);
    try {
      await archiveAIMemoryNode(cid, nodeId, { reason: 'Archivé depuis le graphe mémoire' });
      await load(true);
      setError('');
    } catch (archiveError) {
      setError(archiveError?.response?.data?.error || archiveError?.message || aiCopy(isFrench, 'Archivage impossible.', 'Archive failed.'));
    } finally {
      setBusyId('');
    }
  };

  const stats = graph?.stats || {};
  const nodes = (graph?.nodes || []).filter((node) => !filter || node.nodeType === filter);
  const relations = graph?.relations || [];

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Graphe mémoire', 'Memory Graph')}
      subtitle={aiCopy(isFrench, 'Client → Réunion → Décision → Tâche → Document → Action → Résultat.', 'Client → Meeting → Decision → Task → Document → Action → Outcome.')}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      error={error}
    >
      <AINotice text={aiCopy(isFrench, 'Les nœuds sensibles sont chiffrés au repos et filtrés par les politiques d’accès.', 'Sensitive nodes are encrypted at rest and filtered by access policies.')} />
      <AIRow>
        <AIButton label={showCreate ? aiCopy(isFrench, 'Fermer', 'Close') : aiCopy(isFrench, 'Nouveau nœud', 'New node')} onPress={() => setShowCreate((value) => !value)} />
        <AIButton label={aiCopy(isFrench, 'Recherche entreprise', 'Enterprise Search')} variant="ghost" onPress={() => navigation?.navigate('EnterpriseSearch', { companyId: cid })} />
      </AIRow>

      <AIRow>
        <AIStat label={aiCopy(isFrench, 'Nœuds', 'Nodes')} value={stats.nodeCount ?? 0} tone="brand" />
        <AIStat label={aiCopy(isFrench, 'Relations', 'Relations')} value={stats.relationCount ?? 0} tone="info" />
        <AIStat label={aiCopy(isFrench, 'Qualité moyenne', 'Average quality')} value={quality?.score ?? '—'} helper={quality?.grade || ''} tone="success" />
      </AIRow>

      {showCreate ? (
        <AICard>
          <AISectionTitle title={aiCopy(isFrench, 'Créer un nœud mémoire', 'Create a memory node')} />
          <AIRow>
            {NODE_TYPES.map((type) => (
              <AIPill key={type} label={typeLabel(type, isFrench)} active={nodeType === type} onPress={() => setNodeType(type)} />
            ))}
          </AIRow>
          <AIInput value={nodeTitle} onChangeText={setNodeTitle} placeholder={aiCopy(isFrench, 'Titre', 'Title')} />
          <AIInput value={nodeSummary} onChangeText={setNodeSummary} placeholder={aiCopy(isFrench, 'Résumé ou contenu', 'Summary or content')} multiline />
          <AIRow>
            <AIPill label={sensitive ? aiCopy(isFrench, 'Sensible (chiffré)', 'Sensitive (encrypted)') : aiCopy(isFrench, 'Standard', 'Standard')} active={sensitive} onPress={() => setSensitive((value) => !value)} />
          </AIRow>
          <AIButton
            label={busyId === 'create' ? aiCopy(isFrench, 'Création…', 'Creating…') : aiCopy(isFrench, 'Créer', 'Create')}
            onPress={createNode}
            disabled={busyId === 'create' || !nodeTitle.trim()}
          />
        </AICard>
      ) : null}

      <AISectionTitle title={aiCopy(isFrench, 'Filtrer par type', 'Filter by type')} />
      <AIRow>
        <AIPill label={aiCopy(isFrench, 'Tous', 'All')} active={!filter} onPress={() => setFilter('')} />
        {NODE_TYPES.map((type) => (
          <AIPill key={type} label={typeLabel(type, isFrench)} active={filter === type} onPress={() => setFilter(type)} />
        ))}
      </AIRow>

      <AISectionTitle title={aiCopy(isFrench, `Nœuds (${nodes.length})`, `Nodes (${nodes.length})`)} />
      {!nodes.length ? (
        <AIEmpty text={aiCopy(isFrench, 'Aucun nœud mémoire pour ce filtre.', 'No memory node for this filter.')} />
      ) : null}
      {nodes.slice(0, 40).map((node) => (
        <AICard key={node._id}>
          <AIRow style={styles.between}>
            <Text style={styles.cardTitle}>{node.title}</Text>
            <AIBadge label={typeLabel(node.nodeType, isFrench)} tone={node.sensitive ? 'warning' : 'brand'} />
          </AIRow>
          {node.summary ? <AIParagraph muted>{node.summary}</AIParagraph> : null}
          <AIRow style={styles.between}>
            <AIRow>
              <AIBadge label={String(node.memoryTier || 'long_term')} tone="neutral" />
              {node.contentEncrypted ? <AIBadge label={aiCopy(isFrench, 'Chiffré', 'Encrypted')} tone="success" /> : null}
            </AIRow>
            <AIButton
              label={busyId === node._id ? '…' : aiCopy(isFrench, 'Archiver', 'Archive')}
              variant="ghost"
              onPress={() => archiveNode(node._id)}
              disabled={busyId === node._id}
            />
          </AIRow>
        </AICard>
      ))}

      <AISectionTitle title={aiCopy(isFrench, `Relations (${relations.length})`, `Relations (${relations.length})`)} />
      {!relations.length ? (
        <AIEmpty text={aiCopy(isFrench, 'Aucune relation enregistrée.', 'No relation recorded.')} />
      ) : null}
      {relations.slice(0, 20).map((relation) => (
        <AICard key={relation._id}>
          <AIRow style={styles.between}>
            <Text style={styles.relationText}>{relation.relationType}</Text>
            <AIBadge label={`${Math.round(Number(relation.confidence || 0) * 100)}%`} tone="neutral" />
          </AIRow>
        </AICard>
      ))}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between', width: '100%' },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#1F1A24', flexShrink: 1 },
  relationText: { fontSize: 13, fontWeight: '700', color: '#4B4453' },
});
