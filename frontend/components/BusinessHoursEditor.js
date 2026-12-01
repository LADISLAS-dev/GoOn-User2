import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import DateTimePickerModal from 'react-native-modal-datetime-picker';
import { CalendarDays, Clock3, Plus } from 'lucide-react-native';
import { appendBusinessHours } from '../utils/businessContact';

const DAY_NAMES = {
  fr: ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'],
  en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
};

function displayTime(date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export default function BusinessHoursEditor({ value, onChange, isFrench, isDark, palette, accent, disabled = false }) {
  const [expanded, setExpanded] = useState(false);
  const [days, setDays] = useState([0, 1, 2, 3, 4]);
  const [closed, setClosed] = useState(false);
  const [start, setStart] = useState(() => new Date(2000, 0, 1, 9, 0));
  const [end, setEnd] = useState(() => new Date(2000, 0, 1, 18, 0));
  const [picker, setPicker] = useState('');
  const [error, setError] = useState('');
  const names = DAY_NAMES[isFrench ? 'fr' : 'en'];
  const errorCopy = {
    noDays: isFrench ? 'Sélectionnez au moins un jour.' : 'Select at least one day.',
    sameTime: isFrench ? 'Les heures doivent être différentes.' : 'Opening and closing times must differ.',
    invalidTime: isFrench ? 'Horaires invalides.' : 'Invalid times.',
    tooLong: isFrench ? 'Les horaires dépassent la limite de 180 caractères.' : 'Opening hours exceed the 180-character limit.',
  };

  const addHours = () => {
    const result = appendBusinessHours(value, days, start, end, closed, isFrench);
    if (result.error) { setError(result.error); return; }
    onChange(result.value);
    setError('');
    setExpanded(false);
  };

  return (
    <View>
      <Text style={[styles.label, { color: palette.textMuted }]}>{isFrench ? 'Horaires' : 'Opening hours'}</Text>
      <TextInput value={value} onChangeText={onChange} editable={!disabled} placeholder={isFrench ? 'Ex. Lun–Ven, 09:00–18:00' : 'e.g. Mon–Fri, 09:00–18:00'} placeholderTextColor={palette.textMuted} style={[styles.input, { color: palette.text, backgroundColor: palette.background, borderColor: palette.border }]} maxLength={180} multiline accessibilityLabel={isFrench ? 'Horaires' : 'Opening hours'} />
      <TouchableOpacity style={styles.builderToggle} disabled={disabled} onPress={() => { setExpanded((current) => !current); setError(''); }} accessibilityRole="button" accessibilityState={{ expanded, disabled }}>
        <CalendarDays size={16} color={accent} />
        <Text style={[styles.actionText, { color: accent }]}>{expanded ? (isFrench ? 'Fermer le planning' : 'Close schedule') : (isFrench ? 'Ajouter des horaires' : 'Add opening hours')}</Text>
      </TouchableOpacity>
      {expanded ? (
        <View style={[styles.builder, { borderColor: palette.border, backgroundColor: palette.surfaceRaised }]}>
          <Text style={[styles.builderLabel, { color: palette.text }]}>{isFrench ? 'Jours' : 'Days'}</Text>
          <View style={styles.days}>
            {names.map((name, index) => {
              const selected = days.includes(index);
              return (
                <TouchableOpacity key={name} style={[styles.day, { borderColor: selected ? '#8B2FC9' : palette.border, backgroundColor: selected ? '#8B2FC9' : palette.surface }]} disabled={disabled} onPress={() => { setDays((current) => selected ? current.filter((day) => day !== index) : [...current, index]); setError(''); }} accessibilityRole="checkbox" accessibilityLabel={name} accessibilityState={{ checked: selected, disabled }}>
                  <Text style={[styles.dayText, { color: selected ? '#FFFFFF' : palette.text }]}>{name.slice(0, 2)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <View style={styles.modeRow}>
            {[{ value: false, label: isFrench ? 'Ouvert' : 'Open' }, { value: true, label: isFrench ? 'Fermé' : 'Closed' }].map((mode) => (
              <TouchableOpacity key={String(mode.value)} style={[styles.mode, { borderColor: closed === mode.value ? '#8B2FC9' : palette.border, backgroundColor: closed === mode.value ? (isDark ? '#34213F' : '#F4EAFE') : palette.surface }]} disabled={disabled} onPress={() => { setClosed(mode.value); setError(''); }} accessibilityRole="radio" accessibilityState={{ selected: closed === mode.value, disabled }}>
                <Text style={[styles.modeText, { color: closed === mode.value ? accent : palette.textMuted }]}>{mode.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {!closed ? <View style={styles.timeRow}>
            {[{ key: 'start', label: isFrench ? 'Ouverture' : 'Opens', time: start }, { key: 'end', label: isFrench ? 'Fermeture' : 'Closes', time: end }].map((field) => (
              <View key={field.key} style={styles.timeField}>
                <Text style={[styles.timeLabel, { color: palette.textMuted }]}>{field.label}</Text>
                <TouchableOpacity style={[styles.timeButton, { borderColor: palette.border, backgroundColor: palette.surface }]} disabled={disabled} onPress={() => setPicker(field.key)} accessibilityRole="button" accessibilityLabel={`${field.label}, ${displayTime(field.time)}`}>
                  <Clock3 size={16} color={accent} /><Text style={[styles.timeText, { color: palette.text }]}>{displayTime(field.time)}</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View> : null}
          {error ? <Text style={[styles.error, { color: isDark ? '#FF8A80' : '#B42318' }]} accessibilityRole="alert">{errorCopy[error]}</Text> : null}
          <TouchableOpacity style={styles.addButton} disabled={disabled} onPress={addHours} accessibilityRole="button">
            <Plus size={16} color="#FFFFFF" /><Text style={styles.addText}>{isFrench ? 'Ajouter la plage' : 'Add schedule'}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      <DateTimePickerModal isVisible={Boolean(picker)} mode="time" date={picker === 'end' ? end : start} is24Hour locale={isFrench ? 'fr-FR' : 'en-US'} isDarkModeEnabled={isDark} confirmTextIOS={isFrench ? 'Choisir' : 'Choose'} cancelTextIOS={isFrench ? 'Annuler' : 'Cancel'} onConfirm={(time) => { if (picker === 'end') setEnd(time); else setStart(time); setPicker(''); setError(''); }} onCancel={() => setPicker('')} />
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 12, fontWeight: '700', marginBottom: 7 },
  input: { minHeight: 56, borderWidth: 1, borderRadius: 8, paddingHorizontal: 13, paddingVertical: 12, fontSize: 15, textAlignVertical: 'top' },
  builderToggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  actionText: { fontSize: 13, fontWeight: '700' },
  builder: { borderWidth: 1, borderRadius: 8, padding: 12, gap: 12, marginBottom: 16 },
  builderLabel: { fontSize: 12, fontWeight: '700' },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  day: { flexGrow: 1, flexBasis: '12%', minWidth: 44, minHeight: 44, borderWidth: 1, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  dayText: { fontSize: 12, fontWeight: '700' },
  modeRow: { flexDirection: 'row', gap: 8 },
  mode: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  modeText: { fontSize: 12, fontWeight: '700' },
  timeRow: { flexDirection: 'row', gap: 8 },
  timeField: { flex: 1 },
  timeLabel: { fontSize: 11, fontWeight: '600', marginBottom: 6 },
  timeButton: { minHeight: 44, borderWidth: 1, borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10 },
  timeText: { fontSize: 14, fontWeight: '700' },
  error: { fontSize: 12, lineHeight: 17 },
  addButton: { minHeight: 44, borderRadius: 8, backgroundColor: '#8B2FC9', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  addText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
});