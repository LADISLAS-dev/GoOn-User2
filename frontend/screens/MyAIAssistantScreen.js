import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Brain, CalendarDays, FileText, ListChecks, Sun, TrendingUp } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useUser } from '../context/UserContext';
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
  AIStat,
  MEETING_UI,
  aiCopy,
} from '../components/AIExperienceUI';
import api, {
  clearPersonalMemories,
  createPersonalLiveInsights,
  createPersonalMemory,
  decidePersonalSuggestion,
  deletePersonalData,
  deletePersonalMemory,
  generatePersonalBrief,
  generatePersonalCoach,
  generatePersonalMeetingReport,
  generatePersonalReflection,
  getPersonalAssistantDashboard,
  getPersonalRecordingStatus,
  preparePersonalMeeting,
  searchPersonalAI,
  startPersonalRecording,
  updatePersonalPrivacy,
} from '../services/api';
import { useMeetingRecorder } from '../features/meetingAudio';

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const SECTIONS = [
  { key: 'today', fr: "Aujourd'hui", en: 'Today', Icon: Sun },
  { key: 'meetings', fr: 'Mes réunions', en: 'My meetings', Icon: CalendarDays },
  { key: 'actions', fr: 'Mes actions', en: 'My actions', Icon: ListChecks },
  { key: 'reports', fr: 'Mes rapports', en: 'My reports', Icon: FileText },
  { key: 'memory', fr: 'Ma mémoire', en: 'My memory', Icon: Brain },
  { key: 'coach', fr: 'Mon coach', en: 'My coach', Icon: TrendingUp },
];

const MEMORY_LEVELS = [
  { key: 'short_term', fr: 'Court terme', en: 'Short term' },
  { key: 'working', fr: 'Travail', en: 'Working' },
  { key: 'long_term', fr: 'Long terme', en: 'Long term' },
];

const PRIVACY_MODES = [
  { key: 'private', fr: 'Privé', en: 'Private' },
  { key: 'company', fr: 'Entreprise', en: 'Company' },
  { key: 'shared', fr: 'Partagé', en: 'Shared' },
];

const CAPTURE_POLL_ATTEMPTS = 60;
const CAPTURE_POLL_DELAY_MS = 3000;
const FALLBACK_ASSISTANT = {
  privacyMode: 'private',
  permissions: {
    allowMeetingListening: false,
    allowPersonalMemory: true,
    allowAiAnalysis: true,
  },
};

const PERMISSION_LABELS = [
  { key: 'allowMeetingListening', fr: 'Écoute des réunions', en: 'Meeting listening' },
  { key: 'allowPersonalMemory', fr: 'Mémoire personnelle', en: 'Personal memory' },
  { key: 'allowAiAnalysis', fr: 'Analyse IA', en: 'AI analysis' },
];

function formatDate(value, isFrench) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const locale = isFrench ? 'fr-FR' : 'en-US';
  return `${date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })} · ${date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}`;
}

