import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { useUser } from '../context/UserContext';
import AuthPromptModal from '../components/AuthPromptModal';
import ThemePicker from '../components/ThemePicker';
import { ArrowLeft, Check, ChevronDown, ChevronRight, Globe, Info, Palette, UserRound } from 'lucide-react-native';
import { StatusBar } from 'expo-status-bar';
import Constants from 'expo-constants';
import { THEMES, useTheme } from '../context/ThemeContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
const SETTINGS_COPY = {
  fr: {
    systemLanguage: 'Langue du telephone',
    followDeviceSetting: 'Suivre le reglage de votre appareil',
  },
  en: {
    systemLanguage: 'Device language',
    followDeviceSetting: 'Follow your device setting',
  },
  es: {
    systemLanguage: 'Idioma del dispositivo',
    followDeviceSetting: 'Seguir la configuracion del dispositivo',
  },
  pt: {
    systemLanguage: 'Idioma do dispositivo',
    followDeviceSetting: 'Seguir a configuracao do dispositivo',
  },
  zh: {
    systemLanguage: '设备语言',
    followDeviceSetting: '跟随设备语言设置',
  },
  hi: {
    systemLanguage: 'डिवाइस की भाषा',
    followDeviceSetting: 'अपने डिवाइस की सेटिंग का पालन करें',
  },
  ar: {
    systemLanguage: 'لغة الجهاز',
    followDeviceSetting: 'اتبع إعداد لغة جهازك',
  },
  bn: {
    systemLanguage: 'ডিভাইসের ভাষা',
    followDeviceSetting: 'ডিভাইসের ভাষা সেটিং অনুসরণ করুন',
  },
  ru: {
    systemLanguage: 'Язык устройства',
    followDeviceSetting: 'Следовать настройке языка устройства',
  },
  ja: {
    systemLanguage: '端末の言語',
    followDeviceSetting: '端末の言語設定に従う',
  },
  de: {
    systemLanguage: 'Geraetesprache',
    followDeviceSetting: 'Der Spracheinstellung des Geraets folgen',
  },
  id: {
    systemLanguage: 'Bahasa perangkat',
    followDeviceSetting: 'Ikuti pengaturan bahasa perangkat',
  },
  ur: {
    systemLanguage: 'ڈیوائس کی زبان',
    followDeviceSetting: 'اپنے ڈیوائس کی زبان کی سیٹنگ کے مطابق',
  },
};
const resolveLanguageCode = (language) => {
  const safe = String(language || '').trim().toLowerCase();
  if (!safe) return 'en';
  const base = safe.split(/[-_]/)[0] || safe;
  return SETTINGS_COPY[base] ? base : 'en';
};
export default function SettingsScreen({ professional = false }) {
  const navigation = useNavigation();
  const { user, isGuest } = useUser();
  const { colors, isDark, themeKey } = useTheme();
  const palette = GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'];
  const styles = createStyles(palette, colors);
  const { language, languagePreference, setLanguage, t, supportedLanguages } = useLanguage();
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);
  const [showLanguages, setShowLanguages] = useState(false);
  const [showAppearance, setShowAppearance] = useState(false);
  useEffect(() => {
    if (isGuest && !professional) setShowAuthPrompt(true);
  }, [isGuest, professional]);
  const activeLanguage = resolveLanguageCode(languagePreference === 'system' ? language : languagePreference || language);
  const settingsCopy = SETTINGS_COPY[activeLanguage] || SETTINGS_COPY.en;
  const LANG_CODE_TO_KEY = {
    system: 'systemLanguage',
    fr: 'french',
    en: 'english',
    es: 'spanish',
    pt: 'portuguese',
    zh: 'chinese',
    hi: 'hindi',
    ar: 'arabic',
    bn: 'bengali',
    ru: 'russian',
    ja: 'japanese',
    de: 'german',
    id: 'indonesian',
    ur: 'urdu',
  };
  const langLabel = (code) => {
    const key = LANG_CODE_TO_KEY[code] || code;
    return t(key, code === 'system' ? settingsCopy.systemLanguage : code);
  };
  const langFlag = (code) => {
    const flags = {
      system: '⚙️',
      fr: '🇫🇷',
      en: '🇬🇧',
      es: '🇪🇸',
      pt: '🇵🇹',
      zh: '🇨🇳',
      hi: '🇮🇳',
      ar: '🇸🇦',
      bn: '🇧🇩',
      ru: '🇷🇺',
      ja: '🇯🇵',
      de: '🇩🇪',
      id: '🇮🇩',
      ur: '🇵🇰',
    };
    return flags[code] || '🌐';
  };
  const selectedLanguage = languagePreference || language;
  const languageOptions = ['system', ...(supportedLanguages || []).filter((code) => code !== 'system')];
  const isFrench = activeLanguage === 'fr';
  const currentTheme = THEMES[themeKey]?.label[isFrench ? 'fr' : 'en'] || themeKey;
  return (
    <>
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={isFrench ? 'Retour' : 'Back'}><ArrowLeft size={21} color={palette.text} /></TouchableOpacity>
          <View style={styles.headerCopy}>
            <Text style={styles.eyebrow}>{professional ? 'GOON PRO' : 'GOON'}</Text>
            <Text style={styles.title}>{t('settingsTitle', isFrench ? 'Paramètres' : 'Settings')}</Text>
          </View>
        </View>
        <Text style={styles.sectionTitle}>{t('account', isFrench ? 'Compte' : 'Account')}</Text>
        <TouchableOpacity style={styles.settingRow} onPress={() => navigation.navigate('Profile')} accessibilityRole="button" accessibilityLabel={t('profile', isFrench ? 'Profil' : 'Profile')} activeOpacity={0.85}>
          <View style={styles.iconSurface}><UserRound size={20} color={colors.tintText} /></View>
          <View style={styles.rowCopy}>
            <Text style={styles.rowTitle}>{t('profile', isFrench ? 'Profil' : 'Profile')}</Text>
            <Text style={styles.rowValue} numberOfLines={1}>{user?.name || t('profileTitle')}</Text>
          </View>
          <ChevronRight size={18} color={palette.textMuted} />
        </TouchableOpacity>

        <Text style={styles.sectionTitle}>{t('preferences', isFrench ? 'Préférences' : 'Preferences')}</Text>
        <TouchableOpacity style={styles.settingRow} onPress={() => setShowLanguages((current) => !current)} accessibilityRole="button" accessibilityState={{ expanded: showLanguages }} accessibilityLabel={t('language')} activeOpacity={0.85}>
          <View style={styles.iconSurface}><Globe size={20} color={colors.tintText} /></View>
          <View style={styles.rowCopy}>
            <Text style={styles.rowTitle}>{t('language')}</Text>
            <Text style={styles.rowValue}>{langLabel(selectedLanguage)}</Text>
          </View>
          {showLanguages ? <ChevronDown size={18} color={palette.textMuted} /> : <ChevronRight size={18} color={palette.textMuted} />}
        </TouchableOpacity>
        {showLanguages ? <View style={styles.optionList}>
            {languageOptions.map((code) => {
              const isSelected = selectedLanguage === code;
              return (
                <TouchableOpacity
                  key={code}
                  style={[styles.optionRow, isSelected && styles.optionRowSelected]}
                  onPress={() => setLanguage(code)}
                  activeOpacity={0.88}
                  accessibilityRole="radio"
                  accessibilityLabel={langLabel(code)}
                  accessibilityState={{ checked: isSelected }}
                >
                  <View style={styles.optionLeft}>
                    <Text style={styles.flag}>{langFlag(code)}</Text>
                    <View style={styles.optionTextWrap}>
                      <Text style={[styles.optionText, isSelected && styles.optionTextSelected]}>
                        {langLabel(code) || code}
                      </Text>
                      <Text style={styles.optionHint}>
                        {code === 'system' ? settingsCopy.followDeviceSetting : code.toUpperCase()}
                      </Text>
                    </View>
                  </View>
                  {isSelected ? <Check size={19} color={colors.tintText} /> : <View style={styles.checkSpace} />}
                </TouchableOpacity>
              );
            })}
          </View> : null}

        <TouchableOpacity style={styles.settingRow} onPress={() => setShowAppearance((current) => !current)} accessibilityRole="button" accessibilityState={{ expanded: showAppearance }} accessibilityLabel={isFrench ? 'Apparence' : 'Appearance'} activeOpacity={0.85}>
          <View style={styles.iconSurface}><Palette size={20} color={colors.tintText} /></View>
          <View style={styles.rowCopy}>
            <Text style={styles.rowTitle}>{isFrench ? 'Apparence' : 'Appearance'}</Text>
            <Text style={styles.rowValue}>{currentTheme}</Text>
          </View>
          {showAppearance ? <ChevronDown size={18} color={palette.textMuted} /> : <ChevronRight size={18} color={palette.textMuted} />}
        </TouchableOpacity>
        {showAppearance ? <ThemePicker language={activeLanguage} embedded /> : null}

        <Text style={styles.sectionTitle}>Application</Text>
        <View style={styles.settingRow}>
          <View style={styles.iconSurface}><Info size={20} color={palette.textMuted} /></View>
          <Text style={[styles.rowTitle, styles.rowCopy]}>{t('version', 'Version')}</Text>
          <Text style={styles.rowValue}>{Constants.expoConfig?.version || '-'}</Text>
        </View>
      </ScrollView>
      <AuthPromptModal
        visible={showAuthPrompt}
        onClose={() => {
          setShowAuthPrompt(false);
          navigation.replace('Home');
        }}
        onSignIn={() => {
          setShowAuthPrompt(false);
          navigation.replace('Login');
        }}
        onSignUp={() => {
          setShowAuthPrompt(false);
          navigation.replace('Register');
        }}
        featureName="accessSettings"
      />
    </SafeAreaView>
    </>
  );
}
function createStyles(palette, colors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: palette.background },
    content: { width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: 20, paddingBottom: 32 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16, marginBottom: 8 },
    headerCopy: { flex: 1, minWidth: 0, gap: 3 },
    backButton: { width: 44, height: 44, borderRadius: 8, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
    eyebrow: { color: colors.tintText, fontSize: 11, fontWeight: '700', lineHeight: 14 },
    title: { color: palette.text, fontSize: 24, fontWeight: '700', lineHeight: 30 },
    sectionTitle: { color: palette.textMuted, fontSize: 12, fontWeight: '600', paddingTop: 24, paddingBottom: 8 },
    settingRow: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
    iconSurface: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: palette.surfaceRaised },
    rowCopy: { flex: 1, minWidth: 0, gap: 4 },
    rowTitle: { color: palette.text, fontSize: 15, fontWeight: '600', lineHeight: 20 },
    rowValue: { color: palette.textMuted, fontSize: 12, lineHeight: 18 },
    optionList: { paddingVertical: 8 },
    optionRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8 },
    optionRowSelected: { backgroundColor: colors.tint },
    optionLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 },
    flag: { fontSize: 20, width: 28, textAlign: 'center' },
    optionTextWrap: { flex: 1, minWidth: 0 },
    optionText: { color: palette.text, fontSize: 14, lineHeight: 20, fontWeight: '500' },
    optionTextSelected: { color: colors.tintText, fontWeight: '600' },
    optionHint: { color: palette.textMuted, fontSize: 11, lineHeight: 16, marginTop: 2 },
    checkSpace: { width: 19, height: 19 },
  });
}
