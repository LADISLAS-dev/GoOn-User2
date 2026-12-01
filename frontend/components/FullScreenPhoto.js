import React, { useEffect, useState } from 'react';
import { BackHandler, Image, Platform, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';

export default function FullScreenPhoto({ visible, uri, onClose, isFrench }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [uri, visible]);
  useEffect(() => {
    if (!visible || Platform.OS === 'web') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => subscription.remove();
  }, [visible, onClose]);
  if (!visible || !uri) return null;
  return (
    <View style={styles.overlay} accessibilityViewIsModal>
      <SafeAreaProvider>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <StatusBar barStyle="light-content" />
        <View style={styles.header}><TouchableOpacity style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel={isFrench ? 'Fermer la photo' : 'Close photo'}><X size={24} color="#FFFFFF" /></TouchableOpacity></View>
        {failed ? <View style={styles.image}><Text style={styles.error}>{isFrench ? 'Photo indisponible' : 'Photo unavailable'}</Text></View> : <Image source={{ uri }} style={styles.image} resizeMode="contain" onError={() => setFailed(true)} accessibilityLabel={isFrench ? 'Photo en plein écran' : 'Full-screen photo'} />}
      </SafeAreaView>
      </SafeAreaProvider>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 100, backgroundColor: '#111111' },
  safe: { flex: 1 },
  header: { minHeight: 52, alignItems: 'flex-end', paddingHorizontal: 12 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  image: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center' },
  error: { color: '#FFFFFF', fontSize: 14 },
});