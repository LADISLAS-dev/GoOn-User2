import React, { useCallback, useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { applyMeetingCRMProposal, getMeetingFollowUps, getMeetingIntelligence, rejectMeetingCRMProposal } from '../services/api';
import {
  MeetingBadge, MeetingCard, MeetingEmpty, MeetingParagraph, MeetingScreenShell,
  MeetingStatusBadge, MEETING_UI, formatMeetingDate, loadMeetingSessionId, meetingCopy,
} from '../components/MeetingIntelligenceUI';

export default function MeetingFollowUpScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const sessionId = useMemo(() => loadMeetingSessionId(route), [route]);
  const [data, setData] = useState({ followUps: {} });
  const [intelligence, setIntelligence] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!sessionId) {
      setError(meetingCopy(isFrench, 'Réunion introuvable.', 'Meeting not found.'));
      setLoading(false);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const [followUpData, intelligenceData] = await Promise.all([
        getMeetingFollowUps(sessionId),
        getMeetingIntelligence(sessionId).catch(() => null),
      ]);
      setData(followUpData || { followUps: {} });
      setIntelligence(intelligenceData || null);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || meetingCopy(isFrench, 'Impossible de charger les suivis.', 'Unable to load follow-ups.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isFrench, sessionId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const followUps = data?.followUps || {};
  const crm = intelligence?.crm || {};
  const proposal = crm.proposal || null;

  const applyCrm = async () => {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      await applyMeetingCRMProposal(sessionId, proposal?.proposalId ? { proposalId: proposal.proposalId } : {});
      setNotice(meetingCopy(isFrench, 'Proposition CRM appliquée.', 'CRM proposal applied.'));
      await load(true);
    } catch (applyError) {
      setError(applyError?.response?.data?.error || meetingCopy(isFrench, 'Impossible d’appliquer la proposition CRM.', 'Unable to apply CRM proposal.'));
    } finally {
      setBusy(false);
    }
  };

  const rejectCrm = () => {
    Alert.alert(
      meetingCopy(isFrench, 'Refuser la proposition', 'Reject proposal'),
      meetingCopy(isFrench, 'La proposition CRM ne sera pas appliquée.', 'The CRM proposal will not be applied.'),
      [
        { text: meetingCopy(isFrench, 'Annuler', 'Cancel'), style: 'cancel' },
        {
          text: meetingCopy(isFrench, 'Refuser', 'Reject'),
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await rejectMeetingCRMProposal(sessionId);
              await load(true);
            } catch (rejectError) {
              setError(rejectError?.response?.data?.error || meetingCopy(isFrench, 'Impossible de refuser la proposition CRM.', 'Unable to reject CRM proposal.'));
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  return (
    <MeetingScreenShell
      title={meetingCopy(isFrench, 'Suivi & relances', 'Follow-up')}
      subtitle={meetingCopy(isFrench, 'Brouillons à valider avant tout envoi.', 'Drafts to validate before sending.')}
      isFrench={isFrench}
      onRefresh={() => load(true)}
      loading={loading}
      refreshing={refreshing}
      error={error}
      onBack={navigation?.goBack ? () => navigation.goBack() : undefined}
    >
      {notice ? <MeetingCard style={{ backgroundColor: MEETING_UI.successSoft }}><MeetingParagraph>{notice}</MeetingParagraph></MeetingCard> : null}
      <MeetingCard>
        <View style={styles.topRow}>
          <Text style={styles.cardTitle}>{meetingCopy(isFrench, 'Email de suivi', 'Follow-up email')}</Text>
          <MeetingBadge label={meetingCopy(isFrench, 'Brouillon — à valider', 'Draft — to validate')} tone="warning" />
        </View>
        {followUps.email ? (
          <>
            <Text style={styles.fieldLabel}>{meetingCopy(isFrench, 'Objet', 'Subject')}</Text>
            <MeetingParagraph>{followUps.email.subject}</MeetingParagraph>
            <Text style={styles.fieldLabel}>{meetingCopy(isFrench, 'Message', 'Body')}</Text>
            <MeetingParagraph>{followUps.email.body}</MeetingParagraph>
          </>
        ) : <Text style={styles.empty}>{meetingCopy(isFrench, 'Brouillon d’email indisponible.', 'Email draft unavailable.')}</Text>}
      </MeetingCard>

      <MeetingCard>
        <View style={styles.topRow}>
          <Text style={styles.cardTitle}>{meetingCopy(isFrench, 'SMS', 'SMS')}</Text>
          <MeetingBadge label={meetingCopy(isFrench, 'Brouillon — à valider', 'Draft — to validate')} tone="warning" />
        </View>
        <MeetingParagraph>{followUps.sms?.body || meetingCopy(isFrench, 'Brouillon SMS indisponible.', 'SMS draft unavailable.')}</MeetingParagraph>
      </MeetingCard>

      <MeetingCard>
        <View style={styles.topRow}>
          <Text style={styles.cardTitle}>{meetingCopy(isFrench, 'Notification', 'Notification')}</Text>
          <MeetingBadge label={meetingCopy(isFrench, 'Brouillon — à valider', 'Draft — to validate')} tone="warning" />
        </View>
        <MeetingParagraph>{followUps.notification?.title || ''}</MeetingParagraph>
        <MeetingParagraph muted>{followUps.notification?.body || ''}</MeetingParagraph>
      </MeetingCard>

      <MeetingCard>
        <Text style={styles.cardTitle}>{meetingCopy(isFrench, 'Rappel', 'Reminder')}</Text>
        <MeetingParagraph>{followUps.reminder?.body || meetingCopy(isFrench, 'Aucun rappel proposé.', 'No reminder proposed.')}</MeetingParagraph>
        {followUps.reminder?.suggestedAt ? <MeetingParagraph muted>{formatMeetingDate(followUps.reminder.suggestedAt, isFrench)}</MeetingParagraph> : null}
      </MeetingCard>

      <MeetingCard>
        <Text style={styles.cardTitle}>{meetingCopy(isFrench, 'Prochaine réunion', 'Next meeting')}</Text>
        <MeetingParagraph>{followUps.nextMeeting?.title || meetingCopy(isFrench, 'Proposition à confirmer.', 'Proposal to confirm.')}</MeetingParagraph>
        {followUps.nextMeeting?.suggestedAt ? <MeetingParagraph muted>{formatMeetingDate(followUps.nextMeeting.suggestedAt, isFrench)}</MeetingParagraph> : null}
        {(followUps.nextMeeting?.agenda || []).map((item, index) => (
          <MeetingParagraph key={`agenda-${index}`} muted>{`• ${item}`}</MeetingParagraph>
        ))}
      </MeetingCard>

      <MeetingCard>
        <Text style={styles.cardTitle}>{meetingCopy(isFrench, 'Checklist', 'Checklist')}</Text>
        {(followUps.checklist || []).length ? (followUps.checklist || []).map((item, index) => (
          <MeetingParagraph key={`check-${index}`}>{`☐ ${item.label || item}`}</MeetingParagraph>
        )) : <Text style={styles.empty}>{meetingCopy(isFrench, 'Aucun élément de checklist.', 'No checklist item.')}</Text>}
      </MeetingCard>

      <MeetingCard>
        <View style={styles.topRow}>
          <Text style={styles.cardTitle}>{meetingCopy(isFrench, 'Mise à jour CRM', 'CRM update')}</Text>
          <MeetingStatusBadge status={crm.status || (proposal ? 'proposed' : 'pending')} isFrench={isFrench} />
        </View>
        {proposal ? (
          <>
            <MeetingParagraph muted>
              {meetingCopy(isFrench, `Client : ${proposal.customerUpdates?.name || 'à créer'}`, `Customer: ${proposal.customerUpdates?.name || 'to create'}`)}
            </MeetingParagraph>
            <MeetingParagraph muted>
              {meetingCopy(isFrench, `${proposal.tasks?.length || 0} tâche(s), ${proposal.opportunities?.length || 0} opportunité(s), ${proposal.interactions?.length || 0} interaction(s) proposées.`, `${proposal.tasks?.length || 0} task(s), ${proposal.opportunities?.length || 0} opportunity(ies), ${proposal.interactions?.length || 0} interaction(s) proposed.`)}
            </MeetingParagraph>
            {(proposal.tasks || []).slice(0, 5).map((task) => (
              <MeetingParagraph key={task.actionId || task.title} muted>{`• ${task.title}${task.owner ? ` — ${task.owner}` : ''}`}</MeetingParagraph>
            ))}
            {crm.status !== 'applied' && crm.status !== 'rejected' ? (
              <View style={styles.buttonRow}>
                <TouchableOpacity style={[styles.primaryButton, busy && styles.disabled]} onPress={applyCrm} disabled={busy} accessibilityRole="button">
                  <Text style={styles.primaryButtonText}>{meetingCopy(isFrench, 'Valider et appliquer', 'Validate and apply')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.secondaryButton, busy && styles.disabled]} onPress={rejectCrm} disabled={busy} accessibilityRole="button">
                  <Text style={styles.secondaryButtonText}>{meetingCopy(isFrench, 'Refuser', 'Reject')}</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </>
        ) : <MeetingEmpty text={meetingCopy(isFrench, 'Aucune proposition CRM disponible.', 'No CRM proposal available.')} />}
      </MeetingCard>
    </MeetingScreenShell>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitle: { color: MEETING_UI.text, fontSize: 15, fontWeight: '800' },
  fieldLabel: { color: MEETING_UI.muted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', marginTop: 4 },
  empty: { color: MEETING_UI.muted, fontSize: 12 },
  buttonRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  primaryButton: { flex: 1, alignItems: 'center', paddingVertical: 11, borderRadius: 10, backgroundColor: MEETING_UI.brand },
  primaryButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  secondaryButton: { alignItems: 'center', paddingVertical: 11, paddingHorizontal: 16, borderRadius: 10, backgroundColor: MEETING_UI.dangerSoft },
  secondaryButtonText: { color: MEETING_UI.danger, fontSize: 13, fontWeight: '800' },
  disabled: { opacity: 0.6 },
});
