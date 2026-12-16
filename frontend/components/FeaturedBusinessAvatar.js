import React, { useEffect, useRef, useState } from 'react';
import { Animated, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowUpRight } from 'lucide-react-native';
import { getCachedFeaturedLogoUri, loadFeaturedLogoCache, subscribeFeaturedLogoCache } from '../utils/featuredCompaniesCache';

export default function FeaturedBusinessAvatar({ item, index = 0, onPress, reduceMotion = true, animateEntrance = true, accessibilityHidden = false, onInteractionStart, onInteractionEnd }) {
  const entrance = useRef(new Animated.Value(reduceMotion || !animateEntrance ? 1 : 0)).current;
  const pressScale = useRef(new Animated.Value(1)).current;
  const [failedLogo, setFailedLogo] = useState('');
  const [loadedLogo, setLoadedLogo] = useState('');
  const [, setLogoVersion] = useState(0);
  const remoteLogo = String(item.logo || '');
  const logoUri = getCachedFeaturedLogoUri(remoteLogo) || remoteLogo;
  const currentLogo = useRef(logoUri);
  currentLogo.current = logoUri;
  const accent = item.color || '#8B2FC9';
  const name = String(item.name || 'GoOn').trim() || 'GoOn';
  const initial = Array.from(name)[0].toUpperCase();
  const nativeDriver = Platform.OS !== 'web';
  const showLogo = Boolean(logoUri && failedLogo !== logoUri);
  const logoReady = showLogo && loadedLogo === logoUri;

  useEffect(() => {
    let active = true;
    loadFeaturedLogoCache();
    const unsubscribe = subscribeFeaturedLogoCache(() => {
      if (active) setLogoVersion((value) => value + 1);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion || !animateEntrance) {
      entrance.setValue(1);
      pressScale.setValue(1);
      return () => pressScale.stopAnimation();
    }
    entrance.setValue(0);
    const animation = Animated.timing(entrance, {
      toValue: 1,
      duration: 320,
      delay: Math.min(index, 8) * 45,
      useNativeDriver: nativeDriver,
    });
    animation.start();
    return () => {
      animation.stop();
      pressScale.stopAnimation();
    };
  }, [animateEntrance, entrance, index, nativeDriver, pressScale, reduceMotion]);

  const animateScale = (scale) => {
    if (reduceMotion) return;
    pressScale.stopAnimation();
    Animated.spring(pressScale, { toValue: scale, speed: 28, bounciness: scale < 1 ? 0 : 5, useNativeDriver: nativeDriver }).start();
  };
  const focus = (event) => {
    if (Platform.OS !== 'web' || !event?.target?.matches?.(':focus-visible')) return;
    onInteractionStart?.('focus');
    animateScale(1.025);
  };

  return (
    <Animated.View accessibilityElementsHidden={accessibilityHidden} importantForAccessibility={accessibilityHidden ? 'no-hide-descendants' : 'auto'} style={[styles.item, {
      opacity: entrance,
      transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
    }]}>
      <Pressable style={styles.button} onPress={onPress} onPressIn={() => { onInteractionStart?.('press'); animateScale(0.96); }} onPressOut={() => { onInteractionEnd?.('press'); animateScale(1); }} onHoverIn={() => { onInteractionStart?.('hover'); animateScale(1.025); }} onHoverOut={() => { onInteractionEnd?.('hover'); animateScale(1); }} onFocus={focus} onBlur={() => { onInteractionEnd?.('focus'); animateScale(1); }} accessible={!accessibilityHidden} focusable={!accessibilityHidden} tabIndex={accessibilityHidden ? -1 : 0} accessibilityRole="button" accessibilityLabel={name}>
        <Animated.View style={[styles.frame, { shadowColor: accent, transform: [{ scale: pressScale }] }]}>
          <View style={[styles.outerRing, { borderColor: `${accent}40` }]} />
          <Animated.View style={[styles.accentArc, { borderTopColor: accent, borderRightColor: accent, transform: [{ rotate: pressScale.interpolate({ inputRange: [0.96, 1, 1.025], outputRange: ['-48deg', '-35deg', '-23deg'] }) }] }]} pointerEvents="none" />
          <View style={[styles.avatar, { backgroundColor: logoReady ? '#FFFFFF' : `${accent}12` }]}>
            {!logoReady ? <Text style={[styles.initial, { color: accent }]}>{initial}</Text> : null}
            {showLogo ? <Image key={logoUri} source={{ uri: logoUri }} style={[styles.logo, !logoReady && styles.logoLoading]} resizeMode="cover" fadeDuration={0} onLoad={() => { if (currentLogo.current === logoUri) setLoadedLogo(logoUri); }} onError={() => { if (currentLogo.current === logoUri) setFailedLogo(logoUri); }} /> : null}
          </View>
          <View style={[styles.openBadge, { borderColor: `${accent}40` }]} pointerEvents="none"><ArrowUpRight size={12} color={accent} /></View>
        </Animated.View>
        <Text style={styles.name} numberOfLines={1} ellipsizeMode="tail">{name}</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  item: { width: 78, height: 104 },
  button: { width: 78, height: 104, alignItems: 'center', paddingTop: 4, gap: 8 },
  frame: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.12, shadowRadius: 4, elevation: 2 },
  outerRing: { position: 'absolute', width: 72, height: 72, borderRadius: 36, borderWidth: 1 },
  accentArc: { position: 'absolute', width: 72, height: 72, borderRadius: 36, borderWidth: 2, borderLeftColor: 'transparent', borderBottomColor: 'transparent', transform: [{ rotate: '-35deg' }] },
  avatar: { width: 66, height: 66, borderRadius: 33, borderWidth: 1, borderColor: '#FFFFFF', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  logo: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  logoLoading: { opacity: 0 },
  initial: { fontSize: 25, lineHeight: 31, fontWeight: '700' },
  openBadge: { position: 'absolute', bottom: 0, right: 0, width: 22, height: 22, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  name: { width: 78, color: '#51465E', fontSize: 12, lineHeight: 16, fontWeight: '600', textAlign: 'center' },
});