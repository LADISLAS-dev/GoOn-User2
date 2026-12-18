// screens/ChatScreen.js
import React, { useEffect, useState, useCallback, useRef, useMemo } from "react";
import {
  View,
  TextInput,
  Text,
  FlatList,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  ActivityIndicator,
  Linking,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Check, ChevronLeft, Image as ImageIcon, Lock, MessageCircle, Paperclip, Pencil, Phone, Send, Users, Video, X } from 'lucide-react-native';
import * as DocumentPicker from "expo-document-picker";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useUser } from "../context/UserContext";
import AuthPromptModal from "../components/AuthPromptModal";
import MessageActionSheet from "../components/MessageActionSheet";
import SwipeToReply from "../components/SwipeToReply";
import ReplyQuote from "../components/ReplyQuote";
import TypingIndicator from "../components/TypingIndicator";
import ScreenStatusBar from "../components/ScreenStatusBar";
import {
  getAllUsers,
  getCompanyById,
  getMessages,
  getAppointmentsByCompany,
  sendMessageApi,
  startCallSessionApi,
  updateMessageApi,
  deleteMessageApi,
  sendTypingStatus,
  getTypingStatus,
  getMyProAccess,
} from "../services/api";
import { useNotifications } from "../context/NotificationContext";
import { useLanguage } from "../context/LanguageContext";
import { Image } from "react-native";
import { API_URL } from "../env";
import { findMarketplaceContactOwner } from "../utils/marketplaceContact";
import { navigate as navigateRoot } from "../navigation/navigationRef";
import { createCallRoomUrl } from "../utils/videoMeetingUrl";
import { buildReplySnapshot, resolveReplyPreview } from "../utils/messageReply";
const PURPLE = "#8B2FC9";
const imgUrl = (src) => {
  if (!src) return null;
  if (src.startsWith("file://")) return src;
  if (src.startsWith("http")) {
    // If avatar points to any backend /uploads URL (possibly wrong host like localhost/10.0.2.2),
    // remap it to the API host used by the current client.
    if (src.includes("/uploads/")) {
      try {
        const parsed = new URL(src);
        const normalizedPath = `${parsed.pathname}${parsed.search || ""}`;
        return `${API_URL}${normalizedPath}`;
      } catch (_) {
        // fallback when URL constructor fails on malformed remote value
        const idx = src.indexOf("/uploads/");
        if (idx >= 0) {
          return `${API_URL}${src.slice(idx)}`;
        }
      }
    }
    return src;
  }
  const clean = src.startsWith("/") ? src : `/${src}`;
  return `${API_URL}${clean}`;
};
const avatarFallback = (name = "User") =>
  `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=EDE9FE&color=7C3AED&bold=true`;
