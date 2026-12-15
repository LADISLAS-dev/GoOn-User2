import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import GoonSwitch from '../components/GoonSwitch';
import * as Notifications from 'expo-notifications';
import * as Location from 'expo-location';
import * as Device from 'expo-device';
import { syncNearbyBusinessGeofences, stopNearbyBusinessGeofences } from '../services/backgroundGeofencing';

import { useLanguage } from '../context/LanguageContext';
import { useUser } from '../context/UserContext';
import {
  getNotificationPreferencesApi,
  getPushTokenDiagnostic,
  removePushToken,
  sendDiagnosticTestPush,
  updatePushToken,
  updateNotificationPreferencesApi,
} from '../services/api';
import {
  getPushRuntimeContext,
  registerForPushNotifications,
  setNotificationDisplayPreferences,
} from '../services/notificationService';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  getNotificationPreferences,
  saveNotificationPreferences,
} from '../services/notificationPreferences';

const POLLING_OPTIONS = [8, 15, 30, 60];
const DIGEST_INTERVAL_OPTIONS = [1, 2, 4, 8, 12, 24];

const C = {
  bg: '#F5F3FF',
  card: '#FFFFFF',
  border: '#E9D5FF',
  title: '#1F1147',
  text: '#334155',
  muted: '#64748B',
  accent: '#7C3AED',
  accentSoft: '#EDE9FE',
  success: '#10B981',
  danger: '#EF4444',
};

function OptionRow({ label, hint, value, onChange, disabled = false }) {
  return (
    <View style={[styles.optionRow, disabled && styles.optionRowDisabled]}>
      <View style={styles.optionTextWrap}>
        <Text style={styles.optionLabel}>{label}</Text>
        {hint ? <Text style={styles.optionHint}>{hint}</Text> : null}
      </View>
      <GoonSwitch
        trackColor={{ false: '#CBD5E1', true: '#C4B5FD' }}
        thumbColor={value ? C.accent : '#FFFFFF'}
        value={Boolean(value)}
        onValueChange={onChange}
        disabled={disabled}
      />
    </View>
  );
}

