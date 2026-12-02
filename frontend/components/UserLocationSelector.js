import React, { useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowRight, ChevronDown, LocateFixed, MapPin, Search, Trash2, X } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useDiscoveryLocation } from '../context/DiscoveryLocationContext';
import { searchDiscoveryLocations } from '../services/api';
import { resolveDeviceDiscoveryLocation } from '../utils/discoveryLocation';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';

export default function UserLocationSelector({ currentLocation = null, area = false }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const { colors, isDark } = useTheme();
  const palette = GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'];
  const styles = createStyles(palette, colors);
  const { location, ready, selectLocation, clearLocation } = useDiscoveryLocation();
  const selected = location || currentLocation;
  const [visible, setVisible] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);
  const attempt = useRef(0);
  const areaLabel = [selected?.city, selected?.state].filter(Boolean).join(', ');
  const label = (area ? areaLabel : selected?.label || areaLabel)
    || (selected ? (isFrench ? 'Position actuelle' : 'Current location') : (isFrench ? 'Choisir un lieu' : 'Choose a location'));

  const close = () => {
    attempt.current += 1;
    setVisible(false);
    setBusy(false);
  };

  const search = async () => {
    if (busy || query.trim().length < 3) return;
    const currentAttempt = ++attempt.current;
    setBusy(true);
    setError('');
    setSearched(false);
    setResults([]);
    try {
      const choices = await searchDiscoveryLocations(query.trim());
      if (currentAttempt !== attempt.current) return;
      setResults(choices);
      setSearched(true);
    } catch (_) {
      if (currentAttempt === attempt.current) setError(isFrench ? 'Recherche indisponible. Réessayez dans un instant.' : 'Location search is unavailable. Please try again shortly.');
    } finally {
      if (currentAttempt === attempt.current) setBusy(false);
    }
  };

  const choose = async (value) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await selectLocation(value);
      close();
    } catch (_) {
      setError(isFrench ? 'Impossible d’enregistrer ce lieu.' : 'Unable to save this location.');
      setBusy(false);
    }
  };

  const useGPS = async () => {
    if (busy) return;
    const currentAttempt = ++attempt.current;
    setBusy(true);
    setError('');
    try {
      const value = await resolveDeviceDiscoveryLocation();
      if (currentAttempt !== attempt.current) return;
      await selectLocation(value);
      close();
    } catch (locationError) {
      if (currentAttempt !== attempt.current) return;
      setError(locationError?.message === 'LOCATION_PERMISSION_DENIED'
        ? (isFrench ? 'Autorisez la localisation dans les réglages de l’appareil.' : 'Allow location access in your device settings.')
        : (isFrench ? 'Position indisponible. Vous pouvez saisir une adresse.' : 'Location unavailable. You can enter an address instead.'));
      setBusy(false);
    }
  };

  const forget = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await clearLocation();
      close();
    } catch (_) {
      setError(isFrench ? 'Impossible d’effacer ce lieu.' : 'Unable to remove this location.');
      setBusy(false);
    }
  };

  return (
    <>
      <Pressable style={({ pressed }) => [styles.trigger, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`${isFrench ? 'Modifier ma localisation' : 'Change my location'}: ${label}`} disabled={!ready} onPress={() => {
        setQuery(location?.source === 'manual' ? location.label.slice(0, 240) : '');
        setResults([]);
        setError('');
        setSearched(false);
        setVisible(true);
      }}>
        <MapPin size={18} color={colors.tintText} />
        <View style={styles.triggerCopy}>
          <Text style={styles.caption}>{area ? (isFrench ? 'Ma zone' : 'My area') : (isFrench ? 'Ma localisation' : 'My location')}</Text>
          <Text style={styles.locationLabel} numberOfLines={1}>{label}</Text>
        </View>
        <ChevronDown size={18} color={palette.textMuted} />
      </Pressable>

      <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
        <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <Pressable style={styles.scrim} onPress={close} accessibilityRole="button" accessibilityLabel={isFrench ? 'Fermer' : 'Close'} />
          <SafeAreaView edges={['bottom']} style={styles.sheet} accessibilityViewIsModal>
            <View style={styles.heading}>
              <Text style={styles.title}>{isFrench ? 'Ma localisation' : 'My location'}</Text>
              <Pressable style={styles.iconButton} onPress={close} accessibilityRole="button" accessibilityLabel={isFrench ? 'Fermer' : 'Close'}><X size={22} color={palette.text} /></Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
              <Pressable style={[styles.gpsButton, busy && styles.disabled]} onPress={useGPS} disabled={busy} accessibilityRole="button">
                <LocateFixed size={20} color={colors.tintText} />
                <Text style={styles.gpsText}>{isFrench ? 'Utiliser ma position GPS' : 'Use my GPS location'}</Text>
              </Pressable>
              <Text style={styles.inputLabel}>{isFrench ? 'Adresse, ville ou code postal' : 'Address, city or postal code'}</Text>
              <View style={styles.searchRow}>
                <View style={styles.inputBox}>
                  <Search size={18} color={palette.textMuted} />
                  <TextInput value={query} onChangeText={(value) => { attempt.current += 1; setQuery(value); setResults([]); setSearched(false); setError(''); }} onSubmitEditing={search} editable={!busy} maxLength={240} style={styles.input} placeholder={isFrench ? 'Saisir un lieu' : 'Enter a location'} placeholderTextColor={palette.textMuted} accessibilityLabel={isFrench ? 'Adresse, ville ou code postal' : 'Address, city or postal code'} returnKeyType="search" />
                </View>
                <Pressable style={[styles.searchButton, (busy || query.trim().length < 3) && styles.disabled]} onPress={search} disabled={busy || query.trim().length < 3} accessibilityRole="button" accessibilityLabel={isFrench ? 'Rechercher un lieu' : 'Search locations'}><ArrowRight size={20} color="#FFFFFF" /></Pressable>
              </View>
              {busy ? <ActivityIndicator color={colors.pink} style={styles.loader} /> : null}
              {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
              {!busy && searched && !results.length ? <Text style={styles.empty}>{isFrench ? 'Aucun lieu trouvé.' : 'No locations found.'}</Text> : null}
              {results.map((result, index) => <Pressable key={`${result.latitude}:${result.longitude}:${index}`} style={styles.result} onPress={() => choose(result)} disabled={busy} accessibilityRole="button" accessibilityLabel={result.label}>
                <MapPin size={19} color={colors.tintText} />
                <Text style={styles.resultText} numberOfLines={3}>{result.label}</Text>
                <ArrowRight size={16} color={palette.textMuted} />
              </Pressable>)}
              {location?.source === 'manual' ? <Pressable style={styles.forgetButton} onPress={forget} disabled={busy} accessibilityRole="button"><Trash2 size={17} color={palette.textMuted} /><Text style={styles.forgetText}>{isFrench ? 'Effacer le lieu enregistré' : 'Remove saved location'}</Text></Pressable> : null}
              {Platform.OS === 'ios' ? <Pressable onPress={() => Linking.openURL('https://www.apple.com/maps/')} accessibilityRole="link"><Text style={styles.attribution}>Apple Maps</Text></Pressable> : <>
                <Pressable onPress={() => Linking.openURL('https://www.openstreetmap.org/copyright')} accessibilityRole="link"><Text style={styles.attribution}>© OpenStreetMap</Text></Pressable>
                <Pressable onPress={() => Linking.openURL('https://geocoding.geo.census.gov/')} accessibilityRole="link"><Text style={styles.attribution}>US Census Bureau</Text></Pressable>
              </>}
            </ScrollView>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

function createStyles(palette, colors) {
  return StyleSheet.create({
    trigger: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginVertical: 4, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: palette.border, borderRadius: 8, backgroundColor: palette.surface },
    pressed: { opacity: 0.7 },
    triggerCopy: { flex: 1, minWidth: 0, gap: 2 },
    caption: { color: palette.textMuted, fontSize: 11, lineHeight: 15 },
    locationLabel: { color: palette.text, fontSize: 13, lineHeight: 18, fontWeight: '600' },
    overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
    scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.45)' },
    sheet: { width: '100%', maxWidth: 520, maxHeight: '85%', backgroundColor: palette.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
    heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 20, paddingRight: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
    title: { color: palette.text, fontSize: 20, fontWeight: '600' },
    iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    content: { padding: 20, gap: 12 },
    gpsButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, borderRadius: 8, backgroundColor: colors.tint },
    gpsText: { flex: 1, color: colors.tintText, fontSize: 14, fontWeight: '600' },
    inputLabel: { color: palette.text, fontSize: 13, fontWeight: '500', marginTop: 8 },
    searchRow: { flexDirection: 'row', gap: 8 },
    inputBox: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: palette.border, borderRadius: 8 },
    input: { flex: 1, minWidth: 0, minHeight: 48, color: palette.text, fontSize: 14, paddingVertical: 10 },
    searchButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: colors.pink },
    disabled: { opacity: 0.45 },
    loader: { marginVertical: 12 },
    error: { color: colors.amber, fontSize: 13, lineHeight: 19 },
    empty: { color: palette.textMuted, fontSize: 13, lineHeight: 19, paddingVertical: 12 },
    result: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
    resultText: { flex: 1, color: palette.text, fontSize: 13, lineHeight: 19 },
    forgetButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
    forgetText: { flex: 1, color: palette.textMuted, fontSize: 13 },
    attribution: { color: palette.textMuted, fontSize: 11, textAlign: 'center', paddingVertical: 8 },
  });
}