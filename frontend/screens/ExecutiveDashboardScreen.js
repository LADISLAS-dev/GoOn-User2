import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { getExecutiveAnalytics } from '../services/api';
import {
  AIBadge,
  AICard,
  AIEmpty,
  AINotice,
  AIPill,
  AIRow,
  AIScreenShell,
  AISectionTitle,
  AIStat,
  MEETING_UI,
  aiCopy,
} from '../components/AIExperienceUI';

const PERIODS = [
  { days: 7, fr: '7 jours', en: '7 days' },
  { days: 30, fr: '30 jours', en: '30 days' },
  { days: 90, fr: '90 jours', en: '90 days' },
];

export default function ExecutiveDashboardScreen({ route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [scope, setScope] = useState('company');
  const [periodDays, setPeriodDays] = useState(30);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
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
      const result = await getExecutiveAnalytics(cid, { scope, periodDays });
      setAnalytics(result || null);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || aiCopy(isFrench, 'Impossible de charger les analytics.', 'Unable to load analytics.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cid, scope, periodDays, isFrench]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const activity = analytics?.activity || {};
  const sales = analytics?.salesPerformance || {};
  const quality = analytics?.meetingQuality || {};
  const commitments = analytics?.commitments || {};
  const trends = analytics?.trends || [];

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Dashboard exécutif', 'Executive dashboard')}
      subtitle={aiCopy(isFrench, 'Activité, performance commerciale, qualité des réunions et engagements.', 'Activity, sales performance, meeting quality and commitments.')}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      error={error}
    >
      <AIRow>
        {(analytics?.availableScopes || ['user', 'team', 'company']).map((item) => (
          <AIPill
            key={item}
            label={item === 'user' ? aiCopy(isFrench, 'Moi', 'Me') : item === 'team' ? aiCopy(isFrench, 'Équipe', 'Team') : aiCopy(isFrench, 'Entreprise', 'Company')}
            active={scope === item}
            onPress={() => setScope(item)}
          />
        ))}
      </AIRow>
      <AIRow>
        {PERIODS.map((period) => (
          <AIPill key={period.days} label={isFrench ? period.fr : period.en} active={periodDays === period.days} onPress={() => setPeriodDays(period.days)} />
        ))}
      </AIRow>

      {analytics ? (
        <>
          <AICard>
            <AIRow style={styles.between}>
              <Text style={styles.cardTitle}>{aiCopy(isFrench, 'Période analysée', 'Analyzed period')}</Text>
              <AIBadge label={`${analytics.period?.days || periodDays} j`} tone="brand" />
            </AIRow>
            <Text style={styles.mutedText}>{String(analytics.period?.from || '').slice(0, 10)} → {String(analytics.period?.to || '').slice(0, 10)}</Text>
            {analytics.dataCompleteness?.complete === false || (analytics.dataCompleteness?.complete && analytics.activity?.meetingsTotal === 0 && analytics.activity?.tasksTotal === 0) ? (
              <AINotice tone="warning" text={analytics.dataCompleteness?.note || aiCopy(isFrench, 'Données insuffisantes sur la période.', 'Insufficient data for this period.')} />
            ) : null}
          </AICard>

          <AISectionTitle>{aiCopy(isFrench, 'Activité', 'Activity')}</AISectionTitle>
          <AIRow>
            <AIStat label={aiCopy(isFrench, 'Réunions', 'Meetings')} value={activity.meetingsTotal ?? 0} tone="info" />
            <AIStat label={aiCopy(isFrench, 'Réunions analysées', 'Meetings analyzed')} value={activity.meetingsAnalyzed ?? 0} tone="brand" />
            <AIStat label={aiCopy(isFrench, 'Tâches terminées', 'Tasks completed')} value={activity.tasksDone ?? 0} tone="success" />
            <AIStat label={aiCopy(isFrench, 'Tâches ouvertes', 'Open tasks')} value={activity.tasksOpen ?? 0} tone="warning" />
          </AIRow>
          <AICard>
            <Text style={styles.mutedText}>{aiCopy(isFrench, 'Heures de réunion :', 'Meeting hours:')} {activity.meetingHours ?? 0} · {aiCopy(isFrench, 'Décisions :', 'Decisions:')} {activity.decisions ?? 0} · {aiCopy(isFrench, 'Mémoires :', 'Memories:')} {activity.memoryCount ?? 0} · {aiCopy(isFrench, 'Clients actifs :', 'Active customers:')} {activity.activeCustomers ?? 0}</Text>
          </AICard>

          <AISectionTitle>{aiCopy(isFrench, 'Performance commerciale', 'Sales performance')}</AISectionTitle>
          <AIRow>
            <AIStat label={aiCopy(isFrench, 'Opportunités', 'Opportunities')} value={sales.opportunitiesDetected ?? 0} tone="success" />
            <AIStat label={aiCopy(isFrench, 'Réunions commerciales', 'Commercial meetings')} value={sales.commercialMeetings ?? 0} tone="info" />
            <AIStat label={aiCopy(isFrench, 'Clients prioritaires', 'Priority customers')} value={sales.priorityCustomers ?? 0} tone="brand" />
            <AIStat label={aiCopy(isFrench, 'Suivis ouverts', 'Open follow-ups')} value={sales.followUpsOpen ?? 0} tone="warning" />
          </AIRow>

          <AISectionTitle>{aiCopy(isFrench, 'Qualité des réunions', 'Meeting quality')}</AISectionTitle>
          <AIRow>
            <AIStat label={aiCopy(isFrench, 'Score moyen', 'Average score')} value={quality.averageMeetingScore ?? '—'} helper={`${quality.sampleSize ?? 0} ${aiCopy(isFrench, 'échantillon(s)', 'sample(s)')}`} tone="brand" />
            <AIStat label={aiCopy(isFrench, 'Confiance extraction', 'Extraction confidence')} value={quality.averageExtractionConfidence ?? '—'} tone="info" />
            <AIStat label={aiCopy(isFrench, 'Risques élevés', 'High risks')} value={quality.highRisks ?? 0} tone="danger" />
          </AIRow>
          <AICard><Text style={styles.mutedText}>{quality.participationInsight || ''}</Text></AICard>

          <AISectionTitle>{aiCopy(isFrench, 'Suivi des engagements', 'Commitments tracking')}</AISectionTitle>
          <AIRow>
            <AIStat label={aiCopy(isFrench, 'Actions', 'Actions')} value={commitments.actionsTotal ?? 0} tone="info" />
            <AIStat label={aiCopy(isFrench, 'Actions en retard', 'Overdue actions')} value={commitments.actionsOverdue ?? 0} tone="danger" />
            <AIStat label={aiCopy(isFrench, 'Taux actions', 'Actions rate')} value={commitments.actionsCompletionRate != null ? `${commitments.actionsCompletionRate}%` : '—'} tone="success" />
            <AIStat label={aiCopy(isFrench, 'Taux tâches', 'Tasks rate')} value={commitments.tasksCompletionRate != null ? `${commitments.tasksCompletionRate}%` : '—'} tone="brand" />
          </AIRow>

          <AISectionTitle>{aiCopy(isFrench, 'Tendances', 'Trends')}</AISectionTitle>
          {trends.length ? (
            <AICard>
              {trends.slice(-10).map((trend, index) => (
                <Text key={`${trend.date || index}`} style={styles.trendText}>
                  • {trend.date || trend.label || '—'} — {aiCopy(isFrench, 'réunions', 'meetings')} {trend.meetings ?? trend.sessions ?? 0} · {aiCopy(isFrench, 'tâches', 'tasks')} {trend.tasksDone ?? 0} · {aiCopy(isFrench, 'décisions', 'decisions')} {trend.decisions ?? 0}
                </Text>
              ))}
            </AICard>
          ) : <AIEmpty text={aiCopy(isFrench, 'Aucune tendance sur la période.', 'No trend for this period.')} />}

          <AISectionTitle>{aiCopy(isFrench, 'Explications et limites', 'Explanations and limits')}</AISectionTitle>
          {Object.entries(analytics.explanations || {}).map(([key, value]) => (
            <AICard key={key}>
              <Text style={styles.cardTitle}>{key}</Text>
              <Text style={styles.mutedText}>{value.definition}</Text>
              <Text style={styles.mutedText}>{aiCopy(isFrench, 'Calcul :', 'Calculation:')} {value.calculation}</Text>
              <Text style={styles.limitText}>{aiCopy(isFrench, 'Limite :', 'Limit:')} {value.limits}</Text>
            </AICard>
          ))}
          <AICard>
            {(analytics.limits || []).map((limit, index) => (
              <Text key={index} style={styles.limitText}>• {limit}</Text>
            ))}
            <AINotice text={analytics.disclaimer || aiCopy(isFrench, 'Indicateurs indicatifs à vérifier avant décision.', 'Indicative metrics to verify before deciding.')} />
          </AICard>
        </>
      ) : !loading ? (
        <AIEmpty text={aiCopy(isFrench, 'Aucune donnée analytique disponible.', 'No analytics data available.')} />
      ) : null}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between', width: '100%' },
  cardTitle: { color: MEETING_UI.text, fontSize: 14, fontWeight: '800', textTransform: 'capitalize' },
  mutedText: { color: MEETING_UI.muted, fontSize: 12, lineHeight: 18 },
  trendText: { color: MEETING_UI.text, fontSize: 12, lineHeight: 19 },
  limitText: { color: MEETING_UI.warning, fontSize: 12, lineHeight: 18 },
});
