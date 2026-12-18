import React from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import {
  MEETING_UI,
  MeetingBadge,
  MeetingCard,
  MeetingEmpty,
  MeetingParagraph,
  MeetingScreenShell,
  MeetingSectionTitle,
  meetingCopy,
} from './MeetingIntelligenceUI';

export {
  MeetingBadge as AIBadge,
  MeetingCard as AICard,
  MeetingEmpty as AIEmpty,
  MeetingParagraph as AIParagraph,
  MeetingScreenShell as AIScreenShell,
  MeetingSectionTitle as AISectionTitle,
  meetingCopy as aiCopy,
  MEETING_UI,
};

export function AIButton({ label, onPress, disabled = false, variant = 'primary', style }) {
  const isGhost = variant === 'ghost';
  const isDanger = variant === 'danger';
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[
        styles.button,
        isGhost && styles.buttonGhost,
        isDanger && styles.buttonDanger,
        disabled && styles.buttonDisabled,
        style,
      ]}
    >
      <Text style={[styles.buttonText, isGhost && styles.buttonGhostText, isDanger && styles.buttonDangerText]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function AIInput({ value, onChangeText, placeholder, multiline = false, secureTextEntry = false, style, ...rest }) {
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={MEETING_UI.muted}
      multiline={multiline}
      secureTextEntry={secureTextEntry}
      accessibilityLabel={rest.accessibilityLabel || placeholder || undefined}
      style={[styles.input, multiline && styles.inputMultiline, style]}
      {...rest}
    />
  );
}

export function AIStat({ label, value, helper, tone = 'brand' }) {
  const tones = {
    brand: { bg: MEETING_UI.brandSoft, color: MEETING_UI.brand },
    success: { bg: MEETING_UI.successSoft, color: MEETING_UI.success },
    warning: { bg: MEETING_UI.warningSoft, color: MEETING_UI.warning },
    danger: { bg: MEETING_UI.dangerSoft, color: MEETING_UI.danger },
    info: { bg: MEETING_UI.infoSoft, color: MEETING_UI.info },
    neutral: { bg: MEETING_UI.raised, color: MEETING_UI.text },
  };
  const palette = tones[tone] || tones.brand;
  return (
    <View style={[styles.stat, { backgroundColor: palette.bg }]}>
      <Text style={[styles.statValue, { color: palette.color }]} numberOfLines={1}>{String(value ?? '—')}</Text>
      <Text style={styles.statLabel} numberOfLines={2}>{label}</Text>
      {helper ? <Text style={styles.statHelper} numberOfLines={2}>{helper}</Text> : null}
    </View>
  );
}

export function AIPill({ label, active = false, onPress }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.pill, active && styles.pillActive]}
    >
      <Text style={[styles.pillText, active && styles.pillTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function AINotice({ text, tone = 'info' }) {
  if (!text) return null;
  const palette = {
    info: { bg: MEETING_UI.infoSoft, color: MEETING_UI.info },
    warning: { bg: MEETING_UI.warningSoft, color: MEETING_UI.warning },
    success: { bg: MEETING_UI.successSoft, color: MEETING_UI.success },
    danger: { bg: MEETING_UI.dangerSoft, color: MEETING_UI.danger },
  };
  const colors = palette[tone] || palette.info;
  return (
    <View style={[styles.notice, { backgroundColor: colors.bg }]}>
      <Text style={[styles.noticeText, { color: colors.color }]}>{text}</Text>
    </View>
  );
}

export function AIRow({ children, style }) {
  return <View style={[styles.row, style]}>{children}</View>;
}

export function AIKeyValue({ label, value }) {
  return (
    <View style={styles.keyValue}>
      <Text style={styles.keyValueLabel}>{label}</Text>
      <Text style={styles.keyValueValue}>{String(value ?? '—')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: MEETING_UI.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonGhost: { backgroundColor: MEETING_UI.brandSoft },
  buttonDanger: { backgroundColor: MEETING_UI.dangerSoft },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  buttonGhostText: { color: MEETING_UI.brand },
  buttonDangerText: { color: MEETING_UI.danger },
  input: {
    backgroundColor: MEETING_UI.surface,
    borderWidth: 1,
    borderColor: MEETING_UI.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: MEETING_UI.text,
    fontSize: 14,
    minHeight: 42,
  },
  inputMultiline: { minHeight: 96, textAlignVertical: 'top' },
  stat: { flexGrow: 1, minWidth: 132, borderRadius: 12, padding: 12, gap: 3 },
  statValue: { fontSize: 22, fontWeight: '900' },
  statLabel: { color: MEETING_UI.text, fontSize: 12, fontWeight: '700' },
  statHelper: { color: MEETING_UI.muted, fontSize: 11 },
  pill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: MEETING_UI.raised },
  pillActive: { backgroundColor: MEETING_UI.brand },
  pillText: { color: MEETING_UI.muted, fontSize: 12, fontWeight: '700' },
  pillTextActive: { color: '#FFFFFF' },
  notice: { borderRadius: 12, padding: 10 },
  noticeText: { fontSize: 12, lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  keyValue: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 4 },
  keyValueLabel: { color: MEETING_UI.muted, fontSize: 12, flex: 1 },
  keyValueValue: { color: MEETING_UI.text, fontSize: 12, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
});
