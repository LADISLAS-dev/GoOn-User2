import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Check,
  Mic,
  MicOff,
  PhoneOff,
  SwitchCamera,
  UserPlus,
  Video,
  VideoOff,
  X,
} from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import {
  AudioSession,
  LiveKitRoom,
  VideoTrack,
  isTrackReference,
  registerGlobals,
  useConnectionState,
  useLocalParticipant,
  useParticipants,
  useRoomContext,
  useTracks,
} from '@livekit/react-native';
import { ConnectionState, Room, Track } from 'livekit-client';
import { useLanguage } from '../context/LanguageContext';
import { useUser } from '../context/UserContext';
import { endCallSessionApi, getAllUsers, inviteToCallSessionApi, requestLiveKitTokenApi } from '../services/api';

registerGlobals();

const BACKGROUND = '#0F0B14';
const SURFACE = '#1D1824';
const BORDER = '#2E2838';
const TEXT_MUTED = '#B6AEC4';
const DANGER = '#EF4444';

function participantLabel(participant) {
  const name = String(participant?.name || participant?.identity || '').trim();
  return name || 'GoOn';
}

function participantInitial(participant) {
  return participantLabel(participant).charAt(0).toUpperCase() || 'G';
}

function CallTile({ tile, accentColor, isLocal, t }) {
  const participant = tile?.participant;
  const publication = tile?.publication;
  const showVideo = Boolean(
    isTrackReference(tile) && publication?.track && !publication?.isMuted
  );
  const name = participantLabel(participant);
  const micMuted = participant?.isMicrophoneEnabled === false;

  return (
    <View style={styles.tile}>
      {showVideo ? (
        <VideoTrack
          trackRef={tile}
          style={StyleSheet.absoluteFill}
          objectFit="cover"
          mirror={Boolean(isLocal)}
        />
      ) : (
        <View style={[styles.avatar, { backgroundColor: `${accentColor}26`, borderColor: `${accentColor}55` }]}>
          <Text style={[styles.avatarText, { color: '#FFFFFF' }]}>
            {participantInitial(participant)}
          </Text>
        </View>
      )}
      <View style={styles.tileFooter}>
        <Text style={styles.tileName} numberOfLines={1}>
          {name}{isLocal ? ` · ${t('liveKitYou')}` : ''}
        </Text>
        {micMuted ? <MicOff size={13} color="#FFFFFF" /> : null}
      </View>
    </View>
  );
}

