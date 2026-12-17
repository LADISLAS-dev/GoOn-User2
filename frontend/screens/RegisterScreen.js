import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  Image,
  TextInput,
  TouchableOpacity,
  Pressable,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { useUser } from '../context/UserContext';
import { useLanguage } from '../context/LanguageContext';
import { Ionicons } from '@expo/vector-icons';
import { Svg, Defs, LinearGradient, Stop, Rect, RadialGradient } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';

const GUEST_LABELS = {
  fr: "Continuer en tant qu'invité",
  en: 'Continue as Guest',
  es: 'Continuar como invitado',
  pt: 'Continuar como convidado',
  zh: '以访客身份继续',
  hi: 'अतिथि के रूप में जारी रखें',
  ar: 'المتابعة كضيف',
  bn: 'অতিথি হিসেবে চালিয়ে যান',
  ru: 'Продолжить как гость',
  ja: 'ゲストとして続ける',
  de: 'Als Gast fortfahren',
  id: 'Lanjutkan sebagai tamu',
  ur: 'مہمان کے طور پر جاری رکھیں',
};

function AuthBackdrop() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id="goonRegisterBg" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#FDFBFF" />
            <Stop offset="0.6" stopColor="#F8F3FD" />
            <Stop offset="1" stopColor="#F3ECFA" />
          </LinearGradient>
          <RadialGradient id="goonRegisterGlowA" cx="0.88" cy="0.06" r="0.6">
            <Stop offset="0" stopColor="#8B2FC9" stopOpacity="0.13" />
            <Stop offset="1" stopColor="#8B2FC9" stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="goonRegisterGlowB" cx="0.04" cy="0.94" r="0.55">
            <Stop offset="0" stopColor="#A855F7" stopOpacity="0.1" />
            <Stop offset="1" stopColor="#A855F7" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="390" height="844" fill="url(#goonRegisterBg)" />
        <Rect x="0" y="0" width="390" height="844" fill="url(#goonRegisterGlowA)" />
        <Rect x="0" y="0" width="390" height="844" fill="url(#goonRegisterGlowB)" />
      </Svg>
    </View>
  );
}

