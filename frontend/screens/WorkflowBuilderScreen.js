import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import {
  approveAIWorkflow,
  createAIWorkflow,
  getAIWorkflows,
  updateAIWorkflow,
} from '../services/api';
import {
  AIBadge,
  AIButton,
  AICard,
  AIEmpty,
  AIInput,
  AINotice,
  AIParagraph,
  AIPill,
  AIRow,
  AIScreenShell,
  AISectionTitle,
  aiCopy,
} from '../components/AIExperienceUI';

const TRIGGERS = ['meeting.completed', 'customer.created', 'invoice.pending', 'appointment.created'];
const ACTIONS = ['generate_document', 'create_task', 'create_reminder', 'send_notification', 'send_email', 'send_sms'];

const TRIGGER_LABELS = {
  'meeting.completed': { fr: 'Réunion terminée', en: 'Meeting completed' },
  'customer.created': { fr: 'Client créé', en: 'Customer created' },
  'invoice.pending': { fr: 'Facture en attente', en: 'Pending invoice' },
  'appointment.created': { fr: 'Rendez-vous créé', en: 'Appointment created' },
};

const ACTION_LABELS = {
  generate_document: { fr: 'Générer un document', en: 'Generate document' },
  create_task: { fr: 'Créer une tâche', en: 'Create task' },
  create_reminder: { fr: 'Créer un rappel', en: 'Create reminder' },
  send_notification: { fr: 'Notification interne', en: 'Internal notification' },
  send_email: { fr: 'Préparer un email', en: 'Draft email' },
  send_sms: { fr: 'Préparer un SMS', en: 'Draft SMS' },
};

const emptyStep = () => ({ actionType: 'generate_document', title: '', message: '', to: '' });

function label(map, value, isFrench) {
  const entry = map[value];
  return entry ? (isFrench ? entry.fr : entry.en) : value;
}

function buildStepPayload(step) {
  const title = String(step.title || '').trim();
  const message = String(step.message || '').trim();
  if (step.actionType === 'create_task') {
    return { payload: { title: title || 'Tâche issue du workflow', description: message }, title: title || 'Créer une tâche' };
  }
  if (step.actionType === 'create_reminder') {
    return { payload: { title: title || 'Rappel', message: message || title || 'Rappel proposé par le workflow' }, title: title || 'Créer un rappel' };
  }
  if (step.actionType === 'send_notification') {
    return { payload: { title: title || 'Notification interne', message: message || title || 'Notification proposée par le workflow', channel: 'notification' }, title: title || 'Notification interne' };
  }
  if (step.actionType === 'send_email') {
    return {
      payload: { to: String(step.to || '').trim(), subject: title || 'Suivi GoOn AI', body: message || title || 'Bonjour,\n\nVoici le suivi demandé.\n\nCordialement,' },
      title: title || 'Préparer un email',
    };
  }
  if (step.actionType === 'send_sms') {
    return { payload: { to: String(step.to || '').trim(), body: message || title || 'Bonjour, voici le suivi de votre réunion.' }, title: title || 'Préparer un SMS' };
  }
  return {
    payload: { documentType: 'report', title: title || 'Document généré', source: 'workflow', data: { summary: message || title || 'Synthèse générée par le workflow.' } },
    title: title || 'Générer un document',
  };
}

