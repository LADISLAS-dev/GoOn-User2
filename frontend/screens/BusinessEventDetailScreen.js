import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Share, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { CalendarDays, Heart, MapPin, Share2, Star, X } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useUser } from '../context/UserContext';
import { attendBusinessPublicEvent, cancelBusinessPublicEventAttendance, getBusinessPublicEventDetail, recordBusinessPublicEventView } from '../services/api';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';
import AuthPromptModal from '../components/AuthPromptModal';
import FullScreenPhoto from '../components/FullScreenPhoto';

// GoOn brand colour, so the primary action matches the rest of the app.
const GOON_PURPLE = '#8B2FC9';

const formatEventDate = (value, isFrench, options = {}) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(isFrench ? 'fr-FR' : 'en-US', options);
};

export default function BusinessEventDetailScreen({ route, navigation }) {
  const { isGuest } = useUser();
  const { width: screenWidth } = useWindowDimensions();
  const eventId = String(route?.params?.eventId || route?.params?.targetId || '');
  const isFrench = String(route?.params?.language || '').startsWith('fr');
  const fallbackEvent = route?.params?.event || route?.params?.notification || {
    title: route?.params?.eventTitle || route?.params?.title || '',
    message: route?.params?.message || '',
    description: route?.params?.description || '',
    venue: route?.params?.eventVenue || route?.params?.venue || '',
    companyName: route?.params?.companyName || route?.params?.senderName || '',
    senderName: route?.params?.senderName || route?.params?.companyName || '',
    imageUrl: route?.params?.imageUrl || '',
    startsAt: route?.params?.eventStartsAt || route?.params?.startsAt || null,
    endsAt: route?.params?.eventEndsAt || route?.params?.endsAt || null,
  };
  const [event, setEvent] = useState(() => fallbackEvent ? {
    _id: eventId,
    title: fallbackEvent.title || fallbackEvent.eventTitle || '',
    description: fallbackEvent.description || fallbackEvent.message || '',
    venue: fallbackEvent.venue || fallbackEvent.eventVenue || '',
    imageUrl: fallbackEvent.imageUrl || '',
    companyName: fallbackEvent.companyName || fallbackEvent.senderName || '',
    senderName: fallbackEvent.senderName || fallbackEvent.companyName || '',
    startsAt: fallbackEvent.startsAt || fallbackEvent.eventStartsAt || null,
    endsAt: fallbackEvent.endsAt || fallbackEvent.eventEndsAt || null,
    status: fallbackEvent.status || '',
    attendeeCount: Number(fallbackEvent.attendeeCount) || 0,
    attendeeAvatars: Array.isArray(fallbackEvent.attendeeAvatars) ? fallbackEvent.attendeeAvatars : [],
  } : null);
  const [loading, setLoading] = useState(!fallbackEvent);
  const [attending, setAttending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [authPromptVisible, setAuthPromptVisible] = useState(false);
  const [coverRatio, setCoverRatio] = useState(1.25);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [photoVisible, setPhotoVisible] = useState(false);
  const coverUri = resolveAvatarUri(event?.imageUrl || '', API_URL);
  const description = String(event?.description || '')
    .replace(/\s+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const descriptionCanExpand = description.length > 220;

  useEffect(() => {
    if (!coverUri) {
      setCoverRatio(1.25);
      return undefined;
    }
    let active = true;
    Image.getSize(
      coverUri,
      (naturalWidth, naturalHeight) => {
        if (active && naturalWidth > 0 && naturalHeight > 0) setCoverRatio(naturalWidth / naturalHeight);
      },
      () => setCoverRatio(1.25),
    );
    return () => { active = false; };
  }, [coverUri]);

  useEffect(() => {
    let active = true;
    if (!eventId) {
      setLoading(false);
      return () => { active = false; };
    }
    getBusinessPublicEventDetail(eventId)
      .then((detail) => {
        if (!active) return;
        if (detail) setEvent((current) => ({ ...(current || {}), ...detail }));
      })
      .catch(() => {})
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventId]);

  useEffect(() => {
    if (!isGuest && eventId) recordBusinessPublicEventView(eventId).catch(() => {});
  }, [eventId, isGuest]);

  const toggleAttendance = async () => {
    if (!eventId || pending) return;
    if (isGuest) {
      setAuthPromptVisible(true);
      return;
    }
    setPending(true);
    try {
      if (attending) {
        await cancelBusinessPublicEventAttendance(eventId);
        setAttending(false);
        setEvent((current) => current ? { ...current, attendeeCount: Math.max(0, (Number(current.attendeeCount) || 0) - 1) } : current);
      } else {
        const result = await attendBusinessPublicEvent(eventId);
        setAttending(true);
        setEvent((current) => current ? { ...current, attendeeCount: result?.attendeeCount ?? (Number(current.attendeeCount) || 0) + 1, attendeeAvatars: result?.attendeeAvatars || current.attendeeAvatars } : current);
      }
    } catch (error) {
      Alert.alert(isFrench ? 'Erreur' : 'Error', error?.response?.data?.error || (isFrench ? 'Impossible de modifier votre participation.' : 'Could not update your attendance.'));
    } finally {
      setPending(false);
    }
  };

  const shareEvent = async () => {
    const message = [event?.title, formatEventDate(event?.startsAt, isFrench, { dateStyle: 'full', timeStyle: 'short' }), event?.venue, event?.description].filter(Boolean).join('\n');
    await Share.share({ title: event?.title || '', message });
  };

  if (loading) return <SafeAreaView style={styles.centered}><ActivityIndicator color="#176B55" /></SafeAreaView>;
  if (!event) return (
    <SafeAreaView style={styles.centered}>
      <TouchableOpacity style={styles.closeOnly} onPress={() => navigation.goBack()}><X size={22} color="#202823" /></TouchableOpacity>
      <Text style={styles.notFound}>{isFrench ? 'Événement introuvable.' : 'Event not found.'}</Text>
    </SafeAreaView>
  );

  const attendeeAvatars = Array.isArray(event.attendeeAvatars) ? event.attendeeAvatars.slice(0, 3) : [];
  const attendeeCount = Number(event.attendeeCount) || 0;
  const extraAttendeeCount = Math.max(0, attendeeCount - attendeeAvatars.length);
  const coverWidth = Math.max(180, screenWidth - 24);
  const coverHeight = Math.max(120, coverWidth / coverRatio);

  const demoAvatars = attendeeAvatars.length ? [] : [
    { id: 'demo-1', bg: '#C56A5A', label: 'M' },
    { id: 'demo-2', bg: '#4F7F78', label: 'A' },
    { id: 'demo-3', bg: '#7D6B9B', label: 'J' },
  ];

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.topSafe} edges={['top']}>
        <View style={styles.topRow}>
          <View style={styles.memberStack}>
            <View style={styles.avatarRow}>
              {attendeeAvatars.map((avatar, index) => {
                const uri = resolveAvatarUri(avatar, API_URL);
                return uri ? <Image key={`avatar-${index}`} source={{ uri }} style={[styles.avatar, index > 0 && styles.avatarOverlap]} /> : null;
              })}
              {demoAvatars.map((demo, index) => (
                <View key={demo.id} style={[styles.demoAvatar, { backgroundColor: demo.bg }, index > 0 && styles.avatarOverlap]}>
                  <Text style={[styles.demoAvatarText, { color: demo.fg }]}>{demo.label}</Text>
                </View>
              ))}
              {extraAttendeeCount > 0 ? <View style={[styles.more, (attendeeAvatars.length || demoAvatars.length) > 0 && styles.avatarOverlap]}><Text style={styles.moreText}>+{extraAttendeeCount}</Text></View> : null}
            </View>
            <View>
              <Text style={styles.memberTitle} numberOfLines={1}>{event.companyName || event.senderName || event.title}</Text>
              <Text style={styles.memberCount}>{attendeeCount} {isFrench ? 'participants' : 'attending'}</Text>
            </View>
          </View>
          <TouchableOpacity style={styles.closeButton} onPress={() => navigation.goBack()} accessibilityRole="button"><X size={22} color="#202823" /></TouchableOpacity>
        </View>
      </SafeAreaView>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={true}>
        {coverUri ? <TouchableOpacity style={[styles.cover, { width: coverWidth, height: coverHeight }]} onPress={() => setPhotoVisible(true)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Agrandir la photo' : 'Enlarge photo'}><Image source={{ uri: coverUri }} style={styles.fullCoverImage} resizeMode="contain" /></TouchableOpacity> : <View style={[styles.cover, { width: coverWidth, height: coverHeight }, styles.coverFallback]}><CalendarDays size={52} color="#FFFFFF" /></View>}
        <View style={[styles.category, event.status === 'cancelled' && styles.cancelled]}><Text style={styles.categoryText}>{event.status === 'cancelled' ? (isFrench ? 'ÉVÉNEMENT ANNULÉ' : 'EVENT CANCELLED') : (isFrench ? 'ÉVÉNEMENT BUSINESS' : 'BUSINESS EVENT')}</Text></View>
        <Text style={styles.title}>{event.title}</Text>
        <View style={styles.tags}>
          {event.startsAt ? <View style={styles.tag}><CalendarDays size={14} color="#FFFFFF" /><Text style={styles.tagText}>{formatEventDate(event.startsAt, isFrench, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text></View> : null}
          {event.endsAt ? <View style={styles.tag}><CalendarDays size={14} color="#FFFFFF" /><Text style={styles.tagText}>{formatEventDate(event.endsAt, isFrench, { hour: '2-digit', minute: '2-digit' })}</Text></View> : null}
          {event.venue ? <View style={styles.tag}><MapPin size={14} color="#FFFFFF" /><Text style={styles.tagText} numberOfLines={1}>{event.venue}</Text></View> : null}
        </View>
        <View style={styles.participantSummary}><Text style={styles.participantSummaryText}>{attendeeCount} {isFrench ? 'participant(s)' : 'attending'}</Text></View>
        {description ? (
          <View style={styles.descriptionCard}>
            <Text style={styles.descriptionLabel}>{isFrench ? 'À propos de l’événement' : 'About this event'}</Text>
            <Text
              style={styles.description}
              numberOfLines={descriptionExpanded || !descriptionCanExpand ? undefined : 6}
            >
              {description}
            </Text>
            {descriptionCanExpand ? (
              <TouchableOpacity
                style={styles.descriptionToggle}
                onPress={() => setDescriptionExpanded((expanded) => !expanded)}
                accessibilityRole="button"
                accessibilityLabel={descriptionExpanded ? (isFrench ? 'Réduire la description' : 'Show less') : (isFrench ? 'Lire la suite' : 'Read more')}
              >
                <Text style={styles.descriptionToggleText}>{descriptionExpanded ? (isFrench ? 'Voir moins' : 'Show less') : (isFrench ? 'Lire la suite' : 'Read more')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      <SafeAreaView style={styles.actionSafe} edges={['bottom']}>
        <View style={styles.actions}>
          <TouchableOpacity style={styles.roundAction} onPress={() => navigation.goBack()}><X size={23} color="#202823" /></TouchableOpacity>
          <TouchableOpacity style={styles.roundAction} onPress={() => setSaved((value) => !value)}><Star size={23} color={saved ? GOON_PURPLE : '#202823'} fill={saved ? GOON_PURPLE : 'transparent'} /></TouchableOpacity>
          <TouchableOpacity style={styles.roundAction} onPress={shareEvent}><Share2 size={23} color="#202823" /></TouchableOpacity>
          <TouchableOpacity style={[styles.participate, attending && styles.participateActive]} onPress={toggleAttendance}>
            {pending ? <ActivityIndicator color={attending ? GOON_PURPLE : '#FFFFFF'} /> : <Heart size={24} color={attending ? GOON_PURPLE : '#FFFFFF'} fill={attending ? GOON_PURPLE : 'transparent'} />}
          </TouchableOpacity>
        </View>
      </SafeAreaView>
      <AuthPromptModal visible={authPromptVisible} onClose={() => setAuthPromptVisible(false)} onSignIn={() => { setAuthPromptVisible(false); navigation.navigate('Login'); }} onSignUp={() => { setAuthPromptVisible(false); navigation.navigate('Register'); }} />
      <FullScreenPhoto visible={photoVisible} uri={coverUri} onClose={() => setPhotoVisible(false)} isFrench={isFrench} />
    </View>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F5F7F4' },
  closeOnly: { position: 'absolute', top: 52, right: 18, width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  notFound: { color: '#202823', fontSize: 15, fontWeight: '700' },
  root: { flex: 1, backgroundColor: '#19151D', overflow: 'hidden' },
  cover: { marginBottom: 18, alignSelf: 'center', borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', overflow: 'hidden', backgroundColor: '#19151D' },
  fullCoverImage: { width: '100%', height: '100%' },
  coverFallback: { alignItems: 'center', justifyContent: 'center' },
  scrim: { position: 'absolute', width: '100%', height: '100%', backgroundColor: 'rgba(3,18,31,0.08)' },
  topSafe: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 4 },
  topRow: { height: 76, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  memberStack: { flex: 1, height: 54, flexDirection: 'row', alignItems: 'center', gap: 10, marginRight: 10, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 18, backgroundColor: 'rgba(13,31,48,0.78)' },
  avatarRow: { flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 32, height: 32, borderRadius: 16, borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: '#E8F2ED' },
  avatarOverlap: { marginLeft: -8 },
  more: { minWidth: 29, height: 29, borderRadius: 15, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: '#26332D' },
  moreText: { color: '#FFFFFF', fontSize: 8, fontWeight: '900' },
  memberTitle: { maxWidth: 170, color: '#FFFFFF', fontSize: 13, lineHeight: 16, fontWeight: '800' },
  memberCount: { color: 'rgba(255,255,255,0.82)', fontSize: 11, lineHeight: 14, marginTop: 2 },
  closeButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.92)' },
  scroll: { position: 'absolute', top: 122, left: 0, right: 0, bottom: 74 },
  content: { paddingHorizontal: 12, paddingTop: 12, paddingBottom: 24 },
  category: { alignSelf: 'flex-start', marginBottom: 8, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 18, backgroundColor: 'rgba(214,90,50,0.95)' },
  cancelled: { backgroundColor: 'rgba(168,50,50,0.92)' },
  categoryText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  title: { maxWidth: 350, color: '#FFFFFF', fontSize: 38, lineHeight: 42, fontWeight: '900' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  tag: { maxWidth: '78%', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 18, backgroundColor: 'rgba(20,29,28,0.78)' },
  tagText: { color: '#FFFFFF', fontSize: 12, lineHeight: 16, fontWeight: '700' },
  participantSummary: { alignSelf: 'flex-start', marginTop: 10, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.10)' },
  participantSummaryText: { color: 'rgba(255,255,255,0.88)', fontSize: 11, fontWeight: '700' },
  descriptionCard: { marginTop: 14, marginBottom: 8, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 10, borderRadius: 18, backgroundColor: 'rgba(10,24,38,0.82)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  descriptionLabel: { color: 'rgba(255,255,255,0.68)', fontSize: 11, lineHeight: 14, fontWeight: '900', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 6 },
  description: { color: '#FFFFFF', fontSize: 14, lineHeight: 21 },
  descriptionToggle: { alignSelf: 'flex-start', marginTop: 8, paddingVertical: 5, paddingRight: 10 },
  descriptionToggleText: { color: '#A8D66D', fontSize: 13, lineHeight: 17, fontWeight: '900' },
  actionSafe: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 5, backgroundColor: 'rgba(255,255,255,0.12)' },
  actions: { height: 74, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 16 },
  roundAction: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.94)' },
  participate: { flex: 1, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: GOON_PURPLE },
  participateActive: { backgroundColor: '#FFFFFF' },
  demoAvatar: { width: 32, height: 32, borderRadius: 16, borderWidth: 2, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  demoAvatarText: { color: '#FFFFFF', fontSize: 12, lineHeight: 14, fontWeight: '900' },
  fullDescription: { color: '#FFFFFF', fontSize: 14, lineHeight: 22, marginTop: 8, marginBottom: 8 },
});