import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { X } from 'lucide-react-native';
import * as Device from 'expo-device';
import * as ImagePicker from 'expo-image-picker';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { useLanguage } from '../context/LanguageContext';
import { normalizeMeetingUrl, isAllowedMeetingNavigation, applyCallTypeOptions } from '../utils/videoMeetingUrl';
import { canUseLiveKit } from '../utils/livekitRuntime';
import { getLiveKitRoomName } from '../utils/livekitCall';

const IOS_SAFARI_USER_AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const TEXT_SELECTION_SCRIPT = `
(function () {
  var style = document.createElement('style');
  style.textContent = '* { -webkit-user-select: text !important; user-select: text !important; -webkit-touch-callout: default !important; }';
  if (document.head) document.head.appendChild(style);
})();
true;
`;

export default function VideoCallScreen({ route, navigation }) {
  const { t, activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const isSimulator = Device.isDevice === false;
  const meetingUrl = route?.params?.meetingUrl || '';
  const callType = route?.params?.callType === 'audio' ? 'audio' : 'video';
  const isAudioCall = callType === 'audio';
  const roomLabel = route?.params?.roomLabel || t(isAudioCall ? 'audioRoomLabel' : 'videoRoomLabel');
  const [linkCopied, setLinkCopied] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [webviewKey, setWebviewKey] = useState(0);
  const [showStuckHelp, setShowStuckHelp] = useState(false);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [lastNavUrl, setLastNavUrl] = useState('');
  const [loadProgress, setLoadProgress] = useState(0);
  const [mediaPermission, setMediaPermission] = useState('pending');
  const [liveKitFailed, setLiveKitFailed] = useState(false);
  const hasUsablePageRef = useRef(false);

  const finalUrl = useMemo(() => applyCallTypeOptions(normalizeMeetingUrl(meetingUrl), callType), [meetingUrl, callType]);
  const liveKitRoomName = useMemo(() => getLiveKitRoomName(meetingUrl), [meetingUrl]);
  const LiveKitCallView = useMemo(() => {
    if (!liveKitRoomName || !canUseLiveKit()) return null;
    try {
      return require('../components/LiveKitCallView').default || null;
    } catch (error) {
      console.warn('LiveKit unavailable:', error?.message || error);
      return null;
    }
  }, [liveKitRoomName]);

  useEffect(() => {
    setLoadedOnce(false);
    setShowStuckHelp(false);
    setLoadError(false);
    setLastNavUrl('');
    setLoadProgress(0);
    hasUsablePageRef.current = false;
  }, [finalUrl, webviewKey]);

  useEffect(() => {
    if (!finalUrl || loadedOnce) return undefined;

    const timeoutId = setTimeout(() => {
      if (!loadedOnce) {
        setShowStuckHelp(true);
      }
    }, 9000);

    return () => clearTimeout(timeoutId);
  }, [finalUrl, loadedOnce, webviewKey]);

  const checkMediaPermissions = useCallback(async () => {
    let granted = true;
    try {
      const microphone = await requestRecordingPermissionsAsync();
      granted = Boolean(microphone?.granted);
    } catch (_) {
      granted = true;
    }
    if (granted && !isAudioCall) {
      try {
        const camera = await ImagePicker.requestCameraPermissionsAsync();
        granted = Boolean(camera?.granted);
      } catch (_) {
        granted = true;
      }
    }
    return granted;
  }, [isAudioCall]);

  useEffect(() => {
    if (isSimulator || !finalUrl) return undefined;
    let active = true;
    setMediaPermission('pending');
    checkMediaPermissions().then((granted) => {
      if (active) setMediaPermission(granted ? 'granted' : 'denied');
    });
    return () => { active = false; };
  }, [checkMediaPermissions, finalUrl, isSimulator]);

  if (LiveKitCallView && !liveKitFailed) {
    return (
      <LiveKitCallView
        meetingUrl={meetingUrl}
        roomName={liveKitRoomName}
        callType={callType}
        roomLabel={roomLabel}
        accentColor="#8B2FC9"
        onClose={() => navigation.goBack()}
        onFallback={() => setLiveKitFailed(true)}
      />
    );
  }

  const retryPermissions = async () => {
    setMediaPermission('pending');
    const granted = await checkMediaPermissions();
    setMediaPermission(granted ? 'granted' : 'denied');
  };

  const retryInApp = () => {
    setShowStuckHelp(false);
    setLoadedOnce(false);
    setLoadError(false);
    setWebviewKey((prev) => prev + 1);
  };

  const handleOpenExternally = async () => {
    if (!finalUrl) {
      Alert.alert(t('videoLinkUnavailableTitle'), t('videoLinkUnavailableBody'));
      return;
    }

    try {
      const canOpen = await Linking.canOpenURL(finalUrl);
      if (!canOpen) {
        Alert.alert(t('videoOpenImpossibleTitle'), t('videoOpenImpossibleBody'));
        return;
      }
      await Linking.openURL(finalUrl);
    } catch (err) {
      Alert.alert(t('videoOpenErrorTitle'), t('videoOpenErrorBody'));
    }
  };

  const copyMeetingLink = async () => {
    if (!finalUrl) return;
    try {
      const clipboard = await import('expo-clipboard').catch(() => null);
      if (clipboard?.setStringAsync) {
        await clipboard.setStringAsync(finalUrl);
        setLinkCopied(true);
      } else {
        await Share.share({ message: finalUrl });
      }
    } catch (_) {
      setLinkCopied(false);
    }
  };

  const simulatorTitle = isFrench
    ? (isAudioCall ? 'Appel audio indisponible sur le simulateur' : 'Visio indisponible sur le simulateur')
    : (isAudioCall ? 'Audio call unavailable on the simulator' : 'Video call unavailable on the simulator');
  const simulatorBody = isFrench
    ? (isAudioCall
      ? 'Le simulateur iPhone ferme l’application quand l’appel audio active le micro. Copie le lien de la salle ou ouvre GoOn sur un vrai iPhone pour lancer l’appel.'
      : 'Le simulateur iPhone ferme l’application quand la visio active le micro. Copie le lien de la salle ou ouvre GoOn sur un vrai iPhone pour lancer l’appel.')
    : (isAudioCall
      ? 'The iPhone simulator closes the app when the audio call turns on the microphone. Copy the room link or open GoOn on a real iPhone to start the call.'
      : 'The iPhone simulator closes the app when the call turns on the microphone. Copy the room link or open GoOn on a real iPhone to start the call.');
  const copyLinkLabel = isFrench ? 'Copier le lien' : 'Copy link';
  const copiedLabel = isFrench ? 'Lien copié' : 'Link copied';

  const header = (
    <View style={styles.header}>
      <TouchableOpacity onPress={() => navigation.goBack()} activeOpacity={0.8} style={styles.headerPill}>
        <X size={15} color="#FFFFFF" />
        <Text style={styles.headerBtn}>{t('videoClose')}</Text>
      </TouchableOpacity>

      <Text selectable style={styles.headerTitle} numberOfLines={1}>{roomLabel}</Text>

      {finalUrl && !isSimulator ? (
        <TouchableOpacity onPress={handleOpenExternally} activeOpacity={0.8} style={styles.headerPillPrimary}>
          <Text style={styles.headerBtnPrimary}>{t('videoExternal')}</Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.headerSpacer} />
      )}
    </View>
  );

  if (!finalUrl) {
    return (
      <SafeAreaView style={styles.safe}>
        {header}
        <View style={styles.centered}>
          <View style={styles.errorCard}>
            <Text style={styles.errorTitle}>{t(isAudioCall ? 'audioMissingLinkTitle' : 'videoMissingLinkTitle')}</Text>
            <Text selectable style={styles.errorSub}>{t('videoMissingLinkBody')}</Text>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      {header}

      {isSimulator ? (
        <View style={styles.centered}>
          <View style={styles.errorCard}>
            <Text style={styles.errorTitle}>{simulatorTitle}</Text>
            <Text selectable style={styles.errorSub}>{simulatorBody}</Text>
            <View style={styles.linkBox}>
              <Text selectable style={styles.linkText}>{finalUrl}</Text>
            </View>
            <TouchableOpacity style={styles.retryBtn} onPress={copyMeetingLink} activeOpacity={0.85}>
              <Text style={styles.retryText}>{linkCopied ? copiedLabel : copyLinkLabel}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : mediaPermission === 'pending' ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#8B2FC9" />
          <Text style={styles.errorSub}>{isFrench ? 'Préparation de l’appel…' : 'Preparing the call…'}</Text>
        </View>
      ) : mediaPermission === 'denied' ? (
        <View style={styles.centered}>
          <View style={styles.errorCard}>
            <Text style={styles.errorTitle}>{isFrench ? 'Micro et caméra requis' : 'Microphone and camera required'}</Text>
            <Text selectable style={styles.errorSub}>
              {isFrench
                ? (isAudioCall ? 'Autorise le micro pour lancer l’appel audio.' : 'Autorise le micro et la caméra pour lancer l’appel vidéo.')
                : (isAudioCall ? 'Allow the microphone to start the audio call.' : 'Allow the microphone and camera to start the video call.')}
            </Text>
            <TouchableOpacity style={styles.retryBtn} onPress={retryPermissions} activeOpacity={0.85}>
              <Text style={styles.retryText}>{isFrench ? 'Réessayer' : 'Try again'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.stuckBtnGhost} onPress={() => Linking.openSettings?.()} activeOpacity={0.85}>
              <Text style={styles.stuckBtnGhostText}>{isFrench ? 'Ouvrir les réglages' : 'Open settings'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : loadError ? (
        <View style={styles.centered}>
          <View style={styles.errorCard}>
            <Text style={styles.errorTitle}>{t(isAudioCall ? 'audioConnectionFailedTitle' : 'videoConnectionFailedTitle')}</Text>
            <Text selectable style={styles.errorSub}>{t('videoConnectionFailedBody')}</Text>
            <TouchableOpacity style={styles.retryBtn} onPress={handleOpenExternally} activeOpacity={0.85}>
              <Text style={styles.retryText}>{t('videoOpenBrowser')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <WebView
          key={`video-webview-${webviewKey}`}
          source={{ uri: finalUrl }}
          style={styles.webview}
          javaScriptEnabled
          domStorageEnabled
          injectedJavaScript={TEXT_SELECTION_SCRIPT}
          userAgent={Platform.OS === 'ios' ? IOS_SAFARI_USER_AGENT : undefined}
          allowsInlineMediaPlayback
          allowsPictureInPictureMediaPlayback
          mediaCapturePermissionGrantType="grant"
          mediaPlaybackRequiresUserAction={false}
          allowsBackForwardNavigationGestures
          setSupportMultipleWindows={false}
          startInLoadingState
          renderLoading={() => (
            <View style={styles.loadingWrap}>
              <View style={styles.loadingBadge}>
                <ActivityIndicator size="large" color="#F47732" />
              </View>
              <Text style={styles.loadingText}>{t(isAudioCall ? 'audioLoading' : 'videoLoading')}</Text>
            </View>
          )}
          onError={() => setLoadError(true)}
          onHttpError={() => setLoadError(true)}
          onLoadProgress={({ nativeEvent }) => {
            const progress = Number(nativeEvent?.progress || 0);
            setLoadProgress(progress);
            if (progress > 0.55) {
              hasUsablePageRef.current = true;
            }
          }}
          onNavigationStateChange={(state) => {
            const url = String(state?.url || '');
            setLastNavUrl(url);
            if (url && !url.startsWith('about:blank')) {
              hasUsablePageRef.current = true;
            }
          }}
          onLoadEnd={() => {
            const canRender = hasUsablePageRef.current || loadProgress > 0.55;
            if (canRender) {
              setLoadedOnce(true);
              setShowStuckHelp(false);
              return;
            }

            const navIsBlank = !lastNavUrl || lastNavUrl.startsWith('about:blank');
            if (navIsBlank) {
              setShowStuckHelp(true);
            }
          }}
          originWhitelist={['*']}
          onShouldStartLoadWithRequest={(request) => isAllowedMeetingNavigation(request?.url)}
        />
      )}

      {!loadError && showStuckHelp ? (
        <View style={styles.stuckCard}>
          <View style={styles.stuckHandle} />
          <Text style={styles.stuckTitle}>{t('videoSlowDetectedTitle')}</Text>
          <Text selectable style={styles.stuckText}>{t('videoSlowDetectedBody')}</Text>
          <View style={styles.stuckActions}>
            <TouchableOpacity style={styles.stuckBtnGhost} onPress={retryInApp} activeOpacity={0.85}>
              <Text style={styles.stuckBtnGhostText}>{t('videoRetry')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.stuckBtnPrimary} onPress={handleOpenExternally} activeOpacity={0.85}>
              <Text style={styles.stuckBtnPrimaryText}>{t('videoOpenExternal')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#120F18',
  },
  header: {
    minHeight: 58,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#2A2433',
    backgroundColor: '#120F18',
  },
  headerPill: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  headerBtn: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  headerPillPrimary: {
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: '#8B2FC9',
  },
  headerBtnPrimary: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 12,
  },
  headerTitle: {
    flex: 1,
    color: '#FFFFFF',
    textAlign: 'center',
    fontWeight: '800',
    fontSize: 15,
    letterSpacing: -0.2,
  },
  headerSpacer: {
    width: 68,
  },
  webview: {
    flex: 1,
    backgroundColor: '#000000',
  },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#120F18',
    gap: 14,
  },
  loadingBadge: {
    width: 72,
    height: 72,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(139,47,201,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(139,47,201,0.45)',
  },
  loadingText: {
    color: '#D8D2E0',
    fontSize: 14,
    fontWeight: '600',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    backgroundColor: '#120F18',
  },
  errorCard: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 24,
    borderRadius: 20,
    backgroundColor: '#1D1824',
    borderWidth: 1,
    borderColor: '#302B35',
    gap: 8,
  },
  errorTitle: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 18,
    textAlign: 'center',
  },
  errorSub: {
    color: '#B6AEC4',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 21,
  },
  retryBtn: {
    marginTop: 10,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: '#8B2FC9',
  },
  retryText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 13,
  },
  linkBox: {
    width: '100%',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#120F18',
    borderWidth: 1,
    borderColor: '#302B35',
  },
  linkText: {
    color: '#E3D2F5',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  stuckCard: {
    position: 'absolute',
    bottom: 18,
    left: 14,
    right: 14,
    backgroundColor: '#1D1824',
    borderWidth: 1,
    borderColor: '#302B35',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 16,
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  stuckHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#4A4353',
    marginBottom: 10,
  },
  stuckTitle: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 15,
    marginBottom: 5,
  },
  stuckText: {
    color: '#B6AEC4',
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 12,
  },
  stuckActions: {
    flexDirection: 'row',
    gap: 8,
  },
  stuckBtnGhost: {
    flex: 1,
    minHeight: 42,
    justifyContent: 'center',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(139,47,201,0.45)',
    backgroundColor: 'rgba(139,47,201,0.12)',
    paddingVertical: 9,
    alignItems: 'center',
  },
  stuckBtnGhostText: {
    color: '#E3D2F5',
    fontWeight: '800',
    fontSize: 12,
  },
  stuckBtnPrimary: {
    flex: 1,
    minHeight: 42,
    justifyContent: 'center',
    borderRadius: 13,
    backgroundColor: '#8B2FC9',
    paddingVertical: 9,
    alignItems: 'center',
  },
  stuckBtnPrimaryText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 12,
  },
});
