import React from 'react';
import { StatusBar, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

/**
 * Bande de la barre d'état, peinte avec la couleur de l'en-tête de l'écran.
 * Elle supprime la bande vide au-dessus de l'en-tête et choisit la couleur
 * des icônes (heure, batterie) selon la clarté de cette couleur.
 */
function isLightColor(color) {
  if (typeof color !== 'string') return true;
  const hex = color.trim();
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return true;
  const full = hex.length === 4
    ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
    : hex;
  const r = parseInt(full.slice(1, 3), 16);
  const g = parseInt(full.slice(3, 5), 16);
  const b = parseInt(full.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6;
}

export default function TopStrip({ color = '#FFFFFF' }) {
  return (
    <>
      <StatusBar barStyle={isLightColor(color) ? 'dark-content' : 'light-content'} />
      <SafeAreaView edges={['top']} style={[styles.strip, { backgroundColor: color }]} />
    </>
  );
}

const styles = StyleSheet.create({
  strip: { width: '100%' },
});
