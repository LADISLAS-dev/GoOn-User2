import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { getAIKnowledgeDocuments, indexAIKnowledgeDocument, queryAIRag } from '../services/api';
import {
  AIBadge,
  AIButton,
  AICard,
  AIEmpty,
  AIInput,
  AINotice,
  AIParagraph,
  AIRow,
  AIScreenShell,
  AISectionTitle,
  aiCopy,
} from '../components/AIExperienceUI';

export default function EnterpriseSearchScreen({ navigation, route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [indexing, setIndexing] = useState(false);
  const [showIndex, setShowIndex] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docContent, setDocContent] = useState('');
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
      const docs = await getAIKnowledgeDocuments(cid, { limit: 10 });
      setDocuments(Array.isArray(docs?.documents) ? docs.documents : []);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || aiCopy(isFrench, 'Impossible de charger les documents.', 'Unable to load documents.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cid, isFrench]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const search = async () => {
    if (!cid || !question.trim()) return;
    setSearching(true);
    try {
      const response = await queryAIRag(cid, { question: question.trim(), topK: 6 });
      setResult(response || null);
      setError('');
    } catch (searchError) {
      setError(searchError?.response?.data?.error || searchError?.message || aiCopy(isFrench, 'Recherche impossible.', 'Search failed.'));
    } finally {
      setSearching(false);
    }
  };

  const indexDocument = async () => {
    if (!cid || !docTitle.trim() || !docContent.trim()) return;
    setIndexing(true);
    try {
      await indexAIKnowledgeDocument(cid, {
        title: docTitle.trim(),
        sourceType: 'manual',
        content: docContent.trim(),
      });
      setDocTitle('');
      setDocContent('');
      setShowIndex(false);
      await load(true);
      setError('');
    } catch (indexError) {
      setError(indexError?.response?.data?.error || indexError?.message || aiCopy(isFrench, 'Indexation impossible.', 'Indexing failed.'));
    } finally {
      setIndexing(false);
    }
  };

  const confidencePercent = Math.round(Number(result?.confidence || 0) * 100);

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Recherche entreprise', 'Enterprise Search')}
      subtitle={aiCopy(isFrench, 'RAG sur vos réunions, documents et clients, avec sources internes citées.', 'RAG over your meetings, documents and customers, with cited internal sources.')}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      error={error}
    >
      <AINotice text={aiCopy(isFrench, 'Chaque réponse cite ses sources internes. En l’absence de fournisseur IA, la recherche par mots-clés prend le relais.', 'Every answer cites its internal sources. Without an AI provider, keyword search takes over.')} />
      <AICard>
        <AIInput
          value={question}
          onChangeText={setQuestion}
          placeholder={aiCopy(isFrench, 'Ex. : Quel est le montant du devis ACME ?', 'E.g. What is the ACME quote amount?')}
          multiline
        />
        <AIRow>
          <AIButton
            label={searching ? aiCopy(isFrench, 'Recherche…', 'Searching…') : aiCopy(isFrench, 'Rechercher', 'Search')}
            onPress={search}
            disabled={searching || !question.trim()}
          />
          <AIButton
            label={showIndex ? aiCopy(isFrench, 'Fermer', 'Close') : aiCopy(isFrench, 'Indexer un document', 'Index a document')}
            variant="ghost"
            onPress={() => setShowIndex((value) => !value)}
          />
        </AIRow>
      </AICard>

      {showIndex ? (
        <AICard>
          <AISectionTitle title={aiCopy(isFrench, 'Indexer un document', 'Index a document')} />
          <AIInput value={docTitle} onChangeText={setDocTitle} placeholder={aiCopy(isFrench, 'Titre du document', 'Document title')} />
          <AIInput
            value={docContent}
            onChangeText={setDocContent}
            placeholder={aiCopy(isFrench, 'Contenu à indexer', 'Content to index')}
            multiline
          />
          <AIButton
            label={indexing ? aiCopy(isFrench, 'Indexation…', 'Indexing…') : aiCopy(isFrench, 'Indexer', 'Index')}
            onPress={indexDocument}
            disabled={indexing || !docTitle.trim() || !docContent.trim()}
          />
        </AICard>
      ) : null}

      {result ? (
        <AICard>
          <AIRow style={styles.between}>
            <Text style={styles.cardTitle}>{aiCopy(isFrench, 'Réponse', 'Answer')}</Text>
            <AIBadge label={`${confidencePercent}%`} tone={confidencePercent >= 60 ? 'success' : 'warning'} />
          </AIRow>
          <AIParagraph>{result.answer}</AIParagraph>
          <AIRow>
            <AIBadge label={result.mode === 'hybrid' ? aiCopy(isFrench, 'Hybride', 'Hybrid') : aiCopy(isFrench, 'Mots-clés', 'Keyword fallback')} tone="neutral" />
            {result.fallbackUsed ? <AIBadge label={aiCopy(isFrench, 'Fallback actif', 'Fallback active')} tone="warning" /> : null}
          </AIRow>
          <AISectionTitle title={aiCopy(isFrench, 'Citations', 'Citations')} />
          {!result.sources?.length ? (
            <AIEmpty text={aiCopy(isFrench, 'Aucune source trouvée.', 'No source found.')} />
          ) : null}
          {(result.sources || []).map((source, index) => (
            <View key={`${source.documentId || index}-${index}`} style={styles.sourceBox}>
              <AIRow style={styles.between}>
                <Text style={styles.sourceTitle}>{source.citation || `[${index + 1}] ${source.title}`}</Text>
                <AIBadge label={String(source.sourceType || 'source')} tone="brand" />
              </AIRow>
              <AIParagraph muted>{source.excerpt || ''}</AIParagraph>
            </View>
          ))}
          {Array.isArray(result.recommendations) && result.recommendations.length ? (
            <>
              <AISectionTitle title={aiCopy(isFrench, 'Recommandations', 'Recommendations')} />
              {result.recommendations.map((item, index) => (
                <Text key={`rec-${index}`} style={styles.bullet}>• {item}</Text>
              ))}
            </>
          ) : null}
        </AICard>
      ) : null}

      <AISectionTitle title={aiCopy(isFrench, `Documents indexés (${documents.length})`, `Indexed documents (${documents.length})`)} />
      {!documents.length ? (
        <AIEmpty text={aiCopy(isFrench, 'Aucun document indexé. Indexez une réunion ou un document pour activer la recherche.', 'No indexed documents. Index a meeting or document to enable search.')} />
      ) : null}
      {documents.map((doc) => (
        <AICard key={doc._id || doc.sourceId || doc.title}>
          <AIRow style={styles.between}>
            <Text style={styles.cardTitle}>{doc.title}</Text>
            <AIBadge label={String(doc.sourceType || 'manual')} tone="neutral" />
          </AIRow>
          <Text style={styles.meta}>{doc.chunkCount || 0} {aiCopy(isFrench, 'extraits', 'chunks')} · {doc.sensitivity || 'internal'}</Text>
        </AICard>
      ))}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between', width: '100%' },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#1F1A24', flexShrink: 1 },
  sourceBox: { borderTopWidth: 1, borderTopColor: '#EEEAF2', paddingTop: 8, marginTop: 8, gap: 4 },
  sourceTitle: { fontSize: 13, fontWeight: '700', color: '#1F1A24', flexShrink: 1 },
  bullet: { fontSize: 13, lineHeight: 19, color: '#4B4453' },
  meta: { fontSize: 12, color: '#7A7284' },
});
