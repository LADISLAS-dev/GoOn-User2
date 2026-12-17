import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';

const REPLY_THRESHOLD = 56;
const MAX_DRAG = 88;

/**
 * Swipe a chat bubble to the right to reply to it.
 * Vertical moves stay in the list scroll; only a clear horizontal drag is captured.
 */
export default function SwipeToReply({ children, onReply, enabled = true, iconColor = '#8B2FC9', style }) {
  const translateX = useRef(new Animated.Value(0)).current;
  const armedRef = useRef(false);
  const [armed, setArmed] = useState(false);

  const springBack = useCallback(() => {
    armedRef.current = false;
    setArmed(false);
    Animated.spring(translateX, {
      toValue: 0,
      useNativeDriver: true,
      speed: 22,
      bounciness: 5,
    }).start();
  }, [translateX]);

  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponderCapture: (_, gesture) => (
      enabled
      && gesture.dx > 10
      && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4
    ),
    onPanResponderMove: (_, gesture) => {
      const dx = Math.max(0, Math.min(gesture.dx, MAX_DRAG));
      translateX.setValue(dx);
      const nextArmed = dx >= REPLY_THRESHOLD;
      if (nextArmed !== armedRef.current) {
        armedRef.current = nextArmed;
        setArmed(nextArmed);
        if (nextArmed) {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        }
      }
    },
    onPanResponderRelease: () => {
      const shouldReply = armedRef.current;
      armedRef.current = false;
      setArmed(false);
      if (shouldReply) onReply?.();
      Animated.spring(translateX, {
        toValue: 0,
        useNativeDriver: true,
        speed: 22,
        bounciness: 5,
      }).start();
    },
    onPanResponderTerminate: springBack,
    onPanResponderTerminationRequest: () => false,
  }), [enabled, onReply, springBack, translateX]);

  const iconScale = translateX.interpolate({
    inputRange: [0, REPLY_THRESHOLD, MAX_DRAG],
    outputRange: [0.5, 1, 1.15],
    extrapolate: 'clamp',
  });
  const iconOpacity = translateX.interpolate({
    inputRange: [0, 12, REPLY_THRESHOLD],
    outputRange: [0, 0.45, 1],
    extrapolate: 'clamp',
  });

  return (
    <View style={[styles.container, style]}>
      <Animated.View
        pointerEvents="none"
        style={[styles.iconWrap, { opacity: iconOpacity, transform: [{ scale: iconScale }] }]}
      >
        <View style={[styles.dot, { backgroundColor: iconColor }]} />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX }] }} {...panResponder.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    justifyContent: 'center',
  },
  iconWrap: {
    position: 'absolute',
    left: -26,
    top: 8,
    width: 14,
    height: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
});
