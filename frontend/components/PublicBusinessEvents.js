import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Modal, ScrollView, Share, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { CalendarDays, ChevronLeft, Heart, MapPin, Share2, Star, X } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useUser } from '../context/UserContext';
import { attendBusinessPublicEvent, cancelBusinessPublicEventAttendance, getBusinessPublicEventDetail, getBusinessPublicEvents, getMyBusinessEventAttendance, recordBusinessPublicEventView } from '../services/api';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';
import AuthPromptModal from './AuthPromptModal';
import FullScreenPhoto from './FullScreenPhoto';

const formatEventDate = (value, isFrench, options = {}) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(isFrench ? 'fr-FR' : 'en-US', options);
};

export default function PublicBusinessEvents({ companyId, isFrench = true, accentColor = '#176B55', fallbackImage = '', initialEventId = '', initialEventRequestId = '', navigation }) {
  const { isGuest } = useUser();
  const [events, setEvents] = useState([]);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [loading, setLoading] = useState(false);
  const [attendanceIds, setAttendanceIds] = useState(() => new Set());
  const [savedEventIds, setSavedEventIds] = useState(() => new Set());
  const [pendingAttendanceId, setPendingAttendanceId] = useState('');
  const [authPromptVisible, setAuthPromptVisible] = useState(false);
  const [photoVisible, setPhotoVisible] = useState(false);
  const openedRequestRef = useRef('');
  const { width: screenWidth } = useWindowDimensions();
  const [selectedCoverRatio, setSelectedCoverRatio] = useState(1.25);
  const selectedCoverWidth = Math.max(180, screenWidth - 24);
  const selectedCoverHeight = Math.max(120, selectedCoverWidth / selectedCoverRatio);
  const copy = useMemo(() => (isFrench
    ? { title: 'Événements à venir', empty: 'Aucun événement à venir.', details: 'Détails de l’événement', open: 'Voir les détails', date: 'Date', venue: 'Lieu', close: 'Fermer', participants: 'participants', join: 'Je participe', joined: 'Vous participez', signIn: 'Connectez-vous pour participer', error: 'Impossible de modifier votre participation.' }
    : { title: 'Upcoming events', empty: 'No upcoming events.', details: 'Event details', open: 'View details', date: 'Date', venue: 'Venue', close: 'Close', participants: 'attending', join: 'I’m going', joined: 'You’re attending', signIn: 'Sign in to attend', error: 'Could not update your attendance.' }), [isFrench]);

  useEffect(() => {
    let active = true;
    if (!companyId) return () => { active = false; };
    setLoading(true);
    getBusinessPublicEvents(companyId)
      .then((rows) => { if (active) setEvents(Array.isArray(rows) ? rows : []); })
      .catch(() => { if (active) setEvents([]); })
      .finally(() => { if (active) setLoading(false); });
    if (!isGuest) {
      getMyBusinessEventAttendance(companyId)
        .then((rows) => { if (active) setAttendanceIds(new Set(rows.map(String))); })
        .catch(() => { if (active) setAttendanceIds(new Set()); });
    } else {
      setAttendanceIds(new Set());
    }
    return () => { active = false; };
  }, [companyId, isGuest]);

  const openEvent = (event) => {
    setSelectedEvent(event);
    if (!isGuest && event?._id) recordBusinessPublicEventView(event._id).catch(() => {});
  };

  const toggleAttendance = async (event) => {
    const eventId = String(event?._id || '');
    if (!eventId || pendingAttendanceId) return;
    if (isGuest) {
      setAuthPromptVisible(true);
      return;
    }
    const wasAttending = attendanceIds.has(eventId);
    setPendingAttendanceId(eventId);
    try {
      const result = wasAttending
        ? await cancelBusinessPublicEventAttendance(eventId)
        : await attendBusinessPublicEvent(eventId);
      setAttendanceIds((current) => {
        const next = new Set(current);
        if (wasAttending) next.delete(eventId);
        else next.add(eventId);
        return next;
      });
      setEvents((current) => current.map((item) => String(item._id) === eventId
        ? { ...item, attendeeCount: result?.attendeeCount ?? Math.max(0, (Number(item.attendeeCount) || 0) + (wasAttending ? -1 : 1)), ...(result?.attendeeAvatars ? { attendeeAvatars: result.attendeeAvatars } : {}) }
        : item));
      setSelectedEvent((current) => current && String(current._id) === eventId
        ? { ...current, attendeeCount: result?.attendeeCount ?? Math.max(0, (Number(current.attendeeCount) || 0) + (wasAttending ? -1 : 1)), ...(result?.attendeeAvatars ? { attendeeAvatars: result.attendeeAvatars } : {}) }
        : current);
    } catch (error) {
      Alert.alert(copy.error, error?.response?.data?.error || copy.error);
    } finally {
      setPendingAttendanceId('');
    }
  };

  const toggleSavedEvent = (event) => {
    const eventId = String(event?._id || '');
    if (!eventId) return;
    setSavedEventIds((current) => {
      const next = new Set(current);
      if (next.has(eventId)) next.delete(eventId);
      else next.add(eventId);
      return next;
    });
  };

  const shareEvent = async (event) => {
    const date = formatEventDate(event?.startsAt, isFrench, { dateStyle: 'full', timeStyle: 'short' });
    const message = [event?.title, date, event?.venue, event?.description].filter(Boolean).join('\n');
    try {
      await Share.share({ title: event?.title || '', message });
    } catch {
      // Native share sheet handles cancellation and platform-specific errors.
    }
  };

  useEffect(() => {
    let active = true;
    const requestId = String(initialEventRequestId || initialEventId || '').trim();
    if (!initialEventId || loading || !requestId || openedRequestRef.current === requestId) return () => { active = false; };

    const event = events.find((item) => String(item._id) === String(initialEventId));
    if (event) {
      openedRequestRef.current = requestId;
      openEvent(event);
      return () => { active = false; };
    }

    getBusinessPublicEventDetail(initialEventId)
      .then((detail) => {
        if (!active || !detail) return;
        openedRequestRef.current = requestId;
        openEvent(detail);
      })
      .catch(() => {});

    return () => { active = false; };
  }, [events, initialEventId, initialEventRequestId, isGuest, loading]);

  if (!loading && !events.length) return null;

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{copy.title}</Text>
        {events.length ? <Text style={styles.sectionCount}>{events.length}</Text> : null}
      </View>
      {loading ? <ActivityIndicator color={accentColor} style={styles.loader} /> : null}
      {events.map((event) => {
        const imageUri = resolveAvatarUri(event.imageUrl || fallbackImage, API_URL);
        const attendeeAvatars = Array.isArray(event.attendeeAvatars) ? event.attendeeAvatars.slice(0, 3) : [];
        const attendeeCount = Number(event.attendeeCount) || 0;
        const extraAttendeeCount = Math.max(0, attendeeCount - attendeeAvatars.length);
        const demoAvatars = attendeeAvatars.length ? [] : [
          { id: 'demo-1', bg: '#C56A5A', label: 'M' },
          { id: 'demo-2', bg: '#4F7F78', label: 'A' },
          { id: 'demo-3', bg: '#7D6B9B', label: 'J' },
        ];
        const eventId = String(event._id);
        const isAttending = attendanceIds.has(eventId);
        const isSaved = savedEventIds.has(eventId);
        return (
          <View key={eventId} style={styles.card}>
            <TouchableOpacity onPress={() => openEvent(event)} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel={`${copy.open}: ${event.title}`}>
              {imageUri ? <Image source={{ uri: imageUri }} style={styles.cover} resizeMode="cover" /> : <View style={[styles.cover, styles.coverFallback]}><CalendarDays size={28} color={accentColor} /></View>}
            </TouchableOpacity>
            <View style={styles.cardBody}>
              <TouchableOpacity onPress={() => openEvent(event)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={`${copy.open}: ${event.title}`}>
                <View style={styles.cardTopline}>
                  <Text style={[styles.eyebrow, { color: accentColor }]}>{isFrench ? 'À VENIR' : 'UPCOMING'}</Text>
                  <View style={styles.dateChip}><CalendarDays size={13} color={accentColor} /><Text style={[styles.dateChipText, { color: accentColor }]}>{formatEventDate(event.startsAt, isFrench, { day: 'numeric', month: 'short' })}</Text></View>
                </View>
                <Text style={styles.eventTitle} numberOfLines={2}>{event.title}</Text>
                {event.venue ? <View style={styles.metaRow}><MapPin size={14} color="#78847E" /><Text style={styles.metaText} numberOfLines={1}>{event.venue}</Text></View> : null}
                {event.description ? <Text style={styles.description} numberOfLines={2}>{event.description}</Text> : null}
                <Text style={[styles.link, { color: accentColor }]}>{copy.open}</Text>
              </TouchableOpacity>
              <View style={styles.attendanceRow}>
                <View style={styles.attendanceSummary}>
                  <View style={styles.avatarStack}>
                    {attendeeAvatars.map((avatar, index) => {
                      const uri = resolveAvatarUri(avatar, API_URL);
                      return uri ? <Image key={`${eventId}-${index}`} source={{ uri }} style={[styles.attendeeAvatar, index > 0 && styles.stackedAvatar]} /> : null;
                    })}
                    {extraAttendeeCount > 0 ? <View style={[styles.moreAttendees, attendeeAvatars.length > 0 && styles.stackedAvatar]}><Text style={styles.moreAttendeesText}>+{extraAttendeeCount}</Text></View> : null}
                    {demoAvatars.map((demo, index) => (
                      <View key={`${eventId}-${demo.id}`} style={[styles.demoAvatar, { backgroundColor: demo.bg }, index > 0 && styles.stackedAvatar]}>
                        <Text style={styles.demoAvatarText}>{demo.label}</Text>
                      </View>
                    ))}
                  </View>
                  <Text style={styles.attendeeCount}>{attendeeCount} {copy.participants}</Text>
                </View>
                <TouchableOpacity
                  style={[styles.attendanceButton, isAttending && { backgroundColor: `${accentColor}18` }]}
                  onPress={() => toggleAttendance(event)}
                  disabled={pendingAttendanceId === eventId}
                  accessibilityRole="button"
                  accessibilityLabel={isGuest ? copy.signIn : isAttending ? copy.joined : copy.join}
                  accessibilityState={{ selected: isAttending, disabled: pendingAttendanceId === eventId }}
                >
                  {pendingAttendanceId === eventId ? <ActivityIndicator size="small" color={accentColor} /> : <Heart size={20} color={isAttending ? accentColor : '#68756B'} fill={isAttending ? accentColor : 'transparent'} />}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        );
      })}

      <Modal visible={Boolean(selectedEvent)} animationType="slide" onRequestClose={() => { if (photoVisible) setPhotoVisible(false); else setSelectedEvent(null); }}>
        {selectedEvent ? (
            <View style={styles.immersiveRoot}>
              {selectedEventCoverUri
                ? <TouchableOpacity style={[styles.immersiveCover, { width: selectedCoverWidth, height: selectedCoverHeight }]} onPress={() => setPhotoVisible(true)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Agrandir la photo' : 'Enlarge photo'}><Image source={{ uri: selectedEventCoverUri }} style={styles.fullCoverImage} resizeMode="contain" onLoad={(loadEvent) => { const source = loadEvent.nativeEvent?.source; if (source?.width && source?.height) setSelectedCoverRatio(source.width / source.height); }} /></TouchableOpacity>
                : <View style={[styles.immersiveCover, styles.immersiveFallback]}><CalendarDays size={52} color="#FFFFFF" /></View>}
              <View style={styles.immersiveScrim} pointerEvents="none" />

              <SafeAreaView style={styles.immersiveTopSafe} edges={['top']}>
                <View style={styles.immersiveTopRow}>
                  <View style={styles.immersiveMemberStack}>
                    <View style={styles.immersiveAvatarRow}>
                      {selectedAttendeeAvatars.map((avatar, index) => {
                        const uri = resolveAvatarUri(avatar, API_URL);
                        return uri ? <Image key={`${selectedEventId}-modal-${index}`} source={{ uri }} style={[styles.immersiveAvatar, index > 0 && styles.immersiveAvatarOverlap]} /> : null;
                      })}
                      {selectedExtraAttendeeCount > 0 ? <View style={[styles.immersiveMore, selectedAttendeeAvatars.length > 0 && styles.immersiveAvatarOverlap]}><Text style={styles.immersiveMoreText}>+{selectedExtraAttendeeCount}</Text></View> : null}
                    </View>
                    <View>
                      <Text style={styles.immersiveMembersTitle} numberOfLines={1}>{selectedEvent.title}</Text>
                      <Text style={styles.immersiveMembersCount}>{selectedAttendeeCount} {copy.participants}</Text>
                    </View>
                  </View>
                  <TouchableOpacity style={styles.immersiveClose} onPress={() => setSelectedEvent(null)} accessibilityRole="button" accessibilityLabel={copy.close}><X size={22} color="#202823" /></TouchableOpacity>
                </View>
              </SafeAreaView>

              <ScrollView style={[styles.immersiveScroll, { top: 142 + selectedCoverHeight + 16 }]} contentContainerStyle={styles.immersiveContent} showsVerticalScrollIndicator={false}>
                <View style={[styles.immersiveCategoryRow, selectedEvent.status === 'cancelled' && styles.immersiveCategoryCancelled]}><Text style={styles.immersiveCategory}>{selectedEvent.status === 'cancelled' ? (isFrench ? 'Événement annulé' : 'Event cancelled') : (isFrench ? 'Événement Business' : 'Business event')}</Text></View>
                <Text style={styles.immersiveTitle}>{selectedEvent.title}</Text>

                <View style={styles.immersiveTags}>
                  <View style={styles.immersiveTag}><CalendarDays size={13} color="#FFFFFF" /><Text style={styles.immersiveTagText}>{formatEventDate(selectedEvent.startsAt, isFrench, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text></View>
                  {selectedEvent.venue ? <View style={styles.immersiveTag}><MapPin size={13} color="#FFFFFF" /><Text style={styles.immersiveTagText} numberOfLines={1}>{selectedEvent.venue}</Text></View> : null}
                </View>

                {selectedEvent.description ? <Text style={styles.immersiveDescription}>{selectedEvent.description}</Text> : null}

                <View style={styles.immersiveDetailsCard}>
                  <View style={styles.detailRow}><CalendarDays size={17} color={accentColor} /><View style={styles.detailCopy}><Text style={styles.detailLabel}>{copy.date}</Text><Text style={styles.detailValue}>{formatEventDate(selectedEvent.startsAt, isFrench, { dateStyle: 'full', timeStyle: 'short' })}{selectedEvent.endsAt ? ` – ${formatEventDate(selectedEvent.endsAt, isFrench, { timeStyle: 'short' })}` : ''}</Text></View></View>
                  {selectedEvent.venue ? <View style={styles.detailRow}><MapPin size={17} color={accentColor} /><View style={styles.detailCopy}><Text style={styles.detailLabel}>{copy.venue}</Text><Text style={styles.detailValue}>{selectedEvent.venue}</Text></View></View> : null}
                </View>
              </ScrollView>

              <SafeAreaView style={styles.immersiveActionSafe} edges={['bottom']}>
                <View style={styles.immersiveActions}>
                  <TouchableOpacity style={styles.immersiveRoundAction} onPress={() => setSelectedEvent(null)} accessibilityRole="button" accessibilityLabel={copy.close}><X size={23} color="#202823" /></TouchableOpacity>
                  <TouchableOpacity style={styles.immersiveRoundAction} onPress={() => toggleSavedEvent(selectedEvent)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Ajouter aux favoris' : 'Save event'}><Star size={23} color={selectedEventIsSaved ? '#B87520' : '#202823'} fill={selectedEventIsSaved ? '#B87520' : 'transparent'} /></TouchableOpacity>
                  <TouchableOpacity style={styles.immersiveRoundAction} onPress={() => shareEvent(selectedEvent)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Partager l’événement' : 'Share event'}><Share2 size={23} color="#202823" /></TouchableOpacity>
                  <TouchableOpacity style={[styles.immersiveParticipate, selectedEventIsAttending && styles.immersiveParticipateActive]} onPress={() => toggleAttendance(selectedEvent)} activeOpacity={0.88} accessibilityRole="button" accessibilityLabel={isGuest ? copy.signIn : selectedEventIsAttending ? copy.joined : copy.join}>
                    {pendingAttendanceId === selectedEventId
                      ? <ActivityIndicator color={selectedEventIsAttending ? accentColor : '#FFFFFF'} />
                      : <Heart size={24} color={selectedEventIsAttending ? accentColor : '#FFFFFF'} fill={selectedEventIsAttending ? accentColor : 'transparent'} />}
                  </TouchableOpacity>
                </View>
              </SafeAreaView>
              <FullScreenPhoto visible={photoVisible} uri={selectedEventCoverUri} onClose={() => setPhotoVisible(false)} isFrench={isFrench} />
            </View>
          ) : null}
      </Modal>
      <AuthPromptModal
        visible={authPromptVisible}
        onClose={() => setAuthPromptVisible(false)}
        onSignIn={() => { setAuthPromptVisible(false); navigation?.navigate('Login'); }}
        onSignUp={() => { setAuthPromptVisible(false); navigation?.navigate('Register'); }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginHorizontal: 16, marginTop: 20, marginBottom: 8 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  sectionTitle: { flex: 1, color: '#202823', fontSize: 17, fontWeight: '800' },
  sectionCount: { color: '#68756B', fontSize: 11, fontWeight: '700' },
  loader: { marginVertical: 15 },
  card: { overflow: 'hidden', marginBottom: 12, borderRadius: 14, borderWidth: 1, borderColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
  cover: { width: '100%', aspectRatio: 1.65, backgroundColor: '#E8F2ED' },
  coverFallback: { alignItems: 'center', justifyContent: 'center' },
  cardBody: { padding: 14 },
  cardTopline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 7 },
  eyebrow: { fontSize: 9, fontWeight: '900' },
  dateChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 7, backgroundColor: '#EAF2ED' },
  dateChipText: { fontSize: 10, fontWeight: '800' },
  eventTitle: { color: '#202823', fontSize: 18, lineHeight: 23, fontWeight: '800' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  metaText: { flex: 1, color: '#68756B', fontSize: 11 },
  description: { color: '#455149', fontSize: 12, lineHeight: 18, marginTop: 8 },
  link: { fontSize: 11, fontWeight: '800', marginTop: 11 },
  attendanceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#E8EDE8' },
  attendanceSummary: { flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0 },
  avatarStack: { flexDirection: 'row', alignItems: 'center' },
  attendeeAvatar: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: '#E8F2ED' },
  stackedAvatar: { marginLeft: -7 },
  moreAttendees: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E8F2ED', borderWidth: 2, borderColor: '#FFFFFF' },
  moreAttendeesText: { color: '#455149', fontSize: 9, fontWeight: '800' },
  demoAvatar: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  demoAvatarText: { color: '#FFFFFF', fontSize: 11, lineHeight: 13, fontWeight: '900' },
  attendeeCount: { color: '#68756B', fontSize: 11, fontWeight: '700', marginLeft: 8, flexShrink: 1 },
  attendanceButton: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3F5F2' },
  modalRoot: { flex: 1, backgroundColor: '#F5F7F4' },
  modalHeader: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, backgroundColor: '#FFFFFF' },
  closeButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  modalHeaderTitle: { color: '#202823', fontSize: 14, fontWeight: '800' },
  modalContent: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 32 },
  modalCover: { width: '100%', aspectRatio: 1.55, borderRadius: 14, backgroundColor: '#E8F2ED' },
  modalTitle: { color: '#202823', fontSize: 25, lineHeight: 31, fontWeight: '900', marginTop: 7, marginBottom: 16 },
  detailRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 11, borderTopWidth: 1, borderTopColor: '#E1E9E2' },
  detailCopy: { flex: 1 },
  detailLabel: { color: '#68756B', fontSize: 10, fontWeight: '700' },
  detailValue: { color: '#202823', fontSize: 13, lineHeight: 18, marginTop: 3 },
  modalDescription: { color: '#455149', fontSize: 13, lineHeight: 20, marginTop: 14 },
  rsvpButton: { marginTop: 20, borderRadius: 10, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  rsvpButtonText: { fontSize: 16, fontWeight: '700' },
  immersiveRoot: { flex: 1, backgroundColor: '#111827', overflow: 'hidden' },
  immersiveCover: { position: 'absolute', top: 142, left: 12, right: 12, width: 0, height: 0, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', overflow: 'hidden', backgroundColor: '#1F2937' },
  fullCoverImage: { width: '100%', height: '100%' },
  immersiveFallback: { alignItems: 'center', justifyContent: 'center' },
  immersiveScrim: { position: 'absolute', width: '100%', height: '100%', backgroundColor: 'rgba(3,18,31,0.20)' },
  immersiveTopSafe: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 4 },
  immersiveTopRow: { height: 82, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18 },
  immersiveMemberStack: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9, marginRight: 10, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 18, backgroundColor: 'rgba(13,31,48,0.72)' },
  immersiveAvatarRow: { flexDirection: 'row', alignItems: 'center' },
  immersiveAvatar: { width: 29, height: 29, borderRadius: 15, borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: '#E8F2ED' },
  immersiveAvatarOverlap: { marginLeft: -8 },
  immersiveMore: { minWidth: 29, height: 29, borderRadius: 15, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: '#26332D' },
  immersiveMoreText: { color: '#FFFFFF', fontSize: 8, fontWeight: '900' },
  immersiveMembersTitle: { maxWidth: 180, color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  immersiveMembersCount: { color: 'rgba(255,255,255,0.78)', fontSize: 10, marginTop: 2 },
  immersiveClose: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.92)' },
  immersiveScroll: { position: 'absolute', top: 390, left: 0, right: 0, bottom: 74 },
  immersiveContent: { minHeight: '100%', justifyContent: 'flex-end', paddingHorizontal: 22, paddingTop: 18, paddingBottom: 24 },
  immersiveCategoryRow: { alignSelf: 'flex-start', marginBottom: 10, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20, backgroundColor: 'rgba(214,90,50,0.92)' },
  immersiveCategoryCancelled: { backgroundColor: 'rgba(168,50,50,0.92)' },
  immersiveCategory: { color: '#FFFFFF', fontSize: 11, fontWeight: '900', textTransform: 'uppercase' },
  immersiveTitle: { color: '#FFFFFF', fontSize: 35, lineHeight: 39, fontWeight: '900', textShadowColor: 'rgba(0,0,0,0.65)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 8 },
  immersiveTags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  immersiveTag: { maxWidth: '75%', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 18, backgroundColor: 'rgba(20,29,28,0.72)' },
  immersiveTagText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  immersiveDescription: { color: '#FFFFFF', fontSize: 14, lineHeight: 20, marginTop: 14, textShadowColor: 'rgba(0,0,0,0.75)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 5 },
  immersiveDetailsCard: { marginTop: 16, borderRadius: 14, paddingHorizontal: 12, backgroundColor: 'rgba(255,255,255,0.94)' },
  immersiveActionSafe: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 5, backgroundColor: 'rgba(255,255,255,0.12)' },
  immersiveActions: { height: 74, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 16 },
  immersiveRoundAction: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.94)' },
  immersiveParticipate: { flex: 1, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: '#7CBF24' },
  immersiveParticipateActive: { backgroundColor: '#FFFFFF' },
});