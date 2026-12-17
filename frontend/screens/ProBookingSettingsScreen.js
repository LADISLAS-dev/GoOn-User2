import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import DateTimePickerModal from 'react-native-modal-datetime-picker';
import { AlertTriangle, ArrowLeft, CalendarDays, Clock, Plus, RefreshCw, Save, Trash2, Wallet } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { getCompanyBookingSettings, getPublicAppointmentPaymentOptions, updateCompanyBookingSettings } from '../services/api';

const COLORS = {
  background: '#100D13',
  surface: '#19151D',
  surfaceRaised: '#211B2B',
  border: '#30283B',
  text: '#F6F2FA',
  muted: '#A9A1B3',
  violet: '#8B5CF6',
  violetLight: '#C4B5FD',
  green: '#53D69A',
  red: '#F87171',
  amber: '#F5BD62',
};

const TIMEZONES = [
  'Africa/Libreville',
  'Africa/Port-Gentil',
  'Africa/Douala',
  'Africa/Brazzaville',
  'Africa/Kinshasa',
  'Africa/Lagos',
  'Africa/Abidjan',
  'Africa/Dakar',
  'Africa/Casablanca',
  'Africa/Algiers',
  'Africa/Tunis',
  'Europe/Paris',
  'Europe/London',
  'Europe/Brussels',
  'Europe/Geneva',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Phoenix',
  'America/Los_Angeles',
  'America/Anchorage',
  'America/Toronto',
  'America/Mexico_City',
  'America/Sao_Paulo',
  'Asia/Dubai',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'UTC',
];

const DEVICE_TIMEZONE = (() => {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' ? zone : '';
  } catch (_) {
    return '';
  }
})();

const TIMEZONE_OPTIONS = Array.from(new Set([...TIMEZONES, DEVICE_TIMEZONE].filter(Boolean)));

const ORDERED_DAYS = [1, 2, 3, 4, 5, 6, 0];
const DAY_NAMES = {
  fr: ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};
const DAY_SHORT = {
  fr: ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};

const SLOT_DURATIONS = [15, 30, 45, 60, 90, 120];
const BUFFER_OPTIONS = [0, 5, 10, 15, 30];
const NOTICE_OPTIONS = [
  { minutes: 0, fr: 'Aucun', en: 'None' },
  { minutes: 60, fr: '1 h', en: '1 h' },
  { minutes: 120, fr: '2 h', en: '2 h' },
  { minutes: 240, fr: '4 h', en: '4 h' },
  { minutes: 1440, fr: '24 h', en: '24 h' },
];
const ADVANCE_OPTIONS = [7, 14, 30, 60, 90];
const REFUND_OPTIONS = [0, 12, 24, 48, 72];

function defaultWeekly() {
  return [
    { day: 0, closed: true, open: '09:00', close: '17:00', breakStart: '', breakEnd: '' },
    { day: 1, closed: false, open: '09:00', close: '17:00', breakStart: '12:00', breakEnd: '13:00' },
    { day: 2, closed: false, open: '09:00', close: '17:00', breakStart: '12:00', breakEnd: '13:00' },
    { day: 3, closed: false, open: '09:00', close: '17:00', breakStart: '12:00', breakEnd: '13:00' },
    { day: 4, closed: false, open: '09:00', close: '17:00', breakStart: '12:00', breakEnd: '13:00' },
    { day: 5, closed: false, open: '09:00', close: '17:00', breakStart: '12:00', breakEnd: '13:00' },
    { day: 6, closed: false, open: '09:00', close: '13:00', breakStart: '', breakEnd: '' },
  ];
}

function defaultSettings() {
  return {
    enabled: false,
    slotDurationMinutes: 60,
    bufferMinutes: 10,
    minNoticeMinutes: 120,
    maxAdvanceDays: 60,
    maxParallelBookings: 1,
    autoAccept: false,
    timezone: DEVICE_TIMEZONE || 'Africa/Libreville',
    weekly: defaultWeekly(),
    exceptions: [],
    deposit: { enabled: false, type: 'percent', value: 20, minAmount: 0, refundWindowHours: 24 },
  };
}

function normalizeLoadedSettings(raw) {
  const base = defaultSettings();
  if (!raw || typeof raw !== 'object') return base;
  const weekly = Array.isArray(raw.weekly) && raw.weekly.length === 7 ? raw.weekly : base.weekly;
  return {
    ...base,
    ...raw,
    weekly,
    exceptions: Array.isArray(raw.exceptions) ? raw.exceptions : [],
    deposit: { ...base.deposit, ...(raw.deposit || {}) },
  };
}

function timeToMinutes(value) {
  const [hours, minutes] = String(value || '00:00').split(':').map(Number);
  return (Number.isFinite(hours) ? hours : 0) * 60 + (Number.isFinite(minutes) ? minutes : 0);
}

