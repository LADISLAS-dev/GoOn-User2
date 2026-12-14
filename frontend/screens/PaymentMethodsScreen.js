import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Alert,
  Linking,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Check,
  ChevronLeft,
  CreditCard,
  Info,
  Plus,
  RotateCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react-native';
import GoonSwitch from '../components/GoonSwitch';
import ScreenStatusBar from '../components/ScreenStatusBar';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { useUser } from '../context/UserContext';
import {
  createMyCardSetupLink,
  getMyPaymentMethods,
  removeMyPaymentMethod,
  setMyDefaultPaymentMethod,
} from '../services/api';

const COLORS = {
  background: '#F8F0FF', surface: '#FFFFFF', border: '#EADCF7', text: '#1A1A2E',
  muted: '#6B6472', accent: '#8B2FC9', danger: '#A83232', success: '#157347',
  cardTop: '#8B2FC9', cardBottom: '#5B1C8A',
};

export default function PaymentMethodsScreen() {
  const navigation = useNavigation();
  const { isGuest } = useUser();
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const [cards, setCards] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isWorking, setIsWorking] = useState(false);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');

  const copy = isFrench
    ? {
        title: 'Mes cartes', subtitle: 'Cartes enregistrées pour vos achats.', cards: 'Cartes enregistrées',
        privacy: 'GoOn ne conserve pas les données de carte. Stripe peut garder les éléments requis par la loi.',
        empty: 'Aucune carte enregistrée.', emptyHint: 'Ajoutez une carte pour payer vos commandes en un geste.',
        refresh: 'Actualiser', add: 'Ajouter une carte', consentTitle: 'Réutilisation',
        consent: 'J’autorise GoOn à réutiliser cette carte pour mes futures commandes. Chaque commande sera confirmée avant capture.',
        consentHint: 'Activez l’autorisation pour ajouter une carte.',
        default: 'Par défaut', setDefault: 'Par défaut', remove: 'Supprimer',
        expiry: 'Expire', loading: 'Chargement…', busy: 'Ouverture…', error: 'Impossible de gérer cette carte.',
        removeTitle: 'Supprimer cette carte ?', removeBody: 'Elle ne sera plus disponible pour les prochains achats.',
        cancel: 'Annuler', confirm: 'Supprimer', signIn: 'Connectez-vous pour gérer vos cartes.',
      }
    : {
        title: 'My cards', subtitle: 'Cards saved for your purchases.', cards: 'Saved cards',
        privacy: 'GoOn does not store card details. Stripe may retain records required by law.',
        empty: 'No saved cards.', emptyHint: 'Add a card to pay your orders in one tap.',
        refresh: 'Refresh', add: 'Add a card', consentTitle: 'Card reuse',
        consent: 'I authorize GoOn to reuse this card for future orders. Each order will be confirmed before capture.',
        consentHint: 'Turn on the authorization to add a card.',
        default: 'Default', setDefault: 'Set as default', remove: 'Remove',
        expiry: 'Expires', loading: 'Loading…', busy: 'Opening…', error: 'Unable to manage this card.',
        removeTitle: 'Remove this card?', removeBody: 'It will no longer be available for future purchases.',
        cancel: 'Cancel', confirm: 'Remove', signIn: 'Sign in to manage your cards.',
      };

  const loadCards = useCallback(async () => {
    if (isGuest) {
      setCards([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      setCards(await getMyPaymentMethods());
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || copy.error);
    } finally {
      setIsLoading(false);
    }
  }, [copy.error, isGuest]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && navigation.isFocused()) {
        loadCards();
      }
    });

    return () => subscription.remove();
  }, [loadCards, navigation]);

  useFocusEffect(
    useCallback(() => {
      loadCards();
    }, [loadCards]),
  );

  const addCard = async () => {
    if (!consent || isWorking) return;
    setIsWorking(true);
    setError('');
    try {
      const result = await createMyCardSetupLink({ consent: true });
      if (!result?.url) throw new Error('Stripe setup URL missing');
      await Linking.openURL(result.url);
    } catch (setupError) {
      setError(setupError?.response?.data?.error || copy.error);
    } finally {
      setIsWorking(false);
    }
  };

  const chooseDefault = async (paymentMethodId) => {
    if (isWorking) return;
    setIsWorking(true);
    try {
      await setMyDefaultPaymentMethod(paymentMethodId);
      await loadCards();
    } catch (updateError) {
      setError(updateError?.response?.data?.error || copy.error);
    } finally {
      setIsWorking(false);
    }
  };

  const confirmRemove = (paymentMethodId) => {
    Alert.alert(copy.removeTitle, copy.removeBody, [
      { text: copy.cancel, style: 'cancel' },
      {
        text: copy.confirm,
        style: 'destructive',
        onPress: async () => {
          setIsWorking(true);
          try {
            await removeMyPaymentMethod(paymentMethodId);
            await loadCards();
          } catch (removeError) {
            setError(removeError?.response?.data?.error || copy.error);
          } finally {
            setIsWorking(false);
          }
        },
      },
    ]);
  };

  const renderCard = (card) => (
    <View key={card.id} style={styles.card}>
      <View pointerEvents="none" style={styles.cardGlowTop} />
      <View pointerEvents="none" style={styles.cardGlowBottom} />

      <View style={styles.cardTopRow}>
        <View style={styles.brandChip}>
          <CreditCard size={15} color="#FFFFFF" />
          <Text style={styles.brandText}>{String(card.brand || 'card').toUpperCase()}</Text>
        </View>
        {card.isDefault ? (
          <View style={styles.defaultPill}>
            <Check size={12} color={COLORS.accent} strokeWidth={3} />
            <Text style={styles.defaultPillText}>{copy.default}</Text>
          </View>
        ) : null}
      </View>

      <Text style={styles.cardNumber}>•••• {card.last4}</Text>

      <View style={styles.cardBottomRow}>
        <View>
          <Text style={styles.cardLabel}>{copy.expiry}</Text>
          <Text style={styles.cardExpiry}>{String(card.expMonth).padStart(2, '0')}/{card.expYear}</Text>
        </View>
        <View style={styles.cardActions}>
          {!card.isDefault ? (
            <TouchableOpacity
              disabled={isWorking}
              onPress={() => chooseDefault(card.id)}
              accessibilityRole="button"
              accessibilityLabel={copy.setDefault}
              style={styles.cardGhostBtn}
            >
              <Text style={styles.cardGhostText}>{copy.setDefault}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            disabled={isWorking}
            onPress={() => confirmRemove(card.id)}
            accessibilityRole="button"
            accessibilityLabel={copy.remove}
            style={styles.cardTrashBtn}
          >
            <Trash2 size={16} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            accessibilityRole="button"
            accessibilityLabel={isFrench ? 'Retour' : 'Back'}
            style={styles.iconButton}
          >
            <ChevronLeft size={20} color={COLORS.text} strokeWidth={2.4} />
          </TouchableOpacity>
          <View style={styles.headerCopy}>
            <Text style={styles.title}>{copy.title}</Text>
            <Text style={styles.subtitle}>{copy.subtitle}</Text>
          </View>
          <TouchableOpacity
            onPress={loadCards}
            disabled={isLoading || isWorking}
            accessibilityRole="button"
            accessibilityLabel={copy.refresh}
            style={styles.iconButton}
          >
            <RotateCw size={17} color={COLORS.accent} />
          </TouchableOpacity>
        </View>

        {isGuest ? <Text style={styles.empty}>{copy.signIn}</Text> : null}

        {!!error ? (
          <View style={styles.errorBox}>
            <Info size={15} color={COLORS.danger} />
            <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {isLoading ? <ActivityIndicator color={COLORS.accent} style={styles.loader} /> : null}

        {!isGuest && !isLoading && !cards.length ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}>
              <CreditCard size={22} color={COLORS.accent} />
            </View>
            <Text style={styles.emptyTitle}>{copy.empty}</Text>
            <Text style={styles.emptyHint}>{copy.emptyHint}</Text>
          </View>
        ) : null}

        {!isGuest && !!cards.length ? (
          <Text style={styles.sectionLabel}>{copy.cards}</Text>
        ) : null}

        {!isGuest ? cards.map(renderCard) : null}

        {!isGuest ? (
          <View style={styles.consentCard}>
            <View style={styles.consentHeader}>
              <View style={styles.consentIcon}>
                <ShieldCheck size={17} color={COLORS.accent} />
              </View>
              <Text style={styles.consentTitle}>{copy.consentTitle}</Text>
              <GoonSwitch
                value={consent}
                onValueChange={setConsent}
                accessibilityLabel={copy.consentTitle}
              />
            </View>
            <Text style={styles.consentText}>{copy.consent}</Text>
          </View>
        ) : null}

        {!isGuest ? (
          <>
            <TouchableOpacity
              style={[styles.addButton, (!consent || isWorking) && styles.disabled]}
              disabled={!consent || isWorking}
              onPress={addCard}
              accessibilityRole="button"
            >
              {isWorking ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Plus size={18} color="#FFFFFF" strokeWidth={2.6} />
                  <Text style={styles.addText}>{copy.add}</Text>
                </>
              )}
            </TouchableOpacity>
            {!consent ? <Text style={styles.addHint}>{copy.consentHint}</Text> : null}
          </>
        ) : null}

        {!isGuest ? (
          <View style={styles.privacyRow}>
            <Info size={13} color={COLORS.muted} />
            <Text style={styles.privacy}>{copy.privacy}</Text>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  content: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 40 },

  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 22 },
  iconButton: {
    width: 40, height: 40, alignItems: 'center', justifyContent: 'center',
    borderRadius: 20, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border,
    shadowColor: '#3B1454', shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  headerCopy: { flex: 1 },
  title: { color: COLORS.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.3 },
  subtitle: { color: COLORS.muted, fontSize: 12, marginTop: 3 },

  sectionLabel: {
    color: COLORS.muted, fontSize: 11, fontWeight: '800', letterSpacing: 0.9,
    textTransform: 'uppercase', marginBottom: 10, marginLeft: 4,
  },

  card: {
    borderRadius: 22, padding: 18, marginBottom: 14, overflow: 'hidden',
    backgroundColor: COLORS.cardTop,
    shadowColor: '#3B1454', shadowOpacity: 0.28, shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 }, elevation: 6,
  },
  cardGlowTop: {
    position: 'absolute', width: 220, height: 220, borderRadius: 110,
    backgroundColor: 'rgba(255,255,255,0.16)', top: -110, right: -60,
  },
  cardGlowBottom: {
    position: 'absolute', width: 200, height: 200, borderRadius: 100,
    backgroundColor: 'rgba(0,0,0,0.18)', bottom: -110, left: -50,
  },
  cardTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brandChip: {
    flexDirection: 'row', alignItems: 'center', gap: 7,
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  brandText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  defaultPill: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, backgroundColor: '#FFFFFF',
  },
  defaultPillText: { color: COLORS.accent, fontSize: 10, fontWeight: '800' },
  cardNumber: { color: '#FFFFFF', fontSize: 20, fontWeight: '700', letterSpacing: 2, marginTop: 22 },
  cardBottomRow: {
    flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 20,
  },
  cardLabel: { color: 'rgba(255,255,255,0.72)', fontSize: 9, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  cardExpiry: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', marginTop: 4 },
  cardActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardGhostBtn: {
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)',
  },
  cardGhostText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  cardTrashBtn: {
    width: 34, height: 34, alignItems: 'center', justifyContent: 'center',
    borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.22)',
  },

  consentCard: {
    marginTop: 8, padding: 16, borderRadius: 18, backgroundColor: COLORS.surface,
    borderWidth: 1, borderColor: COLORS.border,
  },
  consentHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  consentIcon: {
    width: 32, height: 32, alignItems: 'center', justifyContent: 'center',
    borderRadius: 11, backgroundColor: '#F3E8FF',
  },
  consentTitle: { flex: 1, color: COLORS.text, fontSize: 14, fontWeight: '800' },
  consentText: { color: COLORS.muted, fontSize: 12, lineHeight: 18, marginTop: 10 },

  addButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 52, borderRadius: 16, backgroundColor: COLORS.accent, marginTop: 16,
    shadowColor: '#6A1FA0', shadowOpacity: 0.25, shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 }, elevation: 4,
  },
  addText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  disabled: { opacity: 0.45 },
  addHint: { color: COLORS.muted, fontSize: 11, textAlign: 'center', marginTop: 8 },

  privacyRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, marginTop: 18, paddingHorizontal: 4 },
  privacy: { flex: 1, color: COLORS.muted, fontSize: 11, lineHeight: 16 },

  emptyCard: {
    alignItems: 'center', paddingVertical: 26, paddingHorizontal: 20, marginBottom: 14,
    borderRadius: 18, borderWidth: 1, borderStyle: 'dashed', borderColor: COLORS.border,
    backgroundColor: 'rgba(255,255,255,0.6)',
  },
  emptyIcon: {
    width: 44, height: 44, alignItems: 'center', justifyContent: 'center',
    borderRadius: 15, backgroundColor: '#F3E8FF', marginBottom: 10,
  },
  emptyTitle: { color: COLORS.text, fontSize: 14, fontWeight: '800' },
  emptyHint: { color: COLORS.muted, fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 5 },
  empty: { color: COLORS.muted, fontSize: 13, paddingVertical: 18, textAlign: 'center' },

  errorBox: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 12, marginBottom: 12,
    borderRadius: 12, backgroundColor: '#FDECEC', borderWidth: 1, borderColor: '#F3C7C7',
  },
  errorText: { flex: 1, color: COLORS.danger, fontSize: 12, lineHeight: 17 },
  loader: { marginVertical: 22 },
});
