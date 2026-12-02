import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowRight } from 'lucide-react-native';
import { useUser } from '../context/UserContext';
import { useLanguage } from '../context/LanguageContext';
import { discoverCompanies } from '../services/api';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import BusinessLogo from './BusinessLogo';
import { useTheme } from '../context/ThemeContext';

export default function FollowedBusinessStrip({ onOpenCompany, onExplore, onViewAll }) {
  const { user, isGuest } = useUser();
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const { colors, isDark } = useTheme();
  const palette = GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'];
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(!isGuest);
  const [failed, setFailed] = useState(false);
  const request = useRef(0);

  const load = useCallback(async () => {
    const current = ++request.current;
    if (isGuest) {
      setItems([]);
      setLoading(false);
      setFailed(false);
      return;
    }
    setLoading(true);
    setFailed(false);
    try {
      const result = await discoverCompanies({ section: 'followed', limit: 12 });
      if (current === request.current) setItems(result.data || []);
    } catch (_) {
      if (current === request.current) {
        setItems([]);
        setFailed(true);
      }
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [isGuest, user?._id]);

  useFocusEffect(useCallback(() => {
    load();
    return () => { request.current += 1; };
  }, [load]));

  return (
    <View style={styles.section}>
      <View style={styles.heading}>
        <Text style={[styles.title, { color: palette.text }]}>{isFrench ? 'Mes boutiques' : 'My businesses'}</Text>
        <Pressable style={styles.action} onPress={failed ? load : items.length ? onViewAll : onExplore} accessibilityRole="button">
          <Text style={[styles.actionText, { color: colors.tintText }]}>{failed ? (isFrench ? 'Réessayer' : 'Retry') : items.length ? (isFrench ? 'Tout voir' : 'View all') : (isFrench ? 'Découvrir' : 'Discover')}</Text>
          <ArrowRight size={15} color={colors.tintText} />
        </Pressable>
      </View>
      {loading ? <ActivityIndicator color={GOON_DESIGN_TOKENS.color.brand} style={styles.loader} /> : items.length ? <FlatList
        horizontal
        showsHorizontalScrollIndicator={false}
        data={items}
        keyExtractor={(item) => String(item._id)}
        contentContainerStyle={styles.items}
        renderItem={({ item }) => <Pressable style={styles.item} onPress={() => onOpenCompany?.(item._id)} accessibilityRole="button" accessibilityLabel={item.name}>
          <BusinessLogo logo={item.logo} name={item.name} size={52} />
          <Text style={[styles.name, { color: palette.textMuted }]} numberOfLines={1} ellipsizeMode="tail">{item.name}</Text>
        </Pressable>}
      /> : <Text style={[styles.empty, { color: palette.textMuted }]}>{failed ? (isFrench ? 'Liste indisponible.' : 'Your list is unavailable.') : (isFrench ? 'Aucune boutique suivie.' : 'No followed businesses yet.')}</Text>}
    </View>
  );
}

const palette = GOON_DESIGN_TOKENS.color.light;
const styles = StyleSheet.create({
  section: { marginTop: 16, marginBottom: 4 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginHorizontal: 16, marginBottom: 8 },
  title: { flex: 1, color: palette.text, fontSize: 16, fontWeight: '600' },
  action: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 },
  actionText: { color: GOON_DESIGN_TOKENS.color.brand, fontSize: 12, fontWeight: '600' },
  items: { paddingHorizontal: 16, gap: 8 },
  item: { width: 80, height: 84, alignItems: 'center', gap: 8, paddingVertical: 4 },
  name: { color: palette.textMuted, fontSize: 11, lineHeight: 16, textAlign: 'center' },
  empty: { marginHorizontal: 16, paddingVertical: 4, color: palette.textMuted, fontSize: 13, lineHeight: 19 },
  loader: { marginVertical: 20 },
});