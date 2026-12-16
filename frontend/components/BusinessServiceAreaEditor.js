import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Check, ChevronDown, Plus, X } from 'lucide-react-native';
import {
  getCityOptions,
  getCountryOptions,
  getNeighborhoodOptions,
  getStateOptions,
} from '../constants/locationOptions';

const MODES = [
  { key: 'local', fr: 'Zone locale', en: 'Local area' },
  { key: 'city', fr: 'Ma ville', en: 'My city' },
  { key: 'multi_city', fr: 'Plusieurs villes', en: 'Multiple cities' },
  { key: 'state', fr: 'Mon état', en: 'My state' },
  { key: 'national', fr: 'Tout le pays', en: 'Nationwide' },
  { key: 'global', fr: 'International', en: 'Worldwide' },
];

const FIELDS = [
  { key: 'neighborhood', fr: 'Quartier', en: 'Neighborhood' },
  { key: 'city', fr: 'Ville', en: 'City' },
  { key: 'state', fr: 'État / Province', en: 'State / Province' },
  { key: 'country', fr: 'Pays', en: 'Country' },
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
  palette = null,
}) {
  const visibilityType = serviceArea.visibilityType || 'local';
  const defaultRadius = String(businessTypeId) === '2' ? 20 : 10;
  const radiusKm = serviceArea.radiusKm == null || serviceArea.radiusKm === '' ? defaultRadius : serviceArea.radiusKm;
  const label = (fr, en) => (isFrench ? fr : en);
  const [activePicker, setActivePicker] = useState(null);
  const [customMode, setCustomMode] = useState(false);
  const [customValue, setCustomValue] = useState('');

  const colors = useMemo(() => {
    const theme = palette || {};
    return {
      heading: theme.text || '#202823',
      hint: theme.textMuted || '#66736B',
      label: theme.textMuted || '#48564D',
      inputBg: theme.background || '#FFFFFF',
      inputBorder: theme.border || '#D5DED8',
      inputText: theme.text || '#202823',
      placeholder: theme.textMuted || '#818A82',
      muted: theme.textMuted || '#8B7A9F',
      sheet: theme.surface || '#FFFFFF',
      raised: theme.surfaceRaised || '#F8F4FC',
    };
  }, [palette]);

  const country = String(location.country || '').trim();
  const state = String(location.state || '').trim();
  const city = String(location.city || '').trim();
  const cities = Array.isArray(serviceArea.cities)
    ? serviceArea.cities
    : String(serviceArea.cities || '').split(',').map((value) => value.trim()).filter(Boolean);

  const updateLocation = (field, value) => {
    const next = { ...location, [field]: value };
    if (value !== String(location[field] || '').trim()) {
      if (field === 'country') {
        next.state = '';
        next.city = '';
        next.neighborhood = '';
      } else if (field === 'state') {
        next.city = '';
        next.neighborhood = '';
      } else if (field === 'city') {
        next.neighborhood = '';
      }
    }
    onLocationChange?.(next);
  };
  const updateServiceArea = (field, value) => onServiceAreaChange?.({ ...serviceArea, [field]: value });

  const withCurrent = (options, current) => {
    const normalized = Array.from(new Set((options || []).map((item) => String(item || '').trim()).filter(Boolean)));
    if (current && !normalized.includes(current)) return [current, ...normalized];
    return normalized;
  };

  const fieldOptions = (field) => {
    if (field === 'country') return withCurrent(getCountryOptions(), country);
    if (field === 'state') return withCurrent(getStateOptions(country), state);
    if (field === 'city') return withCurrent(getCityOptions(country, state), city);
    return withCurrent(getNeighborhoodOptions(city), String(location.neighborhood || '').trim());
  };

  const openPicker = (field) => {
    if (disabled) return;
    setCustomMode(false);
    setCustomValue('');
    setActivePicker(field);
  };

  const closePicker = () => {
    setActivePicker(null);
    setCustomMode(false);
    setCustomValue('');
  };

  const pickerTitle = activePicker === 'cities'
    ? label('Villes desservies', 'Cities served')
    : (FIELDS.find((item) => item.key === activePicker)
      ? label(FIELDS.find((item) => item.key === activePicker).fr, FIELDS.find((item) => item.key === activePicker).en)
      : '');
  const pickerOptions = activePicker === 'cities'
    ? withCurrent(getCityOptions(country, state), '')
    : (activePicker ? fieldOptions(activePicker) : []);
  const pickerSelected = activePicker === 'cities'
    ? cities
    : [String(location[activePicker] || '').trim()].filter(Boolean);

  const addCity = (value) => {
    const normalized = String(value || '').trim().slice(0, 80);
    if (!normalized || cities.includes(normalized)) return;
    updateServiceArea('cities', [...cities, normalized]);
  };

  const selectOption = (value) => {
    if (activePicker === 'cities') {
      addCity(value);
    } else if (activePicker) {
      updateLocation(activePicker, value);
    }
    closePicker();
  };

  const applyCustomValue = () => {
    const value = customValue.trim().slice(0, activePicker === 'cities' ? 80 : 120);
    if (!value) return;
    selectOption(value);
  };

  const removeCity = (cityName) => {
    updateServiceArea('cities', cities.filter((value) => value !== cityName));
  };

  const selectStyle = [
    styles.select,
    { backgroundColor: colors.inputBg, borderColor: colors.inputBorder },
    disabled && styles.controlDisabled,
  ];

  return (
    <View style={styles.section}>
      <Text style={[styles.heading, { color: colors.heading }]}>{label('Zone de service', 'Service area')}</Text>
      <Text style={[styles.hint, { color: colors.hint }]}>
        {label('Choisissez où vos clients peuvent découvrir votre entreprise.', 'Choose where customers can discover your business.')}
      </Text>

      <View style={styles.locationFields}>
        {FIELDS.map((field) => {
          const value = String(location[field.key] || '').trim();
          return (
            <View key={field.key} style={styles.field}>
              <Text style={[styles.label, { color: colors.label }]}>{label(field.fr, field.en)}</Text>
              <Pressable
                onPress={() => openPicker(field.key)}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={`${label(field.fr, field.en)}: ${value || label('Sélectionner', 'Select')}`}
                style={selectStyle}
              >
                <Text
                  style={[styles.selectText, { color: value ? colors.inputText : colors.placeholder }]}
                  numberOfLines={1}
                >
                  {value || label('Sélectionner', 'Select')}
                </Text>
                <ChevronDown size={16} color={colors.muted} />
              </Pressable>
            </View>
          );
        })}
      </View>

      <Text style={[styles.label, styles.modeLabel, { color: colors.label }]}>{label('Visibilité', 'Visibility')}</Text>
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
              style={[
                styles.modeButton,
                { backgroundColor: colors.inputBg, borderColor: colors.inputBorder },
                selected && { backgroundColor: accentColor, borderColor: accentColor },
                disabled && styles.controlDisabled,
              ]}
            >
              <Text style={[styles.modeText, { color: colors.label }, selected && styles.modeTextSelected]}>
                {label(mode.fr, mode.en)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {visibilityType === 'local' ? (
        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.label }]}>{label('Rayon de service (km)', 'Service radius (km)')}</Text>
          <TextInput
            value={String(radiusKm)}
            onChangeText={(value) => updateServiceArea('radiusKm', value.replace(/[^0-9.]/g, ''))}
            editable={!disabled}
            keyboardType="decimal-pad"
            maxLength={5}
            style={[styles.input, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, color: colors.inputText }, disabled && styles.controlDisabled]}
            accessibilityLabel={label('Rayon de service en kilomètres', 'Service radius in kilometers')}
          />
          <Text style={[styles.hint, { color: colors.hint }]}>
            {label(`Défaut recommandé : ${defaultRadius} km`, `Recommended default: ${defaultRadius} km`)}
          </Text>
        </View>
      ) : null}

      {visibilityType === 'multi_city' ? (
        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.label }]}>{label('Villes desservies', 'Cities served')}</Text>
          <View style={styles.cityList}>
            {cities.map((cityName) => (
              <View key={cityName} style={[styles.cityChip, { backgroundColor: colors.raised, borderColor: colors.inputBorder }]}>
                <Text style={[styles.cityChipText, { color: colors.inputText }]}>{cityName}</Text>
                <Pressable
                  onPress={() => removeCity(cityName)}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityLabel={label(`Retirer ${cityName}`, `Remove ${cityName}`)}
                  hitSlop={8}
                >
                  <X size={13} color={colors.muted} />
                </Pressable>
              </View>
            ))}
          </View>
          <Pressable
            onPress={() => openPicker('cities')}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={label('Ajouter une ville', 'Add a city')}
            style={[styles.addCityButton, { borderColor: accentColor }, disabled && styles.controlDisabled]}
          >
            <Plus size={15} color={accentColor} />
            <Text style={[styles.addCityText, { color: accentColor }]}>{label('Ajouter une ville', 'Add a city')}</Text>
          </Pressable>
        </View>
      ) : null}

      <Modal visible={!!activePicker} transparent animationType="slide" onRequestClose={closePicker}>
        <KeyboardAvoidingView
          style={styles.modalRoot}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable style={styles.modalBackdrop} onPress={closePicker} accessibilityLabel={label('Fermer', 'Close')} />
          <View style={[styles.sheet, { backgroundColor: colors.sheet }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: colors.heading }]}>{pickerTitle}</Text>
              <Pressable onPress={closePicker} accessibilityRole="button" accessibilityLabel={label('Fermer', 'Close')} hitSlop={8}>
                <X size={19} color={colors.muted} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetContent}>
              {pickerOptions.map((option) => {
                const selected = pickerSelected.includes(option);
                return (
                  <Pressable
                    key={option}
                    onPress={() => selectOption(option)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={[
                      styles.optionRow,
                      { borderColor: colors.inputBorder },
                      selected && { backgroundColor: `${accentColor}16`, borderColor: accentColor },
                    ]}
                  >
                    <Text style={[styles.optionText, { color: colors.inputText }, selected && { fontWeight: '800' }]}>{option}</Text>
                    {selected ? <Check size={17} color={accentColor} /> : null}
                  </Pressable>
                );
              })}
              {customMode ? (
                <View style={styles.customRow}>
                  <TextInput
                    value={customValue}
                    onChangeText={setCustomValue}
                    editable={!disabled}
                    maxLength={activePicker === 'cities' ? 80 : 120}
                    placeholder={label('Saisir une valeur', 'Enter a value')}
                    placeholderTextColor={colors.placeholder}
                    style={[styles.customInput, { backgroundColor: colors.raised, borderColor: colors.inputBorder, color: colors.inputText }]}
                    onSubmitEditing={applyCustomValue}
                  />
                  <Pressable
                    onPress={applyCustomValue}
                    accessibilityRole="button"
                    accessibilityLabel={label('Valider', 'Confirm')}
                    style={[styles.customApplyButton, { backgroundColor: accentColor }]}
                  >
                    <Check size={17} color="#FFFFFF" />
                  </Pressable>
                </View>
              ) : (
                <Pressable onPress={() => setCustomMode(true)} accessibilityRole="button" style={styles.otherRow}>
                  <Plus size={16} color={colors.muted} />
                  <Text style={[styles.otherText, { color: colors.heading }]}>{label('Autre valeur…', 'Other value…')}</Text>
                </Pressable>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8, paddingVertical: 6 },
  heading: { fontSize: 14, fontWeight: '800' },
  hint: { fontSize: 11, lineHeight: 16 },
  locationFields: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10, columnGap: 8 },
  field: { minWidth: 128, flexGrow: 1, flexBasis: '46%', gap: 5 },
  label: { fontSize: 11, fontWeight: '700' },
  select: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 12,
  },
  selectText: { flex: 1, fontSize: 13, fontWeight: '600' },
  input: { minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderRadius: 12, fontSize: 13 },
  modeLabel: { marginTop: 6 },
  modeList: { gap: 7, paddingVertical: 2 },
  modeButton: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 12,
  },
  modeText: { fontSize: 10, fontWeight: '700' },
  modeTextSelected: { color: '#FFFFFF' },
  cityList: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  cityChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 10, paddingRight: 8, paddingVertical: 7, borderWidth: 1, borderRadius: 12 },
  cityChipText: { fontSize: 12, fontWeight: '600' },
  addCityButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 12,
    borderStyle: 'dashed',
  },
  addCityText: { fontSize: 12, fontWeight: '800' },
  controlDisabled: { opacity: 0.55 },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(12, 8, 20, 0.48)' },
  sheet: { maxHeight: '74%', borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 10, paddingBottom: 22 },
  sheetHandle: { alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: '#D8D0E4', marginBottom: 8 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 10 },
  sheetTitle: { flex: 1, fontSize: 17, fontWeight: '800', marginRight: 12 },
  sheetContent: { paddingHorizontal: 16, paddingBottom: 16, gap: 8 },
  optionRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderWidth: 1,
    borderRadius: 14,
  },
  optionText: { flex: 1, fontSize: 14, fontWeight: '600' },
  otherRow: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 10 },
  otherText: { fontSize: 13, fontWeight: '700' },
  customRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  customInput: { flex: 1, minHeight: 46, paddingHorizontal: 13, borderWidth: 1, borderRadius: 13, fontSize: 14 },
  customApplyButton: { width: 46, height: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
