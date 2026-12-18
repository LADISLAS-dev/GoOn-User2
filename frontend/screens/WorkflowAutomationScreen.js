import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import {
  approveAIWorkflow,
  detectAIWorkflowAnomalies,
  getAIWorkflowSchedulerStatus,
  getAIWorkflows,
  scheduleAIWorkflow,
  triggerAIWorkflow,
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

const TRIGGER_LABELS = {
  'meeting.completed': { fr: 'Réunion terminée', en: 'Meeting completed' },
  'meeting.summary.ready': { fr: 'Résumé prêt', en: 'Summary ready' },
  'meeting.actions.generated': { fr: 'Actions générées', en: 'Actions generated' },
  'customer.created': { fr: 'Client créé', en: 'Customer created' },
  'invoice.pending': { fr: 'Facture en attente', en: 'Pending invoice' },
  'appointment.created': { fr: 'Rendez-vous créé', en: 'Appointment created' },
  'time.scheduled': { fr: 'Planifié (temps)', en: 'Time scheduled' },
  'condition.met': { fr: 'Condition métier', en: 'Business condition' },
  'anomaly.detected': { fr: 'Anomalie détectée', en: 'Anomaly detected' },
};

const INTERVALS = [
  { minutes: 60, fr: 'Chaque heure', en: 'Hourly' },
  { minutes: 1440, fr: 'Chaque jour', en: 'Daily' },
  { minutes: 10080, fr: 'Chaque semaine', en: 'Weekly' },
];

function triggerLabel(value, isFrench) {
  const entry = TRIGGER_LABELS[value];
  return entry ? (isFrench ? entry.fr : entry.en) : value;
}

function statusTone(status) {
  if (status === 'approved') return 'success';
  if (status === 'rejected') return 'danger';
  return 'warning';
}

export default function WorkflowAutomationScreen({ navigation, route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [workflows, setWorkflows] = useState([]);
  const [scheduler, setScheduler] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [error, setError] = useState('');
  const [anomalyNote, setAnomalyNote] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!cid) {
      setError(aiCopy(isFrench, 'Entreprise active introuvable.', 'Active company not found.'));
      setLoading(false);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const [workflowResult, schedulerResult] = await Promise.all([
        getAIWorkflows(cid),
        getAIWorkflowSchedulerStatus(cid).catch(() => null),
      ]);
      setWorkflows(Array.isArray(workflowResult?.workflows) ? workflowResult.workflows : []);
      setScheduler(schedulerResult || null);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || aiCopy(isFrench, 'Impossible de charger les workflows.', 'Unable to load workflows.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cid, isFrench]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const run = async (workflowId, task, fallbackKey) => {
    setBusyId(workflowId || fallbackKey);
    try {
      await task();
      await load(true);
      setError('');
    } catch (runError) {
      setError(runError?.response?.data?.error || runError?.message || aiCopy(isFrench, 'Action impossible.', 'Action failed.'));
    } finally {
      setBusyId('');
    }
  };

  const detectAnomalies = async () => {
    if (!cid) return;
    setBusyId('anomaly');
    try {
      const result = await detectAIWorkflowAnomalies(cid, {
        context: { overdueAmount: 1500, overdueDays: 15, hoursUntilAppointment: 2 },
      });
      const detected = result?.anomaly?.detected === true;
      setAnomalyNote(detected
        ? aiCopy(isFrench, `Anomalie détectée : ${result?.anomaly?.severity || 'medium'} · ${result?.triggered?.triggered || 0} workflow(s) déclenché(s).`, `Anomaly detected: ${result?.anomaly?.severity || 'medium'} · ${result?.triggered?.triggered || 0} workflow(s) triggered.`)
        : aiCopy(isFrench, 'Aucune anomalie détectée avec le scénario de contrôle.', 'No anomaly detected with the test scenario.'));
      await load(true);
      setError('');
    } catch (anomalyError) {
      setError(anomalyError?.response?.data?.error || anomalyError?.message || aiCopy(isFrench, 'Détection impossible.', 'Detection failed.'));
    } finally {
      setBusyId('');
    }
  };

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Workflows autonomes', 'Autonomous Workflows')}
      subtitle={aiCopy(isFrench, 'Déclencheurs temps, conditions métier et anomalies. GoOn propose, vous validez.', 'Time, business condition and anomaly triggers. GoOn suggests, you approve.')}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      error={error}
    >
      <AINotice text={aiCopy(isFrench, 'Aucune action externe (email, SMS, notification) n’est exécutée sans permission, consentement et validation humaine.', 'No external action (email, SMS, notification) runs without permission, consent and human validation.')} />
      <AIRow>
        <AIButton label={aiCopy(isFrench, 'Créer un workflow', 'Create a workflow')} onPress={() => navigation?.navigate('WorkflowBuilder', { companyId: cid })} />
        <AIButton label={aiCopy(isFrench, 'Automatisations', 'Automation Rules')} variant="ghost" onPress={() => navigation?.navigate('AutomationRules', { companyId: cid })} />
        <AIButton label={aiCopy(isFrench, 'Centre de validation', 'Approval Center')} variant="ghost" onPress={() => navigation?.navigate('ApprovalCenter', { companyId: cid })} />
      </AIRow>

      <AIRow>
        <AIStat label={aiCopy(isFrench, 'Workflows', 'Workflows')} value={workflows.length} tone="brand" />
        <AIStat label={aiCopy(isFrench, 'Échéance planifiée', 'Due now')} value={scheduler?.dueCount ?? 0} tone={(scheduler?.dueCount ?? 0) > 0 ? 'warning' : 'neutral'} />
        <AIStat label={aiCopy(isFrench, 'Prochains créneaux', 'Upcoming')} value={(workflows || []).filter((workflow) => workflow.isActive).length} helper={aiCopy(isFrench, 'Workflows actifs', 'Active workflows')} tone="success" />
      </AIRow>

      <AICard>
        <AISectionTitle title={aiCopy(isFrench, 'Intervalle de planification', 'Schedule interval')} />
        <AIRow>
          {INTERVALS.map((interval) => (
            <AIPill
              key={interval.minutes}
              label={isFrench ? interval.fr : interval.en}
              active={intervalMinutes === interval.minutes}
              onPress={() => setIntervalMinutes(interval.minutes)}
            />
          ))}
        </AIRow>
        <AIButton
          label={busyId === 'anomaly' ? aiCopy(isFrench, 'Détection…', 'Detecting…') : aiCopy(isFrench, 'Tester la détection d’anomalies', 'Test anomaly detection')}
          variant="ghost"
          onPress={detectAnomalies}
          disabled={busyId === 'anomaly'}
        />
        {anomalyNote ? <AIParagraph muted>{anomalyNote}</AIParagraph> : null}
      </AICard>

      <AISectionTitle title={aiCopy(isFrench, `Workflows (${workflows.length})`, `Workflows (${workflows.length})`)} />
      {!workflows.length ? (
        <AIEmpty text={aiCopy(isFrench, 'Aucun workflow. Créez-en un ou utilisez un modèle dans le constructeur.', 'No workflow. Create one or use a template in the builder.')} />
      ) : null}
      {workflows.map((workflow) => {
        const id = workflow._id;
        const busy = busyId === id;
        const steps = Array.isArray(workflow.steps) ? workflow.steps : [];
        const settings = workflow.settings && typeof workflow.settings === 'object' ? workflow.settings : {};
        return (
          <AICard key={id}>
            <AIRow style={styles.between}>
              <Text style={styles.cardTitle}>{workflow.name || id}</Text>
              <AIBadge label={String(workflow.approvalStatus || 'pending')} tone={statusTone(workflow.approvalStatus)} />
            </AIRow>
            <AIParagraph muted>{workflow.description || ''}</AIParagraph>
            <AIRow>
              <AIBadge label={triggerLabel(workflow.triggerEvent, isFrench)} tone="brand" />
              <AIBadge label={`${steps.length} ${aiCopy(isFrench, 'étape(s)', 'step(s)')}`} tone="neutral" />
              {workflow.enabled === true ? <AIBadge label={aiCopy(isFrench, 'Actif', 'Enabled')} tone="success" /> : <AIBadge label={aiCopy(isFrench, 'Inactif', 'Disabled')} tone="neutral" />}
            </AIRow>
            {settings.nextRunAt ? (
              <Text style={styles.meta}>{aiCopy(isFrench, 'Prochaine exécution', 'Next run')} : {new Date(settings.nextRunAt).toLocaleString()}</Text>
            ) : null}
            <AIRow>
              {workflow.approvalStatus !== 'approved' ? (
                <AIButton
                  label={busy ? '…' : aiCopy(isFrench, 'Approuver', 'Approve')}
                  onPress={() => run(id, () => approveAIWorkflow(cid, id))}
                  disabled={busy}
                />
              ) : null}
              <AIButton
                label={busy ? '…' : aiCopy(isFrench, 'Planifier', 'Schedule')}
                variant="ghost"
                onPress={() => run(id, () => scheduleAIWorkflow(cid, id, { schedule: { type: 'interval', everyMinutes: intervalMinutes } }))}
                disabled={busy}
              />
              <AIButton
                label={busy ? '…' : aiCopy(isFrench, 'Tester', 'Test trigger')}
                variant="ghost"
                onPress={() => run(id, () => triggerAIWorkflow(cid, id, { payload: { source: 'workflow_automation_screen' } }))}
                disabled={busy}
              />
            </AIRow>
          </AICard>
        );
      })}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between', width: '100%' },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#1F1A24', flexShrink: 1 },
  meta: { fontSize: 12, color: '#7A7284' },
});
