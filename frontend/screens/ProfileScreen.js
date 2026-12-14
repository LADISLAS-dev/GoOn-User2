import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { ArrowLeft, ChevronRight, Crown } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import { getGamificationProfile, updateMyProfile, uploadMediaAssetIfEnabled } from '../services/api';
import { auth } from '../services/firebase';
import { useUser } from '../context/UserContext';
import { useLanguage } from '../context/LanguageContext';
import { API_URL } from '../env';
import {
  inferAvatarFileName,
  inferAvatarMimeType,
  isLocalAssetUri,
  resolveAvatarUri,
  sanitizeAvatarForServer,
} from '../utils/profileUtils';
import { useNavigation } from '@react-navigation/native';
import AuthPromptModal from '../components/AuthPromptModal';
import UserLocationSelector from '../components/UserLocationSelector';
import { useTheme } from '../context/ThemeContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
const PURPLE = '#8B2FC9';
export default function ProfileScreen() {
  const navigation = useNavigation();
  const { user, isGuest, updateUserProfile, refreshUserProfile } = useUser();
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);
  useEffect(() => {
    if (isGuest) setShowAuthPrompt(true);
  }, [isGuest]);
  const { t, activeLanguage } = useLanguage();
  const { colors, isDark } = useTheme();
  const palette = GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'];
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [bio, setBio] = useState('');
  const [phone, setPhone] = useState('');
  const [avatar, setAvatar] = useState('');
  const [avatarAsset, setAvatarAsset] = useState(null);
  const [saving, setSaving] = useState(false);
  const [premium, setPremium] = useState(null);
  useEffect(() => {
    setName(user?.name || '');
    setEmail(user?.email || '');
    setBio(user?.bio || '');
    setPhone(user?.phone || '');
    setAvatar(user?.avatar || '');
    setAvatarAsset(null);
  }, [user?.name, user?.email, user?.bio, user?.phone, user?.avatar]);
  useEffect(() => {
    if (isGuest) {
      setPremium(null);
      return undefined;
    }
    let active = true;
    getGamificationProfile()
      .then((data) => { if (active) setPremium(data || null); })
      .catch(() => { if (active) setPremium(null); });
    return () => { active = false; };
  }, [isGuest, user?.firebaseUid]);
  const pickAvatar = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          t('permissionRequired', 'Permission requise'),
          t('permissionGallery', "Autorisez l'acces a la galerie")
        );
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.9,
      });
      if (!result.canceled && result.assets?.[0]?.uri) {
        setAvatar(result.assets[0].uri);
        setAvatarAsset(result.assets[0]);
      }
    } catch (e) {
      console.warn('Avatar picker error:', e?.message || e);
      Alert.alert(
        t('error', 'Erreur'),
        t('openGalleryError', "Impossible d'ouvrir la galerie.")
      );
    }
  };
  const onSave = async () => {
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanBio = bio.trim();
    const cleanPhone = phone.trim();
    const cleanLanguage = activeLanguage;
    if (!cleanName || !cleanEmail) {
      return Alert.alert(t('info'), t('requiredNameEmail'));
    }
    const firebaseUid = auth.currentUser?.uid || user?.firebaseUid;
    if (!firebaseUid) {
      return Alert.alert(t('error'), t('noAuthenticatedUser'));
    }
    try {
      setSaving(true);
      const isLocalAvatar = isLocalAssetUri(avatar) && !String(avatar).includes('/uploads/');
      const s3Avatar = isLocalAvatar && avatarAsset
        ? await uploadMediaAssetIfEnabled({
            asset: { ...avatarAsset, uri: avatar, fileName: avatarAsset.fileName || inferAvatarFileName(avatar), mimeType: avatarAsset.mimeType || inferAvatarMimeType(avatar) },
            purpose: 'avatar',
          })
        : null;
      let payload;
      if (s3Avatar) {
        payload = {
          firebaseUid,
          name: cleanName,
          email: cleanEmail,
          bio: cleanBio,
          phone: cleanPhone,
          language: cleanLanguage,
          avatar: s3Avatar.url,
          avatarMediaAssetId: s3Avatar.mediaAssetId,
        };
      } else if (isLocalAvatar) {
        const formData = new FormData();
        formData.append('firebaseUid', firebaseUid);
        formData.append('name', cleanName);
        formData.append('email', cleanEmail);
        formData.append('bio', cleanBio);
        formData.append('phone', cleanPhone);
        formData.append('language', cleanLanguage);
        formData.append('avatarFile', {
          uri: avatar,
          name: inferAvatarFileName(avatar),
          type: inferAvatarMimeType(avatar),
        });
        payload = formData;
      } else {
        payload = {
          firebaseUid,
          name: cleanName,
          email: cleanEmail,
          bio: cleanBio,
          phone: cleanPhone,
          language: cleanLanguage,
          avatar: sanitizeAvatarForServer(avatar),
          avatarMediaAssetId: avatar === user?.avatar ? user?.avatarMediaAssetId || null : null,
        };
      }
      const updated = await updateMyProfile(payload);
      if (!updated || typeof updated !== 'object') {
        throw new Error('Invalid profile response');
      }
      const optimistic = {
        ...user,
        ...updated,
        name: cleanName,
        email: cleanEmail,
        bio: cleanBio,
        phone: cleanPhone,
        language: cleanLanguage,
      };
      await updateUserProfile?.(optimistic);
      // Final source of truth from backend to keep Home/Profile/cache aligned.
      const synced = await refreshUserProfile?.(true);
      const finalProfile = synced || optimistic;
      setName(finalProfile?.name || cleanName);
      setEmail(finalProfile?.email || cleanEmail);
      setBio(finalProfile?.bio || cleanBio);
      setPhone(finalProfile?.phone || cleanPhone);
      setAvatar(finalProfile?.avatar || '');
      Alert.alert(t('ok', 'OK'), t('profileUpdated'), [
        {
          text: t('ok', 'OK'),
          onPress: () => navigation.navigate('UserHome'),
        },
      ]);
    } catch (e) {
      console.warn('Profile save error:', e?.message || e);
      Alert.alert(t('error'), t('saveError'));
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <SafeAreaView style={[styles.root, { backgroundColor: palette.background }]} edges={['top', 'bottom']}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.profileHeader}>
          <TouchableOpacity style={[styles.backButton, { backgroundColor: palette.surface }]} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={activeLanguage === 'fr' ? 'Retour' : 'Back'}><ArrowLeft size={21} color={palette.text} /></TouchableOpacity>
          <Text style={[styles.title, { color: palette.text, textAlign: 'left', flex: 1, marginBottom: 0 }]}>{t('profileTitle')}</Text>
        </View>
        <TouchableOpacity
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginBottom: 16, borderRadius: 12, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface }}
          onPress={() => navigation.navigate('GoOnPremium')}
          accessibilityRole="button"
          accessibilityLabel={activeLanguage === 'fr' ? 'Ouvrir GoOn Premium' : 'Open GoOn Premium'}
        >
          <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tint }}>
            <Crown size={22} color={colors.tintText} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.text, fontSize: 15, fontWeight: '800' }}>GoOn Premium</Text>
            <Text style={{ color: palette.textMuted, fontSize: 12, marginTop: 2 }}>
              {premium?.level
                ? (premium.nextLevel
                  ? `${premium.level.icon || ''} ${premium.level.name} · ${Math.max(0, Number(premium.nextLevel.threshold || 0) - Number(premium.lifetimePoints || 0))} ${activeLanguage === 'fr' ? 'pts avant la suite' : 'pts to next level'}`
                  : `${premium.level.icon || ''} ${premium.level.name} · ${activeLanguage === 'fr' ? 'niveau maximal' : 'maximum level'}`)
                : (activeLanguage === 'fr' ? 'Niveau, badges et missions' : 'Level, badges and missions')}
            </Text>
            {premium?.level ? (
              <View style={{ height: 4, borderRadius: 2, backgroundColor: palette.surfaceRaised, marginTop: 6, overflow: 'hidden' }}>
                <View style={{ height: 4, width: `${Math.max(0, Math.min(100, Number(premium.level.progress?.percent || 0)))}%`, backgroundColor: colors.pink }} />
              </View>
            ) : null}
          </View>
          <ChevronRight size={20} color={palette.textMuted} />
        </TouchableOpacity>
        <TouchableOpacity
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginBottom: 16, borderRadius: 12, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface }}
          onPress={() => navigation.navigate('Enterprise')}
          accessibilityRole="button"
          accessibilityLabel={activeLanguage === 'fr' ? 'Ouvrir mon évolution' : 'Open my progress'}
        >
          <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tint }}>
            <Crown size={22} color={colors.tintText} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.text, fontSize: 15, fontWeight: '800' }}>{activeLanguage === 'fr' ? 'Mon évolution' : 'My progress'}</Text>
            <Text style={{ color: palette.textMuted, fontSize: 12, marginTop: 2 }}>
              {activeLanguage === 'fr' ? 'Objectifs, score, badges et conseils' : 'Goals, score, badges and advice'}
            </Text>
          </View>
          <ChevronRight size={20} color={palette.textMuted} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.avatarWrap} onPress={pickAvatar} activeOpacity={0.85}>
          {resolveAvatarUri(avatar, API_URL) ? (
            <Image source={{ uri: resolveAvatarUri(avatar, API_URL) }} style={styles.avatar} />
          ) : (
            <View style={styles.avatarFallback}>
              <Text style={styles.avatarFallbackText}>
                {(name || user?.name || t('userDefault')).slice(0, 1).toUpperCase()}
              </Text>
            </View>
          )}
        </TouchableOpacity>
        <TouchableOpacity onPress={pickAvatar} activeOpacity={0.8}>
          <Text style={[styles.changeAvatarText, { color: colors.tintText }]}>{t('changeAvatar')}</Text>
        </TouchableOpacity>
        <Text style={[styles.label, { color: palette.text }]}>{t('profileName')}</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          style={[styles.input, { backgroundColor: palette.surface, color: palette.text, borderColor: palette.border }]}
          placeholder={t('profileName')}
          placeholderTextColor={palette.textMuted}
          accessibilityLabel={t('profileName')}
        />
        <Text style={[styles.label, { color: palette.text }]}>{t('profileEmail')}</Text>
        <TextInput
          value={email}
          onChangeText={setEmail}
          style={[styles.input, { backgroundColor: palette.surface, color: palette.text, borderColor: palette.border }]}
          keyboardType="email-address"
          autoCapitalize="none"
          placeholder={t('profileEmail')}
          placeholderTextColor={palette.textMuted}
          accessibilityLabel={t('profileEmail')}
        />
        <Text style={[styles.label, { color: palette.text }]}>{t('profilePhone', activeLanguage === 'fr' ? 'Telephone' : 'Phone')}</Text>
        <TextInput
          value={phone}
          onChangeText={setPhone}
          style={[styles.input, { backgroundColor: palette.surface, color: palette.text, borderColor: palette.border }]}
          placeholder={t('profilePhone', activeLanguage === 'fr' ? 'Telephone' : 'Phone')}
          placeholderTextColor={palette.textMuted}
          keyboardType="phone-pad"
          accessibilityLabel={t('profilePhone', activeLanguage === 'fr' ? 'Telephone' : 'Phone')}
        />
        <Text style={[styles.label, { color: palette.text }]}>{t('profileBio')}</Text>
        <TextInput
          value={bio}
          onChangeText={setBio}
          style={[styles.input, styles.bioInput, { backgroundColor: palette.surface, color: palette.text, borderColor: palette.border }]}
          placeholder={t('profileBio')}
          placeholderTextColor={palette.textMuted}
          accessibilityLabel={t('profileBio')}
          multiline
          textAlignVertical="top"
        />
        <UserLocationSelector />
        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: colors.pink }, saving && { opacity: 0.6 }]}
          onPress={onSave}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.saveText}>{t('submit')}</Text>
          )}
        </TouchableOpacity>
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
        featureName="accessProfile"
      />
    </SafeAreaView>
    </>
  );
}
const styles = StyleSheet.create({
  profileHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 16 },
  backButton: { width: 44, height: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  root: {
    flex: 1,
    backgroundColor: '#F8F0FF',
  },
  container: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 28,
  },
  avatarWrap: {
    alignSelf: 'center',
    marginTop: 8,
    marginBottom: 10,
  },
  avatar: {
    width: 118,
    height: 118,
    borderRadius: 59,
    borderWidth: 3,
    borderColor: '#E9D5FF',
  },
  avatarFallback: {
    width: 118,
    height: 118,
    borderRadius: 59,
    borderWidth: 3,
    borderColor: '#E9D5FF',
    backgroundColor: '#F3E8FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarFallbackText: {
    color: PURPLE,
    fontSize: 40,
    fontWeight: '800',
  },
  changeAvatarText: {
    textAlign: 'center',
    color: '#2D8CFF',
    fontWeight: '600',
    fontSize: 18,
    marginBottom: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: '#1A1A2E',
    marginBottom: 10,
    textAlign: 'center',
  },
  label: {
    fontSize: 15,
    color: '#111827',
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    backgroundColor: '#F5F6FA',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 16,
    color: '#111827',
  },
  bioInput: {
    minHeight: 88,
  },
  saveBtn: {
    marginTop: 22,
    backgroundColor: '#2D8CFF',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
  },
  saveText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 18,
  },
});
