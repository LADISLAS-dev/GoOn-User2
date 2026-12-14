import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import {
  ArrowRight, Bell, Check, ChevronLeft, Grid2X2, Heart, MapPin, Sparkles, UserRound,
} from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useUser } from '../context/UserContext';
import { getGrowthOnboarding, updateGrowthOnboarding } from '../services/api';
import { refreshUserPreferences } from '../hooks/useUserPreferences';
import { categoryIdsForValue } from '../utils/userPreferences';

const ACCENT = '#8F2AC3';
const STEP_KEYS = ['welcome', 'interests', 'categories', 'location', 'notifications', 'profile', 'tutorial'];
const INTERESTS = [
  { id: 'restaurants', fr: 'Restaurants', en: 'Restaurants' },
  { id: 'mode', fr: 'Mode', en: 'Fashion' },
  { id: 'beauty', fr: 'Beauté', en: 'Beauty' },
  { id: 'sport', fr: 'Sport', en: 'Sport' },
  { id: 'culture', fr: 'Culture', en: 'Culture' },
  { id: 'tech', fr: 'Tech', en: 'Tech' },
  { id: 'maison', fr: 'Maison', en: 'Home' },
  { id: 'voyages', fr: 'Voyages', en: 'Travel' },
  { id: 'services', fr: 'Services', en: 'Services' },
  { id: 'loisirs', fr: 'Loisirs', en: 'Leisure' },
];
// Same ids as the category row of the home screen.
const CATEGORY_CHOICES = [
  { id: '2', fr: 'Restaurants', en: 'Restaurants' },
  { id: '3', fr: 'Beauté & Mode', en: 'Beauty & Fashion' },
  { id: '15', fr: 'Boutiques & Shopping', en: 'Retail & Shopping' },
  { id: '4', fr: 'Santé & Bien-être', en: 'Health & Wellness' },
  { id: '11', fr: 'Sport & Forme', en: 'Sports & Fitness' },
  { id: '29', fr: 'Voyages & Tourisme', en: 'Travel & Tourism' },
  { id: '9', fr: 'Hôtels & Séjours', en: 'Hotels & Stays' },
  { id: '10', fr: 'Culture & Sorties', en: 'Arts & Nightlife' },
  { id: '1', fr: 'Tech & Informatique', en: 'Tech & IT' },
  { id: '25', fr: 'Maison & Déco', en: 'Home & Deco' },
  { id: '26', fr: 'Animaux', en: 'Pets' },
  { id: '17', fr: 'Services & Conseil', en: 'Services & Consulting' },
];

function ToggleCard({ selected, label, onPress, palette, icon: Icon }) {
  return (
    <TouchableOpacity
      style={[stylesStatic.optionCard, { backgroundColor: selected ? `${ACCENT}14` : palette.surface, borderColor: selected ? ACCENT : palette.border }]}
      activeOpacity={0.82}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      {Icon ? <Icon size={18} color={selected ? ACCENT : palette.muted} /> : null}
      <Text style={[stylesStatic.optionText, { color: selected ? ACCENT : palette.text }]}>{label}</Text>
      <View style={[stylesStatic.check, { backgroundColor: selected ? ACCENT : 'transparent', borderColor: selected ? ACCENT : palette.border }]}>
        {selected ? <Check size={13} color="#FFFFFF" /> : null}
      </View>
    </TouchableOpacity>
  );
}