export default function RegisterScreen({ navigation }) {
  const { register, isLoading, continueAsGuest } = useUser();
  const { t, language } = useLanguage();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [secure, setSecure] = useState(true);
  const [secureConfirm, setSecureConfirm] = useState(true);
  const [authError, setAuthError] = useState('');
  const [focusedField, setFocusedField] = useState(null);

  const nameRef = useRef(null);
  const emailRef = useRef(null);
  const passwordRef = useRef(null);
  const confirmRef = useRef(null);

  const resolveAuthErrorMessage = (res) => {
    const deletedMessage = t(
      'authAccountDeleted',
      'This account has been permanently deleted. You cannot sign in or create a new account with this email anymore.'
    );

    if (String(res?.errorCode || '').toUpperCase() === 'ACCOUNT_DELETED') {
      return deletedMessage;
    }

    const rawError = String(res?.error || '');
    if (/account has been deleted|cannot sign in anymore|cannot be used anymore/i.test(rawError)) {
      return deletedMessage;
    }

    return rawError || t('registerFailed', 'Unable to create your account. Please try again.');
  };

  const handleRegister = async () => {
    setAuthError('');
    if (password !== confirmPassword) {
      setAuthError(t('passwordsDoNotMatch', 'Passwords do not match.'));
      return;
    }

    const res = await register(email, password, name);

    if (!res.success) {
      const message = resolveAuthErrorMessage(res);
      setAuthError(message);
      console.log(message);
    }
  };

  const isDisabled = !email || !password || !name || !confirmPassword || isLoading;

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <AuthBackdrop />
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          bounces={false}
        >
          <View style={styles.hero}>
            <View style={styles.brandRow}>
              <View style={styles.brandBadge}>
                <Image
                  source={require('../assets/icon.png')}
                  style={styles.brandLogo}
                  resizeMode="cover"
                />
              </View>
              <Text style={styles.brandName}>GoOn</Text>
            </View>
            <Text style={styles.title}>{t('registerTitle')}</Text>
            <Text style={styles.subtitle}>{t('registerSubtitle')}</Text>
          </View>

          <View style={styles.card}>
            {/* NAME */}
            <Text style={styles.label}>{t('name')}</Text>
            <Pressable
              style={[styles.inputShell, focusedField === 'name' && styles.inputShellFocused]}
              onPress={() => nameRef.current?.focus()}
            >
              <Ionicons
                name="person-outline"
                size={19}
                color={focusedField === 'name' ? '#8B2FC9' : '#9A93A6'}
                style={styles.inputIcon}
              />
              <TextInput
                ref={nameRef}
                placeholder={t('name')}
                placeholderTextColor="#A39DAD"
                value={name}
                onChangeText={(value) => {
                  setName(value);
                  if (authError) setAuthError('');
                }}
                style={styles.input}
                autoCapitalize="words"
                autoCorrect={false}
                autoComplete="name"
                textContentType="name"
                returnKeyType="next"
                onSubmitEditing={() => emailRef.current?.focus()}
                onFocus={() => setFocusedField('name')}
                onBlur={() => setFocusedField((current) => (current === 'name' ? null : current))}
              />
            </Pressable>

            {/* EMAIL */}
            <Text style={styles.label}>{t('email')}</Text>
            <Pressable
              style={[styles.inputShell, focusedField === 'email' && styles.inputShellFocused]}
              onPress={() => emailRef.current?.focus()}
            >
              <Ionicons
                name="mail-outline"
                size={19}
                color={focusedField === 'email' ? '#8B2FC9' : '#9A93A6'}
                style={styles.inputIcon}
              />
              <TextInput
                ref={emailRef}
                placeholder={t('email')}
                placeholderTextColor="#A39DAD"
                value={email}
                onChangeText={(value) => {
                  setEmail(value);
                  if (authError) setAuthError('');
                }}
                style={styles.input}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
                onFocus={() => setFocusedField('email')}
                onBlur={() => setFocusedField((current) => (current === 'email' ? null : current))}
              />
            </Pressable>

            {/* PASSWORD */}
            <Text style={styles.label}>{t('password')}</Text>
            <Pressable
              style={[styles.inputShell, focusedField === 'password' && styles.inputShellFocused]}
              onPress={() => passwordRef.current?.focus()}
            >
              <Ionicons
                name="lock-closed-outline"
                size={19}
                color={focusedField === 'password' ? '#8B2FC9' : '#9A93A6'}
                style={styles.inputIcon}
              />
              <TextInput
                ref={passwordRef}
                placeholder={t('password')}
                placeholderTextColor="#A39DAD"
                value={password}
                onChangeText={(value) => {
                  setPassword(value);
                  if (authError) setAuthError('');
                }}
                secureTextEntry={secure}
                style={styles.input}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="new-password"
                textContentType="newPassword"
                returnKeyType="next"
                onSubmitEditing={() => confirmRef.current?.focus()}
                onFocus={() => setFocusedField('password')}
                onBlur={() => setFocusedField((current) => (current === 'password' ? null : current))}
              />
              <TouchableOpacity
                onPress={() => setSecure(!secure)}
                activeOpacity={0.7}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel={secure ? t('show') : t('hide')}
                style={styles.eyeButton}
              >
                <Ionicons
                  name={secure ? 'eye-outline' : 'eye-off-outline'}
                  size={20}
                  color="#8B2FC9"
                />
              </TouchableOpacity>
            </Pressable>

            {/* CONFIRM PASSWORD */}
            <Text style={styles.label}>{t('confirmPassword')}</Text>
            <Pressable
              style={[styles.inputShell, focusedField === 'confirm' && styles.inputShellFocused]}
              onPress={() => confirmRef.current?.focus()}
            >
              <Ionicons
                name="lock-closed-outline"
                size={19}
                color={focusedField === 'confirm' ? '#8B2FC9' : '#9A93A6'}
                style={styles.inputIcon}
              />
              <TextInput
                ref={confirmRef}
                placeholder={t('confirmPassword')}
                placeholderTextColor="#A39DAD"
                value={confirmPassword}
                onChangeText={(value) => {
                  setConfirmPassword(value);
                  if (authError) setAuthError('');
                }}
                secureTextEntry={secureConfirm}
                style={styles.input}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="new-password"
                textContentType="newPassword"
                returnKeyType="done"
                onSubmitEditing={() => {
                  if (!isDisabled) handleRegister();
                }}
                onFocus={() => setFocusedField('confirm')}
                onBlur={() => setFocusedField((current) => (current === 'confirm' ? null : current))}
              />
              <TouchableOpacity
                onPress={() => setSecureConfirm(!secureConfirm)}
                activeOpacity={0.7}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel={secureConfirm ? t('show') : t('hide')}
                style={styles.eyeButton}
              >
                <Ionicons
                  name={secureConfirm ? 'eye-outline' : 'eye-off-outline'}
                  size={20}
                  color="#8B2FC9"
                />
              </TouchableOpacity>
            </Pressable>

            {/* BUTTON */}
            <TouchableOpacity
              onPress={handleRegister}
              disabled={isDisabled}
              activeOpacity={0.9}
              style={[styles.button, isDisabled && styles.buttonDisabled]}
            >
              {isLoading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Text style={styles.buttonText}>{t('createAccount')}</Text>
                  <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
                </>
              )}
            </TouchableOpacity>

            {!!authError ? (
              <View style={styles.authErrorBox}>
                <Ionicons name="alert-circle" size={16} color="#B42318" />
                <Text style={styles.authErrorText}>{authError}</Text>
              </View>
            ) : null}

            {/* FOOTER */}
            <View style={styles.footer}>
              <Text style={styles.footerText}>{t('alreadyAccount')}</Text>
              <TouchableOpacity
                onPress={() => navigation.navigate('Login')}
                activeOpacity={0.82}
                hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
              >
                <Text style={styles.footerTextStrong}>{t('signIn')}</Text>
              </TouchableOpacity>
            </View>

            {/* Continue as Guest */}
            <TouchableOpacity
              onPress={() => {
                continueAsGuest();
                navigation.replace('Home');
              }}
              style={styles.guestButton}
              activeOpacity={0.85}
            >
              <Ionicons name="compass-outline" size={19} color="#6A1FA0" />
              <Text style={styles.guestButtonText}>{GUEST_LABELS[language] || GUEST_LABELS.en}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F6F0FB',
  },
  safeArea: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 24,
  },
  hero: {
    marginBottom: 22,
    paddingHorizontal: 4,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 22,
  },
  brandBadge: {
    width: 42,
    height: 42,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.9)',
    shadowColor: '#6A1FA0',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  brandLogo: {
    width: '100%',
    height: '100%',
  },
  brandName: {
    color: '#19171D',
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  title: {
    fontSize: 34,
    lineHeight: 40,
    fontWeight: '800',
    color: '#17141C',
    letterSpacing: -0.8,
  },
  subtitle: {
    marginTop: 8,
    color: '#6E6878',
    fontSize: 15,
    fontWeight: '500',
    letterSpacing: -0.1,
  },
  card: {
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderRadius: 30,
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.92)',
    shadowColor: '#3B1360',
    shadowOpacity: 0.12,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 14 },
    elevation: 8,
  },
  label: {
    color: '#4B4553',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 8,
    marginLeft: 2,
    letterSpacing: 0.2,
  },
  inputShell: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F7F5FA',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#ECE7F2',
    paddingHorizontal: 14,
    marginBottom: 16,
    minHeight: 54,
  },
  inputShellFocused: {
    backgroundColor: '#FCF9FF',
    borderColor: '#8B2FC9',
    shadowColor: '#8B2FC9',
    shadowOpacity: 0.14,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 0 },
  },
  inputIcon: {
    marginRight: 10,
  },
  input: {
    flex: 1,
    paddingVertical: 14,
    color: '#1C1922',
    fontSize: 16,
    fontWeight: '500',
  },
  eyeButton: {
    paddingLeft: 10,
    paddingVertical: 8,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#8B2FC9',
    paddingVertical: 16,
    borderRadius: 16,
    marginTop: 4,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    shadowColor: '#6A1FA0',
    shadowOpacity: 0.32,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  buttonDisabled: {
    opacity: 0.45,
    shadowOpacity: 0.12,
  },
  buttonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 16,
    letterSpacing: 0.2,
  },
  authErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#FEF1F0',
    borderWidth: 1,
    borderColor: '#F8D7D4',
  },
  authErrorText: {
    flex: 1,
    color: '#B42318',
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: 16,
    paddingHorizontal: 2,
  },
  footerText: {
    color: '#6E6878',
    fontSize: 13,
    fontWeight: '600',
  },
  footerTextStrong: {
    color: '#7A22B8',
    fontWeight: '800',
    fontSize: 13,
  },
  guestButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 8,
    marginTop: 10,
    marginBottom: 2,
  },
  guestButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#7A22B8',
  },
});
