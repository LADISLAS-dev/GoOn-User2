import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useLanguage } from '../context/LanguageContext';
import { runGlobalAISearch, runNaturalLanguageSearch } from '../services/api';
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

const SEARCH_TYPES = ['meetings', 'tasks', 'memory', 'crm', 'documents', 'customers', 'companies', 'notes'];
const PRIORITIES = ['', 'low', 'normal', 'high', 'urgent'];

export default function AISearchScreen({ route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [mode, setMode] = useState('global');
  const [query, setQuery] = useState('');
  const [types, setTypes] = useState([]);
  const [filters, setFilters] = useState({ dateFrom: '', dateTo: '', project: '', priority: '', customerId: '', userId: '' });
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const toggleType = (type) => {
    setTypes((current) => (current.includes(type) ? current.filter((item) => item !== type) : [...current, type]));
  };

  const run = async () => {
    if (!cid || !query.trim() || loading) return;
    setLoading(true);
    setError('');
    setResult(null);
    try {
      if (mode === 'natural') {
        const natural = await runNaturalLanguageSearch(cid, query.trim());
        setResult({ kind: 'natural', data: natural });
      } else {
        const global = await runGlobalAISearch(cid, query.trim(), {
          types,
          dateFrom: filters.dateFrom ? `${filters.dateFrom}T00:00:00.000Z` : '',
          dateTo: filters.dateTo ? `${filters.dateTo}T23:59:59.999Z` : '',
          project: filters.project.trim(),
          priority: filters.priority,
          customerId: filters.customerId.trim(),
          userId: filters.userId.trim(),
        });
        setResult({ kind: 'global', data: global });
      }
    } catch (searchError) {
      setError(searchError?.response?.data?.error || searchError?.message || aiCopy(isFrench, 'Recherche impossible.', 'Search failed.'));
    } finally {
      setLoading(false);
    }
  };

  const items = result?.kind === 'natural' ? (result.data?.results || []) : (result?.data?.results || []);
  const completeness = result?.data?.completeness;

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Recherche IA', 'AI Search')}
      subtitle={aiCopy(isFrench, 'Langage naturel ou recherche globale dans toutes vos données accessibles.', 'Natural language or global search across all accessible data.')}
      isFrench={isFrench}
      error={error}
    >
      <AIRow>
        <AIPill label={aiCopy(isFrench, 'Recherche globale', 'Global search')} active={mode === 'global'} onPress={() => setMode('global')} />
        <AIPill label={aiCopy(isFrench, 'Langage naturel', 'Natural language')} active={mode === 'natural'} onPress={() => setMode('natural')} />
      </AIRow>

      <AICard>
        <AIInput
          value={query}
          onChangeText={setQuery}
          placeholder={mode === 'natural'
            ? aiCopy(isFrench, 'Ex. Quels clients n’ont pas répondu depuis deux semaines ?', "E.g. Which clients haven't replied for two weeks?")
            : aiCopy(isFrench, 'Rechercher réunions, tâches, mémoire, CRM, documents…', 'Search meetings, tasks, memory, CRM, documents…')}
          multiline
          editable={!loading}
        />
        {mode === 'global' ? (
          <>
            <Text style={styles.label}>{aiCopy(isFrench, 'Sources', 'Sources')}</Text>
            <View style={styles.chips}>
              {SEARCH_TYPES.map((type) => (
                <AIPill key={type} label={type} active={types.includes(type)} onPress={() => toggleType(type)} />
              ))}
            </View>
            <View style={styles.filtersGrid}>
              <AIInput value={filters.dateFrom} onChangeText={(value) => setFilters((f) => ({ ...f, dateFrom: value }))} placeholder={aiCopy(isFrench, 'Du (AAAA-MM-JJ)', 'From (YYYY-MM-DD)')} />
              <AIInput value={filters.dateTo} onChangeText={(value) => setFilters((f) => ({ ...f, dateTo: value }))} placeholder={aiCopy(isFrench, 'Au (AAAA-MM-JJ)', 'To (YYYY-MM-DD)')} />
              <AIInput value={filters.project} onChangeText={(value) => setFilters((f) => ({ ...f, project: value }))} placeholder={aiCopy(isFrench, 'Projet', 'Project')} />
              <AIInput value={filters.customerId} onChangeText={(value) => setFilters((f) => ({ ...f, customerId: value }))} placeholder={aiCopy(isFrench, 'Client (ID)', 'Customer (ID)')} />
              <AIInput value={filters.userId} onChangeText={(value) => setFilters((f) => ({ ...f, userId: value }))} placeholder={aiCopy(isFrench, 'Utilisateur (ID)', 'User (ID)')} />
            </View>
            <View style={styles.chips}>
              {PRIORITIES.map((priority) => (
                <AIPill
                  key={priority || 'all'}
                  label={priority || aiCopy(isFrench, 'Toutes priorités', 'All priorities')}
                  active={filters.priority === priority}
                  onPress={() => setFilters((f) => ({ ...f, priority }))}
                />
              ))}
            </View>
            <Text style={styles.companyNote}>{aiCopy(isFrench, 'Entreprise active uniquement : l’isolation multi-tenant est appliquée.', 'Active company only: multi-tenant isolation is enforced.')}</Text>
          </>
        ) : (
          <Text style={styles.companyNote}>{aiCopy(isFrench, 'Exemples : « Montre-moi les réunions de lundi », « Qui a promis de rappeler ce client ? », « Quels sont mes dossiers urgents ? »', 'Examples: "Show me Monday meetings", "Who promised to call this client?", "What are my urgent files?"')}</Text>
        )}
        <AIRow>
          <AIButton label={loading ? aiCopy(isFrench, 'Recherche…', 'Searching…') : aiCopy(isFrench, 'Rechercher', 'Search')} onPress={run} disabled={loading || !query.trim() || !cid} />
          {result ? <AIButton label={aiCopy(isFrench, 'Réinitialiser', 'Reset')} variant="ghost" onPress={() => { setResult(null); setError(''); }} /> : null}
        </AIRow>
      </AICard>

      {result ? (
        <>
          {result.kind === 'natural' && result.data?.answer ? (
            <AICard>
              <AISectionTitle>{aiCopy(isFrench, 'Réponse', 'Answer')}</AISectionTitle>
              <AIParagraph>{result.data.answer}</AIParagraph>
            </AICard>
          ) : null}
          {completeness ? (
            <AINotice
              tone={completeness.complete === false ? 'warning' : 'info'}
              text={completeness.note || (completeness.complete === false ? aiCopy(isFrench, 'Réponse basée sur des informations incomplètes.', 'Answer based on incomplete information.') : aiCopy(isFrench, 'Recherche effectuée sur les données accessibles.', 'Search performed on accessible data.'))}
            />
          ) : null}
          <AISectionTitle>{aiCopy(isFrench, `Résultats (${items.length})`, `Results (${items.length})`)}</AISectionTitle>
          {items.length ? items.map((item, index) => (
            <AICard key={`${item.type || 'item'}-${item.id || item._id || index}`}>
              <AIRow style={styles.between}>
                <Text style={styles.itemTitle} numberOfLines={2}>{item.title || item.name || item.task || 'Résultat'}</Text>
                <AIBadge label={item.type || 'result'} tone="brand" />
              </AIRow>
              {item.excerpt || item.description || item.content ? (
                <Text style={styles.itemExcerpt} numberOfLines={3}>{item.excerpt || item.description || item.content}</Text>
              ) : null}
              {item.priority ? <AIBadge label={`${aiCopy(isFrench, 'Priorité', 'Priority')} : ${item.priority}`} tone={['urgent', 'high'].includes(item.priority) ? 'danger' : 'neutral'} /> : null}
            </AICard>
          )) : <AIEmpty text={aiCopy(isFrench, 'Aucun résultat accessible. Vérifiez les filtres ou les données disponibles.', 'No accessible result. Check filters or available data.')} />}
        </>
      ) : null}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between', width: '100%' },
  label: { color: MEETING_UI.muted, fontSize: 12, fontWeight: '700', marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filtersGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  companyNote: { color: MEETING_UI.muted, fontSize: 11, lineHeight: 16 },
  itemTitle: { color: MEETING_UI.text, fontSize: 14, fontWeight: '800', flex: 1 },
  itemExcerpt: { color: MEETING_UI.muted, fontSize: 12, lineHeight: 18 },
});
