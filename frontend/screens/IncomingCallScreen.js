import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, Vibration, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Phone, PhoneOff, Video } from 'lucide-react-native';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { useLanguage } from '../context/LanguageContext';
import {
  acceptCallSessionApi,
  declineCallSessionApi,
  endCallSessionApi,
  getCallSessionApi,
} from '../services/api';

const RINGTONE = require('../assets/sounds/ringtone.wav');
const RING_TIMEOUT_MS = 45000;

function initials(name = '') {
  return String(name || '?')
    .split(' ')
    .map((part) => part?.[0] || '')
    .join('')
    .slice(0, 2)
    .toUpperCase() || '?';
}

export default function IncomingCallScreen({ route, navigation }) {
  const { t } = useLanguage();
  const sessionId = String(route?.params?.sessionId || '');
  const callerName = String(route?.params?.callerName || '').trim() || t('incomingCall');
  const callType = route?.params?.callType === 'audio' ? 'audio' : 'video';
  const roomUrl = String(route?.params?.roomUrl || '');
  const [busy, setBusy] = useState('');
  const playerRef = useRef(null);
  const stoppedRef = useRef(false);
  const timeoutRef = useRef(null);

  const stopRinging = useCallback(() => {
    if (stoppedRef.current) return;
    stoppedRef.current = true;
    try { Vibration.cancel(); } catch (_) {}
    try {
      playerRef.current?.pause?.();
      playerRef.current?.remove?.();
    } catch (_) {}
    playerRef.current = null;
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
          shouldPlayInBackground: false,
        });
      } catch (_) {}
      try {
        const player = createAudioPlayer(RINGTONE);
        player.loop = true;
        player.volume = 1;
        player.play();
        playerRef.current = player;
      } catch (_) {}
      try { Vibration.vibrate([0, 800, 600], true); } catch (_) {}
    })();

    timeoutRef.current = setTimeout(() => {
      if (!active) return;
      stopRinging();
      if (sessionId) endCallSessionApi(sessionId).catch(() => {});
      navigation?.goBack?.();
    }, RING_TIMEOUT_MS);

    return () => {
      active = false;
      stopRinging();
    };
  }, [navigation, sessionId, stopRinging]);

  useEffect(() => {
    if (!sessionId) return undefined;
    let active = true;
    const poll = setInterval(async () => {
      try {
        const session = await getCallSessionApi(sessionId);
        if (!active || !session?.status) return;
        if (session.status !== 'ringing') {
          stopRinging();
          navigation?.goBack?.();
        }
      } catch (_) {}
    }, 1500);
    return () => {
      active = false;
      clearInterval(poll);
    };
  }, [navigation, sessionId, stopRinging]);

  const accept = async () => {
    if (busy) return;
    setBusy('accept');
    stopRinging();
    try {
      if (sessionId) await acceptCallSessionApi(sessionId).catch(() => {});
    } catch (_) {}
    navigation?.replace?.('VideoCall', {
      meetingUrl: roomUrl,
      callType,
      roomLabel: callerName,
      sessionId,
      isHost: false,
    });
  };

  const decline = async () => {
    if (busy) return;
    setBusy('decline');
    stopRinging();
    try {
      if (sessionId) await declineCallSessionApi(sessionId);
    } catch (_) {}
    navigation?.goBack?.();
  };

  const isAudio = callType === 'audio';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View pointerEvents="none" style={styles.orbA} />
      <View pointerEvents="none" style={styles.orbB} />
      <View style={styles.content}>
        <Text style={styles.eyebrow}>{t('incomingCall')}</Text>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initials(callerName)}</Text>
        </View>
        <Text style={styles.name} numberOfLines={2}>{callerName}</Text>
        <View style={styles.typeRow}>
          {isAudio ? <Phone size={16} color="#FFFFFF" strokeWidth={2.4} /> : <Video size={16} color="#FFFFFF" strokeWidth={2.4} />}
          <Text style={styles.typeText}>{t(isAudio ? 'incomingCallAudio' : 'incomingCallVideo')}</Text>
        </View>
      </View>

      <View style={styles.actions}>
        <View style={styles.actionItem}>
          <TouchableOpacity
            style={[styles.roundBtn, styles.declineBtn]}
            onPress={decline}
            disabled={Boolean(busy)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('incomingCallDecline')}
          >
            <PhoneOff size={28} color="#FFFFFF" strokeWidth={2.4} />
          </TouchableOpacity>
          <Text style={styles.actionLabel}>{t('incomingCallDecline')}</Text>
        </View>
        <View style={styles.actionItem}>
          <TouchableOpacity
            style={[styles.roundBtn, styles.acceptBtn]}
            onPress={accept}
            disabled={Boolean(busy)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('incomingCallAccept')}
          >
            {isAudio
              ? <Phone size={28} color="#FFFFFF" strokeWidth={2.4} />
              : <Video size={28} color="#FFFFFF" strokeWidth={2.4} />}
          </TouchableOpacity>
          <Text style={styles.actionLabel}>{t('incomingCallAccept')}</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#4C1D95', overflow: 'hidden' },
  orbA: {
    position: 'absolute', width: 320, height: 320, borderRadius: 160,
    backgroundColor: 'rgba(255,255,255,0.10)', top: -120, right: -100,
  },
  orbB: {
    position: 'absolute', width: 260, height: 260, borderRadius: 130,
    backgroundColor: 'rgba(139,47,201,0.55)', bottom: -90, left: -80,
  },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 14 },
  eyebrow: { color: 'rgba(255,255,255,0.78)', fontSize: 12, fontWeight: '800', letterSpacing: 1.4, textTransform: 'uppercase' },
  avatar: {
    width: 112, height: 112, borderRadius: 56, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 2, borderColor: 'rgba(255,255,255,0.28)',
  },
  avatarText: { color: '#FFFFFF', fontSize: 38, fontWeight: '900' },
  name: { color: '#FFFFFF', fontSize: 28, fontWeight: '900', textAlign: 'center', letterSpacing: -0.4 },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  typeText: { color: 'rgba(255,255,255,0.86)', fontSize: 15, fontWeight: '600' },
  actions: {
    flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center',
    paddingHorizontal: 24, paddingBottom: 36, paddingTop: 12,
  },
  actionItem: { alignItems: 'center', gap: 10 },
  roundBtn: {
    width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#1B0B2E', shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  declineBtn: { backgroundColor: '#E5484D' },
  acceptBtn: { backgroundColor: '#22C55E' },
  actionLabel: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
});
