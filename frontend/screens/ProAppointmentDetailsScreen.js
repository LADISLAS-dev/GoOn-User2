import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  SafeAreaView,
  StatusBar,
  Alert,
  TextInput,
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Linking,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import {
  AlertCircle,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleX,
  Clock3,
  FileText,
  MapPin,
  MessageCircle,
  Phone,
  Sparkles,
  Tag,
  Video,
  X,
} from 'lucide-react-native';
import {
  getAppointmentById,
  updateAppointmentStatus,
  getAppointmentAppreciations,
  submitAppointmentAppreciation,
  getCompanyById,
  sendMessageApi,
} from '../services/api';
import { useUser } from '../context/UserContext';
import { useLanguage } from '../context/LanguageContext';
// ─── Palette ─────────────────────────────────────────────────────────────────
const C = {
  bg: '#F7F4FB',
  card: '#FFFFFF',
  border: '#ECE4F5',
  separator: '#F1EAF8',
  label: '#7A6E8C',
  primary: '#8B2FC9',
  primaryDark: '#6A1FA0',
  primaryLight: '#F3E8FC',
  primarySoft: '#FAF5FF',
  success: '#15803D',
  successLight: '#E8F6EE',
  danger: '#C2410C',
  dangerLight: '#FDF0E9',
  warning: '#B45309',
  warningLight: '#FDF3E3',
  purple: '#6A1FA0',
  purpleLight: '#F3E8FC',
  gray: '#78757F',
  grayLight: '#F1EEF6',
  textPrimary: '#1A1026',
  textSecondary: '#6B6278',
  textTertiary: '#9B91AA',
};

// ─── Config ───────────────────────────────────────────────────────────────────
const STATUS_CONFIG = {
  pending:   { labelKey: 'statusPending',   color: C.warning, bg: C.warningLight, Icon: Clock3 },
  accepted:  { labelKey: 'statusAccepted',  color: C.success, bg: C.successLight, Icon: CheckCircle2 },
  rejected:  { labelKey: 'statusRejected',  color: C.danger,  bg: C.dangerLight,  Icon: CircleX },
  completed: { labelKey: 'statusCompleted', color: C.purple,  bg: C.purpleLight,  Icon: Sparkles },
  cancelled: { labelKey: 'statusCancelled', color: C.gray,    bg: C.grayLight,    Icon: X },
  no_show:   { labelKey: 'statusNoShow',    color: C.danger,  bg: C.dangerLight,  Icon: AlertCircle },
};

const TYPE_CONFIG = {
  video:     { labelKey: 'typeVideo',     Icon: Video },
  audio:     { labelKey: 'typeAudio',     Icon: Phone },
  in_person: { labelKey: 'typeInPerson',  Icon: Building2 },
  phone:     { labelKey: 'typePhone',     Icon: Phone },
  message:   { labelKey: 'typeMessage',   Icon: MessageCircle },
  appointment: { labelKey: 'appointmentsTitle', Icon: CalendarDays },
  booking:   { labelKey: 'appointmentsTitle', Icon: CalendarDays },
};

// '1 day' / '2 days' instead of the raw 'day(s)' marker.
function pluralizeDays(count, language) {
  const value = Number(count) || 0;
  if (language === 'fr') return `${value} ${value === 1 ? 'jour' : 'jours'}`;
  return `${value} ${value === 1 ? 'day' : 'days'}`;
}

const PRIORITY_CONFIG = {
  low:    { labelKey: 'priorityLow',    color: C.success },
  normal: { labelKey: 'priorityNormal', color: C.warning },
  high:   { labelKey: 'priorityHigh',   color: C.danger  },
};

const DATE_LOCALE_BY_LANGUAGE = {
  fr: 'fr-FR',
  en: 'en-US',
  es: 'es-ES',
  pt: 'pt-PT',
  zh: 'zh-CN',
  hi: 'hi-IN',
  ar: 'ar-SA',
  bn: 'bn-BD',
  ru: 'ru-RU',
  ja: 'ja-JP',
  de: 'de-DE',
  id: 'id-ID',
  ur: 'ur-PK',
};

