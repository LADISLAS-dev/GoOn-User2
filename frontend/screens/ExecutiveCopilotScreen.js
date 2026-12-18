import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { getAIExecutiveCopilot } from '../services/api';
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

function sectionList(items, emptyText, render) {
  if (!Array.isArray(items) || !items.length) return <AIEmpty text={emptyText} />;
  return items.map((item, index) => render(item, index));
}

export default function ExecutiveCopilotScreen({ navigation, route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [periodDays, setPeriodDays] = useState(30);
  const [copilot, setCopilot] = useState(null);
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
      const result = await getAIExecutiveCopilot(cid, { periodDays });
      setCopilot(result || null);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || aiCopy(isFrench, 'Impossible de charger le copilot exécutif.', 'Unable to load the executive copilot.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cid, periodDays, isFrench]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const sections = copilot?.sections || {};
  const brief = copilot?.dailyCeoBrief || null;
  const revenue = sections.revenue || {};
  const clients = sections.importantClients || {};
  const opportunities = sections.opportunities || [];
  const problems = sections.problems || [];
  const risks = sections.risks || [];
  const urgentActions = sections.urgentActions || [];

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Copilot exécutif', 'Executive Copilot')}
      subtitle={aiCopy(isFrench, 'Daily CEO Brief : revenus, clients importants, problèmes, opportunités, actions urgentes et risques.', 'Daily CEO Brief: revenue, key clients, problems, opportunities, urgent actions and risks.')}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      error={error}
    >
      <AINotice text={aiCopy(isFrench, 'Synthèse basée sur vos données internes. Toute action proposée reste soumise à validation humaine.', 'Summary based on your internal data. Any proposed action still needs human validation.')} />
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
        <AIButton label={aiCopy(isFrench, 'Centre de validation', 'Approval Center')} onPress={() => navigation?.navigate('ApprovalCenter', { companyId: cid })} />
        <AIButton label={aiCopy(isFrench, 'Analyses IA', 'AI Analytics')} variant="ghost" onPress={() => navigation?.navigate('AIAnalytics', { companyId: cid })} />
      </AIRow>

      {brief ? (
        <AICard>
          <AIRow style={styles.between}>
            <Text style={styles.cardTitle}>{brief.title || 'Daily CEO Brief'}</Text>
            <AIBadge label={aiCopy(isFrench, 'Brief CEO', 'CEO Brief')} tone="brand" />
          </AIRow>
          <AIParagraph muted>{brief.headline || ''}</AIParagraph>
          {(brief.recommendations || []).map((item, index) => (
            <Text key={`rec-${index}`} style={styles.bullet}>• {item}</Text>
          ))}
        </AICard>
      ) : null}

      <AIRow>
        <AIStat
          label={aiCopy(isFrench, 'Encaissé', 'Collected')}
          value={`${revenue.collected ?? 0} ${revenue.currency || ''}`}
          helper={aiCopy(isFrench, `Facturé : ${revenue.invoiced ?? 0}`, `Invoiced: ${revenue.invoiced ?? 0}`)}
          tone="success"
        />
        <AIStat
          label={aiCopy(isFrench, 'Impayés échus', 'Overdue')}
          value={`${revenue.overdue ?? 0} ${revenue.currency || ''}`}
          helper={aiCopy(isFrench, `${(revenue.overdueInvoices || []).length} facture(s)`, `${(revenue.overdueInvoices || []).length} invoice(s)`)}
          tone={Number(revenue.overdue || 0) > 0 ? 'danger' : 'neutral'}
        />
        <AIStat
          label={aiCopy(isFrench, 'Actions urgentes', 'Urgent actions')}
          value={urgentActions.length}
          helper={aiCopy(isFrench, 'À valider', 'To review')}
          tone={urgentActions.length ? 'warning' : 'neutral'}
        />
      </AIRow>

      <AISectionTitle title={aiCopy(isFrench, `Clients importants (${clients.count ?? 0})`, `Key clients (${clients.count ?? 0})`)} />
      {sectionList(clients.clients, aiCopy(isFrench, 'Aucun client enregistré.', 'No customers recorded.'), (client) => (
        <AICard key={client.customerId || client.name}>
          <AIRow style={styles.between}>
            <Text style={styles.cardTitle}>{client.name}</Text>
            <AIBadge label={client.isFavorite ? aiCopy(isFrench, 'Favori', 'Favorite') : client.status} tone={client.isFavorite ? 'brand' : 'neutral'} />
          </AIRow>
        </AICard>
      ))}

      <AISectionTitle title={aiCopy(isFrench, `Problèmes (${problems.length})`, `Problems (${problems.length})`)} />
      {sectionList(problems, aiCopy(isFrench, 'Aucun problème détecté.', 'No problem detected.'), (problem, index) => (
        <AICard key={problem.id || `problem-${index}`}>
          <AIRow style={styles.between}>
            <Text style={styles.cardTitle}>{problem.title}</Text>
            <AIBadge label={String(problem.severity || 'medium')} tone={problem.severity === 'high' ? 'danger' : 'warning'} />
          </AIRow>
          <AIParagraph muted>{problem.detail || ''}</AIParagraph>
        </AICard>
      ))}

      <AISectionTitle title={aiCopy(isFrench, `Opportunités (${opportunities.length})`, `Opportunities (${opportunities.length})`)} />
      {sectionList(opportunities, aiCopy(isFrench, 'Aucune opportunité détectée.', 'No opportunity detected.'), (item, index) => (
        <AICard key={item.id || `opp-${index}`}>
          <AIRow style={styles.between}>
            <Text style={styles.cardTitle}>{item.title}</Text>
            <AIBadge label={String(item.type || 'opportunity')} tone="success" />
          </AIRow>
          <AIParagraph muted>{item.detail || ''}</AIParagraph>
        </AICard>
      ))}

      <AISectionTitle title={aiCopy(isFrench, `Actions urgentes (${urgentActions.length})`, `Urgent actions (${urgentActions.length})`)} />
      {sectionList(urgentActions, aiCopy(isFrench, 'Aucune action en attente.', 'No pending action.'), (action) => (
        <AICard key={action.actionId || action.title}>
          <AIRow style={styles.between}>
            <Text style={styles.cardTitle}>{action.title}</Text>
            <AIBadge label={`${Math.round(Number(action.confidence || 0) * 100)}%`} tone="warning" />
          </AIRow>
          <AIParagraph muted>{action.summary || ''}</AIParagraph>
          <AIButton label={aiCopy(isFrench, 'Ouvrir le centre de validation', 'Open Approval Center')} variant="ghost" onPress={() => navigation?.navigate('ApprovalCenter', { companyId: cid })} />
        </AICard>
      ))}

      <AISectionTitle title={aiCopy(isFrench, `Risques (${risks.length})`, `Risks (${risks.length})`)} />
      {sectionList(risks, aiCopy(isFrench, 'Aucun risque détecté.', 'No risk detected.'), (risk, index) => (
        <AICard key={risk.id || `risk-${index}`}>
          <AIRow style={styles.between}>
            <Text style={styles.cardTitle}>{risk.title}</Text>
            <AIBadge label={String(risk.severity || 'medium')} tone={risk.severity === 'critical' || risk.severity === 'high' ? 'danger' : 'warning'} />
          </AIRow>
          <AIParagraph muted>{risk.detail || ''}</AIParagraph>
        </AICard>
      ))}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between', width: '100%' },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#1F1A24', flexShrink: 1 },
  bullet: { fontSize: 13, lineHeight: 19, color: '#4B4453' },
});
