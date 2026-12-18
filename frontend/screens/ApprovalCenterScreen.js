import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import {
  approveAIAction,
  executeAIAction,
  getApprovalCenter,
  getAIActionAnalytics,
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
  AIStat,
  aiCopy,
} from '../components/AIExperienceUI';

const LABELS = {
  send_email: { fr: 'Email client', en: 'Client email' },
  send_sms: { fr: 'SMS client', en: 'Client SMS' },
  create_task: { fr: 'Tâche', en: 'Task' },
  create_reminder: { fr: 'Rappel', en: 'Reminder' },
  schedule_appointment: { fr: 'Rendez-vous', en: 'Appointment' },
  update_crm: { fr: 'CRM', en: 'CRM' },
  generate_document: { fr: 'Document', en: 'Document' },
  send_notification: { fr: 'Notification', en: 'Notification' },
  prepare_meeting: { fr: 'Préparation', en: 'Preparation' },
};

const STATUS_TONES = {
  waiting_approval: 'warning',
  approved: 'brand',
  completed: 'success',
  failed: 'danger',
  cancelled: 'neutral',
  rolled_back: 'neutral',
};

function label(type, isFrench) {
  const entry = LABELS[type];
  return entry ? (isFrench ? entry.fr : entry.en) : type;
}

function statusLabel(status, isFrench) {
  const labels = {
    waiting_approval: { fr: 'À valider', en: 'To review' },
    approved: { fr: 'Approuvée', en: 'Approved' },
    executing: { fr: 'En cours', en: 'Executing' },
    completed: { fr: 'Terminée', en: 'Completed' },
    failed: { fr: 'Échouée', en: 'Failed' },
    cancelled: { fr: 'Refusée', en: 'Rejected' },
    rolled_back: { fr: 'Annulée', en: 'Rolled back' },
  };
  const item = labels[status];
  return item ? (isFrench ? item.fr : item.en) : status;
}

function preview(action) {
  const payload = action?.payload || {};
  if (payload.to) return `${payload.to}${payload.subject ? ` — ${payload.subject}` : ''}`;
  if (payload.title) return String(payload.title);
  if (payload.message) return String(payload.message);
  if (payload.startAt) return new Date(payload.startAt).toLocaleString();
  return '';
}

