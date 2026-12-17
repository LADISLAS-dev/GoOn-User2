import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Archive, ArrowRight, Building2, CalendarDays, Check, LifeBuoy, Megaphone, MessageCircle, Package, Share2, ShoppingBag, Tag, Video } from 'lucide-react-native';
import * as Device from 'expo-device';
import { VideoView, useVideoPlayer } from 'expo-video';
import { shouldUseNativeVideo } from '../utils/nativeVideoSupport';
import FallbackVideoPlayer from './FallbackVideoPlayer';
import { Swipeable } from 'react-native-gesture-handler';
import { useNotifications } from '../context/NotificationContext';
import { useLanguage } from '../context/LanguageContext';
import { detectNotificationLanguage, getLocalizedNotificationCopy } from '../utils/notificationI18n';
import { getAdminNotificationMedia, isAdminGoOnAnnouncement } from '../utils/adminNotificationPresentation';
import FullScreenPhoto from './FullScreenPhoto';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';

const LOCALE_BY_LANGUAGE = { fr: 'fr-FR', en: 'en-US', es: 'es-ES', pt: 'pt-PT' };

const formatDate = (dateStr, t, locale) => {
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  const diffHr = Math.floor(diffMs / 3600000);
  const diffDay = Math.floor(diffMs / 86400000);
  if (diffMin < 1) return t('justNow');
  if (diffMin < 60) return t('minutesAgo', `${diffMin}m`).replace('{count}', String(diffMin));
  if (diffHr < 24) return t('hoursAgo', `${diffHr}h`).replace('{count}', String(diffHr));
  if (diffDay < 7) return t('daysAgo', `${diffDay}d`).replace('{count}', String(diffDay));
  return date.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
};

const formatEventDate = (value, language) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(LOCALE_BY_LANGUAGE[language] || 'en-US', { day: 'numeric', month: 'short' });
};

const CATEGORY = {
  BUSINESS: { labelFr: 'Entreprise', labelEn: 'Business', Icon: Building2, color: '#8B2FC9' },
  BUSINESS_EVENT: { labelFr: 'Événement', labelEn: 'Event', Icon: CalendarDays, color: '#F47732' },
  PRODUCT: { labelFr: 'Produit', labelEn: 'Product', Icon: Package, color: '#8B2FC9' },
  PROMOTION: { labelFr: 'Promotion', labelEn: 'Promotion', Icon: Tag, color: '#F47732' },
  APPOINTMENT: { labelFr: 'Réservation', labelEn: 'Booking', Icon: CalendarDays, color: '#6A1FA0' },
  ORDER: { labelFr: 'Commande', labelEn: 'Order', Icon: ShoppingBag, color: '#6A1FA0' },
  CONVERSATION: { labelFr: 'Message', labelEn: 'Message', Icon: MessageCircle, color: '#8B2FC9' },
  SUPPORT: { labelFr: 'Support', labelEn: 'Support', Icon: LifeBuoy, color: '#8B2FC9' },
  ANNOUNCEMENT: { labelFr: 'Annonce GoOn', labelEn: 'GoOn announcement', Icon: Megaphone, color: '#8B2FC9' },
};

function NotificationVideo({ uri, style, contentFit = 'cover' }) {
  const nativeVideoEnabled = shouldUseNativeVideo();
  const source = useMemo(() => (nativeVideoEnabled && uri ? { uri } : null), [nativeVideoEnabled, uri]);
  const audioAllowed = Device.isDevice !== false;
  const player = useVideoPlayer(source, (instance) => {
    instance.muted = true;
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
        <View style={[style, styles.videoFallback]}>
          <Video size={18} color="#FFFFFF" strokeWidth={2} />
        </View>
      );
    }
    return (
      <FallbackVideoPlayer
        uri={uri}
        style={style}
        contentFit={contentFit}
        muted
        looping={false}
        autoPlay={false}
        controls
      />
    );
  }
  return <VideoView player={player} style={style} contentFit={contentFit} nativeControls allowsVideoFrameAnalysis={false} />;
}

