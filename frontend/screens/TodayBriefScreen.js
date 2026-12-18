import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { generateDailyBrief, getDailyBriefHistory, getTodayDailyBrief } from '../services/api';
import {
  AIButton,
  AIBadge,
  AICard,
  AIEmpty,
  AINotice,
  AIParagraph,
  AIRow,
  AIScreenShell,
  AISectionTitle,
  AIStat,
  MEETING_UI,
  aiCopy,
} from '../components/AIExperienceUI';

function BriefSection({ title, items, emptyText, renderItem }) {
  return (
    <AICard>
      <AISectionTitle>{title}</AISectionTitle>
      {Array.isArray(items) && items.length ? items.map((item, index) => (
        <Text key={index} style={styles.itemText}>• {renderItem ? renderItem(item) : String(item?.title || item?.name || item?.task || item?.label || item)}</Text>
      )) : <Text style={styles.mutedText}>{emptyText}</Text>}
    </AICard>
  );
}

export default function TodayBriefScreen({ route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [brief, setBrief] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [generating, setGenerating] = useState(false);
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
      const offset = -new Date().getTimezoneOffset();
      const today = await getTodayDailyBrief({ companyId: cid, timezoneOffsetMinutes: offset });
      setBrief(today?.brief || today || null);
      const past = await getDailyBriefHistory(cid, 14);
      setHistory(Array.isArray(past?.briefs) ? past.briefs : Array.isArray(past) ? past : []);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || aiCopy(isFrench, 'Impossible de charger le briefing.', 'Unable to load the brief.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cid, isFrench]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const regenerate = async () => {
    if (!cid) return;
    setGenerating(true);
    try {
      const result = await generateDailyBrief(cid, {
        force: true,
        timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
      });
      setBrief(result?.brief || result || null);
      setError('');
    } catch (genError) {
      setError(genError?.response?.data?.error || genError?.message || aiCopy(isFrench, 'Impossible de générer le briefing.', 'Unable to generate the brief.'));
    } finally {
      setGenerating(false);
    }
  };

  const sections = brief?.sections || {};
  const showHistorical = () => {
    const previous = history.find((item) => String(item._id || item.dateKey) !== String(brief?._id || brief?.dateKey));
    if (previous) setBrief(previous);
  };

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Briefing du jour', "Today's Brief")}
      subtitle={aiCopy(isFrench, 'Agenda, engagements, risques et recommandations réunis chaque matin.', 'Agenda, commitments, risks and recommendations gathered every morning.')}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      error={error}
    >
      <AIRow>
        <AIButton label={generating ? aiCopy(isFrench, 'Génération…', 'Generating…') : aiCopy(isFrench, 'Régénérer', 'Regenerate')} onPress={regenerate} disabled={generating || !cid} />
        {history.length > 0 ? <AIButton label={aiCopy(isFrench, 'Consulter l’historique', 'View history')} variant="ghost" onPress={showHistorical} /> : null}
      </AIRow>

      {brief ? (
        <>
          <AICard>
            <AIRow style={styles.between}>
              <Text style={styles.title}>{brief.dateKey || brief.date || aiCopy(isFrench, "Aujourd'hui", 'Today')}</Text>
              <AIBadge label={brief.status || 'ready'} tone={brief.status === 'partial' ? 'warning' : 'success'} />
            </AIRow>
            <AIParagraph>{brief.summary || aiCopy(isFrench, 'Briefing disponible.', 'Brief available.')}</AIParagraph>
            {brief.completeness?.complete === false ? (
              <AINotice tone="warning" text={brief.completeness?.note || aiCopy(isFrench, 'Briefing partiel : certaines données manquent.', 'Partial brief: some data is missing.')} />
            ) : null}
          </AICard>

          <AIRow>
            <AIStat label={aiCopy(isFrench, 'Score de productivité', 'Productivity score')} value={brief.productivityScore ?? 0} tone="brand" />
            <AIStat label={aiCopy(isFrench, 'Réunions', 'Meetings')} value={brief.metrics?.meetings ?? sections.meetings?.length ?? 0} tone="info" />
            <AIStat label={aiCopy(isFrench, 'Tâches critiques', 'Critical tasks')} value={brief.metrics?.criticalTasks ?? sections.criticalTasks?.length ?? 0} tone="warning" />
          </AIRow>

          <BriefSection title={aiCopy(isFrench, 'Agenda du jour', "Today's agenda")} items={sections.agenda} emptyText={aiCopy(isFrench, 'Aucun créneau aujourd’hui.', 'No slot today.')} renderItem={(item) => `${item.time || item.start || ''} ${item.title || item.label || ''}`.trim()} />
          <BriefSection title={aiCopy(isFrench, 'Réunions', 'Meetings')} items={sections.meetings} emptyText={aiCopy(isFrench, 'Aucune réunion prévue.', 'No meeting planned.')} />
          <BriefSection title={aiCopy(isFrench, 'Clients à contacter', 'Clients to contact')} items={sections.clientsToContact} emptyText={aiCopy(isFrench, 'Aucun client à relancer.', 'No client to contact.')} />
          <BriefSection title={aiCopy(isFrench, 'Tâches critiques', 'Critical tasks')} items={sections.criticalTasks} emptyText={aiCopy(isFrench, 'Aucune tâche critique.', 'No critical task.')} />
          <BriefSection title={aiCopy(isFrench, 'Suivis à effectuer', 'Follow-ups to do')} items={sections.followUps} emptyText={aiCopy(isFrench, 'Aucun suivi en attente.', 'No pending follow-up.')} />
          <BriefSection title={aiCopy(isFrench, 'Opportunités commerciales', 'Sales opportunities')} items={sections.opportunities} emptyText={aiCopy(isFrench, 'Aucune opportunité détectée.', 'No opportunity detected.')} />
          <BriefSection title={aiCopy(isFrench, 'Risques détectés', 'Detected risks')} items={sections.risks} emptyText={aiCopy(isFrench, 'Aucun risque détecté.', 'No risk detected.')} />
          <BriefSection title={aiCopy(isFrench, 'Documents utiles', 'Useful documents')} items={sections.usefulDocuments} emptyText={aiCopy(isFrench, 'Aucun document utile.', 'No useful document.')} />
          <BriefSection title={aiCopy(isFrench, 'Recommandations IA', 'AI recommendations')} items={sections.recommendations} emptyText={aiCopy(isFrench, 'Aucune recommandation.', 'No recommendation.')} />
          <AINotice text={aiCopy(isFrench, 'Suggestions indicatives générées à partir de vos données accessibles. Aucune action externe n’est déclenchée automatiquement.', 'Indicative suggestions generated from your accessible data. No external action runs automatically.')} />
        </>
      ) : !loading ? (
        <AIEmpty text={aiCopy(isFrench, 'Aucun briefing disponible.', 'No brief available.')} />
      ) : null}

      {history.length > 0 ? (
        <AICard>
          <AISectionTitle>{aiCopy(isFrench, 'Briefings précédents', 'Previous briefs')}</AISectionTitle>
          {history.slice(0, 7).map((item, index) => (
            <Text key={`${item.dateKey || index}`} style={styles.itemText}>• {item.dateKey || String(item.generatedAt || '').slice(0, 10)} — {item.summary || item.status || ''}</Text>
          ))}
        </AICard>
      ) : null}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between', width: '100%' },
  title: { color: MEETING_UI.text, fontSize: 15, fontWeight: '800' },
  itemText: { color: MEETING_UI.text, fontSize: 13, lineHeight: 20 },
  mutedText: { color: MEETING_UI.muted, fontSize: 13 },
});
