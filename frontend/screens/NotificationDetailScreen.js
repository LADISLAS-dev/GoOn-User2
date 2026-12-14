import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ArrowRight, Building2, CalendarDays, ChevronLeft, LifeBuoy, Megaphone, MessageCircle, Package, ShoppingBag, Tag } from 'lucide-react-native';
import { VideoView, useVideoPlayer } from 'expo-video';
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
  ANNOUNCEMENT: { Icon: Megaphone, color: '#176B55', fr: 'Annonce GoOn', en: 'GoOn announcement' },
};

function NotificationDetailVideo({ uri }) {
  const source = useMemo(() => (uri ? { uri } : null), [uri]);
  const player = useVideoPlayer(source, (instance) => {
    instance.muted = false;
    instance.loop = false;
  });
  return <VideoView player={player} style={[styles.hero, styles.announcementHero]} contentFit="contain" nativeControls />;
}

export default function NotificationDetailScreen({ route, navigation }) {
  const { language } = useLanguage();
  const { handleNotificationNavigation } = useNotifications();
  const [loadedNotification, setLoadedNotification] = useState(route?.params?.notification || null);
  const [loading, setLoading] = useState(!route?.params?.notification && Boolean(route?.params?.notificationId));
  const [loadError, setLoadError] = useState(false);
  const [photoViewerVisible, setPhotoViewerVisible] = useState(false);
  const isLocalPreview = Boolean(route?.params?.notification?.localPreview);
  const notificationIdParam = String(route?.params?.notificationId || '');
  useEffect(() => {
    if (route?.params?.notification) {
      setLoadedNotification(route.params.notification);
      setLoading(false);
      return undefined;
    }
    if (!notificationIdParam) return undefined;
    let active = true;
    setLoading(true);
    getNotificationById(notificationIdParam)
      .then((result) => { if (active) setLoadedNotification(result); })
      .catch(() => { if (active) setLoadError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [notificationIdParam, route?.params?.notification]);
  const notification = loadedNotification || {};
  const notificationId = String(notification._id || notification.notificationId || '');
  const isFrench = String(language || '').startsWith('fr');
  const rawTargetType = String(notification.targetType || '').toUpperCase();
  const type = String(notification.type || '').toLowerCase();
  const isAdminAnnouncement = isAdminGoOnAnnouncement(notification);
  const supportTicketId = String(notification.targetId || notification.metadata?.supportTicketId || notification.supportTicketId || '').trim();
  const targetType = rawTargetType === 'SUPPORT' || type === 'support_reply' || supportTicketId ? 'SUPPORT' : rawTargetType;
  const category = isAdminAnnouncement ? CATEGORY.ANNOUNCEMENT : CATEGORY[targetType] || CATEGORY[type === 'message' ? 'CONVERSATION' : type === 'appointment' ? 'APPOINTMENT' : type === 'order' ? 'ORDER' : type.includes('product') ? 'PRODUCT' : type.includes('promotion') ? 'PROMOTION' : 'BUSINESS'];
  const CategoryIcon = category.Icon;
  const { mediaType, mediaUrl } = getAdminNotificationMedia(notification);
  const mediaUri = resolveAvatarUri(mediaUrl, API_URL);
  const imageUri = mediaType === 'video' ? '' : resolveAvatarUri(notification.imageUrl || mediaUrl, API_URL);
  const copy = getLocalizedNotificationCopy(notification, language, {
    senderName: notification.senderName || notification.senderId?.name,
    fallbackTitle: notification.title,
    fallbackMessage: notification.message,
  });
  // The action button follows the language of the notification text, not only the app language.
  const contentFrench = detectNotificationLanguage(notification, copy.title, copy.message, language) === 'fr';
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

    if (loading) {
      return <SafeAreaView style={styles.centered}><ActivityIndicator color="#176B55" /></SafeAreaView>;
    }
    if (loadError || (!notification._id && !isLocalPreview)) {
      return (
        <SafeAreaView style={styles.root}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={isFrench ? 'Retour' : 'Back'}><ChevronLeft size={20} color="#26332D" /></TouchableOpacity>
            <Text style={styles.headerTitle}>{isFrench ? 'Notification' : 'Notification'}</Text>
            <View style={styles.headerSpacer} />
          </View>
          <View style={styles.centered}><Text style={styles.loadError}>{isFrench ? 'Cette notification n’est plus disponible.' : 'This notification is no longer available.'}</Text></View>
        </SafeAreaView>
      );
    }

  return (
    <>
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={isFrench ? 'Retour' : 'Back'}>
          <ChevronLeft size={20} color="#26332D" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{isFrench ? 'Notification' : 'Notification'}</Text>
        <View style={styles.headerSpacer} />
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {isAdminAnnouncement && mediaType === 'video' && mediaUri ? (
          <NotificationDetailVideo uri={mediaUri} />
        ) : imageUri ? (
          isAdminAnnouncement ? (
            <TouchableOpacity style={[styles.hero, styles.announcementHero]} onPress={() => setPhotoViewerVisible(true)} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel={isFrench ? 'Afficher l’image en plein écran' : 'View image full screen'}>
              <Image source={{ uri: imageUri }} style={styles.announcementImage} resizeMode="contain" />
            </TouchableOpacity>
          ) : <Image source={{ uri: imageUri }} style={styles.hero} resizeMode="cover" />
        ) : (
          <View style={[styles.hero, styles.heroFallback]}>
            <CategoryIcon size={34} color={category.color} />
          </View>
        )}
        <View style={styles.categoryRow}>
          <View style={[styles.categoryIcon, { backgroundColor: `${category.color}14` }]}>
            <CategoryIcon size={14} color={category.color} />
          </View>
          <Text style={[styles.categoryText, { color: category.color }]}>{contentFrench ? category.fr : category.en}</Text>
          {!notification.read ? <View style={styles.unreadDot} /> : null}
        </View>
        <Text style={styles.title}>{copy.title}</Text>
        {!!notification.senderName && <Text style={styles.sender}>{notification.senderName}</Text>}
        <Text style={styles.message}>{copy.message}</Text>
        {(notification.reasonCode || notification.metadata?.reasonCode) ? (
          <View style={styles.reason}>
            <Text style={styles.reasonTitle}>{isFrench ? 'Pourquoi cette notification ?' : 'Why this notification?'}</Text>
            <Text style={styles.reasonText}>
              {(notification.reasonCode || notification.metadata?.reasonCode) === 'nearby'
                ? (isFrench ? 'Cette entreprise se trouve près de votre position.' : 'This business is near your location.')
                : (notification.reasonCode || notification.metadata?.reasonCode) === 'category_interest'
                  ? (isFrench ? 'Elle correspond à une catégorie que vous consultez.' : 'It matches a category you explore.')
                  : (isFrench ? 'Elle correspond à votre activité récente sur GoOn.' : 'It matches your recent activity on GoOn.')}
            </Text>
          </View>
        ) : null}
        <Text style={styles.time}>
          {new Date(notification.createdAt || Date.now()).toLocaleString(isFrench ? 'fr-FR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' })}
        </Text>
      </ScrollView>
      <View style={styles.footer}>
        <TouchableOpacity
          onPress={() => isLocalPreview || isAdminAnnouncement
            ? navigation.goBack()
            : handleNotificationNavigation(notification, { source: 'detail' })}
          style={[styles.primaryButton, { backgroundColor: category.color }]}
          accessibilityRole="button"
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
  root: { flex: 1, backgroundColor: '#F3F6F5' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#F3F6F5' },
  loadError: { color: '#56635D', fontSize: 13, textAlign: 'center' },
  header: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  backButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: '#FFFFFF' },
  headerTitle: { color: '#26332D', fontSize: 14, fontWeight: '800' },
  headerSpacer: { width: 38 },
  content: { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 24 },
  hero: { width: '100%', aspectRatio: 1.6, borderRadius: 14, backgroundColor: '#E8EFEB' },
  announcementHero: { backgroundColor: '#FFFFFF' },
  announcementImage: { width: '100%', height: '100%' },
  heroFallback: { alignItems: 'center', justifyContent: 'center' },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 18 },
  categoryIcon: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  categoryText: { fontSize: 11, fontWeight: '800' },
  unreadDot: { width: 7, height: 7, borderRadius: 4, marginLeft: 'auto', backgroundColor: '#176B55' },
  title: { color: '#202823', fontSize: 22, lineHeight: 28, fontWeight: '800', marginTop: 12 },
  sender: { color: '#176B55', fontSize: 12, fontWeight: '700', marginTop: 6 },
  message: { color: '#4F5D56', fontSize: 14, lineHeight: 21, marginTop: 14 },
  reason: { padding: 12, marginTop: 20, borderRadius: 10, backgroundColor: '#E9F1ED' },
  reasonTitle: { color: '#26332D', fontSize: 11, fontWeight: '800' },
  reasonText: { color: '#56635D', fontSize: 11, lineHeight: 16, marginTop: 4 },
  time: { color: '#7B8781', fontSize: 10, marginTop: 18 },
  footer: { paddingHorizontal: 18, paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#E1E8E4', backgroundColor: '#FFFFFF' },
  primaryButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, borderRadius: 10, paddingHorizontal: 16 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
});