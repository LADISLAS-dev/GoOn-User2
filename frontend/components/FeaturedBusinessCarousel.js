import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, ScrollView, StyleSheet, View } from 'react-native';
import Reanimated, { cancelAnimation, useAnimatedStyle, useFrameCallback, useSharedValue, withDecay } from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useFocusEffect } from '@react-navigation/native';
import FeaturedBusinessAvatar from './FeaturedBusinessAvatar';

const SLOT_WIDTH = 88;
const SPEED = 64;
const LOOP_COPIES = 3;

export function createFeaturedLoop(items, viewportWidth) {
  if (items.length < 2 || viewportWidth <= 0) return { periodWidth: 0, data: items.map((item, index) => ({ item, index, key: String(item.id), hidden: false })) };
  const repetitions = Math.max(1, Math.ceil((viewportWidth + 32) / (items.length * SLOT_WIDTH)));
  const periodCount = repetitions * items.length;
  return {
    periodWidth: periodCount * SLOT_WIDTH,
    data: Array.from({ length: periodCount * LOOP_COPIES }, (_unused, position) => {
      const cycle = Math.floor(position / periodCount);
      const withinPeriod = position % periodCount;
      const index = withinPeriod % items.length;
      return { item: items[index], index, key: `${cycle}:${withinPeriod}:${items[index].id}`, hidden: cycle !== 1 || withinPeriod >= items.length };
    }),
  };
}

export function centerFeaturedOffset(offset, periodWidth) {
  if (!Number.isFinite(offset) || periodWidth <= 0) return 0;
  return periodWidth + ((offset % periodWidth) + periodWidth) % periodWidth;
}

