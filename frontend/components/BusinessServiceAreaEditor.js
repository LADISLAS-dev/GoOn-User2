import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

const MODES = [
  { key: 'local', fr: 'Zone locale', en: 'Local area' },
  { key: 'city', fr: 'Ma ville', en: 'My city' },
  { key: 'multi_city', fr: 'Plusieurs villes', en: 'Multiple cities' },
  { key: 'state', fr: 'Mon état', en: 'My state' },
  { key: 'national', fr: 'Tout le pays', en: 'Nationwide' },
  { key: 'global', fr: 'International', en: 'Worldwide' },
];

export default function BusinessServiceAreaEditor({
  location = {},
  onLocationChange,
  serviceArea = {},
  onServiceAreaChange,
  businessTypeId = '',
  isFrench = false,
  disabled = false,
  accentColor = '#176B55',
}) {
  const visibilityType = serviceArea.visibilityType || 'local';
  const defaultRadius = String(businessTypeId) === '2' ? 20 : 10;
  const radiusKm = serviceArea.radiusKm == null || serviceArea.radiusKm === '' ? defaultRadius : serviceArea.radiusKm;
  const label = (fr, en) => (isFrench ? fr : en);

  const updateLocation = (field, value) => onLocationChange?.({ ...location, [field]: value });
  const updateServiceArea = (field, value) => onServiceAreaChange?.({ ...serviceArea, [field]: value });

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>{label('Zone de service', 'Service area')}</Text>
      <Text style={styles.hint}>{label('Définissez où votre boutique peut être découverte.', 'Choose where customers can discover your business.')}</Text>

      <View style={styles.locationFields}>
        {[
          { key: 'neighborhood', fr: 'Quartier', en: 'Neighborhood' },
          { key: 'city', fr: 'Ville', en: 'City' },
          { key: 'state', fr: 'État / Province', en: 'State / Province' },
          { key: 'country', fr: 'Pays', en: 'Country' },
        ].map((field) => (
          <View key={field.key} style={styles.field}>
            <Text style={styles.label}>{label(field.fr, field.en)}</Text>
            <TextInput
              value={String(location[field.key] || '')}
              onChangeText={(value) => updateLocation(field.key, value)}
              editable={!disabled}
              maxLength={120}
              style={styles.input}
              placeholder={label(field.fr, field.en)}
              placeholderTextColor="#818A82"
              accessibilityLabel={label(field.fr, field.en)}
            />
          </View>
        ))}
      </View>

      <Text style={[styles.label, styles.modeLabel]}>{label('Visibilité', 'Visibility')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.modeList}>
        {MODES.map((mode) => {
          const selected = visibilityType === mode.key;
          return (
            <Pressable
              key={mode.key}
              onPress={() => updateServiceArea('visibilityType', mode.key)}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityState={{ selected, disabled }}
              style={[styles.modeButton, selected && { backgroundColor: accentColor, borderColor: accentColor }]}
            >
              <Text style={[styles.modeText, selected && styles.modeTextSelected]}>{label(mode.fr, mode.en)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {visibilityType === 'local' ? (
        <View style={styles.field}>
          <Text style={styles.label}>{label('Rayon de service (km)', 'Service radius (km)')}</Text>
          <TextInput
            value={String(radiusKm)}
            onChangeText={(value) => updateServiceArea('radiusKm', value.replace(/[^0-9.]/g, ''))}
            editable={!disabled}
            keyboardType="decimal-pad"
            maxLength={5}
            style={styles.input}
            accessibilityLabel={label('Rayon de service en kilomètres', 'Service radius in kilometers')}
          />
          <Text style={styles.hint}>{label(`Défaut recommandé : ${defaultRadius} km`, `Recommended default: ${defaultRadius} km`)}</Text>
        </View>
      ) : null}

      {visibilityType === 'multi_city' ? (
        <View style={styles.field}>
          <Text style={styles.label}>{label('Villes desservies', 'Cities served')}</Text>
          <TextInput
            value={Array.isArray(serviceArea.cities) ? serviceArea.cities.join(', ') : String(serviceArea.cities || '')}
            onChangeText={(value) => updateServiceArea('cities', value.split(',').map((city) => city.trim()).filter(Boolean))}
            editable={!disabled}
            maxLength={1600}
            style={styles.input}
            placeholder={label('Dallas, Arlington, Fort Worth', 'Dallas, Arlington, Fort Worth')}
            placeholderTextColor="#818A82"
            accessibilityLabel={label('Villes desservies, séparées par des virgules', 'Cities served, separated by commas')}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8, paddingVertical: 4 },
  heading: { color: '#202823', fontSize: 14, fontWeight: '800' },
  hint: { color: '#66736B', fontSize: 11, lineHeight: 16 },
  locationFields: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  field: { minWidth: 140, flexGrow: 1, gap: 4, marginTop: 6 },
  label: { color: '#48564D', fontSize: 11, fontWeight: '700' },
  input: { minHeight: 40, paddingHorizontal: 10, borderWidth: 1, borderColor: '#D5DED8', borderRadius: 7, color: '#202823', backgroundColor: '#FFFFFF', fontSize: 12 },
  modeLabel: { marginTop: 7 },
  modeList: { gap: 7, paddingVertical: 2 },
  modeButton: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 11, borderWidth: 1, borderColor: '#D5DED8', borderRadius: 7, backgroundColor: '#FFFFFF' },
  modeText: { color: '#455249', fontSize: 10, fontWeight: '700' },
  modeTextSelected: { color: '#FFFFFF' },
});