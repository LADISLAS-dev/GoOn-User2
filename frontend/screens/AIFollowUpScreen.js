import React, { useState } from 'react';
import { Alert, Text, StyleSheet } from 'react-native';
import { useLanguage } from '../context/LanguageContext';
import { generatePostMeetingAI, validateFollowUpDraftAI } from '../services/api';
import {
  AIButton,
  AIBadge,
  AICard,
  AIEmpty,
  AIInput,
  AINotice,
  AIParagraph,
  AIRow,
  AIScreenShell,
  AISectionTitle,
  MEETING_UI,
  aiCopy,
} from '../components/AIExperienceUI';

export default function AIFollowUpScreen({ route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [meetingId, setMeetingId] = useState(String(route?.params?.meetingId || route?.params?.sessionId || '').trim());
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const generate = async () => {
    if (!cid || !meetingId.trim()) {
      setError(aiCopy(isFrench, 'Identifiant de réunion obligatoire.', 'Meeting identifier is required.'));
      return;
    }
    setLoading(true);
    setError('');
    setMessage('');
    setResult(null);
    try {
      const data = await generatePostMeetingAI(meetingId.trim(), cid, { language: isFrench ? 'fr' : 'en' });
      setResult(data || null);
    } catch (genError) {
      setError(genError?.response?.data?.error || genError?.message || aiCopy(isFrench, 'Impossible de générer les propositions de suivi.', 'Unable to generate follow-up proposals.'));
    } finally {
      setLoading(false);
    }
  };

  const validate = (channel, approved) => {
    const apply = async () => {
      try {
        const response = await validateFollowUpDraftAI(meetingId.trim(), cid, channel, approved);
        setMessage(response?.message || aiCopy(isFrench, 'Décision enregistrée. Aucun envoi externe automatique.', 'Decision saved. No automatic external send.'));
        setError('');
      } catch (validateError) {
        setError(validateError?.response?.data?.error || validateError?.message || aiCopy(isFrench, 'Validation impossible.', 'Validation failed.'));
      }
    };
    if (approved) {
      Alert.alert(
        aiCopy(isFrench, 'Valider le suivi ?', 'Validate follow-up?'),
        aiCopy(isFrench, 'Le brouillon reste sous votre contrôle. Aucun message n’est envoyé automatiquement.', 'The draft stays under your control. No message is sent automatically.'),
        [
          { text: aiCopy(isFrench, 'Annuler', 'Cancel'), style: 'cancel' },
          { text: aiCopy(isFrench, 'Valider', 'Validate'), onPress: apply },
        ],
      );
    } else {
      apply();
    }
  };

  const drafts = result?.drafts || {};

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Suivi & relances', 'Follow-up')}
      subtitle={aiCopy(isFrench, 'Propositions générées, toujours validées par vous.', 'Generated proposals, always validated by you.')}
      isFrench={isFrench}
      error={error}
    >
      <AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Réunion concernée', 'Related meeting')}</AISectionTitle>
        <AIInput value={meetingId} onChangeText={setMeetingId} placeholder={aiCopy(isFrench, 'Identifiant de réunion', 'Meeting identifier')} autoCapitalize="none" />
        <AIButton label={loading ? aiCopy(isFrench, 'Génération…', 'Generating…') : aiCopy(isFrench, 'Générer les propositions de suivi', 'Generate follow-up proposals')} onPress={generate} disabled={loading || !meetingId.trim() || !cid} />
      </AICard>

      {message ? <AINotice tone="success" text={message} /> : null}

      {result ? (
        <>
          <AINotice tone="warning" text={result.validation?.note || aiCopy(isFrench, 'Aucun envoi externe automatique. Votre validation explicite est requise.', 'No automatic external send. Your explicit validation is required.')} />
          <AICard>
            <AIRow style={styles.between}>
              <Text style={styles.cardTitle}>{result.meeting?.title || aiCopy(isFrench, 'Réunion', 'Meeting')}</Text>
              <AIBadge label={result.customer?.name || aiCopy(isFrench, 'Sans client', 'No customer')} tone="brand" />
            </AIRow>
            <AIParagraph>{result.summary?.executive || aiCopy(isFrench, 'Résumé indisponible.', 'Summary unavailable.')}</AIParagraph>
          </AICard>

          <AISectionTitle>{aiCopy(isFrench, 'Email de suivi (brouillon)', 'Follow-up email (draft)')}</AISectionTitle>
          <AICard>
            <Text style={styles.subject}>{drafts.email?.subject || ''}</Text>
            <Text style={styles.body}>{drafts.email?.body || aiCopy(isFrench, 'Aucun brouillon email.', 'No email draft.')}</Text>
            {drafts.email ? (
              <AIRow>
                <AIButton label={aiCopy(isFrench, 'Valider', 'Validate')} onPress={() => validate('email', true)} />
                <AIButton label={aiCopy(isFrench, 'Refuser', 'Reject')} variant="danger" onPress={() => validate('email', false)} />
              </AIRow>
            ) : null}
          </AICard>

          <AISectionTitle>{aiCopy(isFrench, 'SMS de suivi (brouillon)', 'Follow-up SMS (draft)')}</AISectionTitle>
          <AICard>
            <Text style={styles.body}>{drafts.sms?.body || aiCopy(isFrench, 'Aucun brouillon SMS.', 'No SMS draft.')}</Text>
            {drafts.sms ? (
              <AIRow>
                <AIButton label={aiCopy(isFrench, 'Valider', 'Validate')} onPress={() => validate('sms', true)} />
                <AIButton label={aiCopy(isFrench, 'Refuser', 'Reject')} variant="danger" onPress={() => validate('sms', false)} />
              </AIRow>
            ) : null}
          </AICard>

          <AISectionTitle>{aiCopy(isFrench, 'Rappels suggérés', 'Suggested reminders')}</AISectionTitle>
          <AICard>
            {(result.reminders || []).length ? result.reminders.map((item, index) => (
              <Text key={index} style={styles.body}>• {item.label || item.text || String(item)}</Text>
            )) : <Text style={styles.muted}>{aiCopy(isFrench, 'Aucun rappel proposé.', 'No reminder proposed.')}</Text>}
          </AICard>

          <AISectionTitle>{aiCopy(isFrench, 'Checklist', 'Checklist')}</AISectionTitle>
          <AICard>
            {(result.checklist || []).length ? result.checklist.map((item, index) => (
              <Text key={index} style={styles.body}>☐ {item.label || item.text || String(item)}</Text>
            )) : <Text style={styles.muted}>{aiCopy(isFrench, 'Aucune tâche de checklist.', 'No checklist item.')}</Text>}
          </AICard>

          <AISectionTitle>{aiCopy(isFrench, 'Proposition CRM (non appliquée)', 'CRM proposal (not applied)')}</AISectionTitle>
          <AICard>
            <Text style={styles.body}>{result.crmProposal?.summary || result.crmProposal?.notes || aiCopy(isFrench, 'Aucune modification CRM proposée.', 'No CRM change proposed.')}</Text>
            <AIBadge label={result.crmProposal?.status || 'proposed'} tone="warning" />
          </AICard>
        </>
      ) : !loading ? (
        <AIEmpty text={aiCopy(isFrench, 'Sélectionnez une réunion pour générer les propositions de suivi.', 'Select a meeting to generate follow-up proposals.')} />
      ) : null}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between', width: '100%' },
  cardTitle: { color: MEETING_UI.text, fontSize: 15, fontWeight: '800', flex: 1 },
  subject: { color: MEETING_UI.text, fontSize: 13, fontWeight: '800' },
  body: { color: MEETING_UI.text, fontSize: 13, lineHeight: 20 },
  muted: { color: MEETING_UI.muted, fontSize: 12 },
});
