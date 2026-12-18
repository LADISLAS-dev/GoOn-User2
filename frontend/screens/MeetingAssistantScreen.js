import React, { useCallback, useEffect, useState } from 'react';
import { Alert, View, Text, StyleSheet } from 'react-native';
import { useLanguage } from '../context/LanguageContext';
import {
  generatePostMeetingAI,
  getRealtimeCoachSuggestions,
  prepareMeetingAI,
  validateFollowUpDraftAI,
} from '../services/api';
import {
  AIButton,
  AIBadge,
  AICard,
  AIEmpty,
  AIInput,
  AINotice,
  AIParagraph,
  AIPill,
  AIRow,
  AIScreenShell,
  AISectionTitle,
  MEETING_UI,
  aiCopy,
} from '../components/AIExperienceUI';

export default function MeetingAssistantScreen({ route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const initialMeetingId = String(route?.params?.meetingId || route?.params?.sessionId || '').trim();
  const [meetingId, setMeetingId] = useState(initialMeetingId);
  const [tab, setTab] = useState('prepare');
  const [preparation, setPreparation] = useState(null);
  const [postMeeting, setPostMeeting] = useState(null);
  const [coach, setCoach] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [validationMessage, setValidationMessage] = useState('');
  const [consent, setConsent] = useState(false);
  const [transcriptExcerpt, setTranscriptExcerpt] = useState('');

  const runPrepare = useCallback(async (force = false) => {
    const id = String(meetingId || '').trim();
    if (!cid || !id) {
      setError(aiCopy(isFrench, 'Identifiant de réunion obligatoire.', 'Meeting identifier is required.'));
      return;
    }
    setLoading(true);
    setError('');
    setValidationMessage('');
    try {
      if (force || !preparation) setPreparation(await prepareMeetingAI(id, cid));
    } catch (prepareError) {
      setError(prepareError?.response?.data?.error || prepareError?.message || aiCopy(isFrench, 'Impossible de préparer la réunion.', 'Unable to prepare the meeting.'));
    } finally {
      setLoading(false);
    }
  }, [cid, meetingId, preparation, isFrench]);

  const runPostMeeting = async () => {
    const id = String(meetingId || '').trim();
    if (!cid || !id) {
      setError(aiCopy(isFrench, 'Identifiant de réunion obligatoire.', 'Meeting identifier is required.'));
      return;
    }
    setLoading(true);
    setError('');
    setPostMeeting(null);
    try {
      setPostMeeting(await generatePostMeetingAI(id, cid, { language: isFrench ? 'fr' : 'en' }));
    } catch (postError) {
      setError(postError?.response?.data?.error || postError?.message || aiCopy(isFrench, 'Impossible de générer le suivi post-réunion.', 'Unable to generate post-meeting follow-up.'));
    } finally {
      setLoading(false);
    }
  };

  const runCoach = async () => {
    const id = String(meetingId || '').trim();
    if (!cid || !id) {
      setError(aiCopy(isFrench, 'Identifiant de réunion obligatoire.', 'Meeting identifier is required.'));
      return;
    }
    setLoading(true);
    setError('');
    setCoach(null);
    try {
      setCoach(await getRealtimeCoachSuggestions(id, cid, {
        consentGranted: consent,
        consentConfirmed: consent,
        transcriptExcerpt,
      }));
    } catch (coachError) {
      setError(coachError?.response?.data?.error || coachError?.message || aiCopy(isFrench, 'Impossible d’obtenir les suggestions du coach IA.', 'Unable to get AI coach suggestions.'));
    } finally {
      setLoading(false);
    }
  };

  const validateDraft = (channel, approved) => {
    const id = String(meetingId || '').trim();
    if (!cid || !id) return;
    const apply = async () => {
      try {
        const result = await validateFollowUpDraftAI(id, cid, channel, approved);
        setValidationMessage(result?.message || (approved ? aiCopy(isFrench, 'Validation enregistrée. Aucun envoi externe automatique.', 'Validation saved. No automatic external send.') : aiCopy(isFrench, 'Brouillon refusé. Aucun envoi.', 'Draft rejected. Nothing sent.')));
        setError('');
      } catch (validateError) {
        setError(validateError?.response?.data?.error || validateError?.message || aiCopy(isFrench, 'Validation impossible.', 'Validation failed.'));
      }
    };
    if (approved) {
      Alert.alert(
        aiCopy(isFrench, 'Valider ce brouillon ?', 'Validate this draft?'),
        aiCopy(isFrench, 'La validation est enregistrée dans GoOn. Aucun email ou SMS n’est envoyé automatiquement.', 'Validation is saved in GoOn. No email or SMS is sent automatically.'),
        [
          { text: aiCopy(isFrench, 'Annuler', 'Cancel'), style: 'cancel' },
          { text: aiCopy(isFrench, 'Valider', 'Validate'), onPress: apply },
        ],
      );
    } else {
      apply();
    }
  };

  useEffect(() => {
    if (initialMeetingId && cid) runPrepare();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMeetingId, cid]);

  const renderPrepare = () => {
    if (!preparation) return <AIEmpty text={aiCopy(isFrench, 'Lancez la préparation pour obtenir le résumé client, l’historique et les points clés.', 'Run preparation to get the customer summary, history and key points.')} />;
    return (
      <>
        <AICard>
          <AIRow style={styles.between}>
            <Text style={styles.cardTitle}>{preparation.meeting?.title || aiCopy(isFrench, 'Réunion', 'Meeting')}</Text>
            <AIBadge label={preparation.customer?.name || aiCopy(isFrench, 'Sans client', 'No customer')} tone="brand" />
          </AIRow>
          <AIParagraph>{preparation.customerSummary}</AIParagraph>
          {preparation.completeness?.complete === false ? <AINotice tone="warning" text={preparation.completeness?.note || aiCopy(isFrench, 'Préparation partielle.', 'Partial preparation.')} /> : null}
        </AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Dernières décisions', 'Latest decisions')}</AISectionTitle>
        <AICard>
          {(preparation.lastDecisions || []).length ? preparation.lastDecisions.map((item, index) => (
            <Text key={index} style={styles.itemText}>• {item.decision || item.title || String(item)}</Text>
          )) : <Text style={styles.mutedText}>{aiCopy(isFrench, 'Aucune décision récente.', 'No recent decision.')}</Text>}
        </AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Tâches ouvertes', 'Open tasks')}</AISectionTitle>
        <AICard>
          {(preparation.openTasks || []).length ? preparation.openTasks.map((item, index) => (
            <Text key={index} style={styles.itemText}>• {item.title || item.task || String(item)}</Text>
          )) : <Text style={styles.mutedText}>{aiCopy(isFrench, 'Aucune tâche ouverte.', 'No open task.')}</Text>}
        </AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Opportunités et risques', 'Opportunities and risks')}</AISectionTitle>
        <AICard>
          {(preparation.opportunities || []).map((item, index) => (
            <Text key={`opp-${index}`} style={styles.itemText}>+ {item.title || item.description || String(item)}</Text>
          ))}
          {(preparation.risks || []).map((item, index) => (
            <Text key={`risk-${index}`} style={styles.warningText}>! {item.title || item.description || String(item)}</Text>
          ))}
          {!(preparation.opportunities || []).length && !(preparation.risks || []).length ? <Text style={styles.mutedText}>{aiCopy(isFrench, 'Aucun élément détecté.', 'Nothing detected.')}</Text> : null}
        </AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Ordre du jour recommandé', 'Recommended agenda')}</AISectionTitle>
        <AICard>
          {(preparation.recommendedAgenda || []).length ? preparation.recommendedAgenda.map((item, index) => (
            <Text key={index} style={styles.itemText}>{index + 1}. {item.title || item.label || String(item)}</Text>
          )) : <Text style={styles.mutedText}>{aiCopy(isFrench, 'Aucun ordre du jour proposé.', 'No agenda proposed.')}</Text>}
        </AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Questions à poser', 'Questions to ask')}</AISectionTitle>
        <AICard>
          {(preparation.questionsToAsk || []).length ? preparation.questionsToAsk.map((item, index) => (
            <Text key={index} style={styles.itemText}>? {item.question || String(item)}</Text>
          )) : <Text style={styles.mutedText}>{aiCopy(isFrench, 'Aucune question proposée.', 'No question proposed.')}</Text>}
        </AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Documents et notes précédentes', 'Documents and previous notes')}</AISectionTitle>
        <AICard>
          {(preparation.documents || []).map((item, index) => <Text key={`doc-${index}`} style={styles.itemText}>• {item.title || String(item)}</Text>)}
          {(preparation.previousNotes || []).map((item, index) => <Text key={`note-${index}`} style={styles.itemText}>• {item.title || item.content || String(item)}</Text>)}
          {!(preparation.documents || []).length && !(preparation.previousNotes || []).length ? <Text style={styles.mutedText}>{aiCopy(isFrench, 'Aucun document ou note.', 'No document or note.')}</Text> : null}
        </AICard>
        <AINotice text={preparation.privacyNotice || aiCopy(isFrench, 'Préparation basée sur vos données accessibles ; suggestions indicatives.', 'Preparation based on accessible data; indicative suggestions.')} />
      </>
    );
  };

  const renderPost = () => {
    if (!postMeeting) return <AIEmpty text={aiCopy(isFrench, 'Générez le suivi post-réunion pour obtenir résumé, actions, brouillons et checklist.', 'Generate post-meeting follow-up to get summary, actions, drafts and checklist.')} />;
    const drafts = postMeeting.drafts || {};
    return (
      <>
        <AINotice tone="warning" text={postMeeting.validation?.note || aiCopy(isFrench, 'Aucun envoi externe automatique. Validation explicite requise.', 'No automatic external send. Explicit validation required.')} />
        {validationMessage ? <AINotice tone="success" text={validationMessage} /> : null}
        <AICard>
          <Text style={styles.cardTitle}>{postMeeting.meeting?.title || aiCopy(isFrench, 'Réunion', 'Meeting')}</Text>
          <AIParagraph>{postMeeting.summary?.executive || aiCopy(isFrench, 'Résumé indisponible.', 'Summary unavailable.')}</AIParagraph>
          {postMeeting.summary?.notice ? <AINotice tone="info" text={postMeeting.summary.notice} /> : null}
        </AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Actions', 'Actions')}</AISectionTitle>
        <AICard>
          {(postMeeting.actions || []).length ? postMeeting.actions.map((action, index) => (
            <Text key={index} style={styles.itemText}>• {action.task}{action.owner ? ` — ${action.owner}` : ''}{action.deadline ? ` (${action.deadline})` : ''}</Text>
          )) : <Text style={styles.mutedText}>{aiCopy(isFrench, 'Aucune action détectée.', 'No action detected.')}</Text>}
        </AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Décisions', 'Decisions')}</AISectionTitle>
        <AICard>
          {(postMeeting.decisions || []).length ? postMeeting.decisions.map((decision, index) => (
            <Text key={index} style={styles.itemText}>• {decision.decision}</Text>
          )) : <Text style={styles.mutedText}>{aiCopy(isFrench, 'Aucune décision détectée.', 'No decision detected.')}</Text>}
        </AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Brouillon email — à valider', 'Email draft — to validate')}</AISectionTitle>
        <AICard>
          <Text style={styles.subjectText}>{drafts.email?.subject || ''}</Text>
          <Text style={styles.itemText}>{drafts.email?.body || aiCopy(isFrench, 'Aucun brouillon email.', 'No email draft.')}</Text>
          {drafts.email ? (
            <AIRow>
              <AIButton label={aiCopy(isFrench, 'Valider le brouillon', 'Validate draft')} onPress={() => validateDraft('email', true)} />
              <AIButton label={aiCopy(isFrench, 'Refuser', 'Reject')} variant="danger" onPress={() => validateDraft('email', false)} />
            </AIRow>
          ) : null}
        </AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Brouillon SMS — à valider', 'SMS draft — to validate')}</AISectionTitle>
        <AICard>
          <Text style={styles.itemText}>{drafts.sms?.body || aiCopy(isFrench, 'Aucun brouillon SMS.', 'No SMS draft.')}</Text>
          {drafts.sms ? (
            <AIRow>
              <AIButton label={aiCopy(isFrench, 'Valider le brouillon', 'Validate draft')} onPress={() => validateDraft('sms', true)} />
              <AIButton label={aiCopy(isFrench, 'Refuser', 'Reject')} variant="danger" onPress={() => validateDraft('sms', false)} />
            </AIRow>
          ) : null}
        </AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Rappels et checklist', 'Reminders and checklist')}</AISectionTitle>
        <AICard>
          {(postMeeting.reminders || []).map((item, index) => (
            <Text key={`rem-${index}`} style={styles.itemText}>• {item.label || item.text || String(item)}</Text>
          ))}
          {(postMeeting.checklist || []).map((item, index) => (
            <Text key={`check-${index}`} style={styles.itemText}>☐ {item.label || item.text || String(item)}</Text>
          ))}
        </AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Proposition CRM — non appliquée', 'CRM proposal — not applied')}</AISectionTitle>
        <AICard>
          <Text style={styles.itemText}>{postMeeting.crmProposal?.summary || postMeeting.crmProposal?.notes || aiCopy(isFrench, 'Proposition CRM disponible après analyse.', 'CRM proposal available after analysis.')}</Text>
          <AIBadge label={postMeeting.crmProposal?.status || 'proposed'} tone="warning" />
        </AICard>
      </>
    );
  };

  const renderCoach = () => (
    <>
      <AICard>
        <AISectionTitle>{aiCopy(isFrench, 'Consentement obligatoire', 'Mandatory consent')}</AISectionTitle>
        <AIParagraph muted>{aiCopy(isFrench, 'Le coach IA en temps réel est désactivé par défaut. Confirmez le consentement des participants avant d’afficher des recommandations.', 'Realtime AI coach is disabled by default. Confirm participants’ consent before showing recommendations.')}</AIParagraph>
        <AIPill label={consent ? aiCopy(isFrench, '✓ Consentement confirmé', '✓ Consent confirmed') : aiCopy(isFrench, 'Confirmer le consentement', 'Confirm consent')} active={consent} onPress={() => setConsent((value) => !value)} />
        <AIInput value={transcriptExcerpt} onChangeText={setTranscriptExcerpt} placeholder={aiCopy(isFrench, 'Extrait de transcription (optionnel)', 'Transcript excerpt (optional)')} multiline />
        <AIButton label={loading ? aiCopy(isFrench, 'Analyse…', 'Analyzing…') : aiCopy(isFrench, 'Afficher les recommandations IA', 'Show AI recommendations')} onPress={runCoach} disabled={loading || !consent || !meetingId} />
      </AICard>
      {!coach ? <AIEmpty text={aiCopy(isFrench, 'Suggestions discrètes : informations client, rappels, objections, points oubliés.', 'Discreet suggestions: customer info, reminders, objections, missed points.')} /> : (
        <>
          <AINotice tone="warning" text={coach.disclaimer || aiCopy(isFrench, 'Recommandations de l’IA, indicatives uniquement.', 'AI recommendations, indicative only.')} />
          {(coach.suggestions || []).map((suggestion, index) => (
            <AICard key={index}>
              <AIRow style={styles.between}>
                <AIBadge label={suggestion.label || 'Recommandation IA'} tone="brand" />
                <AIBadge label={suggestion.category || 'info'} tone="neutral" />
              </AIRow>
              <AIParagraph>{suggestion.text}</AIParagraph>
              <Text style={styles.mutedText}>{suggestion.disclaimer || ''}</Text>
            </AICard>
          ))}
        </>
      )}
    </>
  );

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Assistant réunion', 'Meeting Assistant')}
      subtitle={aiCopy(isFrench, 'Préparer, suivre et relancer chaque réunion.', 'Prepare, follow up and act after every meeting.')}
      isFrench={isFrench}
      error={error}
    >
      <AIInput value={meetingId} onChangeText={setMeetingId} placeholder={aiCopy(isFrench, 'Identifiant de réunion', 'Meeting identifier')} autoCapitalize="none" />
      <AIRow>
        <AIPill label={aiCopy(isFrench, 'Préparer', 'Prepare')} active={tab === 'prepare'} onPress={() => { setTab('prepare'); if (!preparation) runPrepare(); }} />
        <AIPill label={aiCopy(isFrench, 'Après réunion', 'Post-meeting')} active={tab === 'post'} onPress={() => setTab('post')} />
        <AIPill label={aiCopy(isFrench, 'Coach IA', 'AI Coach')} active={tab === 'coach'} onPress={() => setTab('coach')} />
      </AIRow>
      {tab === 'prepare' ? (
        <>
          <AIButton label={loading ? aiCopy(isFrench, 'Préparation…', 'Preparing…') : aiCopy(isFrench, 'Préparer ma réunion', 'Prepare my meeting')} onPress={() => runPrepare(true)} disabled={loading || !meetingId || !cid} />
          {renderPrepare()}
        </>
      ) : null}
      {tab === 'post' ? (
        <>
          <AIButton label={loading ? aiCopy(isFrench, 'Génération…', 'Generating…') : aiCopy(isFrench, 'Générer le suivi post-réunion', 'Generate post-meeting follow-up')} onPress={runPostMeeting} disabled={loading || !meetingId || !cid} />
          {renderPost()}
        </>
      ) : null}
      {tab === 'coach' ? renderCoach() : null}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between', width: '100%' },
  cardTitle: { color: MEETING_UI.text, fontSize: 15, fontWeight: '800' },
  subjectText: { color: MEETING_UI.text, fontSize: 13, fontWeight: '800' },
  itemText: { color: MEETING_UI.text, fontSize: 13, lineHeight: 20 },
  warningText: { color: MEETING_UI.warning, fontSize: 13, lineHeight: 20 },
  mutedText: { color: MEETING_UI.muted, fontSize: 12, lineHeight: 18 },
});