export default function WorkflowBuilderScreen({ navigation, route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const providedWorkflow = route?.params?.workflow || null;
  const [workflows, setWorkflows] = useState([]);
  const [workflowId, setWorkflowId] = useState(providedWorkflow?._id || '');
  const [name, setName] = useState(providedWorkflow?.name || '');
  const [description, setDescription] = useState(providedWorkflow?.description || '');
  const [triggerEvent, setTriggerEvent] = useState(providedWorkflow?.triggerEvent || 'meeting.completed');
  const [steps, setSteps] = useState(
    Array.isArray(providedWorkflow?.steps) && providedWorkflow.steps.length
      ? providedWorkflow.steps.map((step) => ({
        actionType: step.actionType || 'create_task',
        title: step.title || step.payload?.title || step.payload?.subject || '',
        message: step.payload?.message || step.payload?.description || step.payload?.body || '',
        to: step.payload?.to || '',
      }))
      : [emptyStep()]
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!cid) {
      setLoading(false);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await getAIWorkflows(cid);
      setWorkflows(Array.isArray(result?.workflows) ? result.workflows : []);
    } catch (_) {
      // The builder remains usable even if the list cannot be loaded.
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cid]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const updateStep = (index, patch) => {
    setSteps((current) => current.map((step, position) => (position === index ? { ...step, ...patch } : step)));
  };

  const save = async () => {
    if (!cid) return;
    if (!String(name || '').trim()) {
      setError(aiCopy(isFrench, 'Le nom du workflow est obligatoire.', 'Workflow name is required.'));
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const builtSteps = steps.map((step) => {
        const built = buildStepPayload(step);
        return {
          actionType: step.actionType,
          title: built.title,
          payload: built.payload,
          requiresApproval: true,
        };
      });
      const body = {
        name: String(name).trim(),
        description: String(description || '').trim(),
        triggerEvent,
        steps: builtSteps,
      };
      const saved = workflowId
        ? await updateAIWorkflow(cid, workflowId, body)
        : await createAIWorkflow(cid, body);
      if (saved?._id) setWorkflowId(saved._id);
      setNotice(aiCopy(isFrench, 'Workflow enregistré. Il reste à approuver pour être actif.', 'Workflow saved. It must be approved to become active.'));
      await load(true);
    } catch (saveError) {
      setError(saveError?.response?.data?.error || saveError?.message || aiCopy(isFrench, 'Impossible d’enregistrer le workflow.', 'Unable to save workflow.'));
    } finally {
      setSaving(false);
    }
  };

  const approve = async (id) => {
    if (!id) return;
    setSaving(true);
    try {
      await approveAIWorkflow(cid, id);
      setNotice(aiCopy(isFrench, 'Workflow approuvé : il proposera désormais des actions à valider.', 'Workflow approved: it will now propose actions to validate.'));
      await load(true);
      setError('');
    } catch (approveError) {
      setError(approveError?.response?.data?.error || approveError?.message || aiCopy(isFrench, 'Approbation impossible.', 'Approval failed.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Workflow Builder', 'Workflow Builder')}
      subtitle={aiCopy(isFrench, 'SI un événement se produit, ALORS GoOn propose les actions adaptées.', 'IF an event happens, THEN GoOn suggests the right actions.')}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      error={error}
    >
      <AINotice text={aiCopy(isFrench, 'Les étapes créent uniquement des propositions d’actions. La validation humaine reste obligatoire.', 'Steps only create action proposals. Human validation remains mandatory.')} />
      {notice ? <AINotice tone="success" text={notice} /> : null}
      <AICard>
        <AISectionTitle title={aiCopy(isFrench, 'Événement déclencheur', 'Trigger event')} />
        <View style={styles.pills}>
          {TRIGGERS.map((value) => (
            <AIPill key={value} label={label(TRIGGER_LABELS, value, isFrench)} active={triggerEvent === value} onPress={() => setTriggerEvent(value)} />
          ))}
        </View>
        <AIInput value={name} onChangeText={setName} placeholder={aiCopy(isFrench, 'Nom du workflow', 'Workflow name')} />
        <AIInput value={description} onChangeText={setDescription} placeholder={aiCopy(isFrench, 'Description (optionnel)', 'Description (optional)')} multiline />
      </AICard>
      <AISectionTitle title={aiCopy(isFrench, 'Alors proposer', 'Then suggest')} />
      {steps.map((step, index) => (
        <AICard key={`step-${index}`}>
          <AIRow style={styles.between}>
            <AIBadge label={`${aiCopy(isFrench, 'Étape', 'Step')} ${index + 1}`} tone="brand" />
            {steps.length > 1 ? (
              <AIButton label={aiCopy(isFrench, 'Retirer', 'Remove')} variant="ghost" disabled={saving} onPress={() => setSteps((current) => current.filter((_, position) => position !== index))} />
            ) : null}
          </AIRow>
          <View style={styles.pills}>
            {ACTIONS.map((value) => (
              <AIPill key={value} label={label(ACTION_LABELS, value, isFrench)} active={step.actionType === value} onPress={() => updateStep(index, { actionType: value })} />
            ))}
          </View>
          <AIInput value={step.title} onChangeText={(value) => updateStep(index, { title: value })} placeholder={aiCopy(isFrench, 'Titre / objet', 'Title / subject')} />
          {step.actionType === 'send_email' || step.actionType === 'send_sms' ? (
            <AIInput value={step.to} onChangeText={(value) => updateStep(index, { to: value })} placeholder={step.actionType === 'send_email' ? 'client@exemple.fr' : '+33612345678'} />
          ) : null}
          <AIInput value={step.message} onChangeText={(value) => updateStep(index, { message: value })} placeholder={aiCopy(isFrench, 'Message / description / contenu', 'Message / description / content')} multiline />
        </AICard>
      ))}
      <AIRow>
        <AIButton label={aiCopy(isFrench, 'Ajouter une étape', 'Add step')} variant="ghost" disabled={saving || steps.length >= 12} onPress={() => setSteps((current) => [...current, emptyStep()])} />
        <AIButton label={aiCopy(isFrench, 'Enregistrer', 'Save')} disabled={saving} onPress={save} />
      </AIRow>
      {workflowId ? (
        <AIRow>
          <AIButton label={aiCopy(isFrench, 'Approuver ce workflow', 'Approve this workflow')} disabled={saving} onPress={() => approve(workflowId)} />
          <AIButton label={aiCopy(isFrench, 'Règles', 'Rules')} variant="ghost" onPress={() => navigation?.navigate('AutomationRules', { companyId: cid })} />
        </AIRow>
      ) : null}
      <AISectionTitle title={aiCopy(isFrench, 'Workflows existants', 'Existing workflows')} />
      {!workflows.length ? <AIEmpty text={aiCopy(isFrench, 'Aucun workflow enregistré pour le moment.', 'No workflow saved yet.')} /> : null}
      {workflows.map((workflow) => (
        <AICard key={workflow._id}>
          <AIRow style={styles.between}>
            <AIBadge label={label(TRIGGER_LABELS, workflow.triggerEvent, isFrench)} tone="brand" />
            <AIBadge
              label={workflow.enabled && workflow.approvalStatus === 'approved' ? aiCopy(isFrench, 'Actif', 'Active') : aiCopy(isFrench, 'À approuver', 'To approve')}
              tone={workflow.enabled && workflow.approvalStatus === 'approved' ? 'success' : 'warning'}
            />
          </AIRow>
          <Text style={styles.title}>{workflow.name}</Text>
          {workflow.description ? <AIParagraph muted>{workflow.description}</AIParagraph> : null}
          <AIRow>
            <AIButton
              label={aiCopy(isFrench, 'Ouvrir', 'Open')}
              variant="ghost"
              onPress={() => {
                setWorkflowId(workflow._id);
                setName(workflow.name || '');
                setDescription(workflow.description || '');
                setTriggerEvent(workflow.triggerEvent || 'meeting.completed');
                setSteps((Array.isArray(workflow.steps) && workflow.steps.length ? workflow.steps : [emptyStep()]).map((step) => ({
                  actionType: step.actionType || 'create_task',
                  title: step.title || step.payload?.title || step.payload?.subject || '',
                  message: step.payload?.message || step.payload?.description || step.payload?.body || '',
                  to: step.payload?.to || '',
                })));
              }}
            />
            {workflow.approvalStatus !== 'approved' || !workflow.enabled ? (
              <AIButton label={aiCopy(isFrench, 'Approuver', 'Approve')} disabled={saving} onPress={() => approve(workflow._id)} />
            ) : null}
          </AIRow>
        </AICard>
      ))}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 8 },
  between: { justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700', color: '#1C1C1E', marginTop: 8 },
});
