import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import DateTimePickerModal from 'react-native-modal-datetime-picker';
import { Bell, CalendarDays, ChevronLeft, Clock, MapPin, Plus, Trash2, Video, X } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useUser } from '../context/UserContext';
import { useTheme } from '../context/ThemeContext';
import { createPersonalAppointment, deletePersonalAppointment, getMyAgenda } from '../services/api';
import { syncPersonalMeetingNotifications } from '../services/personalMeetingNotifications';

function defaultStartDate() {
  const date = new Date();
  date.setSeconds(0, 0);
  date.setMinutes(date.getMinutes() + 30);
  date.setMinutes(Math.ceil(date.getMinutes() / 30) * 30, 0, 0);
  return date;
}

function formatDate(value, locale) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(locale, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
}

function formatShortDate(value, locale) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(locale, { weekday: 'short', day: '2-digit', month: 'short' });
}

function formatTime(value, locale) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

function getReminderLabel(minutes, copy) {
  const value = Number(minutes) || 0;
  return copy.reminderLabels?.[value] || '';
}

function statusTone(status) {
  const key = String(status || '').toLowerCase();
  if (['accepted', 'confirmed'].includes(key)) return 'success';
  if (['rejected', 'cancelled', 'no_show'].includes(key)) return 'danger';
  if (key === 'pending') return 'warning';
  return 'neutral';
}

const AgendaCard = React.memo(function AgendaCard({ item, isNext, locale, copy, COLORS, styles, onDelete, onOpenVideo }) {
  const displayDate = item.displayAt ? new Date(item.displayAt) : null;
  const validDate = displayDate && !Number.isNaN(displayDate.getTime());
  const itemTitle = item.title || (item.kind === 'personal' ? copy.untitled : copy.goonAppointment);
  const place = item.kind === 'personal'
    ? item.location
    : [item.companyName, item.location].filter(Boolean).join(' · ');
  const statusLabel = copy.statuses[item.status] || copy.statuses.planned;
  const tone = statusTone(item.status);
  const badgeTone = tone === 'success'
    ? styles.statusSuccess
    : tone === 'danger'
      ? styles.statusDanger
      : tone === 'warning'
        ? styles.statusWarning
        : styles.statusNeutral;
  const badgeTextTone = tone === 'success'
    ? styles.statusSuccessText
    : tone === 'danger'
      ? styles.statusDangerText
      : tone === 'warning'
        ? styles.statusWarningText
        : styles.statusNeutralText;

  return (
    <View style={[styles.card, isNext && styles.cardNext]}>
      <View style={styles.cardTop}>
        <View style={[styles.dateBadge, isNext && styles.dateBadgeNext]}>
          <Text style={[styles.dateDay, isNext && styles.dateDayNext]}>{validDate ? displayDate.toLocaleDateString(locale, { day: '2-digit' }) : '--'}</Text>
          <Text style={[styles.dateMonth, isNext && styles.dateMonthNext]}>{validDate ? displayDate.toLocaleDateString(locale, { month: 'short' }).replace('.', '').toUpperCase() : ''}</Text>
        </View>
        <View style={styles.cardCopy}>
          <View style={styles.cardTitleRow}>
            <Text style={styles.cardTitle} numberOfLines={2}>{itemTitle}</Text>
            {isNext ? <Text style={styles.nextTag}>{copy.nextTag}</Text> : null}
          </View>
          <View style={styles.metaRow}>
            <Clock size={13} color={COLORS.accent} />
            <Text style={styles.metaText}>
              {validDate ? `${formatShortDate(item.displayAt, locale)} · ${formatTime(item.displayAt, locale)}` : copy.untitled}
              {item.kind === 'personal' && item.durationMinutes ? ` · ${item.durationMinutes} ${copy.minutes}` : ''}
            </Text>
          </View>
          {place ? (
            <View style={styles.metaRow}>
              <MapPin size={13} color={COLORS.muted} />
              <Text style={styles.metaText} numberOfLines={2}>{place}</Text>
            </View>
          ) : null}
          {item.kind === 'personal' && item.reminderMinutesBefore > 0 ? (
            <View style={styles.metaRow}>
              <Bell size={13} color={COLORS.muted} />
              <Text style={styles.metaText}>{getReminderLabel(item.reminderMinutesBefore, copy)}</Text>
            </View>
          ) : null}
        </View>
      </View>
      <View style={styles.cardBottom}>
        <View style={styles.badges}>
          <Text style={[styles.sourceBadge, item.kind === 'personal' ? styles.sourceBadgeManual : styles.sourceBadgeGoon]}>
            {item.kind === 'personal' ? copy.manual : copy.goon}
          </Text>
          <Text style={[styles.statusBadge, badgeTone, badgeTextTone]}>{statusLabel}</Text>
        </View>
        {item.kind === 'personal' ? (
          <TouchableOpacity
            style={styles.deleteButton}
            onPress={() => onDelete(item)}
            accessibilityRole="button"
            accessibilityLabel={copy.deleteConfirm}
          >
            <Trash2 size={16} color={COLORS.danger} />
          </TouchableOpacity>
        ) : null}
      </View>
      {item.kind === 'personal' && item.videoLink ? (
        <TouchableOpacity
          style={styles.videoButton}
          onPress={() => onOpenVideo(item.videoLink)}
          accessibilityRole="link"
          accessibilityLabel={`${copy.joinVideo}: ${item.videoLink}`}
        >
          <Video size={15} color={COLORS.accent} />
          <Text style={styles.videoButtonText} numberOfLines={1}>{copy.joinVideo}</Text>
        </TouchableOpacity>
      ) : null}
      {item.kind === 'personal' && item.notes ? (
        <Text style={styles.notesText} numberOfLines={3}>{item.notes}</Text>
      ) : null}
    </View>
  );
});

