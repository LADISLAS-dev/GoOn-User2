import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { askBusinessBrain, getAIBusinessAnalyticsOverview } from '../services/api';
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

export default function AIBusinessBrainScreen({ navigation, route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [asking, setAsking] = useState(false);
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
      const result = await getAIBusinessAnalyticsOverview(cid, { periodDays: 30 });
      setOverview(result || null);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || aiCopy(isFrench, 'Impossible de charger le Business Brain.', 'Unable to load the Business Brain.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cid, isFrench]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const ask = async () => {
    if (!cid || !question.trim()) return;
    setAsking(true);
    try {
      const result = await askBusinessBrain(cid, question.trim());
      setAnswer(result || null);
      setError('');
    } catch (askError) {
      setError(askError?.response?.data?.error || askError?.message || aiCopy(isFrench, 'Impossible de répondre à la question.', 'Unable to answer the question.'));
    } finally {
      setAsking(false);
    }
  };

  const brief = overview?.brief || null;
  const insights = overview?.analytics?.insights || [];

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Business Brain 2.0', 'Business Brain 2.0')}
      subtitle={aiCopy(isFrench, 'Interrogez votre entreprise et retrouvez les signaux clés du jour.', 'Ask your company and get today’s key signals.')}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      error={error}
    >
      <AINotice text={aiCopy(isFrench, 'Les réponses proviennent de vos données internes. Aucune action externe n’est déclenchée sans validation.', 'Answers come from your internal data. No external action runs without validation.')} />
      <AIRow>
        <AIButton label={aiCopy(isFrench, 'Copilot exécutif', 'Executive Copilot')} onPress={() => navigation?.navigate('ExecutiveCopilot', { companyId: cid })} />
        <AIButton label={aiCopy(isFrench, 'Recherche entreprise', 'Enterprise Search')} variant="ghost" onPress={() => navigation?.navigate('EnterpriseSearch', { companyId: cid })} />
        <AIButton label={aiCopy(isFrench, 'Graphe mémoire', 'Memory Graph')} variant="ghost" onPress={() => navigation?.navigate('MemoryGraph', { companyId: cid })} />
      </AIRow>

      <AICard>
        <AISectionTitle title={aiCopy(isFrench, 'Poser une question', 'Ask a question')} />
        <AIInput
          value={question}
          onChangeText={setQuestion}
          placeholder={aiCopy(isFrench, 'Ex. : Quels sont les risques clients cette semaine ?', 'E.g. What are the customer risks this week?')}
          multiline
        />
        <AIButton
          label={asking ? aiCopy(isFrench, 'Analyse en cours…', 'Analyzing…') : aiCopy(isFrench, 'Interroger le Brain', 'Ask the Brain')}
          onPress={ask}
          disabled={asking || !question.trim()}
        />
      </AICard>

      {answer ? (
        <AICard>
          <AIRow style={styles.between}>
            <Text style={styles.cardTitle}>{aiCopy(isFrench, 'Réponse', 'Answer')}</Text>
            {answer.intent ? <AIBadge label={String(answer.intent)} tone="brand" /> : null}
          </AIRow>
          <AIParagraph>{answer.answer || answer.message || aiCopy(isFrench, 'Aucune réponse disponible.', 'No answer available.')}</AIParagraph>
          {Array.isArray(answer.sources) && answer.sources.length ? (
            <>
              <AISectionTitle title={aiCopy(isFrench, 'Sources', 'Sources')} />
              {answer.sources.slice(0, 5).map((source, index) => (
                <View key={`${source.id || source.title || index}-${index}`} style={styles.sourceRow}>
                  <AIBadge label={String(source.type || 'source')} tone="neutral" />
                  <Text style={styles.sourceText} numberOfLines={2}>{source.title || source.excerpt || ''}</Text>
                </View>
              ))}
            </>
          ) : null}
        </AICard>
      ) : null}

      {brief ? (
        <AICard>
          <AIRow style={styles.between}>
            <Text style={styles.cardTitle}>{brief.title || aiCopy(isFrench, 'Brief du jour', 'Daily brief')}</Text>
            <AIBadge label={aiCopy(isFrench, 'CEO Brief', 'CEO Brief')} tone="brand" />
          </AIRow>
          <AIParagraph muted>{brief.headline || ''}</AIParagraph>
          {(brief.recommendations || []).slice(0, 4).map((item, index) => (
            <Text key={`rec-${index}`} style={styles.bullet}>• {item}</Text>
          ))}
          <AIButton label={aiCopy(isFrench, 'Ouvrir le Copilot exécutif', 'Open Executive Copilot')} variant="ghost" onPress={() => navigation?.navigate('ExecutiveCopilot', { companyId: cid })} />
        </AICard>
      ) : null}

      <AISectionTitle title={aiCopy(isFrench, 'Insights récents', 'Recent insights')} />
      {!insights.length ? (
        <AIEmpty text={aiCopy(isFrench, 'Aucun insight pour le moment.', 'No insights yet.')} />
      ) : null}
      {insights.slice(0, 6).map((insight, index) => (
        <AICard key={insight._id || `${insight.title}-${index}`}>
          <AIRow style={styles.between}>
            <Text style={styles.cardTitle}>{insight.title}</Text>
            <AIBadge label={String(insight.category || 'trend')} tone={insight.severity === 'critical' || insight.severity === 'high' ? 'danger' : 'brand'} />
          </AIRow>
          <AIParagraph muted>{insight.summary || ''}</AIParagraph>
          {insight.recommendation ? <AIParagraph>{insight.recommendation}</AIParagraph> : null}
        </AICard>
      ))}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between', width: '100%' },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#1F1A24', flexShrink: 1 },
  sourceRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  sourceText: { flex: 1, fontSize: 12, color: '#4B4453' },
  bullet: { fontSize: 13, lineHeight: 19, color: '#4B4453' },
});
