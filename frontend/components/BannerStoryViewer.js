import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, Easing, Image, Modal, PanResponder, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as Device from 'expo-device';
import { ArrowRight, Pencil, Trash2, Volume2, VolumeX, X } from 'lucide-react-native';
import BannerScrim from './BannerScrim';
import { getCachedBannerMediaUri, videoPosterUrl } from '../utils/bannerMediaCache';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';

const STORY_DURATION_MS = 6000;
// A video banner can last up to 15 s, so it gets the full time to play.
const STORY_VIDEO_DURATION_MS = 15000;

/**
 * Full-screen banner viewer, like the stories of Instagram or Facebook.
 * Tap the right side to go forward, the left side to go back. Swipe down to close.
 */
export default function BannerStoryViewer({
  visible,
  banners = [],
  startIndex = 0,
  onClose,
  onOpenDetails,
  renderVideo,
  language = 'en',
  ctaLabel = 'Discover',
  canManageBanner,
  onEditBanner,
  onDeleteBanner,
  editLabel = 'Edit',
  deleteLabel = 'Delete',
}) {
  const isFrench = language === 'fr';
  const list = useMemo(() => (Array.isArray(banners) ? banners.filter(Boolean) : []), [banners]);
  const lastIndex = Math.max(list.length - 1, 0);
  const [index, setIndex] = useState(startIndex);
  const [paused, setPaused] = useState(false);
  // Ads start muted, like every social feed. The viewer turns the sound on when they want it.
  const [soundOn, setSoundOn] = useState(false);
  // The iOS Simulator can freeze inside its audio queue when a video plays sound.
  // On the simulator the story stays silent, so the app cannot hang there.
  const audioAllowed = Device.isDevice !== false;
  const muteVideo = !soundOn || !audioAllowed;
  const progress = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  const indexRef = useRef(index);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!visible) return;
    setIndex(Math.min(Math.max(0, Number(startIndex) || 0), lastIndex));
    setPaused(false);
    setSoundOn(false);
  }, [visible, startIndex, lastIndex]);

  const close = useCallback(() => {
    setPaused(true);
    setSoundOn(false);
    onCloseRef.current?.();
  }, []);

  const goNext = useCallback(() => {
    if (indexRef.current >= lastIndex) {
      onCloseRef.current?.();
      return;
    }
    indexRef.current += 1;
    setIndex(indexRef.current);
  }, [lastIndex]);

  const goPrev = useCallback(() => {
    if (indexRef.current <= 0) return;
    indexRef.current -= 1;
    setIndex(indexRef.current);
  }, []);

  useEffect(() => {
    indexRef.current = index;
  }, [index]);

  const isVideoItem = list[index]?.mediaType === 'video';

  useEffect(() => {
    if (!visible || !list.length) return undefined;
    progress.setValue(0);
    if (paused) return undefined;
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: isVideoItem ? STORY_VIDEO_DURATION_MS : STORY_DURATION_MS,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    animation.start(({ finished }) => {
      if (finished) goNext();
    });
    return () => animation.stop();
  }, [visible, index, paused, list.length, progress, goNext, isVideoItem]);

  const swipeClose = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => gesture.dy > 16 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
    onPanResponderRelease: (_event, gesture) => {
      if (gesture.dy > 80) close();
    },
  }), [close]);

  const item = list[index] || null;
  const rawMediaUrl = String(item?.mediaUrl || '').trim();
  const cachedMediaUri = getCachedBannerMediaUri(rawMediaUrl);
  const mediaUrl = cachedMediaUri || resolveAvatarUri(rawMediaUrl, API_URL);
  const hasSafeUrl = /^https?:\/\//i.test(mediaUrl) || /^file:\/\//i.test(mediaUrl);
  const showImage = hasSafeUrl && item?.mediaType === 'image';
  const showVideo = hasSafeUrl && item?.mediaType === 'video' && typeof renderVideo === 'function';
  const bgColor = '#07050B';
  // Blurred copy of the same media fills the screen, so nothing is cropped away.
  const posterUrl = showVideo ? videoPosterUrl(rawMediaUrl) : '';
  const backdropUri = showImage
    ? mediaUrl
    : showVideo
      ? (getCachedBannerMediaUri(posterUrl) || resolveAvatarUri(posterUrl, API_URL))
      : '';
  const title = String(item?.title || '').trim();
  const subtitle = String(item?.subtitle || '').trim();
  const price = String(item?.price || '').trim();

  return (
    <Modal visible={!!visible} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      {/* A modal lives in its own window: without a local provider the top inset is 0
          and the bars sit under the clock. */}
      <SafeAreaProvider>
      <View style={[styles.root, { backgroundColor: bgColor }]} {...swipeClose.panHandlers}>
        {backdropUri ? (
          <>
            <Image source={{ uri: backdropUri }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={26} />
            <View pointerEvents="none" style={styles.backdropVeil} />
          </>
        ) : null}
        {showImage ? (
          <Image source={{ uri: mediaUrl }} style={StyleSheet.absoluteFill} resizeMode="contain" />
        ) : null}
        {showVideo ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {renderVideo({
              uri: mediaUrl,
              style: StyleSheet.absoluteFill,
              contentFit: 'contain',
              looping: true,
              autoPlay: true,
              muted: muteVideo,
              startAtBeginning: false,
              nativeControls: false,
            })}
          </View>
        ) : null}
        <BannerScrim height={150} variant="top" intensity={0.5} id="story-top" />
        <BannerScrim height={230} intensity={0.66} id="story-bottom" />

        <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']} pointerEvents="box-none">
          <View style={styles.bars}>
            {list.map((banner, barIndex) => (
              <View key={String(banner?._id || banner?.id || barIndex)} style={styles.barTrack}>
                {barIndex < index ? <View style={styles.barDone} /> : null}
                {barIndex === index ? (
                  <Animated.View
                    style={[styles.barActive, {
                      width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
                    }]}
                  />
                ) : null}
              </View>
            ))}
          </View>

          <View style={styles.topRow}>
            <View style={styles.adChip}>
              <View style={styles.adDot} />
              <Text style={styles.adText}>{isFrench ? 'Publicité' : 'Advertisement'}</Text>
            </View>
            <View style={styles.topActions}>
              {showVideo && audioAllowed ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={soundOn ? (isFrench ? 'Couper le son' : 'Mute') : (isFrench ? 'Activer le son' : 'Turn sound on')}
                  onPress={() => setSoundOn((value) => !value)}
                  style={[styles.ownerBtn, soundOn && styles.soundBtnOn]}
                  hitSlop={8}
                >
                  {soundOn ? <Volume2 size={16} color="#FFFFFF" /> : <VolumeX size={16} color="#FFFFFF" />}
                </Pressable>
              ) : null}
              {canManageBanner?.(item) ? (
                <>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={editLabel}
                    onPress={() => onEditBanner?.(item)}
                    style={styles.ownerBtn}
                    hitSlop={8}
                  >
                    <Pencil size={16} color="#FFFFFF" />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={deleteLabel}
                    onPress={() => onDeleteBanner?.(item)}
                    style={[styles.ownerBtn, styles.ownerBtnDanger]}
                    hitSlop={8}
                  >
                    <Trash2 size={16} color="#FFD9D9" />
                  </Pressable>
                </>
              ) : null}
              <Pressable accessibilityRole="button" accessibilityLabel={isFrench ? 'Fermer' : 'Close'} onPress={close} style={styles.closeBtn} hitSlop={10}>
                <X size={20} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>

          <View style={styles.tapRow}>
            <Pressable
              style={styles.tapZone}
              onPress={goPrev}
              onLongPress={() => setPaused(true)}
              onPressOut={() => setPaused(false)}
              delayLongPress={220}
              accessibilityRole="button"
              accessibilityLabel={isFrench ? 'Bannière précédente' : 'Previous banner'}
            />
            <Pressable
              style={styles.tapZone}
              onPress={goNext}
              onLongPress={() => setPaused(true)}
              onPressOut={() => setPaused(false)}
              delayLongPress={220}
              accessibilityRole="button"
              accessibilityLabel={isFrench ? 'Bannière suivante' : 'Next banner'}
            />
          </View>

          <View style={styles.bottom} pointerEvents="box-none">
            {title ? <Text style={styles.title} numberOfLines={2}>{title}</Text> : null}
            {subtitle ? <Text style={styles.subtitle} numberOfLines={2}>{subtitle}</Text> : null}
            <View style={styles.bottomRow}>
              {price ? <View style={styles.priceChip}><Text style={styles.priceText}>{price}</Text></View> : null}
              <Pressable
                style={styles.cta}
                onPress={() => onOpenDetails?.(item)}
                accessibilityRole="button"
                accessibilityLabel={item?.ctaLabel || ctaLabel}
              >
                <Text style={styles.ctaText} numberOfLines={1}>{item?.ctaLabel || ctaLabel}</Text>
                <ArrowRight size={15} color="#FFFFFF" strokeWidth={2.4} />
              </Pressable>
            </View>
          </View>
        </SafeAreaView>
      </View>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  backdropVeil: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(5,3,9,0.5)' },
  safe: { flex: 1, justifyContent: 'space-between' },
  bars: { flexDirection: 'row', gap: 4, paddingHorizontal: 12, paddingTop: 8 },
  barTrack: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.32)', overflow: 'hidden' },
  barDone: { ...StyleSheet.absoluteFillObject, backgroundColor: '#FFFFFF' },
  barActive: { height: 3, borderRadius: 2, backgroundColor: '#FFFFFF' },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingTop: 12 },
  adChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.42)' },
  adDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#C084FC' },
  adText: { color: 'rgba(255,255,255,0.86)', fontSize: 11, fontWeight: '700' },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  closeBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.42)' },
  ownerBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.42)' },
  ownerBtnDanger: { backgroundColor: 'rgba(214,69,69,0.42)' },
  soundBtnOn: { backgroundColor: 'rgba(139,47,201,0.85)' },
  tapRow: { flex: 1, flexDirection: 'row' },
  tapZone: { flex: 1 },
  bottom: { paddingHorizontal: 16, paddingBottom: 18, gap: 6 },
  title: { color: '#FFFFFF', fontSize: 20, lineHeight: 25, fontWeight: '900' },
  subtitle: { color: 'rgba(255,255,255,0.86)', fontSize: 13, lineHeight: 18 },
  bottomRow: { marginTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  priceChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.16)' },
  priceText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, backgroundColor: '#8B2FC9' },
  ctaText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
});
