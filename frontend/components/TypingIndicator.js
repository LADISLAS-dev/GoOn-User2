import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

/**
 * Bulle « en train d'écrire » côté conversation : nom + trois points animés.
 * Elle se place à la fin de la liste des messages, au-dessus de la zone de saisie.
 */
const GOON_PURPLE = '#8B2FC9';

export default function TypingIndicator({ name }) {
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;

  useEffect(() => {
    const animations = dots.map((value, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(index * 150),
          Animated.timing(value, {
            toValue: 1,
            duration: 240,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(value, {
            toValue: 0,
            duration: 240,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.delay(360),
        ])
      )
    );

    animations.forEach((animation) => animation.start());
    return () => animations.forEach((animation) => animation.stop());
  }, [dots]);

  return (
    <View style={styles.row} accessible accessibilityLabel={name ? `${name}, ...` : '...'}>
      <View style={styles.column}>
        {name ? (
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
        ) : null}
        <View style={styles.bubble}>
          {dots.map((value, index) => (
            <Animated.View
              key={index}
              style={[
                styles.dot,
                {
                  opacity: value.interpolate({ inputRange: [0, 1], outputRange: [0.32, 1] }),
                  transform: [
                    { translateY: value.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) },
                    { scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) },
                  ],
                },
              ]}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
  },
  column: {
    alignItems: 'flex-start',
    maxWidth: '78%',
  },
  name: {
    fontSize: 11,
    fontWeight: '700',
    color: '#8E87A3',
    letterSpacing: 0.2,
    marginBottom: 4,
    marginLeft: 4,
  },
  bubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 18,
    borderBottomLeftRadius: 6,
    borderWidth: 1,
    borderColor: '#EFE9F8',
    shadowColor: '#2A1A47',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: GOON_PURPLE,
  },
});
