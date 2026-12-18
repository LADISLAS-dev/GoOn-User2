import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import {
  evaluateAIQuality,
  getAIBusinessAnalytics,
  getAIQuality,
  processAILearning,
  submitAIFeedback,
} from '../services/api';
import {
  AIBadge,
  AIButton,
  AICard,
  AIEmpty,
  AINotice,
  AIParagraph,
  AIPill,
  AIRow,
  AIScreenShell,
  AISectionTitle,
  AIStat,
  aiCopy,
} from '../components/AIExperienceUI';

const PERIODS = [
  { days: 7, fr: '7 jours', en: '7 days' },
  { days: 30, fr: '30 jours', en: '30 days' },
  { days: 90, fr: '90 jours', en: '90 days' },
];

export default function AIAnalyticsScreen({ route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [periodDays, setPeriodDays] = useState(30);
  const [analytics, setAnalytics] = useState(null);
  const [quality, setQuality] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState('');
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
      const [analyticsResult, qualityResult] = await Promise.all([
        getAIBusinessAnalytics(cid, { periodDays }),
        getAIQuality(cid, { periodDays }).catch(() => null),
      ]);
      setAnalytics(analyticsResult || null);
      setQuality(qualityResult || null);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || aiCopy(isFrench, 'Impossible de charger les analyses IA.', 'Unable to load AI analytics.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cid, periodDays, isFrench]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const runQuality = async () => {
    if (!cid) return;
    setBusy('quality');
    try {
      await evaluateAIQuality(cid, { periodDays });
      await load(true);
    } catch (evaluateError) {
      setError(evaluateError?.response?.data?.error || evaluateError?.message || aiCopy(isFrench, 'Évaluation impossible.', 'Evaluation failed.'));
    } finally {
      setBusy('');
    }
  };

  const runLearning = async () => {
    if (!cid) return;
    setBusy('learning');
    try {
      await processAILearning(cid);
      await load(true);
    } catch (learningError) {
      setError(learningError?.response?.data?.error || learningError?.message || aiCopy(isFrench, 'Apprentissage impossible.', 'Learning failed.'));
    } finally {
      setBusy('');
    }
  };

  const sendQuickFeedback = async (verdict) => {
    if (!cid) return;
    setBusy(verdict);
    try {
      await submitAIFeedback(cid, { entityType: 'copilot', verdict, rating: verdict === 'helpful' ? 5 : 1 });
      await load(true);
    } catch (feedbackError) {
      setError(feedbackError?.response?.data?.error || feedbackError?.message || aiCopy(isFrench, 'Feedback impossible.', 'Feedback failed.'));
    } finally {
      setBusy('');
    }
  };

  const costs = analytics?.costs || {};
  const roi = analytics?.roi || {};
  const adoption = analytics?.adoption || {};
  const actions = analytics?.aiActions || {};
  const usage = analytics?.usage || {};
  const evaluation = quality?.evaluation || {};
  const insights = analytics?.insights || [];
  const features = Object.entries(usage.byFeature || {});

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Analyses IA & ROI', 'AI Analytics & ROI')}
      subtitle={aiCopy(isFrench, 'Temps gagné, actions IA, coûts, retour sur investissement, adoption et qualité.', 'Time saved, AI actions, costs, return on investment, adoption and quality.')}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      error={error}
    >
      <AINotice text={aiCopy(isFrench, 'Les montants et le ROI sont des estimations indicatives basées sur l’usage enregistré.', 'Amounts and ROI are indicative estimates based on recorded usage.')} />
      <AIRow>
        {PERIODS.map((period) => (
          <AIPill
            key={period.days}
            label={isFrench ? period.fr : period.en}
            active={periodDays === period.days}
            onPress={() => setPeriodDays(period.days)}
          />
        ))}
      </AIRow>

      <AIRow>
        <AIStat label={aiCopy(isFrench, 'Temps gagné', 'Time saved')} value={`${analytics?.timeSavedHours ?? 0} h`} helper={`${analytics?.timeSavedMinutes ?? 0} min`} tone="success" />
        <AIStat label={aiCopy(isFrench, 'Actions IA', 'AI actions')} value={actions.total ?? 0} helper={aiCopy(isFrench, `${actions.completed ?? 0} terminée(s)`, `${actions.completed ?? 0} completed`)} tone="brand" />
        <AIStat label={aiCopy(isFrench, 'Coût IA', 'AI cost')} value={`${costs.totalUsd ?? 0} $`} helper={aiCopy(isFrench, `Valeur estimée : ${costs.estimatedValueUsd ?? 0} $`, `Estimated value: ${costs.estimatedValueUsd ?? 0} $`)} tone="warning" />
        <AIStat label={aiCopy(isFrench, 'ROI net', 'Net ROI')} value={`${roi.netUsd ?? 0} $`} helper={roi.percent !== null && roi.percent !== undefined ? `${roi.percent}%` : aiCopy(isFrench, 'Coût nul', 'Zero cost')} tone={Number(roi.netUsd || 0) >= 0 ? 'success' : 'danger'} />
      </AIRow>

      <AIRow>
        <AIStat label={aiCopy(isFrench, 'Utilisateurs actifs', 'Active users')} value={adoption.activeUsers ?? 0} helper={aiCopy(isFrench, `Taux d’adoption : ${adoption.adoptionRate ?? 0}%`, `Adoption rate: ${adoption.adoptionRate ?? 0}%`)} tone="info" />
        <AIStat label={aiCopy(isFrench, 'Taux d’acceptation', 'Acceptance rate')} value={`${adoption.acceptanceRate ?? 0}%`} helper={aiCopy(isFrench, `${adoption.accepted ?? 0}/${adoption.proposed ?? 0}`, `${adoption.accepted ?? 0}/${adoption.proposed ?? 0}`)} tone="brand" />
        <AIStat label={aiCopy(isFrench, 'Taux d’erreur', 'Error rate')} value={`${analytics?.errorRate ?? 0}%`} tone={Number(analytics?.errorRate || 0) > 10 ? 'danger' : 'neutral'} />
      </AIRow>

      {features.length ? (
        <>
          <AISectionTitle title={aiCopy(isFrench, 'Usage par fonctionnalité', 'Usage by feature')} />
          {features.map(([feature, values]) => (
            <AICard key={feature}>
              <AIRow style={styles.between}>
                <Text style={styles.cardTitle}>{feature}</Text>
                <AIBadge label={`${values.requests || 0} ${aiCopy(isFrench, 'requêtes', 'requests')}`} tone="brand" />
              </AIRow>
              <Text style={styles.meta}>
                {aiCopy(isFrench, 'Temps gagné', 'Time saved')} : {values.timeSavedMinutes || 0} min · {aiCopy(isFrench, 'Coût', 'Cost')} : {Number(values.costUsd || 0).toFixed(4)} $
              </Text>
            </AICard>
          ))}
        </>
      ) : null}

      <AISectionTitle title={aiCopy(isFrench, 'Qualité & apprentissage', 'Quality & learning')} />
      <AICard>
        <AIRow style={styles.between}>
          <Text style={styles.cardTitle}>{aiCopy(isFrench, 'Score qualité IA', 'AI quality score')}</Text>
          <AIBadge label={`${evaluation.overallScore ?? 0} / 100 · ${evaluation.grade || '—'}`} tone={Number(evaluation.overallScore || 0) >= 70 ? 'success' : 'warning'} />
        </AIRow>
        <Text style={styles.meta}>
          {aiCopy(isFrench, 'Précision résumés', 'Summary precision')} : {evaluation.summaryPrecision ?? 0}% · {aiCopy(isFrench, 'Qualité actions', 'Action quality')} : {evaluation.actionQuality ?? 0}% · {aiCopy(isFrench, 'Corrections humaines', 'Human corrections')} : {evaluation.humanCorrectionRate ?? 0}%
        </Text>
        <AIRow>
          <AIButton label={busy === 'quality' ? '…' : aiCopy(isFrench, 'Évaluer', 'Evaluate')} onPress={runQuality} disabled={busy === 'quality'} />
          <AIButton label={busy === 'learning' ? '…' : aiCopy(isFrench, 'Apprendre des retours', 'Learn from feedback')} variant="ghost" onPress={runLearning} disabled={busy === 'learning'} />
        </AIRow>
        <AIRow>
          <AIButton label={aiCopy(isFrench, 'Utile', 'Helpful')} variant="ghost" onPress={() => sendQuickFeedback('helpful')} disabled={busy === 'helpful'} />
          <AIButton label={aiCopy(isFrench, 'Peu utile', 'Not helpful')} variant="ghost" onPress={() => sendQuickFeedback('not_helpful')} disabled={busy === 'not_helpful'} />
        </AIRow>
      </AICard>

      <AISectionTitle title={aiCopy(isFrench, `Insights (${insights.length})`, `Insights (${insights.length})`)} />
      {!insights.length ? (
        <AIEmpty text={aiCopy(isFrench, 'Aucun insight généré pour le moment.', 'No insight generated yet.')} />
      ) : null}
      {insights.slice(0, 8).map((insight, index) => (
        <AICard key={insight._id || `${insight.title}-${index}`}>
          <AIRow style={styles.between}>
            <Text style={styles.cardTitle}>{insight.title}</Text>
            <AIBadge label={String(insight.category || 'trend')} tone={insight.severity === 'critical' || insight.severity === 'high' ? 'danger' : 'brand'} />
          </AIRow>
          <AIParagraph muted>{insight.summary || ''}</AIParagraph>
        </AICard>
      ))}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between', width: '100%' },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#1F1A24', flexShrink: 1 },
  meta: { fontSize: 12, color: '#7A7284', lineHeight: 18 },
});