export default function GrowthOnboardingScreen({ navigation }) {
  const { activeLanguage } = useLanguage();
  const { colors, isDark } = useTheme();
  const { user } = useUser();
  const isFrench = activeLanguage === 'fr';
  const [index, setIndex] = useState(0);
  const [data, setData] = useState(null);
  const [interests, setInterests] = useState([]);
  const [categories, setCategories] = useState([]);
  const [name, setName] = useState(user?.name || '');
  const [bio, setBio] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const palette = useMemo(() => ({
    background: isDark ? '#100D13' : '#F8F0FF',
    surface: isDark ? '#19151D' : '#FFFFFF',
    border: isDark ? '#30283B' : '#E9DDF5',
    text: isDark ? '#F6F2FA' : '#1A1A2E',
    muted: isDark ? '#A9A1B3' : '#6B6B8A',
    accent: ACCENT,
  }), [isDark]);
  const copy = isFrench ? {
    title: 'Personnaliser mon expérience',
    subtitle: 'Quelques choix pour rendre GoOn plus utile. Chaque étape est facultative.',
    skipAll: 'Tout ignorer',
    back: 'Retour',
    next: 'Continuer',
    finish: 'Terminer',
    skip: 'Ignorer cette étape',
    welcomeTitle: 'Bienvenue dans GoOn',
    welcomeBody: 'Découvrez les commerces, les récompenses et les services autour de vous. Nous allons adapter l’accueil à vos goûts.',
    interestsTitle: 'Qu’aimez-vous ?',
    interestsBody: 'Choisissez quelques centres d’intérêt. Vous pourrez les modifier plus tard.',
    categoriesTitle: 'Vos catégories favorites',
    categoriesBody: 'Gardez vos catégories préférées en haut de l’accueil.',
    locationTitle: 'Les commerces proches',
    locationBody: 'Autorisez la localisation pour voir les commerces près de vous. Vous pouvez ignorer cette étape.',
    notificationsTitle: 'Les bonnes nouvelles au bon moment',
    notificationsBody: 'Autorisez les notifications pour les offres, les rendez-vous et les récompenses. Vous gardez le contrôle.',
    profileTitle: 'Votre profil et votre tutoriel',
    profileBody: 'Ajoutez votre nom et une courte présentation. Un tutoriel vous montrera les gestes essentiels.',
    locationAllow: 'Autoriser la localisation',
    notificationsAllow: 'Autoriser les notifications',
    allow: 'Autoriser',
    denied: 'Non autorisé. Vous pouvez continuer.',
    name: 'Nom affiché',
    bio: 'Courte présentation',
    saved: 'Enregistré',
    error: 'La synchronisation a échoué. Vos choix restent sur cet appareil.',
    loading: 'Préparation de votre parcours…',
    stepOf: (current) => `Étape ${current} sur 7`,
    tutorialTitle: 'Votre tutoriel intelligent',
    tutorialBody: 'Trois gestes pour bien démarrer. Vous pouvez revenir plus tard.',
    tutorial: 'Tutoriel : ouvrez Pour vous, choisissez une catégorie, puis masquez une suggestion qui ne vous intéresse pas.',
  } : {
    title: 'Personalize your experience',
    subtitle: 'A few choices to make GoOn more useful. Every step is optional.',
    skipAll: 'Skip all',
    back: 'Back',
    next: 'Continue',
    finish: 'Finish',
    skip: 'Skip this step',
    welcomeTitle: 'Welcome to GoOn',
    welcomeBody: 'Discover businesses, rewards and services around you. We will adapt your home screen.',
    interestsTitle: 'What do you like?',
    interestsBody: 'Choose a few interests. You can change them later.',
    categoriesTitle: 'Your favorite categories',
    categoriesBody: 'Keep your favorite categories at the top.',
    locationTitle: 'Nearby businesses',
    locationBody: 'Allow location to see nearby businesses. You can skip this step.',
    notificationsTitle: 'The right news at the right time',
    notificationsBody: 'Allow notifications for offers, bookings and rewards. You stay in control.',
    profileTitle: 'Your profile and tutorial',
    profileBody: 'Add your name and a short bio. A tutorial shows the key actions.',
    locationAllow: 'Allow location',
    notificationsAllow: 'Allow notifications',
    allow: 'Allow',
    denied: 'Not allowed. You can continue.',
    name: 'Display name',
    bio: 'Short bio',
    saved: 'Saved',
    error: 'Sync failed. Your choices stay on this device.',
    loading: 'Preparing your journey…',
    stepOf: (current) => `Step ${current} of 7`,
    tutorialTitle: 'Your smart tutorial',
    tutorialBody: 'Three actions to get started. You can come back later.',
    tutorial: 'Tutorial: open For you, choose a category, then hide a suggestion you do not like.',
  };

  useEffect(() => {
    let active = true;
    getGrowthOnboarding()
      .then((result) => {
        if (!active) return;
        setData(result);
        setInterests(Array.isArray(result?.interests) ? result.interests : []);
        const savedCategories = Array.isArray(result?.favoriteCategories) ? result.favoriteCategories : [];
        // Old records saved words: turn them into the ids of the category row.
        setCategories([...new Set(savedCategories.flatMap(categoryIdsForValue))]);
        const pending = Array.isArray(result?.steps) ? result.steps.findIndex((step) => step.status === 'pending') : -1;
        setIndex(pending > 0 ? pending : 0);
      })
      .catch(() => { if (active) setError(copy.error); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [copy.error]);

  const stepKey = STEP_KEYS[Math.min(index, STEP_KEYS.length - 1)];
  const currentStep = data?.steps?.find((step) => step.key === stepKey);
  const toggle = (value, list, setter) => {
    setter(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  };

  const saveStep = async (status = 'completed', extra = {}) => {
    setBusy(true);
    setError('');
    try {
      const result = await updateGrowthOnboarding({ step: stepKey, status, ...extra });
      setData((current) => ({ ...current, ...result }));
      if (stepKey === 'interests' || stepKey === 'categories') refreshUserPreferences();
      return result;
    } catch (saveError) {
      setError(saveError?.response?.data?.error || copy.error);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const next = async () => {
    const extra = {};
    if (stepKey === 'interests') extra.interests = interests;
    if (stepKey === 'categories') extra.favoriteCategories = categories;
    if (stepKey === 'profile') extra.profile = { name: name.trim(), bio: bio.trim() };
    await saveStep('completed', extra);
    if (index >= STEP_KEYS.length - 1) {
      navigation.canGoBack() ? navigation.goBack() : navigation.replace('Home');
      return;
    }
    setIndex((value) => value + 1);
  };

  const skip = async () => {
    const extra = stepKey === 'interests' ? { interests } : stepKey === 'categories' ? { favoriteCategories: categories } : {};
    await saveStep('skipped', extra);
    if (index >= STEP_KEYS.length - 1) {
      navigation.canGoBack() ? navigation.goBack() : navigation.replace('Home');
      return;
    }
    setIndex((value) => value + 1);
  };

  const skipAll = async () => {
    setBusy(true);
    try { await updateGrowthOnboarding({ skipAll: true }); } catch (_) { /* local continue */ }
    setBusy(false);
    navigation.canGoBack() ? navigation.goBack() : navigation.replace('Home');
  };

  const requestLocation = async () => {
    setBusy(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      const status = permission.status === 'granted' ? 'granted' : 'denied';
      await saveStep('completed', { locationPermission: status });
      setIndex((value) => Math.min(value + 1, STEP_KEYS.length - 1));
    } catch (_) {
      setError(copy.denied);
    } finally {
      setBusy(false);
    }
  };

  const requestNotifications = async () => {
    setBusy(true);
    try {
      const permission = await Notifications.requestPermissionsAsync();
      const status = permission.status === 'granted' ? 'granted' : 'denied';
      await saveStep('completed', { notificationsPermission: status });
      setIndex((value) => Math.min(value + 1, STEP_KEYS.length - 1));
    } catch (_) {
      setError(copy.denied);
    } finally {
      setBusy(false);
    }
  };

  const styles = useMemo(() => createStyles(palette), [palette]);

  if (loading) {
    return <SafeAreaView style={styles.root}><ActivityIndicator color={ACCENT} style={{ marginTop: 80 }} /><Text style={styles.loading}>{copy.loading}</Text></SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconButton} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={copy.back}>
          <ChevronLeft size={21} color={palette.text} />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.subtitle}>{copy.subtitle}</Text>
        </View>
        <TouchableOpacity onPress={skipAll} accessibilityRole="button" accessibilityLabel={copy.skipAll}>
          <Text style={styles.skipAll}>{copy.skipAll}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.progressRow}>
        <Text style={styles.progressText}>{copy.stepOf(index + 1)}</Text>
        <Text style={styles.progressPercent}>{Math.round(((index + 1) / STEP_KEYS.length) * 100)} %</Text>
      </View>
      <View style={styles.track}><View style={[styles.fill, { width: `${Math.max(4, Math.round(((index + 1) / 7) * 100))}%` }]} /></View>

      {error ? <View style={styles.errorBox}><Text style={styles.errorText}>{error}</Text></View> : null}

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {stepKey === 'welcome' ? (
          <View style={styles.hero}>
            <View style={styles.heroIcon}><Sparkles size={30} color={ACCENT} /></View>
            <Text style={styles.heroTitle}>{copy.welcomeTitle}</Text>
            <Text style={styles.heroBody}>{copy.welcomeBody}</Text>
          </View>
        ) : null}

        {stepKey === 'interests' ? (
          <View>
            <Text style={styles.sectionTitle}>{copy.interestsTitle}</Text>
            <Text style={styles.sectionBody}>{copy.interestsBody}</Text>
            <View style={styles.grid}>
              {INTERESTS.map((item) => <ToggleCard key={item.id} label={isFrench ? item.fr : item.en} selected={interests.includes(item.id)} onPress={() => toggle(item.id, interests, setInterests)} palette={palette} icon={Heart} />)}
            </View>
          </View>
        ) : null}

        {stepKey === 'categories' ? (
          <View>
            <Text style={styles.sectionTitle}>{copy.categoriesTitle}</Text>
            <Text style={styles.sectionBody}>{copy.categoriesBody}</Text>
            <View style={styles.grid}>
              {CATEGORY_CHOICES.map((item) => <ToggleCard key={item.id} label={isFrench ? item.fr : item.en} selected={categories.includes(item.id)} onPress={() => toggle(item.id, categories, setCategories)} palette={palette} icon={Grid2X2} />)}
            </View>
          </View>
        ) : null}

        {stepKey === 'location' ? (
          <View style={styles.permissionCard}>
            <View style={styles.permissionIcon}><MapPin size={26} color={ACCENT} /></View>
            <Text style={styles.sectionTitle}>{copy.locationTitle}</Text>
            <Text style={styles.sectionBody}>{copy.locationBody}</Text>
            <TouchableOpacity style={styles.primaryButton} onPress={requestLocation} disabled={busy} accessibilityRole="button">
              {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>{copy.locationAllow}</Text>}
            </TouchableOpacity>
          </View>
        ) : null}

        {stepKey === 'notifications' ? (
          <View style={styles.permissionCard}>
            <View style={styles.permissionIcon}><Bell size={26} color={ACCENT} /></View>
            <Text style={styles.sectionTitle}>{copy.notificationsTitle}</Text>
            <Text style={styles.sectionBody}>{copy.notificationsBody}</Text>
            <TouchableOpacity style={styles.primaryButton} onPress={requestNotifications} disabled={busy} accessibilityRole="button">
              {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>{copy.notificationsAllow}</Text>}
            </TouchableOpacity>
          </View>
        ) : null}

        {stepKey === 'profile' ? (
          <View>
            <Text style={styles.sectionTitle}>{copy.profileTitle}</Text>
            <Text style={styles.sectionBody}>{copy.profileBody}</Text>
            <Text style={styles.inputLabel}>{copy.name}</Text>
            <TextInput style={styles.input} value={name} onChangeText={setName} placeholder={copy.name} placeholderTextColor={palette.muted} maxLength={120} />
            <Text style={styles.inputLabel}>{copy.bio}</Text>
            <TextInput style={[styles.input, styles.bioInput]} value={bio} onChangeText={setBio} placeholder={copy.bio} placeholderTextColor={palette.muted} maxLength={500} multiline />
            <View style={styles.tutorialCard}><UserRound size={20} color={ACCENT} /><Text style={styles.tutorialText}>{copy.tutorial}</Text></View>
          </View>
        ) : null}

        {stepKey === 'tutorial' ? (
          <View style={styles.permissionCard}>
            <View style={styles.permissionIcon}><Sparkles size={26} color={ACCENT} /></View>
            <Text style={styles.sectionTitle}>{copy.tutorialTitle}</Text>
            <Text style={styles.sectionBody}>{copy.tutorialBody}</Text>
            <View style={styles.tutorialCard}><UserRound size={20} color={ACCENT} /><Text style={styles.tutorialText}>{copy.tutorial}</Text></View>
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity onPress={skip} disabled={busy} accessibilityRole="button" accessibilityLabel={copy.skip}>
          <Text style={styles.skipText}>{copy.skip}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.nextButton, busy && { opacity: 0.6 }]} onPress={next} disabled={busy} accessibilityRole="button">
          {busy ? <ActivityIndicator color="#FFFFFF" /> : <><Text style={styles.nextText}>{index >= STEP_KEYS.length - 1 ? copy.finish : copy.next}</Text><ArrowRight size={17} color="#FFFFFF" /></>}
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const stylesStatic = StyleSheet.create({
  optionCard: { width: '48%', minHeight: 54, borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  optionText: { flex: 1, fontSize: 13, fontWeight: '600' },
  check: { width: 19, height: 19, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});

function createStyles(palette) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: palette.background },
    header: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 18, paddingTop: 10, gap: 12 },
    iconButton: { width: 38, height: 38, borderRadius: 19, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: palette.border },
    headerCopy: { flex: 1 },
    title: { color: palette.text, fontSize: 22, fontWeight: '800' },
    subtitle: { color: palette.muted, fontSize: 12, lineHeight: 17, marginTop: 4 },
    skipAll: { color: ACCENT, fontSize: 12, fontWeight: '700', paddingTop: 10 },
    progressRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 20, marginTop: 18 },
    progressText: { color: palette.muted, fontSize: 11, fontWeight: '600' },
    progressPercent: { color: palette.muted, fontSize: 11 },
    track: { height: 6, backgroundColor: palette.border, marginHorizontal: 20, marginTop: 8, borderRadius: 3, overflow: 'hidden' },
    fill: { height: '100%', backgroundColor: ACCENT, borderRadius: 3 },
    content: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 28 },
    hero: { alignItems: 'center', paddingTop: 22 },
    heroIcon: { width: 78, height: 78, borderRadius: 39, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: palette.border },
    heroTitle: { color: palette.text, fontSize: 27, fontWeight: '800', marginTop: 22, textAlign: 'center' },
    heroBody: { color: palette.muted, fontSize: 14, lineHeight: 22, textAlign: 'center', marginTop: 12, maxWidth: 330 },
    sectionTitle: { color: palette.text, fontSize: 23, fontWeight: '800' },
    sectionBody: { color: palette.muted, fontSize: 13, lineHeight: 20, marginTop: 8, marginBottom: 18 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    permissionCard: { alignItems: 'center', paddingTop: 20 },
    permissionIcon: { width: 70, height: 70, borderRadius: 35, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
    primaryButton: { backgroundColor: ACCENT, borderRadius: 14, minHeight: 48, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center', marginTop: 10, minWidth: 220 },
    primaryText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
    inputLabel: { color: palette.text, fontSize: 12, fontWeight: '700', marginBottom: 7, marginTop: 14 },
    input: { backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, color: palette.text, fontSize: 14 },
    bioInput: { minHeight: 86, textAlignVertical: 'top' },
    tutorialCard: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: 14, padding: 14, marginTop: 18 },
    tutorialText: { flex: 1, color: palette.muted, fontSize: 12, lineHeight: 18 },
    footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 18, borderTopWidth: 1, borderTopColor: palette.border },
    skipText: { color: palette.muted, fontSize: 12, fontWeight: '600', maxWidth: 150 },
    nextButton: { backgroundColor: ACCENT, minHeight: 46, borderRadius: 14, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 8 },
    nextText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
    errorBox: { backgroundColor: '#FDE8E7', borderRadius: 10, marginHorizontal: 20, marginTop: 12, padding: 10 },
    errorText: { color: '#8B2B24', fontSize: 12 },
    loading: { textAlign: 'center', color: palette.muted, marginTop: 12, fontSize: 13 },
  });
}
