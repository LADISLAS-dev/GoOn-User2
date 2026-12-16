import React, { useEffect, useState } from 'react';
import { Alert, Image, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ArrowUpRight, Expand, ImageOff, RefreshCw, X } from 'lucide-react-native';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';
import { getCachedBannerMediaUri } from '../utils/bannerMediaCache';

export default function BannerDetailsContent({ banner, language = 'en', onClose, onOpenImage, renderVideo }) {
  const isFrench = language === 'fr';
  const copy = isFrench
    ? { ad: 'Publicité', close: 'Fermer', about: 'À propos', visit: 'Visiter le site', expand: 'Agrandir le visuel', unavailable: 'Visuel indisponible', retry: 'Réessayer', linkError: 'Impossible d’ouvrir ce lien.' }
    : { ad: 'Advertisement', close: 'Close', about: 'About', visit: 'Visit website', expand: 'Expand image', unavailable: 'Image unavailable', retry: 'Retry', linkError: 'Unable to open this link.' };
  const rawMediaUrl = String(banner?.mediaUrl || '').trim();
  const mediaUrl = getCachedBannerMediaUri(rawMediaUrl) || resolveAvatarUri(rawMediaUrl, API_URL);
  const [imageFailed, setImageFailed] = useState(false);
  const [imageRatio, setImageRatio] = useState(16 / 10);
  const [imageAttempt, setImageAttempt] = useState(0);

  useEffect(() => {
    setImageFailed(false);
    setImageRatio(16 / 10);
    setImageAttempt(0);
  }, [mediaUrl]);

  let externalUrl = '';
  let domain = '';
  try {
    const parsed = new URL(String(banner?.ctaUrl || '').trim());
    if (['http:', 'https:'].includes(parsed.protocol)) {
      externalUrl = parsed.href;
      domain = parsed.hostname.replace(/^www\./, '');
    }
  } catch (_) {}

  const createdAt = banner?.createdAt ? new Date(banner.createdAt) : null;
  const dateLabel = createdAt && Number.isFinite(createdAt.getTime())
    ? createdAt.toLocaleDateString(language, { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
  const ownerName = String(banner?.ownerId?.name || '').trim();
  const hasMedia = /^https?:\/\//i.test(mediaUrl) || /^file:\/\//i.test(mediaUrl);

  if (!banner) return null;

  return (
    <View style={styles.root}>
      <View style={styles.handle} />
      <View style={styles.header}>
        <View style={styles.adLabel}><View style={styles.adDot} /><Text style={styles.adLabelText}>{copy.ad}</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel={copy.close} onPress={onClose} style={styles.iconButton}>
          <X size={20} color="#24212B" />
        </Pressable>
      </View>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={styles.intro}>
          <Text style={styles.title}>{banner.title || copy.ad}</Text>
          {!!banner.subtitle && <Text style={styles.subtitle}>{banner.subtitle}</Text>}
          {!!String(banner.price || '').trim() && <View style={styles.priceTag}><Text style={styles.price}>{banner.price}</Text></View>}
        </View>

        {hasMedia && banner.mediaType === 'image' && (
          imageFailed ? <View style={[styles.mediaFallback, { aspectRatio: imageRatio }]}>
            <ImageOff size={28} color="#77717E" />
            <Text style={styles.unavailable}>{copy.unavailable}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={copy.retry} style={styles.retryButton} onPress={() => { setImageFailed(false); setImageAttempt((attempt) => attempt + 1); }}>
              <RefreshCw size={16} color="#5D247E" /><Text style={styles.retryText}>{copy.retry}</Text>
            </Pressable>
          </View> : <Pressable accessibilityRole="button" accessibilityLabel={copy.expand} onPress={() => onOpenImage?.(mediaUrl)} style={[styles.imageWrap, { aspectRatio: imageRatio }]}>
            <Image key={`${mediaUrl}:${imageAttempt}`} source={{ uri: mediaUrl }} style={styles.image} resizeMode="contain" onError={() => setImageFailed(true)} onLoad={(event) => {
              const { width, height } = event.nativeEvent?.source || {};
              if (width > 0 && height > 0) setImageRatio(Math.max(0.5, Math.min(3, width / height)));
            }} />
            <View pointerEvents="none" style={styles.expandBadge}><Expand size={18} color="#24212B" /></View>
          </Pressable>
        )}
        {hasMedia && banner.mediaType === 'video' && <View style={styles.videoWrap}>
          {renderVideo?.({ uri: mediaUrl, style: styles.video, contentFit: 'contain', looping: true, autoPlay: true, muted: true, startAtBeginning: true, nativeControls: true })}
        </View>}

        {(ownerName || dateLabel) && <View style={styles.publisher}>
          {!!ownerName && <View style={styles.publisherAvatar}><Text style={styles.publisherInitial}>{ownerName.charAt(0).toUpperCase()}</Text></View>}
          <View style={styles.publisherCopy}>
            {!!ownerName && <Text style={styles.publisherName}>{ownerName}</Text>}
            {!!dateLabel && <Text style={styles.date}>{dateLabel}</Text>}
          </View>
        </View>}
        {!!String(banner.description || '').trim() && <View style={styles.descriptionSection}>
          <Text style={styles.sectionTitle}>{copy.about}</Text>
          <Text style={styles.description} selectable>{banner.description}</Text>
        </View>}
      </ScrollView>

      {!!externalUrl && <View style={styles.footer}>
        <Pressable accessibilityRole="link" accessibilityLabel={`${banner.ctaLabel || copy.visit}, ${domain}`} style={styles.websiteButton} onPress={() => Linking.openURL(externalUrl).catch(() => Alert.alert(copy.linkError))}>
          <View style={styles.websiteCopy}><Text style={styles.websiteLabel} numberOfLines={2}>{banner.ctaLabel || copy.visit}</Text><Text style={styles.websiteDomain} numberOfLines={1}>{domain}</Text></View>
          <ArrowUpRight size={22} color="#FFFFFF" />
        </Pressable>
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#DDD9E1', alignSelf: 'center', marginTop: 10 },
  header: { height: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
  adLabel: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  adDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#8B2FC9' },
  adLabelText: { color: '#77717E', fontSize: 12, fontWeight: '600' },
  iconButton: { width: 44, height: 44, borderRadius: 8, backgroundColor: '#F4F2F6', alignItems: 'center', justifyContent: 'center' },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 28, gap: 20, width: '100%', maxWidth: 620, alignSelf: 'center' },
  intro: { alignItems: 'flex-start', gap: 8 },
  title: { color: '#24212B', fontSize: 26, lineHeight: 32, fontWeight: '800', width: '100%' },
  subtitle: { color: '#67616E', fontSize: 15, lineHeight: 22, width: '100%' },
  priceTag: { marginTop: 4, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6, backgroundColor: '#EDF5F0', maxWidth: '100%' },
  price: { color: '#215D41', fontSize: 19, lineHeight: 24, fontWeight: '800' },
  imageWrap: { width: '100%', overflow: 'hidden', borderRadius: 8, backgroundColor: '#F4F2F6' },
  image: { width: '100%', height: '100%' },
  expandBadge: { position: 'absolute', bottom: 10, right: 10, width: 36, height: 36, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.94)', justifyContent: 'center', alignItems: 'center' },
  mediaFallback: { width: '100%', borderRadius: 8, backgroundColor: '#F4F2F6', justifyContent: 'center', alignItems: 'center', gap: 12 },
  unavailable: { color: '#77717E', fontSize: 14 },
  retryButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16 },
  retryText: { color: '#5D247E', fontSize: 14, fontWeight: '700' },
  videoWrap: { width: '100%', aspectRatio: 16 / 9, overflow: 'hidden', borderRadius: 8, backgroundColor: '#19151D' },
  video: { width: '100%', height: '100%' },
  publisher: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  publisherAvatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#F0EDF3', alignItems: 'center', justifyContent: 'center' },
  publisherInitial: { color: '#696070', fontSize: 13, fontWeight: '700' },
  publisherCopy: { flex: 1, gap: 3 },
  publisherName: { color: '#45404B', fontSize: 13, fontWeight: '700' },
  date: { color: '#89828F', fontSize: 12 },
  descriptionSection: { borderTopWidth: 1, borderTopColor: '#EEEBF1', paddingTop: 20, gap: 8 },
  sectionTitle: { color: '#24212B', fontSize: 16, fontWeight: '700' },
  description: { color: '#67616E', fontSize: 15, lineHeight: 24 },
  footer: { borderTopWidth: 1, borderTopColor: '#EEEBF1', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12 },
  websiteButton: { minHeight: 58, width: '100%', maxWidth: 580, alignSelf: 'center', borderRadius: 8, backgroundColor: '#8B2FC9', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 10, gap: 12 },
  websiteCopy: { flex: 1, gap: 3 },
  websiteLabel: { color: '#FFFFFF', fontSize: 15, fontWeight: '700', lineHeight: 20 },
  websiteDomain: { color: 'rgba(255,255,255,0.75)', fontSize: 12 },
});