const formatDisplayDate = (value, language) => {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString(DATE_LOCALE_BY_LANGUAGE[language] || 'en-US', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
};

const formatDisplayTime = (dateValue, timeValue, language) => {
  if (timeValue) return String(timeValue);
  if (!dateValue) return '—';
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleTimeString(DATE_LOCALE_BY_LANGUAGE[language] || 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
};

const URL_REGEX = /(https?:\/\/[^\s]+)/i;

function extractFirstHttpUrl(...values) {
  for (const value of values) {
    const text = String(value || '').trim();
    if (!text) continue;
    const direct = text.match(/^https?:\/\/\S+$/i);
    if (direct) return direct[0];
    const embedded = text.match(URL_REGEX);
    if (embedded) return embedded[0];
  }
  return '';
}

function buildDefaultVideoUrl(appointmentId) {
  const safeId = String(appointmentId || 'room')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48);
  return `https://meet.systemli.org/goone6-${safeId || 'room'}`;
}

function convertMeetingUrlToJitsi(value) {
  const text = String(value || '').trim();
  if (!text) return '';

  try {
    const normalized = /^https?:\/\//i.test(text)
      ? text
      : text.replace(/^org\.jitsi\.meet:\/\//i, 'https://meet.jit.si/');

    const parsed = new URL(normalized);
    const host = String(parsed.hostname || '').toLowerCase();

    if (host === 'framatalk.org' || host === 'meet.systemli.org' || host === 'meet.ffmuc.net' || host === 'meet.jit.si' || host.endsWith('.jit.si') || (host === 'talky.io' && parsed.pathname.startsWith('/room/'))) {
      const segments = String(parsed.pathname || '').split('/').filter(Boolean);
      const room = String(segments[segments.length - 1] || '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 90);

      if (!room) return '';
      return `https://meet.systemli.org/${room}`;
    }

    return parsed.toString();
  } catch (_) {
    return text;
  }
}

function normalizePhone(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const cleaned = text.replace(/[^\d+]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) {
    return `+${cleaned.slice(1).replace(/\+/g, '')}`;
  }
  return cleaned;
}

// ─── Sub-components ───────────────────────────────────────────────────────────
function SectionLabel({ text }) {
  return (
    <View style={styles.sectionLabelRow}>
      <View style={styles.sectionLabelBar} />
      <Text style={styles.sectionLabel}>{text.toUpperCase()}</Text>
    </View>
  );
}

function Card({ children }) {
  return <View style={styles.card}>{children}</View>;
}

function RowSeparator() {
  return <View style={styles.separator} />;
}

function InfoRow({ Icon, label, value, valueColor }) {
  return (
    <View style={styles.infoRow}>
      {Icon ? (
        <View style={styles.infoIconWrap}>
          <Icon size={17} color={C.primary} strokeWidth={2.2} />
        </View>
      ) : null}
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={[styles.infoValue, valueColor && { color: valueColor }]}>{value || '—'}</Text>
    </View>
  );
}

function CompletedBanner({ senderName }) {
  const { t } = useLanguage();
  return (
    <View style={styles.completedBanner}>
      <View style={styles.completedIconWrap}>
        <Sparkles size={24} color={C.primary} strokeWidth={2.2} />
      </View>
      <Text style={styles.completedTitle}>{t('appointmentFinalizedTitle', 'Rendez-vous finalisé')}</Text>
      <Text style={styles.completedSub}>{t('appointmentFinalizedTitle', 'Rendez-vous finalisé')} · {senderName}</Text>
    </View>
  );
}

// ─── Cancel Sheet ─────────────────────────────────────────────────────────────
// Modale inline (slide-up) pour saisir la raison d'annulation
function CancelSheet({ visible, onConfirm, onDismiss, updating }) {
  const slideAnim = useRef(new Animated.Value(300)).current;
  const fadeAnim  = useRef(new Animated.Value(0)).current;
  const [reason, setReason] = useState('');
  const { t, activeLanguage } = useLanguage();

  useEffect(() => {
    if (visible) {
      setReason('');
      Animated.parallel([
        Animated.timing(fadeAnim,  { toValue: 1, duration: 220, useNativeDriver: true }),
        Animated.spring(slideAnim, { toValue: 0, tension: 70, friction: 12, useNativeDriver: true }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(fadeAnim,  { toValue: 0, duration: 180, useNativeDriver: true }),
        Animated.timing(slideAnim, { toValue: 300, duration: 200, useNativeDriver: true }),
      ]).start();
    }
  }, [visible]);

  const QUICK_REASONS = useMemo(() => ([
    t('quickReason1'),
    t('quickReason2'),
    t('quickReason3'),
    t('quickReason4'),
  ]), [t, activeLanguage]);

  if (!visible) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Backdrop */}
      <Animated.View
        style={[styles.backdrop, { opacity: fadeAnim }]}
        pointerEvents="auto"
      >
        <TouchableOpacity style={StyleSheet.absoluteFill} onPress={onDismiss} activeOpacity={1} />
      </Animated.View>

      {/* Sheet */}
      <Animated.View
        style={[styles.sheet, { transform: [{ translateY: slideAnim }] }]}
        pointerEvents="auto"
      >
        {/* Handle */}
        <View style={styles.sheetHandle} />

        <Text style={styles.sheetTitle}>{t('cancelAppointmentSheet')}</Text>
        <Text style={styles.sheetSub}>
          {t('cancelSheetSub')}
        </Text>

        {/* Quick reasons */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.quickScroll}
          contentContainerStyle={styles.quickScrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {QUICK_REASONS.map(r => (
            <TouchableOpacity
              key={r}
              style={[styles.quickChip, reason === r && styles.quickChipSelected]}
              onPress={() => setReason(r)}
              activeOpacity={0.7}
            >
              <Text style={[styles.quickChipText, reason === r && styles.quickChipTextSelected]}>
                {r}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Free text */}
        <View style={styles.reasonInputWrap}>
          <TextInput
            style={styles.reasonInput}
            placeholder={t('cancelOtherReason', 'Autre raison…')}
            placeholderTextColor={C.textTertiary}
            value={reason}
            onChangeText={setReason}
            multiline
            maxLength={280}
          />
          {reason.length > 0 && (
            <Text style={styles.charCount}>{reason.length}/280</Text>
          )}
        </View>

        {/* Buttons */}
        <View style={styles.sheetActions}>
          <TouchableOpacity
            style={styles.sheetBtnCancel}
            onPress={onDismiss}
            activeOpacity={0.7}
          >
            <Text style={styles.sheetBtnCancelText}>{t('back', 'Retour')}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.sheetBtnConfirm, updating && styles.actionDisabled]}
            onPress={() => { Keyboard.dismiss(); onConfirm(reason.trim()); }}
            disabled={updating}
            activeOpacity={0.75}
          >
            {updating
              ? <ActivityIndicator color="#fff" size="small" />
              : <Text style={styles.sheetBtnConfirmText}>{t('confirmCancel', "Confirmer l'annulation")}</Text>
            }
          </TouchableOpacity>
        </View>
      </Animated.View>
    </View>
  );
}

// ─── Main Screen ──────────────────────────────────────────────────────────────
export default function AppointmentDetailsScreen({ route, navigation }) {
  const id = route?.params?.id || route?.params?.appointmentId;
  const { user, ensurePushReadyOrAlert } = useUser();
  const { t, language, activeLanguage } = useLanguage();

  const tr = (key, fallbackByLanguage) => {
    const translated = t(key);
    const normalizedLang = String(language || 'en').toLowerCase();
    const englishFallback = fallbackByLanguage?.en;

    if (translated !== key) {
      // If a non-English locale still returns the English UI copy,
      // prefer explicit localized fallback for this screen.
      if (
        normalizedLang !== 'en' &&
        englishFallback &&
        String(translated).trim() === String(englishFallback).trim()
      ) {
        return fallbackByLanguage?.[normalizedLang] || translated;
      }
      return translated;
    }

    return fallbackByLanguage?.[normalizedLang] || fallbackByLanguage?.en || key;
  };

  const localized = (fr, en) => (String(activeLanguage || language || 'en').toLowerCase() === 'fr' ? fr : en);

  const pickLocalized = (fallbackByLanguage) => {
    const normalizedLang = String(language || 'en').toLowerCase();
    return fallbackByLanguage?.[normalizedLang] || fallbackByLanguage?.en || '';
  };

  const [data, setData]           = useState(null);
  const [senderName, setSenderName] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [loading, setLoading]     = useState(true);
  const [updating, setUpdating]   = useState(false);
  const [showCancelSheet, setShowCancelSheet] = useState(false);
  const [appreciationLoading, setAppreciationLoading] = useState(false);
  const [appreciationSubmitting, setAppreciationSubmitting] = useState(false);
  const [myAppreciation, setMyAppreciation] = useState(null);
  const [otherAppreciation, setOtherAppreciation] = useState(null);
  const [appreciationSummary, setAppreciationSummary] = useState({ total: 0, likes: 0, dislikes: 0, averageRating: null });
  const [likedSelection, setLikedSelection] = useState(null);
  const [ratingSelection, setRatingSelection] = useState(0);
  const [commentInput, setCommentInput] = useState('');
  const [companyContactPhone, setCompanyContactPhone] = useState('');

  useEffect(() => { loadAppointment(); }, []);

  const loadAppreciations = async (appointmentId = id) => {
    try {
      setAppreciationLoading(true);
      const res = await getAppointmentAppreciations(appointmentId);
      const mine = res?.mine || null;
      const fromOther = res?.fromOther || null;

      setMyAppreciation(mine);
      setOtherAppreciation(fromOther);
      setAppreciationSummary(res?.summary || { total: 0, likes: 0, dislikes: 0, averageRating: null });
      setLikedSelection(typeof mine?.liked === 'boolean' ? mine.liked : null);
      setRatingSelection(typeof mine?.rating === 'number' ? mine.rating : 0);
      setCommentInput(String(mine?.comment || ''));
    } catch (e) {
      console.log('❌ APPRECIATION FETCH ERROR:', e.response?.data || e.message);
    } finally {
      setAppreciationLoading(false);
    }
  };

  const loadAppointment = async () => {
    try {
      const appointment = await getAppointmentById(id);
      setData(appointment);

      const companyId = appointment?.companyId?._id || appointment?.companyId;
      if (companyId) {
        try {
          const company = await getCompanyById(companyId);
          setCompanyContactPhone(company?.phone || '');
        } catch (companyErr) {
          console.log('⚠️ COMPANY FETCH WARNING:', companyErr?.response?.data || companyErr?.message);
        }
      }

      if (appointment.senderId?.name) {
        setSenderName(appointment.senderId.name);
        setSenderEmail(appointment.senderId.email || '');
      } else if (appointment.senderName) {
        setSenderName(appointment.senderName);
      } else {
        setSenderName(t('unknownSender', 'Unknown sender'));
      }

      if (String(appointment?.status || '').toLowerCase() === 'completed') {
        await loadAppreciations(appointment._id || id);
      }
    } catch (e) {
      console.log('❌ FETCH ERROR:', e.response?.data || e.message);
    } finally {
      setLoading(false);
    }
  };

  const submitAppreciation = async () => {
    if (typeof likedSelection !== 'boolean') {
      Alert.alert(t('info', 'Info'), t('chooseAppreciation', 'Choose first whether you liked it or not.'));
      return;
    }

    try {
      setAppreciationSubmitting(true);
      const res = await submitAppointmentAppreciation(id, {
        liked: likedSelection,
        rating: ratingSelection > 0 ? ratingSelection : undefined,
        comment: commentInput.trim(),
      });

      setMyAppreciation(res?.mine || null);
      setOtherAppreciation(res?.fromOther || null);
      setAppreciationSummary(res?.summary || { total: 0, likes: 0, dislikes: 0, averageRating: null });
      Alert.alert(
        t('appreciationThanks', 'Merci'),
        t('appreciationSaved', 'Votre appréciation a bien été enregistrée.'),
        [
          {
            text: t('back', 'Retour'),
            onPress: () => navigation.goBack(),
          },
        ]
      );
    } catch (e) {
      console.log('❌ APPRECIATION SUBMIT ERROR:', e.response?.data || e.message);
      Alert.alert(t('error', 'Erreur'), t('appreciationSaveError', "Impossible d'enregistrer votre appréciation."));
    } finally {
      setAppreciationSubmitting(false);
    }
  };

  // Mise à jour de statut simple (accept, reject, complete)
  const updateStatus = async (status) => {
    const config = {
      accepted:  { title: t('acceptQuestion', 'Accepter ce rendez-vous ?'), btn: t('validateBtn', 'Accepter'),  style: 'default'     },
      rejected:  { title: t('rejectQuestion', 'Refuser ce rendez-vous ?'),  btn: t('rejectBtn', 'Refuser'),     style: 'destructive'  },
      completed: { title: t('finalizeQuestion', 'Marquer comme finalisé ?'),btn: t('finalizeBtn', 'Finaliser'), style: 'default'      },
      no_show:   { title: localized('Marquer le client comme absent ?', 'Mark the client as a no-show?'), btn: localized('Absence', 'No-show'), style: 'destructive' },
    }[status];
    if (!config) return;

    Alert.alert(config.title, t('updateStatusBody', 'Cette action mettra à jour le statut du rendez-vous.'), [
      { text: t('cancel', 'Annuler'), style: 'cancel' },
      {
        text: config.btn,
        style: config.style,
        onPress: async () => {
          const canSend = await ensurePushReadyOrAlert({ source: `appointment-status-${status}` });
          if (!canSend) {
            navigation.navigate('NotificationLabs');
            return;
          }

          setUpdating(true);
          try {
            const updatedAppointment = await updateAppointmentStatus(id, status);
            setData(prev => ({ ...prev, ...(updatedAppointment || {}), status }));
                if (status === 'completed') {
                  await loadAppreciations(id);
                }
          } catch (e) {
            console.log('❌ UPDATE ERROR:', e.response?.data || e.message);
            Alert.alert(t('error', 'Erreur'), t('statusUpdateError', 'Impossible de mettre à jour le statut.'));
          } finally {
            setUpdating(false);
          }
        },
      },
    ]);
  };

  // Annulation avec raison
  const handleCancelConfirm = async (reason) => {
    const canSend = await ensurePushReadyOrAlert({ source: 'appointment-cancel' });
    if (!canSend) {
      navigation.navigate('NotificationLabs');
      return;
    }

    setUpdating(true);
    try {
      await updateAppointmentStatus(id, 'cancelled', { cancellationReason: reason });
      setData(prev => ({ ...prev, status: 'cancelled', cancellationReason: reason }));
      setShowCancelSheet(false);
    } catch (e) {
      console.log('❌ CANCEL ERROR:', e.response?.data || e.message);
      Alert.alert(t('error', 'Erreur'), t('cancelError', "Impossible d'annuler le rendez-vous."));
    } finally {
      setUpdating(false);
    }
  };

  // ── Loading ────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" color={C.primary} />
        <Text style={styles.loadingText}>{t('loadingText', 'Loading…')}</Text>
      </SafeAreaView>
    );
  }

  if (!data) {
    return (
      <SafeAreaView style={styles.centered}>
        <Text style={styles.errorIcon}>📭</Text>
        <Text style={styles.errorTitle}>{t('notFound', 'Introuvable')}</Text>
        <Text style={styles.errorSub}>{t('appointmentNotFound', "Ce rendez-vous n'existe pas ou a été supprimé.")}</Text>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Text style={styles.backBtnText}>{t('back', 'Retour')}</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const statusCfg   = {
    ...(STATUS_CONFIG[data.status] || STATUS_CONFIG.pending),
    label: data.status === 'no_show'
      ? localized('Absence', 'No-show')
      : t((STATUS_CONFIG[data.status] || STATUS_CONFIG.pending).labelKey),
  };
  const typeCfgRaw  = TYPE_CONFIG[data.type] || { labelKey: null, Icon: CalendarDays };
  const typeCfg     = { ...typeCfgRaw, label: typeCfgRaw.labelKey ? t(typeCfgRaw.labelKey) : (data.type || '—') };
  const StatusIcon  = statusCfg.Icon || Clock3;
  const TypeIcon    = typeCfg.Icon || CalendarDays;
  const priorityCfgRaw = PRIORITY_CONFIG[data.priority] || PRIORITY_CONFIG.normal;
  const priorityCfg = { ...priorityCfgRaw, label: t(priorityCfgRaw.labelKey) };
  const displayDate = formatDisplayDate(data.date, activeLanguage);
  const displayTime = formatDisplayTime(data.date, data.time, activeLanguage);

  const isPending   = data.status === 'pending';
  const isAccepted  = data.status === 'accepted';
  const isRejected  = data.status === 'rejected';
  const isCompleted = data.status === 'completed';
  const isCancelled = data.status === 'cancelled';
  const hasOnlinePayment = ['stripe', 'paypal'].includes(data.paymentMethod);
  const paymentNeedsAuthorization = hasOnlinePayment && !['authorized', 'paid'].includes(data.paymentStatus);

  // Bouton annuler visible si pending ou accepted (pas encore terminé)
  const canCancel = isPending || isAccepted;
  const heroPriceMinor = data.serviceTotalMinor > 0 ? data.serviceTotalMinor : data.totalMinor;

  const senderIdValue = String(data.senderId?._id || data.senderId || '');
  const receiverIdValue = String(data.receiverId?._id || data.receiverId || '');
  const companyIdValue = String(data.companyId?._id || data.companyId || route?.params?.companyId || '');
  const currentUserId = String(user?._id || '');
  const isCurrentUserSender = currentUserId === senderIdValue;
  const isBusinessViewer = Boolean(currentUserId && senderIdValue && currentUserId !== senderIdValue);
  const otherParticipantId = isCurrentUserSender ? receiverIdValue : senderIdValue;
  const otherParticipantName = isCurrentUserSender
    ? (data.receiverId?.name || tr('otherParticipant', { fr: 'Autre participant', en: 'Other participant', es: 'Otro participante', pt: 'Outro participante', zh: '对方', hi: 'दूसरा प्रतिभागी', ar: 'المشارك الآخر', bn: 'অন্য অংশগ্রহণকারী', ru: 'Другой участник', ja: '相手', de: 'Anderer Teilnehmer', id: 'Peserta lain', ur: 'دوسرا شریک' }))
    : (data.senderId?.name || senderName || tr('otherParticipant', { fr: 'Autre participant', en: 'Other participant', es: 'Otro participante', pt: 'Outro participante', zh: '对方', hi: 'दूसरा प्रतिभागी', ar: 'المشارك الآخر', bn: 'অন্য অংশগ্রহণকারী', ru: 'Другой участник', ja: '相手', de: 'Anderer Teilnehmer', id: 'Peserta lain', ur: 'دوسرا شریک' }));
  const mySavedAt = myAppreciation?.updatedAt || myAppreciation?.createdAt;

  const initials = senderName
    .split(' ')
    .map(w => w[0])
    .filter(Boolean)
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const detectedVideoUrl = extractFirstHttpUrl(data.location, data.note, data.message);
  const detectedUniversalUrl = convertMeetingUrlToJitsi(detectedVideoUrl);
  const isAudioCall = data.type === 'audio';
  const videoMeetingUrl = (data.type === 'video' || isAudioCall)
    ? (detectedUniversalUrl || buildDefaultVideoUrl(id))
    : detectedUniversalUrl;
  const companyPhone = normalizePhone(companyContactPhone || ((isAudioCall || data.type === 'video') ? '' : data.location));

  const notifyParticipantWithMeetLink = async () => {
    if (!videoMeetingUrl || !companyIdValue || !otherParticipantId) return;
    if (!currentUserId || otherParticipantId === currentUserId) return;

    try {
      const inviterName = String(user?.name || tr('aParticipant', { fr: 'Un participant', en: 'A participant', es: 'Un participante', pt: 'Um participante', zh: '一位参与者', hi: 'एक प्रतिभागी', ar: 'أحد المشاركين', bn: 'একজন অংশগ্রহণকারী', ru: 'Участник', ja: '参加者', de: 'Ein Teilnehmer', id: 'Seorang peserta', ur: 'ایک شریک' }));
      const inviteText = isAudioCall
        ? `🎧 ${inviterName} vous invite a rejoindre un appel audio: ${videoMeetingUrl}`
        : `🎥 ${inviterName} vous invite a rejoindre la visioconference: ${videoMeetingUrl}`;

      await sendMessageApi({
        companyId: companyIdValue,
        receiverId: otherParticipantId,
        text: inviteText,
      });
    } catch (err) {
      // The call should still open even if invite message fails.
      console.log('⚠️ VIDEO INVITE MESSAGE ERROR:', err?.response?.data || err?.message);
    }
  };

  const openVideoCallInApp = async () => {
    if (!videoMeetingUrl) {
      Alert.alert(t('videoLinkUnavailable', 'Link unavailable'), t('noVideoLink', 'No video link found for this appointment.'));
      return;
    }

    await notifyParticipantWithMeetLink();

    const roomLabel = data?.title
      ? String(data.title)
      : (isAudioCall
        ? t('audioCallTitle', 'Audio call')
        : tr('videoAppointmentLabel', { fr: 'Rendez-vous video', en: 'Video appointment', es: 'Cita en video', pt: 'Consulta em video', zh: '视频预约', hi: 'वीडियो अपॉइंटमेंट', ar: 'موعد فيديو', bn: 'ভিডিও অ্যাপয়েন্টমেন্ট', ru: 'Видео-встреча', ja: 'ビデオ予約', de: 'Video-Termin', id: 'Janji video', ur: 'ویڈیو اپائنٹمنٹ' }));
    const parentNav = navigation.getParent?.();
    const rootNav = parentNav?.getParent?.() || parentNav || navigation;

    if (!rootNav?.navigate) {
      Alert.alert(t('navigationUnavailable', 'Navigation unavailable'), t('openVideoCallUnavailable', 'Unable to open the video call in the app.'));
      return;
    }

    rootNav.navigate('VideoCall', {
      meetingUrl: videoMeetingUrl,
      roomLabel,
      callType: isAudioCall ? 'audio' : 'video',
    });
  };

  const quickActions = [
    {
      key: 'video',
      visible: !isAudioCall && (data.type === 'video' || Boolean(videoMeetingUrl)),
      Icon: Video,
      label: t('joinVideoCall', 'Join video call'),
      sublabel: videoMeetingUrl ? t('openVideoCallInApp', 'Open the video conference in the app') : t('videoLinkUnavailable', 'Link unavailable'),
      tone: 'primary',
      disabled: !videoMeetingUrl,
      onPress: openVideoCallInApp,
    },
    {
      key: 'audio',
      visible: isAudioCall,
      Icon: Phone,
      label: t('joinAudioLabel', 'Join audio call'),
      sublabel: videoMeetingUrl ? t('openAudioInApp', 'Opens the audio call in the app') : t('videoLinkUnavailable', 'Link unavailable'),
      tone: 'primary',
      disabled: !videoMeetingUrl,
      onPress: openVideoCallInApp,
    },
    {
      key: 'phone',
      visible: data.type === 'phone' || Boolean(companyPhone),
      Icon: Phone,
      label: t('callLabel', 'Call'),
      sublabel: companyPhone ? `${t('phoneLabel', 'Number')}: ${companyPhone}` : t('phoneUnavailable', 'Number unavailable'),
      tone: 'success',
      disabled: !companyPhone,
      onPress: async () => {
        if (!companyPhone) {
          Alert.alert(t('phoneUnavailable', 'Number unavailable'), t('phoneUnavailableBody', 'No phone number is associated with this company.'));
          return;
        }
        const phoneUrl = `tel:${companyPhone}`;
        try {
          const canOpen = await Linking.canOpenURL(phoneUrl);
          if (!canOpen) throw new Error('cannot-open-phone-url');
          await Linking.openURL(phoneUrl);
        } catch (err) {
          Alert.alert(t('callFailedTitle', 'Unable to start the call'), t('callFailedBody', 'Check that your device allows phone calls.'));
        }
      },
    },
    {
      key: 'message',
      visible: data.type === 'message' || Boolean(otherParticipantId),
      Icon: MessageCircle,
      label: tr('openConversation', { fr: 'Ouvrir la conversation', en: 'Open conversation', es: 'Abrir conversacion', pt: 'Abrir conversa', zh: '打开对话', hi: 'बातचीत खोलें', ar: 'افتح المحادثة', bn: 'কথোপকথন খুলুন', ru: 'Открыть диалог', ja: '会話を開く', de: 'Konversation offnen', id: 'Buka percakapan', ur: 'گفتگو کھولیں' }),
      sublabel: `${tr('chatWith', { fr: 'Discuter avec', en: 'Chat with', es: 'Chatear con', pt: 'Conversar com', zh: '与其聊天', hi: 'इनसे चैट करें', ar: 'الدردشة مع', bn: 'এর সাথে চ্যাট করুন', ru: 'Чат с', ja: '次の相手とチャット', de: 'Chatten mit', id: 'Mengobrol dengan', ur: 'کے ساتھ چیٹ کریں' })} ${otherParticipantName}`,
      tone: 'neutral',
      disabled: !otherParticipantId,
      onPress: () => {
        if (!otherParticipantId) {
          Alert.alert(t('conversationUnavailable', 'Conversation unavailable'), t('conversationRecipientUnavailable', 'Unable to identify the recipient for this appointment.'));
          return;
        }

        const params = {
          selectedUserId: String(otherParticipantId),
          selectedUserName: otherParticipantName,
          companyId: companyIdValue || undefined,
        };

        const parent = navigation.getParent?.();
        if (parent?.navigate) {
          parent.navigate('Messages', params);
          return;
        }

        navigation.navigate('MainTabs', {
          companyId: companyIdValue || undefined,
          currentUserId,
          screen: 'Messages',
          params,
        });
      },
    },
  ].filter((action) => action.visible);

  const canJoinVideoCall = (data.type === 'video' || isAudioCall) && !isCancelled && !isRejected;
  const joinCallLabel = isAudioCall
    ? tr('joinAudioBtn', { fr: 'Passer en appel audio', en: 'Join audio call', ja: '音声通話に参加' })
    : tr('joinVideoCall', { fr: 'Passer en appel video', en: 'Join video call', ja: 'ビデオ通話に参加' });
  const handleJoinVideoCall = () => {
    openVideoCallInApp();
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <SafeAreaView style={styles.safe}>
        <StatusBar barStyle="dark-content" />

        {/* Nav Bar */}
        <View style={styles.navBar}>
          <View style={styles.navSide}>
            <TouchableOpacity
              style={styles.navBackRow}
              onPress={() => navigation.goBack()}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <ChevronLeft size={22} color={C.primary} strokeWidth={2.4} />
              <Text style={styles.navBack}>{String(t('navBack', 'Retour')).replace(/^[‹<\s]+/, '')}</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.navTitle} numberOfLines={1}>{t('appointmentsTitle', 'Rendez-vous')}</Text>
          {/* Bouton annuler dans la nav si possible */}
          <View style={[styles.navSide, styles.navSideRight]}>
            {canCancel ? (
              <TouchableOpacity
                onPress={() => setShowCancelSheet(true)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Text style={styles.navCancel}>{t('cancelLabel', 'Annuler')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* ── Hero ── */}
          <View style={styles.heroCard}>
            <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
              <Defs>
                <LinearGradient id="appointmentHeroGradient" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0" stopColor="#8B2FC9" />
                  <Stop offset="1" stopColor="#6A1FA0" />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill="url(#appointmentHeroGradient)" />
            </Svg>
            <View pointerEvents="none" style={styles.heroOrbA} />
            <View pointerEvents="none" style={styles.heroOrbB} />
            <View style={styles.heroTopRow}>
              <View style={styles.statusBadge}>
                <StatusIcon size={14} color="#FFFFFF" strokeWidth={2.4} />
                <Text style={styles.statusText}>{statusCfg.label}</Text>
              </View>
              {heroPriceMinor > 0 ? (
                <View style={styles.heroPricePill}>
                  <Text style={styles.heroPrice}>{(heroPriceMinor / 100).toFixed(2)} {data.currency || 'USD'}</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.heroTitle}>{data.title || tr('appointmentsTitle', { fr: 'Rendez-vous', en: 'Appointments', ja: '予約' })}</Text>
            <View style={styles.heroMetaRow}>
              <TypeIcon size={16} color="rgba(255,255,255,0.85)" strokeWidth={2.2} />
              <Text style={styles.heroMetaText}>{typeCfg.label}</Text>
            </View>
            <View style={styles.heroDivider} />
            <View style={styles.heroInfoRow}>
              <CalendarDays size={17} color="rgba(255,255,255,0.85)" strokeWidth={2.2} />
              <Text style={styles.heroInfoText}>{displayDate}</Text>
            </View>
            <View style={styles.heroInfoRow}>
              <Clock3 size={17} color="rgba(255,255,255,0.85)" strokeWidth={2.2} />
              <Text style={styles.heroInfoText}>{displayTime}</Text>
            </View>
            {senderName ? (
              <View style={styles.heroInfoRow}>
                <View style={styles.heroAvatar}>
                  <Text style={styles.heroAvatarText}>{initials || '?'}</Text>
                </View>
                <Text style={styles.heroInfoText} numberOfLines={1}>{senderName}</Text>
              </View>
            ) : null}
          </View>

          {data.serviceTotalMinor > 0 && data.depositMinor > 0 ? (
            <>
              <SectionLabel text={localized('Paiement', 'Payment')} />
              <Card>
                <View style={styles.depositRow}>
                  <Text style={styles.depositLabel}>{localized('Total du service', 'Service total')}</Text>
                  <Text style={styles.depositValue}>{(data.serviceTotalMinor / 100).toFixed(2)} {data.currency || 'USD'}</Text>
                </View>
                <RowSeparator />
                <View style={styles.depositRow}>
                  <Text style={styles.depositLabel}>{data.totalMinor > 0 ? localized('Acompte en ligne', 'Online deposit') : localized('Acompte demandé', 'Deposit required')}</Text>
                  <Text style={styles.depositValue}>{((data.depositMinor || data.totalMinor) / 100).toFixed(2)} {data.currency || 'USD'}</Text>
                </View>
                <RowSeparator />
                <View style={styles.depositRow}>
                  <Text style={styles.depositLabel}>{localized('Reste à payer sur place', 'Remaining on site')}</Text>
                  <Text style={[styles.depositValue, { color: C.success }]}>{Math.max(0, data.serviceTotalMinor - (data.depositMinor || data.totalMinor)) > 0 ? `${(Math.max(0, data.serviceTotalMinor - (data.depositMinor || data.totalMinor)) / 100).toFixed(2)} ${data.currency || 'USD'}` : localized('Payé en totalité', 'Paid in full')}</Text>
                </View>
              </Card>
            </>
          ) : null}

          {data.serviceSelection?.name ? (
            <>
              <SectionLabel text={t('requestedService', 'Prestation demandée')} />
              <Card>
                <View style={styles.serviceSelectionRow}>
                  {data.serviceSelection.selectedImage ? <Image source={{ uri: data.serviceSelection.selectedImage }} style={styles.serviceSelectionImage} /> : null}
                  <View style={styles.serviceSelectionCopy}>
                    <Text style={styles.serviceSelectionName}>{data.serviceSelection.name}</Text>
                    {data.serviceSelection.categoryId ? <Text style={styles.serviceSelectionMeta}>{data.serviceSelection.categoryId}</Text> : null}
                    {Number(data.serviceSelection.price) > 0 ? <Text style={styles.serviceSelectionPrice}>${Number(data.serviceSelection.price).toFixed(2)}</Text> : null}
                    {data.serviceSelection.selectedImage ? <Text style={styles.serviceSelectionMeta}>{t('selectedServicePhoto', 'Photo choisie par le client')}</Text> : null}
                  </View>
                </View>
                {hasOnlinePayment ? (
                  <View style={[styles.paymentStatusNotice, paymentNeedsAuthorization && styles.paymentStatusNoticePending]}>
                    <Text style={styles.paymentStatusNoticeText}>
                      {paymentNeedsAuthorization
                        ? tr('appointmentPaymentAwaiting', { fr: 'Le client doit terminer l’autorisation du paiement avant confirmation.', en: 'The client must finish authorizing payment before confirmation.' })
                        : data.paymentStatus === 'paid'
                          ? tr('appointmentPaymentCaptured', { fr: 'Paiement prélevé après confirmation.', en: 'Payment captured after confirmation.' })
                          : tr('appointmentPaymentAuthorized', { fr: 'Paiement autorisé; il sera prélevé à la confirmation.', en: 'Payment authorized; it will be captured when you confirm.' })}
                    </Text>
                  </View>
                ) : null}
              </Card>
            </>
          ) : null}

          {data.rentalDetails?.pickupAt ? (
            <>
              <SectionLabel text={tr('vehicleRentalDetails', { fr: 'Détails de location', en: 'Rental details' })} />
              <Card>
                <View style={styles.messageBlock}>
                  <Text style={styles.messageBlockLabel}>{tr('pickupLabel', { fr: 'Prise en charge', en: 'Pick-up' })}</Text>
                  <Text style={styles.messageText}>{formatDisplayDate(data.rentalDetails.pickupAt, activeLanguage)} · {formatDisplayTime(data.rentalDetails.pickupAt, '', activeLanguage)}</Text>
                </View>
                <RowSeparator />
                <View style={styles.messageBlock}>
                  <Text style={styles.messageBlockLabel}>{tr('returnLabel', { fr: 'Retour du véhicule', en: 'Vehicle return' })}</Text>
                  <Text style={styles.messageText}>{formatDisplayDate(data.rentalDetails.returnAt, activeLanguage)} · {formatDisplayTime(data.rentalDetails.returnAt, '', activeLanguage)}</Text>
                </View>
                {data.rentalDetails.pickupLocation ? (
                  <>
                    <RowSeparator />
                    <View style={styles.messageBlock}>
                      <Text style={styles.messageBlockLabel}>{tr('pickupLocationLabel', { fr: 'Lieu de prise en charge', en: 'Pick-up location' })}</Text>
                      <Text style={styles.messageText}>{data.rentalDetails.pickupLocation}</Text>
                    </View>
                  </>
                ) : null}
                {data.rentalDetails.rentalDays ? (
                  <Text style={styles.serviceSelectionMeta}>
                    {pluralizeDays(data.rentalDetails.rentalDays, activeLanguage)}
                    {data.totalMinor > 0 ? ` · ${(data.totalMinor / 100).toFixed(2)} ${data.currency || 'USD'}` : ''}
                  </Text>
                ) : null}
              </Card>
            </>
          ) : null}

          {/* ── Banners de statut final ── */}
          {isCompleted && <CompletedBanner senderName={senderName} />}

          {isCompleted && (
            <>
              <SectionLabel text={tr('bilateralAppreciation', { fr: 'Appreciation bilaterale', en: 'Bilateral appreciation', es: 'Apreciacion bilateral', pt: 'Apreciacao bilateral', zh: '双向评价', hi: 'द्विपक्षीय सराहना', ar: 'تقييم متبادل', bn: 'দ্বিপাক্ষিক মূল্যায়ন', ru: 'Взаимная оценка', ja: '相互評価', de: 'Beidseitige Bewertung', id: 'Apresiasi dua arah', ur: 'دو طرفہ تعریف' })} />
              <Card>
                <View style={styles.messageBlock}>
                  <Text style={styles.messageBlockLabel}>{t('feedbackSection', 'Votre retour')}</Text>
                  <Text style={styles.messageText}>{t('appreciationInfo', "Donnez votre appréciation sur l'expérience.")} {otherParticipantName}</Text>
                </View>

                <RowSeparator />

                <View style={styles.appreciationLikeRow}>
                  <TouchableOpacity
                    style={[
                      styles.appreciationChoice,
                      likedSelection === true && styles.appreciationChoiceActiveGood,
                    ]}
                    onPress={() => setLikedSelection(true)}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.appreciationChoiceText, likedSelection === true && styles.appreciationChoiceTextActiveGood]}>👍 {t('likedYes', "J'ai aimé")}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.appreciationChoice,
                      likedSelection === false && styles.appreciationChoiceActiveBad,
                    ]}
                    onPress={() => setLikedSelection(false)}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.appreciationChoiceText, likedSelection === false && styles.appreciationChoiceTextActiveBad]}>👎 {t('likedNo', 'Pas satisfait')}</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.appreciationRatingRow}>
                  {[1, 2, 3, 4, 5].map((star) => {
                    const active = star <= ratingSelection;
                    return (
                      <TouchableOpacity
                        key={star}
                        onPress={() => setRatingSelection(star)}
                        style={styles.starBtn}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.starText, active && styles.starTextActive]}>★</Text>
                      </TouchableOpacity>
                    );
                  })}
                  {ratingSelection > 0 ? (
                    <TouchableOpacity onPress={() => setRatingSelection(0)}>
                      <Text style={styles.clearRatingText}>{t('clearRatingBtn', 'Effacer')}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                <View style={styles.appreciationCommentWrap}>
                  <TextInput
                    style={styles.appreciationCommentInput}
                    value={commentInput}
                    onChangeText={setCommentInput}
                    placeholder={t('commentPlaceholder', 'Commentaire (optionnel, 300 max)')}
                    placeholderTextColor={C.textTertiary}
                    multiline
                    maxLength={300}
                    textAlignVertical="top"
                  />
                  <Text style={styles.charCount}>{commentInput.length}/300</Text>
                </View>

                <TouchableOpacity
                  style={[styles.appreciationSubmitBtn, appreciationSubmitting && styles.actionDisabled]}
                  onPress={submitAppreciation}
                  disabled={appreciationSubmitting}
                  activeOpacity={0.85}
                >
                  {appreciationSubmitting
                    ? <ActivityIndicator color="#fff" size="small" />
                    : <Text style={styles.appreciationSubmitBtnText}>{myAppreciation ? t('updateAppreciation', 'Mettre à jour mon appréciation') : t('sendAppreciation', 'Envoyer mon appréciation')}</Text>
                  }
                </TouchableOpacity>

                {mySavedAt ? (
                  <Text style={styles.appreciationMetaText}>{tr('lastSentLabel', { fr: 'Dernier envoi :', en: 'Your last send:', es: 'Ultimo envio:', pt: 'Ultimo envio:', zh: '最近发送：', hi: 'अंतिम भेजा गया:', ar: 'آخر إرسال:', bn: 'সর্বশেষ পাঠানো:', ru: 'Последняя отправка:', ja: '最終送信:', de: 'Letzte Sendung:', id: 'Pengiriman terakhir:', ur: 'آخری ارسال:' })} {new Date(mySavedAt).toLocaleString(DATE_LOCALE_BY_LANGUAGE[activeLanguage] || 'en-US')}</Text>
                ) : null}
              </Card>

              <SectionLabel text={pickLocalized({ fr: 'Retour recu', en: 'Received feedback', es: 'Comentarios recibidos', pt: 'Feedback recebido', zh: '收到的反馈', hi: 'प्राप्त प्रतिक्रिया', ar: 'الملاحظات المستلمة', bn: 'প্রাপ্ত প্রতিক্রিয়া', ru: 'Полученный отзыв', ja: '受け取った評価', de: 'Erhaltenes Feedback', id: 'Umpan balik diterima', ur: 'موصولہ رائے' })} />
              <Card>
                {appreciationLoading ? (
                  <View style={{ padding: 16 }}>
                    <ActivityIndicator color={C.primary} />
                  </View>
                ) : otherAppreciation ? (
                  <View style={styles.receivedAppreciationWrap}>
                    <Text style={styles.receivedAppreciationTitle}>
                      {(otherAppreciation?.reviewerId?.name || tr('otherParticipant', { fr: 'Autre participant', en: 'Other participant', es: 'Otro participante', pt: 'Outro participante', zh: '对方', hi: 'दूसरा प्रतिभागी', ar: 'المشارك الآخر', bn: 'অন্য অংশগ্রহণকারী', ru: 'Другой участник', ja: '相手', de: 'Anderer Teilnehmer', id: 'Peserta lain', ur: 'دوسرا شریک' }))} {tr('leftAReviewSuffix', { fr: 'a laisse un avis', en: 'left a review', es: 'dejo una opinion', pt: 'deixou uma avaliacao', zh: '留下了评价', hi: 'ने समीक्षा छोड़ी', ar: 'ترك تقييماً', bn: 'একটি রিভিউ দিয়েছেন', ru: 'оставил отзыв', ja: 'がレビューを投稿しました', de: 'hat eine Bewertung hinterlassen', id: 'memberikan ulasan', ur: 'نے جائزہ دیا' })}
                    </Text>
                    <Text style={styles.receivedAppreciationBadge}>
                      {otherAppreciation.liked ? `👍 ${t('positiveReview', 'Positive review')}` : `👎 ${t('negativeReview', 'Negative review')}`}
                    </Text>
                    {typeof otherAppreciation?.rating === 'number' ? (
                      <Text style={styles.receivedAppreciationRating}>{t('ratingLabel', 'Rating')}: {otherAppreciation.rating}/5</Text>
                    ) : null}
                    {otherAppreciation?.comment ? (
                      <Text style={styles.receivedAppreciationComment}>{otherAppreciation.comment}</Text>
                    ) : (
                      <Text style={styles.receivedAppreciationEmpty}>{t('noCommentAdded', 'Aucun commentaire ajouté.')}</Text>
                    )}
                  </View>
                ) : (
                  <View style={styles.receivedAppreciationWrap}>
                    <Text style={styles.receivedAppreciationEmpty}>{t('otherPartyPending', "L'autre partie n'a pas encore envoyé son appréciation.")}</Text>
                  </View>
                )}

                <RowSeparator />

                <View style={styles.appreciationSummaryRow}>
                  <Text style={styles.appreciationSummaryText}>👍 {appreciationSummary.likes}</Text>
                  <Text style={styles.appreciationSummaryText}>👎 {appreciationSummary.dislikes}</Text>
                  <Text style={styles.appreciationSummaryText}>
                    ⭐ {appreciationSummary.averageRating !== null ? appreciationSummary.averageRating : '—'}
                  </Text>
                </View>
              </Card>
            </>
          )}

          {isCancelled && (
            <View style={styles.cancelledBanner}>
              <View style={styles.answeredRow}>
                <X size={18} color={C.gray} strokeWidth={2.4} />
                <Text style={styles.cancelledTitle}>{t('cancelledTitle', 'Appointment cancelled')}</Text>
              </View>
              {data.cancellationReason ? (
                <View style={styles.cancelledReasonBox}>
                  <Text style={styles.cancelledReasonLabel}>{t('cancellationReason', 'Cancellation reason')}</Text>
                  <Text style={styles.cancelledReasonText}>{data.cancellationReason}</Text>
                </View>
              ) : (
                  <Text style={styles.cancelledNoReason}>{t('noReasonGiven', 'No reason provided.')}</Text>
              )}
            </View>
          )}

          {/* ── Expéditeur ── */}
          <SectionLabel text={t('fromSection', 'From')} />
          <Card>
            <View style={styles.senderRow}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{initials || '?'}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.senderName}>{senderName}</Text>
                {senderEmail ? <Text style={styles.senderSub}>{senderEmail}</Text> : null}
              </View>
            </View>
          </Card>

          {/* ── Détails ── */}
          <SectionLabel text={t('detailsSection', 'Details')} />
          <Card>
            <InfoRow Icon={FileText} label={t('infoSubject', 'Objet')}    value={data.title || t('appointmentsTitle', 'Rendez-vous')} />
            <RowSeparator />
            <InfoRow Icon={CalendarDays} label={t('infoDate', 'Date')}         value={displayDate} />
            <RowSeparator />
            <InfoRow Icon={Clock3} label={t('infoTime', 'Heure')}        value={displayTime} />
            <RowSeparator />
            <InfoRow Icon={Clock3} label={t('infoDuration', 'Durée')}   value={data.duration || '—'} />
            <RowSeparator />
            <InfoRow Icon={MapPin} label={t('infoLocation', 'Lieu')}     value={data.location || t('locationNotSpecified', 'Non précisé')} />
            <RowSeparator />
            <InfoRow Icon={Tag} label={t('infoType', 'Type')}         value={typeCfg.label} />
            <RowSeparator />
            <InfoRow
              Icon={AlertCircle}
              label={t('infoPriority', 'Priorité')}
              value={priorityCfg.label}
              valueColor={priorityCfg.color}
            />
          </Card>

          {quickActions.length > 0 && (
            <>
              <SectionLabel text={t('quickAccessSection', 'Quick access')} />
              <Card>
                {quickActions.map((action, index) => (
                  <React.Fragment key={action.key}>
                    {index > 0 && <RowSeparator />}
                    <TouchableOpacity
                      style={[
                        styles.quickActionRow,
                        action.disabled && styles.actionDisabled,
                      ]}
                      onPress={action.onPress}
                      disabled={action.disabled || updating}
                      activeOpacity={0.75}
                    >
                      <View style={[
                        styles.quickActionIconWrap,
                        action.tone === 'primary' && styles.quickActionIconPrimary,
                        action.tone === 'success' && styles.quickActionIconSuccess,
                        action.tone === 'neutral' && styles.quickActionIconNeutral,
                      ]}>
                        <action.Icon
                          size={17}
                          strokeWidth={2.2}
                          color={action.tone === 'primary' ? C.primary : action.tone === 'success' ? C.success : C.textSecondary}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.quickActionLabel}>{action.label}</Text>
                        <Text style={styles.quickActionSubLabel}>{action.sublabel}</Text>
                      </View>
                      <ChevronRight size={20} color={C.textTertiary} strokeWidth={2} />
                    </TouchableOpacity>
                  </React.Fragment>
                ))}
              </Card>
            </>
          )}

          {/* ── Message ── */}
          <SectionLabel text={t('messageSection', 'Message')} />
          <Card>
            <View style={styles.messageBlock}>
              <Text style={styles.messageBlockLabel}>{t('requestLabel', 'Demande')}</Text>
              <Text style={styles.messageText}>{data.message || t('noMessageSent', 'Aucun message envoyé.')}</Text>
            </View>

            <RowSeparator />

            <View style={styles.messageBlock}>
              <Text style={styles.messageBlockLabel}>{t('additionalInfo', 'Informations complémentaires')}</Text>
              <Text style={styles.messageText}>{data.note || t('noAdditionalNote', 'Aucune note complémentaire.')}</Text>
            </View>
          </Card>

          {/* ── Actions : en attente → Accepter / Refuser ── */}
          {isPending && (
            <>
              <SectionLabel text={t('replySection', 'Reply')} />
              <View style={styles.actionsRow}>
                <TouchableOpacity
                  style={[styles.actionBtn, styles.actionAccept, (updating || paymentNeedsAuthorization) && styles.actionDisabled]}
                  onPress={() => updateStatus('accepted')}
                  disabled={updating || paymentNeedsAuthorization}
                  activeOpacity={0.75}
                >
                  {updating
                    ? <ActivityIndicator color="#fff" size="small" />
                    : (
                      <View style={styles.actionBtnInner}>
                        <Check size={18} color="#FFFFFF" strokeWidth={2.6} />
                        <Text style={styles.actionBtnText}>{t('validateBtn', 'Valider')}</Text>
                      </View>
                    )
                  }
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.actionBtn, styles.actionRefuse, updating && styles.actionDisabled]}
                  onPress={() => updateStatus('rejected')}
                  disabled={updating}
                  activeOpacity={0.75}
                >
                  {updating
                    ? <ActivityIndicator color={C.danger} size="small" />
                    : (
                      <View style={styles.actionBtnInner}>
                        <CircleX size={18} color={C.danger} strokeWidth={2.4} />
                        <Text style={[styles.actionBtnText, { color: C.danger }]}>{t('rejectBtn', 'Refuser')}</Text>
                      </View>
                    )
                  }
                </TouchableOpacity>
              </View>

              {canJoinVideoCall && (
                <TouchableOpacity
                  style={[styles.actionBtnFull, styles.actionVideo, updating && styles.actionDisabled]}
                  onPress={handleJoinVideoCall}
                  disabled={updating}
                  activeOpacity={0.75}
                >
                  <View style={styles.actionBtnInner}>
                    {isAudioCall
                      ? <Phone size={18} color="#FFFFFF" strokeWidth={2.2} />
                      : <Video size={18} color="#FFFFFF" strokeWidth={2.2} />}
                    <Text style={styles.actionBtnText}>{joinCallLabel}</Text>
                  </View>
                </TouchableOpacity>
              )}
            </>
          )}

          {/* ── Action : accepté → Finaliser ── */}
          {isAccepted && (
            <>
              <SectionLabel text={tr('followUpSection', { fr: 'Suivi', en: 'Follow-up', ja: 'フォローアップ' })} />
              {canJoinVideoCall && (
                <TouchableOpacity
                  style={[styles.actionBtnFull, styles.actionVideo, updating && styles.actionDisabled]}
                  onPress={handleJoinVideoCall}
                  disabled={updating}
                  activeOpacity={0.75}
                >
                  <View style={styles.actionBtnInner}>
                    {isAudioCall
                      ? <Phone size={18} color="#FFFFFF" strokeWidth={2.2} />
                      : <Video size={18} color="#FFFFFF" strokeWidth={2.2} />}
                    <Text style={styles.actionBtnText}>{joinCallLabel}</Text>
                  </View>
                </TouchableOpacity>
              )}
                            <TouchableOpacity
                style={[styles.actionBtnFull, styles.actionComplete, updating && styles.actionDisabled]}
                onPress={() => updateStatus('completed')}
                disabled={updating}
                activeOpacity={0.75}
              >
                {updating
                  ? <ActivityIndicator color={C.purple} size="small" />
                  : (
                    <View style={styles.actionBtnInner}>
                      <Sparkles size={18} color={C.purple} strokeWidth={2.2} />
                      <Text style={[styles.actionBtnText, { color: C.purple }]}>{tr('markAsCompleted', { fr: 'Marquer comme finalise', en: 'Mark as completed', ja: '完了としてマーク' })}</Text>
                    </View>
                  )}
              </TouchableOpacity>
              {isBusinessViewer ? (
                <TouchableOpacity
                  style={[styles.actionBtnFull, styles.actionNoShow, updating && styles.actionDisabled]}
                  onPress={() => updateStatus('no_show')}
                  disabled={updating}
                  activeOpacity={0.75}
                >
                  {updating
                    ? <ActivityIndicator color={C.danger} size="small" />
                    : (
                      <View style={styles.actionBtnInner}>
                        <AlertCircle size={18} color={C.danger} strokeWidth={2.2} />
                        <Text style={[styles.actionBtnText, { color: C.danger }]}>{localized('Client absent', 'Client no-show')}</Text>
                      </View>
                    )}
                </TouchableOpacity>
              ) : null}
            </>
          )}

          {/* ── Refusé ── */}
          {isRejected && (
            <View style={[styles.answeredBanner, { backgroundColor: C.dangerLight }]}>
              <View style={styles.answeredRow}>
                <CircleX size={18} color={C.danger} strokeWidth={2.4} />
                <Text style={[styles.answeredText, { color: C.danger }]}>
                  {tr('youRejectedAppointment', { fr: 'Vous avez refuse ce rendez-vous.', en: 'You have rejected this appointment.', ja: 'この予約を拒否しました。' })}
                </Text>
              </View>
            </View>
          )}

          <View style={{ height: 40 }} />
        </ScrollView>

        {/* ── Cancel Sheet (slide-up inline) ── */}
        <CancelSheet
          visible={showCancelSheet}
          onConfirm={handleCancelConfirm}
          onDismiss={() => setShowCancelSheet(false)}
          updating={updating}
        />
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 20 },

  centered: {
    flex: 1, backgroundColor: C.bg,
    alignItems: 'center', justifyContent: 'center', padding: 32,
  },

  // Nav
  navBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: C.card,
    borderBottomWidth: 1, borderBottomColor: C.border,
  },
  navSide: { width: 92, flexDirection: 'row', alignItems: 'center' },
  navSideRight: { justifyContent: 'flex-end' },
  navBackRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  navBack:   { fontSize: 16, color: C.primary, fontWeight: '700' },
  navTitle:  { flex: 1, fontSize: 17, fontWeight: '800', color: C.textPrimary, textAlign: 'center', letterSpacing: -0.2 },
  navCancel: { fontSize: 15, color: C.danger, fontWeight: '700' },

  // Hero
  heroCard: {
    backgroundColor: C.primaryDark, marginHorizontal: 16, marginTop: 16,
    borderRadius: 24, padding: 20, gap: 8, overflow: 'hidden',
    shadowColor: '#6A1FA0', shadowOpacity: 0.25, shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 }, elevation: 6,
  },
  heroOrbA: {
    position: 'absolute', width: 190, height: 190, borderRadius: 95,
    backgroundColor: 'rgba(255,255,255,0.10)', top: -90, right: -60,
  },
  heroOrbB: {
    position: 'absolute', width: 130, height: 130, borderRadius: 65,
    backgroundColor: 'rgba(255,255,255,0.07)', bottom: -70, left: -40,
  },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  statusBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)',
  },
  statusText:   { fontSize: 12, fontWeight: '800', letterSpacing: 0.2, color: '#FFFFFF' },
  heroPricePill: {
    backgroundColor: '#FFFFFF', borderRadius: 999,
    paddingHorizontal: 12, paddingVertical: 6,
  },
  heroPrice:    { fontSize: 15, fontWeight: '800', color: C.primaryDark },
  heroTitle:    { fontSize: 27, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.5, lineHeight: 33, marginTop: 4 },
  heroMetaRow:  { flexDirection: 'row', alignItems: 'center', gap: 7 },
  heroMetaText: { fontSize: 14, color: 'rgba(255,255,255,0.9)', fontWeight: '600' },
  heroDivider:  { height: 1, backgroundColor: 'rgba(255,255,255,0.2)', marginVertical: 12 },
  heroInfoRow:  { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
  heroInfoText: { flex: 1, fontSize: 15, color: '#FFFFFF', fontWeight: '500' },
  heroAvatar: {
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)',
  },
  heroAvatarText: { fontSize: 11, fontWeight: '800', color: '#FFFFFF' },
  serviceSelectionRow: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14 },
  serviceSelectionImage: { width: 88, height: 88, borderRadius: 16, backgroundColor: C.grayLight },
  serviceSelectionCopy: { flex: 1, gap: 4 },
  serviceSelectionName: { color: C.textPrimary, fontSize: 16, fontWeight: '800' },
  serviceSelectionMeta: { color: C.textSecondary, fontSize: 12 },
  serviceSelectionPrice: { color: C.primary, fontSize: 15, fontWeight: '800' },
  paymentStatusNotice: { marginHorizontal: 14, marginBottom: 14, padding: 12, borderRadius: 12, backgroundColor: C.successLight },
  paymentStatusNoticePending: { backgroundColor: C.warningLight },
  paymentStatusNoticeText: { color: C.textPrimary, fontSize: 12, lineHeight: 17, fontWeight: '600' },

  // Completed banner
  completedBanner: {
    backgroundColor: C.primaryLight, marginHorizontal: 16, marginTop: 16,
    borderRadius: 20, padding: 22, alignItems: 'center', gap: 6,
    borderWidth: 1, borderColor: '#E4D2F7',
  },
  completedIconWrap: {
    width: 52, height: 52, borderRadius: 26, backgroundColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center', marginBottom: 4,
    shadowColor: '#6A1FA0', shadowOpacity: 0.12, shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 }, elevation: 3,
  },
  completedEmoji: { fontSize: 36 },
  completedTitle: { fontSize: 17, fontWeight: '800', color: C.primaryDark },
  completedSub:   { fontSize: 13.5, color: C.primaryDark, textAlign: 'center', opacity: 0.75 },

  // Cancelled banner
  cancelledBanner: {
    backgroundColor: C.grayLight, marginHorizontal: 16, marginTop: 16,
    borderRadius: 20, padding: 18, gap: 10,
    borderWidth: 1, borderColor: C.border,
  },
  cancelledTitle:      { fontSize: 16, fontWeight: '700', color: C.gray },
  cancelledReasonBox:  { backgroundColor: C.card, borderRadius: 12, padding: 12, gap: 4 },
  cancelledReasonLabel:{ fontSize: 11, fontWeight: '700', color: C.textTertiary, letterSpacing: 0.4 },
  cancelledReasonText: { fontSize: 15, color: C.textPrimary, lineHeight: 21 },
  cancelledNoReason:   { fontSize: 14, color: C.textTertiary, fontStyle: 'italic' },

  // Sender
  senderRow: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 14 },
  avatar: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: C.primaryLight, alignItems: 'center', justifyContent: 'center',
  },
  avatarText:  { fontSize: 15, fontWeight: '800', color: C.primaryDark },
  senderName:  { fontSize: 16, fontWeight: '700', color: C.textPrimary },
  senderSub:   { fontSize: 13, color: C.textSecondary, marginTop: 1 },

  // Section
  sectionLabelRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginTop: 24, marginBottom: 10, marginHorizontal: 20,
  },
  sectionLabelBar: {
    width: 3, height: 14, borderRadius: 2, backgroundColor: C.primary,
  },
  sectionLabel: {
    fontSize: 11, fontWeight: '800', color: C.primaryDark, letterSpacing: 1.1,
  },

  // Card
  card: {
    backgroundColor: C.card, borderRadius: 20, marginHorizontal: 16, overflow: 'hidden',
    borderWidth: 1, borderColor: C.border,
    shadowColor: '#6A1FA0', shadowOpacity: 0.06, shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 }, elevation: 2,
  },
  separator: { height: 1, backgroundColor: C.separator, marginLeft: 14 },

  // Info row
  infoRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, gap: 12 },
  infoIconWrap: {
    width: 34, height: 34, borderRadius: 12, backgroundColor: C.primarySoft,
    alignItems: 'center', justifyContent: 'center',
  },
  infoIcon:  { fontSize: 18, width: 24, textAlign: 'center' },
  infoLabel: { flex: 1, fontSize: 14, color: C.textSecondary },
  infoValue: { fontSize: 14, color: C.textPrimary, fontWeight: '700', maxWidth: 170, textAlign: 'right', lineHeight: 20 },

  // Quick actions
  quickActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 12,
  },
  quickActionIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickActionIconPrimary: { backgroundColor: C.primaryLight },
  quickActionIconSuccess: { backgroundColor: C.successLight },
  quickActionIconNeutral: { backgroundColor: C.grayLight },
  quickActionIcon: { fontSize: 17 },
  answeredRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actionBtnInner: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  quickActionLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: C.textPrimary,
  },
  quickActionSubLabel: {
    fontSize: 12.5,
    color: C.textSecondary,
    marginTop: 2,
  },
  quickActionChevron: {
    fontSize: 20,
    color: C.textTertiary,
    lineHeight: 20,
  },

  // Message / note
  messageBox:  { padding: 16 },
  messageBlock: { padding: 16, gap: 6 },
  messageBlockLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: C.primaryDark,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  messageText: { fontSize: 15, color: C.textPrimary, lineHeight: 22 },

  // Appreciation
  appreciationLikeRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 14,
  },
  appreciationChoice: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.primarySoft,
    paddingVertical: 12,
    alignItems: 'center',
  },
  appreciationChoiceActiveGood: {
    backgroundColor: C.successLight,
    borderColor: C.success,
  },
  appreciationChoiceActiveBad: {
    backgroundColor: C.dangerLight,
    borderColor: C.danger,
  },
  appreciationChoiceText: {
    color: C.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  appreciationChoiceTextActiveGood: {
    color: C.success,
  },
  appreciationChoiceTextActiveBad: {
    color: C.danger,
  },
  appreciationRatingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingTop: 14,
  },
  starBtn: {
    paddingHorizontal: 2,
  },
  starText: {
    fontSize: 28,
    color: '#D9D0E3',
  },
  starTextActive: {
    color: '#F59E0B',
  },
  clearRatingText: {
    marginLeft: 8,
    color: C.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  appreciationCommentWrap: {
    marginTop: 12,
    marginHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.primarySoft,
    padding: 12,
  },
  appreciationCommentInput: {
    minHeight: 80,
    fontSize: 14,
    color: C.textPrimary,
  },
  appreciationSubmitBtn: {
    marginTop: 14,
    marginHorizontal: 14,
    marginBottom: 12,
    borderRadius: 14,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 12,
    shadowColor: '#6A1FA0', shadowOpacity: 0.22, shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 }, elevation: 3,
  },
  appreciationSubmitBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
  },
  appreciationMetaText: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    color: C.textTertiary,
    fontSize: 12,
  },
  receivedAppreciationWrap: {
    padding: 16,
    gap: 8,
  },
  receivedAppreciationTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: C.textPrimary,
  },
  receivedAppreciationBadge: {
    fontSize: 14,
    color: C.textSecondary,
  },
  receivedAppreciationRating: {
    fontSize: 14,
    color: '#B45309',
    fontWeight: '700',
  },
  receivedAppreciationComment: {
    fontSize: 14,
    color: C.textPrimary,
    lineHeight: 20,
  },
  receivedAppreciationEmpty: {
    fontSize: 14,
    color: C.textSecondary,
  },
  appreciationSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: 14,
  },
  appreciationSummaryText: {
    fontSize: 14,
    color: C.textSecondary,
    fontWeight: '700',
  },

  // Actions
  actionsRow:    { flexDirection: 'row', marginHorizontal: 16, gap: 12 },
  actionBtn:     { flex: 1, paddingVertical: 14, borderRadius: 16, alignItems: 'center', justifyContent: 'center', minHeight: 52 },
  actionBtnFull: { marginHorizontal: 16, paddingVertical: 14, borderRadius: 16, alignItems: 'center', justifyContent: 'center', minHeight: 52 },
  actionAccept:  { backgroundColor: C.success },
  actionRefuse:  { backgroundColor: C.card, borderWidth: 1.5, borderColor: C.danger },
  actionVideo:   { backgroundColor: C.primary, shadowColor: '#6A1FA0', shadowOpacity: 0.22, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  actionComplete:{ backgroundColor: C.primaryLight, borderWidth: 1.5, borderColor: C.primary },
  actionNoShow: { marginTop: 10, backgroundColor: C.dangerLight, borderWidth: 1.5, borderColor: C.danger },
  actionDisabled:{ opacity: 0.5 },
  depositRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 14, paddingVertical: 13 },
  depositLabel: { fontSize: 14, color: C.textSecondary, flex: 1 },
  depositValue: { fontSize: 15, fontWeight: '800', color: C.textPrimary },
  actionBtnText: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },

  answeredBanner: { marginHorizontal: 16, borderRadius: 16, padding: 16, alignItems: 'center' },
  answeredText:   { fontSize: 15, fontWeight: '600' },

  // ── Cancel sheet ──
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(26,16,38,0.45)',
  },
  sheet: {
    position: 'absolute',
    bottom: 0, left: 0, right: 0,
    backgroundColor: C.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    gap: 14,
  },
  sheetHandle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: '#D9CCE8',
    alignSelf: 'center', marginBottom: 4,
  },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: C.textPrimary },
  sheetSub:   { fontSize: 14, color: C.textSecondary, lineHeight: 20 },

  // Quick reason chips
  quickScroll:        { flexGrow: 0 },
  quickScrollContent: { gap: 8, paddingBottom: 2 },
  quickChip: {
    paddingHorizontal: 14, paddingVertical: 9,
    borderRadius: 20,
    borderWidth: 1, borderColor: C.border,
    backgroundColor: C.primarySoft,
  },
  quickChipSelected:     { backgroundColor: C.dangerLight, borderColor: C.danger },
  quickChipText:         { fontSize: 13, color: C.textSecondary, fontWeight: '600' },
  quickChipTextSelected: { color: C.danger, fontWeight: '700' },

  // Reason input
  reasonInputWrap: {
    backgroundColor: C.primarySoft,
    borderRadius: 14,
    padding: 12,
    minHeight: 80,
    borderWidth: 1,
    borderColor: C.border,
  },
  reasonInput: {
    fontSize: 15, color: C.textPrimary,
    minHeight: 60, textAlignVertical: 'top',
  },
  charCount: { fontSize: 11, color: C.textTertiary, textAlign: 'right', marginTop: 4 },

  // Sheet buttons
  sheetActions: { flexDirection: 'row', gap: 12, marginTop: 4 },
  sheetBtnCancel: {
    flex: 1, paddingVertical: 14, borderRadius: 14,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: C.primarySoft,
    borderWidth: 1, borderColor: C.border,
  },
  sheetBtnCancelText: { fontSize: 16, fontWeight: '700', color: C.textSecondary },
  sheetBtnConfirm: {
    flex: 2, paddingVertical: 14, borderRadius: 14,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: C.danger,
  },
  sheetBtnConfirmText: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },

  // Loading / error
  loadingText: { fontSize: 14, color: C.textSecondary, marginTop: 12 },
  errorIcon:   { fontSize: 48, marginBottom: 12 },
  errorTitle:  { fontSize: 20, fontWeight: '800', color: C.textPrimary, marginBottom: 6 },
  errorSub:    { fontSize: 14, color: C.textSecondary, textAlign: 'center', lineHeight: 20 },
  backBtn:     { marginTop: 24, paddingHorizontal: 28, paddingVertical: 12, backgroundColor: C.primary, borderRadius: 14 },
  backBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});