export default function MyAgendaScreen({ navigation }) {
  const { colors: theme } = useTheme();
  const COLORS = useMemo(() => ({
    background: theme.background,
    surface: theme.surface,
    border: theme.border,
    text: theme.text,
    muted: theme.muted,
    accent: theme.pink,
    accentDark: '#6A1FA0',
    accentSoft: `${theme.pink}1A`,
    danger: '#E0556B',
    dangerSoft: '#FBE9EC',
    warning: '#B7791F',
    warningSoft: '#FDF3E1',
    success: theme.green,
    successSoft: `${theme.green}22`,
  }), [theme]);
  const styles = useMemo(() => createStyles(COLORS), [COLORS]);
  const insets = useSafeAreaInsets();
  const { isGuest } = useUser();
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const locale = isFrench ? 'fr-FR' : 'en-US';

  const copy = useMemo(() => (isFrench
    ? {
        title: 'Mes rendez-vous',
        subtitle: 'Vos réservations GoOn et vos rendez-vous personnels, au même endroit.',
        back: 'Retour',
        add: 'Ajouter un rendez-vous',
        addShort: 'Ajouter',
        heroEyebrow: 'VOTRE AGENDA',
        heroNext: 'Prochain rendez-vous',
        noUpcoming: 'Aucun rendez-vous à venir',
        noUpcomingHint: 'Ajoutez un rendez-vous pour garder votre agenda à jour.',
        upcomingShort: 'À venir',
        manualShort: 'Ajoutés par vous',
        formTitle: 'Nouveau rendez-vous',
        closeForm: 'Fermer le formulaire',
        fieldTitle: 'Intitulé',
        titlePlaceholder: 'Ex. : Dentiste, réunion, coiffeur…',
        fieldDate: 'Date',
        fieldTime: 'Heure',
        fieldLocation: 'Lieu (optionnel)',
        locationPlaceholder: 'Adresse ou lieu',
        fieldVideoLink: 'Lien visio (optionnel)',
        videoLinkPlaceholder: 'https://meet.google.com/...',
        fieldReminder: 'Rappel avant le rendez-vous',
        reminderChoices: [
          { value: 0, label: 'Aucun' },
          { value: 15, label: '15 min avant' },
          { value: 30, label: '30 min avant' },
          { value: 60, label: '1 h avant' },
          { value: 1440, label: '1 jour avant' },
        ],
        reminderLabels: {
          15: 'Rappel 15 min avant',
          30: 'Rappel 30 min avant',
          60: 'Rappel 1 h avant',
          1440: 'Rappel 1 jour avant',
        },
        joinVideo: 'Rejoindre la visio',
        invalidVideoLink: 'Ajoutez un lien http ou https valide.',
        videoLinkError: 'Impossible d’ouvrir le lien visio.',
        fieldNotes: 'Notes (optionnel)',
        notesPlaceholder: 'Détails utiles…',
        save: 'Enregistrer',
        saving: 'Enregistrement…',
        cancel: 'Annuler',
        requiredTitle: 'Ajoutez un intitulé au rendez-vous.',
        saveError: 'Impossible d’enregistrer le rendez-vous.',
        deleteError: 'Impossible de supprimer ce rendez-vous.',
        deleteTitle: 'Supprimer ce rendez-vous ?',
        deleteMessage: 'Ce rendez-vous ajouté manuellement sera supprimé définitivement.',
        deleteConfirm: 'Supprimer',
        loading: 'Chargement de vos rendez-vous…',
        error: 'Impossible de charger vos rendez-vous.',
        signIn: 'Connectez-vous pour retrouver tous vos rendez-vous.',
        signInAction: 'Se connecter',
        filterAll: 'Tous',
        upcoming: 'À venir',
        past: 'Passés et annulés',
        emptyTitle: 'Aucun rendez-vous',
        emptyHint: 'Vos réservations GoOn et vos rendez-vous ajoutés apparaîtront ici.',
        emptyFilter: 'Aucun rendez-vous dans cette catégorie.',
        goon: 'GoOn',
        manual: 'Ajouté par vous',
        goonAppointment: 'Rendez-vous GoOn',
        untitled: 'Rendez-vous',
        minutes: 'min',
        nextTag: 'Prochain',
        statuses: {
          pending: 'En attente',
          accepted: 'Confirmé',
          confirmed: 'Confirmé',
          rejected: 'Refusé',
          cancelled: 'Annulé',
          completed: 'Terminé',
          no_show: 'Absent',
          planned: 'Planifié',
        },
      }
    : {
        title: 'My appointments',
        subtitle: 'Your GoOn bookings and your personal appointments in one place.',
        back: 'Back',
        add: 'Add an appointment',
        addShort: 'Add',
        heroEyebrow: 'YOUR AGENDA',
        heroNext: 'Next appointment',
        noUpcoming: 'No upcoming appointment',
        noUpcomingHint: 'Add an appointment to keep your agenda up to date.',
        upcomingShort: 'Upcoming',
        manualShort: 'Added by you',
        formTitle: 'New appointment',
        closeForm: 'Close form',
        fieldTitle: 'Title',
        titlePlaceholder: 'E.g. Dentist, meeting, hairdresser…',
        fieldDate: 'Date',
        fieldTime: 'Time',
        fieldLocation: 'Location (optional)',
        locationPlaceholder: 'Address or place',
        fieldVideoLink: 'Video link (optional)',
        videoLinkPlaceholder: 'https://meet.google.com/...',
        fieldReminder: 'Reminder before the appointment',
        reminderChoices: [
          { value: 0, label: 'None' },
          { value: 15, label: '15 min before' },
          { value: 30, label: '30 min before' },
          { value: 60, label: '1 h before' },
          { value: 1440, label: '1 day before' },
        ],
        reminderLabels: {
          15: 'Reminder 15 min before',
          30: 'Reminder 30 min before',
          60: 'Reminder 1 h before',
          1440: 'Reminder 1 day before',
        },
        joinVideo: 'Join video call',
        invalidVideoLink: 'Add a valid http or https link.',
        videoLinkError: 'Unable to open the video link.',
        fieldNotes: 'Notes (optional)',
        notesPlaceholder: 'Useful details…',
        save: 'Save',
        saving: 'Saving…',
        cancel: 'Cancel',
        requiredTitle: 'Add a title for the appointment.',
        saveError: 'Unable to save the appointment.',
        deleteError: 'Unable to delete this appointment.',
        deleteTitle: 'Delete this appointment?',
        deleteMessage: 'This manually added appointment will be permanently deleted.',
        deleteConfirm: 'Delete',
        loading: 'Loading your appointments…',
        error: 'Unable to load your appointments.',
        signIn: 'Sign in to find all your appointments.',
        signInAction: 'Sign in',
        filterAll: 'All',
        upcoming: 'Upcoming',
        past: 'Past and cancelled',
        emptyTitle: 'No appointments',
        emptyHint: 'Your GoOn bookings and manually added appointments will appear here.',
        emptyFilter: 'No appointment in this category.',
        goon: 'GoOn',
        manual: 'Added by you',
        goonAppointment: 'GoOn appointment',
        untitled: 'Appointment',
        minutes: 'min',
        nextTag: 'Next',
        statuses: {
          pending: 'Pending',
          accepted: 'Confirmed',
          confirmed: 'Confirmed',
          rejected: 'Rejected',
          cancelled: 'Cancelled',
          completed: 'Completed',
          no_show: 'No show',
          planned: 'Planned',
        },
      }), [isFrench]);

  const [items, setItems] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [startAt, setStartAt] = useState(defaultStartDate);
  const [location, setLocation] = useState('');
  const [videoLink, setVideoLink] = useState('');
  const [reminderMinutesBefore, setReminderMinutesBefore] = useState(15);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [pickerMode, setPickerMode] = useState('');
  const requestSeq = useRef(0);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (isGuest) {
      setIsLoading(false);
      setItems([]);
      return;
    }
    const seq = ++requestSeq.current;
    if (!silent) setIsLoading(true);
    try {
      const data = await getMyAgenda();
      if (seq !== requestSeq.current) return;
      const goon = (data.appointments || []).map((item) => ({
        ...item,
        kind: 'goon',
        displayAt: item.date || item.createdAt || null,
        sortAt: new Date(item.date || item.createdAt || 0).getTime() || 0,
      }));
      const personal = (data.personal || []).map((item) => ({
        ...item,
        kind: 'personal',
        displayAt: item.startAt || null,
        sortAt: new Date(item.startAt || 0).getTime() || 0,
      }));
      setItems([...goon, ...personal]);
      setError('');
    } catch (_) {
      if (seq === requestSeq.current) setError(copy.error);
    } finally {
      if (seq === requestSeq.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGuest, isFrench]);

  useFocusEffect(useCallback(() => {
    load();
    return () => { requestSeq.current += 1; };
  }, [load]));

  // Ask for notification permission and schedule a local prompt at each meeting start.
  // This works on simulator and device, even when remote push tokens are unavailable.
  useEffect(() => {
    if (isGuest || isLoading) return;
    const personal = items.filter((item) => item.kind === 'personal' && item.status === 'planned');
    syncPersonalMeetingNotifications(personal, { language: isFrench ? 'fr' : 'en' }).catch(() => {});
  }, [items, isGuest, isLoading, isFrench]);

  const openForm = useCallback(() => {
    setTitle('');
    setStartAt(defaultStartDate());
    setLocation('');
    setVideoLink('');
    setReminderMinutesBefore(15);
    setNotes('');
    setFormError('');
    setFormOpen(true);
  }, []);

  const submit = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFormError(copy.requiredTitle);
      return;
    }
    const cleanVideoLink = videoLink.trim();
    if (cleanVideoLink && !/^https?:\/\/[^\s]+$/i.test(cleanVideoLink)) {
      setFormError(copy.invalidVideoLink);
      return;
    }
    if (saving) return;
    setSaving(true);
    setFormError('');
    try {
      const created = await createPersonalAppointment({
        title: cleanTitle,
        startAt: startAt.toISOString(),
        location: location.trim(),
        videoLink: cleanVideoLink,
        reminderMinutesBefore,
        notes: notes.trim(),
      });
      if (created?.id) {
        const normalized = {
          ...created,
          kind: 'personal',
          displayAt: created.startAt || null,
          sortAt: new Date(created.startAt || 0).getTime() || 0,
        };
        setItems((current) => [...current.filter((entry) => !(entry.kind === 'personal' && entry.id === created.id)), normalized]);
      } else {
        await load({ silent: true });
      }
      setFormOpen(false);
    } catch (saveError) {
      setFormError(saveError?.response?.data?.error || copy.saveError);
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = useCallback((item) => {
    Alert.alert(copy.deleteTitle, copy.deleteMessage, [
      { text: copy.cancel, style: 'cancel' },
      {
        text: copy.deleteConfirm,
        style: 'destructive',
        onPress: async () => {
          try {
            await deletePersonalAppointment(item.id);
            setItems((current) => current.filter((entry) => !(entry.kind === 'personal' && entry.id === item.id)));
            setError('');
          } catch (deleteError) {
            setError(deleteError?.response?.data?.error || copy.deleteError);
          }
        },
      },
    ]);
  }, [copy]);

  const openVideoLink = useCallback(async (url) => {
    const safeUrl = String(url || '').trim();
    if (!/^https?:\/\/[^\s]+$/i.test(safeUrl)) {
      Alert.alert(copy.videoLinkError);
      return;
    }
    try {
      await Linking.openURL(safeUrl);
    } catch (_) {
      Alert.alert(copy.videoLinkError);
    }
  }, [copy]);

  const { upcoming, past } = useMemo(() => {
    const now = Date.now();
    const activeStatuses = ['cancelled', 'rejected', 'completed', 'no_show'];
    const sorted = [...items].sort((left, right) => left.sortAt - right.sortAt);
    const nextUpcoming = sorted.filter((item) => !activeStatuses.includes(String(item.status || '').toLowerCase()) && item.sortAt >= now);
    const nextPast = sorted
      .filter((item) => !nextUpcoming.includes(item))
      .sort((left, right) => right.sortAt - left.sortAt);
    return { upcoming: nextUpcoming, past: nextPast };
  }, [items]);

  const personalCount = useMemo(() => items.filter((item) => item.kind === 'personal').length, [items]);
  const nextItem = upcoming[0] || null;
  const filterOptions = useMemo(() => ([
    { key: 'all', label: `${copy.filterAll} (${items.length})` },
    { key: 'upcoming', label: `${copy.upcoming} (${upcoming.length})` },
    { key: 'past', label: `${copy.past} (${past.length})` },
  ]), [copy, items.length, upcoming.length, past.length]);

  const sections = useMemo(() => {
    const result = [];
    if (filter !== 'past' && upcoming.length) {
      result.push({ key: 'upcoming', title: copy.upcoming, data: upcoming });
    }
    if (filter !== 'upcoming' && past.length) {
      result.push({ key: 'past', title: copy.past, data: past });
    }
    return result;
  }, [copy, filter, upcoming, past]);

  const renderItem = useCallback(({ item, section, index }) => (
    <AgendaCard
      item={item}
      isNext={section.key === 'upcoming' && index === 0}
      locale={locale}
      copy={copy}
      COLORS={COLORS}
      styles={styles}
      onDelete={confirmDelete}
      onOpenVideo={openVideoLink}
    />
  ), [COLORS, confirmDelete, copy, locale, openVideoLink, styles]);

  const renderSectionHeader = useCallback(({ section }) => (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{section.title}</Text>
      <View style={styles.sectionCount}>
        <Text style={styles.sectionCountText}>{section.data.length}</Text>
      </View>
    </View>
  ), [styles]);

  const listHeader = (
    <View style={styles.listHeader}>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <View style={styles.hero}>
        <View style={styles.heroGlowA} />
        <View style={styles.heroGlowB} />
        <Text style={styles.heroEyebrow}>{copy.heroEyebrow}</Text>
        <Text style={styles.heroLabel}>{nextItem ? copy.heroNext : copy.noUpcoming}</Text>
        <Text style={styles.heroTitle} numberOfLines={2}>{nextItem ? (nextItem.title || copy.goonAppointment) : copy.noUpcomingHint}</Text>
        {nextItem ? (
          <Text style={styles.heroDate} numberOfLines={1}>
            {formatDate(nextItem.displayAt, locale)} · {formatTime(nextItem.displayAt, locale)}
          </Text>
        ) : null}
        <View style={styles.heroStatsRow}>
          <View style={styles.heroStat}>
            <Text style={styles.heroStatValue}>{upcoming.length}</Text>
            <Text style={styles.heroStatLabel} numberOfLines={1}>{copy.upcomingShort}</Text>
          </View>
          <View style={styles.heroDivider} />
          <View style={styles.heroStat}>
            <Text style={styles.heroStatValue}>{personalCount}</Text>
            <Text style={styles.heroStatLabel} numberOfLines={1}>{copy.manualShort}</Text>
          </View>
          <TouchableOpacity onPress={openForm} style={styles.heroCta} accessibilityRole="button" accessibilityLabel={copy.add}>
            <Plus size={16} color={COLORS.accent} />
            <Text style={styles.heroCtaText} numberOfLines={1}>{copy.addShort}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {formOpen ? (
        <View style={styles.formCard}>
          <View style={styles.formHeader}>
            <Text style={styles.formTitle}>{copy.formTitle}</Text>
            <TouchableOpacity onPress={() => setFormOpen(false)} style={styles.closeButton} accessibilityRole="button" accessibilityLabel={copy.closeForm}>
              <X size={18} color={COLORS.muted} />
            </TouchableOpacity>
          </View>
          <Text style={styles.label}>{copy.fieldTitle}</Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder={copy.titlePlaceholder}
            placeholderTextColor={COLORS.muted}
            style={styles.input}
            maxLength={120}
            accessibilityLabel={copy.fieldTitle}
          />
          <View style={styles.formRow}>
            <View style={styles.formColumn}>
              <Text style={styles.label}>{copy.fieldDate}</Text>
              <TouchableOpacity style={styles.pickerField} onPress={() => setPickerMode('date')} accessibilityRole="button" accessibilityLabel={copy.fieldDate}>
                <CalendarDays size={15} color={COLORS.accent} />
                <Text style={styles.pickerText} numberOfLines={1}>{formatShortDate(startAt, locale)}</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.formColumn}>
              <Text style={styles.label}>{copy.fieldTime}</Text>
              <TouchableOpacity style={styles.pickerField} onPress={() => setPickerMode('time')} accessibilityRole="button" accessibilityLabel={copy.fieldTime}>
                <Clock size={15} color={COLORS.accent} />
                <Text style={styles.pickerText} numberOfLines={1}>{formatTime(startAt, locale)}</Text>
              </TouchableOpacity>
            </View>
          </View>
          <Text style={styles.label}>{copy.fieldReminder}</Text>
          <View style={styles.reminderChipsRow}>
            {copy.reminderChoices.map((choice) => {
              const active = reminderMinutesBefore === choice.value;
              return (
                <TouchableOpacity
                  key={choice.value}
                  onPress={() => setReminderMinutesBefore(choice.value)}
                  style={[styles.reminderChip, active && styles.reminderChipActive]}
                  accessibilityRole="button"
                  accessibilityLabel={choice.label}
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.reminderChipText, active && styles.reminderChipTextActive]}>{choice.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={styles.label}>{copy.fieldLocation}</Text>
          <TextInput
            value={location}
            onChangeText={setLocation}
            placeholder={copy.locationPlaceholder}
            placeholderTextColor={COLORS.muted}
            style={styles.input}
            maxLength={200}
            accessibilityLabel={copy.fieldLocation}
          />
          <Text style={styles.label}>{copy.fieldVideoLink}</Text>
          <TextInput
            value={videoLink}
            onChangeText={setVideoLink}
            placeholder={copy.videoLinkPlaceholder}
            placeholderTextColor={COLORS.muted}
            style={styles.input}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            maxLength={500}
            accessibilityLabel={copy.fieldVideoLink}
          />
          <Text style={styles.label}>{copy.fieldNotes}</Text>
          <TextInput
            value={notes}
            onChangeText={setNotes}
            placeholder={copy.notesPlaceholder}
            placeholderTextColor={COLORS.muted}
            style={[styles.input, styles.notesInput]}
            multiline
            maxLength={1000}
            accessibilityLabel={copy.fieldNotes}
          />
          {formError ? <Text style={styles.errorText}>{formError}</Text> : null}
          <View style={styles.formActions}>
            <TouchableOpacity onPress={() => setFormOpen(false)} style={styles.secondaryButton} accessibilityRole="button" accessibilityLabel={copy.cancel}>
              <Text style={styles.secondaryButtonText}>{copy.cancel}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={submit} disabled={saving} style={[styles.saveButton, saving && styles.buttonDisabled]} accessibilityRole="button" accessibilityLabel={copy.save}>
              <Text style={styles.primaryButtonText}>{saving ? copy.saving : copy.save}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {items.length ? (
        <View style={styles.tabsRow}>
          {filterOptions.map((option) => {
            const active = filter === option.key;
            return (
              <TouchableOpacity
                key={option.key}
                onPress={() => setFilter(option.key)}
                style={[styles.filterTab, active && styles.filterTabActive]}
                accessibilityRole="button"
                accessibilityLabel={option.label}
              >
                <Text style={[styles.filterTabText, active && styles.filterTabTextActive]} numberOfLines={1}>{option.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={copy.back}>
          <ChevronLeft size={22} color={COLORS.accent} />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <Text style={styles.title} accessibilityRole="header">{copy.title}</Text>
          <Text style={styles.subtitle} numberOfLines={2}>{copy.subtitle}</Text>
        </View>
        {!isGuest ? (
          <TouchableOpacity onPress={openForm} style={styles.addIconButton} accessibilityRole="button" accessibilityLabel={copy.add}>
            <Plus size={21} color="#FFFFFF" />
          </TouchableOpacity>
        ) : <View style={styles.backButton} />}
      </View>

      {isGuest ? (
        <View style={styles.guestBox}>
          <View style={styles.emptyCard}>
            <CalendarDays size={28} color={COLORS.accent} />
            <Text style={styles.emptyTitle}>{copy.signIn}</Text>
            <TouchableOpacity onPress={() => navigation.navigate('Login')} style={styles.saveButton} accessibilityRole="button" accessibilityLabel={copy.signInAction}>
              <Text style={styles.primaryButtonText}>{copy.signInAction}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : isLoading && !items.length ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator color={COLORS.accent} />
          <Text style={styles.loadingText}>{copy.loading}</Text>
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => `${item.kind}-${item.id}`}
          renderItem={renderItem}
          renderSectionHeader={renderSectionHeader}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={(
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>{items.length ? copy.emptyFilter : copy.emptyTitle}</Text>
              {!items.length ? <Text style={styles.emptyHint}>{copy.emptyHint}</Text> : null}
            </View>
          )}
          contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, 16) + 28 }]}
          stickySectionHeadersEnabled={false}
          showsVerticalScrollIndicator={false}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={7}
          removeClippedSubviews
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => { setIsRefreshing(true); load({ silent: true }); }} tintColor={COLORS.accent} />}
        />
      )}

      <DateTimePickerModal
        isVisible={pickerMode === 'date'}
        mode="date"
        date={startAt}
        onConfirm={(picked) => {
          setStartAt((current) => {
            const next = new Date(current);
            next.setFullYear(picked.getFullYear(), picked.getMonth(), picked.getDate());
            return next;
          });
          setPickerMode('');
        }}
        onCancel={() => setPickerMode('')}
      />
      <DateTimePickerModal
        isVisible={pickerMode === 'time'}
        mode="time"
        date={startAt}
        is24Hour
        onConfirm={(picked) => {
          setStartAt((current) => {
            const next = new Date(current);
            next.setHours(picked.getHours(), picked.getMinutes(), 0, 0);
            return next;
          });
          setPickerMode('');
        }}
        onCancel={() => setPickerMode('')}
      />
    </SafeAreaView>
  );
}

const createStyles = (COLORS) => StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  headerCopy: { flex: 1, minWidth: 0 },
  title: { color: COLORS.text, fontSize: 20, fontWeight: '900', letterSpacing: -0.2 },
  subtitle: { color: COLORS.muted, fontSize: 11.5, lineHeight: 15, marginTop: 2 },
  addIconButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
    shadowColor: COLORS.accent,
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  guestBox: { flex: 1, padding: 16, justifyContent: 'center' },
  content: { paddingHorizontal: 16, paddingTop: 14 },
  listHeader: { gap: 12, marginBottom: 2 },
  errorText: { color: COLORS.danger, fontSize: 12, lineHeight: 17 },
  hero: {
    overflow: 'hidden',
    borderRadius: 22,
    padding: 16,
    backgroundColor: COLORS.accent,
    shadowColor: COLORS.accent,
    shadowOpacity: 0.28,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  heroGlowA: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    top: -70,
    right: -40,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  heroGlowB: {
    position: 'absolute',
    width: 90,
    height: 90,
    borderRadius: 45,
    bottom: -46,
    left: -18,
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  heroEyebrow: { color: 'rgba(255,255,255,0.75)', fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  heroLabel: { color: 'rgba(255,255,255,0.9)', fontSize: 12, fontWeight: '700', marginTop: 8 },
  heroTitle: { color: '#FFFFFF', fontSize: 19, fontWeight: '900', lineHeight: 24, marginTop: 2 },
  heroDate: { color: 'rgba(255,255,255,0.86)', fontSize: 12, fontWeight: '600', marginTop: 3 },
  heroStatsRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14 },
  heroStat: { minWidth: 54 },
  heroStatValue: { color: '#FFFFFF', fontSize: 20, fontWeight: '900', lineHeight: 24 },
  heroStatLabel: { color: 'rgba(255,255,255,0.78)', fontSize: 10, fontWeight: '700' },
  heroDivider: { width: 1, height: 30, backgroundColor: 'rgba(255,255,255,0.22)' },
  heroCta: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
  },
  heroCtaText: { color: COLORS.accent, fontSize: 12, fontWeight: '800' },
  tabsRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  filterTab: {
    flex: 1,
    minHeight: 34,
    paddingHorizontal: 8,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterTabActive: { backgroundColor: COLORS.accentSoft, borderColor: COLORS.accent },
  filterTabText: { color: COLORS.muted, fontSize: 11, fontWeight: '700' },
  filterTabTextActive: { color: COLORS.accent },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 14,
    paddingBottom: 8,
  },
  sectionTitle: { color: COLORS.text, fontSize: 14, fontWeight: '800' },
  sectionCount: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionCountText: { color: COLORS.muted, fontSize: 10.5, fontWeight: '800' },
  card: {
    padding: 13,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 9,
    marginBottom: 10,
    shadowColor: '#1F1233',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  cardNext: {
    borderColor: COLORS.accent,
    borderWidth: 1.5,
    shadowColor: COLORS.accent,
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 3,
  },
  cardTop: { flexDirection: 'row', gap: 12 },
  dateBadge: {
    width: 52,
    height: 58,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accentSoft,
  },
  dateBadgeNext: { backgroundColor: COLORS.accent },
  dateDay: { color: COLORS.accent, fontSize: 21, fontWeight: '900', lineHeight: 24 },
  dateDayNext: { color: '#FFFFFF' },
  dateMonth: { color: COLORS.accent, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.6 },
  dateMonthNext: { color: 'rgba(255,255,255,0.88)' },
  cardCopy: { flex: 1, minWidth: 0, gap: 4 },
  cardTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  cardTitle: { color: COLORS.text, fontSize: 14.5, fontWeight: '800', lineHeight: 19, flex: 1 },
  nextTag: {
    overflow: 'hidden',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    fontSize: 9.5,
    fontWeight: '800',
    color: COLORS.accent,
    backgroundColor: COLORS.accentSoft,
  },
  metaRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 5 },
  metaText: { color: COLORS.muted, fontSize: 11.5, lineHeight: 16, flex: 1, fontWeight: '500' },
  cardBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  badges: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1 },
  sourceBadge: { overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3.5, borderRadius: 8, fontSize: 10.5, fontWeight: '800' },
  sourceBadgeGoon: { color: '#6A1FA0', backgroundColor: '#F3E8FF' },
  sourceBadgeManual: { color: COLORS.success, backgroundColor: COLORS.successSoft },
  statusBadge: { overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3.5, borderRadius: 8, fontSize: 10.5, fontWeight: '700' },
  statusNeutral: { backgroundColor: COLORS.background },
  statusNeutralText: { color: COLORS.muted },
  statusSuccess: { backgroundColor: COLORS.successSoft },
  statusSuccessText: { color: COLORS.success },
  statusWarning: { backgroundColor: COLORS.warningSoft },
  statusWarningText: { color: COLORS.warning },
  statusDanger: { backgroundColor: COLORS.dangerSoft },
  statusDangerText: { color: COLORS.danger },
  deleteButton: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.dangerSoft },
  videoButton: {
    minHeight: 36,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 10,
  },
  videoButtonText: { color: COLORS.accent, fontSize: 12.5, fontWeight: '800' },
  notesText: { color: COLORS.muted, fontSize: 12, lineHeight: 17, paddingTop: 2, fontStyle: 'italic' },
  formCard: {
    padding: 14,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 6,
    shadowColor: '#1F1233',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  formHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 },
  formTitle: { color: COLORS.text, fontSize: 16, fontWeight: '800', flex: 1 },
  closeButton: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.background },
  label: { color: COLORS.muted, fontSize: 11.5, fontWeight: '700', marginTop: 5 },
  input: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: COLORS.text,
    fontSize: 13.5,
  },
  notesInput: { minHeight: 72, textAlignVertical: 'top' },
  reminderChipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2, marginBottom: 2 },
  reminderChip: {
    minHeight: 32,
    paddingHorizontal: 10,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  reminderChipActive: { backgroundColor: COLORS.accentSoft, borderColor: COLORS.accent },
  reminderChipText: { color: COLORS.muted, fontSize: 11.5, fontWeight: '700' },
  reminderChipTextActive: { color: COLORS.accent },

  formRow: { flexDirection: 'row', gap: 8 },
  formColumn: { flex: 1, minWidth: 0 },
  pickerField: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pickerText: { color: COLORS.text, fontSize: 12.5, fontWeight: '600', flexShrink: 1 },
  formActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  saveButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
    paddingHorizontal: 16,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  secondaryButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  secondaryButtonText: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
  buttonDisabled: { opacity: 0.6 },
  loadingBox: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  loadingText: { color: COLORS.muted, fontSize: 12.5 },
  emptyCard: {
    padding: 20,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  emptyTitle: { color: COLORS.text, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  emptyHint: { color: COLORS.muted, fontSize: 12.5, lineHeight: 18, textAlign: 'center' },
});
