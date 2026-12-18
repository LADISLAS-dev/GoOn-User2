import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Phone, PhoneOff, Video } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import {
  endCallSessionApi,
  getCallSessionApi,
} from '../services/api';

const CALL_TIMEOUT_MS = 45000;

function initials(name = '') {
  return String(name || '?')
    .split(' ')
    .map((part) => part?.[0] || '')
    .join('')
    .slice(0, 2)
    .toUpperCase() || '?';
}

export default function CallingScreen({ route, navigation }) {
  const { t } = useLanguage();
  const sessionId = String(route?.params?.sessionId || '');
  const receiverName = String(route?.params?.receiverName || '').trim() || t('videoCallTitle');
  const callType = route?.params?.callType === 'audio' ? 'audio' : 'video';
  const roomUrl = String(route?.params?.roomUrl || '');
  const [status, setStatus] = useState('ringing');
  const endedRef = useRef(false);
  const timeoutRef = useRef(null);

  const finish = useCallback((nextStatus) => {
    if (endedRef.current) return;
    endedRef.current = true;
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    setStatus(nextStatus);
  }, []);

  useEffect(() => {
    if (!sessionId) return undefined;
    let active = true;
    const poll = setInterval(async () => {
      try {
        const session = await getCallSessionApi(sessionId);
        if (!active || !session?.status) return;
        if (session.status === 'accepted') {
          finish('accepted');
          navigation?.replace?.('VideoCall', {
            meetingUrl: roomUrl,
            callType,
            roomLabel: receiverName,
            sessionId,
            isHost: true,
          });
        } else if (session.status === 'declined') {
          finish('declined');
          Alert.alert(t('callDeclinedTitle'), t('callDeclinedBody'), [
            { text: t('ok'), onPress: () => navigation?.goBack?.() },
          ]);
        } else if (session.status === 'ended' || session.status === 'missed') {
          finish('ended');
          navigation?.goBack?.();
        }
      } catch (_) {}
    }, 1500);

    timeoutRef.current = setTimeout(async () => {
      if (!active || endedRef.current) return;
      finish('no_answer');
      try {
        if (sessionId) await endCallSessionApi(sessionId);
      } catch (_) {}
      Alert.alert(t('callNoAnswerTitle'), t('callNoAnswerBody'), [
        { text: t('ok'), onPress: () => navigation?.goBack?.() },
      ]);
    }, CALL_TIMEOUT_MS);

    return () => {
      active = false;
      clearInterval(poll);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [callType, finish, navigation, receiverName, roomUrl, sessionId, t]);

  const cancel = async () => {
    if (endedRef.current) return;
    endedRef.current = true;
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    try {
      if (sessionId) await endCallSessionApi(sessionId);
    } catch (_) {}
    navigation?.goBack?.();
  };

  const isAudio = callType === 'audio';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View pointerEvents="none" style={styles.orbA} />
      <View pointerEvents="none" style={styles.orbB} />
      <View style={styles.content}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initials(receiverName)}</Text>
        </View>
        <Text style={styles.name} numberOfLines={2}>{receiverName}</Text>
        <View style={styles.typeRow}>
          {isAudio ? <Phone size={16} color="#FFFFFF" strokeWidth={2.4} /> : <Video size={16} color="#FFFFFF" strokeWidth={2.4} />}
          <Text style={styles.typeText}>
            {status === 'ringing'
              ? t(isAudio ? 'callingAudio' : 'callingVideo')
              : t('callingRinging')}
          </Text>
        </View>
      </View>

      <View style={styles.actions}>
        <TouchableOpacity
          style={styles.cancelBtn}
          onPress={cancel}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('callingCancel')}
        >
          <PhoneOff size={28} color="#FFFFFF" strokeWidth={2.4} />
        </TouchableOpacity>
        <Text style={styles.cancelLabel}>{t('callingCancel')}</Text>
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
  avatar: {
    width: 112, height: 112, borderRadius: 56, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 2, borderColor: 'rgba(255,255,255,0.28)',
  },
  avatarText: { color: '#FFFFFF', fontSize: 38, fontWeight: '900' },
  name: { color: '#FFFFFF', fontSize: 28, fontWeight: '900', textAlign: 'center', letterSpacing: -0.4 },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  typeText: { color: 'rgba(255,255,255,0.86)', fontSize: 15, fontWeight: '600' },
  actions: { alignItems: 'center', paddingBottom: 36, paddingTop: 12, gap: 10 },
  cancelBtn: {
    width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#E5484D',
    shadowColor: '#1B0B2E', shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  cancelLabel: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
});
