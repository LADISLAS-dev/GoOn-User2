import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ArrowRight, Bell, Building2, CalendarDays, CheckCircle2, ChevronLeft, Clock3, LifeBuoy, Megaphone, MessageCircle, Package, ShoppingBag, Tag, Video } from 'lucide-react-native';
import * as Device from 'expo-device';
import { VideoView, useVideoPlayer } from 'expo-video';
import { shouldUseNativeVideo } from '../utils/nativeVideoSupport';
import FallbackVideoPlayer from '../components/FallbackVideoPlayer';
import { SafeAreaView } from 'react-native-safe-area-context';
import FullScreenPhoto from '../components/FullScreenPhoto';
import { useNotifications } from '../context/NotificationContext';
import { useLanguage } from '../context/LanguageContext';
import { detectNotificationLanguage, getLocalizedNotificationCopy } from '../utils/notificationI18n';
import { getAdminNotificationMedia, isAdminGoOnAnnouncement } from '../utils/adminNotificationPresentation';
import { getNotificationById, recordNotificationInteraction } from '../services/api';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';

const CATEGORY = {
  BUSINESS: { Icon: Building2, color: '#176B55', fr: 'Entreprise', en: 'Business' },
  BUSINESS_EVENT: { Icon: CalendarDays, color: '#D65A32', fr: 'Événement', en: 'Event' },
  PRODUCT: { Icon: Package, color: '#426A8A', fr: 'Produit', en: 'Product' },
  PROMOTION: { Icon: Tag, color: '#A45D20', fr: 'Promotion', en: 'Promotion' },
  APPOINTMENT: { Icon: CalendarDays, color: '#625AA6', fr: 'Réservation', en: 'Booking' },
  ORDER: { Icon: ShoppingBag, color: '#426A8A', fr: 'Commande', en: 'Order' },
  CONVERSATION: { Icon: MessageCircle, color: '#176B55', fr: 'Message', en: 'Message' },
  SUPPORT: { Icon: LifeBuoy, color: '#176B55', fr: 'Support', en: 'Support' },
  ANNOUNCEMENT: { Icon: Megaphone, color: '#8B2FC9', fr: 'Annonce GoOn', en: 'GoOn announcement' },
};

function NotificationDetailVideo({ uri }) {
  const nativeVideoEnabled = shouldUseNativeVideo();
  const source = useMemo(() => (nativeVideoEnabled && uri ? { uri } : null), [nativeVideoEnabled, uri]);
  const audioAllowed = Device.isDevice !== false;
  const player = useVideoPlayer(source, (instance) => {
    instance.muted = !audioAllowed;
    instance.loop = false;
  });
  useEffect(() => {
    if (audioAllowed) return undefined;
    try { player.muted = true; } catch (_) {}
    const subscription = player.addListener('mutedChange', ({ muted: nextMuted }) => {
      if (!nextMuted) { try { player.muted = true; } catch (_) {} }
    });
    return () => subscription.remove();
  }, [audioAllowed, player]);
  if (!nativeVideoEnabled) {
    if (!uri) {
      return (
        <View style={[styles.mediaFrame, styles.videoFallback]}>
          <Video size={30} color="#FFFFFF" strokeWidth={1.8} />
        </View>
      );
    }
    return (
      <FallbackVideoPlayer
        uri={uri}
        style={styles.mediaFrame}
        contentFit="contain"
        muted={!audioAllowed}
        looping={false}
        autoPlay={false}
        controls
      />
    );
  }
  return <VideoView player={player} style={styles.mediaFrame} contentFit="contain" nativeControls allowsVideoFrameAnalysis={false} />;
}

function DetailHeader({ navigation, label, isFrench }) {
  return (
    <View style={styles.header}>
      <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={isFrench ? 'Retour' : 'Back'} activeOpacity={0.8}>
        <ChevronLeft size={21} color="#19171D" />
      </TouchableOpacity>
      <Text style={styles.headerTitle} numberOfLines={1}>{label}</Text>
      <View style={styles.headerSpacer} />
    </View>
  );
}

