import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import {
  generateEmailDraft,
  generateNotificationDraft,
  generateSmsDraft,
  getCommunicationDrafts,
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

const MODES = [
  { key: 'email_follow_up', fr: 'Email suivi', en: 'Follow-up email' },
  { key: 'email_reply', fr: 'Réponse email', en: 'Email reply' },
  { key: 'email_tone', fr: 'Adapter le ton', en: 'Adapt tone' },
  { key: 'sms', fr: 'SMS', en: 'SMS' },
  { key: 'notification', fr: 'Notification', en: 'Notification' },
];

const TONES = ['professional', 'friendly', 'concise', 'formal'];
const TONE_LABELS = {
  professional: { fr: 'Professionnel', en: 'Professional' },
  friendly: { fr: 'Chaleureux', en: 'Friendly' },
  concise: { fr: 'Concis', en: 'Concise' },
  formal: { fr: 'Formel', en: 'Formal' },
};

function modeLabel(mode, isFrench) {
  const entry = MODES.find((item) => item.key === mode);
  return entry ? (isFrench ? entry.fr : entry.en) : mode;
}

function statusLabel(status, isFrench) {
  const labels = {
    waiting_approval: { fr: 'À valider', en: 'To review' },
    approved: { fr: 'Approuvée', en: 'Approved' },
    completed: { fr: 'Envoyée', en: 'Sent' },
    failed: { fr: 'Échouée', en: 'Failed' },
    cancelled: { fr: 'Refusée', en: 'Rejected' },
    rolled_back: { fr: 'Annulée', en: 'Rolled back' },
  };
  const entry = labels[status];
  return entry ? (isFrench ? entry.fr : entry.en) : status;
}

export default function CommunicationDraftsScreen({ navigation, route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [mode, setMode] = useState('email_follow_up');
  const [tone, setTone] = useState('professional');
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [draft, setDraft] = useState(null);
  const [action, setAction] = useState(null);
  const [drafts, setDrafts] = useState([]);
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
      const result = await getCommunicationDrafts(cid, { limit: 50 });
      setDrafts(Array.isArray(result?.drafts) ? result.drafts : []);
    } catch (_) {
      // Draft history is optional for composing.
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cid, isFrench]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const generate = async () => {
    if (!cid) return;
    setGenerating(true);
    setError('');
    try {
      let result;
      if (mode === 'sms') {
        result = await generateSmsDraft(cid, { to, body, language: isFrench ? 'fr' : 'en', createAction: true });
      } else if (mode === 'notification') {
        result = await generateNotificationDraft(cid, { title: subject, message: body, language: isFrench ? 'fr' : 'en', createAction: true });
      } else if (mode === 'email_reply') {
        result = await generateEmailDraft(cid, { mode: 'reply', to, incomingMessage: body, language: isFrench ? 'fr' : 'en', tone, createAction: true });
      } else if (mode === 'email_tone') {
        result = await generateEmailDraft(cid, { mode: 'adapt_tone', to, subject, body, language: isFrench ? 'fr' : 'en', tone, createAction: true });
      } else {
        result = await generateEmailDraft(cid, { mode: 'follow_up', to, subject, body, language: isFrench ? 'fr' : 'en', tone, createAction: true });
      }
      setDraft(result?.draft || null);
      setAction(result?.action || null);
      await load(true);
    } catch (generateError) {
      setError(generateError?.response?.data?.error || generateError?.message || aiCopy(isFrench, 'Impossible de générer le brouillon.', 'Unable to generate draft.'));
    } finally {
      setGenerating(false);
    }
  };

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'Brouillons de communication', 'Communication Drafts')}
      subtitle={aiCopy(isFrench, 'Emails, SMS et notifications internes préparés par GoOn AI, toujours validés par vous.', 'Emails, SMS and internal notifications prepared by GoOn AI, always validated by you.')}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      error={error}
    >
      <AINotice text={aiCopy(isFrench, 'Aucun email ou SMS externe n’est envoyé sans validation explicite. Le consentement SMS est vérifié avant tout envoi.', 'No external email or SMS is sent without explicit validation. SMS consent is checked before any send.')} />
      <AICard>
        <AISectionTitle title={aiCopy(isFrench, 'Type de message', 'Message type')} />
        <View style={styles.pills}>
          {MODES.map((item) => (
            <AIPill key={item.key} label={isFrench ? item.fr : item.en} active={mode === item.key} onPress={() => setMode(item.key)} />
          ))}
        </View>
        {mode.startsWith('email') ? (
          <>
            <AISectionTitle title={aiCopy(isFrench, 'Ton', 'Tone')} />
            <View style={styles.pills}>
              {TONES.map((value) => (
                <AIPill key={value} label={isFrench ? TONE_LABELS[value].fr : TONE_LABELS[value].en} active={tone === value} onPress={() => setTone(value)} />
              ))}
            </View>
            <AIInput value={to} onChangeText={setTo} placeholder={aiCopy(isFrench, 'Destinataire (email)', 'Recipient (email)')} />
            {mode !== 'email_reply' ? (
              <AIInput value={subject} onChangeText={setSubject} placeholder={aiCopy(isFrench, 'Objet', 'Subject')} />
            ) : null}
          </>
        ) : null}
        {mode === 'sms' ? <AIInput value={to} onChangeText={setTo} placeholder="+33612345678" /> : null}
        {mode === 'notification' ? <AIInput value={subject} onChangeText={setSubject} placeholder={aiCopy(isFrench, 'Titre de la notification', 'Notification title')} /> : null}
        <AIInput
          value={body}
          onChangeText={setBody}
          placeholder={mode === 'email_reply'
            ? aiCopy(isFrench, 'Message reçu à répondre', 'Incoming message to reply to')
            : aiCopy(isFrench, 'Contexte ou texte à adapter', 'Context or text to adapt')}
          multiline
        />
        <AIButton label={aiCopy(isFrench, 'Générer le brouillon', 'Generate draft')} disabled={generating || !String(body || '').trim()} onPress={generate} />
      </AICard>

      {draft ? (
        <AICard>
          <AIRow style={styles.between}>
            <AIBadge label={aiCopy(isFrench, 'Brouillon IA', 'AI draft')} tone="brand" />
            <AIBadge label={aiCopy(isFrench, 'Validation requise', 'Validation required')} tone="warning" />
          </AIRow>
          {draft.subject ? <Text style={styles.title}>{draft.subject}</Text> : null}
          <AIParagraph>{draft.body || draft.summary || ''}</AIParagraph>
          {Array.isArray(draft.warnings) && draft.warnings.length ? <AINotice tone="warning" text={draft.warnings.join(' ')} /> : null}
          {action ? (
            <AINotice
              tone="info"
              text={aiCopy(isFrench, `Action créée (${statusLabel(action.status, isFrench)}) : validez-la dans le centre de validation pour l’exécuter.`, `Action created (${statusLabel(action.status, isFrench)}): approve it in the Approval Center to execute.`)}
            />
          ) : null}
          <AIRow>
            <AIButton label={aiCopy(isFrench, 'Centre de validation', 'Approval Center')} onPress={() => navigation?.navigate('ApprovalCenter', { companyId: cid })} />
            <AIButton label={aiCopy(isFrench, 'Actions en attente', 'Pending Actions')} variant="ghost" onPress={() => navigation?.navigate('PendingActions', { companyId: cid })} />
          </AIRow>
        </AICard>
      ) : null}

      <AISectionTitle title={aiCopy(isFrench, `Brouillons récents (${drafts.length})`, `Recent drafts (${drafts.length})`)} />
      {!drafts.length ? <AIEmpty text={aiCopy(isFrench, 'Aucun brouillon enregistré pour le moment.', 'No draft saved yet.')} /> : null}
      {drafts.map((item) => (
        <AICard key={item._id}>
          <AIRow style={styles.between}>
            <AIBadge label={String(item.metadata?.channel || (item.actionType === 'send_sms' ? 'sms' : item.actionType === 'send_email' ? 'email' : 'notification')).toUpperCase()} tone="brand" />
            <AIBadge label={statusLabel(item.status, isFrench)} tone={item.status === 'completed' ? 'success' : item.status === 'cancelled' ? 'neutral' : 'warning'} />
          </AIRow>
          <Text style={styles.title}>{item.title || modeLabel('email_follow_up', isFrench)}</Text>
          {item.summary ? <AIParagraph muted>{item.summary}</AIParagraph> : null}
          <Text style={styles.meta}>{item.payload?.to || item.payload?.title || ''}</Text>
        </AICard>
      ))}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 8 },
  between: { justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700', color: '#1C1C1E', marginTop: 8 },
  meta: { fontSize: 12, color: '#8E8E93', marginTop: 6 },
});
