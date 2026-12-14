import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Easing, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AlertTriangle, ArrowLeft, Check, ChevronRight, Clock3, Heart, MapPin, Share2, Sparkles, Store, Ticket } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import * as Crypto from 'expo-crypto';
import { cancelGoOnRewardRedemption, getGoOnRewardOffer, redeemGoOnRewardOffer } from '../services/api';
import TopStrip from '../components/TopStrip';

const FAVORITES_KEY = 'goon_rewards_favorites';

function categoryLabel(company, french) {
  const raw = String(company?.categoryId || company?.categoryIds?.[0] || '').trim();
  if (!raw) return '';
  const words = raw.replace(/[-_]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export default function GoOnRewardDetailScreen({ route, navigation }) {
  const offerId = route?.params?.offerId;
  const { activeLanguage } = useLanguage();
  const { colors, isDark } = useTheme();
  const french = activeLanguage === 'fr';
  const palette = GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'];
  const styles = createStyles(colors, palette);
  const [offer, setOffer] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [reservation, setReservation] = useState(null);
  const [favorite, setFavorite] = useState(false);
  const success = useRef(new Animated.Value(0)).current;

  const copy = french ? {
    title: 'Récompense', back: 'Retour', points: 'GoOn Points', description: 'Description', conditions: 'Conditions d’utilisation',
    quantity: 'Quantité restante', validity: 'Validité', availability: 'Disponibilité', available: 'Disponible', soldOut: 'Épuisée',
    reserve: 'Réserver maintenant', insufficient: 'Points insuffisants', reserved: 'Déjà réservée', expired: 'Récompense expirée',
    reservedTitle: 'Récompense réservée', codeHint: 'Présente ce code en boutique avant expiration.', expiresIn: 'Expire dans',
    cancel: 'Annuler la réservation', cancelConfirm: 'Annuler cette réservation et récupérer tes points ?', cancelError: 'Impossible d’annuler cette réservation.',
    seeBusiness: 'Voir le commerce', share: 'Partager', shareMessage: 'Découvre cette récompense sur GoOn', similar: 'Récompenses similaires',
    hours: 'Horaires', address: 'Adresse', error: 'Impossible de charger cette récompense.', retry: 'Réessayer', reserveError: 'Impossible de réserver cette récompense.',
    reservedElsewhere: 'Une réservation active existe déjà pour cette récompense.', favorite: 'Ajouter aux favoris', unfavorite: 'Retirer des favoris',
    expiredReservation: 'Réservation expirée', pointsReturned: 'tes points seront rendus automatiquement.',
  } : {
    title: 'Reward', back: 'Back', points: 'GoOn Points', description: 'Description', conditions: 'Terms of use',
    quantity: 'Quantity left', validity: 'Validity', availability: 'Availability', available: 'Available', soldOut: 'Sold out',
    reserve: 'Reserve now', insufficient: 'Not enough points', reserved: 'Already reserved', expired: 'Reward expired',
    reservedTitle: 'Reward reserved', codeHint: 'Show this code in store before it expires.', expiresIn: 'Expires in',
    cancel: 'Cancel reservation', cancelConfirm: 'Cancel this reservation and get your points back?', cancelError: 'Unable to cancel this reservation.',
    seeBusiness: 'View business', share: 'Share', shareMessage: 'Check out this reward on GoOn', similar: 'Similar rewards',
    hours: 'Opening hours', address: 'Address', error: 'Unable to load this reward.', retry: 'Retry', reserveError: 'Unable to reserve this reward.',
    reservedElsewhere: 'An active reservation already exists for this reward.', favorite: 'Add to favourites', unfavorite: 'Remove from favourites',
    expiredReservation: 'Reservation expired', pointsReturned: 'your points are returned automatically.',
  };

  const load = useCallback(async () => {
    if (!offerId) { setError(copy.error); setLoading(false); return; }
    setLoading(true);
    try {
      const result = await getGoOnRewardOffer(offerId);
      if (!result) throw new Error(copy.error);
      setOffer(result);
      setReservation(result.reservation || null);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || copy.error);
    } finally { setLoading(false); }
  }, [offerId, copy.error]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // The clock only ticks while a reservation is displayed, to avoid useless renders.
  useEffect(() => {
    if (!reservation) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [reservation]);

  useEffect(() => {
    AsyncStorage.getItem(FAVORITES_KEY).then((raw) => {
      try { setFavorite(JSON.parse(raw || '[]').includes(String(offerId))); } catch (_) { setFavorite(false); }
    }).catch(() => {});
  }, [offerId]);

  const toggleFavorite = async () => {
    const next = !favorite;
    setFavorite(next);
    try {
      const raw = await AsyncStorage.getItem(FAVORITES_KEY);
      const list = new Set(JSON.parse(raw || '[]').map(String));
      if (next) list.add(String(offerId)); else list.delete(String(offerId));
      await AsyncStorage.setItem(FAVORITES_KEY, JSON.stringify([...list]));
    } catch (_) { setFavorite(!next); }
  };

  const share = async () => {
    try {
      await Share.share({ message: `${copy.shareMessage}: ${offer?.title || copy.title} — ${offer?.company?.name || 'GoOn'}` });
    } catch (_) {}
  };

  const remaining = reservation ? new Date(reservation.expiresAt).getTime() - now : 0;
  const reservationExpired = Boolean(reservation) && remaining <= 0;
  const seconds = Math.max(0, Math.floor(remaining / 1000));
  const countdown = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const availablePoints = Number(offer?.availablePoints ?? NaN);
  const soldOut = offer?.quantityRemaining === 0;
  const expiredOffer = offer?.expiresAt ? new Date(offer.expiresAt).getTime() <= now : false;
  const affordable = Boolean(offer) && !Number.isNaN(availablePoints) && availablePoints >= Number(offer.pointsCost || 0);
  const canReserve = Boolean(offer) && !reservation && !soldOut && !expiredOffer && affordable;
  const showSuccess = () => {
    success.setValue(0);
    Animated.spring(success, { toValue: 1, useNativeDriver: true, friction: 6 }).start();
  };

  const reserve = () => {
    if (!offer || busy) return;
    Alert.alert(copy.reserve, `${offer.title}\n${Number(offer.pointsCost).toLocaleString(french ? 'fr-FR' : 'en-US')} ${copy.points}`, [
      { text: french ? 'Annuler' : 'Cancel', style: 'cancel' },
      { text: copy.reserve, onPress: async () => {
        setBusy(true);
        try {
          const result = await redeemGoOnRewardOffer(offer._id, Crypto.randomUUID());
          if (!result?.redemptionCode) {
            Alert.alert(copy.title, copy.reservedElsewhere);
            await load();
            return;
          }
          setReservation({ _id: result.redemptionId, expiresAt: result.expiresAt, redemptionCode: result.redemptionCode, pointsSpent: result.pointsSpent });
          showSuccess();
        } catch (reserveError) {
          Alert.alert(copy.title, reserveError?.response?.data?.error || reserveError?.message || copy.reserveError);
        } finally { setBusy(false); }
      } },
    ]);
  };

  const cancel = () => {
    if (!reservation || busy) return;
    Alert.alert(copy.cancel, copy.cancelConfirm, [
      { text: french ? 'Non' : 'No', style: 'cancel' },
      { text: copy.cancel, style: 'destructive', onPress: async () => {
        setBusy(true);
        try {
          await cancelGoOnRewardRedemption(reservation._id);
          setReservation(null);
          await load();
        } catch (cancelError) {
          Alert.alert(copy.title, cancelError?.response?.data?.error || copy.cancelError);
        } finally { setBusy(false); }
      } },
    ]);
  };

  const openBusiness = () => {
    const companyId = offer?.company?._id;
    if (!companyId) return;
    navigation.navigate('MainTabs', { screen: 'CompanyHome', params: { screen: 'CompanyOverview', params: { companyId: String(companyId) } } });
  };

  const primaryLabel = soldOut ? copy.soldOut : expiredOffer ? copy.expired : reservation ? (reservationExpired ? copy.expiredReservation : copy.reserved)
    : affordable ? copy.reserve : copy.insufficient;
  const primaryDisabled = Boolean(reservation) || soldOut || expiredOffer || !offer || busy || !affordable;

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <TopStrip color={colors.surface} />
      <View style={styles.header}>
        <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={copy.back} style={styles.iconButton}><ArrowLeft size={20} color={colors.text} /></Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>{offer?.title || copy.title}</Text>
        <Pressable onPress={share} accessibilityRole="button" accessibilityLabel={copy.share} style={styles.iconButton}><Share2 size={19} color={colors.text} /></Pressable>
      </View>
      {loading ? <ActivityIndicator style={styles.loader} color={colors.pink} /> : error ? (
        <View style={styles.state}><AlertTriangle size={28} color={colors.muted} /><Text style={styles.stateText}>{error}</Text>
          <Pressable onPress={load} accessibilityRole="button" style={styles.primary}><Text style={styles.primaryText}>{copy.retry}</Text></Pressable></View>
      ) : offer ? (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.hero}>
            <View style={styles.heroLogo}><Store size={34} color={colors.tintText} /></View>
            <View style={styles.heroCopy}>
              <Text style={styles.brand}>{offer.company?.name || 'GoOn'}</Text>
              <Text style={styles.offerTitle}>{offer.title}</Text>
              {categoryLabel(offer.company, french) ? <Text style={styles.category}>{categoryLabel(offer.company, french)}</Text> : null}
            </View>
            <Pressable onPress={toggleFavorite} accessibilityRole="button" accessibilityLabel={favorite ? copy.unfavorite : copy.favorite} style={styles.favorite}>
              <Heart size={19} color={favorite ? colors.pink : colors.muted} fill={favorite ? colors.pink : 'transparent'} />
            </Pressable>
          </View>

          <View style={styles.costCard}>
            <View>
              <Text style={styles.costLabel}>{copy.points}</Text>
              <Text style={styles.cost}>{Number(offer.pointsCost).toLocaleString(french ? 'fr-FR' : 'en-US')}</Text>
            </View>
            <View style={styles.costMeta}>
              <Text style={styles.costMetaLine}>{copy.availability} : <Text style={styles.costMetaStrong}>{soldOut ? copy.soldOut : expiredOffer ? copy.expired : copy.available}</Text></Text>
              {offer.quantityRemaining != null ? <Text style={styles.costMetaLine}>{copy.quantity} : {offer.quantityRemaining}</Text> : null}
              {offer.expiresAt ? <Text style={styles.costMetaLine}>{copy.validity} : {new Date(offer.expiresAt).toLocaleDateString(french ? 'fr-FR' : 'en-US')}</Text> : null}
            </View>
          </View>

          {reservation && !reservationExpired ? <Animated.View style={[styles.reservationCard, { transform: [{ scale: success.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }] }]}>
            <View style={styles.reservationHead}><Check size={18} color={colors.green} /><Text style={styles.reservationTitle}>{copy.reservedTitle}</Text></View>
            <Text style={styles.code}>{reservation.redemptionCode}</Text>
            <Text style={styles.reservationHint}>{copy.codeHint}</Text>
            <View style={styles.timerRow}><Clock3 size={15} color={colors.muted} /><Text style={styles.timerText}>{copy.expiresIn} {countdown}</Text></View>
            <Pressable onPress={cancel} disabled={busy} accessibilityRole="button" accessibilityLabel={copy.cancel} style={styles.secondary}><Text style={styles.secondaryText}>{copy.cancel}</Text></Pressable>
          </Animated.View> : null}
          {reservationExpired ? <View style={styles.expiredCard}><AlertTriangle size={16} color={colors.muted} /><Text style={styles.expiredText}>{copy.expiredReservation} — {copy.pointsReturned}</Text></View> : null}

          <Text style={styles.sectionTitle}>{copy.description}</Text>
          <Text style={styles.body}>{offer.description || '—'}</Text>
          {offer.conditions ? <><Text style={styles.sectionTitle}>{copy.conditions}</Text><Text style={styles.body}>{offer.conditions}</Text></> : null}

          <View style={styles.businessCard}>
            <Text style={styles.sectionTitle}>{offer.company?.name || 'GoOn'}</Text>
            {offer.company?.openingHours ? <View style={styles.infoRow}><Clock3 size={15} color={colors.muted} /><Text style={styles.infoText}>{copy.hours} : {offer.company.openingHours}</Text></View> : null}
            {offer.company?.address || offer.company?.city ? <View style={styles.infoRow}><MapPin size={15} color={colors.muted} /><Text style={styles.infoText}>{[offer.company?.address, offer.company?.city].filter(Boolean).join(', ')}</Text></View> : null}
            <Pressable onPress={openBusiness} accessibilityRole="button" accessibilityLabel={copy.seeBusiness} style={styles.linkRow}><Text style={styles.linkText}>{copy.seeBusiness}</Text><ChevronRight size={16} color={colors.tintText} /></Pressable>
          </View>

          <Pressable onPress={share} accessibilityRole="button" accessibilityLabel={copy.share} style={styles.secondary}><Share2 size={15} color={colors.text} /><Text style={styles.secondaryText}>{copy.share}</Text></Pressable>

          {offer.similar?.length ? <><Text style={styles.sectionTitle}>{copy.similar}</Text>
            {offer.similar.map((row) => <Pressable key={String(row._id)} onPress={() => navigation.push('GoOnRewardDetail', { offerId: String(row._id) })} accessibilityRole="button" style={styles.similarRow}>
              <View style={styles.similarIcon}><Ticket size={16} color={colors.tintText} /></View>
              <Text style={styles.similarTitle} numberOfLines={1}>{row.title}</Text>
              <Text style={styles.similarCost}>{Number(row.pointsCost).toLocaleString(french ? 'fr-FR' : 'en-US')} pts</Text>
              <ChevronRight size={16} color={colors.muted} />
            </Pressable>)}</> : null}
        </ScrollView>
      ) : null}
      {!loading && !error && offer ? <View style={styles.bottomBar}>
        <Pressable onPress={reserve} disabled={primaryDisabled} accessibilityRole="button" accessibilityLabel={primaryLabel} accessibilityState={{ disabled: primaryDisabled }} style={[styles.primary, primaryDisabled && styles.primaryDisabled]}>
          <Sparkles size={16} color="#FFFFFF" />
          <Text style={styles.primaryText}>{busy ? '…' : primaryLabel}</Text>
        </Pressable>
      </View> : null}
    </SafeAreaView>
  );
}

function createStyles(colors, palette) {
  const border = colors.border;
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.background },
    header: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm, paddingHorizontal: GOON_DESIGN_TOKENS.spacing.md, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: border },
    iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.surfaceRaised },
    headerTitle: { flex: 1, color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '800' },
    loader: { marginTop: GOON_DESIGN_TOKENS.spacing.xl },
    state: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: GOON_DESIGN_TOKENS.spacing.md, padding: GOON_DESIGN_TOKENS.spacing.xl },
    stateText: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.body, textAlign: 'center', lineHeight: 23 },
    content: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: GOON_DESIGN_TOKENS.spacing.md, paddingBottom: 120, gap: GOON_DESIGN_TOKENS.spacing.md },
    hero: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm, padding: GOON_DESIGN_TOKENS.spacing.md, borderRadius: GOON_DESIGN_TOKENS.radius.panel, backgroundColor: colors.surface, borderWidth: 1, borderColor: border },
    heroLogo: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center', borderRadius: GOON_DESIGN_TOKENS.radius.card, backgroundColor: colors.tint },
    heroCopy: { flex: 1, gap: 3 },
    brand: { color: colors.tintText, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '800' },
    offerTitle: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.section, fontWeight: '800' },
    category: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption },
    favorite: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.surfaceRaised },
    costCard: { flexDirection: 'row', justifyContent: 'space-between', gap: GOON_DESIGN_TOKENS.spacing.md, padding: GOON_DESIGN_TOKENS.spacing.md, borderRadius: GOON_DESIGN_TOKENS.radius.card, backgroundColor: colors.surface, borderWidth: 1, borderColor: border },
    costLabel: { color: colors.muted, fontSize: 11, fontWeight: '700' },
    cost: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.metric, fontWeight: '800' },
    costMeta: { flex: 1, alignItems: 'flex-end', gap: 3 },
    costMetaLine: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption },
    costMetaStrong: { color: colors.text, fontWeight: '700' },
    reservationCard: { padding: GOON_DESIGN_TOKENS.spacing.lg, borderRadius: GOON_DESIGN_TOKENS.radius.panel, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.green, gap: GOON_DESIGN_TOKENS.spacing.xs },
    reservationHead: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.xs },
    reservationTitle: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '800' },
    code: { color: colors.text, fontSize: 30, fontWeight: '800', letterSpacing: 3, textAlign: 'center', marginVertical: GOON_DESIGN_TOKENS.spacing.xs },
    reservationHint: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption, textAlign: 'center' },
    timerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: GOON_DESIGN_TOKENS.spacing.xs, marginTop: GOON_DESIGN_TOKENS.spacing.xs },
    timerText: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '700' },
    expiredCard: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.xs, padding: GOON_DESIGN_TOKENS.spacing.sm, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.surfaceRaised },
    expiredText: { flex: 1, color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption },
    sectionTitle: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.subtitle, fontWeight: '800', marginTop: GOON_DESIGN_TOKENS.spacing.xs },
    body: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.body, lineHeight: 23 },
    businessCard: { padding: GOON_DESIGN_TOKENS.spacing.md, borderRadius: GOON_DESIGN_TOKENS.radius.card, backgroundColor: colors.surface, borderWidth: 1, borderColor: border, gap: GOON_DESIGN_TOKENS.spacing.xs },
    infoRow: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.xs },
    infoText: { flex: 1, color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption },
    linkRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
    linkText: { color: colors.tintText, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '700' },
    similarRow: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm, minHeight: 56, paddingHorizontal: GOON_DESIGN_TOKENS.spacing.sm, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.surface, borderWidth: 1, borderColor: border },
    similarIcon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.tint },
    similarTitle: { flex: 1, color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '700' },
    similarCost: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '700' },
    bottomBar: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: GOON_DESIGN_TOKENS.spacing.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: border },
    primary: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.pink, paddingHorizontal: GOON_DESIGN_TOKENS.spacing.md },
    primaryDisabled: { opacity: 0.45 },
    primaryText: { color: '#FFFFFF', fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '800' },
    secondary: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: GOON_DESIGN_TOKENS.radius.control, borderWidth: 1, borderColor: border },
    secondaryText: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '700' },
  });
}
