import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useLanguage } from '../context/LanguageContext';
import { askBusinessBrain } from '../services/api';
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

const SUGGESTIONS_FR = [
  'Que savons-nous sur ce client ?',
  'Résume toutes les réunions avec cette entreprise.',
  'Qui devait envoyer le devis ?',
  'Quelles décisions ont été prises en novembre ?',
  'Quels projets sont bloqués ?',
];

const SUGGESTIONS_EN = [
  'What do we know about this customer?',
  'Summarize all meetings with this company.',
  'Who was supposed to send the quote?',
  'What decisions were made in November?',
  'Which projects are blocked?',
];

export default function BusinessBrainScreen({ route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const ask = async (text) => {
    const prompt = String(text ?? question).trim();
    if (!prompt || !cid || loading) return;
    setLoading(true);
    setError('');
    setTurns((current) => [...current, { role: 'user', text: prompt }]);
    setQuestion('');
    try {
      const result = await askBusinessBrain(cid, prompt);
      setTurns((current) => [...current, { role: 'assistant', result }]);
    } catch (askError) {
      setError(askError?.response?.data?.error || askError?.message || aiCopy(isFrench, 'Le Business Brain n’a pas pu répondre.', 'Business Brain could not answer.'));
    } finally {
      setLoading(false);
    }
  };

  const suggestions = isFrench ? SUGGESTIONS_FR : SUGGESTIONS_EN;

  return (
    <AIScreenShell
      title="Business Brain"
      subtitle={aiCopy(isFrench, 'Interrogez la mémoire de l’entreprise en langage naturel.', 'Ask the company memory in natural language.')}
      isFrench={isFrench}
      error={error}
    >
      <AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Question', 'Question')}</AISectionTitle>
        <AIInput
          value={question}
          onChangeText={setQuestion}
          placeholder={aiCopy(isFrench, 'Ex. Que savons-nous sur ce client ?', 'E.g. What do we know about this customer?')}
          multiline
          editable={!loading}
        />
        <AIRow>
          <AIButton label={loading ? aiCopy(isFrench, 'Recherche…', 'Searching…') : aiCopy(isFrench, 'Demander', 'Ask')} onPress={() => ask()} disabled={loading || !question.trim() || !cid} />
          {turns.length ? <AIButton label={aiCopy(isFrench, 'Effacer', 'Clear')} variant="ghost" onPress={() => { setTurns([]); setError(''); }} /> : null}
        </AIRow>
        <View style={styles.suggestions}>
          {suggestions.map((item) => (
            <AIPill key={item} label={item} onPress={() => ask(item)} />
          ))}
        </View>
      </AICard>

      {turns.length === 0 ? (
        <AIEmpty text={aiCopy(isFrench, 'Posez une question sur un client, un projet, une décision ou une réunion.', 'Ask a question about a customer, project, decision or meeting.')} />
      ) : null}

      {turns.map((turn, index) => (
        <View key={index}>
          {turn.role === 'user' ? (
            <View style={styles.userBubble}>
              <Text style={styles.userText}>{turn.text}</Text>
            </View>
          ) : (
            <AICard>
              <AIRow style={styles.between}>
                <AIBadge label={aiCopy(isFrench, 'Réponse IA', 'AI answer')} tone="brand" />
                <AIBadge label={turn.result?.searchMode === 'semantic' ? aiCopy(isFrench, 'Recherche sémantique', 'Semantic search') : aiCopy(isFrench, 'Recherche par mots-clés', 'Keyword search')} tone={turn.result?.searchMode === 'semantic' ? 'success' : 'neutral'} />
              </AIRow>
              <AIParagraph>{turn.result?.answer || aiCopy(isFrench, 'Aucune réponse disponible.', 'No answer available.')}</AIParagraph>
              {turn.result?.completeness?.complete === false ? (
                <AINotice tone="warning" text={turn.result?.completeness?.note || aiCopy(isFrench, 'Réponse basée sur des informations incomplètes.', 'Answer based on incomplete information.')} />
              ) : null}
              {turn.result?.fallbackReason ? (
                <AINotice tone="info" text={`${aiCopy(isFrench, 'Mode de repli :', 'Fallback mode:')} ${turn.result.fallbackReason}`} />
              ) : null}
              <AINotice text={turn.result?.aiDisclosure || aiCopy(isFrench, 'Réponse construite à partir des données GoOn accessibles.', 'Answer built from accessible GoOn data.')} />
              {Array.isArray(turn.result?.sources) && turn.result.sources.length ? (
                <View style={styles.sources}>
                  <Text style={styles.sourcesTitle}>{aiCopy(isFrench, 'Sources', 'Sources')}</Text>
                  {turn.result.sources.map((source, sourceIndex) => (
                    <Text key={`${source.type}-${source.id || sourceIndex}`} style={styles.sourceText} numberOfLines={3}>
                      • [{source.type}] {source.title || source.excerpt || ''}
                    </Text>
                  ))}
                </View>
              ) : null}
            </AICard>
          )}
        </View>
      ))}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between', width: '100%' },
  suggestions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  userBubble: { alignSelf: 'flex-end', maxWidth: '90%', backgroundColor: MEETING_UI.brand, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9 },
  userText: { color: '#FFFFFF', fontSize: 14, lineHeight: 20 },
  sources: { gap: 4, marginTop: 6 },
  sourcesTitle: { color: MEETING_UI.text, fontSize: 12, fontWeight: '800' },
  sourceText: { color: MEETING_UI.muted, fontSize: 12, lineHeight: 17 },
});