function formatTime(date) {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

function formatDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseTime(value) {
  const [hours, minutes] = String(value || '09:00').split(':').map(Number);
  const date = new Date();
  date.setHours(Number.isFinite(hours) ? hours : 9, Number.isFinite(minutes) ? minutes : 0, 0, 0);
  return date;
}

function Chip({ label, active, onPress }) {
  return (
    <TouchableOpacity
      style={[styles.chip, active && styles.chipActive]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function TimeButton({ value, placeholder, onPress }) {
  return (
    <TouchableOpacity style={styles.timeButton} onPress={onPress} accessibilityRole="button">
      <Clock size={14} color={COLORS.violetLight} />
      <Text style={[styles.timeButtonText, !value && styles.timeButtonPlaceholder]}>{value || placeholder}</Text>
    </TouchableOpacity>
  );
}

export default function ProBookingSettingsScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const dayNames = isFrench ? DAY_NAMES.fr : DAY_NAMES.en;
  const dayShort = isFrench ? DAY_SHORT.fr : DAY_SHORT.en;
  const companyId = route?.params?.companyId;

  const copy = useMemo(() => (isFrench ? {
    title: 'Réservations',
    subtitle: 'Horaires, créneaux et acompte',
    back: 'Retour',
    refresh: 'Actualiser',
    enableTitle: 'Réservation en ligne',
    enableDetail: 'Les clients choisissent un jour et une heure parmi vos créneaux libres.',
    hoursTitle: 'Horaires hebdomadaires',
    hoursHint: 'Touchez une heure pour la modifier.',
    open: 'Ouvert',
    closed: 'Fermé',
    breakTitle: 'Pause déjeuner',
    breakHint: 'Appliquée aux jours ouverts (début et fin). Laissez vide pour aucune pause.',
    breakStart: 'Début',
    breakEnd: 'Fin',
    rulesTitle: 'Règles des créneaux',
    slotDuration: 'Durée d’un créneau',
    min: 'min',
    buffer: 'Temps tampon entre deux rendez-vous',
    notice: 'Délai minimum avant réservation',
    advance: 'Jours réservables à l’avance',
    days: 'jours',
    parallel: 'Rendez-vous en parallèle',
    autoAccept: 'Accepter automatiquement les demandes sans paiement',
    timezone: 'Fuseau horaire',
    exceptionsTitle: 'Exceptions',
    exceptionsHint: 'Jours fériés, congés ou horaires spéciaux.',
    addException: 'Ajouter une date',
    noExceptions: 'Aucune exception.',
    exceptionClosed: 'Fermé',
    exceptionOpen: 'Ouvert',
    remove: 'Supprimer',
    reasonPlaceholder: 'Raison (optionnel)',
    depositTitle: 'Acompte',
    depositEnable: 'Demander un acompte avant validation',
    depositPercent: 'Pourcentage',
    depositFixed: 'Montant fixe',
    depositValuePercent: 'Part du prix (%)',
    depositValueFixed: 'Montant ($)',
    depositMin: 'Minimum ($)',
    refundWindow: 'Annulation remboursée jusqu’à',
    hoursBefore: 'h avant',
    depositExample: 'Exemple',
    depositNone: 'Aucun acompte demandé.',
    depositPreview: (deposit, rest, base, rate) => `Pour un service à $${base} : acompte de ${rate ? `${rate} = ` : ''}$${deposit}, reste $${rest} à payer sur place.`,
    depositOfflineTitle: 'Paiement en ligne non configuré',
    depositOfflineHint: 'L’acompte est activé, mais le client ne peut pas payer en ligne tant qu’aucun compte Stripe ou PayPal n’est connecté.',
    connectPayments: 'Configurer les paiements',
    pricesTitle: 'Prix des services',
    pricesHint: 'Le client voit le prix et le pourcentage d’acompte avant de confirmer.',
    pricesMissing: 'Certains services n’ont pas de prix : le client ne verra pas le montant exact de l’acompte.',
    previewPricesTitle: 'Prix affichés aux clients',
    previewNoPrice: 'Aucun prix renseigné : le client ne verra pas le montant exact de l’acompte.',
    previewDeposit: (rate, amount) => `${rate ? `Acompte : ${rate} = $${amount}` : `Acompte : $${amount}`}`,
    priceLabel: 'Prix ($)',
    noServices: 'Aucun service à tarifer.',
    invalidPrice: 'Vérifiez les prix des services.',
    previewTitle: 'Aperçu client',
    previewClosed: 'Aucun jour ouvert pour le moment.',
    previewSlots: (minutes) => `Créneaux de ${minutes} min`,
    save: 'Enregistrer',
    saving: 'Enregistrement…',
    savedTitle: 'Réglages enregistrés',
    savedBody: 'Les nouveaux horaires sont visibles par les clients.',
    loadError: 'Impossible de charger les réglages de réservation.',
    saveError: 'Impossible d’enregistrer les réglages de réservation.',
    invalidNumber: 'Vérifiez les montants de l’acompte.',
    missingCompany: 'Entreprise introuvable.',
  } : {
    title: 'Booking',
    subtitle: 'Hours, slots and deposit',
    back: 'Back',
    refresh: 'Refresh',
    enableTitle: 'Online booking',
    enableDetail: 'Clients pick a day and a time among your free slots.',
    hoursTitle: 'Weekly hours',
    hoursHint: 'Tap a time to change it.',
    open: 'Open',
    closed: 'Closed',
    breakTitle: 'Lunch break',
    breakHint: 'Applied to open days (start and end). Leave empty for no break.',
    breakStart: 'Start',
    breakEnd: 'End',
    rulesTitle: 'Slot rules',
    slotDuration: 'Slot duration',
    min: 'min',
    buffer: 'Buffer between two appointments',
    notice: 'Minimum notice before booking',
    advance: 'Days bookable in advance',
    days: 'days',
    parallel: 'Appointments in parallel',
    autoAccept: 'Accept unpaid requests automatically',
    timezone: 'Time zone',
    exceptionsTitle: 'Exceptions',
    exceptionsHint: 'Holidays, time off or special hours.',
    addException: 'Add a date',
    noExceptions: 'No exception.',
    exceptionClosed: 'Closed',
    exceptionOpen: 'Open',
    remove: 'Remove',
    reasonPlaceholder: 'Reason (optional)',
    depositTitle: 'Deposit',
    depositEnable: 'Ask for a deposit before confirmation',
    depositPercent: 'Percentage',
    depositFixed: 'Fixed amount',
    depositValuePercent: 'Share of price (%)',
    depositValueFixed: 'Amount ($)',
    depositMin: 'Minimum ($)',
    refundWindow: 'Cancellation refunded until',
    hoursBefore: 'h before',
    depositExample: 'Example',
    depositNone: 'No deposit required.',
    depositPreview: (deposit, rest, base, rate) => `For a $${base} service: ${rate ? `${rate} = ` : ''}$${deposit} deposit, $${rest} left to pay on site.`,
    depositOfflineTitle: 'Online payment not configured',
    depositOfflineHint: 'The deposit is enabled, but clients cannot pay online until a Stripe or PayPal account is connected.',
    connectPayments: 'Set up payments',
    pricesTitle: 'Service prices',
    pricesHint: 'Clients see the price and deposit percentage before confirming.',
    pricesMissing: 'Some services have no price: clients will not see the exact deposit amount.',
    previewPricesTitle: 'Prices shown to clients',
    previewNoPrice: 'No price set: clients will not see the exact deposit amount.',
    previewDeposit: (rate, amount) => `${rate ? `Deposit: ${rate} = $${amount}` : `Deposit: $${amount}`}`,
    priceLabel: 'Price ($)',
    noServices: 'No service to price.',
    invalidPrice: 'Check the service prices.',
    previewTitle: 'Client preview',
    previewClosed: 'No open day for now.',
    previewSlots: (minutes) => `${minutes} min slots`,
    save: 'Save',
    saving: 'Saving…',
    savedTitle: 'Settings saved',
    savedBody: 'Clients can now see the new hours.',
    loadError: 'Unable to load booking settings.',
    saveError: 'Unable to save booking settings.',
    invalidNumber: 'Check the deposit amounts.',
    missingCompany: 'Business not found.',
  }), [isFrench]);

  const [settings, setSettings] = useState(defaultSettings);
  const [services, setServices] = useState([]);
  const [servicePrices, setServicePrices] = useState({});
  const [paymentOptions, setPaymentOptions] = useState({ stripe: false, paypal: false });
  const [depositValue, setDepositValue] = useState('20');
  const [depositMin, setDepositMin] = useState('0');
  const [breakStart, setBreakStart] = useState('');
  const [breakEnd, setBreakEnd] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [timeTarget, setTimeTarget] = useState(null);
  const [exceptionDatePickerVisible, setExceptionDatePickerVisible] = useState(false);

  const applyLoaded = useCallback((raw, rawServices) => {
    const next = normalizeLoadedSettings(raw);
    setSettings(next);
    const nextServices = Array.isArray(rawServices) ? rawServices : [];
    setServices(nextServices);
    setServicePrices(Object.fromEntries(nextServices.map((service) => [
      String(service._id),
      Number(service.price) > 0 ? String(service.price) : '',
    ])));
    setDepositValue(String(next.deposit?.value ?? 20));
    setDepositMin(String(next.deposit?.minAmount ?? 0));
    const firstOpenWithBreak = [...next.weekly]
      .sort((a, b) => ORDERED_DAYS.indexOf(a.day) - ORDERED_DAYS.indexOf(b.day))
      .find((day) => !day.closed && day.breakStart && day.breakEnd);
    setBreakStart(firstOpenWithBreak?.breakStart || '');
    setBreakEnd(firstOpenWithBreak?.breakEnd || '');
  }, []);

  const loadSettings = useCallback(async () => {
    if (!companyId) {
      setLoading(false);
      setError(copy.missingCompany);
      return;
    }
    setError('');
    try {
      const [data, options] = await Promise.all([
        getCompanyBookingSettings(companyId),
        getPublicAppointmentPaymentOptions(companyId).catch(() => ({ stripe: false, paypal: false })),
      ]);
      applyLoaded(data?.bookingSettings, data?.services);
      setPaymentOptions(options || { stripe: false, paypal: false });
    } catch (loadError) {
      setError(loadError?.response?.data?.error || copy.loadError);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [companyId, copy.loadError, copy.missingCompany, applyLoaded]);

  useFocusEffect(useCallback(() => {
    loadSettings();
  }, [loadSettings]));

  const updateSetting = (key, value) => setSettings((prev) => ({ ...prev, [key]: value }));
  const updateDeposit = (key, value) => setSettings((prev) => ({ ...prev, deposit: { ...prev.deposit, [key]: value } }));
  const updateDay = (index, patch) => setSettings((prev) => ({
    ...prev,
    weekly: prev.weekly.map((day, dayIndex) => (dayIndex === index ? { ...day, ...patch } : day)),
  }));

  const openTimePicker = (target) => setTimeTarget(target);
  const closeTimePicker = () => setTimeTarget(null);
  const handleConfirmTime = (date) => {
    if (!timeTarget) return;
    const value = formatTime(date);
    if (timeTarget.type === 'break') {
      if (timeTarget.field === 'breakStart') setBreakStart(value);
      else setBreakEnd(value);
    } else if (timeTarget.type === 'exception') {
      updateException(timeTarget.date, { [timeTarget.field]: value });
    } else {
      updateDay(timeTarget.dayIndex, { [timeTarget.field]: value });
    }
    closeTimePicker();
  };

  const addExceptionDate = (date) => {
    const dayKey = formatDateKey(date);
    setExceptionDatePickerVisible(false);
    setSettings((prev) => {
      if (prev.exceptions.some((item) => item.date === dayKey)) return prev;
      return {
        ...prev,
        exceptions: [...prev.exceptions, { date: dayKey, closed: true, open: '09:00', close: '17:00', reason: '' }]
          .sort((a, b) => a.date.localeCompare(b.date)),
      };
    });
  };
  const updateException = (date, patch) => setSettings((prev) => ({
    ...prev,
    exceptions: prev.exceptions.map((item) => (item.date === date ? { ...item, ...patch } : item)),
  }));
  const removeException = (date) => setSettings((prev) => ({
    ...prev,
    exceptions: prev.exceptions.filter((item) => item.date !== date),
  }));

  const depositPreview = useMemo(() => {
    const value = Number(depositValue);
    const minAmount = Number(depositMin) || 0;
    if (!settings.deposit.enabled || !Number.isFinite(value) || value <= 0) return null;
    const base = Math.max(100, minAmount);
    let amount = settings.deposit.type === 'percent'
      ? Math.max((base * value) / 100, minAmount)
      : value;
    amount = Math.min(base, Math.max(0, amount));
    return {
      base,
      rate: settings.deposit.type === 'percent' ? `${value} %` : '',
      deposit: amount,
      rest: Math.max(0, base - amount),
    };
  }, [depositValue, depositMin, settings.deposit.enabled, settings.deposit.type]);

  const weeklyPreview = useMemo(() => {
    const weekly = settings.weekly || [];
    const byDay = new Map(weekly.map((day) => [Number(day.day), day]));
    const runs = [];
    ORDERED_DAYS.forEach((dayNumber) => {
      const day = byDay.get(dayNumber);
      const closed = !day || day.closed;
      const label = closed ? copy.closed : `${day.open}–${day.close}`;
      const last = runs[runs.length - 1];
      if (last && last.label === label && last.lastDayIndex === ORDERED_DAYS.indexOf(dayNumber) - 1) {
        last.endDay = dayNumber;
        last.lastDayIndex = ORDERED_DAYS.indexOf(dayNumber);
      } else {
        runs.push({
          startDay: dayNumber,
          endDay: dayNumber,
          firstDayIndex: ORDERED_DAYS.indexOf(dayNumber),
          lastDayIndex: ORDERED_DAYS.indexOf(dayNumber),
          label,
        });
      }
    });
    const openRuns = runs.filter((run) => run.label !== copy.closed);
    if (!openRuns.length) return copy.previewClosed;
    return openRuns.map((run) => {
      const dayLabel = run.startDay === run.endDay
        ? dayShort[run.startDay]
        : `${dayShort[run.startDay]}–${dayShort[run.endDay]}`;
      return `${dayLabel} ${run.label}`;
    }).join(' · ');
  }, [settings.weekly, copy.previewClosed, copy.closed, dayShort]);

  const handleSave = async () => {
    if (saving) return;
    const parsedValue = Number(String(depositValue).replace(',', '.'));
    const parsedMin = Number(String(depositMin).replace(',', '.'));
    if (!Number.isFinite(parsedValue) || parsedValue < 0 || !Number.isFinite(parsedMin) || parsedMin < 0) {
      Alert.alert(copy.title, copy.invalidNumber);
      return;
    }
    if (settings.deposit.type === 'percent' && parsedValue > 100) {
      Alert.alert(copy.title, copy.invalidNumber);
      return;
    }
    const parsedServicePrices = [];
    for (const service of services) {
      const rawPrice = String(servicePrices[String(service._id)] ?? '').replace(',', '.').trim();
      const price = rawPrice === '' ? 0 : Number(rawPrice);
      if (!Number.isFinite(price) || price < 0) {
        Alert.alert(copy.title, copy.invalidPrice);
        return;
      }
      parsedServicePrices.push({ serviceId: String(service._id), price });
    }

    const weeklyPayload = settings.weekly.map((day) => {
      if (day.closed) {
        return { day: day.day, closed: true, open: '09:00', close: '17:00', breakStart: '', breakEnd: '' };
      }
      const hasBreak = Boolean(breakStart && breakEnd)
        && timeToMinutes(breakStart) < timeToMinutes(breakEnd)
        && timeToMinutes(breakStart) >= timeToMinutes(day.open)
        && timeToMinutes(breakEnd) <= timeToMinutes(day.close);
      return {
        day: day.day,
        closed: false,
        open: day.open,
        close: day.close,
        breakStart: hasBreak ? breakStart : '',
        breakEnd: hasBreak ? breakEnd : '',
      };
    });

    const payload = {
      enabled: Boolean(settings.enabled),
      slotDurationMinutes: Number(settings.slotDurationMinutes) || 60,
      bufferMinutes: Number(settings.bufferMinutes) || 0,
      minNoticeMinutes: Number(settings.minNoticeMinutes) || 0,
      maxAdvanceDays: Number(settings.maxAdvanceDays) || 30,
      maxParallelBookings: Math.max(1, Number(settings.maxParallelBookings) || 1),
      autoAccept: Boolean(settings.autoAccept),
      timezone: settings.timezone || DEVICE_TIMEZONE || 'Africa/Libreville',
      weekly: weeklyPayload,
      exceptions: (settings.exceptions || []).map((item) => ({
        date: item.date,
        closed: Boolean(item.closed),
        open: item.closed ? '' : (item.open || '09:00'),
        close: item.closed ? '' : (item.close || '17:00'),
        reason: String(item.reason || '').trim(),
      })),
      deposit: {
        enabled: Boolean(settings.deposit.enabled),
        type: settings.deposit.type === 'fixed' ? 'fixed' : 'percent',
        value: parsedValue,
        minAmount: parsedMin,
        refundWindowHours: Number(settings.deposit.refundWindowHours) || 0,
      },
    };

    setSaving(true);
    setError('');
    try {
      const saved = await updateCompanyBookingSettings(companyId, payload, parsedServicePrices);
      if (saved?.bookingSettings) applyLoaded(saved.bookingSettings, saved.services);
      Alert.alert(copy.savedTitle, copy.savedBody);
    } catch (saveError) {
      const message = saveError?.response?.data?.error || copy.saveError;
      setError(message);
      Alert.alert(copy.title, message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={[styles.safeArea, styles.centered]} edges={['top', 'bottom']}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.background} />
        <ActivityIndicator color={COLORS.violetLight} size="large" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.background} />
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconButton} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={copy.back}>
          <ArrowLeft size={20} color={COLORS.text} />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.subtitle}>{copy.subtitle}</Text>
        </View>
        <TouchableOpacity
          style={styles.iconButton}
          onPress={() => { setRefreshing(true); loadSettings(); }}
          accessibilityRole="button"
          accessibilityLabel={copy.refresh}
        >
          <RefreshCw size={17} color={COLORS.violetLight} />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={(
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); loadSettings(); }}
              tintColor={COLORS.violetLight}
            />
          )}
        >
          {/* Activation */}
          <View style={styles.card}>
            <View style={styles.switchRow}>
              <View style={styles.switchCopy}>
                <Text style={styles.cardTitle}>{copy.enableTitle}</Text>
                <Text style={styles.cardHint}>{copy.enableDetail}</Text>
              </View>
              <Switch
                value={Boolean(settings.enabled)}
                onValueChange={(value) => updateSetting('enabled', value)}
                trackColor={{ false: COLORS.border, true: COLORS.violet }}
                thumbColor={settings.enabled ? COLORS.text : '#D6D0DF'}
              />
            </View>
          </View>

          {/* Horaires hebdomadaires */}
          <Text style={styles.sectionTitle}>{copy.hoursTitle}</Text>
          <View style={styles.card}>
            <Text style={styles.cardHint}>{copy.hoursHint}</Text>
            {ORDERED_DAYS.map((dayNumber) => {
              const index = settings.weekly.findIndex((item) => Number(item.day) === dayNumber);
              const day = settings.weekly[index];
              if (!day) return null;
              return (
                <View key={dayNumber} style={styles.dayRow}>
                  <Text style={styles.dayName}>{dayNames[dayNumber]}</Text>
                  {day.closed ? (
                    <View style={styles.dayClosedWrap}>
                      <Text style={styles.dayClosedText}>{copy.closed}</Text>
                    </View>
                  ) : (
                    <View style={styles.dayTimes}>
                      <TimeButton value={day.open} placeholder="09:00" onPress={() => openTimePicker({ type: 'day', dayIndex: index, field: 'open' })} />
                      <Text style={styles.dayDash}>–</Text>
                      <TimeButton value={day.close} placeholder="17:00" onPress={() => openTimePicker({ type: 'day', dayIndex: index, field: 'close' })} />
                    </View>
                  )}
                  <Switch
                    value={!day.closed}
                    onValueChange={(value) => updateDay(index, { closed: !value })}
                    trackColor={{ false: COLORS.border, true: COLORS.green }}
                    thumbColor={!day.closed ? COLORS.text : '#D6D0DF'}
                  />
                </View>
              );
            })}
          </View>

          {/* Pause déjeuner */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{copy.breakTitle}</Text>
            <Text style={styles.cardHint}>{copy.breakHint}</Text>
            <View style={styles.breakRow}>
              <View style={styles.breakField}>
                <Text style={styles.fieldLabel}>{copy.breakStart}</Text>
                <TimeButton
                  value={breakStart}
                  placeholder="--:--"
                  onPress={() => openTimePicker({ type: 'break', field: 'breakStart' })}
                />
              </View>
              <View style={styles.breakField}>
                <Text style={styles.fieldLabel}>{copy.breakEnd}</Text>
                <TimeButton
                  value={breakEnd}
                  placeholder="--:--"
                  onPress={() => openTimePicker({ type: 'break', field: 'breakEnd' })}
                />
              </View>
            </View>
            {breakStart || breakEnd ? (
              <TouchableOpacity
                style={styles.clearBreakButton}
                onPress={() => { setBreakStart(''); setBreakEnd(''); }}
                accessibilityRole="button"
              >
                <Text style={styles.clearBreakText}>{copy.remove}</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Règles */}
          <Text style={styles.sectionTitle}>{copy.rulesTitle}</Text>
          <View style={styles.card}>
            <Text style={styles.fieldLabel}>{copy.slotDuration}</Text>
            <View style={styles.chipsWrap}>
              {SLOT_DURATIONS.map((minutes) => (
                <Chip
                  key={minutes}
                  label={`${minutes} ${copy.min}`}
                  active={Number(settings.slotDurationMinutes) === minutes}
                  onPress={() => updateSetting('slotDurationMinutes', minutes)}
                />
              ))}
            </View>

            <Text style={styles.fieldLabel}>{copy.buffer}</Text>
            <View style={styles.chipsWrap}>
              {BUFFER_OPTIONS.map((minutes) => (
                <Chip
                  key={minutes}
                  label={`${minutes} ${copy.min}`}
                  active={Number(settings.bufferMinutes) === minutes}
                  onPress={() => updateSetting('bufferMinutes', minutes)}
                />
              ))}
            </View>

            <Text style={styles.fieldLabel}>{copy.notice}</Text>
            <View style={styles.chipsWrap}>
              {NOTICE_OPTIONS.map((option) => (
                <Chip
                  key={option.minutes}
                  label={isFrench ? option.fr : option.en}
                  active={Number(settings.minNoticeMinutes) === option.minutes}
                  onPress={() => updateSetting('minNoticeMinutes', option.minutes)}
                />
              ))}
            </View>

            <Text style={styles.fieldLabel}>{copy.advance}</Text>
            <View style={styles.chipsWrap}>
              {ADVANCE_OPTIONS.map((days) => (
                <Chip
                  key={days}
                  label={`${days} ${copy.days}`}
                  active={Number(settings.maxAdvanceDays) === days}
                  onPress={() => updateSetting('maxAdvanceDays', days)}
                />
              ))}
            </View>

            <Text style={styles.fieldLabel}>{copy.parallel}</Text>
            <View style={styles.stepperRow}>
              <TouchableOpacity
                style={styles.stepperButton}
                onPress={() => updateSetting('maxParallelBookings', Math.max(1, Number(settings.maxParallelBookings || 1) - 1))}
                accessibilityRole="button"
                accessibilityLabel="-"
              >
                <Text style={styles.stepperButtonText}>−</Text>
              </TouchableOpacity>
              <Text style={styles.stepperValue}>{Number(settings.maxParallelBookings) || 1}</Text>
              <TouchableOpacity
                style={styles.stepperButton}
                onPress={() => updateSetting('maxParallelBookings', Math.min(10, Number(settings.maxParallelBookings || 1) + 1))}
                accessibilityRole="button"
                accessibilityLabel="+"
              >
                <Text style={styles.stepperButtonText}>+</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.switchRow}>
              <Text style={[styles.cardHint, { flex: 1, marginTop: 0 }]}>{copy.autoAccept}</Text>
              <Switch
                value={Boolean(settings.autoAccept)}
                onValueChange={(value) => updateSetting('autoAccept', value)}
                trackColor={{ false: COLORS.border, true: COLORS.violet }}
                thumbColor={settings.autoAccept ? COLORS.text : '#D6D0DF'}
              />
            </View>

            <Text style={styles.fieldLabel}>{copy.timezone}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsWrap}>
              {TIMEZONE_OPTIONS.map((zone) => (
                <Chip
                  key={zone}
                  label={zone.replace('_', ' ')}
                  active={settings.timezone === zone}
                  onPress={() => updateSetting('timezone', zone)}
                />
              ))}
            </ScrollView>
          </View>

          {/* Exceptions */}
          <Text style={styles.sectionTitle}>{copy.exceptionsTitle}</Text>
          <View style={styles.card}>
            <Text style={styles.cardHint}>{copy.exceptionsHint}</Text>
            {(settings.exceptions || []).length === 0 ? (
              <Text style={styles.emptyText}>{copy.noExceptions}</Text>
            ) : (
              settings.exceptions.map((item) => (
                <View key={item.date} style={styles.exceptionCard}>
                  <View style={styles.exceptionTop}>
                    <View style={styles.exceptionDateWrap}>
                      <CalendarDays size={15} color={COLORS.violetLight} />
                      <Text style={styles.exceptionDate}>{item.date}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.deleteButton}
                      onPress={() => removeException(item.date)}
                      accessibilityRole="button"
                      accessibilityLabel={copy.remove}
                    >
                      <Trash2 size={15} color={COLORS.red} />
                    </TouchableOpacity>
                  </View>
                  <View style={styles.exceptionRow}>
                    <Chip
                      label={copy.exceptionClosed}
                      active={Boolean(item.closed)}
                      onPress={() => updateException(item.date, { closed: true })}
                    />
                    <Chip
                      label={copy.exceptionOpen}
                      active={!item.closed}
                      onPress={() => updateException(item.date, { closed: false })}
                    />
                  </View>
                  {!item.closed ? (
                    <View style={styles.dayTimes}>
                      <TimeButton
                        value={item.open}
                        placeholder="09:00"
                        onPress={() => openTimePicker({ type: 'exception', date: item.date, field: 'open' })}
                      />
                      <Text style={styles.dayDash}>–</Text>
                      <TimeButton
                        value={item.close}
                        placeholder="17:00"
                        onPress={() => openTimePicker({ type: 'exception', date: item.date, field: 'close' })}
                      />
                    </View>
                  ) : null}
                  <TextInput
                    style={styles.input}
                    value={item.reason || ''}
                    onChangeText={(value) => updateException(item.date, { reason: value })}
                    placeholder={copy.reasonPlaceholder}
                    placeholderTextColor={COLORS.muted}
                    maxLength={80}
                  />
                </View>
              ))
            )}
            <TouchableOpacity
              style={styles.addButton}
              onPress={() => setExceptionDatePickerVisible(true)}
              accessibilityRole="button"
            >
              <Plus size={16} color={COLORS.violetLight} />
              <Text style={styles.addButtonText}>{copy.addException}</Text>
            </TouchableOpacity>
          </View>

          {/* Prix des services */}
          <Text style={styles.sectionTitle}>{copy.pricesTitle}</Text>
          <View style={styles.card}>
            <Text style={styles.cardHint}>{copy.pricesHint}</Text>
            {services.length && services.some((service) => !(Number(servicePrices[String(service._id)]) > 0)) ? (
              <View style={styles.warningBox}>
                <View style={styles.warningHeader}>
                  <AlertTriangle size={16} color={COLORS.amber} />
                  <Text style={styles.warningTitle}>{copy.pricesMissing}</Text>
                </View>
              </View>
            ) : null}
            {services.length ? services.map((service) => (
              <View key={String(service._id)} style={styles.servicePriceRow}>
                <Text style={styles.servicePriceName} numberOfLines={2}>{service.name}</Text>
                <TextInput
                  style={[styles.input, styles.servicePriceInput]}
                  value={servicePrices[String(service._id)] ?? ''}
                  onChangeText={(value) => setServicePrices((prev) => ({ ...prev, [String(service._id)]: value }))}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={COLORS.muted}
                  maxLength={10}
                  accessibilityLabel={`${service.name} ${copy.priceLabel}`}
                />
              </View>
            )) : (
              <Text style={styles.emptyText}>{copy.noServices}</Text>
            )}
          </View>

          {/* Acompte */}
          <Text style={styles.sectionTitle}>{copy.depositTitle}</Text>
          <View style={styles.card}>
            <View style={styles.switchRow}>
              <View style={styles.switchCopy}>
                <View style={styles.inlineTitle}>
                  <Wallet size={16} color={COLORS.violetLight} />
                  <Text style={styles.cardTitle}>{copy.depositEnable}</Text>
                </View>
              </View>
              <Switch
                value={Boolean(settings.deposit.enabled)}
                onValueChange={(value) => updateDeposit('enabled', value)}
                trackColor={{ false: COLORS.border, true: COLORS.violet }}
                thumbColor={settings.deposit.enabled ? COLORS.text : '#D6D0DF'}
              />
            </View>

            {settings.deposit.enabled ? (
              <>
                {!paymentOptions.stripe && !paymentOptions.paypal ? (
                  <View style={styles.warningBox}>
                    <View style={styles.warningHeader}>
                      <AlertTriangle size={16} color={COLORS.amber} />
                      <Text style={styles.warningTitle}>{copy.depositOfflineTitle}</Text>
                    </View>
                    <Text style={styles.warningText}>{copy.depositOfflineHint}</Text>
                    <TouchableOpacity
                      style={styles.warningButton}
                      onPress={() => navigation.navigate('CompanyPaymentSettings', { companyId })}
                      accessibilityRole="button"
                    >
                      <Text style={styles.warningButtonText}>{copy.connectPayments}</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
                <View style={styles.chipsWrap}>
                  <Chip
                    label={copy.depositPercent}
                    active={settings.deposit.type !== 'fixed'}
                    onPress={() => updateDeposit('type', 'percent')}
                  />
                  <Chip
                    label={copy.depositFixed}
                    active={settings.deposit.type === 'fixed'}
                    onPress={() => updateDeposit('type', 'fixed')}
                  />
                </View>
                <Text style={styles.fieldLabel}>
                  {settings.deposit.type === 'fixed' ? copy.depositValueFixed : copy.depositValuePercent}
                </Text>
                <TextInput
                  style={styles.input}
                  value={depositValue}
                  onChangeText={setDepositValue}
                  keyboardType="decimal-pad"
                  placeholder="20"
                  placeholderTextColor={COLORS.muted}
                  maxLength={8}
                />
                <Text style={styles.fieldLabel}>{copy.depositMin}</Text>
                <TextInput
                  style={styles.input}
                  value={depositMin}
                  onChangeText={setDepositMin}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={COLORS.muted}
                  maxLength={8}
                />
                <Text style={styles.fieldLabel}>{copy.refundWindow}</Text>
                <View style={styles.chipsWrap}>
                  {REFUND_OPTIONS.map((hours) => (
                    <Chip
                      key={hours}
                      label={`${hours} ${copy.hoursBefore}`}
                      active={Number(settings.deposit.refundWindowHours) === hours}
                      onPress={() => updateDeposit('refundWindowHours', hours)}
                    />
                  ))}
                </View>
                {depositPreview ? (
                  <View style={styles.previewBox}>
                    <Text style={styles.previewLabel}>{copy.depositExample}</Text>
                    <Text style={styles.previewText}>
                      {copy.depositPreview(depositPreview.deposit, depositPreview.rest, depositPreview.base, depositPreview.rate)}
                    </Text>
                  </View>
                ) : null}
              </>
            ) : (
              <Text style={styles.emptyText}>{copy.depositNone}</Text>
            )}
          </View>

          {/* Aperçu client */}
          <Text style={styles.sectionTitle}>{copy.previewTitle}</Text>
          <View style={[styles.card, styles.previewCard]}>
            <Text style={styles.previewBig}>{weeklyPreview}</Text>
            <Text style={styles.previewText}>{copy.previewSlots(Number(settings.slotDurationMinutes) || 60)}</Text>
            <View style={styles.previewDivider} />
            <Text style={styles.previewLabel}>{copy.previewPricesTitle}</Text>
            {services.some((service) => Number(servicePrices[String(service._id)]) > 0) ? (
              services
                .filter((service) => Number(servicePrices[String(service._id)]) > 0)
                .slice(0, 6)
                .map((service) => (
                  <View key={`preview-${String(service._id)}`} style={styles.previewPriceRow}>
                    <Text style={styles.previewPriceName} numberOfLines={1}>{service.name}</Text>
                    <Text style={styles.previewPriceValue}>{`$${Number(servicePrices[String(service._id)]).toFixed(2)}`}</Text>
                  </View>
                ))
            ) : (
              <Text style={styles.previewWarning}>{copy.previewNoPrice}</Text>
            )}
            {depositPreview ? (
              <Text style={styles.previewDepositText}>{copy.previewDeposit(depositPreview.rate, depositPreview.deposit.toFixed(2))}</Text>
            ) : null}
          </View>

          {error ? <Text style={styles.errorText} accessibilityRole="alert">{error}</Text> : null}

          <TouchableOpacity
            style={[styles.saveButton, saving && styles.saveButtonDisabled]}
            onPress={handleSave}
            disabled={saving}
            accessibilityRole="button"
          >
            {saving ? (
              <ActivityIndicator color={COLORS.text} size="small" />
            ) : (
              <>
                <Save size={18} color={COLORS.text} />
                <Text style={styles.saveButtonText}>{copy.save}</Text>
              </>
            )}
          </TouchableOpacity>
          <View style={{ height: 28 }} />
        </ScrollView>
      </KeyboardAvoidingView>

      <DateTimePickerModal
        isVisible={Boolean(timeTarget)}
        mode="time"
        is24Hour
        date={parseTime(
          timeTarget?.type === 'break'
            ? (timeTarget.field === 'breakStart' ? breakStart : breakEnd) || '09:00'
            : timeTarget?.type === 'exception'
              ? (settings.exceptions.find((item) => item.date === timeTarget.date)?.[timeTarget.field] || '09:00')
              : settings.weekly[timeTarget?.dayIndex]?.[timeTarget?.field] || '09:00'
        )}
        onConfirm={handleConfirmTime}
        onCancel={closeTimePicker}
        confirmText={isFrench ? 'Valider' : 'Confirm'}
        cancelText={isFrench ? 'Annuler' : 'Cancel'}
      />

      <DateTimePickerModal
        isVisible={exceptionDatePickerVisible}
        mode="date"
        date={new Date()}
        minimumDate={new Date()}
        onConfirm={addExceptionDate}
        onCancel={() => setExceptionDatePickerVisible(false)}
        confirmText={isFrench ? 'Ajouter' : 'Add'}
        cancelText={isFrench ? 'Annuler' : 'Cancel'}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  centered: { alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  iconButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: COLORS.surfaceRaised,
  },
  headerCopy: { flex: 1 },
  title: { color: COLORS.text, fontSize: 20, fontWeight: '800' },
  subtitle: { color: COLORS.muted, fontSize: 12, marginTop: 3 },
  content: { padding: 18, paddingBottom: 40, gap: 10 },
  sectionTitle: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.7,
    marginTop: 8,
    marginBottom: 2,
  },
  card: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    gap: 8,
  },
  cardTitle: { color: COLORS.text, fontSize: 15, fontWeight: '800' },
  cardHint: { color: COLORS.muted, fontSize: 12, lineHeight: 17, marginTop: 4 },
  inlineTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  switchCopy: { flex: 1 },
  fieldLabel: { color: COLORS.muted, fontSize: 12, fontWeight: '700', marginTop: 8 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceRaised,
  },
  chipActive: { backgroundColor: COLORS.violet, borderColor: COLORS.violet },
  chipText: { color: COLORS.muted, fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: COLORS.text },
  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  dayName: { color: COLORS.text, fontSize: 13, fontWeight: '700', width: 78 },
  dayClosedWrap: { flex: 1, alignItems: 'flex-start', paddingLeft: 4 },
  dayClosedText: { color: COLORS.muted, fontSize: 12, fontWeight: '600' },
  dayTimes: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  dayDash: { color: COLORS.muted, fontSize: 12 },
  timeButton: {
    flex: 1,
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceRaised,
  },
  timeButtonText: { color: COLORS.text, fontSize: 12, fontWeight: '800' },
  timeButtonPlaceholder: { color: COLORS.muted, fontWeight: '600' },
  breakRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  breakField: { flex: 1, gap: 6 },
  clearBreakButton: { alignSelf: 'flex-start', marginTop: 6, paddingVertical: 6, paddingHorizontal: 8 },
  clearBreakText: { color: COLORS.red, fontSize: 12, fontWeight: '700' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 4 },
  stepperButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: COLORS.surfaceRaised,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  stepperButtonText: { color: COLORS.text, fontSize: 18, fontWeight: '800' },
  stepperValue: { color: COLORS.text, fontSize: 16, fontWeight: '800', minWidth: 22, textAlign: 'center' },
  input: {
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceRaised,
    color: COLORS.text,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  warningBox: {
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(245,189,98,0.45)',
    backgroundColor: 'rgba(245,189,98,0.10)',
    gap: 6,
  },
  warningHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  warningTitle: { color: COLORS.amber, fontSize: 13, fontWeight: '800', flex: 1 },
  warningText: { color: COLORS.text, fontSize: 12, lineHeight: 17 },
  warningButton: {
    alignSelf: 'flex-start',
    marginTop: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.violet,
  },
  warningButtonText: { color: COLORS.text, fontSize: 12, fontWeight: '800' },
  servicePriceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  servicePriceName: { flex: 1, color: COLORS.text, fontSize: 13, fontWeight: '700' },
  servicePriceInput: { width: 110 },
  emptyText: { color: COLORS.muted, fontSize: 12, fontStyle: 'italic', paddingVertical: 4 },
  exceptionCard: {
    marginTop: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceRaised,
    gap: 8,
  },
  exceptionTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  exceptionDateWrap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  exceptionDate: { color: COLORS.text, fontSize: 13, fontWeight: '800' },
  exceptionRow: { flexDirection: 'row', gap: 8 },
  deleteButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: 'rgba(248,113,113,0.12)',
  },
  addButton: {
    marginTop: 8,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.violet,
    backgroundColor: 'rgba(139,92,246,0.10)',
  },
  addButtonText: { color: COLORS.violetLight, fontSize: 13, fontWeight: '800' },
  previewBox: {
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(139,92,246,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(139,92,246,0.35)',
    gap: 4,
  },
  previewLabel: { color: COLORS.violetLight, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  previewText: { color: COLORS.text, fontSize: 13, lineHeight: 19 },
  previewCard: { borderColor: 'rgba(139,92,246,0.5)' },
  previewDivider: { height: 1, backgroundColor: COLORS.border, marginVertical: 6 },
  previewPriceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 2 },
  previewPriceName: { flex: 1, color: COLORS.text, fontSize: 12.5 },
  previewPriceValue: { color: COLORS.violetLight, fontSize: 12.5, fontWeight: '800' },
  previewWarning: { color: COLORS.amber, fontSize: 12, lineHeight: 17 },
  previewDepositText: { color: COLORS.text, fontSize: 12.5, fontWeight: '700', marginTop: 4 },
  previewBig: { color: COLORS.text, fontSize: 15, fontWeight: '800', lineHeight: 22 },
  errorText: {
    color: COLORS.red,
    fontSize: 13,
    lineHeight: 18,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#2A171D',
  },
  saveButton: {
    marginTop: 8,
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: 14,
    backgroundColor: COLORS.violet,
  },
  saveButtonDisabled: { opacity: 0.6 },
  saveButtonText: { color: COLORS.text, fontSize: 15, fontWeight: '800' },
});
