import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, Modal, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import DateTimePickerModal from 'react-native-modal-datetime-picker';
import * as ImagePicker from 'expo-image-picker';
import { CalendarDays, CircleX, Eye, ImagePlus, Plus, X } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import {
  cancelBusinessPublicEvent,
  createBusinessPublicEvent,
  getBusinessPublicEvents,
  getManageBusinessEvents,
  uploadBusinessEventImage,
} from '../services/api';

const EMPTY_FORM = { title: '', description: '', venue: '', imageUrl: '', startsAt: null, endsAt: null };

export default function ProBusinessEventsScreen({ companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const styles = useMemo(() => createStyles(), []);
  const [events, setEvents] = useState([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [error, setError] = useState('');
  const [dispatchNotice, setDispatchNotice] = useState('');
  const [editorVisible, setEditorVisible] = useState(false);
  const [startPickerVisible, setStartPickerVisible] = useState(false);
  const [endPickerVisible, setEndPickerVisible] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);

  const copy = isFrench
    ? { title: 'Événements', subtitle: 'Partagez les prochains rendez-vous de votre entreprise.', add: 'Créer un événement', empty: 'Aucun événement à venir.', titleLabel: 'Titre', description: 'Description', venue: 'Lieu', startsAt: 'Début', endsAt: 'Fin (facultative)', chooseDate: 'Choisir la date et l’heure', save: 'Publier', cancel: 'Annuler', archive: 'Annuler l’événement', confirmCancel: 'Annuler cet événement public ?', cancelled: 'Annulé', published: 'Publié', loadError: 'Impossible de charger les événements.', saveError: 'Impossible de publier cet événement.', permissionError: 'Publiez d’abord le profil de votre entreprise.' }
    : { title: 'Events', subtitle: 'Share upcoming events from your business.', add: 'Create event', empty: 'No upcoming events.', titleLabel: 'Title', description: 'Description', venue: 'Venue', startsAt: 'Starts', endsAt: 'Ends (optional)', chooseDate: 'Choose date and time', save: 'Publish', cancel: 'Cancel', archive: 'Cancel event', confirmCancel: 'Cancel this public event?', cancelled: 'Cancelled', published: 'Published', loadError: 'Unable to load events.', saveError: 'Unable to publish this event.', permissionError: 'Publish your business profile first.' };
  const dispatchStatusCopy = isFrench
    ? {
        disabled: 'Événement publié, mais les notifications événementielles sont désactivées. Définissez GOON_EVENT_ENGINE_ENABLED=true dans l’environnement backend, redémarrez-le, puis publiez un nouvel événement.',
        enabled: 'Événement transmis au dispatcher. Les alertes ciblent les abonnés et personnes intéressées qui ont activé les notifications.',
      }
    : {
        disabled: 'Event published, but event notifications are disabled. Set GOON_EVENT_ENGINE_ENABLED=true in the backend environment, restart it, then publish a new event.',
        enabled: 'Event handed to the dispatcher. Alerts target followers and interested users who have notifications enabled.',
      };
  const imageCopy = isFrench
    ? { add: 'Ajouter une image de couverture', change: 'Changer l’image', remove: 'Retirer', visits: 'visiteurs uniques connectés', permission: 'Autorisez l’accès aux photos pour ajouter une image.' }
    : { add: 'Add a cover image', change: 'Change image', remove: 'Remove', visits: 'unique signed-in visitors', permission: 'Allow photo access to add an image.' };

  const load = useCallback(async (silent = false) => {
    if (!companyId) return;
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      try {
        const managed = await getManageBusinessEvents(companyId);
        setEvents(managed?.data || []);
        setCanManage(Boolean(managed?.capabilities?.canManage));
      } catch (_) {
        setEvents(await getBusinessPublicEvents(companyId));
        setCanManage(false);
      }
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || copy.loadError);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [companyId, copy.loadError]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const chooseImage = async () => {
    if (!companyId || uploadingImage) return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (permission.status !== 'granted') {
      setError(imageCopy.permission);
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, exif: false });
    if (result.canceled || !result.assets?.[0]) return;
    setUploadingImage(true);
    setError('');
    try {
      const imageUrl = await uploadBusinessEventImage(companyId, result.assets[0]);
      setForm((current) => ({ ...current, imageUrl }));
    } catch (uploadError) {
      setError(uploadError?.response?.data?.error || uploadError?.message || copy.saveError);
    } finally {
      setUploadingImage(false);
    }
  };

  const publish = async () => {
    const startsAt = form.startsAt;
    const endsAt = form.endsAt;
    if (!form.title.trim() || !(startsAt instanceof Date) || Number.isNaN(startsAt.getTime())) {
      setError(isFrench ? 'Le titre et une date de début sont obligatoires.' : 'A title and start date are required.');
      return;
    }
    if (endsAt && (!(endsAt instanceof Date) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt)) {
      setError(isFrench ? 'La date de fin doit suivre la date de début.' : 'The end date must follow the start date.');
      return;
    }
    setSaving(true);
    setError('');
    setDispatchNotice('');
    try {
      const result = await createBusinessPublicEvent(companyId, {
        title: form.title,
        description: form.description,
        venue: form.venue,
        imageUrl: form.imageUrl,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt?.toISOString() || null,
      });
      if (result?.notificationDispatch?.enabled === false) setDispatchNotice(dispatchStatusCopy.disabled);
      else if (result?.notificationDispatch?.enabled === true) setDispatchNotice(dispatchStatusCopy.enabled);
      setForm(EMPTY_FORM);
      setEditorVisible(false);
      await load(true);
    } catch (saveError) {
      setError(saveError?.response?.data?.error || saveError?.message || copy.saveError);
    } finally {
      setSaving(false);
    }
  };

  const cancel = (event) => Alert.alert(copy.archive, copy.confirmCancel, [
    { text: copy.cancel, style: 'cancel' },
    { text: copy.archive, style: 'destructive', onPress: async () => {
      try {
        await cancelBusinessPublicEvent(event._id);
        await load(true);
      } catch (cancelError) {
        setError(cancelError?.response?.data?.error || copy.loadError);
      }
    } },
  ]);

  const renderEvent = ({ item }) => (
    <View style={styles.eventRow}>
      {item.imageUrl
        ? <Image source={{ uri: item.imageUrl }} style={styles.eventImage} resizeMode="cover" />
        : <View style={styles.icon}><CalendarDays size={18} color="#176B55" /></View>}
      <View style={styles.eventCopy}>
        <Text style={styles.eventTitle} numberOfLines={1}>{item.title}</Text>
        <Text style={styles.meta} numberOfLines={1}>{new Date(item.startsAt).toLocaleString(isFrench ? 'fr-FR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' })}</Text>
        {!!item.venue && <Text style={styles.meta} numberOfLines={1}>{item.venue}</Text>}
        {!!item.description && <Text style={styles.description} numberOfLines={4}>{item.description}</Text>}
        {typeof item.viewCount === 'number' ? <View style={styles.viewsRow}><Eye size={13} color="#68756B" /><Text style={styles.meta}>{item.viewCount} {imageCopy.visits}</Text></View> : null}
        {item.status === 'cancelled' ? <Text style={styles.cancelled}>{copy.cancelled}</Text> : null}
      </View>
      {canManage && item.status === 'published' ? (
        <TouchableOpacity style={styles.cancelButton} onPress={() => cancel(item)} accessibilityRole="button" accessibilityLabel={copy.archive}>
          <CircleX size={17} color="#A83232" />
        </TouchableOpacity>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <SafeAreaView style={styles.header} edges={['top']}>
        <View style={styles.headerCopy}><Text style={styles.headerTitle}>{copy.title}</Text><Text style={styles.subtitle}>{copy.subtitle}</Text></View>
        {canManage ? <TouchableOpacity style={styles.addButton} onPress={() => setEditorVisible(true)} accessibilityRole="button" accessibilityLabel={copy.add}><Plus size={19} color="#FFFFFF" /></TouchableOpacity> : null}
      </SafeAreaView>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {dispatchNotice ? (
        <View style={[styles.dispatchNotice, dispatchNotice === dispatchStatusCopy.enabled && styles.dispatchNoticeSuccess]}>
          <Text style={styles.dispatchNoticeText}>{dispatchNotice}</Text>
        </View>
      ) : null}
      {loading ? <ActivityIndicator style={styles.loader} color="#176B55" /> : (
        <FlatList
          data={events}
          keyExtractor={(item) => String(item._id)}
          renderItem={renderEvent}
          contentContainerStyle={styles.list}
          refreshing={refreshing}
          onRefresh={() => load(true)}
          ListEmptyComponent={error ? null : <Text style={styles.empty}>{copy.empty}</Text>}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
        />
      )}
      <Modal visible={editorVisible} animationType="slide" onRequestClose={() => setEditorVisible(false)}>
        <SafeAreaProvider>
        <SafeAreaView style={styles.root} edges={['bottom']}>
          <SafeAreaView style={styles.modalHeader} edges={['top']}>
            <View style={styles.modalTitleRow}><View style={styles.modalIcon}><CalendarDays size={17} color="#176B55" /></View><Text style={styles.modalTitle}>{copy.add}</Text></View>
            <TouchableOpacity onPress={() => setEditorVisible(false)} accessibilityRole="button" accessibilityLabel={copy.cancel}><X size={20} color="#202823" /></TouchableOpacity>
          </SafeAreaView>
          <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
            <Field label={copy.titleLabel} value={form.title} maxLength={120} onChangeText={(title) => setForm((current) => ({ ...current, title }))} />
            <Field label={copy.description} value={form.description} maxLength={1200} multiline onChangeText={(description) => setForm((current) => ({ ...current, description }))} />
            <Field label={copy.venue} value={form.venue} maxLength={160} onChangeText={(venue) => setForm((current) => ({ ...current, venue }))} />
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>{imageCopy.add}</Text>
              <View style={styles.imagePicker}>
                {form.imageUrl
                  ? <Image source={{ uri: form.imageUrl }} style={styles.imagePreview} resizeMode="cover" />
                  : <View style={styles.imagePlaceholder}><ImagePlus size={21} color="#176B55" /></View>}
                <TouchableOpacity style={styles.imagePickerCopy} onPress={chooseImage} disabled={uploadingImage} accessibilityRole="button">
                  <Text style={styles.imagePickerTitle}>{form.imageUrl ? imageCopy.change : imageCopy.add}</Text>
                  <Text style={styles.imagePickerSubtitle}>{isFrench ? 'Photo du téléphone · JPG, PNG ou WEBP' : 'From your library · JPG, PNG or WEBP'}</Text>
                </TouchableOpacity>
                {uploadingImage ? <ActivityIndicator size="small" color="#176B55" /> : null}
                {form.imageUrl && !uploadingImage ? (
                  <TouchableOpacity style={styles.removeImage} onPress={() => setForm((current) => ({ ...current, imageUrl: '' }))} accessibilityRole="button" accessibilityLabel={imageCopy.remove}>
                    <X size={16} color="#68756B" />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>{copy.startsAt}</Text>
              <TouchableOpacity style={styles.dateButton} onPress={() => setStartPickerVisible(true)} accessibilityRole="button">
                <CalendarDays size={17} color="#176B55" />
                <Text style={[styles.dateText, !form.startsAt && styles.datePlaceholder]}>{form.startsAt ? form.startsAt.toLocaleString(isFrench ? 'fr-FR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }) : copy.chooseDate}</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>{copy.endsAt}</Text>
              <View style={styles.dateRow}>
                <TouchableOpacity style={[styles.dateButton, styles.dateButtonGrow]} onPress={() => setEndPickerVisible(true)} disabled={!form.startsAt} accessibilityRole="button">
                  <CalendarDays size={17} color={form.startsAt ? '#176B55' : '#9AA39D'} />
                  <Text style={[styles.dateText, !form.endsAt && styles.datePlaceholder]}>{form.endsAt ? form.endsAt.toLocaleString(isFrench ? 'fr-FR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }) : copy.chooseDate}</Text>
                </TouchableOpacity>
                {form.endsAt ? <TouchableOpacity style={styles.clearDate} onPress={() => setForm((current) => ({ ...current, endsAt: null }))} accessibilityRole="button" accessibilityLabel={isFrench ? 'Effacer la date de fin' : 'Clear end date'}><X size={17} color="#68756B" /></TouchableOpacity> : null}
              </View>
            </View>
            <TouchableOpacity style={[styles.saveButton, saving && styles.disabled]} onPress={publish} disabled={saving}>
              {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveText}>{copy.save}</Text>}
            </TouchableOpacity>
          </ScrollView>
          <DateTimePickerModal
            isVisible={startPickerVisible}
            mode="datetime"
            date={form.startsAt || new Date(Date.now() + 60 * 60 * 1000)}
            minimumDate={new Date()}
            locale={isFrench ? 'fr-FR' : 'en-US'}
            confirmTextIOS={isFrench ? 'Choisir' : 'Choose'}
            cancelTextIOS={copy.cancel}
            onConfirm={(startsAt) => {
              setStartPickerVisible(false);
              setForm((current) => ({ ...current, startsAt, endsAt: current.endsAt && current.endsAt <= startsAt ? null : current.endsAt }));
            }}
            onCancel={() => setStartPickerVisible(false)}
            is24Hour
          />
          <DateTimePickerModal
            isVisible={endPickerVisible}
            mode="datetime"
            date={form.endsAt || new Date((form.startsAt || new Date()).getTime() + 60 * 60 * 1000)}
            minimumDate={form.startsAt || new Date()}
            locale={isFrench ? 'fr-FR' : 'en-US'}
            confirmTextIOS={isFrench ? 'Choisir' : 'Choose'}
            cancelTextIOS={copy.cancel}
            onConfirm={(endsAt) => { setEndPickerVisible(false); setForm((current) => ({ ...current, endsAt })); }}
            onCancel={() => setEndPickerVisible(false)}
            is24Hour
          />
        </SafeAreaView>
        </SafeAreaProvider>
      </Modal>
    </SafeAreaView>
  );
}

function Field({ label, multiline, ...props }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput {...props} multiline={multiline} style={[styles.input, multiline && styles.multiline]} placeholder={label} placeholderTextColor="#8A938B" />
    </View>
  );
}

const styles = createStyles();
function createStyles() {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: '#F5F7F4' },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#E1E9E2' },
    headerCopy: { flex: 1 },
    headerTitle: { color: '#202823', fontSize: 22, fontWeight: '800' },
    subtitle: { color: '#68756B', fontSize: 12, marginTop: 4 },
    addButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21, backgroundColor: '#176B55' },
    list: { padding: 14, gap: 9, flexGrow: 1 },
    eventRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 13, borderRadius: 8, borderWidth: 1, borderColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
    eventImage: { width: 76, height: 76, borderRadius: 8, backgroundColor: '#E8F2ED' },
    icon: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#E8F2ED' },
    eventCopy: { flex: 1 },
    eventTitle: { color: '#202823', fontSize: 14, fontWeight: '800' },
    meta: { color: '#68756B', fontSize: 11, marginTop: 4 },
    description: { color: '#3F4A42', fontSize: 12, lineHeight: 18, marginTop: 7 },
    viewsRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 7 },
    cancelled: { color: '#A83232', fontSize: 11, fontWeight: '700', marginTop: 6 },
    cancelButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#FBEDEE' },
    empty: { color: '#68756B', textAlign: 'center', marginTop: 42, fontSize: 14 },
    error: { color: '#A83232', marginHorizontal: 14, marginBottom: 8, fontSize: 12 },
    dispatchNotice: { marginHorizontal: 14, marginBottom: 8, padding: 11, borderRadius: 8, borderWidth: 1, borderColor: '#E8C68A', backgroundColor: '#FFF7E8' },
    dispatchNoticeSuccess: { borderColor: '#B9D9C8', backgroundColor: '#EAF4EE' },
    dispatchNoticeText: { color: '#394A40', fontSize: 11, lineHeight: 16, fontWeight: '600' },
    loader: { marginTop: 40 },
    modalHeader: { minHeight: 66, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, borderBottomWidth: 1, borderBottomColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
    modalTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    modalIcon: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#E8F2ED' },
    modalTitle: { color: '#202823', fontSize: 18, fontWeight: '800' },
    form: { padding: 18, gap: 12 },
    field: { gap: 6 },
    imagePicker: { minHeight: 78, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 9, borderWidth: 1, borderColor: '#DDE5DE', borderRadius: 8, backgroundColor: '#FFFFFF' },
    imagePreview: { width: 72, height: 58, borderRadius: 6, backgroundColor: '#E8F2ED' },
    imagePlaceholder: { width: 72, height: 58, alignItems: 'center', justifyContent: 'center', borderRadius: 6, backgroundColor: '#E8F2ED' },
    imagePickerCopy: { flex: 1 },
    imagePickerTitle: { color: '#26332D', fontSize: 12, fontWeight: '800' },
    imagePickerSubtitle: { color: '#77837B', fontSize: 10, marginTop: 4 },
    removeImage: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#EDF1EE' },
    fieldLabel: { color: '#34433A', fontSize: 12, fontWeight: '700' },
    input: { minHeight: 48, borderWidth: 1, borderColor: '#DDE5DE', borderRadius: 8, backgroundColor: '#FFFFFF', paddingHorizontal: 12, paddingVertical: 10, color: '#202823', fontSize: 14 },
    multiline: { minHeight: 90, textAlignVertical: 'top' },
    dateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    dateButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#DDE5DE', borderRadius: 8, backgroundColor: '#FFFFFF', paddingHorizontal: 12 },
    dateButtonGrow: { flex: 1 },
    dateText: { flex: 1, color: '#202823', fontSize: 13 },
    datePlaceholder: { color: '#77837B' },
    clearDate: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#EDF1EE' },
    saveButton: { minHeight: 50, justifyContent: 'center', alignItems: 'center', backgroundColor: '#176B55', borderRadius: 8, marginTop: 10 },
    saveText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
    disabled: { opacity: 0.6 },
  });
}