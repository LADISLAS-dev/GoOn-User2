import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

const SHADE = '#0C0912';

/**
 * Soft dark fade over a poster, so text stays readable with no visible edge.
 * variant="bottom" fades up from the bottom, variant="top" fades down from the top.
 */
export default function BannerScrim({ height = 150, variant = 'bottom', intensity = 0.62, id = 'banner' }) {
  const isTop = variant === 'top';
  const gradientId = `${id}-scrim-${isTop ? 'top' : 'bottom'}`;
  return (
    <View
      pointerEvents="none"
      style={[styles.wrap, isTop ? styles.top : styles.bottom, { height }]}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={SHADE} stopOpacity={isTop ? intensity : 0} />
            <Stop offset="1" stopColor={SHADE} stopOpacity={isTop ? 0 : intensity} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradientId})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0 },
  top: { top: 0 },
  bottom: { bottom: 0 },
});