const avatarUrl = (src, name = "User") => {
  const raw =
    typeof src === "string"
      ? src
      : src?.uri || src?.url || src?.avatar || src?.avatarUrl || src?.photoURL || src?.profileImage || src?.path || null;
  const normalized = typeof raw === "string" ? raw.replace(/\\/g, "/") : raw;
  return imgUrl(normalized);
};
const resolveUserAvatar = (userLike) => {
  if (!userLike) return null;
  const candidate =
    userLike?.avatar ||
    userLike?.avatarUrl ||
    userLike?.photoURL ||
    userLike?.profileImage ||
    userLike?.image ||
    null;
  if (!candidate) return null;
  return candidate;
};
const entityId = (value) => String(value?._id || value?.id || value || "");
// Un utilisateur est considéré en ligne s'il était actif dans les 5 dernières minutes
const isOnline = (u) => {
  if (!u?.lastActiveAt) return false;
  return Date.now() - new Date(u.lastActiveAt).getTime() < 5 * 60 * 1000;
};
const senderEntityFromMessage = (message) => {
  const sender = message?.senderId;
  if (sender && typeof sender === "object") return sender;
  return null;
};
const avatarInitials = (name = "User") =>
  String(name || "User")
    .split(" ")
    .map((part) => part?.[0] || "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
function Avatar({ src, name, style, textStyle }) {
  const [failed, setFailed] = useState(false);
  const uri = avatarUrl(src, name);
  useEffect(() => {
    setFailed(false);
  }, [uri]);
  if (!uri || failed) {
    return (
      <View style={[styles.avatarFallbackCircle, style]}>
        <Text style={[styles.avatarFallbackText, textStyle]}>{avatarInitials(name)}</Text>
      </View>
    );
  }
  return (
    <Image
      source={{ uri }}
      style={style}
      onError={() => setFailed(true)}
    />
  );
}
const fileUrl = (src) => imgUrl(src);
export default function ChatScreen(props) {
  // companyId vient des props (passé depuis MainTabs) ou des route.params en fallback
  const companyId = props?.companyId ?? props?.route?.params?.companyId ?? null;
  const selectedUserIdFromRoute = props?.route?.params?.selectedUserId;
  const selectedUserNameFromRoute = props?.route?.params?.selectedUserName;
  const openOwnerConversation = Boolean(props?.route?.params?.openOwnerConversation);
  const { user, isGuest } = useUser();
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);
  useEffect(() => {
    if (isGuest) setShowAuthPrompt(true);
  }, [isGuest]);
  const {
    notifications = [],
    markMessageNotificationsBySender,
    setActiveMessageConversation,
  } = useNotifications();
  const { t, activeLanguage } = useLanguage();
  const [company, setCompany]   = useState(null);
  const [text, setText]         = useState("");
  const [messages, setMessages] = useState([]);
  const [users, setUsers]       = useState([]);
  const [selectedUser, setSelectedUser] = useState(null);
  const [loading, setLoading]   = useState(false);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [sending, setSending]   = useState(false);
  const [callStarting, setCallStarting] = useState(false);
  const [peerTyping, setPeerTyping] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [activeMessageId, setActiveMessageId] = useState(null);
  const [editingMessageId, setEditingMessageId] = useState(null);
  const [replyingTo, setReplyingTo] = useState(null);
  const flatListRef = useRef(null);
  const inputRef = useRef(null);
  const callStartLockRef = useRef(false);
  const longPressedMessageRef = useRef(null);
  const activeMessage = useMemo(
    () => messages.find((m) => m._id === activeMessageId) || null,
    [messages, activeMessageId]
  );
  const activeMessageIsOwn = entityId(activeMessage?.senderId) === entityId(user?._id);
  const editingMessage = useMemo(
    () => messages.find((m) => m._id === editingMessageId) || null,
    [messages, editingMessageId]
  );
  const typingTimeoutRef = useRef(null);
  const typingSentRef = useRef(false);
  const hasLoadedMessagesRef = useRef(false);
  const loadMessages = useCallback(async ({ silent = false } = {}) => {
    if (!companyId) return;
    if (!silent && !hasLoadedMessagesRef.current) setLoading(true);
    try {
      const [companyData, msgData] = await Promise.all([
        getCompanyById(companyId).catch(() => null),
        getMessages(companyId).catch(() => []),
      ]);
      if (companyData) setCompany(companyData);
      setMessages(msgData || []);
      hasLoadedMessagesRef.current = true;
    } catch (err) {
      console.warn("Failed to load messages:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [companyId]);
  const loadUsers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const res = await getAllUsers();
      const currentFirebaseUid = String(user?.firebaseUid || '').trim();
      let list = (res?.users || []).filter((u) => {
        if (String(u?._id) === String(user?._id)) return false;
        const sameFirebaseUid =
          currentFirebaseUid &&
          String(u?.firebaseUid || '').trim() === currentFirebaseUid;
        return !sameFirebaseUid;
      });
      // Dans le contexte d'une entreprise, n'afficher que le propriétaire
      // (sauf si l'utilisateur courant est lui-même le propriétaire)
      if (companyId) {
        const companyData = await getCompanyById(companyId).catch((error) => {
          console.warn('Failed to load company for messages:', error?.message || error);
          return null;
        });
        if (companyData) setCompany(companyData);
        const ownerId = String(companyData?.ownerId?._id || companyData?.ownerId || '');
        const isOwner = !!user?._id && ownerId === String(user._id);
        if (!isOwner && ownerId) {
          const owner = list.find((u) => String(u?._id) === ownerId)
            || (companyData?.ownerId && typeof companyData.ownerId === 'object' ? companyData.ownerId : null);
          list = owner ? [owner] : [];
        } else if (isOwner) {
          const [msgData, apptData] = await Promise.all([
            getMessages(companyId).catch(() => []),
            getAppointmentsByCompany(companyId).catch(() => []),
          ]);
          const relatedIds = new Set();
          (msgData || []).forEach((m) => {
            const sId = String(m?.senderId?._id || m?.senderId || '');
            const rId = String(m?.receiverId?._id || m?.receiverId || '');
            if (sId && sId !== ownerId) relatedIds.add(sId);
            if (rId && rId !== ownerId) relatedIds.add(rId);
          });
          (apptData || []).forEach((a) => {
            const sId = String(a?.senderId?._id || a?.senderId || '');
            const rId = String(a?.receiverId?._id || a?.receiverId || '');
            if (sId && sId !== ownerId) relatedIds.add(sId);
            if (rId && rId !== ownerId) relatedIds.add(rId);
          });
          if (selectedUserIdFromRoute) {
            relatedIds.add(String(selectedUserIdFromRoute));
          }
          list = list.filter((u) => relatedIds.has(String(u?._id || '')));
        }
      }
      setUsers(list);
    } catch (err) {
      console.warn("Failed to load users:", err);
    } finally {
      setLoadingUsers(false);
    }
  }, [user?._id, user?.firebaseUid, companyId, selectedUserIdFromRoute]);
  useEffect(() => {
    setCompany(null);
  }, [companyId]);
  useEffect(() => {
    loadMessages();
  }, [loadMessages]);
  useEffect(() => {
    if (!companyId || !selectedUser?._id) return;
    const id = setInterval(() => {
      loadMessages({ silent: true });
    }, 2000);
    return () => clearInterval(id);
  }, [companyId, selectedUser?._id, loadMessages]);
  useEffect(() => {
    if (!companyId || !selectedUser?._id) return;
    const id = setInterval(async () => {
      try {
        const res = await getTypingStatus({
          companyId,
          peerId: selectedUser._id,
        });
        setPeerTyping(!!res?.isTyping);
      } catch (e) {
        // ignore transient typing read errors
      }
    }, 1200);
    return () => clearInterval(id);
  }, [companyId, selectedUser?._id]);
  useEffect(() => {
    loadUsers();
  }, [loadUsers]);
  const filteredMessages = useMemo(() => {
    if (!selectedUser?._id) return [];
    const selectedId = entityId(selectedUser?._id);
    const currentId = entityId(user?._id);
    return messages.filter((m) => {
      const sender = entityId(m?.senderId);
      const receiver = entityId(m?.receiverId);
      if (receiver) {
        return (
          (sender === currentId && receiver === selectedId) ||
          (sender === selectedId && receiver === currentId)
        );
      }
      // Backward compatibility for old messages without receiverId.
      return sender === selectedId;
    });
  }, [messages, selectedUser?._id, user?._id]);
  const companyOwnerId = useMemo(
    () => String(company?.ownerId?._id || company?.ownerId || ""),
    [company?.ownerId]
  );
  const isCompanyOwner = Boolean(companyOwnerId && companyOwnerId === String(user?._id || ''));
  const companyScopedUsers = useMemo(() => {
    if (!companyId) return users;
    const ownerId = companyOwnerId;
    if (!ownerId) return [];
    const isOwner = ownerId === String(user?._id || "");
    if (!isOwner) {
      return users.filter((u) => String(u?._id || "") === ownerId);
    }
    // Propriétaire: n'afficher que les utilisateurs ayant un thread avec lui dans cette entreprise.
    const relatedUserIds = new Set();
    messages.forEach((m) => {
      const senderId = String(m?.senderId?._id || m?.senderId || "");
      const receiverId = String(m?.receiverId?._id || m?.receiverId || "");
      if (!senderId && !receiverId) return;
      if (senderId === ownerId && receiverId && receiverId !== ownerId) {
        relatedUserIds.add(receiverId);
      }
      if (receiverId === ownerId && senderId && senderId !== ownerId) {
        relatedUserIds.add(senderId);
      }
    });
    return users.filter((u) => relatedUserIds.has(String(u?._id || "")));
  }, [companyId, companyOwnerId, messages, users, user?._id]);
  useEffect(() => {
    if (!openOwnerConversation || !companyOwnerId) return;
    if (companyOwnerId === String(user?._id || '')) {
      props?.navigation?.setParams?.({ openOwnerConversation: false });
      return;
    }
    const owner = findMarketplaceContactOwner({ requested: openOwnerConversation, ownerId: companyOwnerId, currentUserId: user?._id, users: companyScopedUsers });
    if (!owner) return;
    setSelectedUser(owner);
    props?.navigation?.setParams?.({ openOwnerConversation: false });
  }, [openOwnerConversation, companyOwnerId, companyScopedUsers, user?._id, props?.navigation]);
  const unreadBySender = useMemo(() => {
    const map = {};
    notifications.forEach((n) => {
      if (n?.type !== "message" || n?.read) return;
      const sender = String(n?.senderId?._id || n?.senderId || "");
      if (!sender) return;
      map[sender] = (map[sender] || 0) + 1;
    });
    return map;
  }, [notifications]);
  useEffect(() => {
    if (!selectedUser?._id) return;
    const timer = setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 40);
    return () => clearTimeout(timer);
  }, [filteredMessages.length, selectedUser?._id, peerTyping]);
  useEffect(() => {
    if (!selectedUserIdFromRoute) return;
    const matched = companyScopedUsers.find((u) => String(u._id) === String(selectedUserIdFromRoute));
    if (matched) {
      setSelectedUser(matched);
      return;
    }
    if (selectedUserNameFromRoute) {
      setSelectedUser({
        _id: String(selectedUserIdFromRoute),
        name: selectedUserNameFromRoute,
      });
    }
  }, [selectedUserIdFromRoute, selectedUserNameFromRoute, companyScopedUsers]);
  useEffect(() => {
    if (!selectedUser?._id) return;
    const stillVisible = companyScopedUsers.some(
      (u) => String(u?._id) === String(selectedUser?._id)
    );
    if (!stillVisible) {
      setSelectedUser(null);
    }
  }, [companyScopedUsers, selectedUser?._id]);
  useEffect(() => {
    if (!selectedUser?._id) return;
    markMessageNotificationsBySender?.(selectedUser._id);
  }, [selectedUser?._id, markMessageNotificationsBySender]);
  useEffect(() => {
    if (selectedUser?._id) {
      setActiveMessageConversation?.({
        senderId: selectedUser._id,
        companyId,
      });
    } else {
      setActiveMessageConversation?.(null);
    }
    return () => {
      setActiveMessageConversation?.(null);
    };
  }, [selectedUser?._id, companyId, setActiveMessageConversation]);
  useEffect(() => {
    props?.navigation?.setParams?.({ hideTabBar: !!selectedUser?._id });
  }, [selectedUser?._id, props?.navigation]);
  const stopTyping = useCallback(async () => {
    if (!typingSentRef.current || !companyId || !selectedUser?._id) return;
    typingSentRef.current = false;
    try {
      await sendTypingStatus({
        companyId,
        receiverId: selectedUser._id,
        isTyping: false,
      });
    } catch (e) {
      // ignore typing stop errors
    }
  }, [companyId, selectedUser?._id]);
  const signalTyping = useCallback(async (nextText) => {
    if (!companyId || !selectedUser?._id) return;
    const hasText = !!nextText.trim();
    if (hasText && !typingSentRef.current) {
      typingSentRef.current = true;
      try {
        await sendTypingStatus({
          companyId,
          receiverId: selectedUser._id,
          isTyping: true,
        });
      } catch (e) {
        // ignore typing start errors
      }
    }
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    if (!hasText) {
      stopTyping();
      return;
    }
    typingTimeoutRef.current = setTimeout(() => {
      stopTyping();
    }, 1400);
  }, [companyId, selectedUser?._id, stopTyping]);
  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
    };
  }, []);
  useEffect(() => {
    if (!selectedUser?._id) {
      stopTyping();
      setPeerTyping(false);
      setAttachMenuOpen(false);
      setActiveMessageId(null);
      setEditingMessageId(null);
      setReplyingTo(null);
    }
  }, [selectedUser?._id, stopTyping]);
  const startEditMessage = (message) => {
    if (!message?._id || !message?.text) return;
    setEditingMessageId(message._id);
    setReplyingTo(null);
    setText(message.text);
    setActiveMessageId(null);
    setAttachMenuOpen(false);
    setTimeout(() => inputRef.current?.focus(), 120);
  };
  const cancelEditMessage = () => {
    setEditingMessageId(null);
    setText("");
  };
  const startReplyMessage = (message) => {
    if (!message?._id) return;
    setEditingMessageId(null);
    setReplyingTo(message);
    setActiveMessageId(null);
    setAttachMenuOpen(false);
    setTimeout(() => inputRef.current?.focus(), 120);
  };
  const cancelReply = () => setReplyingTo(null);
  const replySenderNameFor = (message) => {
    if (!message) return "";
    const ownMessage = entityId(message.senderId) === entityId(user?._id);
    return ownMessage ? (user?.name || t('replyingToYou')) : (selectedUser?.name || message.senderName || "");
  };
  const deleteMessage = async (message) => {
    if (!message?._id || sending) return;
    setSending(true);
    try {
      await deleteMessageApi(message._id);
      setMessages((prev) => prev.filter((m) => m._id !== message._id));
      if (editingMessageId === message._id) {
        cancelEditMessage();
      }
    } catch (err) {
      console.warn("Delete failed:", err);
      throw err;
    } finally {
      setSending(false);
    }
  };
  const sendMessage = async () => {
    const content = text.trim();
    if (!content || !user?._id || !companyId || sending || !selectedUser?._id) return;
    if (editingMessageId) {
      try {
        setSending(true);
        const updated = await updateMessageApi(editingMessageId, content);
        setMessages((prev) => prev.map((m) => (m._id === editingMessageId ? updated : m)));
        setText("");
        setEditingMessageId(null);
      } catch (err) {
        console.warn("Edit failed:", err);
      } finally {
        setSending(false);
      }
      return;
    }
    setSending(true);
    setText("");
    const replyTarget = replyingTo;
    // optimistic UI
    const tempMsg = {
      _id: `temp_${Date.now()}`,
      text: content,
      senderId: user._id,
      receiverId: selectedUser._id,
      createdAt: new Date().toISOString(),
      ...(replyTarget ? { replyTo: buildReplySnapshot(replyTarget, replySenderNameFor(replyTarget)) } : {}),
    };
    setMessages((prev) => [...prev, tempMsg]);
    try {
      const created = await sendMessageApi({
        companyId,
        receiverId: selectedUser._id,
        text: content,
        ...(replyTarget?._id ? { replyToId: replyTarget._id } : {}),
      });
      setMessages((prev) =>
        prev.map((m) => (m._id === tempMsg._id ? created : m))
      );
      setReplyingTo(null);
      stopTyping();
    } catch (err) {
      console.warn("Send failed:", err);
      // retire le message optimiste en cas d'échec
      setMessages((prev) => prev.filter((m) => m._id !== tempMsg._id));
    } finally {
      setSending(false);
    }
  };
  const joinVideoCall = useCallback((callUrl, callType = 'video') => {
    if (!callUrl) return;
    const isAudioCall = callType === 'audio';
    navigateRoot('VideoCall', {
      meetingUrl: callUrl,
      roomLabel: selectedUser?.name || t(isAudioCall ? 'audioCallTitle' : 'videoCallTitle'),
      callType: isAudioCall ? 'audio' : 'video',
    });
  }, [selectedUser?.name, t]);
  const startCall = async (callType = 'video') => {
    const isAudioCall = callType === 'audio';
    if (callStartLockRef.current || callStarting) return;
    if (isGuest) {
      setShowAuthPrompt(true);
      return;
    }
    const effectiveCompanyId = String(companyId || company?._id || '').trim();
    const receiverId = String(selectedUser?._id || selectedUser?.id || '').trim();
    if (!effectiveCompanyId || !receiverId) {
      Alert.alert(t(isAudioCall ? 'audioCallFailedTitle' : 'videoCallFailedTitle'), t('videoCallFailedBody'));
      return;
    }
    setAttachMenuOpen(false);
    setReplyingTo(null);
    setActiveMessageId(null);
    const callUrl = createCallRoomUrl(effectiveCompanyId);
    callStartLockRef.current = true;
    setCallStarting(true);
    try {
      const result = await startCallSessionApi({
        companyId: effectiveCompanyId,
        receiverId,
        callType,
        callUrl,
        language: activeLanguage,
      });
      const createdMessage = result?.message;
      if (createdMessage?._id) {
        setMessages((prev) => [...prev, createdMessage]);
      }
      stopTyping();
      navigateRoot('Calling', {
        sessionId: result?.session?.id || '',
        receiverName: selectedUser?.name || t(isAudioCall ? 'audioCallTitle' : 'videoCallTitle'),
        callType,
        roomUrl: callUrl,
        companyId: effectiveCompanyId,
      });
    } catch (err) {
      console.warn(`Start ${isAudioCall ? 'audio' : 'video'} call failed:`, err);
      Alert.alert(t(isAudioCall ? 'audioCallFailedTitle' : 'videoCallFailedTitle'), err?.response?.data?.error || t('videoCallFailedBody'));
    } finally {
      callStartLockRef.current = false;
      setCallStarting(false);
    }
  };
  const startVideoCall = () => startCall('video');
  const startAudioCall = () => startCall('audio');
  const openAttachment = async (url) => {
    const target = fileUrl(url);
    if (!target) return;
    try {
      await Linking.openURL(target);
    } catch (e) {
      console.warn("Cannot open attachment:", e);
    }
  };
  const sendAttachment = async (asset, kind) => {
    if (!asset || !companyId || !selectedUser?._id || sending || editingMessageId) return;
    const replyTarget = replyingTo;
    const formData = new FormData();
    formData.append("companyId", companyId);
    formData.append("receiverId", selectedUser._id);
    formData.append("text", text.trim());
    if (replyTarget?._id) formData.append("replyToId", String(replyTarget._id));
    formData.append("attachment", {
      uri: asset.uri,
      name: asset.name || `${kind}-${Date.now()}`,
      type: asset.mimeType || (kind === "image" ? "image/jpeg" : "application/octet-stream"),
    });
    setSending(true);
    setText("");
    const tempMsg = {
      _id: `temp_attach_${Date.now()}`,
      text: text.trim(),
      senderId: user._id,
      receiverId: selectedUser._id,
      attachmentUrl: asset.uri,
      attachmentName: asset.name || (kind === "image" ? t('photo', 'Photo') : t('document', 'Document')),
      attachmentMime: asset.mimeType || (kind === "image" ? "image/jpeg" : "application/octet-stream"),
      createdAt: new Date().toISOString(),
      ...(replyTarget ? { replyTo: buildReplySnapshot(replyTarget, replySenderNameFor(replyTarget)) } : {}),
    };
    setMessages((prev) => [...prev, tempMsg]);
    try {
      const created = await sendMessageApi(formData);
      setMessages((prev) => prev.map((m) => (m._id === tempMsg._id ? created : m)));
      setReplyingTo(null);
      stopTyping();
    } catch (err) {
      console.warn("Send attachment failed:", err);
      setMessages((prev) => prev.filter((m) => m._id !== tempMsg._id));
    } finally {
      setSending(false);
    }
  };
  const pickDocument = async () => {
    try {
      setAttachMenuOpen(false);
      const result = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets?.[0]) return;
      await sendAttachment(result.assets[0], "document");
    } catch (err) {
      console.warn("Document pick failed:", err);
    }
  };
  const pickPhoto = async () => {
    try {
      setAttachMenuOpen(false);
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(t('permissionRequired', 'Permission requise'), t('permissionGallery', "Autorisez l'acc\u00e8s \u00e0 la galerie"));
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      });
      if (result.canceled || !result.assets?.[0]) return;
      await sendAttachment(result.assets[0], "image");
    } catch (err) {
      console.warn("Photo pick failed:", err);
    }
  };
  // The owner cannot chat with their own business here: reply from the Pro space.
  const [openingPro, setOpeningPro] = useState(false);
  const openProSpace = async () => {
    if (openingPro) return;
    setOpeningPro(true);
    try {
      const access = await getMyProAccess();
      if (!access?.hasActiveSubscription) {
        navigateRoot('SubscriptionPlan', access?.companyId ? { companyId: access.companyId } : undefined);
        return;
      }
      await AsyncStorage.setItem('@goon:app-mode', 'pro');
      navigateRoot('ProHome');
    } catch (e) {
      Alert.alert(
        activeLanguage === 'fr' ? 'Accès Pro indisponible' : 'Pro access unavailable',
        activeLanguage === 'fr' ? 'Impossible de vérifier votre accès pour le moment. Réessayez dans un instant.' : 'Unable to verify your access right now. Please try again shortly.',
      );
    } finally {
      setOpeningPro(false);
    }
  };

  // ── Pas de companyId → état vide ────────────────────────────────────────────
  if (!companyId) {
    return (
      <SafeAreaView style={[styles.root, styles.rootNeutral]}>
        <View style={styles.empty}>
          <View style={styles.emptyIconWrap}><MessageCircle size={30} color={PURPLE} /></View>
          <Text style={styles.emptyText}>{t('chatNoConversation')}</Text>
          <Text style={styles.emptySub}>
            {t('chatOpenCompany')}
          </Text>
        </View>
      </SafeAreaView>
    );
  }
  return (
    <>
      <ScreenStatusBar light />
      <SafeAreaView style={styles.root} edges={["top"]}>
      {/* HEADER */}
      <View style={styles.header}>
        {!selectedUser && company?.logo ? (
          <Image source={{ uri: imgUrl(company.logo) }} style={styles.headerLogo} />
        ) : !selectedUser ? (
          <View style={styles.headerLogoPlaceholder}>
            <Text style={styles.headerLogoText}>
              {(company?.name || "?")[0]?.toUpperCase()}
            </Text>
          </View>
        ) : (
          <TouchableOpacity
            onPress={() => setSelectedUser(null)}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel={t('back')}
          >
            <ChevronLeft size={21} color="#FFFFFF" />
          </TouchableOpacity>
        )}
        <View style={{ flex: 1 }}>
          {selectedUser ? (
            <View>
              <View style={styles.headerTitleRow}>
                <Text style={styles.headerTitle} numberOfLines={1}>
                  {selectedUser?.name || company?.name || t('tabMessages')}
                </Text>
                <View style={[styles.headerStatusDot, isOnline(selectedUser) ? styles.onlineDotActive : styles.onlineDotInactive]} />
              </View>
              <Text style={styles.headerSubtitle}>
                {isOnline(selectedUser) ? t('online', 'Online') : t('offline', 'Offline')}
              </Text>
            </View>
          ) : (
            <Text style={styles.headerTitle} numberOfLines={1}>
              {selectedUser?.name || company?.name || t('tabMessages')}
            </Text>
          )}
        </View>
        {selectedUser ? (
          <>
            <TouchableOpacity
              style={[styles.callHeaderBtn, callStarting && styles.callHeaderBtnDisabled]}
              onPress={startAudioCall}
              disabled={callStarting}
              activeOpacity={0.82}
              accessibilityRole="button"
              accessibilityLabel={t('audioCallAction')}
            >
              <Phone size={18} color="#FFFFFF" strokeWidth={2.4} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.callHeaderBtn, callStarting && styles.callHeaderBtnDisabled]}
              onPress={startVideoCall}
              disabled={callStarting}
              activeOpacity={0.82}
              accessibilityRole="button"
              accessibilityLabel={t('videoCallAction')}
            >
              <Video size={19} color="#FFFFFF" strokeWidth={2.4} />
            </TouchableOpacity>
          </>
        ) : null}
        {selectedUser ? (
          <Avatar
            src={resolveUserAvatar(selectedUser)}
            name={selectedUser.name}
            style={styles.headerUserAvatar}
            textStyle={styles.headerUserAvatarText}
          />
        ) : null}
      </View>
      <KeyboardAvoidingView
        style={styles.body}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}
      >
        {!selectedUser ? (
          loadingUsers ? (
            <ActivityIndicator style={styles.flex} color={PURPLE} />
          ) : (
            <FlatList
              data={companyScopedUsers}
              keyExtractor={(item) => item._id}
              contentContainerStyle={styles.list}
              renderItem={({ item }) => {
                return (
                  <TouchableOpacity
                    style={styles.userItem}
                    onPress={() => setSelectedUser(item)}
                    activeOpacity={0.8}
                  >
                    <View style={styles.avatarWrapper}>
                      <Avatar
                        src={resolveUserAvatar(item)}
                        name={item.name}
                        style={styles.userAvatar}
                        textStyle={styles.userAvatarText}
                      />
                      <View style={[styles.onlineDot, isOnline(item) ? styles.onlineDotActive : styles.onlineDotInactive]} />
                    </View>
                    <View style={styles.userBody}>
                      <Text style={styles.userName} numberOfLines={1}>{item.name}</Text>
                      <Text style={styles.userSub} numberOfLines={1}>{item.email || t('userDefault')}</Text>
                    </View>
                    {!!unreadBySender[String(item._id)] && (
                      <View style={styles.userUnreadBadge}>
                        <Text style={styles.userUnreadBadgeText}>
                          {unreadBySender[String(item._id)] > 9 ? "9+" : unreadBySender[String(item._id)]}
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              }}
              ListEmptyComponent={
                <View style={styles.empty}>
                  <View style={styles.emptyIconWrap}><Users size={30} color={PURPLE} /></View>
                  <Text style={styles.emptyText}>{!company
                    ? (activeLanguage === 'fr' ? 'Entreprise indisponible' : 'Business unavailable')
                    : !companyOwnerId
                      ? (activeLanguage === 'fr' ? 'Propriétaire introuvable' : 'Business owner unavailable')
                      : isCompanyOwner
                        ? (activeLanguage === 'fr' ? 'Aucune conversation pour le moment' : 'No conversations yet')
                        : t('noUser')}</Text>
                  {company && isCompanyOwner ? <Text style={styles.emptySub}>{activeLanguage === 'fr' ? 'Les utilisateurs qui écriront à cette entreprise apparaîtront ici.' : 'People who message this business will appear here.'}</Text> : null}
                  {company && isCompanyOwner ? (
                    <TouchableOpacity style={styles.emptyCta} onPress={openProSpace} activeOpacity={0.85} disabled={openingPro}>
                      <Text style={styles.emptyCtaText}>{openingPro ? t('loading', 'Chargement...') : (activeLanguage === 'fr' ? 'Répondre depuis l’espace Pro' : 'Reply from the Pro space')}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              }
            />
          )
        ) : loading ? (
          <ActivityIndicator style={styles.flex} color={PURPLE} />
        ) : (
          <FlatList
            ref={flatListRef}
            data={filteredMessages}
            ListFooterComponent={
              selectedUser && peerTyping ? (
                <TypingIndicator name={selectedUser?.name || t('userDefault')} />
              ) : null
            }
            keyExtractor={(item, index) => {
              if (item?._id) return String(item._id);
              if (item?.id) return String(item.id);
              console.warn("Message without _id/id encountered at index", index);
              return `msg-fallback-${index}-${String(item?.createdAt || 'no-date')}`;
            }}
            contentContainerStyle={styles.list}
            onScrollBeginDrag={() => setActiveMessageId(null)}
            renderItem={({ item }) => {
              const isMe = entityId(item.senderId) === entityId(user?._id);
              const isAudioCall = item.callType === 'audio';
              const senderEntity = senderEntityFromMessage(item);
              const isFromSelectedUser = entityId(item?.senderId) === entityId(selectedUser?._id);
              const bubbleUser = isMe
                ? user
                : senderEntity || companyScopedUsers.find((u) => entityId(u._id) === entityId(item.senderId)) || (isFromSelectedUser ? selectedUser : null);
              return (
                <View style={[styles.bubbleRow, isMe && styles.bubbleRowMe]}>
                  {!isMe ? (
                    <Avatar
                      src={resolveUserAvatar(bubbleUser)}
                      name={bubbleUser?.name || "User"}
                      style={styles.bubbleAvatar}
                      textStyle={styles.bubbleAvatarText}
                    />
                  ) : null}
                  <View style={[styles.bubbleWrap, isMe && styles.bubbleWrapMe]}>
                    {item.callUrl ? (
                      <TouchableOpacity
                        activeOpacity={0.92}
                        delayLongPress={180}
                        onLongPress={() => {
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                          longPressedMessageRef.current = item._id;
                          setActiveMessageId(item._id);
                        }}
                        onPress={() => {
                          if (longPressedMessageRef.current === item._id) {
                            longPressedMessageRef.current = null;
                            return;
                          }
                          setActiveMessageId(null);
                          joinVideoCall(item.callUrl, isAudioCall ? 'audio' : 'video');
                        }}
                        style={styles.callCard}
                        accessibilityRole="button"
                        accessibilityLabel={t(isAudioCall ? 'audioCallJoin' : 'videoCallJoin')}
                      >
                        <View pointerEvents="none" style={styles.callCardGlowOne} />
                        <View pointerEvents="none" style={styles.callCardGlowTwo} />
                        <View style={styles.callCardTop}>
                          <View style={styles.callCardIconRing}>
                            <View style={styles.callCardIconWrap}>
                              {isAudioCall
                                ? <Phone size={18} color="#FFFFFF" strokeWidth={2.4} />
                                : <Video size={18} color="#FFFFFF" strokeWidth={2.4} />
                              }
                            </View>
                          </View>
                          <View style={styles.callCardCopy}>
                            <Text style={styles.callCardTitle}>{t(isAudioCall ? 'audioCallTitle' : 'videoCallTitle')}</Text>
                            <Text style={styles.callCardSubtitle} numberOfLines={2}>
                              {isAudioCall
                                ? (isMe ? t('audioCallSent') : t('audioCallReceived'))
                                : (isMe ? t('videoCallSent') : t('videoCallReceived'))}
                            </Text>
                          </View>
                        </View>
                        <View style={styles.callCardSecureRow}>
                          <Lock size={12} color="#F7B38E" strokeWidth={2.4} />
                          <Text style={styles.callCardSecureText}>{t('videoCallPrivateRoom')}</Text>
                        </View>
                        <View style={styles.callCardBtn}>
                          {isAudioCall
                            ? <Phone size={16} color="#FFFFFF" strokeWidth={2.5} />
                            : <Video size={16} color="#FFFFFF" strokeWidth={2.5} />
                          }
                          <Text style={styles.callCardBtnText}>{t(isAudioCall ? 'audioCallJoin' : 'videoCallJoin')}</Text>
                        </View>
                      </TouchableOpacity>
                    ) : (
                    <SwipeToReply
                      enabled={!String(item?._id || '').startsWith('temp_')}
                      onReply={() => startReplyMessage(item)}
                      iconColor={PURPLE}
                    >
                    <TouchableOpacity
                      activeOpacity={0.9}
                      delayLongPress={180}
                      onLongPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                        setActiveMessageId(item._id);
                      }}
                      onPress={() => setActiveMessageId(null)}
                      accessibilityHint={t('messageActionsHint')}
                      style={[styles.bubble, isMe ? styles.bubbleMe : styles.bubbleThem]}
                    >
                      <ReplyQuote replyTo={item.replyTo} isOwn={isMe} accentColor={PURPLE} t={t} />
                      {!!item.text && (
                        <Text style={[styles.bubbleText, isMe && styles.bubbleTextMe]}>
                          {item.text}
                        </Text>
                      )}
                      {item.attachmentUrl && item.attachmentMime?.startsWith("image/") ? (
                        <TouchableOpacity
                          activeOpacity={0.85}
                          onPress={() => openAttachment(item.attachmentUrl)}
                          style={styles.imageWrap}
                        >
                          <Image
                            source={{ uri: fileUrl(item.attachmentUrl) || item.attachmentUrl }}
                            style={styles.attachmentImage}
                          />
                        </TouchableOpacity>
                      ) : null}
                      {item.attachmentUrl && !item.attachmentMime?.startsWith("image/") ? (
                        <TouchableOpacity
                          activeOpacity={0.8}
                          onPress={() => openAttachment(item.attachmentUrl)}
                          style={[styles.fileChip, isMe && styles.fileChipMe]}
                        >
                          <View style={styles.fileChipRow}>
                            <Paperclip size={14} color={isMe ? '#FFFFFF' : PURPLE} />
                            <Text style={[styles.fileChipText, isMe && styles.fileChipTextMe]} numberOfLines={1}>
                              {item.attachmentName || t('document')}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      ) : null}
                      {!!item.editedAt && (
                        <Text style={[styles.editedHint, isMe && styles.editedHintMe]}>
                          {t('edit')}
                        </Text>
                      )}
                    </TouchableOpacity>
                    </SwipeToReply>
                    )}
                  </View>
                </View>
              );
            }}
            ListEmptyComponent={
              <View style={styles.empty}>
                <View style={styles.emptyIconWrap}><MessageCircle size={30} color={PURPLE} /></View>
                <Text style={styles.emptyText}>{t('noMessage')}</Text>
                <Text style={styles.emptySub}>{t('sendFirstMessage')}</Text>
              </View>
            }
          />
        )}
        {selectedUser ? (
          <View style={styles.inputWrap}>
            {editingMessageId ? (
              <View style={styles.editBanner}>
                <View style={styles.editBannerAccent} />
                <View style={styles.editBannerIcon}>
                  <Pencil size={15} color={PURPLE} strokeWidth={2.3} />
                </View>
                <View style={styles.editBannerCopy}>
                  <Text style={styles.editBannerTitle}>{t('editingMessage')}</Text>
                  <Text style={styles.editBannerPreview} numberOfLines={1}>
                    {editingMessage?.text || t('editMessagePlaceholder')}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.editBannerClose}
                  onPress={cancelEditMessage}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel={t('cancel')}
                >
                  <X size={16} color="#6E667C" strokeWidth={2.3} />
                </TouchableOpacity>
              </View>
            ) : null}
            {replyingTo && !editingMessageId ? (
              <View style={styles.editBanner}>
                <View style={styles.editBannerAccent} />
                <View style={styles.editBannerCopy}>
                  <Text style={styles.editBannerTitle}>
                    {t('replyingToName', t('replyingTo')).replace('{name}', replySenderNameFor(replyingTo) || t('replyingToYou'))}
                  </Text>
                  <Text style={styles.editBannerPreview} numberOfLines={1}>
                    {resolveReplyPreview(buildReplySnapshot(replyingTo, replySenderNameFor(replyingTo)), t)}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.editBannerClose}
                  onPress={cancelReply}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel={t('cancel')}
                >
                  <X size={16} color="#6E667C" strokeWidth={2.3} />
                </TouchableOpacity>
              </View>
            ) : null}
            <View style={styles.inputRow}>
              {attachMenuOpen ? (
                <View style={styles.attachMenu}>
                  <TouchableOpacity style={styles.attachMenuItem} onPress={pickPhoto} activeOpacity={0.85} accessibilityRole="button">
                    <View style={styles.attachMenuIcon}><ImageIcon size={17} color={PURPLE} /></View>
                    <Text style={styles.attachMenuItemText}>{t('photo')}</Text>
                  </TouchableOpacity>
                  <View style={styles.attachMenuDivider} />
                  <TouchableOpacity style={styles.attachMenuItem} onPress={pickDocument} activeOpacity={0.85} accessibilityRole="button">
                    <View style={styles.attachMenuIcon}><Paperclip size={17} color={PURPLE} /></View>
                    <Text style={styles.attachMenuItemText}>{t('document')}</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              <TouchableOpacity
                style={[styles.attachBtn, attachMenuOpen && styles.attachBtnActive, (sending || !!editingMessageId) && styles.attachBtnDisabled]}
                onPress={() => setAttachMenuOpen((v) => !v)}
                disabled={sending || !!editingMessageId}
                accessibilityRole="button"
                accessibilityLabel={t('attachment', 'Attachment')}
                accessibilityState={{ expanded: attachMenuOpen }}
              >
                <Paperclip size={20} color={PURPLE} />
              </TouchableOpacity>
              <TextInput
                ref={inputRef}
                value={text}
                onChangeText={(value) => {
                  setText(value);
                  signalTyping(value);
                }}
                placeholder={editingMessageId ? t('editMessagePlaceholder') : t('writeMessage')}
                placeholderTextColor="#aaa"
                style={[styles.input, !!editingMessageId && styles.inputEditing]}
                selectionColor={PURPLE}
                multiline
              />
              <TouchableOpacity
                style={[styles.sendBtn, (!text.trim() || sending) && styles.sendBtnDisabled]}
                onPress={sendMessage}
                disabled={!text.trim() || sending}
                accessibilityRole="button"
                accessibilityLabel={editingMessageId ? t('save', 'Save') : t('send', 'Send')}
              >
                {sending
                  ? <ActivityIndicator size="small" color="#fff" />
                  : editingMessageId ? <Check size={19} color="#fff" strokeWidth={3} /> : <Send size={18} color="#fff" />
                }
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
      <MessageActionSheet
        visible={!!activeMessage}
        message={activeMessage}
        isOwn={activeMessageIsOwn}
        busy={sending}
        accentColor={PURPLE}
        t={t}
        onClose={() => setActiveMessageId(null)}
        onReply={startReplyMessage}
        onEdit={startEditMessage}
        onDelete={deleteMessage}
        onOpenAttachment={openAttachment}
      />
      <AuthPromptModal
        visible={showAuthPrompt}
        onClose={() => {
          setShowAuthPrompt(false);
          props?.navigation?.replace('Home');
        }}
        onSignIn={() => {
          setShowAuthPrompt(false);
          props?.navigation?.replace('Login');
        }}
        onSignUp={() => {
          setShowAuthPrompt(false);
          props?.navigation?.replace('Register');
        }}
        featureName="sendMessages"
      />
    </>
  );
}
const styles = StyleSheet.create({
  // The safe area stays purple so the status bar is part of the header.
  root: { flex: 1, backgroundColor: "#8B2FC9" },
  rootNeutral: { backgroundColor: "#F6F6F9" },
  body: { flex: 1, backgroundColor: "#F6F6F9" },
  flex: { flex: 1 },
  header: {
    flexDirection: "row", alignItems: "center", gap: 10,
    paddingHorizontal: 20, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: "#EEE",
    backgroundColor: "#8B2FC9",
  },
  headerLogo: { width: 36, height: 36, borderRadius: 10, backgroundColor: "#F3F4F6" },
  headerLogoPlaceholder: {
    width: 36, height: 36, borderRadius: 10,
    backgroundColor: "#EDE9FE", alignItems: "center", justifyContent: "center",
  },
  headerLogoText: { color: PURPLE, fontWeight: "800", fontSize: 15 },
  headerTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerTitle: { fontSize: 17, fontWeight: "700", color: "#ffffff", flex: 1 },
  headerUserAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#F3F4F6",
  },
  headerUserAvatarText: {
    fontSize: 10,
  },
  callHeaderBtn: {
    width: 40,
    height: 38,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F47732",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
    shadowColor: "#3B1060",
    shadowOpacity: 0.24,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  callHeaderBtnDisabled: {
    opacity: 0.6,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.18)",
  },
  headerSubtitle: { color: "rgba(255,255,255,0.78)", fontSize: 11, fontWeight: "600", marginTop: 2 },
  userItem: {
    backgroundColor: "#fff",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#ECECF1",
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
    gap: 10,
  },
  userAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  userAvatarText: {
    fontSize: 13,
  },
  userBody: { flex: 1 },
  userName: { fontSize: 15, fontWeight: "700", color: "#222" },
  userSub: { fontSize: 12, color: "#8B8B99", marginTop: 1 },
  userUnreadBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#EF4444",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  userUnreadBadgeText: {
    color: "#fff",
    fontSize: 11,
    fontWeight: "800",
  },
  avatarWrapper: {
    position: "relative",
  },
  onlineDot: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: "#fff",
  },
  onlineDotActive: {
    backgroundColor: "#22C55E",
  },
  onlineDotInactive: {
    backgroundColor: "#D1D5DB",
  },
  headerStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  list: { padding: 16, paddingBottom: 8, flexGrow: 1 },
  bubbleRow:   { flexDirection: "row", marginBottom: 8, alignItems: "flex-end", gap: 6 },
  bubbleRowMe: { justifyContent: "flex-end" },
  bubbleAvatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "#F3F4F6",
  },
  bubbleAvatarText: {
    fontSize: 10,
  },
  avatarFallbackCircle: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EDE9FE",
  },
  avatarFallbackText: {
    color: PURPLE,
    fontWeight: "800",
    fontSize: 12,
  },
  bubble: {
    borderRadius: 16,
    paddingHorizontal: 14, paddingVertical: 9,
  },
  bubbleWrap: {
    maxWidth: "75%",
  },
  bubbleWrapMe: {
    alignItems: "flex-end",
  },
  bubbleMe:     { backgroundColor: PURPLE, borderBottomRightRadius: 4 },
  bubbleThem:   { backgroundColor: "#fff", borderBottomLeftRadius: 4, borderWidth: 1, borderColor: "#EFEBF6" },
  callCard: {
    width: 252,
    borderRadius: 22,
    padding: 16,
    gap: 12,
    backgroundColor: "#26123D",
    borderWidth: 1,
    borderColor: "rgba(244,119,50,0.28)",
    overflow: "hidden",
    shadowColor: "#1B1029",
    shadowOpacity: 0.24,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 16,
    elevation: 6,
  },
  callCardGlowOne: {
    position: "absolute",
    top: -46,
    right: -40,
    width: 132,
    height: 132,
    borderRadius: 66,
    backgroundColor: "rgba(139,47,201,0.38)",
  },
  callCardGlowTwo: {
    position: "absolute",
    bottom: -44,
    left: -36,
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: "rgba(244,119,50,0.16)",
  },
  callCardTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  callCardIconRing: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(244,119,50,0.18)",
    borderWidth: 1,
    borderColor: "rgba(244,119,50,0.38)",
  },
  callCardIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F47732",
  },
  callCardCopy: {
    flex: 1,
    minWidth: 0,
  },
  callCardTitle: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  callCardSubtitle: {
    color: "#D4C2E8",
    fontSize: 11.5,
    fontWeight: "600",
    marginTop: 3,
    lineHeight: 16,
  },
  callCardSecureRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 2,
  },
  callCardSecureText: {
    color: "#F7B38E",
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  callCardBtn: {
    minHeight: 42,
    borderRadius: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#F47732",
    shadowColor: "#F47732",
    shadowOpacity: 0.28,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  callCardBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 0.1,
  },
  bubbleText:   { fontSize: 15, lineHeight: 21, color: "#2A2433" },
  bubbleTextMe: { color: "#fff" },
  quoteBox: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: "#F3EEFA",
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 8,
    marginBottom: 6,
  },
  quoteBoxMe: { backgroundColor: "rgba(255,255,255,0.18)" },
  quoteAccent: { width: 3, borderRadius: 2, backgroundColor: PURPLE },
  quoteAccentMe: { backgroundColor: "#FFFFFF" },
  quoteCopy: { flex: 1, minWidth: 0 },
  quoteSender: { fontSize: 11, fontWeight: "800", color: PURPLE, marginBottom: 2 },
  quoteSenderMe: { color: "#FFFFFF" },
  quoteText: { fontSize: 12.5, lineHeight: 17, color: "#4B4358" },
  quoteTextMe: { color: "rgba(255,255,255,0.92)" },
  imageWrap: {
    marginTop: 8,
    borderRadius: 10,
    overflow: "hidden",
  },
  attachmentImage: {
    width: 210,
    height: 210,
    backgroundColor: "#E5E7EB",
  },
  fileChip: {
    marginTop: 8,
    backgroundColor: "#EEF2FF",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    maxWidth: 220,
  },
  fileChipMe: {
    backgroundColor: "rgba(255,255,255,0.22)",
  },
  fileChipRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  fileChipText: {
    flexShrink: 1,
    color: "#8B2FC9",
    fontWeight: "700",
    fontSize: 12,
  },
  fileChipTextMe: {
    color: "#fff",
  },
  editedHint: {
    marginTop: 4,
    fontSize: 10,
    color: "#6B7280",
    fontStyle: "italic",
  },
  editedHintMe: {
    color: "rgba(255,255,255,0.8)",
  },
  inputWrap: {
    backgroundColor: "#fff",
    borderTopWidth: 1,
    borderTopColor: "#ECE7F3",
  },
  editBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 12,
    marginTop: 10,
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: 16,
    backgroundColor: "#F7F2FE",
    overflow: "hidden",
  },
  editBannerAccent: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: PURPLE,
  },
  editBannerIcon: {
    width: 32,
    height: 32,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
  },
  editBannerCopy: {
    flex: 1,
    minWidth: 0,
  },
  editBannerTitle: {
    color: "#3B2A56",
    fontWeight: "800",
    fontSize: 12,
  },
  editBannerPreview: {
    color: "#6E667C",
    fontSize: 12,
    marginTop: 2,
  },
  editBannerClose: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
  },
  inputEditing: {
    backgroundColor: "#F7F2FE",
    borderWidth: 1.5,
    borderColor: "#D9C2F4",
  },
  inputRow: {
    flexDirection: "row", alignItems: "flex-end",
    paddingBottom: 22, padding: 12, backgroundColor: "#fff",
    gap: 10,
  },
  input: {
    flex: 1, backgroundColor: "#F3F4F6",
    borderRadius: 20, paddingHorizontal: 16,
    paddingVertical: 10, fontSize: 15,
    color: "#333", maxHeight: 100,
  },
  attachBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#ECE6F8",
    backgroundColor: "#F5F1FE",
    alignItems: "center",
    justifyContent: "center",
  },
  attachBtnActive: {
    borderColor: PURPLE,
    backgroundColor: "#EDE3FC",
  },
  attachBtnDisabled: {
    opacity: 0.45,
  },
  attachMenu: {
    position: "absolute",
    bottom: 64,
    left: 12,
    minWidth: 176,
    paddingVertical: 4,
    backgroundColor: "#fff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#EFEBF6",
    shadowColor: "#241A33",
    shadowOpacity: 0.16,
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 20,
    elevation: 8,
    zIndex: 30,
    overflow: "hidden",
  },
  attachMenuItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  attachMenuIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F5F1FE",
  },
  attachMenuDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 54,
    backgroundColor: "#EFEBF6",
  },
  attachMenuItemText: {
    fontSize: 14,
    color: "#231E2E",
    fontWeight: "700",
  },
  sendBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: PURPLE,
    alignItems: "center", justifyContent: "center",
  },
  sendBtnDisabled: {
    backgroundColor: "#CFC3E6",
  },
  sendIcon: { color: "#fff", fontSize: 18, marginLeft: 2 },
  empty:     { flex: 1, alignItems: "center", justifyContent: "center", padding: 32 },
  emptyIcon: { fontSize: 48, marginBottom: 16 },
  emptyIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F1E9FD",
    marginBottom: 16,
  },
  emptyText: { fontSize: 17, fontWeight: "700", color: "#333", marginBottom: 8, textAlign: "center" },
  emptySub:  { fontSize: 13, color: "#aaa", textAlign: "center", lineHeight: 19 },
  emptyCta:  { marginTop: 18, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, backgroundColor: PURPLE },
  emptyCtaText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
});