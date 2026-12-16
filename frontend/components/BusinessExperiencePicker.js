import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  BUSINESS_EXPERIENCE_LAYOUTS,
  BUSINESS_EXPERIENCE_SECTION_LABELS,
  createBusinessExperience,
} from '../utils/businessExperienceLayouts';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';

const TOKENS = GOON_DESIGN_TOKENS;

export default function BusinessExperiencePicker({ value, onChange, language = 'en' }) {
  const locale = language === 'fr' ? 'fr' : 'en';
  const selectedLayoutId = BUSINESS_EXPERIENCE_LAYOUTS[value?.layoutId] ? value.layoutId : 'professional';
  const selectedSections = new Set((value?.sections || []).map((section) => section.key));
  const selectedLayout = BUSINESS_EXPERIENCE_LAYOUTS[selectedLayoutId];

  const chooseLayout = (layoutId) => onChange(createBusinessExperience(layoutId, locale));
  const toggleSection = (sectionKey) => {
    if (sectionKey === 'intro') return;
    const nextSections = selectedSections.has(sectionKey)
      ? [...selectedSections].filter((key) => key !== sectionKey)
      : [...selectedSections, sectionKey];
    onChange(createBusinessExperience(selectedLayoutId, locale, nextSections));
  };

  return (
    <View style={styles.container}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.layouts}>
        {Object.entries(BUSINESS_EXPERIENCE_LAYOUTS).map(([id, layout]) => {
          const selected = id === selectedLayoutId;
          return (
            <TouchableOpacity
              key={id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={layout.label[locale]}
              onPress={() => chooseLayout(id)}
              activeOpacity={0.82}
              style={[styles.layoutOption, selected && styles.layoutOptionSelected]}
            >
              <View style={styles.layoutPreview}>
                {layout.sections.slice(0, 4).map((section, index) => (
                  <View
                    key={section}
                    style={[
                      styles.layoutPreviewLine,
                      index === 0 && styles.layoutPreviewHero,
                      index === 1 && styles.layoutPreviewAccent,
                      index === 2 && styles.layoutPreviewSplit,
                    ]}
                  />
                ))}
              </View>
              <Text style={styles.layoutTitle} numberOfLines={1}>{layout.label[locale]}</Text>
              <Text style={styles.layoutSummary} numberOfLines={2}>{layout.summary[locale]}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{locale === 'fr' ? 'Sections de la vitrine' : 'Storefront sections'}</Text>
        <Text style={styles.sectionCount}>{selectedSections.size}</Text>
      </View>
      <View style={styles.sections}>
        {selectedLayout.sections.map((key) => {
          const label = BUSINESS_EXPERIENCE_SECTION_LABELS[key];
          const selected = selectedSections.has(key);
          return (
            <TouchableOpacity
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: key === 'intro' }}
              onPress={() => toggleSection(key)}
              disabled={key === 'intro'}
              style={[styles.sectionChip, selected && styles.sectionChipSelected, key === 'intro' && styles.sectionChipRequired]}
            >
              <Text style={[styles.sectionChipText, selected && styles.sectionChipTextSelected]}>
                {selected ? '✓ ' : '+ '}{label[locale]}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={styles.layoutNote}>
        {locale === 'fr'
          ? `Structure sélectionnée : ${selectedLayout.label.fr}. Les sections seront rendues par les modules GoOn autorisés.`
          : `Selected structure: ${selectedLayout.label.en}. Sections are rendered with approved GoOn modules.`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 10 },
  layouts: { gap: 8, paddingBottom: 2, paddingRight: 8 },
  layoutOption: { width: 140, padding: 9, borderRadius: 10, borderWidth: 1, borderColor: TOKENS.color.light.border, backgroundColor: '#FFFFFF' },
  layoutOptionSelected: { borderWidth: 2, borderColor: TOKENS.color.brand, padding: 8, backgroundColor: '#F8F3FC' },
  layoutPreview: { height: 54, padding: 6, borderRadius: 6, backgroundColor: '#F0EEF2', gap: 4, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start', overflow: 'hidden' },
  layoutPreviewLine: { width: '46%', height: 8, borderRadius: 3, backgroundColor: '#C9C4D0' },
  layoutPreviewHero: { width: '100%', height: 19, backgroundColor: '#A8A1AA' },
  layoutPreviewAccent: { backgroundColor: TOKENS.color.brand },
  layoutPreviewSplit: { height: 14, backgroundColor: '#D8D3DD' },
  layoutTitle: { color: TOKENS.color.ink, fontSize: 11, fontWeight: '800', marginTop: 7 },
  layoutSummary: { color: TOKENS.color.inkSoft, fontSize: 9, lineHeight: 12, marginTop: 3, minHeight: 24 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 3 },
  sectionTitle: { color: TOKENS.color.ink, fontSize: 12, fontWeight: '800' },
  sectionCount: { color: TOKENS.color.inkSoft, fontSize: 10, fontWeight: '700' },
  sections: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  sectionChip: { minHeight: 30, justifyContent: 'center', paddingHorizontal: 9, borderRadius: 7, borderWidth: 1, borderColor: TOKENS.color.light.border, backgroundColor: '#FFFFFF' },
  sectionChipSelected: { borderColor: '#C9B6E3', backgroundColor: '#F8F3FC' },
  sectionChipRequired: { borderColor: TOKENS.color.brand, backgroundColor: '#F2EAFB' },
  sectionChipText: { color: TOKENS.color.inkSoft, fontSize: 10, fontWeight: '700' },
  sectionChipTextSelected: { color: TOKENS.color.brandPressed },
  layoutNote: { color: TOKENS.color.muted, fontSize: 10, lineHeight: 14, marginTop: 2 },
});
