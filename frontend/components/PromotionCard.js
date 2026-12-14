import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowUpRight } from 'lucide-react-native';

/**
 * A promotion shown as a ticket: a stub on the left with the discount, and the
 * offer on the right. "What's new" and "For you" share this single card, so the
 * same promotion always looks the same.
 */
// One rail, one size: every card of "What's new" and "For you" uses these.
export const PROMOTION_CARD_WIDTH = 300;
export const PROMOTION_CARD_HEIGHT = 128;

const BARCODE = [2, 1, 3, 1, 2, 3, 1, 2, 1, 3, 2, 1, 3, 1, 2];

export default function PromotionCard({
  title,
  company,
  discountPercent = 0,
  eyebrow,
  onPress,
  accessibilityLabel,
  holeColor = '#F8F0FF',
}) {
  const discount = Number(discountPercent) || 0;

  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || `${eyebrow || 'Promotion'}: ${title}`}
    >
      <View style={styles.stub}>
        <Text style={styles.discount}>{discount > 0 ? `-${discount}%` : '%'}</Text>
        <Text style={styles.off}>{discount > 0 ? 'OFF' : 'DEAL'}</Text>
        <View style={styles.barcode}>
          {BARCODE.map((width, index) => (
            <View key={index} style={[styles.bar, { width }]} />
          ))}
        </View>
      </View>

      <View style={styles.body}>
        <View pointerEvents="none" style={[styles.hole, styles.holeTop, { backgroundColor: holeColor }]} />
        <View pointerEvents="none" style={[styles.hole, styles.holeBottom, { backgroundColor: holeColor }]} />
        <View pointerEvents="none" style={styles.glow} />

        <Text style={styles.eyebrow} numberOfLines={1}>{eyebrow || 'PROMOTION'}</Text>
        <Text style={styles.title} numberOfLines={2}>{title}</Text>
        {company ? <Text style={styles.company} numberOfLines={1}>{company}</Text> : null}

        <View style={styles.footer}>
          {discount > 0 ? <Text style={styles.upTo}>{`UP TO ${discount}% OFF`}</Text> : <View />}
          <View style={styles.arrow}>
            <ArrowUpRight size={14} color="#8B2FC9" strokeWidth={2.6} />
          </View>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: PROMOTION_CARD_WIDTH,
    height: PROMOTION_CARD_HEIGHT,
    flexDirection: 'row',
    borderRadius: 18,
    backgroundColor: '#8B2FC9',
    overflow: 'hidden',
  },
  cardPressed: { opacity: 0.92 },
  stub: {
    width: 92,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderRightWidth: 1.5,
    borderRightColor: '#E8DCF5',
    borderStyle: 'dashed',
  },
  discount: { color: '#F47732', fontSize: 22, fontWeight: '900', letterSpacing: -0.5 },
  off: { color: '#8B2FC9', fontSize: 10.5, fontWeight: '800', letterSpacing: 1.2 },
  barcode: { flexDirection: 'row', alignItems: 'flex-end', gap: 1.5, height: 20, marginTop: 10 },
  bar: { height: 20, backgroundColor: '#D9CFE6' },
  body: { flex: 1, minWidth: 0, paddingHorizontal: 14, paddingVertical: 12, justifyContent: 'center' },
  glow: {
    position: 'absolute',
    right: -34,
    top: -30,
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  hole: { position: 'absolute', left: -11, width: 22, height: 22, borderRadius: 11 },
  holeTop: { top: -11 },
  holeBottom: { bottom: -11 },
  eyebrow: { color: 'rgba(255,255,255,0.82)', fontSize: 9.5, fontWeight: '800', letterSpacing: 1.1 },
  title: { color: '#FFFFFF', fontSize: 16, lineHeight: 20, fontWeight: '900', marginTop: 3 },
  company: { color: 'rgba(255,255,255,0.78)', fontSize: 11.5, marginTop: 3 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  upTo: { color: '#FFD9C2', fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  arrow: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
});