export default function ApprovalCenterScreen({ navigation, route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [pending, setPending] = useState([]);
  const [analytics, setAnalytics] = useState(null);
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
      const [center, stats] = await Promise.all([
        getApprovalCenter(cid),
        getAIActionAnalytics(cid, { periodDays: 30 }).catch(() => null),
      ]);
      setPending(Array.isArray(center?.pending) ? center.pending : []);
      setAnalytics(stats || null);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || aiCopy(isFrench, 'Impossible de charger le centre de validation.', 'Unable to load the approval center.'));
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
      setEditingId('');
      setError('');
      await load(true);
    } catch (runError) {
      setError(runError?.response?.data?.error || runError?.message || aiCopy(isFrench, 'Impossible de traiter cette action.', 'Unable to process this action.'));
    } finally {
      setBusyId('');
    }
  };

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Centre de validation', 'Approval Center')}
      subtitle={aiCopy(isFrench, 'GoOn recommande : validez, modifiez, refusez ou reportez chaque action.', 'GoOn recommends: approve, modify, reject or postpone each action.')}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      error={error}
    >
      <AINotice text={aiCopy(isFrench, 'Vous gardez toujours le contrôle : aucune action externe n’est envoyée et aucune donnée critique n’est modifiée sans votre accord.', 'You always keep control: no external action is sent and no critical data is changed without your approval.')} />
      {analytics ? (
        <View style={styles.statsGrid}>
          <AIStat label={aiCopy(isFrench, 'Proposées', 'Proposed')} value={analytics.proposed || 0} />
          <AIStat label={aiCopy(isFrench, 'Acceptées', 'Accepted')} value={analytics.accepted || 0} />
          <AIStat label={aiCopy(isFrench, 'Refusées', 'Rejected')} value={analytics.refused || 0} />
          <AIStat label={aiCopy(isFrench, 'Temps gagné', 'Time saved')} value={`${analytics.timeSavedMinutes || 0} min`} />
        </View>
      ) : null}
      <AISectionTitle title={aiCopy(isFrench, 'GoOn recommande :', 'GoOn recommends:')} />
      {!pending.length ? (
        <AIEmpty text={aiCopy(isFrench, 'Aucune recommandation en attente. Planifiez des actions depuis une réunion ou un client.', 'No pending recommendation. Plan actions from a meeting or a customer.')} />
      ) : null}
      {pending.map((action) => {
        const busy = busyId === action._id;
        const editing = editingId === action._id;
        return (
          <AICard key={action._id}>
            <AIRow style={styles.between}>
              <AIBadge label={label(action.actionType, isFrench)} tone="brand" />
              <AIBadge label={statusLabel(action.status, isFrench)} tone={STATUS_TONES[action.status] || 'neutral'} />
            </AIRow>
            <Text style={styles.title}>{action.title || label(action.actionType, isFrench)}</Text>
            {action.summary ? <AIParagraph muted>{action.summary}</AIParagraph> : null}
            {preview(action) ? <Text style={styles.preview}>{preview(action)}</Text> : null}
            <Text style={styles.meta}>
              {aiCopy(isFrench, 'Confiance', 'Confidence')} : {Math.round(Number(action.confidence || 0) * 100)}% · {action.source || 'GoOn AI'}
            </Text>
            {editing ? (
              <View style={styles.editBox}>
                <AIInput value={editTitle} onChangeText={setEditTitle} placeholder={aiCopy(isFrench, 'Titre', 'Title')} />
                <AIInput value={editSummary} onChangeText={setEditSummary} placeholder={aiCopy(isFrench, 'Résumé', 'Summary')} multiline />
                <AIRow>
                  <AIButton label={aiCopy(isFrench, 'Enregistrer', 'Save')} disabled={busy} onPress={() => run(action._id, () => modifyAIAction(cid, action._id, { title: editTitle, summary: editSummary }))} />
                  <AIButton label={aiCopy(isFrench, 'Fermer', 'Close')} variant="ghost" onPress={() => setEditingId('')} />
                </AIRow>
              </View>
            ) : (
              <>
                <AIRow>
                  <AIButton label={aiCopy(isFrench, 'Approuver', 'Approve')} disabled={busy} onPress={() => run(action._id, () => approveAIAction(cid, action._id))} />
                  <AIButton
                    label={aiCopy(isFrench, 'Modifier', 'Modify')}
                    variant="ghost"
                    disabled={busy}
                    onPress={() => { setEditingId(action._id); setEditTitle(action.title || ''); setEditSummary(action.summary || ''); }}
                  />
                </AIRow>
                <AIRow>
                  <AIButton label={aiCopy(isFrench, 'Refuser', 'Reject')} variant="ghost" disabled={busy} onPress={() => run(action._id, () => rejectAIAction(cid, action._id, { reason: 'Refusée depuis le centre de validation' }))} />
                  <AIButton
                    label={aiCopy(isFrench, 'Reporter', 'Postpone')}
                    variant="ghost"
                    disabled={busy}
                    onPress={() => run(action._id, () => postponeAIAction(cid, action._id, { until: new Date(Date.now() + 24 * 3600000).toISOString(), reason: 'Reportée d’un jour' }))}
                  />
                </AIRow>
                {action.status === 'completed' && action.rollbackAvailable ? (
                  <AIRow>
                    <AIButton label={aiCopy(isFrench, 'Annuler l’action', 'Rollback')} variant="danger" disabled={busy} onPress={() => run(action._id, () => rollbackAIAction(cid, action._id, { reason: 'Rollback depuis le centre de validation' }))} />
                  </AIRow>
                ) : null}
              </>
            )}
          </AICard>
        );
      })}
      <AIRow>
        <AIButton label={aiCopy(isFrench, 'Actions en attente', 'Pending Actions')} variant="ghost" onPress={() => navigation?.navigate('PendingActions', { companyId: cid })} />
        <AIButton label={aiCopy(isFrench, 'Historique', 'History')} variant="ghost" onPress={() => navigation?.navigate('ActionHistory', { companyId: cid })} />
      </AIRow>
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  between: { justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700', color: '#1C1C1E', marginTop: 8 },
  preview: { fontSize: 13, color: '#3A3A3C', marginTop: 6 },
  meta: { fontSize: 12, color: '#8E8E93', marginTop: 6 },
  editBox: { marginTop: 10, gap: 8 },
});
