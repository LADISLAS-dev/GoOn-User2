import React, {
  createContext,
  useContext,
  useReducer,
  useEffect,
  useCallback,
  useState,
  useRef,
} from 'react';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  getNotifications,
  getNotificationPreferencesApi,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotificationApi,
  recordNotificationInteraction,
  updatePushToken,
  subscribeOfflineApiCache,
  getIncomingCallSessionsApi,
} from '../services/api';

import {
  addNotificationReceivedListener,
  addNotificationResponseListener,
  getLastNotificationResponse,
  clearLastNotificationResponse,
  setInAppNotificationFilter,
  setNotificationDisplayPreferences,
  registerForPushNotifications,
  getPushRuntimeContext,
} from '../services/notificationService';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  getNotificationPreferences,
  shouldAllowNotificationType,
} from '../services/notificationPreferences';
import { ensurePersonalMeetingNotificationCategory } from '../services/personalMeetingNotifications';

import { useUser } from './UserContext';
import { navigateToAppointmentDetails, navigateToCompany, navigateToMessages, navigateToMyOrders, navigate } from '../navigation/navigationRef';

// Merge the OS notification title/body into the push data so the detail screen can show a preview
// immediately, even before the persisted notification is fetched from the API.
function readNotificationResponseData(response) {
  const content = response?.notification?.request?.content;
  const data = content?.data;
  if (!data || typeof data !== 'object') return null;
  return {
    ...data,
    ...(response?.actionIdentifier ? { notificationActionIdentifier: String(response.actionIdentifier) } : {}),
    ...(String(data.title || '').trim() ? {} : (content?.title ? { title: content.title } : {})),
    ...(String(data.message || '').trim() ? {} : (content?.body ? { message: content.body } : {})),
  };
}

// Screens the backend can name in `deepLink` for an in-app destination.
const DEEP_LINK_SCREENS = {
  GoOnRewards: 'GoOnRewards',
  GoOnRewardDetail: 'GoOnRewardDetail',
  GoOnRewardsClaims: 'GoOnRewardsClaims',
  GoOnRewardsNotifications: 'GoOnRewardsNotifications',
  GoOnPremium: 'GoOnPremium',
};

// ================= STATE =================
const initialState = {
  notifications: [],
  unreadCount: 0,
  total: 0,
  isLoading: false,
  isLoadingMore: false,
  hasMore: false,
  nextCursor: null,
};

// ================= REDUCER =================
function reducer(state, action) {
  switch (action.type) {
    case 'SET':
      return {
        ...state,
        notifications: action.payload.notifications,
        unreadCount: action.payload.unreadCount,
        total: action.payload.total,
        hasMore: Boolean(action.payload.hasMore),
        nextCursor: action.payload.nextCursor || null,
        isLoading: false,
        isLoadingMore: false,
      };

    case 'APPEND': {
      const existingIds = new Set(state.notifications.map((notification) => String(notification._id)));
      const additions = action.payload.notifications.filter((notification) => !existingIds.has(String(notification._id)));
      return {
        ...state,
        notifications: [...state.notifications, ...additions],
        unreadCount: action.payload.unreadCount,
        total: action.payload.total,
        hasMore: Boolean(action.payload.hasMore),
        nextCursor: action.payload.nextCursor || null,
        isLoadingMore: false,
      };
    }

    case 'SET_LOADING':
      return {
        ...state,
        isLoading: action.payload,
      };

    case 'SET_LOADING_MORE':
      return { ...state, isLoadingMore: action.payload };

    default:
      return state;
  }
}

// ================= CONTEXT =================
const NotificationContext = createContext(null);

