import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import {
  approveAIAction,
  cancelAIAction,
  executeAIAction,
  getApprovalCenter,
  modifyAIAction,
  postponeAIAction,
  rejectAIAction,
  rollbackAIAction,
} from '../services/api';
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

const ACTION_LABELS = {
  send_email: { fr: 'Envoyer un email', en: 'Send email' },
  send_sms: { fr: 'Envoyer un SMS', en: 'Send SMS' },
  create_task: { fr: 'Créer une tâche', en: 'Create task' },
  create_reminder: { fr: 'Créer un rappel', en: 'Create reminder' },
  schedule_appointment: { fr: 'Planifier un rendez-vous', en: 'Schedule appointment' },
  update_crm: { fr: 'Mettre à jour le CRM', en: 'Update CRM' },
  generate_document: { fr: 'Générer un document', en: 'Generate document' },
  send_notification: { fr: 'Notification interne', en: 'Internal notification' },
  prepare_meeting: { fr: 'Préparer une réunion', en: 'Prepare meeting' },
};

function actionLabel(type, isFrench) {
  const entry = ACTION_LABELS[type];
  if (!entry) return type || 'Action';
  return isFrench ? entry.fr : entry.en;
}

function actionDetail(action) {
  const payload = action?.payload || {};
  if (payload.to) return `${payload.to}${payload.subject ? ` — ${payload.subject}` : ''}`;
  if (payload.title) return payload.title;
  if (payload.startAt) return new Date(payload.startAt).toLocaleString();
  return action?.summary || '';
}

export default function PendingActionsScreen({ navigation, route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [actions, setActions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [editingId, setEditingId] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editSummary, setEditSummary] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!cid) {
      setError(aiCopy(isFrench, 'Entreprise active introuvable.', 'Active company not found.'));
      setLoading(false);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await getApprovalCenter(cid);
      setActions(Array.isArray(result?.pending) ? result.pending : []);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || aiCopy(isFrench, 'Impossible de charger les actions en attente.', 'Unable to load pending actions.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cid, isFrench]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const run = async (actionId, task) => {
    setBusyId(actionId);
    try {
      await task();
      setError('');
      setEditingId('');
      await load(true);
    } catch (runError) {
      setError(runError?.response?.data?.error || runError?.message || aiCopy(isFrench, 'Action impossible.', 'Action failed.'));
    } finally {
      setBusyId('');
    }
  };

  const startEdit = (action) => {
    setEditingId(action._id);
    setEditTitle(action.title || '');
    setEditSummary(action.summary || '');
  };

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Actions en attente', 'Pending Actions')}
      subtitle={aiCopy(isFrench, 'GoOn propose, vous décidez. Chaque action reste sous votre contrôle.', 'GoOn suggests, you decide. Every action stays under your control.')}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      error={error}
    >
      <AINotice text={aiCopy(isFrench, 'Aucun email ou SMS externe n’est envoyé sans validation explicite.', 'No external email or SMS is sent without explicit validation.')} />
      <AIRow>
        <AIButton label={aiCopy(isFrench, 'Centre de validation', 'Approval Center')} onPress={() => navigation?.navigate('ApprovalCenter', { companyId: cid })} />
        <AIButton label={aiCopy(isFrench, 'Historique', 'History')} variant="ghost" onPress={() => navigation?.navigate('ActionHistory', { companyId: cid })} />
      </AIRow>
      <AISectionTitle title={aiCopy(isFrench, `En attente (${actions.length})`, `Pending (${actions.length})`)} />
      {!actions.length ? (
        <AIEmpty text={aiCopy(isFrench, 'Aucune action en attente. GoOn analysera vos réunions et clients pour proposer les prochaines étapes.', 'No pending actions. GoOn will analyze your meetings and customers to suggest next steps.')} />
      ) : null}
      {actions.map((action) => {
        const busy = busyId === action._id;
        const editing = editingId === action._id;
        return (
          <AICard key={action._id}>
            <AIRow style={styles.between}>
              <AIBadge label={actionLabel(action.actionType, isFrench)} tone="brand" />
              <AIBadge label={`${Math.round(Number(action.confidence || 0) * 100)}%`} tone="neutral" />
            </AIRow>
            <Text style={styles.title}>{action.title || actionLabel(action.actionType, isFrench)}</Text>
            {action.summary ? <AIParagraph muted>{action.summary}</AIParagraph> : null}
            {actionDetail(action) ? <Text style={styles.detail}>{actionDetail(action)}</Text> : null}
            {editing ? (
              <View style={styles.editBox}>
                <AIInput value={editTitle} onChangeText={setEditTitle} placeholder={aiCopy(isFrench, 'Titre de l’action', 'Action title')} />
                <AIInput value={editSummary} onChangeText={setEditSummary} placeholder={aiCopy(isFrench, 'Résumé', 'Summary')} multiline />
                <AIRow>
                  <AIButton
                    label={aiCopy(isFrench, 'Enregistrer', 'Save')}
                    disabled={busy}
                    onPress={() => run(action._id, () => modifyAIAction(cid, action._id, { title: editTitle, summary: editSummary }))}
                  />
                  <AIButton label={aiCopy(isFrench, 'Fermer', 'Close')} variant="ghost" onPress={() => setEditingId('')} />
                </AIRow>
              </View>
            ) : (
              <>
                <AIRow>
                  <AIButton label={aiCopy(isFrench, 'Approuver', 'Approve')} disabled={busy} onPress={() => run(action._id, () => approveAIAction(cid, action._id))} />
                  <AIButton label={aiCopy(isFrench, 'Modifier', 'Modify')} variant="ghost" disabled={busy} onPress={() => startEdit(action)} />
                </AIRow>
                <AIRow>
                  <AIButton label={aiCopy(isFrench, 'Refuser', 'Reject')} variant="ghost" disabled={busy} onPress={() => run(action._id, () => rejectAIAction(cid, action._id, { reason: 'Refusée depuis Actions en attente' }))} />
                  <AIButton
                    label={aiCopy(isFrench, 'Reporter', 'Postpone')}
                    variant="ghost"
                    disabled={busy}
                    onPress={() => run(action._id, () => postponeAIAction(cid, action._id, { until: new Date(Date.now() + 24 * 3600000).toISOString(), reason: 'Reportée d’un jour' }))}
                  />
                </AIRow>
                <AIRow>
                  <AIButton label={aiCopy(isFrench, 'Exécuter maintenant', 'Execute now')} variant="ghost" disabled={busy || action.status !== 'approved'} onPress={() => run(action._id, () => executeAIAction(cid, action._id))} />
                  <AIButton label={aiCopy(isFrench, 'Annuler', 'Cancel')} variant="danger" disabled={busy} onPress={() => run(action._id, () => cancelAIAction(cid, action._id, { reason: 'Annulée par l’utilisateur' }))} />
                </AIRow>
              </>
            )}
          </AICard>
        );
      })}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700', color: '#1C1C1E', marginTop: 8 },
  detail: { fontSize: 13, color: '#6B6B70', marginTop: 6 },
  editBox: { marginTop: 10, gap: 8 },
});
