import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
export { getCompanyCategoryVisual } from '../utils/companyCategoryVisual';

export function CompanyCategoryPhotoBadge({ visual }) {
  return (
    <View style={[styles.photoBadge, { backgroundColor: visual.accent }]}>
      <Text style={styles.photoBadgeIcon}>{visual.icon}</Text>
      <Text style={styles.photoBadgeLabel} numberOfLines={1}>{visual.label}</Text>
    </View>
  );
}

export function CompanyCategoryCover({ companyName, description, visual, fallbackDescription }) {
  return (
    <View style={[styles.cover, { backgroundColor: visual.background }]}>
      <View style={[
        styles.coverShape,
        visual.layout === 'split' && styles.coverShapeSplit,
        visual.layout === 'editorial' && styles.coverShapeEditorial,
        { backgroundColor: visual.shape },
      ]} />
      <View style={styles.coverContent}>
        <Text style={[styles.coverKicker, { color: visual.accent }]} numberOfLines={1}>
          {visual.label}
        </Text>
        <Text style={[styles.coverName, { color: visual.text }]} numberOfLines={2}>{companyName}</Text>
        <Text style={[styles.coverDescription, { color: visual.muted }]} numberOfLines={2}>
          {description || fallbackDescription}
        </Text>
      </View>
      <View style={[styles.coverIconTile, { backgroundColor: visual.accent }]}>
        <Text style={styles.coverIcon}>{visual.icon}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {
    height: 230,
    marginHorizontal: 16,
    padding: 20,
    borderRadius: 16,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  coverShape: {
    position: 'absolute',
    top: -34,
    right: -54,
    width: 170,
    height: 300,
    opacity: 0.72,
    transform: [{ rotate: '24deg' }],
  },
  coverShapeSplit: { right: 60, width: 130, borderRadius: 12, transform: [{ rotate: '0deg' }] },
  coverShapeEditorial: { top: 0, right: 0, width: 92, height: 230, borderRadius: 0, transform: [{ rotate: '0deg' }] },
  coverContent: { flex: 1, zIndex: 1 },
  coverKicker: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', marginBottom: 8 },
  coverName: { color: '#17161D', fontSize: 23, lineHeight: 28, fontWeight: '800', flexShrink: 1 },
  coverDescription: { color: '#4F4B55', fontSize: 12, lineHeight: 17, marginTop: 7 },
  coverIconTile: {
    width: 82,
    height: 92,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.6)',
    zIndex: 1,
  },
  coverIcon: { fontSize: 42 },
  photoBadge: {
    position: 'absolute',
    top: 14,
    left: 28,
    maxWidth: 300,
    minHeight: 32,
    paddingHorizontal: 11,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  photoBadgeIcon: { color: '#FFFFFF', fontSize: 15 },
  photoBadgeLabel: { color: '#FFFFFF', fontSize: 11, fontWeight: '700', flexShrink: 1 },
});