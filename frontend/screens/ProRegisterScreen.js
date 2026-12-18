import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { useUser } from '../context/UserContext';
import { useLanguage } from '../context/LanguageContext';

export default function RegisterScreen({ navigation }) {
  const { register, verifyEmailAndCompleteRegistration, resendVerification } = useUser();
  const { t } = useLanguage();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [secure, setSecure] = useState(true);
  const [authError, setAuthError] = useState('');
  const [pendingVerification, setPendingVerification] = useState(null);
  const [registerLoading, setRegisterLoading] = useState(false);
  const [verificationChecking, setVerificationChecking] = useState(false);
  const [verificationResending, setVerificationResending] = useState(false);
  const [verificationError, setVerificationError] = useState('');
  const [verificationMessage, setVerificationMessage] = useState('');

  const handleRegister = async () => {
    setAuthError('');
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();
    if (!cleanEmail || !cleanName) {
      setAuthError(t('requiredNameEmail', 'Name and email are required.'));
      return;
    }
    if (String(password || '').length < 6) {
      setAuthError(t('registerWeakPassword'));
      return;
    }
    if (password !== confirmPassword) {
      setAuthError(t('passwordsDoNotMatch', 'Passwords do not match.'));
      return;
    }

    setRegisterLoading(true);
    const res = await register(cleanEmail, password, cleanName);
    setRegisterLoading(false);

    if (res.success && res.verificationRequired) {
      setPendingVerification({ email: res.email || cleanEmail, name: cleanName });
      setVerificationError('');
      setVerificationMessage(res.verificationSent === false ? t('verificationEmailSendFailed') : '');
      return;
    }

    if (!res.success) {
      const raw = String(res.error || '');
      if (/email-already-in-use|already in use/i.test(raw)) setAuthError(t('registerEmailInUse'));
      else if (/weak-password/i.test(raw)) setAuthError(t('registerWeakPassword'));
      else if (/invalid-email/i.test(raw)) setAuthError(t('invalidEmail'));
      else setAuthError(raw || t('registerFailed'));
    }
  };

  const handleCheckVerification = async () => {
    if (!pendingVerification || verificationChecking || verificationResending) return;
    setVerificationChecking(true);
    setVerificationError('');
    setVerificationMessage('');
    const res = await verifyEmailAndCompleteRegistration({
      email: pendingVerification.email,
      password,
      name: pendingVerification.name || name.trim(),
    });
    if (!res.success) {
      if (String(res.errorCode || '').toUpperCase() === 'EMAIL_NOT_VERIFIED') setVerificationError(t('verificationEmailNotYet'));
      else setVerificationError(res.error || t('registerFailed'));
    }
    setVerificationChecking(false);
  };

  const handleResendVerification = async () => {
    if (!pendingVerification || verificationResending || verificationChecking) return;
    setVerificationResending(true);
    setVerificationError('');
    setVerificationMessage('');
    const res = await resendVerification(pendingVerification.email, password);
    if (!res.success) setVerificationError(res.error || t('registerFailed'));
    else if (res.verified) setVerificationMessage(t('verificationAlreadyVerified'));
    else setVerificationMessage(t('verificationEmailResent'));
    setVerificationResending(false);
  };

  const isDisabled = !email.trim() || !password || !name.trim() || !confirmPassword || registerLoading;

  if (pendingVerification) {
    const busy = verificationChecking || verificationResending;
    return (
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.card}>
          <Text style={styles.title}>{t('verificationTitle')}</Text>
          <Text style={styles.subtitle}>{t('verificationSubtitle')}</Text>
          <Text style={styles.verifyBody}>{t('verificationBody').replace('{email}', pendingVerification.email)}</Text>
          <Text style={styles.verifyHint}>{t('verificationInstructions')}</Text>
          <Text style={styles.verifyHint}>{t('verificationSpamHint')}</Text>
          {!!verificationError ? <Text style={styles.errorText}>{verificationError}</Text> : null}
          {!!verificationMessage ? <Text style={styles.successText}>{verificationMessage}</Text> : null}
          <TouchableOpacity onPress={handleCheckVerification} disabled={busy} style={[styles.button, busy && styles.buttonDisabled]}>
            {verificationChecking ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{t('verificationCheckButton')}</Text>}
          </TouchableOpacity>
          <TouchableOpacity onPress={handleResendVerification} disabled={busy} style={styles.resendButton}>
            <Text style={styles.resendText}>{verificationResending ? t('verificationSending') : t('verificationResendButton')}</Text>
          </TouchableOpacity>
          <View style={styles.footer}>
            <Text style={styles.footerText}>{t('alreadyAccount')}</Text>
            <TouchableOpacity onPress={() => navigation.navigate('Login')}>
              <Text style={styles.footerTextStrong}>{t('signIn')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.card}>
        <Text style={styles.title}>{t('registerTitle')}</Text>
        <Text style={styles.subtitle}>
          {t('registerSubtitle')}
        </Text>

        {/* NAME */}
        <View style={styles.inputBox}>
          <Text style={styles.label}>{t('name')}</Text>
          <TextInput
            placeholder={t('name')}
            placeholderTextColor="#8E8E93"
            value={name}
            onChangeText={setName}
            style={styles.input}
          />
        </View>

        {/* EMAIL */}
        <View style={styles.inputBox}>
          <Text style={styles.label}>{t('email')}</Text>
          <TextInput
            placeholder={t('email')}
            placeholderTextColor="#8E8E93"
            value={email}
            onChangeText={setEmail}
            style={styles.input}
            autoCapitalize="none"
          />
        </View>

        {/* PASSWORD */}
        <View style={styles.inputBox}>
          <Text style={styles.label}>{t('password')}</Text>
          <View style={styles.passwordRow}>
            <TextInput
              placeholder="••••••••"
              placeholderTextColor="#8E8E93"
              value={password}
              onChangeText={setPassword}
              secureTextEntry={secure}
              style={styles.inputFlex}
            />
            <TouchableOpacity onPress={() => setSecure(!secure)}>
              <Text style={styles.show}>
                {secure ? t('show') : t('hide')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* CONFIRM PASSWORD */}
        <View style={styles.inputBox}>
          <Text style={styles.label}>{t('confirmPassword')}</Text>
          <TextInput
            placeholder="••••••••"
            placeholderTextColor="#8E8E93"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            secureTextEntry
            style={styles.input}
          />
        </View>

        {/* BUTTON */}
        <TouchableOpacity
          onPress={handleRegister}
          disabled={isDisabled}
          style={[
            styles.button,
            isDisabled && styles.buttonDisabled,
          ]}
        >
          {registerLoading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>{t('createAccount')}</Text>
          )}
        </TouchableOpacity>

        {!!authError ? <Text style={styles.errorText}>{authError}</Text> : null}

        {/* FOOTER */}
        <View style={styles.footer}>
          <Text style={styles.footerText}>{t('alreadyAccount')}</Text>
          <TouchableOpacity onPress={() => navigation.navigate('Login')}>
            <Text style={styles.footerTextStrong}>{t('signIn')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F0E6F8',
    justifyContent: 'center',
    padding: 20,
  },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 28,
    padding: 24,
    borderWidth: 1,
    borderColor: '#D9D2E8',
    shadowColor: '#7421A8',
    shadowOpacity: 0.08,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
  },

  title: {
    fontSize: 28,
    fontWeight: '900',
    color: '#251A34',
    marginBottom: 6,
    letterSpacing: -0.5,
  },

  subtitle: {
    color: '#8B7A9F',
    marginBottom: 24,
    fontSize: 14,
    fontWeight: '500',
  },

  inputBox: {
    marginBottom: 16,
  },

  label: {
    color: '#7421A8',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },

  input: {
    backgroundColor: '#F9F5FE',
    borderRadius: 14,
    padding: 14,
    color: '#251A34',
    borderWidth: 1,
    borderColor: '#D9D2E8',
    fontSize: 15,
  },

  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9F5FE',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#D9D2E8',
    paddingRight: 12,
  },

  inputFlex: {
    flex: 1,
    padding: 14,
    color: '#251A34',
    fontSize: 15,
  },

  show: {
    color: '#8F2AC3',
    fontWeight: '700',
    fontSize: 13,
  },

  button: {
    backgroundColor: '#8F2AC3',
    padding: 16,
    borderRadius: 16,
    alignItems: 'center',
    marginTop: 10,
    shadowColor: '#7421A8',
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },

  buttonDisabled: {
    opacity: 0.5,
  },

  buttonText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 16,
  },

  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 24,
    gap: 8,
  },

  footerText: {
    color: '#8B7A9F',
    fontSize: 14,
    fontWeight: '500',
  },

  footerTextStrong: {
    color: '#8F2AC3',
    fontWeight: '800',
    fontSize: 14,
  },
  verifyBody: {
    color: '#251A34',
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 22,
    marginBottom: 10,
  },
  verifyHint: {
    color: '#6E6878',
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 8,
  },
  errorText: {
    color: '#C0392B',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 10,
    marginTop: 6,
  },
  successText: {
    color: '#237A4A',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 10,
    marginTop: 6,
  },
  resendButton: {
    alignItems: 'center',
    paddingVertical: 12,
    marginTop: 6,
  },
  resendText: {
    color: '#7421A8',
    fontSize: 13,
    fontWeight: '700',
  },
});