export default function NotificationCard({ notification, compact = false, onNavigate }) {
  const { handleNotificationNavigation, markAsRead, dismissNotification } = useNotifications();
  const { t, language } = useLanguage();
  const [imageFailed, setImageFailed] = useState(false);
  const [photoViewerVisible, setPhotoViewerVisible] = useState(false);
  const opacity = useRef(new Animated.Value(0)).current;
  const swipeableRef = useRef(null);
  const notificationId = String(notification?._id || '');
  const read = Boolean(notification?.read);
  const createdAt = notification?.createdAt || notification?.updatedAt;
  const notificationEventType = String(notification?.metadata?.eventType || notification?.eventType || '').toUpperCase();
  const notificationTitle = String(notification?.title || '').trim();
  const type = String(notification?.type || '').toLowerCase();
  const isAdminAnnouncement = isAdminGoOnAnnouncement(notification);
  const directTargetType = String(notification?.targetType || '').toUpperCase();
  const supportTicketId = String(notification?.metadata?.supportTicketId || notification?.supportTicketId || '').trim();
  const isLegacyBusinessEvent = ['BUSINESS_EVENT_CREATED', 'BUSINESS_EVENT_CANCELLED'].includes(notificationEventType)
    || /^(new business event|event at |event cancelled at |nouvel evenement|evenement chez |evenement annule chez |nouvel événement|événement chez |événement annulé chez )/i.test(notificationTitle);
  const hasPromotionMetadata = Boolean(notification?.metadata?.promotionId || notification?.promotionId);
  const looksLikePromotion = /^(offer at |offre chez |promotion at |promotion chez )/i.test(notificationTitle)
    || /\d+% off|\d+% de réduction/i.test(String(notification?.message || notification?.metadata?.message || ''));
  const isPromotionEvent = Boolean(notification?.compactPromotion)
    || directTargetType === 'PROMOTION'
    || notificationEventType === 'PROMOTION_CREATED'
    || type.includes('promotion')
    || hasPromotionMetadata
    || looksLikePromotion;
  const isSupportNotification = directTargetType === 'SUPPORT' || type === 'support_reply' || Boolean(supportTicketId);
  const targetType = String(isPromotionEvent ? 'PROMOTION' : isSupportNotification ? 'SUPPORT' : (directTargetType || (isLegacyBusinessEvent ? 'BUSINESS_EVENT' : ''))).toUpperCase();
  const isBusinessEvent = targetType === 'BUSINESS_EVENT' || isLegacyBusinessEvent;
  const isPromotion = targetType === 'PROMOTION' || notificationEventType === 'PROMOTION_CREATED' || type.includes('promotion');
  const isProduct = targetType === 'PRODUCT' || type.includes('product');
  const isAppointment = targetType === 'APPOINTMENT' || type.includes('appointment') || type.includes('booking');
  const isOrder = targetType === 'ORDER' || type === 'order' || type === 'sales_order';
  const isConversation = targetType === 'CONVERSATION' || type === 'message';
  const isBusiness = targetType === 'BUSINESS' || targetType === 'DISCOVERY';
  const category = isAdminAnnouncement ? CATEGORY.ANNOUNCEMENT : CATEGORY[targetType] || CATEGORY[type === 'message' ? 'CONVERSATION' : type === 'appointment' ? 'APPOINTMENT' : type === 'order' ? 'ORDER' : type.includes('product') ? 'PRODUCT' : type.includes('promotion') ? 'PROMOTION' : 'BUSINESS'];
  const CategoryIcon = category.Icon;
  const senderName = notification?.senderName || notification?.senderId?.name || t('unknownSender', 'GoOn');
  // A message notification already shows the sender as its title: do not print it twice.
  const senderLine = String(senderName || '').trim();
  const { title: displayTitle, message: displayMessage } = getLocalizedNotificationCopy(notification, language, {
    senderName,
    fallbackTitle: notification?.title,
    fallbackMessage: notification?.message,
  });
  // Buttons and labels follow the text shown on this card, not only the app language.
  const cardLanguage = detectNotificationLanguage(notification, displayTitle, displayMessage, language);
  const { mediaType, mediaUrl } = getAdminNotificationMedia(notification);
  const mediaUri = resolveAvatarUri(mediaUrl, API_URL);
  const isVideoNotification = mediaType === 'video' && Boolean(mediaUri);
  const imageUri = !isVideoNotification ? resolveAvatarUri(notification?.imageUrl || mediaUrl, API_URL) : '';
  const messageEventTitle = displayMessage
    .replace(/\s+(?:was just published|will no longer take place)\.?$/i, '')
    .replace(/\s+vient d[’']etre publie\.?$/i, '')
    .replace(/\s+n’aura pas lieu\.?$/i, '')
    .trim();
  const eventTitle = String(notification?.metadata?.eventTitle || notification?.metadata?.title || (isBusinessEvent ? messageEventTitle : displayTitle) || '').trim();
  const eventVenue = String(notification?.metadata?.eventVenue || '').trim();
  const eventDate = formatEventDate(notification?.metadata?.eventStartsAt, language);
  const promotionTitle = String(notification?.metadata?.promotionTitle || notification?.metadata?.title || displayTitle || '').trim();
  const discountPercent = Number(notification?.metadata?.discountPercent || 0) || 0;
  const promotionExpiresAt = formatEventDate(notification?.metadata?.expiresAt, language);
  const promotionCode = String(notification?.metadata?.code || notification?.promotionCode || '').trim();
  const promotionMinMinor = Number(notification?.metadata?.minSubtotalMinor || 0);
  const promotionMaxMinor = Number(notification?.metadata?.maxDiscountMinor || 0);
  const promotionUses = Number(notification?.metadata?.redemptionCount || 0);
  const promotionMaxUses = Number(notification?.metadata?.maxRedemptions || 0);
  const promotionCurrency = String(notification?.metadata?.currency || 'USD').toUpperCase();
  const promotionScale = 100;

  const handlePress = useCallback((source = 'inbox') => {
    const isEventCard = isBusinessEvent;
    onNavigate?.();
    handleNotificationNavigation(notification, { source: isEventCard ? 'center' : source });
  }, [handleNotificationNavigation, notification, isBusinessEvent, onNavigate]);

  useEffect(() => { setImageFailed(false); }, [imageUri]);
  useEffect(() => {
    const animation = Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [opacity]);

  const imageFallback = (
    <View style={[styles.standardImage, styles.imageFallback, { backgroundColor: `${category.color}14` }]}>
      <CategoryIcon size={20} color={category.color} />
    </View>
  );

  const standardCard = (
    <TouchableOpacity style={[styles.standardCard, !read && styles.standardUnread, compact && styles.compactCard]} onPress={() => handlePress('inbox')} activeOpacity={0.84}>
      {isVideoNotification ? <NotificationVideo uri={mediaUri} style={styles.standardImage} /> : imageUri && !imageFailed ? <Image source={{ uri: imageUri }} onError={() => setImageFailed(true)} style={styles.standardImage} resizeMode="cover" /> : imageFallback}
      <Animated.View style={[styles.standardCopy, { opacity }]}>
        {!compact ? <View style={styles.metaRow}><CategoryIcon size={12} color={category.color} /><Text style={[styles.categoryText, { color: category.color }]}>{cardLanguage === 'fr' ? category.labelFr : category.labelEn}</Text>{!read ? <View style={styles.unreadDot} /> : null}</View> : null}
        <Text style={styles.title} numberOfLines={1}>{displayTitle}</Text>
        <Text style={styles.message} numberOfLines={compact ? 1 : 2}>{displayMessage}</Text>
        {!compact ? <View style={styles.footer}>{senderLine && senderLine.toLowerCase() !== String(displayTitle || '').trim().toLowerCase() ? <Text style={styles.sender} numberOfLines={1}>{senderLine}</Text> : <View />}<Text style={styles.time}>{formatDate(createdAt, t, LOCALE_BY_LANGUAGE[language] || 'en-US')}</Text></View> : null}
        {(notification?.reasonCode || notification?.metadata?.reasonCode) && !compact ? <Text style={styles.reason}>{cardLanguage === 'fr' ? 'Recommandé pour vous' : 'Recommended for you'}</Text> : null}
      </Animated.View>
      {compact ? <Text style={styles.time}>{formatDate(createdAt, t, LOCALE_BY_LANGUAGE[language] || 'en-US')}</Text> : null}
    </TouchableOpacity>
  );

  const announcementCard = (
    <TouchableOpacity style={[styles.announcementCard, !read && styles.announcementUnread, compact && styles.announcementCompactCard]} onPress={() => handlePress('inbox')} activeOpacity={0.88} accessibilityRole="button">
      <View style={styles.announcementEyebrow}><Megaphone size={13} color="#8B2FC9" /><Text style={styles.announcementEyebrowText}>{cardLanguage === 'fr' ? 'ANNONCE GOON' : 'GOON ANNOUNCEMENT'}</Text>{!read ? <View style={styles.unreadDot} /> : null}</View>
      <Text style={styles.announcementTitle}>{displayTitle}</Text>
      {displayMessage ? <Text style={styles.announcementMessage}>{displayMessage}</Text> : null}
      {mediaUri ? (isVideoNotification
        ? <NotificationVideo uri={mediaUri} style={[styles.announcementMedia, compact && styles.announcementCompactMedia]} contentFit="contain" />
        : !imageFailed ? <TouchableOpacity style={[styles.announcementMediaTap, compact && styles.announcementCompactMedia]} onPress={(event) => { event.stopPropagation?.(); setPhotoViewerVisible(true); }} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel={cardLanguage === 'fr' ? 'Afficher l’image en plein écran' : 'View image full screen'}><Image source={{ uri: mediaUri }} onError={() => setImageFailed(true)} style={styles.announcementMediaImage} resizeMode="contain" /></TouchableOpacity> : null) : null}
      <View style={styles.announcementFooter}><Text style={styles.sender} numberOfLines={1}>{senderName}</Text><Text style={styles.time}>{formatDate(createdAt, t, LOCALE_BY_LANGUAGE[language] || 'en-US')}</Text></View>
    </TouchableOpacity>
  );

  const businessEventCard = (
    <View style={[styles.eventCard, !read && styles.eventCardUnread]}>
      <TouchableOpacity onPress={() => handlePress('center')} activeOpacity={0.9} accessibilityRole="button">
        {imageUri && !imageFailed ? <Image source={{ uri: imageUri }} onError={() => setImageFailed(true)} style={styles.eventHero} resizeMode="cover" /> : <View style={[styles.eventHero, styles.eventHeroFallback]}><CalendarDays size={28} color="#D65A32" /></View>}
      </TouchableOpacity>
      <Animated.View style={[styles.eventBody, { opacity }]}>
        <View style={styles.eventCategoryRow}>
          <View style={styles.eventCategory}><CalendarDays size={13} color="#D65A32" /><Text style={styles.eventCategoryText}>{cardLanguage === 'fr' ? 'ÉVÉNEMENT' : 'BUSINESS EVENT'}</Text></View>
          {!read ? <View style={styles.unreadDot} /> : null}
        </View>
        <View style={styles.eventTitleRow}>
          <Text style={styles.eventTitle} numberOfLines={2}>{eventTitle}</Text>
          {eventDate ? <View style={styles.eventDate}><CalendarDays size={12} color="#19171D" /><Text style={styles.eventDateText}>{eventDate}</Text></View> : null}
        </View>
        {eventVenue ? <View style={styles.eventMetaRow}><Text style={styles.eventPin}>⌖</Text><Text style={styles.eventMeta} numberOfLines={1}>{eventVenue}</Text></View> : null}
        <Text style={styles.eventDescription} numberOfLines={2}>{displayMessage}</Text>
        <View style={styles.eventActions}>
          <TouchableOpacity style={styles.eventShareButton} onPress={() => Share.share({ message: [eventTitle, eventVenue, notification?.deepLink].filter(Boolean).join(' · ') })} accessibilityRole="button" accessibilityLabel={cardLanguage === 'fr' ? 'Partager l’événement' : 'Share event'}>
            <Share2 size={17} color="#19171D" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.eventOpenButton} onPress={() => handlePress('center')} accessibilityRole="button">
            <Text style={styles.eventOpenText}>{cardLanguage === 'fr' ? 'Voir l’événement' : 'View event'}</Text><ArrowRight size={16} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
        <View style={styles.footer}><Text style={styles.sender} numberOfLines={1}>{senderName}</Text><Text style={styles.time}>{formatDate(createdAt, t, LOCALE_BY_LANGUAGE[language] || 'en-US')}</Text></View>
      </Animated.View>
    </View>
  );

  const promotionCard = (
    <TouchableOpacity style={[styles.promotionCard, !read && styles.promotionCardUnread]} onPress={() => handlePress('center')} activeOpacity={0.88} accessibilityRole="button">
      <Animated.View style={[styles.promotionCompactBody, { opacity }]}>
        <View style={styles.promotionCompactTop}>
          <View style={styles.promotionCompactIcon}><Tag size={18} color="#8B2FC9" /></View>
          <View style={styles.promotionCompactCopy}>
            <Text style={styles.promotionCompactCode} numberOfLines={1}>{cardLanguage === 'fr' ? 'COUPON' : 'COUPON'}</Text>
            <Text style={styles.promotionCompactTitle} numberOfLines={2}>{promotionTitle}</Text>
          </View>
        </View>

        <View style={styles.promotionCompactDivider}>
          <View style={styles.promotionCutoutLeft} />
          <View style={styles.promotionCutoutRight} />
        </View>

        <View style={styles.promotionCompactDetails}>
          <View style={styles.promotionDetailChip}>
            <Text style={styles.promotionDetailLabel}>{cardLanguage === 'fr' ? 'Utilisations' : 'Uses'}</Text>
            <Text style={styles.promotionDetailValue}>{promotionUses}{promotionMaxUses ? ` / ${promotionMaxUses}` : ''}</Text>
          </View>
        </View>

        <View style={styles.promotionCompactFooter}>
          <View style={styles.promotionStatusWrap}>
            <View style={styles.promotionStatusActive}><Text style={styles.promotionStatusText}>{cardLanguage === 'fr' ? 'Actif' : 'Active'}</Text></View>
            {promotionExpiresAt ? <Text style={styles.promotionDateText}>{cardLanguage === 'fr' ? 'Expire le' : 'Expires'} {promotionExpiresAt}</Text> : null}
          </View>
          <TouchableOpacity style={styles.promotionOpenIcon} onPress={() => handlePress('center')} accessibilityRole="button" accessibilityLabel={cardLanguage === 'fr' ? 'Voir l’offre' : 'View offer'}><ArrowRight size={16} color="#8B2FC9" /></TouchableOpacity>
        </View>
      </Animated.View>
    </TouchableOpacity>
  );

  const productCard = (
    <View style={[styles.typeCard, styles.productCard, !read && styles.typeCardUnread]}>
      <TouchableOpacity style={styles.typeCardImageWrap} onPress={() => handlePress('inbox')} activeOpacity={0.88}>
        {imageUri && !imageFailed ? <Image source={{ uri: imageUri }} onError={() => setImageFailed(true)} style={styles.typeCardImage} resizeMode="cover" /> : <View style={[styles.typeCardImage, styles.typeCardImageFallback]}><Package size={28} color="#426A8A" /></View>}
      </TouchableOpacity>
      <Animated.View style={[styles.typeCardBody, { opacity }]}>
        <View style={styles.typeCardEyebrowRow}><View style={styles.typeCardEyebrow}><Package size={12} color="#426A8A" /><Text style={[styles.typeCardEyebrowText, { color: '#426A8A' }]}>{cardLanguage === 'fr' ? 'PRODUIT' : 'PRODUCT'}</Text></View>{!read ? <View style={styles.unreadDot} /> : null}</View>
        <Text style={styles.typeCardTitle} numberOfLines={2}>{displayTitle}</Text>
        <Text style={styles.typeCardMessage} numberOfLines={2}>{displayMessage}</Text>
        <View style={styles.typeCardActions}><TouchableOpacity style={styles.typeCardShare} onPress={() => Share.share({ message: [displayTitle, displayMessage, notification?.deepLink].filter(Boolean).join(' · ') })} accessibilityRole="button"><Share2 size={17} color="#19171D" /></TouchableOpacity><TouchableOpacity style={[styles.typeCardOpen, { backgroundColor: '#426A8A' }]} onPress={() => handlePress('inbox')}><Text style={styles.typeCardOpenText}>{cardLanguage === 'fr' ? 'Voir le produit' : 'View product'}</Text><ArrowRight size={16} color="#FFFFFF" /></TouchableOpacity></View>
      </Animated.View>
    </View>
  );

  const appointmentCard = (
    <View style={[styles.typeCard, styles.appointmentCard, !read && styles.typeCardUnread]}>
      <View style={styles.appointmentMark}><CalendarDays size={22} color="#6A1FA0" /></View>
      <Animated.View style={[styles.typeCardBody, styles.appointmentBody, { opacity }]}>
        <View style={styles.typeCardEyebrowRow}><View style={styles.typeCardEyebrow}><CalendarDays size={12} color="#6A1FA0" /><Text style={[styles.typeCardEyebrowText, { color: '#6A1FA0' }]}>{cardLanguage === 'fr' ? 'RÉSERVATION' : 'BOOKING'}</Text></View>{!read ? <View style={styles.unreadDot} /> : null}</View>
        <Text style={styles.typeCardTitle} numberOfLines={2}>{displayTitle}</Text>
        <Text style={styles.typeCardMessage} numberOfLines={3}>{displayMessage}</Text>
        <TouchableOpacity style={[styles.typeCardOpen, styles.appointmentOpen]} onPress={() => handlePress('inbox')}><Text style={styles.typeCardOpenText}>{cardLanguage === 'fr' ? 'Voir le rendez-vous' : 'View booking'}</Text><ArrowRight size={16} color="#FFFFFF" /></TouchableOpacity>
      </Animated.View>
    </View>
  );

  const orderCard = (
    <View style={[styles.typeCard, styles.orderCard, !read && styles.typeCardUnread]}>
      <View style={styles.appointmentMark}><ShoppingBag size={22} color="#426A8A" /></View>
      <Animated.View style={[styles.typeCardBody, styles.appointmentBody, { opacity }]}>
        <View style={styles.typeCardEyebrowRow}><View style={styles.typeCardEyebrow}><ShoppingBag size={12} color="#426A8A" /><Text style={[styles.typeCardEyebrowText, { color: '#426A8A' }]}>{cardLanguage === 'fr' ? 'COMMANDE' : 'ORDER'}</Text></View>{!read ? <View style={styles.unreadDot} /> : null}</View>
        <Text style={styles.typeCardTitle} numberOfLines={2}>{displayTitle}</Text>
        <Text style={styles.typeCardMessage} numberOfLines={3}>{displayMessage}</Text>
        <TouchableOpacity style={[styles.typeCardOpen, styles.orderOpen]} onPress={() => handlePress('inbox')}><Text style={styles.typeCardOpenText}>{cardLanguage === 'fr' ? 'Voir la commande' : 'View order'}</Text><ArrowRight size={16} color="#FFFFFF" /></TouchableOpacity>
      </Animated.View>
    </View>
  );

  const card = isAdminAnnouncement
    ? announcementCard
    : isPromotion
    ? promotionCard
    : isBusinessEvent
      ? businessEventCard
      : isProduct
        ? productCard
        : isAppointment
          ? appointmentCard
          : isOrder
            ? orderCard
            : standardCard;
  if (compact) return card;
  if (compact) return <>{card}<FullScreenPhoto visible={photoViewerVisible} uri={mediaUri} isFrench={cardLanguage === 'fr'} onClose={() => setPhotoViewerVisible(false)} /></>;

  return (
    <>
      <Swipeable
        key={notificationId}
        ref={swipeableRef}
        overshootLeft={false}
        overshootRight={false}
        renderLeftActions={(progress) => (
          <TouchableOpacity style={styles.archiveButton} onPress={() => { swipeableRef.current?.close(); dismissNotification(notificationId); }} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel={cardLanguage === 'fr' ? 'Archiver' : 'Archive'}>
            <Animated.View style={[styles.archiveIconWrap, { opacity: progress }]}><Archive size={18} color="#AD4932" /></Animated.View>
            <Animated.Text style={[styles.archiveText, { opacity: progress }]}>{cardLanguage === 'fr' ? 'Archiver' : 'Archive'}</Animated.Text>
          </TouchableOpacity>
        )}
        renderRightActions={(progress) => (
          <TouchableOpacity style={styles.markAsReadButton} onPress={() => { swipeableRef.current?.close(); markAsRead(notificationId); }} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel={cardLanguage === 'fr' ? 'Marquer comme lu' : 'Mark as read'}>
            <Animated.View style={[styles.markAsReadIconWrap, { opacity: progress }]}><Check size={18} color="#8B2FC9" /></Animated.View>
            <Animated.Text style={[styles.markAsReadText, { opacity: progress }]}>{cardLanguage === 'fr' ? 'Marquer comme lu' : 'Mark as read'}</Animated.Text>
          </TouchableOpacity>
        )}
        onSwipeableOpen={() => { }}
        onSwipeableClose={() => { }}
        containerStyle={[styles.swipeableContainer, compact && styles.compactSwipeable]}
      >
        {card}
      </Swipeable>
      <FullScreenPhoto visible={photoViewerVisible} uri={mediaUri} isFrench={cardLanguage === 'fr'} onClose={() => setPhotoViewerVisible(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  swipeableContainer: {
    overflow: 'hidden',
  },
  compactSwipeable: {
    borderRadius: 12,
    marginBottom: 8,
  },
  standardCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#EBDFF7',
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 14,
    marginBottom: 10,
    overflow: 'hidden',
  },
  standardUnread: {
    backgroundColor: '#FAF5FE',
    borderColor: '#D9C0F0',
  },
  announcementCard: {
    overflow: 'hidden',
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#DCE8E2',
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  announcementUnread: { borderColor: '#8FC5AE', backgroundColor: '#F7FBF9' },
  announcementEyebrow: { minHeight: 24, flexDirection: 'row', alignItems: 'center', gap: 6 },
  announcementEyebrowText: { color: '#8B2FC9', fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  announcementTitle: { color: '#19171D', fontSize: 16, lineHeight: 21, fontWeight: '800', marginTop: 7 },
  announcementMessage: { color: '#4F5D56', fontSize: 13, lineHeight: 19, marginTop: 5 },
  announcementMedia: { width: '100%', aspectRatio: 1.25, marginTop: 10, borderRadius: 8, backgroundColor: '#F1F4F2' },
    announcementMediaTap: { width: '100%', aspectRatio: 1.25, marginTop: 10, overflow: 'hidden', borderRadius: 8, backgroundColor: '#F1F4F2' },
    announcementMediaImage: { width: '100%', height: '100%' },
  announcementFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 10 },
  announcementCompactCard: { padding: 9 },
  announcementCompactMedia: { width: 58, height: 58, flex: 0, aspectRatio: 1, marginTop: 7 },
  compactCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  standardImage: {
    width: 42,
    height: 42,
    borderRadius: 21,
    marginRight: 12,
  },
  videoFallback: {
    backgroundColor: '#19151D',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  imageFallback: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  standardCopy: {
    flex: 1,
    minWidth: 0,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  categoryText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    marginLeft: 4,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FF3D00',
    position: 'absolute',
    top: 0,
    right: 0,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    color: '#19171D',
    marginBottom: 3,
  },
  message: {
    fontSize: 13,
    lineHeight: 19,
    color: '#68636F',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  sender: {
    flexShrink: 1,
    fontSize: 12,
    lineHeight: 16,
    color: '#68636F',
  },
  time: {
    fontSize: 12,
    lineHeight: 16,
    color: '#999999',
  },
  reason: {
    fontSize: 12,
    lineHeight: 16,
    color: '#FF3D00',
    marginTop: 4,
  },
  eventCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#EBDFF7',
    marginBottom: 10,
    overflow: 'hidden',
  },
  eventCardUnread: {
    backgroundColor: '#F9FCFA',
    borderColor: '#D9C0F0',
  },
  eventHero: {
    width: '100%',
    height: 120,
  },
  eventHeroFallback: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F0F0F0',
  },
  eventBody: {
    padding: 14,
  },
  eventCategoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  eventCategory: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FBF0EB',
    borderRadius: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginRight: 8,
  },
  eventCategoryText: {
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '700',
    color: '#A7472D',
    marginLeft: 4,
  },
  eventTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  eventTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    color: '#19171D',
    flex: 1,
  },
  eventDate: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  eventDateText: {
    fontSize: 12,
    lineHeight: 16,
    color: '#68636F',
    marginLeft: 4,
  },
  eventMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  eventPin: {
    fontSize: 12,
    lineHeight: 16,
    color: '#FF3D00',
    marginRight: 4,
  },
  eventMeta: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 19,
    color: '#68636F',
  },
  eventDescription: {
    fontSize: 13,
    lineHeight: 19,
    color: '#68636F',
    marginBottom: 12,
  },
  eventActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  eventShareButton: {
    width: 38,
    height: 38,
    backgroundColor: '#EDF2EF',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eventOpenButton: {
    backgroundColor: '#B84D30',
    borderRadius: 8,
    minHeight: 38,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  eventOpenText: {
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '700',
    color: '#FFFFFF',
    marginRight: 4,
  },
  promotionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#AEBFB4',
    marginBottom: 10,
    overflow: 'hidden',
  },
  promotionCardUnread: {
    backgroundColor: '#FFFFFF',
    borderColor: '#4C8A69',
  },
  promotionCompactBody: {
    padding: 14,
  },
  promotionCompactTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  promotionCompactIcon: {
    backgroundColor: '#E7F2EC',
    borderRadius: 20,
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promotionCompactCopy: {
    flex: 1,
    marginLeft: 8,
  },
  promotionCompactCode: {
    fontSize: 12,
    lineHeight: 16,
    color: '#125C43',
    fontWeight: '800',
    marginBottom: 2,
  },
  promotionCompactTitle: {
    fontSize: 16,
    lineHeight: 21,
    color: '#17211B',
    fontWeight: '800',
  },
  discountBadge: {
    backgroundColor: '#F47732',
    borderRadius: 12,
    paddingVertical: 4,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  discountBadgeValue: {
    fontSize: 14,
    lineHeight: 20,
    color: '#FFFFFF',
    marginRight: 4,
  },
  discountBadgeCurrency: {
    fontSize: 14,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  promotionCompactDivider: {
    height: 1,
    backgroundColor: '#D5DED8',
    marginVertical: 8,
  },
  promotionCompactDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  promotionDetailChip: {
    backgroundColor: '#EAF3ED',
    borderWidth: 1,
    borderColor: '#B8D0C0',
    borderRadius: 16,
    paddingVertical: 4,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 8,
  },
  promotionDetailLabel: {
    fontSize: 12,
    lineHeight: 16,
    color: '#3F4A43',
    fontWeight: '600',
    marginRight: 4,
  },
  promotionDetailValue: {
    fontSize: 12,
    lineHeight: 16,
    color: '#17211B',
    fontWeight: '800',
  },
  promotionCompactFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  promotionStatusWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  promotionStatusActive: {
    backgroundColor: '#DCEFE2',
    borderWidth: 1,
    borderColor: '#A8CDB5',
    borderRadius: 16,
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginRight: 8,
  },
  promotionStatusText: {
    fontSize: 12,
    lineHeight: 16,
    color: '#14532D',
    fontWeight: '800',
  },
  promotionDateText: {
    fontSize: 12,
    lineHeight: 16,
    color: '#59655D',
  },
  promotionOpenIcon: {
    backgroundColor: '#E5EFE8',
    borderRadius: 16,
    padding: 8,
  },
  typeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#EBDFF7',
    marginBottom: 10,
    overflow: 'hidden',
  },
  typeCardUnread: {
    backgroundColor: '#FAF5FE',
    borderColor: '#D9C0F0',
  },
  typeCardImageWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    overflow: 'hidden',
    marginRight: 12,
  },
  typeCardImage: {
    width: '100%',
    height: '100%',
    borderRadius: 32,
  },
  typeCardImageFallback: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F0F0F0',
  },
  typeCardBody: {
    padding: 12,
  },
  typeCardEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  typeCardEyebrow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0F0F0',
    borderRadius: 16,
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginRight: 8,
  },
  typeCardEyebrowText: {
    fontSize: 12,
    lineHeight: 16,
    marginLeft: 4,
  },
  typeCardTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    color: '#19171D',
    marginBottom: 4,
  },
  typeCardMessage: {
    fontSize: 13,
    lineHeight: 19,
    color: '#68636F',
    marginBottom: 10,
  },
  typeCardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  typeCardShare: {
    backgroundColor: '#F0F0F0',
    borderRadius: 16,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  typeCardOpen: {
    backgroundColor: '#426A8A',
    borderRadius: 8,
    minHeight: 36,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
  typeCardOpenText: {
    fontSize: 14,
    lineHeight: 20,
    color: '#FFFFFF',
    marginRight: 4,
  },
  appointmentCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 14,
  },
  appointmentCardUnread: {
    backgroundColor: '#F9F9F9',
  },
  appointmentMark: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#F0EDF8',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  appointmentBody: {
    flex: 1,
    minWidth: 0,
    padding: 0,
  },
  orderCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 14,
  },
  orderCardUnread: {
    backgroundColor: '#F9F9F9',
  },
  orderOpen: {
    backgroundColor: '#426A8A',
  },
  orderOpenText: {
    fontSize: 14,
    lineHeight: 20,
    color: '#FFFFFF',
    marginRight: 4,
  },
  archiveButton: {
    width: 96,
    backgroundColor: '#AD4932',
    borderRadius: 8,
    marginRight: 8,
    marginBottom: 10,
    paddingVertical: 8,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  archiveIconWrap: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
  },
  archiveText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    textAlign: 'center',
    color: '#FFFFFF',
  },
  markAsReadButton: {
    width: 96,
    backgroundColor: '#8B2FC9',
    borderRadius: 8,
    marginLeft: 8,
    marginBottom: 10,
    paddingVertical: 8,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markAsReadIconWrap: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
  },
  markAsReadText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    textAlign: 'center',
    color: '#FFFFFF',
  },
});