export default function MyAIAssistantScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const { isGuest } = useUser();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const initialSection = SECTIONS.some((section) => section.key === route?.params?.initialSection)
    ? route.params.initialSection
    : 'today';

  const [section, setSection] = useState(initialSection);
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [preparation, setPreparation] = useState(null);
  const [report, setReport] = useState(null);
  const [liveText, setLiveText] = useState('');
  const [liveConsent, setLiveConsent] = useState(false);
  const [liveInsights, setLiveInsights] = useState([]);
  const [meetingTitle, setMeetingTitle] = useState('');
  const [transcript, setTranscript] = useState('');
  const [recordConsent, setRecordConsent] = useState(false);
  const [capture, setCapture] = useState(null);
  const [captureStatus, setCaptureStatus] = useState('idle');
  const [captureMessage, setCaptureMessage] = useState('');
  const { startRecording, stopRecording, uploadRecording } = useMeetingRecorder();

  const [memoryTitle, setMemoryTitle] = useState('');
  const [memoryContent, setMemoryContent] = useState('');
  const [memoryLevel, setMemoryLevel] = useState('short_term');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResult, setSearchResult] = useState(null);

  const copy = useMemo(() => ({
    title: aiCopy(isFrench, 'Mon assistant IA', 'My AI Assistant'),
    subtitle: aiCopy(isFrench, 'Votre copilote personnel avant, pendant et après chaque rendez-vous.', 'Your personal copilot before, during and after every appointment.'),
    today: aiCopy(isFrench, "Aujourd'hui", 'Today'),
    meetings: aiCopy(isFrench, 'Mes réunions', 'My meetings'),
    actions: aiCopy(isFrench, 'Mes actions', 'My actions'),
    reports: aiCopy(isFrench, 'Mes rapports', 'My reports'),
    memory: aiCopy(isFrench, 'Ma mémoire', 'My memory'),
    coach: aiCopy(isFrench, 'Mon coach', 'My coach'),
    generateBrief: aiCopy(isFrench, 'Générer mon brief du jour', 'Generate my daily brief'),
    generateReflection: aiCopy(isFrench, 'Générer ma réflexion du soir', 'Generate my evening reflection'),
    reflection: aiCopy(isFrench, 'Réflexion du soir', 'Evening reflection'),
    morningBrief: aiCopy(isFrench, 'Brief du matin', 'Morning brief'),
    priorities: aiCopy(isFrench, 'Priorités', 'Priorities'),
    prepare: aiCopy(isFrench, 'Préparer', 'Prepare'),
    makeReport: aiCopy(isFrench, 'Rapport', 'Report'),
    preparation: aiCopy(isFrench, 'Brief de préparation', 'Preparation brief'),
    myReport: aiCopy(isFrench, 'Rapport personnel', 'Personal report'),
    liveTitle: aiCopy(isFrench, 'Assistant en direct', 'Live companion'),
    recordTitle: aiCopy(isFrench, 'Enregistrement et rapport automatique', 'Recording and automatic report'),
    recordConsent: aiCopy(isFrench, 'Consentement des participants confirmé pour l’enregistrement', 'Participants consent confirmed for recording'),
    recordHint: aiCopy(isFrench, 'Enregistrez une réunion planifiée ou une conversation libre, même sans rendez-vous. Confirmez le consentement des participants puis appuyez sur Démarrer : le texte est extrait automatiquement et le rapport est généré.', 'Record a planned meeting or a free conversation, even without an appointment. Confirm participants consent then tap Start: text is extracted automatically and the report is generated.'),
    consentAlertTitle: aiCopy(isFrench, 'Consentement requis', 'Consent required'),
    consentAlertMessage: aiCopy(isFrench, 'Confirmez-vous que tous les participants acceptent l’enregistrement de cette conversation ?', 'Do you confirm that all participants agree to record this conversation?'),
    cancel: aiCopy(isFrench, 'Annuler', 'Cancel'),
    recordConsentRequired: aiCopy(isFrench, 'Confirmez le consentement des participants avant d’enregistrer.', 'Confirm participants consent before recording.'),
    startRecording: aiCopy(isFrench, 'Démarrer l’enregistrement micro', 'Start microphone recording'),
    stopRecording: aiCopy(isFrench, 'Arrêter et transcrire', 'Stop and transcribe'),
    recordButton: aiCopy(isFrench, 'Enregistrer', 'Record'),
    recordingStarted: aiCopy(isFrench, 'Enregistrement en cours. Le rapport sera généré automatiquement à la fin.', 'Recording in progress. The report will be generated automatically at the end.'),
    uploading: aiCopy(isFrench, 'Envoi de l’audio sécurisé…', 'Uploading secure audio…'),
    transcribing: aiCopy(isFrench, 'Transcription en cours, puis génération automatique du rapport…', 'Transcribing, then automatic report generation…'),
    reportReady: aiCopy(isFrench, 'Rapport personnel généré automatiquement.', 'Personal report generated automatically.'),
    transcriptionStillRunning: aiCopy(isFrench, 'Transcription encore en cours. Le rapport apparaîtra dans Mes rapports dès qu’elle sera terminée.', 'Transcription still running. The report will appear in My reports when finished.'),
    transcriptionFailed: aiCopy(isFrench, 'La transcription a échoué.', 'Transcription failed.'),
    captureFailed: aiCopy(isFrench, 'Impossible de traiter l’enregistrement.', 'Unable to process the recording.'),
    liveConsent: aiCopy(isFrench, 'Consentement des participants confirmé', 'Participants consent confirmed'),
    liveAnalyze: aiCopy(isFrench, 'Analyser le texte', 'Analyze text'),
    livePlaceholder: aiCopy(isFrench, 'Texte entendu ou transcription…', 'Heard text or transcript…'),
    meetingTitlePlaceholder: aiCopy(isFrench, 'Ou intitulé libre (ex. Meeting client)', 'Or free title (e.g. Client meeting)'),
    transcriptPlaceholder: aiCopy(isFrench, 'Transcription ou notes de la réunion…', 'Meeting transcript or notes…'),
    generateReport: aiCopy(isFrench, 'Générer le rapport', 'Generate report'),
    approve: aiCopy(isFrench, 'Valider', 'Approve'),
    reject: aiCopy(isFrench, 'Refuser', 'Reject'),
    suggestionValidated: aiCopy(isFrench, 'Suggestion validée. Aucune action externe automatique.', 'Suggestion approved. No automatic external action.'),
    suggestionRejected: aiCopy(isFrench, 'Suggestion refusée.', 'Suggestion rejected.'),
    noSuggestions: aiCopy(isFrench, 'Aucune suggestion en attente. Votre assistant vous proposera des actions au fil de vos réunions.', 'No pending suggestion. Your assistant will suggest actions as you meet.'),
    memoryTitlePlaceholder: aiCopy(isFrench, 'Titre (ex. Préférence client)', 'Title (e.g. Client preference)'),
    memoryContentPlaceholder: aiCopy(isFrench, 'Contenu de la mémoire…', 'Memory content…'),
    addMemory: aiCopy(isFrench, 'Ajouter à ma mémoire', 'Add to my memory'),
    clearMemory: aiCopy(isFrench, 'Supprimer toute ma mémoire', 'Clear all my memory'),
    deleteMemory: aiCopy(isFrench, 'Supprimer', 'Delete'),
    privacy: aiCopy(isFrench, 'Confidentialité et permissions', 'Privacy and permissions'),
    privacyMode: aiCopy(isFrench, 'Mode de confidentialité', 'Privacy mode'),
    savePrivacy: aiCopy(isFrench, 'Mettre à jour mes permissions', 'Update my permissions'),
    deleteData: aiCopy(isFrench, 'Supprimer mon historique personnel', 'Delete my personal history'),
    deleteDataConfirm: aiCopy(isFrench, 'Supprimer définitivement votre historique, mémoire, briefs, rapports et suggestions ?', 'Permanently delete your history, memory, briefs, reports and suggestions?'),
    searchTitle: aiCopy(isFrench, 'Recherche IA personnelle', 'Personal AI search'),
    searchPlaceholder: aiCopy(isFrench, 'Ex. Quels engagements ai-je pris ?', 'E.g. What commitments did I make?'),
    searchAction: aiCopy(isFrench, 'Rechercher', 'Search'),
    coachGenerate: aiCopy(isFrench, 'Analyser ma progression', 'Analyze my progress'),
    noCoach: aiCopy(isFrench, 'Générez votre analyse pour obtenir vos forces, axes de progrès et recommandations.', 'Generate your analysis to get strengths, improvements and recommendations.'),
    emptyMeetings: aiCopy(isFrench, 'Aucune réunion à venir. Ajoutez un rendez-vous dans Mes rendez-vous ou préparez un meeting libre ci-dessous.', 'No upcoming meeting. Add an appointment in My appointments or prepare a free meeting below.'),
    emptyReports: aiCopy(isFrench, 'Aucun rapport pour le moment.', 'No report yet.'),
    emptyMemory: aiCopy(isFrench, 'Votre mémoire personnelle est vide.', 'Your personal memory is empty.'),
    loading: aiCopy(isFrench, 'Chargement de votre assistant…', 'Loading your assistant…'),
    guest: aiCopy(isFrench, 'Connectez-vous pour accéder à votre assistant IA personnel.', 'Sign in to access your personal AI assistant.'),
    done: aiCopy(isFrench, 'Terminé.', 'Done.'),
    networkError: aiCopy(isFrench, 'Une erreur est survenue. Réessayez.', 'Something went wrong. Try again.'),
  }), [isFrench]);

  const hasLoadedRef = useRef(false);
  const tabScrollRef = useRef(null);
  const tabLayoutsRef = useRef({});
  const contentScrollRef = useRef(null);

  const load = useCallback(async (silent = false) => {
    if (isGuest) {
      setLoading(false);
      return;
    }
    if (silent) setRefreshing(true);
    else if (!hasLoadedRef.current) setLoading(true);
    try {
      const data = await getPersonalAssistantDashboard();
      setDashboard(data || null);
      hasLoadedRef.current = true;
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || copy.networkError);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isGuest, copy.networkError]);

  useFocusEffect(useCallback(() => { load(hasLoadedRef.current); }, [load]));

  const selectSection = useCallback((key) => {
    setSection(key);
    setError('');
    const layout = tabLayoutsRef.current[key];
    if (layout && tabScrollRef.current?.scrollTo) {
      tabScrollRef.current.scrollTo({ x: Math.max(0, layout.x - 24), animated: true });
    }
    contentScrollRef.current?.scrollTo?.({ y: 0, animated: false });
  }, []);

  const runAction = async (key, operation, successMessage = '') => {
    if (busy) return null;
    setBusy(key);
    setError('');
    setNotice('');
    try {
      const result = await operation();
      if (successMessage) setNotice(successMessage);
      return result;
    } catch (actionError) {
      setError(actionError?.response?.data?.error || actionError?.message || copy.networkError);
      return null;
    } finally {
      setBusy('');
    }
  };

  const generateBrief = async () => {
    const result = await runAction('brief', () => generatePersonalBrief(), copy.done);
    if (result) {
      const brief = result?.data && typeof result.data === 'object'
        ? { ...result.data, ...result }
        : result;
      setDashboard((current) => ({
        ...(current || {}),
        today: { ...((current || {}).today || {}), brief },
      }));
    }
  };

  const generateReflection = async () => {
    const result = await runAction('reflection', () => generatePersonalReflection(), copy.done);
    if (result) {
      const reflection = result?.data && typeof result.data === 'object'
        ? { ...result.data, ...result }
        : result;
      setDashboard((current) => ({
        ...(current || {}),
        today: { ...((current || {}).today || {}), reflection },
      }));
    }
  };

  const prepareMeeting = async (meeting = null) => {
    const payload = meeting
      ? { appointmentId: meeting.id || undefined, appointment: meeting, companyId: dashboard?.assistant?.companyId || undefined }
      : { title: meetingTitle.trim(), appointment: { title: meetingTitle.trim() } };
    if (!meeting && !meetingTitle.trim()) {
      setError(aiCopy(isFrench, 'Ajoutez un intitulé de réunion.', 'Add a meeting title.'));
      return;
    }
    const result = await runAction('prepare', () => preparePersonalMeeting(payload), copy.done);
    if (result) setPreparation(result);
  };

  const makeReport = async (meeting = null) => {
    const payload = {
      appointmentId: meeting?.id || undefined,
      appointment: meeting || (meetingTitle.trim() ? { title: meetingTitle.trim() } : undefined),
      title: meetingTitle.trim(),
      transcript: meeting ? '' : transcript,
      notes: meeting?.notes || '',
      companyId: dashboard?.assistant?.companyId || undefined,
    };
    if (!meeting && !meetingTitle.trim() && !transcript.trim()) {
      setError(aiCopy(isFrench, 'Ajoutez un intitulé ou une transcription.', 'Add a title or a transcript.'));
      return;
    }
    const result = await runAction('report', () => generatePersonalMeetingReport(payload), copy.done);
    if (result) {
      setReport(result);
      setDashboard((current) => (current ? { ...current, reports: [result, ...(current.reports || []).filter((item) => item.id !== result.id)].slice(0, 10) } : current));
    }
  };

  const autoStopTimerRef = useRef(null);
  const stopCaptureRef = useRef(null);

  const clearAutoStopTimer = useCallback(() => {
    if (autoStopTimerRef.current) {
      clearTimeout(autoStopTimerRef.current);
      autoStopTimerRef.current = null;
    }
  }, []);

  const scheduleAutoStop = useCallback((meeting) => {
    clearAutoStopTimer();
    const nowMs = Date.now();
    const startMs = meeting?.startAt ? new Date(meeting.startAt).getTime() : NaN;
    const durationMinutes = Math.max(5, Number(meeting?.durationMinutes) || 60);
    const scheduledEndMs = Number.isFinite(startMs)
      ? startMs + durationMinutes * 60000
      : nowMs + durationMinutes * 60000;
    const endMs = scheduledEndMs > nowMs + 10000 ? scheduledEndMs : nowMs + durationMinutes * 60000;
    autoStopTimerRef.current = setTimeout(() => {
      autoStopTimerRef.current = null;
      if (typeof stopCaptureRef.current === 'function') stopCaptureRef.current({ reason: 'auto' });
    }, endMs - nowMs);
  }, [clearAutoStopTimer]);

  useEffect(() => () => clearAutoStopTimer(), [clearAutoStopTimer]);

  const startCapture = async (meeting = null, options = {}) => {
    if (captureStatus === 'starting' || captureStatus === 'recording' || captureStatus === 'uploading' || captureStatus === 'transcribing') return;
    const consentGranted = options.consentGranted !== undefined ? options.consentGranted : recordConsent;
    if (!consentGranted) {
      setError(copy.recordConsentRequired);
      return;
    }
    setBusy('capture');
    setError('');
    setNotice('');
    try {
      // Consent accepted: enable the needed permissions so the rest runs with no extra tap.
      const currentAssistant = dashboard?.assistant;
      const currentPermissions = currentAssistant?.permissions || {};
      if (!currentPermissions.allowMeetingListening || !currentPermissions.allowAiAnalysis) {
        const updated = await updatePersonalPrivacy({
          privacyMode: currentAssistant?.privacyMode || 'private',
          permissions: { ...currentPermissions, allowMeetingListening: true, allowAiAnalysis: true },
          companyId: currentAssistant?.companyId || undefined,
        });
        setDashboard((current) => (current ? {
          ...current,
          assistant: updated,
          privacy: { mode: updated.privacyMode, permissions: updated.permissions },
        } : current));
      }
      if (options.fromNotification) setRecordConsent(true);
      const titleValue = meeting?.title || meetingTitle.trim() || aiCopy(isFrench, 'Réunion personnelle', 'Personal meeting');
      const started = await startPersonalRecording({
        appointmentId: meeting?.id || undefined,
        appointment: meeting || { title: titleValue },
        title: titleValue,
        language: isFrench ? 'fr' : 'en',
        fileName: 'meeting.m4a',
        mimeType: 'audio/mp4',
        consentGranted,
        companyId: dashboard?.assistant?.companyId || undefined,
      });
      setCapture({ meetingId: started.meetingId, recordingId: started.recordingId, title: titleValue });
      setCaptureStatus('starting');
      await startRecording({ meetingId: started.meetingId, fileName: 'meeting.m4a' });
      setCaptureStatus('recording');
      scheduleAutoStop({ ...(meeting || {}), title: titleValue });
      setCaptureMessage(copy.recordingStarted);
      setNotice(copy.recordingStarted);
    } catch (captureError) {
      setCaptureStatus('error');
      setCaptureMessage('');
      setError(captureError?.response?.data?.error || captureError?.message || copy.captureFailed);
    } finally {
      setBusy('');
    }
  };

  const stopCapture = async (options = {}) => {
    if (!capture) return;
    clearAutoStopTimer();
    setBusy('capture');
    setError('');
    setNotice('');
    try {
      const stopped = await stopRecording({ reason: options.reason || 'user' });
      setCaptureStatus('uploading');
      setCaptureMessage(copy.uploading);
      const duration = Math.max(1, Math.round(Number(stopped.durationMs || 0) / 1000));
      await uploadRecording({
        api,
        endpointBase: '/ai/me/meetings',
        meetingId: capture.meetingId,
        recordingId: capture.recordingId,
        fileUri: stopped.uri,
        fileName: 'meeting.m4a',
        mimeType: 'audio/mp4',
        duration,
      });
      setCaptureStatus('transcribing');
      setCaptureMessage(copy.transcribing);
      let latest = null;
      for (let attempt = 0; attempt < CAPTURE_POLL_ATTEMPTS; attempt += 1) {
        const status = await getPersonalRecordingStatus(capture.meetingId, capture.recordingId, {
          companyId: dashboard?.assistant?.companyId || undefined,
        });
        latest = status;
        if (status?.report) {
          setReport(status.report);
          setDashboard((current) => (current ? {
            ...current,
            reports: [status.report, ...(current.reports || []).filter((item) => item.id !== status.report.id)].slice(0, 10),
          } : current));
          setCaptureStatus('done');
          setCaptureMessage(copy.reportReady);
          setNotice(copy.reportReady);
          break;
        }
        if (status?.recordingStatus === 'failed' || status?.transcript?.status === 'failed') {
          throw new Error(copy.transcriptionFailed);
        }
        await delay(CAPTURE_POLL_DELAY_MS);
      }
      if (latest && !latest.report) {
        setCaptureStatus('processing');
        setCaptureMessage(copy.transcriptionStillRunning);
        setNotice(copy.transcriptionStillRunning);
      }
    } catch (captureError) {
      setCaptureStatus('error');
      setCaptureMessage('');
      setError(captureError?.response?.data?.error || captureError?.message || copy.captureFailed);
    } finally {
      setBusy('');
    }
  };
  stopCaptureRef.current = stopCapture;

  const handleRecordConsentToggle = () => {
    setRecordConsent((value) => !value);
  };

  const startManualRecording = () => {
    if (busy === 'capture' || ['starting', 'recording', 'uploading', 'transcribing'].includes(captureStatus)) return;
    if (recordConsent) {
      startCapture(null, { consentGranted: true });
      return;
    }
    Alert.alert(copy.consentAlertTitle, copy.consentAlertMessage, [
      { text: copy.cancel, style: 'cancel' },
      {
        text: copy.recordButton,
        onPress: () => {
          setRecordConsent(true);
          startCapture(null, { consentGranted: true });
        },
      },
    ]);
  };

  const autoStartPromptKeyRef = useRef('');
  const recordingInviteKeyRef = useRef('');

  useEffect(() => {
    const invite = route?.params?.autoStartRecording;
    if (!invite?.appointmentId || isGuest || loading || !dashboard?.assistant) return;
    const key = `${invite.appointmentId}:${invite.startAt || ''}`;
    if (autoStartPromptKeyRef.current === key) return;
    autoStartPromptKeyRef.current = key;
    setSection('meetings');
    setRecordConsent(true);
    const meeting = {
      id: invite.appointmentId,
      title: invite.title || aiCopy(isFrench, 'Réunion personnelle', 'Personal meeting'),
      startAt: invite.startAt || null,
    };
    startCapture(meeting, { consentGranted: true, fromNotification: true });
    navigation?.setParams?.({ autoStartRecording: undefined });
  }, [route?.params?.autoStartRecording, isGuest, loading, dashboard?.assistant, isFrench, navigation]);

  useEffect(() => {
    const invite = route?.params?.recordingPrompt;
    if (!invite?.appointmentId || isGuest || loading || !dashboard?.assistant) return;
    const key = `${invite.appointmentId}:${invite.startAt || ''}`;
    if (recordingInviteKeyRef.current === key) return;
    recordingInviteKeyRef.current = key;
    setSection('meetings');
    const meetingTitleValue = invite.title || aiCopy(isFrench, 'Réunion personnelle', 'Personal meeting');
    Alert.alert(
      aiCopy(isFrench, 'Enregistrer la réunion ?', 'Record the meeting?'),
      aiCopy(
        isFrench,
        `Voulez-vous enregistrer « ${meetingTitleValue} » maintenant ?`,
        `Do you want to record "${meetingTitleValue}" now?`
      ),
      [
        { text: aiCopy(isFrench, 'Pas maintenant', 'Not now'), style: 'cancel' },
        {
          text: aiCopy(isFrench, 'Enregistrer', 'Record'),
          onPress: () => {
            setRecordConsent(true);
            startCapture(
              { id: invite.appointmentId, title: meetingTitleValue, startAt: invite.startAt || null },
              { consentGranted: true, fromNotification: true }
            );
          },
        },
      ],
    );
    navigation?.setParams?.({ recordingPrompt: undefined });
  }, [route?.params?.recordingPrompt, isGuest, loading, dashboard?.assistant, isFrench, navigation]);

  const analyzeLive = async () => {
    if (!liveText.trim()) {
      setError(aiCopy(isFrench, 'Ajoutez le texte à analyser.', 'Add text to analyze.'));
      return;
    }
    const result = await runAction('live', async () => {
      // Consent confirmed: enable the required permissions so analysis runs with no extra tap.
      const currentAssistant = dashboard?.assistant;
      const currentPermissions = currentAssistant?.permissions || {};
      if (!currentPermissions.allowMeetingListening || !currentPermissions.allowAiAnalysis) {
        const updated = await updatePersonalPrivacy({
          privacyMode: currentAssistant?.privacyMode || 'private',
          permissions: { ...currentPermissions, allowMeetingListening: true, allowAiAnalysis: true },
          companyId: currentAssistant?.companyId || undefined,
        });
        setDashboard((current) => (current ? {
          ...current,
          assistant: updated,
          privacy: { mode: updated.privacyMode, permissions: updated.permissions },
        } : current));
      }
      return createPersonalLiveInsights({
        text: liveText.trim(),
        consentGranted: liveConsent,
        companyId: dashboard?.assistant?.companyId || undefined,
      });
    }, aiCopy(isFrench, 'Analyse enregistrée sans reconnaissance biométrique.', 'Analysis saved without biometric recognition.'));
    if (result) {
      setLiveInsights((current) => [...(result.insights || []), ...current].slice(0, 20));
      setLiveText('');
    }
  };

  const addMemory = async () => {
    if (!memoryTitle.trim() || !memoryContent.trim()) {
      setError(aiCopy(isFrench, 'Ajoutez un titre et un contenu.', 'Add a title and content.'));
      return;
    }
    const result = await runAction('memory', () => createPersonalMemory({
      title: memoryTitle.trim(),
      content: memoryContent.trim(),
      level: memoryLevel,
      companyId: dashboard?.assistant?.companyId || undefined,
    }), copy.done);
    if (result) {
      setMemoryTitle('');
      setMemoryContent('');
      setDashboard((current) => (current ? { ...current, memories: [result, ...(current.memories || [])] } : current));
    }
  };

  const removeMemory = async (memory) => {
    const result = await runAction(`delete-memory-${memory.id}`, () => deletePersonalMemory(memory.id), copy.done);
    if (result) {
      setDashboard((current) => (current ? { ...current, memories: (current.memories || []).filter((item) => item.id !== memory.id) } : current));
    }
  };

  const clearMemories = () => {
    Alert.alert(copy.clearMemory, copy.deleteDataConfirm, [
      { text: aiCopy(isFrench, 'Annuler', 'Cancel'), style: 'cancel' },
      {
        text: copy.deleteMemory,
        style: 'destructive',
        onPress: async () => {
          const result = await runAction('clear-memory', () => clearPersonalMemories(), copy.done);
          if (result) setDashboard((current) => (current ? { ...current, memories: [], counts: { ...(current.counts || {}), memories: 0 } } : current));
        },
      },
    ]);
  };

  const savePrivacy = async (nextMode, nextPermissions) => {
    const assistant = dashboard?.assistant || FALLBACK_ASSISTANT;
    if (busy === 'privacy') return;
    const privacyMode = nextMode || assistant.privacyMode || 'private';
    const permissions = nextPermissions || assistant.permissions || FALLBACK_ASSISTANT.permissions;
    const previous = { privacyMode: assistant.privacyMode, permissions: assistant.permissions };
    setDashboard((current) => ({
      ...(current || {}),
      assistant: { ...assistant, ...((current || {}).assistant || {}), privacyMode, permissions },
      privacy: { ...((current || {}).privacy || {}), mode: privacyMode, permissions },
    }));
    setBusy('privacy');
    setError('');
    setNotice('');
    try {
      const result = await updatePersonalPrivacy({
        privacyMode,
        permissions,
        companyId: assistant.companyId || undefined,
      });
      setDashboard((current) => ({
        ...(current || {}),
        assistant: result,
        privacy: { mode: result?.privacyMode || privacyMode, permissions: result?.permissions || permissions },
      }));
      setNotice(copy.done);
      if (!dashboard?.assistant) {
        await load(true);
      }
    } catch (actionError) {
      setDashboard((current) => (current ? {
        ...current,
        assistant: { ...current.assistant, privacyMode: previous.privacyMode, permissions: previous.permissions },
        privacy: { ...(current.privacy || {}), mode: previous.privacyMode, permissions: previous.permissions },
      } : current));
      setError(actionError?.response?.data?.error || actionError?.message || copy.networkError);
    } finally {
      setBusy('');
    }
  };

  const togglePermission = (key) => {
    const assistant = dashboard?.assistant || FALLBACK_ASSISTANT;
    if (busy === 'privacy') return;
    const current = assistant.permissions || FALLBACK_ASSISTANT.permissions;
    savePrivacy(undefined, { ...current, [key]: !current[key] });
  };

  const deleteHistory = () => {
    Alert.alert(copy.deleteData, copy.deleteDataConfirm, [
      { text: aiCopy(isFrench, 'Annuler', 'Cancel'), style: 'cancel' },
      {
        text: copy.deleteMemory,
        style: 'destructive',
        onPress: async () => {
          const result = await runAction('delete-all', () => deletePersonalData(), aiCopy(isFrench, 'Historique supprimé. Aucune action externe déclenchée.', 'History deleted. No external action triggered.'));
          if (result) {
            setPreparation(null);
            setReport(null);
            setLiveInsights([]);
            setSearchResult(null);
            await load(true);
          }
        },
      },
    ]);
  };

  const decideSuggestion = async (suggestion, decision) => {
    const result = await runAction(`suggestion-${suggestion.id}`, () => decidePersonalSuggestion(suggestion.id, decision, { companyId: dashboard?.assistant?.companyId || undefined }), decision === 'approve' ? copy.suggestionValidated : copy.suggestionRejected);
    if (result) {
      setDashboard((current) => {
        if (!current) return current;
        const suggestions = (current.suggestions || []).map((item) => (item.id === suggestion.id ? { ...item, ...result.suggestion } : item));
        return { ...current, suggestions, counts: { ...(current.counts || {}), pendingSuggestions: suggestions.filter((item) => item.status === 'pending').length } };
      });
    }
  };

  const runSearch = async () => {
    if (!searchQuery.trim()) {
      setError(aiCopy(isFrench, 'Saisissez une recherche.', 'Enter a search.'));
      return;
    }
    const result = await runAction('search', () => searchPersonalAI({
      query: searchQuery.trim(),
      companyId: dashboard?.assistant?.companyId || undefined,
    }), '');
    if (result) setSearchResult(result);
  };

  const generateCoach = async () => {
    const result = await runAction('coach', () => generatePersonalCoach({ companyId: dashboard?.assistant?.companyId || undefined }), copy.done);
    if (result) setDashboard((current) => (current ? { ...current, coach: result } : current));
  };

  const assistant = dashboard?.assistant || FALLBACK_ASSISTANT;
  const brief = dashboard?.today?.brief;
  const reflection = dashboard?.today?.reflection;
  const meetings = dashboard?.meetings || [];
  const suggestions = dashboard?.suggestions || [];
  const reports = dashboard?.reports || [];
  const memories = dashboard?.memories || [];
  const coach = dashboard?.coach;

  const suggestionStatusLabel = (status) => {
    const map = {
      pending: aiCopy(isFrench, 'À valider', 'To approve'),
      approved: aiCopy(isFrench, 'Validée', 'Approved'),
      rejected: aiCopy(isFrench, 'Refusée', 'Rejected'),
    };
    return map[status] || status;
  };

  const captureActive = ['starting', 'recording', 'uploading', 'transcribing', 'processing'].includes(captureStatus);

  const tabBar = (
    <ScrollView
      ref={tabScrollRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.tabScroll}
      contentContainerStyle={styles.tabContent}
    >
      {SECTIONS.map((item) => {
        const active = section === item.key;
        const label = aiCopy(isFrench, item.fr, item.en);
        const Icon = item.Icon;
        const badgeCount = item.key === 'actions' ? Number(dashboard?.counts?.pendingSuggestions || 0) : 0;
        return (
          <TouchableOpacity
            key={item.key}
            activeOpacity={0.85}
            onPress={() => selectSection(item.key)}
            onLayout={(event) => { tabLayoutsRef.current[item.key] = event.nativeEvent.layout; }}
            style={[styles.tabChip, active && styles.tabChipActive]}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected: active }}
          >
            <Icon size={14} color={active ? '#6A1FA0' : 'rgba(255, 255, 255, 0.92)'} strokeWidth={2.4} />
            <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
            {badgeCount > 0 ? (
              <View style={[styles.tabBadge, active && styles.tabBadgeActive]}>
                <Text style={styles.tabBadgeText}>{badgeCount > 9 ? '9+' : badgeCount}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );

  return (
    <AIScreenShell
      title={copy.title}
      subtitle={copy.subtitle}
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      onBack={() => navigation?.goBack?.()}
      error={error}
      variant="assistant"
      headerExtra={tabBar}
      scrollRef={contentScrollRef}
    >
      {notice ? <AINotice tone="success" text={notice} /> : null}
      {isGuest ? (
        <AIEmpty text={copy.guest} />
      ) : (
        <>
          {section === 'today' ? (
            <>
              <View style={styles.assistantCard}>
                <View pointerEvents="none" style={styles.assistantCardOrb} />
                <View style={styles.assistantCardTop}>
                  <View style={styles.assistantAvatar}>
                    <Text style={styles.assistantAvatarGlyph}>✦</Text>
                  </View>
                  <View style={styles.assistantCardMeta}>
                    <Text style={styles.assistantCardName}>{assistant?.name || aiCopy(isFrench, 'GoOn Assistant', 'GoOn Assistant')}</Text>
                    <Text style={styles.assistantCardSub}>{aiCopy(isFrench, 'Votre copilote personnel', 'Your personal copilot')}</Text>
                  </View>
                  <View style={styles.personalChip}>
                    <Text style={styles.personalChipText}>{aiCopy(isFrench, 'Personnel', 'Personal')}</Text>
                  </View>
                </View>
                <Text style={styles.assistantCardBody}>
                  {aiCopy(isFrench, 'Votre assistant vous prépare, vous accompagne et vous aide à progresser. Aucune action externe sans votre validation.', 'Your assistant prepares you, supports you and helps you progress. No external action without your approval.')}
                </Text>
                <View style={styles.assistantTrustRow}>
                  <View style={styles.trustChip}>
                    <Text style={styles.trustChipText}>{aiCopy(isFrench, '🔒 Privé par défaut', '🔒 Private by default')}</Text>
                  </View>
                  <View style={styles.trustChip}>
                    <Text style={styles.trustChipText}>{aiCopy(isFrench, '✓ Vous validez', '✓ You approve')}</Text>
                  </View>
                </View>
              </View>

              <View style={styles.statGrid}>
                <View style={styles.statCell}><AIStat label={aiCopy(isFrench, 'Actions à valider', 'Actions to approve')} value={dashboard?.counts?.pendingSuggestions ?? 0} tone="warning" /></View>
                <View style={styles.statCell}><AIStat label={aiCopy(isFrench, 'Mémoires', 'Memories')} value={dashboard?.counts?.memories ?? 0} tone="brand" /></View>
                <View style={styles.statCell}><AIStat label={aiCopy(isFrench, 'Rapports', 'Reports')} value={dashboard?.counts?.reports ?? 0} tone="info" /></View>
                <View style={styles.statCell}><AIStat label={aiCopy(isFrench, 'Réunions à venir', 'Upcoming meetings')} value={meetings.length} tone="success" /></View>
              </View>

              <AISectionTitle>{copy.morningBrief}</AISectionTitle>
              {brief ? (
                <AICard>
                  <Text style={styles.cardTitle}>{brief.title || copy.morningBrief}</Text>
                  {brief.greeting ? <AIParagraph>{brief.greeting}</AIParagraph> : null}
                  <AIParagraph>{brief.summary}</AIParagraph>
                  {(brief.priorities || []).length ? (
                    <>
                      <Text style={styles.subTitle}>{copy.priorities}</Text>
                      {brief.priorities.map((item, index) => (
                        <Text key={`${item.title || item.label}-${index}`} style={styles.listRow}>{index + 1}. {item.label || item.title}</Text>
                      ))}
                    </>
                  ) : null}
                </AICard>
              ) : (
                <View style={styles.emptyState}>
                  <View style={styles.emptyIconWrap}><Text style={styles.emptyGlyph}>✦</Text></View>
                  <Text style={styles.emptyTitle}>{aiCopy(isFrench, 'Votre journée commence ici', 'Your day starts here')}</Text>
                  <Text style={styles.emptyBody}>{aiCopy(isFrench, 'Générez votre brief pour voir vos priorités, réunions et actions du jour.', 'Generate your brief to see today’s priorities, meetings and actions.')}</Text>
                  <AIButton label={busy === 'brief' ? aiCopy(isFrench, 'Génération…', 'Generating…') : copy.generateBrief} onPress={generateBrief} disabled={busy === 'brief'} style={styles.ctaButton} />
                </View>
              )}
              {brief ? <AIButton label={busy === 'brief' ? aiCopy(isFrench, 'Génération…', 'Generating…') : copy.generateBrief} onPress={generateBrief} disabled={busy === 'brief'} style={styles.ctaButton} /> : null}

              <AISectionTitle>{copy.reflection}</AISectionTitle>
              {reflection ? (
                <AICard>
                  <AIParagraph>{reflection.summary}</AIParagraph>
                  {(reflection.recommendations || []).map((item, index) => (
                    <Text key={`${item}-${index}`} style={styles.listRow}>• {item}</Text>
                  ))}
                </AICard>
              ) : (
                <View style={styles.emptyStateMuted}>
                  <Text style={styles.emptyTitle}>{aiCopy(isFrench, 'Bilan du soir', 'Evening check-in')}</Text>
                  <Text style={styles.emptyBody}>{aiCopy(isFrench, 'Générez votre réflexion pour préparer demain.', 'Generate your reflection to prepare tomorrow.')}</Text>
                </View>
              )}
              <AIButton label={busy === 'reflection' ? aiCopy(isFrench, 'Génération…', 'Generating…') : copy.generateReflection} variant="ghost" onPress={generateReflection} disabled={busy === 'reflection'} />
            </>
          ) : null}

          {section === 'meetings' ? (
            <>
              {captureActive ? (
                <AICard style={styles.captureCard}>
                  <AIRow style={styles.between}>
                    <AIRow style={styles.captureTitleRow}>
                      <View style={[styles.captureDot, captureStatus === 'recording' && styles.captureDotLive]} />
                      <Text style={styles.cardTitle}>{capture?.title || aiCopy(isFrench, 'Enregistrement', 'Recording')}</Text>
                    </AIRow>
                    {captureStatus === 'recording' ? (
                      <AIButton label={copy.stopRecording} variant="danger" onPress={() => stopCapture()} disabled={busy === 'capture'} />
                    ) : null}
                  </AIRow>
                  {captureMessage ? <AIParagraph muted>{captureMessage}</AIParagraph> : null}
                </AICard>
              ) : null}
              <AISectionTitle>{copy.meetings}</AISectionTitle>
              {meetings.length ? meetings.map((meeting) => (
                <AICard key={`${meeting.source || 'meeting'}-${meeting.id || meeting.startAt}`}>
                  <AIRow style={styles.between}>
                    <Text style={styles.cardTitle}>{meeting.title}</Text>
                    <AIBadge label={meeting.source === 'goon' ? 'GoOn' : aiCopy(isFrench, 'Perso', 'Personal')} tone={meeting.source === 'goon' ? 'brand' : 'success'} />
                  </AIRow>
                  <AIParagraph muted>{formatDate(meeting.startAt, isFrench)}{meeting.location ? ` · ${meeting.location}` : ''}</AIParagraph>
                  <AIRow>
                    <AIButton label={copy.prepare} variant="ghost" onPress={() => prepareMeeting(meeting)} disabled={busy === 'prepare'} />
                    <AIButton label={copy.makeReport} variant="ghost" onPress={() => makeReport(meeting)} disabled={busy === 'report'} />
                    <AIButton label={copy.recordButton} variant="ghost" onPress={() => startCapture(meeting)} disabled={busy === 'capture' || captureStatus === 'recording' || captureStatus === 'uploading' || captureStatus === 'transcribing'} />
                  </AIRow>
                </AICard>
              )) : <AIEmpty text={copy.emptyMeetings} />}

              <AISectionTitle>{aiCopy(isFrench, 'Préparer ou analyser un meeting libre', 'Prepare or analyze a free meeting')}</AISectionTitle>
              <AICard>
                <AIInput value={meetingTitle} onChangeText={setMeetingTitle} placeholder={copy.meetingTitlePlaceholder} />
                <AIRow>
                  <AIButton label={copy.prepare} variant="ghost" onPress={() => prepareMeeting(null)} disabled={busy === 'prepare'} />
                </AIRow>
                <AIInput value={transcript} onChangeText={setTranscript} placeholder={copy.transcriptPlaceholder} multiline />
                <AIButton label={busy === 'report' ? aiCopy(isFrench, 'Génération…', 'Generating…') : copy.generateReport} onPress={() => makeReport(null)} disabled={busy === 'report'} />
              </AICard>

              {preparation ? (
                <>
                  <AISectionTitle>{copy.preparation}</AISectionTitle>
                  <AICard>
                    <Text style={styles.cardTitle}>{preparation.title}</Text>
                    <AIParagraph>{preparation.personSummary}</AIParagraph>
                    {(preparation.objectives || []).map((item, index) => <Text key={`obj-${index}`} style={styles.listRow}>• {item.label || item}</Text>)}
                    {(preparation.recommendedQuestions || []).map((item, index) => <Text key={`q-${index}`} style={styles.listRow}>? {item.question || item}</Text>)}
                    {(preparation.risks || []).map((item, index) => <Text key={`r-${index}`} style={styles.warningText}>! {item.label || item}</Text>)}
                    {(preparation.opportunities || []).map((item, index) => <Text key={`o-${index}`} style={styles.successText}>+ {item.label || item}</Text>)}
                  </AICard>
                </>
              ) : null}

              {report ? (
                <>
                  <AISectionTitle>{copy.myReport}</AISectionTitle>
                  <AICard>
                    <Text style={styles.cardTitle}>{report.meetingTitle || report.title}</Text>
                    <AIParagraph>{report.summary?.whatHappened || report.summary}</AIParagraph>
                    {(report.decisions || []).map((item, index) => <Text key={`dec-${index}`} style={styles.listRow}>• {item.decision}</Text>)}
                    {(report.myActions || []).map((item, index) => <Text key={`my-${index}`} style={styles.successText}>☐ {item.task}</Text>)}
                    {(report.othersActions || []).map((item, index) => <Text key={`other-${index}`} style={styles.listRow}>• {item.task} — {item.owner}</Text>)}
                    {(report.risks || []).map((item, index) => <Text key={`risk-${index}`} style={styles.warningText}>! {item.label}</Text>)}
                  </AICard>
                </>
              ) : null}

              <AISectionTitle>{copy.recordTitle}</AISectionTitle>
              <AICard>
                <AIPill label={recordConsent ? `✓ ${copy.recordConsent}` : copy.recordConsent} active={recordConsent} onPress={handleRecordConsentToggle} />
                <AIParagraph muted>{copy.recordHint}</AIParagraph>
                {captureStatus === 'recording' ? (
                  <AIButton label={copy.stopRecording} variant="danger" onPress={stopCapture} disabled={busy === 'capture'} />
                ) : (
                  <AIButton label={copy.startRecording} onPress={startManualRecording} disabled={busy === 'capture' || ['starting', 'uploading', 'transcribing'].includes(captureStatus)} />
                )}
                {capture ? <AIParagraph muted>{capture.title}</AIParagraph> : null}
                {captureMessage ? <AIParagraph>{captureMessage}</AIParagraph> : null}
              </AICard>

              <AISectionTitle>{copy.liveTitle}</AISectionTitle>
              <AICard>
                <AIPill label={liveConsent ? `✓ ${copy.liveConsent}` : copy.liveConsent} active={liveConsent} onPress={() => setLiveConsent((value) => !value)} />
                <AIInput value={liveText} onChangeText={setLiveText} placeholder={copy.livePlaceholder} multiline />
                <AIButton label={busy === 'live' ? aiCopy(isFrench, 'Analyse…', 'Analyzing…') : copy.liveAnalyze} onPress={analyzeLive} disabled={busy === 'live' || !liveConsent} />
                {liveInsights.map((insight) => (
                  <View key={insight.id} style={styles.insightRow}>
                    <AIBadge label={insight.category} tone={['objection', 'risk'].includes(insight.category) ? 'warning' : 'brand'} />
                    <Text style={styles.listRow}>{insight.text}</Text>
                    {insight.suggestion ? <AIParagraph muted>{insight.suggestion}</AIParagraph> : null}
                  </View>
                ))}
              </AICard>
            </>
          ) : null}

          {section === 'actions' ? (
            <>
              <AISectionTitle>{copy.actions}</AISectionTitle>
              {suggestions.length ? suggestions.map((suggestion) => (
                <AICard key={suggestion.id}>
                  <AIRow style={styles.between}>
                    <Text style={styles.cardTitle}>{suggestion.title}</Text>
                    <AIBadge label={suggestionStatusLabel(suggestion.status)} tone={suggestion.status === 'pending' ? 'warning' : suggestion.status === 'rejected' ? 'danger' : 'success'} />
                  </AIRow>
                  <AIParagraph>{suggestion.message}</AIParagraph>
                  {suggestion.rationale ? <AIParagraph muted>{suggestion.rationale}</AIParagraph> : null}
                  {suggestion.status === 'pending' ? (
                    <AIRow>
                      <AIButton label={copy.approve} onPress={() => decideSuggestion(suggestion, 'approve')} disabled={busy === `suggestion-${suggestion.id}`} />
                      <AIButton label={copy.reject} variant="danger" onPress={() => decideSuggestion(suggestion, 'reject')} disabled={busy === `suggestion-${suggestion.id}`} />
                    </AIRow>
                  ) : null}
                </AICard>
              )) : <AIEmpty text={copy.noSuggestions} />}
              <AINotice text={aiCopy(isFrench, 'L’IA propose, vous validez, puis l’Action Engine GoOn planifie l’action. Aucun envoi externe automatique.', 'AI suggests, you approve, then the GoOn Action Engine plans the action. No automatic external send.')} />
            </>
          ) : null}

          {section === 'reports' ? (
            <>
              <AISectionTitle>{copy.reports}</AISectionTitle>
              {reports.length ? reports.map((item) => (
                <AICard key={item.id || item.referenceId}>
                  <Text style={styles.cardTitle}>{item.meetingTitle || item.title}</Text>
                  <AIParagraph muted>{formatDate(item.generatedAt || item.createdAt, isFrench)}</AIParagraph>
                  <AIParagraph>{typeof item.summary === 'string' ? item.summary : item.summary?.whatHappened}</AIParagraph>
                  {(item.decisions || []).map((decision, index) => <Text key={`dec-${index}`} style={styles.listRow}>• {decision.decision}</Text>)}
                  {(item.myActions || []).map((action, index) => <Text key={`my-${index}`} style={styles.successText}>☐ {action.task}</Text>)}
                  {(item.othersActions || []).map((action, index) => <Text key={`other-${index}`} style={styles.listRow}>• {action.task} — {action.owner}</Text>)}
                  {(item.opportunities || []).map((opportunity, index) => <Text key={`op-${index}`} style={styles.successText}>+ {opportunity.label}</Text>)}
                  {(item.risks || []).map((risk, index) => <Text key={`rk-${index}`} style={styles.warningText}>! {risk.label}</Text>)}
                  {(item.recommendations || []).map((recommendation, index) => <Text key={`rec-${index}`} style={styles.listRow}>→ {recommendation}</Text>)}
                </AICard>
              )) : <AIEmpty text={copy.emptyReports} />}
            </>
          ) : null}

          {section === 'memory' ? (
            <>
              <AISectionTitle>{copy.memory}</AISectionTitle>
              <AICard>
                <AIInput value={memoryTitle} onChangeText={setMemoryTitle} placeholder={copy.memoryTitlePlaceholder} />
                <AIInput value={memoryContent} onChangeText={setMemoryContent} placeholder={copy.memoryContentPlaceholder} multiline />
                <AIRow>
                  {MEMORY_LEVELS.map((level) => (
                    <AIPill key={level.key} label={aiCopy(isFrench, level.fr, level.en)} active={memoryLevel === level.key} onPress={() => setMemoryLevel(level.key)} />
                  ))}
                </AIRow>
                <AIButton label={busy === 'memory' ? aiCopy(isFrench, 'Enregistrement…', 'Saving…') : copy.addMemory} onPress={addMemory} disabled={busy === 'memory'} />
              </AICard>
              {memories.length ? memories.map((memory) => (
                <AICard key={memory.id}>
                  <AIRow style={styles.between}>
                    <Text style={styles.cardTitle}>{memory.title}</Text>
                    <AIBadge label={aiCopy(isFrench, MEMORY_LEVELS.find((item) => item.key === memory.level)?.fr || 'Mémoire', MEMORY_LEVELS.find((item) => item.key === memory.level)?.en || 'Memory')} tone="brand" />
                  </AIRow>
                  <AIParagraph>{memory.content}</AIParagraph>
                  <AIButton label={copy.deleteMemory} variant="danger" onPress={() => removeMemory(memory)} disabled={busy === `delete-memory-${memory.id}`} />
                </AICard>
              )) : <AIEmpty text={copy.emptyMemory} />}
              {memories.length ? <AIButton label={copy.clearMemory} variant="danger" onPress={clearMemories} disabled={busy === 'clear-memory'} /> : null}

              <AISectionTitle>{copy.searchTitle}</AISectionTitle>
              <AICard>
                <AIInput value={searchQuery} onChangeText={setSearchQuery} placeholder={copy.searchPlaceholder} />
                <AIButton label={busy === 'search' ? aiCopy(isFrench, 'Recherche…', 'Searching…') : copy.searchAction} variant="ghost" onPress={runSearch} disabled={busy === 'search'} />
                {searchResult ? (
                  <>
                    <AIParagraph>{searchResult.answer}</AIParagraph>
                    {(searchResult.results || []).map((hit) => (
                      <View key={`${hit.sourceType}-${hit.sourceId}-${hit.title}`} style={styles.insightRow}>
                        <AIBadge label={hit.sourceType} tone="neutral" />
                        <Text style={styles.cardTitle}>{hit.title}</Text>
                        <AIParagraph muted>{hit.excerpt}</AIParagraph>
                        <Text style={styles.citationText}>{hit.citation}{hit.date ? ` · ${formatDate(hit.date, isFrench)}` : ''}</Text>
                      </View>
                    ))}
                  </>
                ) : null}
              </AICard>

              <AISectionTitle>{copy.privacy}</AISectionTitle>
              <AICard>
                <Text style={styles.subTitle}>{copy.privacyMode}</Text>
                <AIRow>
                  {PRIVACY_MODES.map((mode) => (
                    <AIPill
                      key={mode.key}
                      label={aiCopy(isFrench, mode.fr, mode.en)}
                      active={(assistant?.privacyMode || 'private') === mode.key}
                      onPress={() => savePrivacy(mode.key)}
                    />
                  ))}
                </AIRow>
                <Text style={styles.subTitle}>{aiCopy(isFrench, 'Permissions utilisateur', 'User permissions')}</Text>
                <AIRow>
                  {PERMISSION_LABELS.map((permission) => (
                    <AIPill
                      key={permission.key}
                      label={`${assistant?.permissions?.[permission.key] ? '✓ ' : '○ '}${aiCopy(isFrench, permission.fr, permission.en)}`}
                      active={Boolean(assistant?.permissions?.[permission.key])}
                      onPress={() => togglePermission(permission.key)}
                    />
                  ))}
                </AIRow>
                <AIButton label={busy === 'privacy' ? aiCopy(isFrench, 'Enregistrement…', 'Saving…') : copy.savePrivacy} variant="ghost" onPress={() => savePrivacy()} disabled={busy === 'privacy'} />
                <AIButton label={copy.deleteData} variant="danger" onPress={deleteHistory} disabled={busy === 'delete-all'} />
              </AICard>
            </>
          ) : null}

          {section === 'coach' ? (
            <>
              <AISectionTitle>{copy.coach}</AISectionTitle>
              {coach ? (
                <AICard>
                  <AIParagraph>{coach.summary}</AIParagraph>
                  <View style={styles.statGrid}>
                    <View style={styles.statCell}><AIStat label={aiCopy(isFrench, 'Productivité', 'Productivity')} value={`${coach.metrics?.productivityScore ?? '—'}/100`} tone="brand" /></View>
                    <View style={styles.statCell}><AIStat label={aiCopy(isFrench, 'Communication', 'Communication')} value={`${coach.metrics?.communicationScore ?? '—'}/100`} tone="info" /></View>
                    <View style={styles.statCell}><AIStat label={aiCopy(isFrench, 'Organisation', 'Organization')} value={`${coach.metrics?.organizationScore ?? '—'}/100`} tone="success" /></View>
                    <View style={styles.statCell}><AIStat label={aiCopy(isFrench, 'Suivi après réunion', 'Post-meeting follow-up')} value={`${Math.round((coach.metrics?.followUpRate || 0) * 100)}%`} tone="warning" /></View>
                  </View>
                  {(coach.strengths || []).map((item, index) => <Text key={`s-${index}`} style={styles.successText}>✓ {item}</Text>)}
                  {(coach.improvements || []).map((item, index) => <Text key={`i-${index}`} style={styles.warningText}>→ {item}</Text>)}
                  {(coach.recommendations || []).map((item, index) => <Text key={`c-${index}`} style={styles.listRow}>• {item.recommendation || item}</Text>)}
                </AICard>
              ) : <AIEmpty text={copy.noCoach} />}
              <AIButton label={busy === 'coach' ? aiCopy(isFrench, 'Analyse…', 'Analyzing…') : copy.coachGenerate} onPress={generateCoach} disabled={busy === 'coach'} />
            </>
          ) : null}
        </>
      )}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  tabScroll: { marginHorizontal: -20 },
  tabContent: { gap: 8, paddingLeft: 20, paddingRight: 36, paddingVertical: 2 },
  tabChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9,
    borderRadius: 999, backgroundColor: 'rgba(255, 255, 255, 0.16)', borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  tabChipActive: {
    backgroundColor: '#FFFFFF', borderColor: '#FFFFFF',
    shadowColor: '#2A0B45', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3,
  },
  tabText: { color: 'rgba(255, 255, 255, 0.94)', fontSize: 12, fontWeight: '700' },
  tabTextActive: { color: '#6A1FA0', fontWeight: '800' },
  tabBadge: {
    minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9,
    alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  tabBadgeActive: { backgroundColor: '#8B2FC9' },
  tabBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  captureCard: { borderColor: '#E4D5F4', backgroundColor: '#FBF8FF' },
  captureTitleRow: { flexShrink: 1 },
  captureDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#B9A7D6' },
  captureDotLive: { backgroundColor: '#E5484D' },
  assistantCard: {
    backgroundColor: '#6A1FA0', borderRadius: 22, padding: 18, overflow: 'hidden', gap: 12,
    shadowColor: '#3B0F5C', shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 6,
  },
  assistantCardOrb: {
    position: 'absolute', width: 170, height: 170, borderRadius: 85,
    backgroundColor: 'rgba(255, 255, 255, 0.12)', top: -80, right: -50,
  },
  assistantCardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  assistantAvatar: {
    width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.14)', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  assistantAvatarGlyph: { color: '#DDD6FE', fontSize: 19, fontWeight: '800' },
  assistantCardMeta: { flex: 1, minWidth: 0 },
  assistantCardName: { color: '#FFFFFF', fontSize: 17, fontWeight: '900', letterSpacing: -0.2 },
  assistantCardSub: { color: 'rgba(255, 255, 255, 0.78)', fontSize: 12, marginTop: 2 },
  personalChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.22)',
    borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4,
  },
  personalChipText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  assistantCardBody: { color: 'rgba(255, 255, 255, 0.90)', fontSize: 13, lineHeight: 20 },
  assistantTrustRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  trustChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.14)', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5,
  },
  trustChipText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  emptyState: {
    backgroundColor: '#FFFFFF', borderRadius: 22, padding: 24, alignItems: 'center', gap: 6,
    borderWidth: 1, borderColor: '#ECE8F6', shadowColor: '#1B1233', shadowOpacity: 0.05,
    shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 2,
  },
  emptyStateMuted: {
    backgroundColor: '#FFFFFF', borderRadius: 22, padding: 20, alignItems: 'center', gap: 5,
    borderWidth: 1, borderColor: '#ECE8F6',
  },
  emptyIconWrap: {
    width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#F2E9FA', marginBottom: 4,
  },
  emptyGlyph: { color: '#8B2FC9', fontSize: 20, fontWeight: '800' },
  emptyTitle: { color: MEETING_UI.text, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  emptyBody: { color: MEETING_UI.muted, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  ctaButton: { paddingVertical: 14, width: '100%' },
  between: { justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: MEETING_UI.text, fontSize: 15, fontWeight: '800', flexShrink: 1 },
  subTitle: { color: MEETING_UI.muted, fontSize: 12, fontWeight: '700', marginTop: 4 },
  listRow: { color: MEETING_UI.text, fontSize: 13, lineHeight: 19 },
  warningText: { color: MEETING_UI.warning, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  successText: { color: MEETING_UI.success, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  citationText: { color: MEETING_UI.muted, fontSize: 11, fontStyle: 'italic' },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statCell: { flexBasis: '47%', flexGrow: 1 },
  insightRow: { gap: 4, paddingTop: 8, borderTopWidth: 1, borderTopColor: MEETING_UI.border },
});