export const NotificationProvider = ({ children }) => {
  const [state, dispatch] = useReducer(reducer, initialState);

  const { user, isAuthenticated } = useUser();
  const pollingRef = useRef(null);
  const lastNetworkLogAtRef = useRef(0);
  const activeMessageConversationRef = useRef({ senderId: null, companyId: null });
  const handledNotificationResponsesRef = useRef(new Set());
  const handledIncomingCallIdsRef = useRef(new Set());
  const [notificationPrefs, setNotificationPrefs] = useState(DEFAULT_NOTIFICATION_PREFERENCES);

  useEffect(() => {
    let mounted = true;

    (async () => {
      const localPrefs = await getNotificationPreferences();
      const remotePrefs = isAuthenticated
        ? await getNotificationPreferencesApi().catch(() => null)
        : null;
      const prefs = remotePrefs ? { ...localPrefs, ...remotePrefs } : localPrefs;
      if (!mounted) return;
      setNotificationPrefs(prefs);
      setNotificationDisplayPreferences(prefs);
    })();

    return () => {
      mounted = false;
    };
  }, [isAuthenticated]);

  const normalizeEntityId = useCallback((value) => {
    return String(value?._id || value?.id || value || '').trim();
  }, []);

  const openIncomingCall = useCallback((data = {}) => {
    const sessionId = normalizeEntityId(data.callSessionId || data.metadata?.callSessionId);
    if (!sessionId) return false;
    if (handledIncomingCallIdsRef.current.has(sessionId)) return true;
    handledIncomingCallIdsRef.current.add(sessionId);
    const rawCallType = String(data.metadata?.callType || data.callType || '').toLowerCase();
    const callType = String(data.type || '').toLowerCase() === 'audio_call' || rawCallType === 'audio' ? 'audio' : 'video';
    navigate('IncomingCall', {
      sessionId,
      callerName: String(data.metadata?.roomLabel || data.roomLabel || data.senderName || data.title || '').trim(),
      callType,
      roomUrl: String(data.metadata?.meetingUrl || data.meetingUrl || '').trim(),
      companyId: normalizeEntityId(data.companyId || data.metadata?.companyId),
      messageId: normalizeEntityId(data.messageId || data.metadata?.messageId),
    });
    return true;
  }, [navigate, normalizeEntityId]);

  const isMessageForActiveConversation = useCallback((data) => {
    const type = String(data?.type || '').toLowerCase();
    if (type !== 'message') return false;

    const activeSenderId = normalizeEntityId(activeMessageConversationRef.current?.senderId);
    if (!activeSenderId) return false;

    const senderId = normalizeEntityId(data?.senderId);
    if (!senderId || senderId !== activeSenderId) return false;

    const activeCompanyId = normalizeEntityId(activeMessageConversationRef.current?.companyId);
    const incomingCompanyId = normalizeEntityId(data?.companyId);

    if (activeCompanyId && incomingCompanyId && activeCompanyId !== incomingCompanyId) {
      return false;
    }

    return true;
  }, [normalizeEntityId]);

  const setActiveMessageConversation = useCallback((conversation) => {
    if (!conversation) {
      activeMessageConversationRef.current = { senderId: null, companyId: null };
      return;
    }

    activeMessageConversationRef.current = {
      senderId: normalizeEntityId(conversation?.senderId),
      companyId: normalizeEntityId(conversation?.companyId),
    };
  }, [normalizeEntityId]);

  // ================= FETCH =================
  const fetchNotifications = useCallback(async () => {
    if (!user?._id) return;

    dispatch({ type: 'SET_LOADING', payload: true });

    try {
      const res = await getNotifications(user._id, { limit: 30 });
      const notifications = res?.notifications || [];

      dispatch({
        type: 'SET',
        payload: {
          notifications,
          unreadCount: res?.unreadCount ?? notifications.filter(n => !n.read).length,
          total: res?.total ?? notifications.length,
          hasMore: res?.hasMore,
          nextCursor: res?.nextCursor,
        },
      });
    } catch (e) {
      dispatch({ type: 'SET_LOADING', payload: false });
      const now = Date.now();
      if (now - lastNetworkLogAtRef.current > 1987) {
        console.warn('Notifications fetch failed:', e?.message || e);
        lastNetworkLogAtRef.current = now;
      }
    }
  }, [user?._id]);

  useEffect(() => subscribeOfflineApiCache(({ url }) => {
    if (user?._id && url === `/notifications/${user._id}`) void fetchNotifications();
  }), [user?._id, fetchNotifications]);

  const loadMoreNotifications = useCallback(async () => {
    if (!user?._id || !state.hasMore || !state.nextCursor || state.isLoadingMore) return;
    dispatch({ type: 'SET_LOADING_MORE', payload: true });
    try {
      const res = await getNotifications(user._id, { limit: 30, cursor: state.nextCursor });
      dispatch({
        type: 'APPEND',
        payload: {
          notifications: res?.notifications || [],
          unreadCount: res?.unreadCount ?? state.unreadCount,
          total: res?.total ?? state.total,
          hasMore: res?.hasMore,
          nextCursor: res?.nextCursor,
        },
      });
    } catch (e) {
      dispatch({ type: 'SET_LOADING_MORE', payload: false });
      console.warn('loadMoreNotifications error:', e?.message || e);
    }
  }, [state.hasMore, state.isLoadingMore, state.nextCursor, state.total, state.unreadCount, user?._id]);

  const markOneAsRead = useCallback(async (notificationId) => {
    if (!notificationId) return;
    try {
      await markNotificationAsRead(notificationId);
      await fetchNotifications();
    } catch (e) {
      console.warn('markOneAsRead error:', e?.message || e);
    }
  }, [fetchNotifications]);

  const dismissNotification = useCallback(async (notificationId) => {
    if (!notificationId) return;
    try {
      await deleteNotificationApi(notificationId);
      await fetchNotifications();
    } catch (e) {
      console.warn('dismissNotification error:', e?.message || e);
    }
  }, [fetchNotifications]);

  const markAllRead = useCallback(async () => {
    if (!state.unreadCount) return;

    try {
      await markAllNotificationsAsRead();
      await fetchNotifications();
    } catch (e) {
      console.warn('markAllRead error:', e?.message || e);
    }
  }, [fetchNotifications, state.notifications]);

  const markMessageNotificationsBySender = useCallback(async (senderId) => {
    if (!senderId) return;
    const targetSenderId = String(senderId);

    const unreadFromSender = (state.notifications || []).filter((n) => {
      if (n.read || n.type !== 'message') return false;
      const notifSenderId = String(n?.senderId?._id || n?.senderId || '');
      return notifSenderId === targetSenderId;
    });

    if (unreadFromSender.length === 0) return;

    try {
      await Promise.all(unreadFromSender.map((n) => markNotificationAsRead(n._id)));
      await fetchNotifications();
    } catch (e) {
      console.warn('markMessageNotificationsBySender error:', e?.message || e);
    }
  }, [state.notifications, fetchNotifications]);

  const markConversationMessagesAsRead = useCallback(async ({ senderId, companyId }) => {
    if (!user?._id) return;

    const targetSender = normalizeEntityId(senderId);
    const targetCompany = normalizeEntityId(companyId);
    if (!targetSender) return;

    try {
      const res = await getNotifications(user._id, { limit: 50 });
      const notifications = res?.notifications || [];

      const unread = notifications.filter((n) => {
        if (n?.read) return false;
        if (String(n?.type || '').toLowerCase() !== 'message') return false;

        const notifSender = normalizeEntityId(n?.senderId);
        if (notifSender !== targetSender) return false;

        if (targetCompany) {
          const notifCompany = normalizeEntityId(n?.companyId);
          if (notifCompany && notifCompany !== targetCompany) return false;
        }

        return true;
      });

      if (!unread.length) return;

      await Promise.all(unread.map((n) => markNotificationAsRead(n._id)));
      await fetchNotifications();
    } catch (e) {
      console.warn('markConversationMessagesAsRead error:', e?.message || e);
    }
  }, [fetchNotifications, normalizeEntityId, user?._id]);

  useEffect(() => {
    setNotificationDisplayPreferences(notificationPrefs);

    setInAppNotificationFilter((data) => {
      const type = String(data?.type || '').toLowerCase();
      if (!shouldAllowNotificationType(notificationPrefs, type)) {
        return true;
      }
      return isMessageForActiveConversation(data);
    });

    return () => {
      setInAppNotificationFilter(null);
    };
  }, [isMessageForActiveConversation, notificationPrefs]);

  // ================= RECEIVE =================
  useEffect(() => {
    if (!isAuthenticated || !user?._id) return;

    fetchNotifications();
    pollingRef.current = setInterval(
      fetchNotifications,
      Math.max(5000, Number(notificationPrefs?.pollingIntervalSec || 8) * 1000)
    );

    // Re-register push token if user has no token stored
    if (!user?.expoPushToken) {
      registerForPushNotifications().then((token) => {
        if (token) {
          console.log('[NotifCtx] Force re-registering missing push token:', token.slice(0, 30));
          updatePushToken(user._id, token, getPushRuntimeContext()).catch((e) =>
            console.warn('[NotifCtx] updatePushToken failed:', e?.message)
          );
        }
      }).catch(() => {});
    }

    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
      }
    };
  }, [isAuthenticated, user?._id, fetchNotifications, notificationPrefs?.pollingIntervalSec]);

  useEffect(() => {
    if (!isAuthenticated || !user?._id) return;

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') return;

      fetchNotifications();
    });

    return () => appStateSub.remove();
  }, [isAuthenticated, user?._id, fetchNotifications]);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const sub = addNotificationReceivedListener(async (notification) => {
      const data = notification?.request?.content?.data || {};
      const type = String(data?.type || '').toLowerCase();

      if (!shouldAllowNotificationType(notificationPrefs, type)) {
        return;
      }

      if (isMessageForActiveConversation(data)) {
        await markConversationMessagesAsRead({
          senderId: data?.senderId,
          companyId: data?.companyId,
        });
        return;
      }

      if (type === 'video_call' || type === 'audio_call') {
        openIncomingCall(data);
      } else if (type === 'call_invite') {
        const meetingUrl = String(data?.meetingUrl || data?.metadata?.meetingUrl || '').trim();
        if (meetingUrl) {
          const rawCallType = String(data?.callType || data?.metadata?.callType || '').toLowerCase();
          navigate('VideoCall', {
            meetingUrl,
            roomLabel: String(data?.roomLabel || data?.metadata?.roomLabel || data?.title || '').trim(),
            callType: rawCallType === 'audio' ? 'audio' : 'video',
            sessionId: normalizeEntityId(data?.callSessionId || data?.metadata?.callSessionId),
            isHost: false,
          });
        }
      }

      fetchNotifications();
    });

    return () => sub.remove();
  }, [fetchNotifications, isMessageForActiveConversation, markConversationMessagesAsRead, notificationPrefs, openIncomingCall]);

  // Poll ringing call sessions so incoming calls still ring without push (simulator, Expo Go, no token).
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    let active = true;
    const pollIncomingCalls = async () => {
      try {
        const sessions = await getIncomingCallSessionsApi();
        if (!active || !Array.isArray(sessions)) return;
        for (const session of sessions) {
          if (!session?.id || session.status !== 'ringing') continue;
          if (handledIncomingCallIdsRef.current.has(String(session.id))) continue;
          openIncomingCall({
            callSessionId: session.id,
            callType: session.callType,
            meetingUrl: session.roomUrl,
            roomLabel: session.callerName,
            companyId: session.companyId,
            messageId: session.messageId,
          });
          break;
        }
      } catch (_) {}
    };
    pollIncomingCalls();
    const interval = setInterval(pollIncomingCalls, 2000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [isAuthenticated, openIncomingCall]);

  // ================= CLICK NOTIFICATION =================
  const handleNotificationNavigation = useCallback(async (data, { source = 'push' } = {}) => {
    if (!data) return;

    // A new order goes to the merchant board in Pro mode, and to the customer list otherwise.
    // In Pro mode the target order is passed along so the board can open it ready to accept.
    const readAppMode = async () => {
      try {
        return await AsyncStorage.getItem('@goon:app-mode');
      } catch (_) {
        return null;
      }
    };

    const openOrderDestination = async ({ orderId, orderNumber, companyId } = {}) => {
      const focusOrderId = normalizeEntityId(orderId);
      const focusOrderNumber = String(orderNumber || '').trim();
      const notificationCompanyId = normalizeEntityId(companyId);
      const mode = await readAppMode();
      if (mode === 'pro') {
        navigate('MainTabs', {
          screen: 'SalesOrders',
          params: {
            ...(focusOrderId ? { focusOrderId } : {}),
            ...(focusOrderNumber ? { focusOrderNumber } : {}),
            ...(notificationCompanyId ? { focusCompanyId: notificationCompanyId } : {}),
            focusAt: Date.now(),
          },
        });
        return true;
      }
      navigateToMyOrders({ orderId: focusOrderId, orderNumber: focusOrderNumber });
      return true;
    };

    // A business notification shows that business profile. In Pro mode the merchant
    // storefront stack shows the merchant's own company, so use the public profile screen.
    const openBusinessDestination = async ({ companyId, extra = {} } = {}) => {
      const id = normalizeEntityId(companyId);
      if (!id) return false;
      const mode = await readAppMode();
      if (mode === 'pro') {
        navigate('PublicBusiness', {
          screen: 'PublicBusinessOverview',
          params: { companyId: id, ...extra },
        });
        return true;
      }
      navigateToCompany(id, extra);
      return true;
    };

    const notificationType = String(data.type || data.metadata?.type || '').toLowerCase();
    const nearbyBusinessId = normalizeEntityId(data.businessId || data.companyId || data.metadata?.businessId || data.metadata?.companyId);
    if (notificationType === 'business_nearby' && nearbyBusinessId) {
      const notificationId = normalizeEntityId(data.notificationId || data._id);
      if (source === 'inbox' && notificationId) markOneAsRead(notificationId);
      navigate('BusinessLocation', { companyId: nearbyBusinessId });
      if (notificationId) recordNotificationInteraction(notificationId, 'opened', { source: source === 'inbox' ? 'center' : 'push' }).catch(() => {});
      return;
    }

    if (notificationType === 'call_invite') {
      const meetingUrl = String(data.metadata?.meetingUrl || data.meetingUrl || '').trim();
      const roomLabel = String(data.metadata?.roomLabel || data.roomLabel || data.title || '').trim();
      const rawCallType = String(data.metadata?.callType || data.callType || '').toLowerCase();
      const invitationId = normalizeEntityId(data.notificationId || data._id);
      if (invitationId) {
        markOneAsRead(invitationId);
        recordNotificationInteraction(invitationId, 'opened', { source: source === 'inbox' ? 'center' : source }).catch(() => {});
      }
      if (meetingUrl) {
        navigate('VideoCall', {
          meetingUrl,
          roomLabel,
          callType: rawCallType === 'audio' ? 'audio' : 'video',
          sessionId: normalizeEntityId(data.metadata?.callSessionId || data.callSessionId),
          isHost: false,
        });
        return;
      }
    }

    if (notificationType === 'team_call' || notificationType === 'video_call' || notificationType === 'audio_call') {
      const meetingUrl = String(data.metadata?.meetingUrl || data.meetingUrl || '').trim();
      const roomLabel = String(data.metadata?.roomLabel || data.roomLabel || data.title || '').trim();
      if (meetingUrl) {
        const callNotificationId = normalizeEntityId(data.notificationId || data._id);
        if (callNotificationId) markOneAsRead(callNotificationId);
        const rawCallType = String(data.metadata?.callType || data.callType || '').toLowerCase();
        const callType = notificationType === 'audio_call' || rawCallType === 'audio' ? 'audio' : 'video';
        const callSessionId = normalizeEntityId(data.metadata?.callSessionId || data.callSessionId);
        if (callSessionId) {
          openIncomingCall({
            callSessionId,
            callType,
            meetingUrl,
            roomLabel,
            companyId: data.companyId || data.metadata?.companyId,
            messageId: data.messageId || data.metadata?.messageId,
            type: notificationType,
          });
        } else {
          navigate('VideoCall', { meetingUrl, roomLabel, callType });
        }
        return;
      }
    }

    if (data.localPreview) {
      navigate('NotificationDetail', { notification: data });
      return;
    }

    const notificationId = normalizeEntityId(data.notificationId || data._id);
    const interactionSource = source === 'push' ? 'push' : source === 'deep_link' ? 'deep_link' : 'center';
    if (notificationId) {
      recordNotificationInteraction(notificationId, 'opened', { source: interactionSource }).catch(() => {});
    }

    const isPersonalRecordingPrompt = Boolean(
      data.personalMeetingRecordingPrompt
      || data.metadata?.personalMeetingRecordingPrompt
      || data.autoStartRecording
      || data.metadata?.autoStartRecording
      || String(data.type || '').toLowerCase() === 'personal_meeting_recording_local'
    );
    if (isPersonalRecordingPrompt) {
      const actionIdentifier = String(data.notificationActionIdentifier || '').trim();
      if (notificationId) markOneAsRead(notificationId);
      if (actionIdentifier === 'dismiss') return;
      const promptAppointmentId = normalizeEntityId(data.personalAppointmentId || data.metadata?.personalAppointmentId);
      const invite = {
        appointmentId: promptAppointmentId,
        title: String(data.appointmentTitle || data.metadata?.appointmentTitle || data.title || '').trim(),
        startAt: data.appointmentStartAt || data.metadata?.appointmentStartAt || data.startAt || null,
      };
      const promptSection = String(data.metadata?.personalSection || data.personalSection || 'meetings').trim() || 'meetings';
      const canAutoStart = source !== 'inbox' && source !== 'center' && source !== 'detail';
      if (canAutoStart && invite.appointmentId) {
        navigate('MyAIAssistant', { initialSection: promptSection, autoStartRecording: invite });
      } else {
        navigate('MyAIAssistant', { initialSection: promptSection, recordingPrompt: invite });
      }
      return;
    }

    const personalSection = String(data.metadata?.personalSection || data.personalSection || '').trim();
    if (personalSection) {
      if (notificationId) markOneAsRead(notificationId);
      navigate('MyAIAssistant', { initialSection: personalSection });
      return;
    }

    const personalAppointmentId = normalizeEntityId(data.metadata?.personalAppointmentId || data.personalAppointmentId);
    if (personalAppointmentId) {
      if (notificationId) markOneAsRead(notificationId);
      navigate('MyAgenda');
      return;
    }

    if (notificationType === 'announcement' || data.metadata?.campaignId || data.campaignId) {
      if (notificationId) markOneAsRead(notificationId);
      navigate('NotificationDetail', {
        ...(notificationId ? { notificationId } : {}),
        notification: data,
      });
      return;
    }

    const rawTargetType = String(data.targetType || '').toUpperCase();
    // A support ticket is named by the type. A plain targetId is another destination.
    const supportTicketId = normalizeEntityId(
      data.metadata?.supportTicketId
      || data.supportTicketId
      || (rawTargetType === 'SUPPORT' ? data.targetId : '')
    );
    const isSupportNotification = rawTargetType === 'SUPPORT' || notificationType === 'support_reply';
    if (isSupportNotification) {
      if (source === 'inbox' && notificationId) markOneAsRead(notificationId);
      navigate('SupportCenter', {
        ...(supportTicketId ? { ticketId: supportTicketId } : {}),
        audience: data.metadata?.requesterType === 'professional' ? 'professional' : 'client',
      });
      return;
    }

    // Rewards and GoOn notifications name their screen in deepLink. Open it with the linked ids.
    const deepLinkValue = String(data.deepLink || data.metadata?.deepLink || '').trim();
    const deepLinkScreen = DEEP_LINK_SCREENS[deepLinkValue] || '';
    if (deepLinkScreen || notificationType === 'rewards') {
      if (notificationId) markOneAsRead(notificationId);
      const offerId = normalizeEntityId(data.metadata?.offerId || data.offerId);
      const redemptionId = normalizeEntityId(data.metadata?.redemptionId || data.redemptionId);
      const claimId = normalizeEntityId(data.metadata?.claimId || data.claimId);
      const sourceId = normalizeEntityId(data.metadata?.sourceId);
      navigate(deepLinkScreen || 'GoOnRewards', {
        ...(offerId ? { offerId } : {}),
        ...(redemptionId ? { redemptionId } : {}),
        ...(claimId ? { claimId } : {}),
        ...(sourceId ? { sourceId } : {}),
        ...(data.metadata?.sourceType ? { sourceType: String(data.metadata.sourceType) } : {}),
        ...(notificationId ? { notificationId } : {}),
      });
      if (notificationId) {
        recordNotificationInteraction(notificationId, 'destination_requested', { source: interactionSource }).catch(() => {});
      }
      return;
    }

    // An order notification goes straight to the order: the merchant must accept it, not read a page first.
    const orderId = normalizeEntityId(data.orderId || data.metadata?.orderId);
    const orderNumber = String(data.orderNumber || data.metadata?.orderNumber || '').trim();
    const isOrderNotification = notificationType === 'order'
      || notificationType === 'sales_order'
      || rawTargetType === 'ORDER';
    if (isOrderNotification) {
      if (notificationId) markOneAsRead(notificationId);
      await openOrderDestination({
        orderId: orderId || normalizeEntityId(data.targetId),
        orderNumber,
        companyId: nearbyBusinessId,
      });
      if (notificationId) {
        recordNotificationInteraction(notificationId, 'destination_requested', { source: interactionSource }).catch(() => {});
      }
      return;
    }

    const eventType = String(data.metadata?.eventType || data.eventType || '').toUpperCase();
    const publicEventId = normalizeEntityId(
      data.metadata?.publicEventId
      || data.metadata?.eventId
      || data.publicEventId
      || (['BUSINESS_EVENT_CREATED', 'BUSINESS_EVENT_CANCELLED'].includes(eventType) ? data.targetId : '')
    );
    const isBusinessEvent = ['BUSINESS_EVENT_CREATED', 'BUSINESS_EVENT_CANCELLED'].includes(eventType)
      || rawTargetType === 'BUSINESS_EVENT';
    const targetType = isBusinessEvent && publicEventId ? 'BUSINESS_EVENT' : rawTargetType;
    const targetId = normalizeEntityId(data.targetId);
    const businessId = normalizeEntityId(data.businessId || data.companyId);
    const type = String(data.type || '').toLowerCase();
    const resolvedTargetId = targetType === 'BUSINESS_EVENT' ? targetId || publicEventId : targetId;
    let destinationRequested = false;

    if (type === 'business_nearby' && businessId) {
      navigate('BusinessLocation', { companyId: businessId });
      destinationRequested = true;
    } else if (type === 'job_application') {
      const listingId = normalizeEntityId(data.metadata?.listingId || data.listingId);
      navigate('JobApplications', {
        ...(businessId ? { companyId: businessId } : {}),
        ...(listingId ? { listingId } : {}),
      });
      destinationRequested = true;
    } else if (targetType === 'BUSINESS' && targetId) {
      destinationRequested = await openBusinessDestination({
        companyId: targetId,
        extra: { targetType, targetId, notificationId },
      });
    } else if (['business_update', 'business_hours_changed', 'business_location_changed', 'business_media_updated', 'delivery_enabled', 'product_restocked', 'review_responded', 'service_created'].includes(type) && businessId
      // An event or a promotion has its own target below. Without this guard the card
      // opened the business profile instead of the notification content.
      && !['BUSINESS_EVENT', 'PROMOTION'].includes(targetType)) {
      destinationRequested = await openBusinessDestination({
        companyId: businessId,
        extra: { notificationId },
      });
    } else if (targetType === 'BUSINESS_EVENT' && resolvedTargetId) {
      navigate('BusinessEventDetail', {
        eventId: resolvedTargetId,
        targetId: resolvedTargetId,
        businessId,
        notificationId,
        companyName: data.senderName || data.metadata?.senderName || '',
        senderName: data.senderName || data.metadata?.senderName || '',
        language: String(data.metadata?.language || data.language || '').startsWith('fr') ? 'fr' : 'en',
        title: data.metadata?.eventTitle || data.eventTitle || data.title || '',
        eventTitle: data.metadata?.eventTitle || data.eventTitle || data.title || '',
        message: data.message || '',
        description: data.description || data.metadata?.description || '',
        venue: data.metadata?.eventVenue || data.eventVenue || '',
        eventVenue: data.metadata?.eventVenue || data.eventVenue || '',
        imageUrl: data.imageUrl || data.metadata?.imageUrl || '',
        eventStartsAt: data.metadata?.eventStartsAt || data.eventStartsAt || null,
        eventEndsAt: data.metadata?.eventEndsAt || data.eventEndsAt || null,
      });
      destinationRequested = true;
    } else if (targetType === 'PRODUCT' && targetId && businessId) {
      destinationRequested = await openBusinessDestination({
        companyId: businessId,
        extra: { targetType, targetId, notificationId },
      });
    } else if (targetType === 'PROMOTION' && businessId) {
      navigate('PromotionDetail', { promotionId: targetId, notificationId });
      destinationRequested = true;
    } else if (targetType === 'APPOINTMENT' && targetId) {
      navigateToAppointmentDetails(targetId);
      destinationRequested = true;
    } else if (targetType === 'ORDER') {
      await openOrderDestination({ orderId: targetId || orderId, orderNumber, companyId: businessId });
      destinationRequested = true;
    } else if (targetType === 'CONVERSATION') {
      navigateToMessages(businessId, {
        selectedUserId: targetId || normalizeEntityId(data.senderId),
        selectedUserName: data.senderName,
      });
      destinationRequested = true;
    } else if (targetType === 'DISCOVERY') {
      navigate('AllCompanies');
      destinationRequested = true;
    } else if (type === 'order') {
      await openOrderDestination({ orderId: orderId || targetId, orderNumber, companyId: businessId });
      destinationRequested = true;
    } else if (type === 'business_created') {
      const businessIds = Array.isArray(data.businessIds) ? data.businessIds.filter(Boolean) : [];
      const singleBusinessId = businessId || (businessIds.length === 1 ? businessIds[0] : null);
      if (singleBusinessId) navigateToCompany(singleBusinessId);
      else navigate('AllCompanies');
      destinationRequested = true;
    } else if (type === 'appointment' && normalizeEntityId(data.appointmentId)) {
      navigateToAppointmentDetails(normalizeEntityId(data.appointmentId));
      destinationRequested = true;
    } else if (type === 'message') {
      navigateToMessages(businessId, {
        selectedUserId: normalizeEntityId(data.senderId),
        selectedUserName: data.senderName,
      });
      destinationRequested = true;
    } else if (type === 'enterprise_workflow') {
      // An Enterprise workflow task belongs to the merchant workspace.
      const mode = await readAppMode();
      if (mode === 'pro') navigate('MainTabs', { screen: 'Tasks' });
      else navigate('Enterprise');
      destinationRequested = true;
    } else if (type === 'digest') {
      navigate('Notifications');
      destinationRequested = true;
    } else if (businessId) {
      destinationRequested = await openBusinessDestination({
        companyId: businessId,
        extra: { notificationId },
      });
    }

    if (notificationId && destinationRequested) {
      recordNotificationInteraction(notificationId, 'destination_requested', { source: interactionSource }).catch(() => {});
    }
    if (!destinationRequested && (notificationId || String(data.title || '').trim() || String(data.message || '').trim())) {
      // No destination found: show the notification page instead of doing nothing.
      navigate('NotificationDetail', {
        ...(notificationId ? { notificationId } : {}),
        notification: data,
      });
    }
    if (notificationId) markOneAsRead(notificationId);
  }, [markOneAsRead, normalizeEntityId, openIncomingCall]);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    let isMounted = true;

    // Register the meeting prompt category (Yes / No buttons) as soon as the app starts.
    (async () => {
      let language = String(user?.language || '').trim();
      if (!language) {
        try {
          language = String((await AsyncStorage.getItem('app_language')) || '').trim();
        } catch (_) {
          language = '';
        }
      }
      if (!isMounted) return;
      await ensurePersonalMeetingNotificationCategory(language || 'fr');
    })();

    const processResponse = async (response) => {
      const responseId = String(response?.notification?.request?.identifier || '').trim();
      const responseKey = `${responseId}:${String(response?.actionIdentifier || '')}`;
      if (responseId && handledNotificationResponsesRef.current.has(responseKey)) return;
      if (responseId) handledNotificationResponsesRef.current.add(responseKey);
      const data = readNotificationResponseData(response);
      if (!data) return;
      await handleNotificationNavigation(data);
    };

    const hydrateInitialResponse = async () => {
      try {
        const response = await getLastNotificationResponse();
        if (!isMounted) return;

        await processResponse(response);
        await clearLastNotificationResponse();
      } catch (e) {
        console.warn('Failed to process initial notification response:', e?.message || e);
      }
    };

    hydrateInitialResponse();

    const sub = addNotificationResponseListener((response) => {
      processResponse(response);
    });

    return () => {
      isMounted = false;
      sub.remove();
    };
  }, [handleNotificationNavigation, user?.language]);

  return (
    <NotificationContext.Provider
      value={{
        ...state,
        fetchNotifications,
        loadMoreNotifications,
        markOneAsRead,
        dismissNotification,
        markAsRead: markOneAsRead,
        markAllRead,
        markMessageNotificationsBySender,
        setActiveMessageConversation,
        handleNotificationNavigation,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('Provider missing');
  return ctx;
};