function formatNotificationDate(value, isFrench) {
  const date = new Date(value || Date.now());
  if (Number.isNaN(date.getTime())) return isFrench ? 'À l’instant' : 'Just now';
  return date.toLocaleString(isFrench ? 'fr-FR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function NotificationDetailScreen({ route, navigation }) {
  const { language } = useLanguage();
  const { handleNotificationNavigation } = useNotifications();
  const routeNotification = route?.params?.notification || null;
  const hasPreviewContent = Boolean(String(routeNotification?.title || routeNotification?.message || routeNotification?.subject || '').trim());
  const directNotification = routeNotification?._id ? routeNotification : null;
  const previewNotification = routeNotification && !directNotification && hasPreviewContent ? routeNotification : null;
  const notificationIdParam = String(route?.params?.notificationId || routeNotification?._id || routeNotification?.notificationId || '').trim();
  const [loadedNotification, setLoadedNotification] = useState(directNotification || previewNotification || null);
  const [loading, setLoading] = useState(!directNotification && !previewNotification && Boolean(notificationIdParam));
  const [loadError, setLoadError] = useState(false);
  const [photoViewerVisible, setPhotoViewerVisible] = useState(false);

  useEffect(() => {
    if (routeNotification?._id) {
      setLoadedNotification(routeNotification);
      setLoadError(false);
      setLoading(false);
      return undefined;
    }
    const id = String(route?.params?.notificationId || routeNotification?.notificationId || '').trim();
    if (!id) {
      setLoading(false);
      return undefined;
    }
    let active = true;
    setLoadError(false);
    if (!hasPreviewContent) setLoading(true);
    getNotificationById(id)
      .then((result) => {
        if (active && result) setLoadedNotification(result);
      })
      .catch(() => {
        if (active) setLoadError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [hasPreviewContent, route?.params?.notificationId, routeNotification]);

  const notification = loadedNotification || {};
  const notificationId = String(notification._id || notification.notificationId || notificationIdParam || '').trim();
  const isLocalPreview = Boolean(notification.localPreview);
  const isFrench = String(language || '').startsWith('fr');
  const rawTargetType = String(notification.targetType || '').toUpperCase();
  const type = String(notification.type || '').toLowerCase();
  const isAdminAnnouncement = isAdminGoOnAnnouncement(notification);
  const supportTicketId = String(notification.targetId || notification.metadata?.supportTicketId || notification.supportTicketId || '').trim();
  const targetType = rawTargetType === 'SUPPORT' || type === 'support_reply' || supportTicketId ? 'SUPPORT' : rawTargetType;
  const category = isAdminAnnouncement
    ? CATEGORY.ANNOUNCEMENT
    : CATEGORY[targetType]
      || CATEGORY[type === 'message' ? 'CONVERSATION' : type === 'appointment' ? 'APPOINTMENT' : type === 'order' ? 'ORDER' : type.includes('product') ? 'PRODUCT' : type.includes('promotion') ? 'PROMOTION' : 'BUSINESS'];
  const CategoryIcon = category.Icon;
  const { mediaType, mediaUrl } = getAdminNotificationMedia(notification);
  const mediaUri = resolveAvatarUri(mediaUrl, API_URL);
  const imageUri = mediaType === 'video' ? '' : resolveAvatarUri(notification.imageUrl || mediaUrl, API_URL);
  const senderName = notification.senderName || notification.senderId?.name || 'GoOn';
  const copy = getLocalizedNotificationCopy(notification, language, {
    senderName,
    fallbackTitle: notification.title,
    fallbackMessage: notification.message,
  });
  const title = String(copy.title || notification.title || '').trim();
  const message = String(copy.message || notification.message || '').trim();
  // The action button follows the language of the notification text, not only the app language.
  const contentFrench = detectNotificationLanguage(notification, copy.title, copy.message, language) === 'fr';
  const dateLabel = formatNotificationDate(notification.createdAt, contentFrench);
  const reasonCode = notification.reasonCode || notification.metadata?.reasonCode || '';
  const reasonText = reasonCode === 'nearby'
    ? (contentFrench ? 'Cette entreprise se trouve près de votre position.' : 'This business is near your location.')
    : reasonCode === 'category_interest'
      ? (contentFrench ? 'Elle correspond à une catégorie que vous consultez.' : 'It matches a category you explore.')
      : (contentFrench ? 'Elle correspond à votre activité récente sur GoOn.' : 'It matches your recent activity on GoOn.');
  const actionLabel = isAdminAnnouncement
    ? (contentFrench ? 'Fermer' : 'Close')
    : type === 'job_application'
      ? (contentFrench ? 'Voir les candidatures' : 'View applications')
      : targetType === 'PRODUCT'
        ? (contentFrench ? 'Voir le produit' : 'View product')
        : targetType === 'BUSINESS_EVENT'
          ? (contentFrench ? 'Voir l’événement' : 'View event')
          : targetType === 'PROMOTION'
            ? (contentFrench ? 'Voir l’offre' : 'View offer')
            : targetType === 'APPOINTMENT'
              ? (contentFrench ? 'Voir la réservation' : 'View booking')
              : targetType === 'ORDER'
                ? (contentFrench ? 'Ouvrir la commande' : 'Open order')
                : targetType === 'CONVERSATION'
                  ? (contentFrench ? 'Ouvrir la conversation' : 'Open conversation')
                  : targetType === 'SUPPORT'
                    ? (contentFrench ? 'Voir ma demande' : 'View support request')
                    : targetType === 'DISCOVERY'
                      ? (contentFrench ? 'Découvrir les entreprises' : 'Discover businesses')
                      : (contentFrench ? 'Découvrir l’entreprise' : 'View business');
  const hasContent = Boolean(title || message || imageUri || mediaUri);

  useEffect(() => {
    if (!notificationId || isLocalPreview) return undefined;
    const openedAt = Date.now();
    recordNotificationInteraction(notificationId, 'detail_viewed', { source: 'center' }).catch(() => {});
    return () => {
      recordNotificationInteraction(notificationId, 'detail_closed', {
        source: 'center',
        durationMs: Date.now() - openedAt,
      }).catch(() => {});
    };
  }, [isLocalPreview, notificationId]);

  if (loading && !hasContent) {
    return (
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <DetailHeader navigation={navigation} label={isFrench ? 'Notification' : 'Notification'} isFrench={isFrench} />
        <View style={styles.centered}>
          <View style={styles.loadingCard}>
            <ActivityIndicator color="#8B2FC9" size="small" />
            <Text style={styles.loadingText}>{isFrench ? 'Chargement de la notification…' : 'Loading notification…'}</Text>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (!hasContent) {
    return (
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <DetailHeader navigation={navigation} label={isFrench ? 'Notification' : 'Notification'} isFrench={isFrench} />
        <View style={styles.centered}>
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}><Bell size={26} color="#8B2FC9" /></View>
            <Text style={styles.emptyTitle}>{isFrench ? 'Notification introuvable' : 'Notification unavailable'}</Text>
            <Text style={styles.loadError}>{isFrench ? 'Cette notification n’est plus disponible.' : 'This notification is no longer available.'}</Text>
            <TouchableOpacity onPress={() => navigation.goBack()} style={styles.emptyButton} accessibilityRole="button" activeOpacity={0.88}>
              <Text style={styles.emptyButtonText}>{isFrench ? 'Retour' : 'Back'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const headerLabel = isAdminAnnouncement
    ? (contentFrench ? 'Annonce GoOn' : 'GoOn announcement')
    : (contentFrench ? 'Notification' : 'Notification');

  return (
    <>
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <DetailHeader navigation={navigation} label={headerLabel} isFrench={isFrench} />
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {isAdminAnnouncement ? (
            <>
              {mediaType === 'video' && mediaUri ? (
                <View style={[styles.mediaCard, styles.announcementMediaCard]}>
                  <NotificationDetailVideo uri={mediaUri} />
                </View>
              ) : imageUri ? (
                <TouchableOpacity
                  style={[styles.mediaCard, styles.announcementMediaCard]}
                  onPress={() => setPhotoViewerVisible(true)}
                  activeOpacity={0.92}
                  accessibilityRole="button"
                  accessibilityLabel={contentFrench ? 'Afficher l’image en plein écran' : 'View image full screen'}
                >
                  <Image source={{ uri: imageUri }} style={styles.announcementImage} resizeMode="contain" />
                  <View style={styles.mediaHint}><Text style={styles.mediaHintText}>{contentFrench ? 'Agrandir' : 'Expand'}</Text></View>
                </TouchableOpacity>
              ) : (
                <View style={styles.announcementBanner}>
                  <View style={styles.bannerOrbOne} />
                  <View style={styles.bannerOrbTwo} />
                  <View style={styles.bannerIconWrap}><Megaphone size={30} color="#FFFFFF" /></View>
                  <Text style={styles.bannerKicker}>{contentFrench ? 'ANNONCE OFFICIELLE' : 'OFFICIAL ANNOUNCEMENT'}</Text>
                </View>
              )}

              <View style={styles.announcementMetaRow}>
                <View style={styles.announcementChip}>
                  <Megaphone size={12} color="#6E22B5" />
                  <Text style={styles.announcementChipText}>{contentFrench ? 'ANNONCE GOON' : 'GOON ANNOUNCEMENT'}</Text>
                </View>
                <View style={styles.dateChip}>
                  <Clock3 size={12} color="#7B7285" />
                  <Text style={styles.dateChipText} numberOfLines={1}>{dateLabel}</Text>
                </View>
              </View>

              <Text style={styles.announcementTitle}>{title}</Text>

              <View style={styles.senderCard}>
                <View style={styles.senderAvatar}><Text style={styles.senderAvatarText}>G</Text></View>
                <View style={styles.senderCopy}>
                  <View style={styles.senderNameRow}>
                    <Text style={styles.senderName} numberOfLines={1}>{senderName}</Text>
                    <CheckCircle2 size={15} color="#8B2FC9" />
                  </View>
                  <Text style={styles.senderMeta}>{contentFrench ? 'Message officiel de l’équipe GoOn' : 'Official message from the GoOn team'}</Text>
                </View>
              </View>

              <View style={styles.messageCard}>
                <Text style={styles.messageText}>{message}</Text>
              </View>

              {reasonCode ? (
                <View style={styles.reason}>
                  <Text style={styles.reasonTitle}>{contentFrench ? 'Pourquoi cette notification ?' : 'Why this notification?'}</Text>
                  <Text style={styles.reasonText}>{reasonText}</Text>
                </View>
              ) : null}
            </>
          ) : (
            <>
              {imageUri ? (
                <Image source={{ uri: imageUri }} style={styles.mediaCard} resizeMode="cover" />
              ) : (
                <View style={[styles.mediaCard, styles.heroFallback, { backgroundColor: `${category.color}12` }]}>
                  <View style={[styles.heroFallbackIcon, { backgroundColor: `${category.color}18` }]}>
                    <CategoryIcon size={34} color={category.color} />
                  </View>
                </View>
              )}

              <View style={styles.categoryRow}>
                <View style={[styles.categoryChip, { backgroundColor: `${category.color}14` }]}>
                  <CategoryIcon size={13} color={category.color} />
                  <Text style={[styles.categoryText, { color: category.color }]}>{contentFrench ? category.fr : category.en}</Text>
                </View>
                <View style={styles.dateChip}>
                  <Clock3 size={12} color="#7B7285" />
                  <Text style={styles.dateChipText} numberOfLines={1}>{dateLabel}</Text>
                </View>
                {!notification.read ? <View style={styles.unreadDot} /> : null}
              </View>

              <Text style={styles.title}>{title}</Text>
              <Text style={styles.sender}>{senderName}</Text>

              <View style={styles.messageCard}>
                <Text style={styles.messageText}>{message}</Text>
              </View>

              {reasonCode ? (
                <View style={styles.reason}>
                  <Text style={styles.reasonTitle}>{contentFrench ? 'Pourquoi cette notification ?' : 'Why this notification?'}</Text>
                  <Text style={styles.reasonText}>{reasonText}</Text>
                </View>
              ) : null}
            </>
          )}
        </ScrollView>
        <View style={styles.footer}>
          <TouchableOpacity
            onPress={() => isLocalPreview || isAdminAnnouncement
              ? navigation.goBack()
              : handleNotificationNavigation(notification, { source: 'detail' })}
            style={[styles.primaryButton, isAdminAnnouncement ? styles.announcementButton : { backgroundColor: category.color }]}
            accessibilityRole="button"
            activeOpacity={0.88}
          >
            <Text style={styles.primaryButtonText}>{isLocalPreview || isAdminAnnouncement ? (contentFrench ? 'Fermer' : 'Close') : actionLabel}</Text>
            {!isLocalPreview && !isAdminAnnouncement ? <ArrowRight size={17} color="#FFFFFF" /> : null}
          </TouchableOpacity>
        </View>
      </SafeAreaView>
      <FullScreenPhoto visible={photoViewerVisible} uri={imageUri} isFrench={isFrench} onClose={() => setPhotoViewerVisible(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F7F3FB' },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 4 },
  backButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EFE8F7',
    shadowColor: '#2A173A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 2,
  },
  headerTitle: { flex: 1, minWidth: 0, marginHorizontal: 12, color: '#19171D', fontSize: 15, fontWeight: '800', textAlign: 'center' },
  headerSpacer: { width: 40 },
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 26 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  loadingCard: { alignItems: 'center', gap: 12, padding: 24 },
  loadingText: { color: '#7B7285', fontSize: 12, fontWeight: '600' },

  emptyCard: {
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
    padding: 26,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EFE8F7',
    shadowColor: '#2A173A',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.06,
    shadowRadius: 20,
    elevation: 3,
  },
  emptyIcon: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center', marginBottom: 14, borderRadius: 29, backgroundColor: '#F5ECFE' },
  emptyTitle: { color: '#19171D', fontSize: 17, fontWeight: '800', textAlign: 'center' },
  loadError: { marginTop: 6, color: '#7B7285', fontSize: 13, lineHeight: 19, textAlign: 'center' },
  emptyButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 18, paddingHorizontal: 22, borderRadius: 14, backgroundColor: '#8B2FC9' },
  emptyButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },

  mediaCard: { width: '100%', aspectRatio: 1.55, borderRadius: 22, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  announcementMediaCard: {
    borderWidth: 1,
    borderColor: '#EFE8F7',
    backgroundColor: '#FFFFFF',
    shadowColor: '#2A173A',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 22,
    elevation: 3,
  },
  mediaFrame: { width: '100%', height: '100%' },
  videoFallback: { backgroundColor: '#19151D', alignItems: 'center', justifyContent: 'center' },
  announcementImage: { width: '100%', height: '100%' },
  mediaHint: { position: 'absolute', right: 12, bottom: 12, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(25, 23, 29, 0.58)' },
  mediaHintText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  heroFallback: { alignItems: 'center', justifyContent: 'center' },
  heroFallbackIcon: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },

  announcementBanner: {
    height: 150,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: 22,
    backgroundColor: '#6E22B5',
    overflow: 'hidden',
    shadowColor: '#4D147F',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.22,
    shadowRadius: 24,
    elevation: 4,
  },
  bannerOrbOne: { position: 'absolute', top: -55, right: -35, width: 170, height: 170, borderRadius: 85, backgroundColor: 'rgba(255, 255, 255, 0.12)' },
  bannerOrbTwo: { position: 'absolute', left: -40, bottom: -70, width: 160, height: 160, borderRadius: 80, backgroundColor: 'rgba(255, 255, 255, 0.08)' },
  bannerIconWrap: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: 'rgba(255, 255, 255, 0.16)', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.22)' },
  bannerKicker: { color: 'rgba(255, 255, 255, 0.86)', fontSize: 10, fontWeight: '800', letterSpacing: 1.1 },

  announcementMetaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 16 },
  announcementChip: { minHeight: 28, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRadius: 999, backgroundColor: '#F1E7FD' },
  announcementChipText: { color: '#6E22B5', fontSize: 9.5, fontWeight: '800', letterSpacing: 0.4 },
  dateChip: { minHeight: 28, flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%', paddingHorizontal: 10, borderRadius: 999, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#EFE8F7' },
  dateChipText: { flexShrink: 1, color: '#7B7285', fontSize: 10, fontWeight: '600' },

  announcementTitle: { marginTop: 14, color: '#19171D', fontSize: 24, lineHeight: 31, fontWeight: '900', letterSpacing: -0.5 },
  senderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginTop: 14,
    padding: 12,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EFE8F7',
  },
  senderAvatar: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: '#8B2FC9' },
  senderAvatarText: { color: '#FFFFFF', fontSize: 16, fontWeight: '900' },
  senderCopy: { flex: 1, minWidth: 0 },
  senderNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  senderName: { flexShrink: 1, color: '#19171D', fontSize: 13, fontWeight: '800' },
  senderMeta: { marginTop: 2, color: '#7B7285', fontSize: 11, lineHeight: 15 },

  categoryRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 16 },
  categoryChip: { minHeight: 28, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRadius: 999 },
  categoryText: { fontSize: 10.5, fontWeight: '800' },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#8B2FC9' },

  title: { marginTop: 14, color: '#19171D', fontSize: 23, lineHeight: 30, fontWeight: '900', letterSpacing: -0.4 },
  sender: { marginTop: 7, color: '#6E22B5', fontSize: 12, fontWeight: '700' },

  messageCard: {
    marginTop: 16,
    padding: 18,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EFE8F7',
    shadowColor: '#2A173A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.05,
    shadowRadius: 18,
    elevation: 2,
  },
  messageText: { color: '#3D3844', fontSize: 15, lineHeight: 24 },

  reason: { marginTop: 14, padding: 14, borderRadius: 16, backgroundColor: '#F5ECFE', borderWidth: 1, borderColor: '#EADCFC' },
  reasonTitle: { color: '#4D2A6B', fontSize: 12, fontWeight: '800' },
  reasonText: { marginTop: 4, color: '#635A6D', fontSize: 12, lineHeight: 18 },

  footer: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, borderTopWidth: 1, borderTopColor: '#EFE8F7', backgroundColor: '#FFFFFF' },
  primaryButton: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 16,
    paddingHorizontal: 18,
    shadowColor: '#2A173A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 16,
    elevation: 4,
  },
  announcementButton: { backgroundColor: '#6E22B5' },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});