function RoomView({ isAudioCall, accentColor, onLeave, t, meetingUrl, callType }) {
  const room = useRoomContext();
  const participants = useParticipants();
  const connectionState = useConnectionState();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const { user } = useUser();
  const [switchingCamera, setSwitchingCamera] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteUsers, setInviteUsers] = useState([]);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteBusyId, setInviteBusyId] = useState('');
  const [invitedIds, setInvitedIds] = useState([]);
  const [inviteError, setInviteError] = useState('');

  const callParticipantIds = useMemo(() => {
    const ids = new Set();
    (participants || []).forEach((participant) => {
      if (participant?.identity) ids.add(String(participant.identity));
    });
    if (user?._id) ids.add(String(user._id));
    if (user?.firebaseUid) ids.add(String(user.firebaseUid));
    return ids;
  }, [participants, user?._id, user?.firebaseUid]);

  const openInvitePicker = async () => {
    setInviteOpen(true);
    setInviteError('');
    setInviteLoading(true);
    try {
      const res = await getAllUsers();
      const list = (res?.users || []).filter((item) => {
        const id = String(item?._id || '');
        return id && !callParticipantIds.has(id);
      });
      setInviteUsers(list);
    } catch (error) {
      console.warn('Load users for call invite failed:', error?.message || error);
      setInviteUsers([]);
      setInviteError(t('callInviteLoadFailed'));
    } finally {
      setInviteLoading(false);
    }
  };

  const inviteUser = async (target) => {
    const targetId = String(target?._id || '');
    if (!targetId || inviteBusyId) return;
    setInviteBusyId(targetId);
    try {
      await inviteToCallSessionApi({
        roomUrl: meetingUrl,
        userIds: [targetId],
        callType: callType === 'audio' ? 'audio' : 'video',
      });
      setInvitedIds((prev) => (prev.includes(targetId) ? prev : [...prev, targetId]));
      Alert.alert(
        t('callInviteSentTitle'),
        t('callInviteSentBody').replace('{name}', target?.name || target?.email || '')
      );
    } catch (error) {
      console.warn('Invite to call failed:', error?.response?.data?.error || error?.message || error);
      Alert.alert(
        t('callInviteFailedTitle'),
        error?.response?.data?.error || t('callInviteFailedBody')
      );
    } finally {
      setInviteBusyId('');
    }
  };

  const cameraTiles = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }]);
  const tiles = useMemo(() => {
    if (Array.isArray(cameraTiles) && cameraTiles.length > 0) return cameraTiles;
    return (participants || []).map((participant) => ({
      participant,
      source: Track.Source.Camera,
    }));
  }, [cameraTiles, participants]);

  const multiple = tiles.length > 1;
  const connecting = connectionState !== ConnectionState.Connected;
  const reconnecting = connectionState === ConnectionState.Reconnecting;
  const waiting = participants.length <= 1;

  const toggleMicrophone = async () => {
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
    } catch (error) {
      console.warn('LiveKit microphone toggle failed:', error?.message || error);
    }
  };

  const toggleCamera = async () => {
    try {
      await localParticipant.setCameraEnabled(!isCameraEnabled);
    } catch (error) {
      console.warn('LiveKit camera toggle failed:', error?.message || error);
    }
  };

  const switchCamera = async () => {
    if (switchingCamera) return;
    setSwitchingCamera(true);
    try {
      const devices = await Room.getLocalDevices('videoinput');
      const current = room.getActiveDevice('videoinput');
      const next = devices.find((device) => device.deviceId && device.deviceId !== current) || devices[0];
      if (next?.deviceId) {
        await room.switchActiveDevice('videoinput', next.deviceId);
      }
    } catch (error) {
      console.warn('LiveKit camera switch failed:', error?.message || error);
    } finally {
      setSwitchingCamera(false);
    }
  };

  const endCall = async () => {
    onLeave?.();
    try {
      await room.disconnect();
    } catch (_) {}
  };

  const endCallRef = useRef(null);
  endCallRef.current = endCall;
  const hadMultipleParticipantsRef = useRef(false);
  const autoEndTimerRef = useRef(null);
  const participantCount = (participants || []).length;

  // The call stays alive while at least two people are connected. Once the call
  // had two or more participants and only one remains, the last one leaves.
  useEffect(() => {
    if (participantCount >= 2) {
      hadMultipleParticipantsRef.current = true;
      if (autoEndTimerRef.current) {
        clearTimeout(autoEndTimerRef.current);
        autoEndTimerRef.current = null;
      }
      return undefined;
    }
    if (
      hadMultipleParticipantsRef.current
      && participantCount <= 1
      && connectionState === ConnectionState.Connected
    ) {
      autoEndTimerRef.current = setTimeout(() => {
        autoEndTimerRef.current = null;
        endCallRef.current?.();
      }, 2500);
    }
    return () => {
      if (autoEndTimerRef.current) {
        clearTimeout(autoEndTimerRef.current);
        autoEndTimerRef.current = null;
      }
    };
  }, [participantCount, connectionState]);

  return (
    <View style={styles.stage}>
      <View style={[styles.grid, multiple && styles.gridMultiple]}>
        {tiles.map((tile, index) => {
          const participant = tile?.participant;
          const key = `${participant?.identity || index}-${tile?.source || 'camera'}`;
          return (
            <View key={key} style={[styles.tileSlot, multiple ? styles.tileSlotHalf : styles.tileSlotFull]}>
              <CallTile
                tile={tile}
                accentColor={accentColor}
                isLocal={Boolean(participant?.isLocal)}
                t={t}
              />
            </View>
          );
        })}
      </View>

      {waiting ? (
        <View style={styles.waitingBanner}>
          <Text style={styles.waitingText}>{t('liveKitWaiting')}</Text>
        </View>
      ) : null}

      {connecting ? (
        <View style={styles.connectingOverlay}>
          <ActivityIndicator size="large" color={accentColor} />
          <Text style={styles.connectingText}>
            {reconnecting ? t('liveKitReconnecting') : t('liveKitConnecting')}
          </Text>
        </View>
      ) : null}

      <View style={styles.controls}>
        <TouchableOpacity
          style={[styles.controlButton, !isMicrophoneEnabled && styles.controlButtonOff]}
          onPress={toggleMicrophone}
          activeOpacity={0.85}
          accessibilityLabel={isMicrophoneEnabled ? t('liveKitMute') : t('liveKitUnmute')}
        >
          {isMicrophoneEnabled ? (
            <Mic size={22} color="#FFFFFF" strokeWidth={2.2} />
          ) : (
            <MicOff size={22} color="#FFFFFF" strokeWidth={2.2} />
          )}
        </TouchableOpacity>

        {!isAudioCall ? (
          <TouchableOpacity
            style={[styles.controlButton, !isCameraEnabled && styles.controlButtonOff]}
            onPress={toggleCamera}
            activeOpacity={0.85}
            accessibilityLabel={isCameraEnabled ? t('liveKitCameraOff') : t('liveKitCameraOn')}
          >
            {isCameraEnabled ? (
              <Video size={22} color="#FFFFFF" strokeWidth={2.2} />
            ) : (
              <VideoOff size={22} color="#FFFFFF" strokeWidth={2.2} />
            )}
          </TouchableOpacity>
        ) : null}

        {!isAudioCall && isCameraEnabled ? (
          <TouchableOpacity
            style={styles.controlButton}
            onPress={switchCamera}
            activeOpacity={0.85}
            disabled={switchingCamera}
            accessibilityLabel={t('liveKitSwitchCamera')}
          >
            {switchingCamera ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <SwitchCamera size={22} color="#FFFFFF" strokeWidth={2.2} />
            )}
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          style={[styles.controlButton, styles.inviteControl, { backgroundColor: `${accentColor}33`, borderColor: `${accentColor}77` }]}
          onPress={openInvitePicker}
          activeOpacity={0.85}
          accessibilityLabel={t('callAddParticipant')}
        >
          <UserPlus size={22} color="#FFFFFF" strokeWidth={2.2} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.controlButton, styles.endButton]}
          onPress={endCall}
          activeOpacity={0.85}
          accessibilityLabel={t('liveKitEndCall')}
        >
          <PhoneOff size={22} color="#FFFFFF" strokeWidth={2.3} />
        </TouchableOpacity>
      </View>

      <Modal
        visible={inviteOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setInviteOpen(false)}
      >
        <View style={styles.inviteBackdrop}>
          <View style={styles.inviteSheet}>
            <View style={styles.inviteHeader}>
              <Text style={styles.inviteTitle}>{t('callInviteTitle')}</Text>
              <TouchableOpacity
                style={styles.inviteClose}
                onPress={() => setInviteOpen(false)}
                activeOpacity={0.8}
                accessibilityLabel={t('close', 'Fermer')}
              >
                <X size={18} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            {inviteLoading ? (
              <View style={styles.inviteEmptyWrap}>
                <ActivityIndicator size="large" color={accentColor} />
              </View>
            ) : inviteError ? (
              <View style={styles.inviteEmptyWrap}>
                <Text style={styles.inviteEmptyText}>{inviteError}</Text>
              </View>
            ) : (
              <FlatList
                data={inviteUsers}
                keyExtractor={(item) => String(item._id)}
                style={styles.inviteList}
                contentContainerStyle={styles.inviteListContent}
                ListEmptyComponent={
                  <View style={styles.inviteEmptyWrap}>
                    <Text style={styles.inviteEmptyText}>{t('callInviteEmpty')}</Text>
                  </View>
                }
                renderItem={({ item }) => {
                  const itemId = String(item._id);
                  const invited = invitedIds.includes(itemId);
                  const busy = inviteBusyId === itemId;
                  const label = item.name || item.email || 'GoOn';
                  return (
                    <View style={styles.inviteRow}>
                      <View style={[styles.inviteAvatar, { backgroundColor: `${accentColor}26`, borderColor: `${accentColor}55` }]}>
                        <Text style={styles.inviteAvatarText}>{String(label).charAt(0).toUpperCase()}</Text>
                      </View>
                      <View style={styles.inviteCopy}>
                        <Text style={styles.inviteName} numberOfLines={1}>{label}</Text>
                        {item.email ? <Text style={styles.inviteEmail} numberOfLines={1}>{item.email}</Text> : null}
                      </View>
                      <TouchableOpacity
                        style={[styles.inviteAction, { backgroundColor: accentColor }, (invited || busy) && styles.inviteActionDisabled]}
                        onPress={() => inviteUser(item)}
                        disabled={invited || busy}
                        activeOpacity={0.85}
                        accessibilityLabel={t('callAddParticipant')}
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : invited ? (
                          <Check size={15} color="#FFFFFF" strokeWidth={2.6} />
                        ) : (
                          <UserPlus size={15} color="#FFFFFF" strokeWidth={2.4} />
                        )}
                        <Text style={styles.inviteActionText}>
                          {invited ? t('callInviteInvited') : t('callInviteAction')}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  );
                }}
              />
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

export default function LiveKitCallView({
  meetingUrl,
  roomName,
  callType = 'video',
  roomLabel = '',
  sessionId = '',
  isHost = false,
  accentColor = '#8B2FC9',
  onClose,
  onFallback,
}) {
  const { t } = useLanguage();
  const isAudioCall = callType === 'audio';
  const [permission, setPermission] = useState('pending');
  const [tokenData, setTokenData] = useState(null);
  const [tokenError, setTokenError] = useState(false);
  const [connectionError, setConnectionError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const closedRef = useRef(false);
  const failedRef = useRef(false);

  const closeOnce = useCallback(() => {
    if (closedRef.current) return;
    closedRef.current = true;
    onClose?.();
  }, [onClose]);

  const endingRef = useRef(false);
  const leaveCall = useCallback(async () => {
    // Only the host (caller) ends the call for everyone. Invited participants
    // simply leave; the call continues while at least two people stay connected.
    if (isHost && sessionId && !endingRef.current) {
      endingRef.current = true;
      try {
        await endCallSessionApi(sessionId);
      } catch (_) {}
    }
    closeOnce();
  }, [closeOnce, isHost, sessionId]);

  const checkPermissions = useCallback(async () => {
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
    let active = true;
    setPermission('pending');
    checkPermissions().then((granted) => {
      if (active) setPermission(granted ? 'granted' : 'denied');
    });
    return () => { active = false; };
  }, [attempt, checkPermissions]);

  useEffect(() => {
    let active = true;
    AudioSession.startAudioSession().catch(() => {});
    return () => {
      active = false;
      AudioSession.stopAudioSession().catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (permission !== 'granted' || !roomName) return undefined;
    let active = true;
    failedRef.current = false;
    setTokenData(null);
    setTokenError(false);
    setConnectionError(false);
    requestLiveKitTokenApi({ roomName, callType: isAudioCall ? 'audio' : 'video' })
      .then((data) => {
        if (active) setTokenData(data);
      })
      .catch((error) => {
        console.warn('LiveKit token failed:', error?.message || error);
        if (active) setTokenError(true);
      });
    return () => { active = false; };
  }, [attempt, isAudioCall, permission, roomName]);

  const retry = () => {
    failedRef.current = false;
    setTokenError(false);
    setConnectionError(false);
    closedRef.current = false;
    setAttempt((value) => value + 1);
  };

  const header = (
    <View style={styles.header}>
      <TouchableOpacity onPress={leaveCall} activeOpacity={0.8} style={styles.headerPill}>
        <X size={15} color="#FFFFFF" />
        <Text style={styles.headerBtn}>{t('videoClose')}</Text>
      </TouchableOpacity>
      <Text style={styles.headerTitle} numberOfLines={1}>
        {roomLabel || t(isAudioCall ? 'audioCallTitle' : 'videoCallTitle')}
      </Text>
      <View style={[styles.headerDot, { backgroundColor: accentColor }]} />
    </View>
  );

  const renderBody = () => {
    if (!roomName) {
      return (
        <View style={styles.centered}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t('liveKitErrorTitle')}</Text>
            <Text style={styles.cardBody}>{t('liveKitErrorBody')}</Text>
            {typeof onFallback === 'function' ? (
              <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: accentColor }]} onPress={onFallback} activeOpacity={0.85}>
                <Text style={styles.primaryBtnText}>{t('liveKitOpenWeb')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      );
    }

    if (permission === 'pending') {
      return (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={accentColor} />
          <Text style={styles.cardBody}>{t('liveKitPreparing')}</Text>
        </View>
      );
    }

    if (permission === 'denied') {
      return (
        <View style={styles.centered}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t('liveKitPermissionTitle')}</Text>
            <Text style={styles.cardBody}>
              {t(isAudioCall ? 'liveKitPermissionAudio' : 'liveKitPermissionVideo')}
            </Text>
            <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: accentColor }]} onPress={retry} activeOpacity={0.85}>
              <Text style={styles.primaryBtnText}>{t('liveKitRetry')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.ghostBtn} onPress={() => Linking.openSettings?.()} activeOpacity={0.85}>
              <Text style={styles.ghostBtnText}>{t('liveKitOpenSettings')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    if (tokenError || connectionError) {
      return (
        <View style={styles.centered}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t('liveKitErrorTitle')}</Text>
            <Text style={styles.cardBody}>{t('liveKitErrorBody')}</Text>
            <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: accentColor }]} onPress={retry} activeOpacity={0.85}>
              <Text style={styles.primaryBtnText}>{t('liveKitRetry')}</Text>
            </TouchableOpacity>
            {typeof onFallback === 'function' ? (
              <TouchableOpacity style={styles.ghostBtn} onPress={onFallback} activeOpacity={0.85}>
                <Text style={styles.ghostBtnText}>{t('liveKitOpenWeb')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      );
    }

    if (!tokenData) {
      return (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={accentColor} />
          <Text style={styles.cardBody}>{t('liveKitPreparing')}</Text>
        </View>
      );
    }

    return (
      <LiveKitRoom
        key={`livekit-room-${attempt}`}
        serverUrl={tokenData.url}
        token={tokenData.token}
        connect
        audio
        video={!isAudioCall}
        options={{ adaptiveStream: { pixelDensity: 'screen' } }}
        onConnected={() => setConnectionError(false)}
        onError={(error) => {
          console.warn('LiveKit room error:', error?.message || error);
          failedRef.current = true;
          setConnectionError(true);
        }}
        onMediaDeviceFailure={() => {
          failedRef.current = true;
          setConnectionError(true);
        }}
        onDisconnected={() => {
          if (!failedRef.current) closeOnce();
        }}
      >
        <RoomView
          isAudioCall={isAudioCall}
          accentColor={accentColor}
          onLeave={leaveCall}
          t={t}
          meetingUrl={meetingUrl}
          callType={callType}
        />
      </LiveKitRoom>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      {header}
      {renderBody()}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: BACKGROUND,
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
    borderBottomColor: BORDER,
    backgroundColor: BACKGROUND,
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
  headerTitle: {
    flex: 1,
    color: '#FFFFFF',
    textAlign: 'center',
    fontWeight: '800',
    fontSize: 15,
    letterSpacing: -0.2,
  },
  headerDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 8,
  },
  stage: {
    flex: 1,
    backgroundColor: BACKGROUND,
  },
  grid: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'stretch',
    alignContent: 'center',
    gap: 8,
    padding: 10,
  },
  gridMultiple: {
    alignContent: 'flex-start',
  },
  tileSlot: {
    borderRadius: 20,
    overflow: 'hidden',
  },
  tileSlotFull: {
    width: '100%',
    height: '100%',
  },
  tileSlotHalf: {
    width: '48.6%',
    height: '48.6%',
  },
  tile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 20,
    overflow: 'hidden',
  },
  avatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  avatarText: {
    fontSize: 34,
    fontWeight: '800',
  },
  tileFooter: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: 'rgba(15,11,20,0.66)',
  },
  tileName: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  waitingBanner: {
    position: 'absolute',
    top: 10,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(29,24,36,0.92)',
    borderWidth: 1,
    borderColor: BORDER,
  },
  waitingText: {
    color: TEXT_MUTED,
    fontSize: 12,
    fontWeight: '600',
  },
  connectingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: 'rgba(15,11,20,0.72)',
  },
  connectingText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 18,
  },
  controlButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  controlButtonOff: {
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  endButton: {
    backgroundColor: DANGER,
    borderColor: DANGER,
    paddingHorizontal: 8,
  },
  inviteControl: {
    borderWidth: 1,
  },
  inviteBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  inviteSheet: {
    maxHeight: '75%',
    minHeight: 280,
    backgroundColor: SURFACE,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: BORDER,
    paddingTop: 14,
    paddingBottom: 24,
    paddingHorizontal: 16,
  },
  inviteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  inviteTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  inviteClose: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  inviteList: {
    flexGrow: 0,
  },
  inviteListContent: {
    gap: 8,
    paddingBottom: 6,
  },
  inviteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: BORDER,
  },
  inviteAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  inviteAvatarText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  inviteCopy: {
    flex: 1,
  },
  inviteName: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  inviteEmail: {
    color: TEXT_MUTED,
    fontSize: 11,
    marginTop: 2,
  },
  inviteAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  inviteActionDisabled: {
    opacity: 0.65,
  },
  inviteActionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  inviteEmptyWrap: {
    paddingVertical: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviteEmptyText: {
    color: TEXT_MUTED,
    fontSize: 13,
    textAlign: 'center',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 12,
    backgroundColor: BACKGROUND,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 24,
    borderRadius: 20,
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: BORDER,
    gap: 10,
  },
  cardTitle: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 18,
    textAlign: 'center',
  },
  cardBody: {
    color: TEXT_MUTED,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 21,
  },
  primaryBtn: {
    marginTop: 6,
    minHeight: 44,
    paddingHorizontal: 22,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 13,
  },
  ghostBtn: {
    minHeight: 42,
    paddingHorizontal: 18,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(139,47,201,0.45)',
    backgroundColor: 'rgba(139,47,201,0.12)',
  },
  ghostBtnText: {
    color: '#E3D2F5',
    fontWeight: '800',
    fontSize: 12,
  },
});
