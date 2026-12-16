import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { BUSINESS_DESIGN_PRESETS, getBusinessDesignPreset } from '../utils/businessDesignPresets';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';

const TOKENS = GOON_DESIGN_TOKENS;

export default function CompanyDesignPicker({
  selectedId,
  recommendedId,
  onSelect,
  language = 'en',
  companyName,
  description,
  location,
  categoryIcon = '🏢',
  categoryVisual,
}) {
  const locale = language === 'fr' ? 'fr' : 'en';
  const { width: windowWidth } = useWindowDimensions();
  const previewWidth = Math.max(280, Math.min(windowWidth - 80, 720));
  const activeId = BUSINESS_DESIGN_PRESETS[selectedId] ? selectedId : 'signature';
  const activePreset = BUSINESS_DESIGN_PRESETS[activeId];
  const activeVisual = getBusinessDesignPreset(activeId, categoryVisual);
  const previewName = companyName?.trim() || (locale === 'fr' ? 'Votre entreprise' : 'Your business');
  const previewDescription = description?.trim() || activePreset.description[locale];

  return (
    <View style={styles.container}>
      <View style={[
        styles.preview,
        { width: previewWidth, backgroundColor: activeVisual.background },
      ]}>
        <View style={[
          styles.previewShape,
          activePreset.layout === 'split' && styles.previewShapeSplit,
          activePreset.layout === 'editorial' && styles.previewShapeEditorial,
          { backgroundColor: activeVisual.shape },
        ]} />
        <View style={styles.previewHeader}>
          <View style={[styles.previewIcon, { backgroundColor: activeVisual.accent }]}>
            <Text style={styles.previewIconText}>{categoryIcon}</Text>
          </View>
          <View style={styles.previewBrand}>
            <Text style={[styles.previewBrandName, { color: activeVisual.text }]} numberOfLines={1}>{previewName}</Text>
            <Text style={[styles.previewBrandMeta, { color: activeVisual.muted }]} numberOfLines={1}>
              {location?.trim() || (locale === 'fr' ? 'Profil entreprise' : 'Business profile')}
            </Text>
          </View>
          <Text style={[styles.previewBrandMark, { color: activeVisual.accent }]}>goon</Text>
        </View>

        <View style={styles.previewContent}>
          <Text style={[styles.previewKicker, { color: activeVisual.accent }]}>
            {activePreset.label[locale]}{activeId === recommendedId ? ` · ${locale === 'fr' ? 'Recommandé' : 'Recommended'}` : ''}
          </Text>
          <Text style={[styles.previewTitle, { color: activeVisual.text }]} numberOfLines={2}>{previewName}</Text>
          <Text style={[styles.previewDescription, { color: activeVisual.muted }]} numberOfLines={3}>
            {previewDescription}
          </Text>
          <View style={styles.previewActions}>
            <View style={[styles.previewButton, { backgroundColor: activeVisual.accent }]}>
              <Text style={styles.previewButtonText}>{locale === 'fr' ? 'Découvrir' : 'Explore'}</Text>
            </View>
            <Text style={[styles.previewSecondaryAction, { color: activeVisual.accent }]}>
              {locale === 'fr' ? 'Services' : 'Services'}
            </Text>
          </View>
        </View>

        <View style={styles.previewFooter}>
          <View style={[styles.previewFooterLine, { backgroundColor: activeVisual.shape }]} />
          <View style={[styles.previewFooterLineShort, { backgroundColor: activeVisual.accent }]} />
          <Text style={[styles.previewFooterLabel, { color: activeVisual.muted }]}>
            {locale === 'fr' ? 'Aperçu de la vitrine' : 'Storefront preview'}
          </Text>
        </View>
      </View>

      <View style={styles.selectionHeader}>
        <Text style={styles.selectionTitle}>{locale === 'fr' ? 'Choisir un style' : 'Choose a style'}</Text>
        {recommendedId && (
          <Text style={styles.selectionHint}>
            {locale === 'fr' ? 'Recommandation selon le secteur' : 'Recommended for this business type'}
          </Text>
        )}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.options}>
        {Object.entries(BUSINESS_DESIGN_PRESETS).map(([id, preset]) => {
          const visual = getBusinessDesignPreset(id, categoryVisual);
          const selected = id === activeId;
          return (
            <TouchableOpacity
              key={id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`${preset.label[locale]}${id === recommendedId ? (locale === 'fr' ? ', recommandé' : ', recommended') : ''}`}
              onPress={() => onSelect(id)}
              activeOpacity={0.82}
              style={[styles.option, selected && { borderColor: visual.accent, backgroundColor: visual.background }]}
            >
              <View style={styles.swatches}>
                <View style={[styles.swatch, { backgroundColor: visual.accent }]} />
                <View style={[styles.swatch, { backgroundColor: visual.background }]} />
                <View style={[styles.swatch, { backgroundColor: visual.shape }]} />
              </View>
              <Text style={[styles.optionTitle, selected && { color: visual.text }]} numberOfLines={1}>
                {preset.label[locale]}
              </Text>
              {id === recommendedId && (
                <Text style={styles.recommended} numberOfLines={1}>
                  {locale === 'fr' ? 'RECOMMANDÉ' : 'RECOMMENDED'}
                </Text>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 12 },
  preview: { minHeight: 248, alignSelf: 'center', borderRadius: 16, padding: 16, overflow: 'hidden', justifyContent: 'space-between' },
  previewShape: { position: 'absolute', right: -46, top: -46, width: 190, height: 320, borderRadius: 72, transform: [{ rotate: '24deg' }] },
  previewShapeSplit: { right: 28, top: -16, width: 76, height: 300, borderRadius: 12, transform: [{ rotate: '0deg' }] },
  previewShapeEditorial: { right: 0, top: 0, width: 44, height: '100%', borderRadius: 0, transform: [{ rotate: '0deg' }] },
  previewHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, zIndex: 1 },
  previewIcon: { width: 42, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  previewIconText: { fontSize: 22 },
  previewBrand: { flex: 1 },
  previewBrandName: { fontSize: 13, fontWeight: '800' },
  previewBrandMeta: { fontSize: 10, marginTop: 2 },
  previewBrandMark: { fontSize: 13, fontWeight: '900' },
  previewContent: { maxWidth: '90%', marginTop: 16, zIndex: 1 },
  previewKicker: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  previewTitle: { fontSize: 24, lineHeight: 29, fontWeight: '800', marginTop: 6 },
  previewDescription: { fontSize: 12, lineHeight: 17, marginTop: 5 },
  previewActions: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 12 },
  previewButton: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 8 },
  previewButtonText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  previewSecondaryAction: { fontSize: 11, fontWeight: '700' },
  previewFooter: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 14, zIndex: 1 },
  previewFooterLine: { width: 26, height: 3, borderRadius: 2 },
  previewFooterLineShort: { width: 12, height: 3, borderRadius: 2 },
  previewFooterLabel: { fontSize: 9, marginLeft: 3 },
  selectionHeader: { paddingHorizontal: 2 },
  selectionTitle: { color: TOKENS.color.ink, fontSize: TOKENS.type.body, fontWeight: '800' },
  selectionHint: { color: TOKENS.color.inkSoft, fontSize: 10, marginTop: 2 },
  options: { gap: 8, paddingBottom: 2, paddingRight: 8 },
  option: { width: 112, minHeight: 68, padding: 8, borderRadius: 10, borderWidth: 1, borderColor: TOKENS.color.light.border, backgroundColor: TOKENS.color.light.surface },
  swatches: { flexDirection: 'row', gap: 5, marginBottom: 7 },
  swatch: { width: 13, height: 13, borderRadius: 7, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)' },
  optionTitle: { color: TOKENS.color.ink, fontSize: 11, fontWeight: '800' },
  recommended: { color: TOKENS.color.success, fontSize: 7, fontWeight: '800', marginTop: 3 },
});