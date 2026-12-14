import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';

/**
 * Switch GoOn, écrit en JavaScript.
 *
 * Le Switch natif de React Native (Fabric) provoque un crash sur iOS quand
 * l'événement arrive après le recyclage de la vue (RCTSwitchComponentView).
 * Ce composant garde la même API (value, onValueChange, onChange, disabled,
 * trackColor, thumbColor) sans UISwitch natif.
 */
const GOON_PURPLE = '#8B2FC9';

export default function GoonSwitch({
  value,
  onValueChange,
  onChange,
  disabled = false,
  trackColor,
  thumbColor,
  style,
  accessibilityLabel,
  testID,
}) {
  const on = Boolean(value);
  const progress = useRef(new Animated.Value(on ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(progress, {
      toValue: on ? 1 : 0,
      duration: 160,
      easing: Easing.out(Easing.quad),
      useNativeDriver: false,
    }).start();
  }, [on, progress]);

  const handlePress = () => {
    if (disabled) return;
    const next = !on;
    if (onValueChange) onValueChange(next);
    if (onChange) onChange({ nativeEvent: { value: next } });
  };

  const trackOn = trackColor?.true || GOON_PURPLE;
  const trackOff = trackColor?.false || '#D5D8E0';
  const thumb = thumbColor || '#FFFFFF';

  return (
    <Pressable
      onPress={handlePress}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: on, disabled }}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      hitSlop={8}
      style={style}
    >
      <Animated.View
        style={[
          styles.track,
          {
            backgroundColor: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [trackOff, trackOn],
            }),
            opacity: disabled ? 0.45 : 1,
          },
        ]}
      >
        <Animated.View
          style={[
            styles.thumb,
            {
              backgroundColor: thumb,
              transform: [
                {
                  translateX: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, 18],
                  }),
                },
              ],
            },
          ]}
        />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: {
    width: 44,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  thumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    shadowColor: '#000000',
    shadowOpacity: 0.15,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
});
