import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import {
  approveAIWorkflow,
  createAIWorkflow,
  getAIWorkflows,
  rejectAIWorkflow,
} from '../services/api';
import {
  AIBadge,
  AIButton,
  AICard,
  AIEmpty,
  AINotice,
  AIParagraph,
  AIRow,
  AIScreenShell,
  AISectionTitle,
  aiCopy,
} from '../components/AIExperienceUI';

const TRIGGER_LABELS = {
  'meeting.completed': { fr: 'Réunion terminée', en: 'Meeting completed' },
  'customer.created': { fr: 'Client créé', en: 'Customer created' },
  'invoice.pending': { fr: 'Facture en attente', en: 'Pending invoice' },
  'appointment.created': { fr: 'Rendez-vous créé', en: 'Appointment created' },
  'meeting.summary.ready': { fr: 'Résumé prêt', en: 'Summary ready' },
  'meeting.actions.generated': { fr: 'Actions générées', en: 'Actions generated' },
  'meeting.crm.updated': { fr: 'CRM mis à jour', en: 'CRM updated' },
  'ai.followup.generated': { fr: 'Suivi généré', en: 'Follow-up generated' },
};

function triggerLabel(value, isFrench) {
  const entry = TRIGGER_LABELS[value];
  return entry ? (isFrench ? entry.fr : entry.en) : value;
}

function workflowStatus(workflow, isFrench) {
  if (workflow.enabled && workflow.approvalStatus === 'approved') return { label: aiCopy(isFrench, 'Actif', 'Active'), tone: 'success' };
  if (workflow.approvalStatus === 'rejected') return { label: aiCopy(isFrench, 'Refusé', 'Rejected'), tone: 'danger' };
  return { label: aiCopy(isFrench, 'À approuver', 'To approve'), tone: 'warning' };
}

export default function AutomationRulesScreen({ navigation, route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [workflows, setWorkflows] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!cid) {
      setError(aiCopy(isFrench, 'Entreprise active introuvable.', 'Active company not found.'));
      setLoading(false);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await getAIWorkflows(cid);
      setWorkflows(Array.isArray(result?.workflows) ? result.workflows : []);
      setTemplates(Array.isArray(result?.templates) ? result.templates : []);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || aiCopy(isFrench, 'Impossible de charger les automatisations IA.', 'Unable to load AI automations.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cid, isFrench]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const run = async (key, task) => {
    setBusyKey(key);
    try {
      await task();
      setError('');
      await load(true);
    } catch (runError) {
      setError(runError?.response?.data?.error || runError?.message || aiCopy(isFrench, 'Opération impossible sur ce workflow.', 'Workflow operation failed.'));
    } finally {
      setBusyKey('');
    }
  };

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Règles d’automatisation', 'Automation Rules')}
      subtitle={aiCopy(isFrench, 'Un événement déclenche des propositions d’actions, jamais des envois automatiques.', 'An event triggers action suggestions, never automatic sends.')}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      error={error}
    >
      <AINotice text={aiCopy(isFrench, 'Les workflows approuvés créent uniquement des actions à valider dans le centre de validation.', 'Approved workflows only create actions to validate in the Approval Center.')} />
      <AIRow>
        <AIButton label={aiCopy(isFrench, 'Créer un workflow', 'Create workflow')} onPress={() => navigation?.navigate('WorkflowBuilder', { companyId: cid })} />
        <AIButton label={aiCopy(isFrench, 'Centre de validation', 'Approval Center')} variant="ghost" onPress={() => navigation?.navigate('ApprovalCenter', { companyId: cid })} />
      </AIRow>
      <AISectionTitle title={aiCopy(isFrench, 'Vos workflows', 'Your workflows')} />
      {!workflows.length ? <AIEmpty text={aiCopy(isFrench, 'Aucun workflow configuré. Utilisez un modèle ci-dessous ou créez le vôtre.', 'No workflow configured. Use a template below or create your own.')} /> : null}
      {workflows.map((workflow) => {
        const badge = workflowStatus(workflow, isFrench);
        const busy = busyKey === workflow._id;
        return (
          <AICard key={workflow._id}>
            <AIRow style={styles.between}>
              <AIBadge label={triggerLabel(workflow.triggerEvent, isFrench)} tone="brand" />
              <AIBadge label={badge.label} tone={badge.tone} />
            </AIRow>
            <Text style={styles.title}>{workflow.name}</Text>
            {workflow.description ? <AIParagraph muted>{workflow.description}</AIParagraph> : null}
            <Text style={styles.meta}>
              {Array.isArray(workflow.steps) ? workflow.steps.length : 0} {aiCopy(isFrench, 'étape(s)', 'step(s)')} · {aiCopy(isFrench, 'propose uniquement', 'proposes only')}
            </Text>
            <AIRow>
              <AIButton label={aiCopy(isFrench, 'Modifier', 'Edit')} variant="ghost" disabled={busy} onPress={() => navigation?.navigate('WorkflowBuilder', { companyId: cid, workflow })} />
              {workflow.approvalStatus !== 'approved' || !workflow.enabled ? (
                <AIButton label={aiCopy(isFrench, 'Approuver', 'Approve')} disabled={busy} onPress={() => run(workflow._id, () => approveAIWorkflow(cid, workflow._id))} />
              ) : null}
              {workflow.approvalStatus !== 'rejected' ? (
                <AIButton label={aiCopy(isFrench, 'Refuser', 'Reject')} variant="ghost" disabled={busy} onPress={() => run(workflow._id, () => rejectAIWorkflow(cid, workflow._id))} />
              ) : null}
            </AIRow>
          </AICard>
        );
      })}
      <AISectionTitle title={aiCopy(isFrench, 'Modèles prêts à l’emploi', 'Ready-to-use templates')} />
      {templates.map((template) => {
        const key = `template:${template.triggerEvent}:${template.name}`;
        const busy = busyKey === key;
        return (
          <AICard key={key}>
            <AIRow style={styles.between}>
              <AIBadge label={triggerLabel(template.triggerEvent, isFrench)} tone="brand" />
              <AIBadge label={aiCopy(isFrench, 'Modèle', 'Template')} tone="neutral" />
            </AIRow>
            <Text style={styles.title}>{template.name}</Text>
            <AIParagraph muted>{template.description}</AIParagraph>
            <Text style={styles.meta}>
              {aiCopy(isFrench, 'Si', 'If')} {triggerLabel(template.triggerEvent, isFrench)} → {aiCopy(isFrench, 'alors proposer', 'then suggest')} {(template.steps || []).map((step) => step.actionType).join(', ')}
            </Text>
            <AIRow>
              <AIButton
                label={aiCopy(isFrench, 'Utiliser ce modèle', 'Use this template')}
                disabled={busy}
                onPress={() => run(key, () => createAIWorkflow(cid, {
                  name: template.name,
                  description: template.description,
                  triggerEvent: template.triggerEvent,
                  steps: template.steps,
                  source: 'template',
                }))}
              />
            </AIRow>
          </AICard>
        );
      })}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700', color: '#1C1C1E', marginTop: 8 },
  meta: { fontSize: 12, color: '#8E8E93', marginTop: 6 },
});
