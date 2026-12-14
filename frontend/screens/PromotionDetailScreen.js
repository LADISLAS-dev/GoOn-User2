import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ArrowRight, CalendarClock, ChevronLeft, Tag } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { navigateToCompany } from '../navigation/navigationRef';
import { getNotifiedPromotionDetail, getPublicPromotionDetail, recordNotificationInteraction, recordPromotionView } from '../services/api';
import { useLanguage } from '../context/LanguageContext';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';

function formatCurrency(minor, currency, language) {
  const amount = Number(minor || 0) / 100;
  try {
    return new Intl.NumberFormat(language === 'fr' ? 'fr-FR' : 'en-US', { style: 'currency', currency }).format(amount);
  } catch (_) {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

export default function PromotionDetailScreen({ route, navigation }) {
  const { language } = useLanguage();
  const isFrench = String(language || '').startsWith('fr');
  const promotionId = String(route?.params?.promotionId || '');
  const notificationId = String(route?.params?.notificationId || '');
  const fromDiscovery = route?.params?.source === 'discovery';
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    (fromDiscovery ? getPublicPromotionDetail(promotionId) : getNotifiedPromotionDetail(promotionId))
      .then((result) => { if (active) { setDetail(result); if (result?.promotion) recordPromotionView(promotionId).catch(() => {}); } })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [promotionId, fromDiscovery]);

  const promotion = detail?.promotion;
  const business = detail?.business;
  const imageUri = resolveAvatarUri(business?.logo, API_URL);
  const startsAt = promotion?.startsAt ? new Date(promotion.startsAt) : null;
  const expiresAt = promotion?.expiresAt ? new Date(promotion.expiresAt) : null;
  const dateLocale = isFrench ? 'fr-FR' : 'en-US';
  const useOffer = () => {
    if (!promotion?.canRedeem || !business?.id) return;
    if (notificationId) recordNotificationInteraction(notificationId, 'destination_requested', { source: 'center' }).catch(() => {});
    navigateToCompany(business.id, { promoCode: promotion.code, targetType: 'PROMOTION' });
  };

  if (loading) return <SafeAreaView style={styles.centered}><ActivityIndicator color="#8B2FC9" /></SafeAreaView>;
  if (error || !promotion || !business) {
    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={isFrench ? 'Retour' : 'Back'}><ChevronLeft size={20} color="#19171D" /></TouchableOpacity>
          <Text style={styles.headerTitle}>{isFrench ? 'Offre' : 'Offer'}</Text>
          <View style={styles.headerSpacer} />
        </View>
        <View style={styles.centered}><Text style={styles.errorText}>{isFrench ? 'Cette offre n’est plus disponible.' : 'This offer is no longer available.'}</Text></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={isFrench ? 'Retour' : 'Back'}><ChevronLeft size={20} color="#19171D" /></TouchableOpacity>
        <Text style={styles.headerTitle}>{isFrench ? 'Offre' : 'Offer'}</Text>
        <View style={styles.headerSpacer} />
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.ticketCard}>
          <View style={styles.heroWrap}>
            {imageUri
              ? <Image source={{ uri: imageUri }} style={styles.hero} resizeMode="cover" />
              : <View style={[styles.hero, styles.heroFallback]}><Tag size={34} color="#8B2FC9" /></View>}
            {Number(promotion.discountPercent) > 0 ? (
              <View style={styles.discountBadge}>
                <Text style={styles.discountBadgeLabel}>{isFrench ? 'JUSQU’À' : 'SAVE'}</Text>
                <Text style={styles.discountBadgeText}>−{promotion.discountPercent}%</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.ticketBody}>
            <View style={styles.offerMark}>
              <Tag size={13} color="#8B2FC9" />
              <Text style={styles.offerMarkText}>{isFrench ? 'OFFRE EXCLUSIVE' : 'EXCLUSIVE OFFER'}</Text>
            </View>
            <Text style={styles.title}>{promotion.title}</Text>
            <Text style={styles.businessName}>{business.name}</Text>

            <View style={styles.ticketDivider}>
              <View style={styles.ticketCutoutLeft} />
              <View style={styles.ticketCutoutRight} />
            </View>

            <View style={styles.codePanel}>
              <Text style={styles.codeLabel}>{isFrench ? 'Code promotionnel' : 'Promotion code'}</Text>
              <Text style={styles.code} selectable>{promotion.code}</Text>
            </View>

            <View style={styles.conditions}>
              {Number(promotion.minSubtotalMinor) > 0 ? (
                <View style={styles.conditionRow}><Text style={styles.conditionLabel}>{isFrench ? 'Minimum d’achat' : 'Minimum spend'}</Text><Text style={styles.conditionValue}>{formatCurrency(promotion.minSubtotalMinor, promotion.currency, language)}</Text></View>
              ) : null}
              {Number(promotion.maxDiscountMinor) > 0 ? (
                <View style={styles.conditionRow}><Text style={styles.conditionLabel}>{isFrench ? 'Remise maximale' : 'Maximum discount'}</Text><Text style={styles.conditionValue}>{formatCurrency(promotion.maxDiscountMinor, promotion.currency, language)}</Text></View>
              ) : null}
              {startsAt ? (
                <View style={styles.conditionRow}><Text style={styles.conditionLabel}>{isFrench ? 'Début' : 'Starts'}</Text><Text style={styles.conditionValue}>{startsAt.toLocaleDateString(dateLocale)}</Text></View>
              ) : null}
              {expiresAt ? (
                <View style={styles.conditionRow}><Text style={styles.conditionLabel}>{isFrench ? 'Expiration' : 'Expires'}</Text><Text style={styles.conditionValue}>{expiresAt.toLocaleDateString(dateLocale)}</Text></View>
              ) : null}
            </View>

            {promotion.canRedeem ? null : (
              <View style={styles.unavailablePanel}>
                <CalendarClock size={16} color="#B4491F" />
                <Text style={styles.unavailableText}>{startsAt && startsAt > new Date()
                  ? (isFrench ? `Disponible à partir du ${startsAt.toLocaleDateString(dateLocale)}` : `Available from ${startsAt.toLocaleDateString(dateLocale)}`)
                  : (isFrench ? 'Cette offre ne peut plus être utilisée.' : 'This offer can no longer be used.')}</Text>
              </View>
            )}
          </View>
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <TouchableOpacity onPress={useOffer} disabled={!promotion.canRedeem} style={[styles.button, !promotion.canRedeem && styles.buttonDisabled]} accessibilityRole="button">
          <Text style={styles.buttonText}>{isFrench ? 'Utiliser cette offre' : 'Use this offer'}</Text>
          <ArrowRight size={17} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F7F2FB' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#F7F2FB' },
  errorText: { color: '#68636F', fontSize: 13, textAlign: 'center' },
  header: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  backButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: '#FFFFFF' },
  headerTitle: { color: '#19171D', fontSize: 14, fontWeight: '800' },
  headerSpacer: { width: 38 },
  content: { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 24 },
  ticketCard: { borderRadius: 22, backgroundColor: '#FFFFFF', overflow: 'hidden', borderWidth: 1, borderColor: '#EBDFF7', elevation: 3, shadowColor: '#2A1B3D', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.08, shadowRadius: 16 },
  heroWrap: { position: 'relative' },
  hero: { width: '100%', aspectRatio: 1.55, backgroundColor: '#EDE4F7' },
  heroFallback: { alignItems: 'center', justifyContent: 'center' },
  discountBadge: { position: 'absolute', right: 14, bottom: -30, width: 82, height: 82, borderRadius: 41, alignItems: 'center', justifyContent: 'center', backgroundColor: '#8B2FC9', borderWidth: 4, borderColor: '#FFFFFF' },
  discountBadgeLabel: { color: 'rgba(255,255,255,0.82)', fontSize: 8, lineHeight: 10, fontWeight: '900', letterSpacing: 0.5 },
  discountBadgeText: { color: '#FFFFFF', fontSize: 18, lineHeight: 22, fontWeight: '900' },
  ticketBody: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 16 },
  offerMark: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8, marginTop: 0 },
  offerMarkText: { color: '#8B2FC9', fontSize: 9, lineHeight: 12, fontWeight: '900', letterSpacing: 0.7 },
  title: { maxWidth: '78%', color: '#19171D', fontSize: 24, lineHeight: 29, fontWeight: '900', marginTop: 0 },
  businessName: { color: '#68636F', fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 6 },
  ticketDivider: { height: 1, marginTop: 18, marginBottom: 14, borderTopWidth: 1, borderStyle: 'dashed', borderColor: '#D9C6EE' },
  ticketCutoutLeft: { position: 'absolute', left: -25, top: -10, width: 20, height: 20, borderRadius: 10, backgroundColor: '#F7F2FB' },
  ticketCutoutRight: { position: 'absolute', right: -25, top: -10, width: 20, height: 20, borderRadius: 10, backgroundColor: '#F7F2FB' },
  codePanel: { minHeight: 72, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: '#C9A8E6', backgroundColor: '#FAF5FE' },
  codeLabel: { color: '#8A7F96', fontSize: 10, lineHeight: 14, fontWeight: '700' },
  code: { color: '#19171D', fontSize: 20, lineHeight: 24, fontWeight: '900', letterSpacing: 1.3, marginTop: 4 },
  conditions: { marginTop: 14, borderRadius: 14, backgroundColor: '#F7F2FB', overflow: 'hidden' },
  conditionRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: '#ECE2F6' },
  conditionLabel: { color: '#8A7F96', fontSize: 11, fontWeight: '700' },
  conditionValue: { flexShrink: 1, color: '#19171D', fontSize: 12, lineHeight: 16, fontWeight: '900', textAlign: 'right' },
  unavailablePanel: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 11, marginTop: 18, borderRadius: 10, backgroundColor: '#FDEDE4' },
  unavailableText: { flex: 1, color: '#8A3B17', fontSize: 11, lineHeight: 16, fontWeight: '700' },
  footer: { paddingHorizontal: 18, paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#ECE2F6', backgroundColor: '#FFFFFF' },
  button: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, borderRadius: 12, paddingHorizontal: 16, backgroundColor: '#8B2FC9' },
  buttonDisabled: { opacity: 0.48 },
  buttonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
});