export default function NotificationLabsScreen() {
  const { t, language } = useLanguage();
  const { user, isAuthenticated } = useUser();

  const [prefs, setPrefs] = useState(DEFAULT_NOTIFICATION_PREFERENCES);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [permissionStatus, setPermissionStatus] = useState('unknown');
  const [backgroundLocationPermissionStatus, setBackgroundLocationPermissionStatus] = useState('unknown');
  const [backgroundLocationCanAskAgain, setBackgroundLocationCanAskAgain] = useState(true);
  const [tokenInfo, setTokenInfo] = useState({ token: null, count: 0 });

  const tr = useCallback((key, fallback) => {
    const value = t(key);
    return value === key ? fallback : value;
  }, [t]);

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const [storedPrefs, permissions, backgroundLocationPermission, diagnostic] = await Promise.all([
        getNotificationPreferences(),
        Notifications.getPermissionsAsync(),
        Platform.OS === 'web'
          ? Promise.resolve({ status: 'unavailable', canAskAgain: false })
          : Location.getBackgroundPermissionsAsync().catch(() => ({ status: 'unknown', canAskAgain: false })),
        isAuthenticated ? getPushTokenDiagnostic().catch(() => null) : Promise.resolve(null),
      ]);

      const remotePrefs = isAuthenticated
        ? await getNotificationPreferencesApi().catch(() => null)
        : null;
      const effectivePrefs = remotePrefs ? { ...storedPrefs, ...remotePrefs } : storedPrefs;

      setPrefs(effectivePrefs);
      setNotificationDisplayPreferences(effectivePrefs);
      setPermissionStatus(permissions?.status || 'unknown');
      setBackgroundLocationPermissionStatus(backgroundLocationPermission?.status || 'unknown');
      setBackgroundLocationCanAskAgain(backgroundLocationPermission?.canAskAgain !== false);
      setTokenInfo({
        token: diagnostic?.expoPushToken || null,
        count: Number(diagnostic?.totalTokens || 0),
      });
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const persist = useCallback(async (next) => {
    setSaving(true);
    try {
      const saved = await saveNotificationPreferences(next);
      if (isAuthenticated) {
        await updateNotificationPreferencesApi(saved).catch(() => null);
      }
      setPrefs(saved);
      setNotificationDisplayPreferences(saved);
      return saved;
    } finally {
      setSaving(false);
    }
  }, [isAuthenticated]);

  const handleMasterToggle = useCallback(async (enabled) => {
    if (!enabled) await stopNearbyBusinessGeofences();
    const saved = await persist({ ...prefs, masterEnabled: enabled });

    if (!user?._id) return;

    if (!enabled) {
      if (user?.expoPushToken) {
        await removePushToken(user._id, user.expoPushToken);
      }
      await loadState();
      return;
    }

    const token = await registerForPushNotifications();
    if (!token) {
      Alert.alert(tr('error', 'Erreur'), tr('noPushToken', 'Impossible de récupérer un token push sur cet appareil.'));
      return;
    }

    await updatePushToken(user._id, token, getPushRuntimeContext());
    setNotificationDisplayPreferences(saved);
    await loadState();
  }, [loadState, persist, prefs, tr, user]);

  const handleNearbyBusinessToggle = useCallback(async (enabled) => {
    if (enabled) {
      if (!prefs.masterEnabled || !prefs.allowGeneral) {
        Alert.alert(
          language?.startsWith('fr') ? 'Notifications generales requises' : 'General notifications required',
          language?.startsWith('fr')
            ? 'Activez les notifications generales pour recevoir les alertes de proximite.'
            : 'Enable general notifications to receive nearby business alerts.'
        );
        return;
      }

      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        Alert.alert(
          language?.startsWith('fr') ? 'Localisation requise' : 'Location permission required',
          language?.startsWith('fr')
            ? "Autorisez la localisation lorsque l'app est ouverte pour activer cette option."
            : 'Allow location while the app is open to enable this option.'
        );
        return;
      }
    }

    if (!enabled) {
      await stopNearbyBusinessGeofences();
      await persist({ ...prefs, nearbyBusinessNotifications: false, nearbyBackgroundNotifications: false });
      return;
    }
    await persist({ ...prefs, nearbyBusinessNotifications: true });
  }, [language, persist, prefs]);

  const handleBackgroundGeofenceToggle = useCallback(async (enabled) => {
    if (!enabled) {
      await stopNearbyBusinessGeofences();
      await persist({ ...prefs, nearbyBackgroundNotifications: false });
      return;
    }
    if (Platform.OS === 'web') return;
    if (!Device.isDevice) {
      Alert.alert(
        language?.startsWith('fr') ? 'Simulateur' : 'Simulator',
        language?.startsWith('fr') ? 'Les alertes en arrière-plan sont désactivées sur le simulateur.' : 'Background alerts are disabled on the simulator.',
      );
      return;
    }
    if (!prefs.nearbyBusinessNotifications || !prefs.masterEnabled || !prefs.allowGeneral) {
      Alert.alert(
        language?.startsWith('fr') ? 'Alertes de proximite requises' : 'Nearby alerts required',
        language?.startsWith('fr') ? 'Activez d’abord les alertes de proximite.' : 'Enable nearby alerts first.',
      );
      return;
    }

    try {
      const foreground = await Location.getForegroundPermissionsAsync();
      const foregroundPermission = foreground.status === 'granted'
        ? foreground
        : await Location.requestForegroundPermissionsAsync();
      if (foregroundPermission.status !== 'granted') return;

      const currentBackground = await Location.getBackgroundPermissionsAsync();
      const backgroundPermission = currentBackground.status === 'granted'
        ? currentBackground
        : currentBackground.canAskAgain === false
          ? currentBackground
          : await Location.requestBackgroundPermissionsAsync();
      setBackgroundLocationPermissionStatus(backgroundPermission.status || 'unknown');
      setBackgroundLocationCanAskAgain(backgroundPermission.canAskAgain !== false);
      if (backgroundPermission.status !== 'granted') {
        if (backgroundPermission.canAskAgain === false) await Linking.openSettings();
        else await persist({ ...prefs, nearbyBackgroundNotifications: false });
        return;
      }

      await persist({ ...prefs, nearbyBackgroundNotifications: true });
      await syncNearbyBusinessGeofences();
    } catch (error) {
      Alert.alert(
        language?.startsWith('fr') ? 'Localisation indisponible' : 'Location unavailable',
        error?.message || (language?.startsWith('fr') ? 'Impossible d’activer les alertes en arrière-plan.' : 'Unable to enable background alerts.'),
      );
    }
  }, [language, persist, prefs]);

  const handleGeneralUpdatesToggle = useCallback(async (enabled) => {
    if (!enabled) await stopNearbyBusinessGeofences();
    await persist({ ...prefs, allowGeneral: enabled });
  }, [persist, prefs]);

  const handlePermissionRequest = useCallback(async () => {
    const req = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: true, allowSound: true },
    });
    setPermissionStatus(req?.status || 'unknown');
  }, []);

  const handleResyncToken = useCallback(async () => {
    if (!user?._id) return;

    const token = await registerForPushNotifications();
    if (!token) {
      Alert.alert(tr('error', 'Erreur'), tr('noPushToken', 'Impossible de récupérer un token push sur cet appareil.'));
      return;
    }

    await updatePushToken(user._id, token, getPushRuntimeContext());
    await loadState();
    Alert.alert(tr('success', 'Succès'), tr('profileUpdated', 'Profil mis a jour'));
  }, [loadState, tr, user?._id]);

  const handleSendTest = useCallback(async () => {
    try {
      const result = await sendDiagnosticTestPush();
      Alert.alert(
        tr('success', 'Succès'),
        `${tr('sendNotificationButton', 'Notification envoyee')} (${result?.messagesQueued || 0})`
      );
    } catch (error) {
      Alert.alert(tr('error', 'Erreur'), error?.response?.data?.error || error?.message || tr('pushTestFailed', 'Push test failed'));
    }
  }, [tr]);

  const handleSendLocalNearbyPreview = useCallback(async () => {
    try {
      const permission = await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowBadge: true, allowSound: true },
      });
      if (permission.status !== 'granted') {
        Alert.alert(tr('error', 'Erreur'), tr('permissionDenied', 'Autorise les notifications pour afficher le test.'));
        return;
      }

      const isFrench = String(language || '').toLowerCase().startsWith('fr');
      const title = isFrench ? 'Un commerce près de vous' : 'A business near you';
      const message = isFrench
        ? 'Commerce de test est à proximité. Découvrez sa vitrine sur GoOn.'
        : 'Test business is nearby. Explore its storefront on GoOn.';
      await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body: message,
          data: {
            type: 'business_nearby',
            reasonCode: 'nearby',
            localPreview: true,
            title,
            message,
            senderName: 'GoOn',
            read: true,
            createdAt: new Date().toISOString(),
          },
          ...(Platform.OS === 'android' ? { channelId: 'default' } : {}),
        },
        trigger: null,
      });
    } catch (error) {
      Alert.alert(tr('error', 'Erreur'), error?.message || tr('pushTestFailed', 'Échec du test de notification'));
    }
  }, [language, tr]);

  const permissionLabel = useMemo(() => {
    if (permissionStatus === 'granted') return tr('permissionGranted', 'Granted');
    if (permissionStatus === 'denied') return tr('permissionDenied', 'Denied');
    return permissionStatus;
  }, [permissionStatus, tr]);

  if (loading) {
    return (
      <SafeAreaView style={styles.loadingWrap}>
        <ActivityIndicator size="large" color={C.accent} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>{tr('notificationLabsTitle', 'Notification Labs')}</Text>
        <Text style={styles.subtitle}>{tr('notificationLabsSubtitle', 'Push settings and experience')}</Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{tr('status', 'Status')}</Text>
          <Text style={styles.statusLine}>{tr('permission', 'Permission')}: <Text style={styles.statusValue}>{permissionLabel}</Text></Text>
          <Text style={styles.statusLine}>{tr('tokenLabel', 'Token')}: <Text style={styles.statusValue}>{tokenInfo.token ? tr('available', 'Available') : tr('missing', 'Missing')}</Text></Text>
          <Text style={styles.statusLine}>{tr('storedTokens', 'Stored tokens')}: <Text style={styles.statusValue}>{tokenInfo.count}</Text></Text>

          <View style={styles.inlineActions}>
            <TouchableOpacity style={styles.secondaryBtn} onPress={handlePermissionRequest}>
              <Text style={styles.secondaryBtnText}>{tr('requestPermission', 'Request permission')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryBtn} onPress={() => Linking.openSettings()}>
              <Text style={styles.secondaryBtnText}>{tr('openSettings', 'Open settings')}</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{tr('global', 'Global')}</Text>
          <OptionRow
            label={tr('enableNotifications', 'Enable notifications')}
            hint={tr('enableNotificationsHint', 'Disable to stop pushes for this device')}
            value={prefs.masterEnabled}
            onChange={handleMasterToggle}
            disabled={saving}
          />
          <OptionRow
            label={tr('messages', 'Messages')}
            hint={tr('messagesNotifHint', 'Chat and direct message notifications')}
            value={prefs.allowMessages}
            onChange={(value) => persist({ ...prefs, allowMessages: value })}
            disabled={!prefs.masterEnabled || saving}
          />
          <OptionRow
            label={tr('bookings', 'Bookings')}
            hint={tr('bookingsNotifHint', 'Appointments and booking status updates')}
            value={prefs.allowBookings}
            onChange={(value) => persist({ ...prefs, allowBookings: value })}
            disabled={!prefs.masterEnabled || saving}
          />
          <OptionRow
            label={tr('generalUpdates', 'General updates')}
            hint={tr('generalUpdatesHint', 'Other app events and announcements')}
            value={prefs.allowGeneral}
            onChange={handleGeneralUpdatesToggle}
            disabled={!prefs.masterEnabled || saving}
          />
          <OptionRow
            label={language?.startsWith('fr') ? 'Nouveaux produits et menus' : 'New products and menu items'}
            hint={language?.startsWith('fr') ? 'Plats et produits ajoutes par les commerces suivis.' : 'New dishes and products from businesses you follow.'}
            value={prefs.allowNewProducts}
            onChange={(value) => persist({ ...prefs, allowNewProducts: value })}
            disabled={!prefs.masterEnabled || !prefs.allowGeneral || saving}
          />
          <OptionRow
            label={language?.startsWith('fr') ? 'Promotions' : 'Promotions'}
            hint={language?.startsWith('fr') ? 'Offres publiees par les commerces suivis.' : 'Offers published by businesses you follow.'}
            value={prefs.allowPromotions}
            onChange={(value) => persist({ ...prefs, allowPromotions: value })}
            disabled={!prefs.masterEnabled || !prefs.allowGeneral || saving}
          />
          <OptionRow
            label={language?.startsWith('fr') ? 'Nouveaux services' : 'New services'}
            hint={language?.startsWith('fr') ? 'Services ajoutes par les commerces suivis.' : 'Services added by businesses you follow.'}
            value={prefs.allowNewServices}
            onChange={(value) => persist({ ...prefs, allowNewServices: value })}
            disabled={!prefs.masterEnabled || !prefs.allowGeneral || saving}
          />
          <OptionRow
            label={language?.startsWith('fr') ? "Changements d'adresse" : 'Address changes'}
            hint={language?.startsWith('fr') ? "Quand un commerce suivi modifie son adresse." : 'When a followed business changes its address.'}
            value={prefs.allowAddressChanges}
            onChange={(value) => persist({ ...prefs, allowAddressChanges: value })}
            disabled={!prefs.masterEnabled || !prefs.allowGeneral || saving}
          />
          <OptionRow
            label={language?.startsWith('fr') ? 'Changements d horaires' : 'Hours changes'}
            hint={language?.startsWith('fr') ? 'Quand un commerce suivi modifie ses horaires.' : 'When a followed business updates its hours.'}
            value={prefs.allowBusinessHours}
            onChange={(value) => persist({ ...prefs, allowBusinessHours: value })}
            disabled={!prefs.masterEnabled || !prefs.allowGeneral || saving}
          />
          <OptionRow
            label={language?.startsWith('fr') ? 'Réponses à mes avis' : 'Replies to my reviews'}
            hint={language?.startsWith('fr') ? 'Quand un commerce répond à votre avis.' : 'When a business replies to your review.'}
            value={prefs.allowReviewResponses}
            onChange={(value) => persist({ ...prefs, allowReviewResponses: value })}
            disabled={!prefs.masterEnabled || !prefs.allowGeneral || saving}
          />
          <OptionRow
            label={language?.startsWith('fr') ? 'Evenements des commerces' : 'Business events'}
            hint={language?.startsWith('fr') ? 'Evenements publies par les commerces suivis.' : 'Events published by businesses you follow.'}
            value={prefs.allowBusinessEvents}
            onChange={(value) => persist({ ...prefs, allowBusinessEvents: value })}
            disabled={!prefs.masterEnabled || !prefs.allowGeneral || saving}
          />
          <OptionRow
            label={language?.startsWith('fr') ? 'Nouvelles photos' : 'New photos'}
            hint={language?.startsWith('fr') ? 'Photos ajoutees par les commerces suivis.' : 'Photos added by businesses you follow.'}
            value={prefs.allowBusinessPhotos}
            onChange={(value) => persist({ ...prefs, allowBusinessPhotos: value })}
            disabled={!prefs.masterEnabled || !prefs.allowGeneral || saving}
          />
          <OptionRow
            label={language?.startsWith('fr') ? 'Livraison disponible' : 'Delivery updates'}
            hint={language?.startsWith('fr') ? 'Quand un commerce suivi active la livraison.' : 'When a followed business enables delivery.'}
            value={prefs.allowDeliveryUpdates}
            onChange={(value) => persist({ ...prefs, allowDeliveryUpdates: value })}
            disabled={!prefs.masterEnabled || !prefs.allowGeneral || saving}
          />
          <OptionRow
            label={language?.startsWith('fr') ? 'Commerces a proximite' : 'Nearby businesses'}
            hint={language?.startsWith('fr')
              ? "Alertes pres des commerces suivis ou visites; votre position n'est pas conservee."
              : 'Alerts near businesses you follow or have visited; your location is not stored.'}
            value={prefs.nearbyBusinessNotifications}
            onChange={handleNearbyBusinessToggle}
            disabled={saving || (!prefs.masterEnabled && !prefs.nearbyBusinessNotifications) || (!prefs.allowGeneral && !prefs.nearbyBusinessNotifications)}
          />
          {prefs.nearbyBusinessNotifications ? (
            <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 8, marginLeft: 16, marginTop: -4, marginBottom: 12 }}>
              {[0.5, 1].map((radius) => {
                const selected = Number(prefs.nearbyRadiusKm) === radius;
                return (
                  <TouchableOpacity
                    key={radius}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected, disabled: saving }}
                    onPress={() => persist({ ...prefs, nearbyRadiusKm: radius })}
                    disabled={saving}
                    style={{ minWidth: 76, alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 4, borderWidth: 1, borderColor: selected ? C.accent : C.border, backgroundColor: selected ? C.accent : C.card }}
                  >
                    <Text style={{ color: selected ? '#FFFFFF' : C.text, fontSize: 13, fontWeight: '700' }}>{radius === 0.5 ? '500 m' : '1 km'}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}
          {Platform.OS !== 'web' ? (
            <>
              <OptionRow
                label={language?.startsWith('fr') ? 'Alertes quand l’app est fermee' : 'Alerts while the app is closed'}
                hint={language?.startsWith('fr') ? 'Demande l’autorisation système « Toujours ». Désactivez pour limiter le suivi à l’app ouverte.' : 'Requires system “Always” permission. Turn off to limit checks to when the app is open.'}
                value={prefs.nearbyBackgroundNotifications}
                onChange={handleBackgroundGeofenceToggle}
                disabled={saving || (!prefs.nearbyBusinessNotifications && !prefs.nearbyBackgroundNotifications)}
              />
              {prefs.nearbyBackgroundNotifications && backgroundLocationPermissionStatus !== 'granted' ? (
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={() => handleBackgroundGeofenceToggle(true)}
                  disabled={saving}
                >
                  <Text style={styles.secondaryBtnText}>
                    {backgroundLocationCanAskAgain
                      ? language?.startsWith('fr') ? 'Autoriser la localisation en arrière-plan' : 'Allow background location'
                      : language?.startsWith('fr') ? 'Ouvrir les réglages de localisation' : 'Open location settings'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{tr('display', 'Display')}</Text>
          <OptionRow
            label={tr('showBanners', 'Show banners')}
            hint={tr('showBannersHint', 'Display push banner on incoming notifications')}
            value={prefs.bannerEnabled}
            onChange={(value) => persist({ ...prefs, bannerEnabled: value })}
            disabled={!prefs.masterEnabled || saving}
          />
          <OptionRow
            label={tr('playSound', 'Play sound')}
            hint={tr('playSoundHint', 'Play sound when receiving notifications')}
            value={prefs.soundEnabled}
            onChange={(value) => persist({ ...prefs, soundEnabled: value })}
            disabled={!prefs.masterEnabled || saving}
          />
          <OptionRow
            label={tr('updateBadge', 'Update badge')}
            hint={tr('updateBadgeHint', 'Display unread count on app icon')}
            value={prefs.badgeEnabled}
            onChange={(value) => persist({ ...prefs, badgeEnabled: value })}
            disabled={!prefs.masterEnabled || saving}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{tr('quietHours', 'Quiet hours')}</Text>
          <OptionRow
            label={tr('enableQuietHours', 'Enable quiet hours')}
            hint={`${prefs.quietStart} - ${prefs.quietEnd}`}
            value={prefs.quietHoursEnabled}
            onChange={(value) => persist({ ...prefs, quietHoursEnabled: value })}
            disabled={!prefs.masterEnabled || saving}
          />
          <View style={styles.inlineActions}>
            <TouchableOpacity
              style={[styles.secondaryBtn, !prefs.masterEnabled && styles.btnDisabled]}
              disabled={!prefs.masterEnabled}
              onPress={() => persist({ ...prefs, quietStart: '22:00', quietEnd: '07:00' })}
            >
              <Text style={styles.secondaryBtnText}>{tr('nightPreset', 'Night preset')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.secondaryBtn, !prefs.masterEnabled && styles.btnDisabled]}
              disabled={!prefs.masterEnabled}
              onPress={() => persist({ ...prefs, quietStart: '13:00', quietEnd: '14:00' })}
            >
              <Text style={styles.secondaryBtnText}>{tr('lunchPreset', 'Lunch preset')}</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{tr('sync', 'Sync')}</Text>
          <Text style={styles.optionHint}>{tr('backgroundRefreshInterval', 'Background refresh interval')}</Text>
          <View style={styles.inlineActions}>
            {POLLING_OPTIONS.map((seconds) => {
              const active = Number(prefs.pollingIntervalSec) === seconds;
              return (
                <TouchableOpacity
                  key={String(seconds)}
                  style={[styles.chipBtn, active && styles.chipBtnActive]}
                  onPress={() => persist({ ...prefs, pollingIntervalSec: seconds })}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{seconds}s</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.inlineActions}>
            <TouchableOpacity style={styles.primaryBtn} onPress={handleResyncToken}>
              <Text style={styles.primaryBtnText}>{tr('resyncToken', 'Re-sync token')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.primaryBtn} onPress={handleSendTest}>
              <Text style={styles.primaryBtnText}>{tr('sendTestPush', 'Send test push')}</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.inlineActions}>
            <TouchableOpacity style={styles.primaryBtn} onPress={handleSendLocalNearbyPreview}>
              <Text style={styles.primaryBtnText}>{tr('localNearbyPreview', 'Local nearby preview')}</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{tr('digestMode', 'Digest mode')}</Text>
          <OptionRow
            label={tr('enableDigestSummary', 'Enable digest summary')}
            hint={tr('enableDigestSummaryHint', 'Group notifications and receive a periodic summary')}
            value={prefs.digestEnabled}
            onChange={(value) => persist({ ...prefs, digestEnabled: value })}
            disabled={!prefs.masterEnabled || saving}
          />
          <Text style={styles.optionHint}>{tr('digestInterval', 'Digest interval')}</Text>
          <View style={styles.inlineActions}>
            {DIGEST_INTERVAL_OPTIONS.map((hours) => {
              const active = Number(prefs.digestIntervalHours) === hours;
              return (
                <TouchableOpacity
                  key={String(hours)}
                  style={[styles.chipBtn, active && styles.chipBtnActive, !prefs.digestEnabled && styles.btnDisabled]}
                  disabled={!prefs.digestEnabled}
                  onPress={() => persist({ ...prefs, digestIntervalHours: hours })}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{hours}h</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bg,
  },
  loadingWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: C.bg,
  },
  content: {
    padding: 16,
    paddingBottom: 28,
    gap: 12,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: C.title,
  },
  subtitle: {
    marginTop: 2,
    marginBottom: 8,
    color: C.muted,
    fontSize: 13,
  },
  card: {
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: C.title,
  },
  statusLine: {
    color: C.text,
    fontSize: 13,
  },
  statusValue: {
    fontWeight: '800',
    color: C.title,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
    gap: 12,
  },
  optionRowDisabled: {
    opacity: 0.45,
  },
  optionTextWrap: {
    flex: 1,
  },
  optionLabel: {
    color: C.text,
    fontSize: 14,
    fontWeight: '700',
  },
  optionHint: {
    marginTop: 2,
    color: C.muted,
    fontSize: 12,
  },
  inlineActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: '#DDD6FE',
    backgroundColor: C.accentSoft,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  secondaryBtnText: {
    color: C.accent,
    fontWeight: '700',
    fontSize: 12,
  },
  primaryBtn: {
    backgroundColor: C.accent,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 12,
  },
  chipBtn: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: '#F8FAFC',
  },
  chipBtnActive: {
    borderColor: '#C4B5FD',
    backgroundColor: '#EDE9FE',
  },
  chipText: {
    color: '#334155',
    fontWeight: '700',
    fontSize: 12,
  },
  chipTextActive: {
    color: C.accent,
  },
  btnDisabled: {
    opacity: 0.45,
  },
});
