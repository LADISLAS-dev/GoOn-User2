import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';

export default function BusinessLogo({ logo, name, size = 44 }) {
  const uri = resolveAvatarUri(logo, API_URL);
  const [failedUri, setFailedUri] = useState('');
  const initial = Array.from(String(name || '').trim())[0]?.toUpperCase() || 'G';

  return (
    <View style={[styles.logo, { width: size, height: size, borderRadius: size / 2 }]} accessible={false}>
      {uri && failedUri !== uri ? (
        <Image source={{ uri }} style={styles.image} resizeMode="cover" onError={() => setFailedUri(uri)} />
      ) : (
        <Text style={[styles.initial, { fontSize: Math.round(size * 0.4) }]}>{initial}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  logo: { backgroundColor: '#F0E7F7', borderWidth: 1, borderColor: '#E8D9F0', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  image: { width: '100%', height: '100%', backgroundColor: '#FFFFFF' },
  initial: { color: '#6A1FA0', fontWeight: '800' },
});