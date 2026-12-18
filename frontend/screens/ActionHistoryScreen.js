import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { getAIActionAnalytics, getAIActionHistory, rollbackAIAction } from '../services/api';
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

const FILTERS = ['', 'waiting_approval', 'approved', 'completed', 'failed', 'cancelled', 'rolled_back'];
const LABELS = {
  send_email: { fr: 'Email', en: 'Email' },
  send_sms: { fr: 'SMS', en: 'SMS' },
  create_task: { fr: 'Tâche', en: 'Task' },
  create_reminder: { fr: 'Rappel', en: 'Reminder' },
  schedule_appointment: { fr: 'Rendez-vous', en: 'Appointment' },
  update_crm: { fr: 'CRM', en: 'CRM' },
  generate_document: { fr: 'Document', en: 'Document' },
  send_notification: { fr: 'Notification', en: 'Notification' },
  prepare_meeting: { fr: 'Préparation', en: 'Preparation' },
};

function typeLabel(type, isFrench) {
  const item = LABELS[type];
  return item ? (isFrench ? item.fr : item.en) : type;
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

function filterLabel(value, isFrench) {
  if (!value) return aiCopy(isFrench, 'Toutes', 'All');
  return statusLabel(value, isFrench);
}

function tone(status) {
  if (status === 'completed') return 'success';
  if (status === 'failed') return 'danger';
  if (status === 'waiting_approval') return 'warning';
  if (status === 'approved' || status === 'executing') return 'brand';
  return 'neutral';
}

export default function ActionHistoryScreen({ navigation, route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [status, setStatus] = useState('');
  const [actions, setActions] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async (nextStatus = status, silent = false) => {
    if (!cid) {
      setError(aiCopy(isFrench, 'Entreprise active introuvable.', 'Active company not found.'));
      setLoading(false);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const [historyResult, stats] = await Promise.all([
        getAIActionHistory(cid, { status: nextStatus || undefined, limit: 100 }),
        getAIActionAnalytics(cid, { periodDays: 30 }).catch(() => null),
      ]);
      setActions(Array.isArray(historyResult?.actions) ? historyResult.actions : []);
      setAnalytics(stats || null);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || aiCopy(isFrench, 'Impossible de charger l’historique des actions.', 'Unable to load action history.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cid, isFrench, status]);

  useFocusEffect(useCallback(() => { load(status); }, [load, status]));

  const changeFilter = (value) => {
    setStatus(value);
    load(value, true);
  };

  const rollback = async (actionId) => {
    setBusyId(actionId);
    try {
      await rollbackAIAction(cid, actionId, { reason: 'Rollback depuis l’historique' });
      await load(status, true);
      setError('');
    } catch (rollbackError) {
      setError(rollbackError?.response?.data?.error || rollbackError?.message || aiCopy(isFrench, 'Rollback impossible.', 'Rollback failed.'));
    } finally {
      setBusyId('');
    }
  };

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Historique des actions', 'Action History')}
      subtitle={aiCopy(isFrench, 'Toutes les actions IA sont tracées, auditables et annulables quand cela est possible.', 'Every AI action is tracked, auditable and reversible when possible.')}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(status, true)}
      error={error}
    >
      {analytics ? (
        <View style={styles.statsGrid}>
          <AIStat label={aiCopy(isFrench, 'Proposées', 'Proposed')} value={analytics.proposed || 0} />
          <AIStat label={aiCopy(isFrench, 'Acceptées', 'Accepted')} value={analytics.accepted || 0} />
          <AIStat label={aiCopy(isFrench, 'Refusées', 'Rejected')} value={analytics.refused || 0} />
          <AIStat label={aiCopy(isFrench, 'Temps gagné', 'Time saved')} value={`${analytics.timeSavedMinutes || 0} min`} />
          <AIStat label={aiCopy(isFrench, 'Erreurs', 'Errors')} value={analytics.errors || 0} />
          <AIStat label={aiCopy(isFrench, 'Coût IA', 'AI cost')} value={`$${Number(analytics.aiCostUsd || 0).toFixed(3)}`} />
        </View>
      ) : null}
      <AINotice text={aiCopy(isFrench, 'Le temps économisé est une estimation par type d’action. Les coûts IA proviennent des métadonnées disponibles.', 'Time saved is an estimate per action type. AI costs come from available metadata.')} />
      <View style={styles.filters}>
        {FILTERS.map((value) => (
          <AIPill key={value || 'all'} label={filterLabel(value, isFrench)} active={status === value} onPress={() => changeFilter(value)} />
        ))}
      </View>
      <AISectionTitle title={aiCopy(isFrench, `Actions (${actions.length})`, `Actions (${actions.length})`)} />
      {!actions.length ? <AIEmpty text={aiCopy(isFrench, 'Aucune action sur cette période.', 'No action in this period.')} /> : null}
      {actions.map((action) => {
        const busy = busyId === action._id;
        return (
          <AICard key={action._id}>
            <AIRow style={styles.between}>
              <AIBadge label={typeLabel(action.actionType, isFrench)} tone="brand" />
              <AIBadge label={statusLabel(action.status, isFrench)} tone={tone(action.status)} />
            </AIRow>
            <Text style={styles.title}>{action.title || typeLabel(action.actionType, isFrench)}</Text>
            {action.summary ? <AIParagraph muted>{action.summary}</AIParagraph> : null}
            {action.lastError ? <Text style={styles.errorText}>{action.lastError}</Text> : null}
            <Text style={styles.meta}>
              {action.createdAt ? new Date(action.createdAt).toLocaleString() : ''} · {Math.round(Number(action.confidence || 0) * 100)}% · {action.source || 'GoOn AI'}
            </Text>
            {action.status === 'completed' && action.rollbackAvailable ? (
              <AIRow>
                <AIButton label={aiCopy(isFrench, 'Annuler cette action', 'Rollback this action')} variant="danger" disabled={busy} onPress={() => rollback(action._id)} />
              </AIRow>
            ) : null}
          </AICard>
        );
      })}
      <AIRow>
        <AIButton label={aiCopy(isFrench, 'Centre de validation', 'Approval Center')} variant="ghost" onPress={() => navigation?.navigate('ApprovalCenter', { companyId: cid })} />
        <AIButton label={aiCopy(isFrench, 'Actions en attente', 'Pending Actions')} variant="ghost" onPress={() => navigation?.navigate('PendingActions', { companyId: cid })} />
      </AIRow>
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 8 },
  between: { justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700', color: '#1C1C1E', marginTop: 8 },
  meta: { fontSize: 12, color: '#8E8E93', marginTop: 6 },
  errorText: { fontSize: 12, color: '#C62828', marginTop: 6 },
});