export default function FeaturedBusinessCarousel({ items, onOpenCompany, reduceMotion = true, screenReaderEnabled = false }) {
  const scroll = useRef(null);
  const nativeOffset = useSharedValue(0);
  const nativeDragStart = useSharedValue(0);
  const nativeActive = useSharedValue(false);
  const nativeReady = useSharedValue(false);
  const nativePaused = useSharedValue(false);
  const nativeDragging = useSharedValue(false);
  const nativeResumeAt = useSharedValue(0);
  const nativeTouching = useSharedValue(false);
  const nativeSession = useSharedValue(0);
  const nativeGestureSession = useSharedValue(-1);
  const nativeDidDrag = useSharedValue(false);
  const isNative = Platform.OS !== 'web';
  const offset = useRef(0);
  const dragging = useRef(false);
  const pauses = useRef(new Set());
  const resumeAt = useRef(0);
  const initialized = useRef(false);
  const manualScrollUntil = useRef(0);
  const contentWidth = useRef(0);
  const recenterFrame = useRef(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const looping = !reduceMotion && !screenReaderEnabled && items.length > 1 && viewportWidth > 0;
  const loop = useMemo(() => createFeaturedLoop(items, looping ? viewportWidth : 0), [items, looping, viewportWidth]);
  const periodWidth = loop.periodWidth;
  const signature = items.map((item) => item.id).join(':');

  useFrameCallback((frame) => {
    'worklet';
    if (!isNative || !looping || !nativeActive.value || !nativeReady.value || nativePaused.value || nativeTouching.value || nativeDragging.value || Date.now() < nativeResumeAt.value) return;
    const elapsed = frame.timeSincePreviousFrame;
    if (elapsed === null || elapsed > 100) return;
    const period = periodWidth;
    nativeOffset.value = period + ((nativeOffset.value + SPEED * elapsed / 1000) % period + period) % period;
  });

  const nativeTrackStyle = useAnimatedStyle(() => ({
    opacity: nativeReady.value ? 1 : 0,
    transform: [{ translateX: -nativeOffset.value }],
  }));

  const pan = Gesture.Pan()
    .enabled(isNative && looping)
    .activeOffsetX([-8, 8])
    .failOffsetY([-12, 12])
    .onTouchesDown(() => {
      if (!nativeActive.value || !nativeReady.value) return;
      nativeGestureSession.value = nativeSession.value;
      nativeDidDrag.value = false;
      cancelAnimation(nativeOffset);
      nativeDragging.value = false;
      nativeTouching.value = true;
    })
    .onTouchesUp(() => {
      if (!nativeActive.value || nativeGestureSession.value !== nativeSession.value) return;
      nativeTouching.value = false;
      nativeResumeAt.value = Date.now() + 500;
    })
    .onTouchesCancelled(() => {
      if (!nativeActive.value || nativeGestureSession.value !== nativeSession.value) return;
      nativeTouching.value = false;
      nativeResumeAt.value = Date.now() + 500;
    })
    .onStart(() => {
      if (!nativeActive.value || !nativeReady.value || nativeGestureSession.value !== nativeSession.value) return;
      nativeDidDrag.value = true;
      nativeDragging.value = true;
      nativeDragStart.value = nativeOffset.value;
    })
    .onUpdate((event) => {
      if (!nativeActive.value || !nativeReady.value || nativeGestureSession.value !== nativeSession.value) return;
      const position = nativeDragStart.value - event.translationX;
      nativeOffset.value = periodWidth + ((position % periodWidth) + periodWidth) % periodWidth;
    })
    .onEnd((event) => {
      if (!nativeActive.value || !nativeReady.value || nativeGestureSession.value !== nativeSession.value) return;
      const session = nativeSession.value;
      nativeOffset.value = withDecay({
        velocity: -event.velocityX,
        deceleration: 0.99,
        clamp: [32, periodWidth * 2],
      }, (finished) => {
        if (!finished || !nativeActive.value || session !== nativeSession.value) return;
        nativeDragging.value = false;
        nativeResumeAt.value = Date.now() + 500;
      });
    })
    .onFinalize((_event, success) => {
      if (!nativeActive.value || nativeGestureSession.value !== nativeSession.value) return;
      nativeTouching.value = false;
      if (!success) {
        nativeDragging.value = false;
        nativeResumeAt.value = Date.now() + 500;
      }
    });

  const moveTo = useCallback((position) => {
    offset.current = position;
    if (isNative && looping) {
      nativeOffset.value = position;
    } else scroll.current?.scrollTo({ x: position, animated: false });
  }, [isNative, looping, nativeOffset]);

  useEffect(() => {
    initialized.current = false;
    nativeReady.value = false;
    nativeSession.value += 1;
    cancelAnimation(nativeOffset);
    nativeDragging.value = false;
    nativeTouching.value = false;
    const frame = requestAnimationFrame(() => {
      if (initialized.current) return;
      if (looping && !isNative && contentWidth.current < loop.periodWidth * LOOP_COPIES) return;
      moveTo(looping ? loop.periodWidth : 0);
      initialized.current = true;
      nativeReady.value = true;
    });
    return () => { cancelAnimationFrame(frame); if (recenterFrame.current !== null) cancelAnimationFrame(recenterFrame.current); };
  }, [isNative, loop.periodWidth, looping, moveTo, nativeDragging, nativeOffset, nativeReady, nativeSession, nativeTouching, signature]);

  useFocusEffect(useCallback(() => {
    if (!looping) return undefined;
    let frame = null;
    let previousTime = null;
    let active = !AppState.currentState || AppState.currentState === 'active';
    pauses.current.clear();
    dragging.current = false;
    nativePaused.value = false;
    nativeTouching.value = false;
    nativeDragging.value = false;
    nativeActive.value = active;
    const step = (time) => {
      if (!active) return;
      if (initialized.current && !pauses.current.size && !dragging.current && Date.now() >= resumeAt.current && previousTime !== null) {
        const elapsed = Math.min(32, Math.max(0, time - previousTime));
        moveTo(centerFeaturedOffset(offset.current + SPEED * elapsed / 1000, loop.periodWidth));
      }
      previousTime = time;
      frame = requestAnimationFrame(step);
    };
    if (active && !isNative) frame = requestAnimationFrame(step);
    const subscription = AppState.addEventListener('change', (nextState) => {
      const nextActive = nextState === 'active';
      if (nextActive === active) return;
      active = nextActive;
      nativeActive.value = active;
      if (!active && isNative) {
        nativeSession.value += 1;
        cancelAnimation(nativeOffset);
      }
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      previousTime = null;
      if (active) {
        dragging.current = false;
        pauses.current.delete('touch');
        for (const reason of pauses.current) {
          if (reason.endsWith(':press')) pauses.current.delete(reason);
        }
        resumeAt.current = Date.now() + 1000;
        nativeResumeAt.value = resumeAt.current;
        nativeDragging.value = false;
        nativeTouching.value = false;
        nativePaused.value = pauses.current.size > 0;
        if (!isNative) frame = requestAnimationFrame(step);
      }
    });
    return () => {
      active = false;
      nativeActive.value = false;
      if (isNative) {
        nativeSession.value += 1;
        cancelAnimation(nativeOffset);
      }
      if (frame !== null) cancelAnimationFrame(frame);
      subscription.remove();
    };
  }, [isNative, loop.periodWidth, looping, moveTo, nativeActive, nativeDragging, nativeOffset, nativePaused, nativeResumeAt, nativeSession, nativeTouching]));

  const pause = (reason) => { pauses.current.add(reason); nativePaused.value = true; };
  const resume = (reason) => {
    pauses.current.delete(reason);
    resumeAt.current = Date.now() + 500;
    nativeResumeAt.value = resumeAt.current;
    nativePaused.value = pauses.current.size > 0;
  };
  const finishScroll = () => {
    dragging.current = false;
    resumeAt.current = Date.now() + 1000;
    if (looping) moveTo(centerFeaturedOffset(offset.current, loop.periodWidth));
  };
  const avatars = loop.data.map((entry) => <View key={entry.key} style={styles.slot}>
    <FeaturedBusinessAvatar
      item={entry.item}
      index={entry.index}
      reduceMotion={reduceMotion || screenReaderEnabled}
      animateEntrance={!looping}
      accessibilityHidden={entry.hidden}
      onInteractionStart={(reason) => pause(`${entry.key}:${reason}`)}
      onInteractionEnd={(reason) => resume(`${entry.key}:${reason}`)}
      onPress={() => {
        if (isNative && looping && (!nativeActive.value || !nativeReady.value || nativeDidDrag.value || nativeGestureSession.value !== nativeSession.value)) return;
        onOpenCompany?.(entry.item.id);
      }}
    />
  </View>);

  return (
    <View testID="featured-business-carousel" style={styles.container} onLayout={(event) => setViewportWidth(event.nativeEvent.layout.width)} onPointerEnter={(event) => { if (event.nativeEvent.pointerType === 'mouse') pause('container-hover'); }} onPointerLeave={(event) => { if (event.nativeEvent.pointerType === 'mouse') resume('container-hover'); }}>
      {isNative && looping ? <GestureDetector gesture={pan}>
        <Reanimated.View testID="featured-business-native-viewport" style={styles.nativeViewport}>
          <Reanimated.View testID="featured-business-native-track" style={[styles.nativeTrack, { width: loop.periodWidth * LOOP_COPIES + 32 }, nativeTrackStyle]}>
            {avatars}
          </Reanimated.View>
        </Reanimated.View>
      </GestureDetector> : <ScrollView
        testID="featured-business-scroll"
        ref={scroll}
        horizontal
        style={styles.scrollViewport}
        showsHorizontalScrollIndicator={false}
        bounces={false}
        overScrollMode="never"
        scrollEventThrottle={16}
        contentContainerStyle={styles.track}
        onContentSizeChange={(width) => {
          contentWidth.current = width;
          if (width > 0 && (!looping || width >= loop.periodWidth * LOOP_COPIES) && !initialized.current) {
            moveTo(looping ? loop.periodWidth : 0);
            initialized.current = true;
            nativeReady.value = true;
          }
        }}
        onTouchStart={() => { nativeTouching.value = true; pause('touch'); }}
        onTouchEnd={() => { nativeTouching.value = false; resume('touch'); }}
        onTouchCancel={() => { nativeTouching.value = false; resume('touch'); }}
        onWheel={() => { manualScrollUntil.current = Date.now() + 1200; resumeAt.current = manualScrollUntil.current; }}
        onScrollBeginDrag={() => { dragging.current = true; }}
        onScrollEndDrag={() => {
          dragging.current = false;
          resumeAt.current = Date.now() + 1000;
          recenterFrame.current = requestAnimationFrame(() => { if (looping && !dragging.current) moveTo(centerFeaturedOffset(offset.current, loop.periodWidth)); });
        }}
        onMomentumScrollBegin={() => { dragging.current = true; if (recenterFrame.current !== null) cancelAnimationFrame(recenterFrame.current); }}
        onMomentumScrollEnd={finishScroll}
        onScroll={(event) => {
          const position = event.nativeEvent.contentOffset.x;
          if (!dragging.current && !pauses.current.has('touch') && Date.now() > manualScrollUntil.current) return;
          resumeAt.current = Date.now() + 1000;
          offset.current = position;
          if (looping && !dragging.current && (position < loop.periodWidth || position >= loop.periodWidth * 2)) moveTo(centerFeaturedOffset(position, loop.periodWidth));
        }}
      >
        {avatars}
      </ScrollView>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { height: 108, marginTop: 12, flexDirection: 'row' },
  scrollViewport: { flex: 1 },
  track: { paddingHorizontal: 16, alignItems: 'center' },
  nativeViewport: { flex: 1, height: 108, overflow: 'hidden' },
  nativeTrack: { height: 108, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
  slot: { width: SLOT_WIDTH, height: 104 },
});