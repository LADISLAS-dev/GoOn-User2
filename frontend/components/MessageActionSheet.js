import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Modal,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import {
  AlertTriangle,
  Check,
  Copy,
  Image as ImageIcon,
  Link2,
  Paperclip,
  Pencil,
  Phone,
  Reply,
  Share2,
  Trash2,
  Video,
  X,
} from 'lucide-react-native';

const DEFAULT_ACCENT = '#8B2FC9';
const INK = '#211A2E';
const MUTED = '#6E667C';
const DANGER = '#D92D20';

function ActionRow({ icon: Icon, label, description, onPress, tint, pressedStyle }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.actionRow, pressed && (pressedStyle || styles.actionRowPressed)]}
    >
      <View style={styles.actionIcon}>
        <Icon size={19} color={tint || '#3A3350'} strokeWidth={2.2} />
      </View>
      <View style={styles.actionCopy}>
        <Text style={[styles.actionLabel, tint ? { color: tint } : null]}>{label}</Text>
        {description ? <Text style={styles.actionDescription}>{description}</Text> : null}
      </View>
    </Pressable>
  );
}

export default function MessageActionSheet({
  visible,
  message,
  isOwn = false,
  busy = false,
  accentColor = DEFAULT_ACCENT,
  onClose,
  onReply,
  onEdit,
  onDelete,
  onOpenAttachment,
  t,
}) {
  const insets = useSafeAreaInsets();
  const slide = useRef(new Animated.Value(0)).current;
  const closeTimerRef = useRef(null);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copiedAction, setCopiedAction] = useState(null);
  const [error, setError] = useState('');

  const messageId = message?._id || null;
  const isTemp = String(messageId || '').startsWith('temp_');
  const text = String(message?.text || '').trim();
  const callUrl = message?.callUrl || '';
  const attachmentUrl = message?.attachmentUrl || '';
  const isImage = String(message?.attachmentMime || '').startsWith('image/');
  const isAudioCall = message?.callType === 'audio';
  const canEdit = isOwn && !!text && !isTemp && typeof onEdit === 'function';
  const canReply = !isTemp && typeof onReply === 'function' && !!(text || callUrl || attachmentUrl);
  const canDelete = isOwn && !isTemp && typeof onDelete === 'function';
  const hasPreview = !!(text || callUrl || attachmentUrl);

  useEffect(() => {
    if (!visible) return undefined;
    setConfirming(false);
    setDeleting(false);
    setCopiedAction(null);
    setError('');
    slide.setValue(0);
    Animated.spring(slide, {
      toValue: 1,
      useNativeDriver: true,
      damping: 24,
      stiffness: 240,
      mass: 0.9,
    }).start();
    return undefined;
  }, [visible, messageId, slide]);

  useEffect(() => () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
  }, []);

  const closeSheet = useCallback(() => {
    if (deleting) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    onClose?.();
  }, [deleting, onClose]);

  const copyValue = async (key, value) => {
    if (!value) return;
    try {
      await Clipboard.setStringAsync(value);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setCopiedAction(key);
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      closeTimerRef.current = setTimeout(() => {
        closeTimerRef.current = null;
        onClose?.();
      }, 650);
    } catch (_) {
      try {
        await Share.share({ message: value });
        onClose?.();
      } catch (__) {
        setError(t('actionFailed', 'Action failed'));
      }
    }
  };

  const shareValue = async (value) => {
    if (!value) return;
    try {
      await Share.share({ message: value });
      onClose?.();
    } catch (_) {
      // The user closed the share sheet.
    }
  };

  const handleEdit = () => {
    onClose?.();
    onEdit?.(message);
  };

  const handleDeletePress = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setError('');
    setConfirming(true);
  };

  const confirmDelete = async () => {
    if (deleting || !canDelete) return;
    setDeleting(true);
    setError('');
    try {
      await onDelete(message);
      setDeleting(false);
      onClose?.();
    } catch (err) {
      setDeleting(false);
      setError(t('deleteFailed', 'Unable to delete'));
    }
  };

  let previewText = text;
  let PreviewIcon = null;
  if (callUrl) {
    previewText = t(isAudioCall ? 'audioCallTitle' : 'videoCallTitle');
    PreviewIcon = isAudioCall ? Phone : Video;
  } else if (attachmentUrl) {
    previewText = message?.attachmentName || t(isImage ? 'photo' : 'document');
    PreviewIcon = isImage ? ImageIcon : Paperclip;
  }

  const actionItems = [];
  if (canReply) {
    actionItems.push({
      key: 'reply',
      icon: Reply,
      label: t('replyToMessage', 'Reply'),
      description: t('replyToMessageHint', 'Quote this message in your reply'),
      onPress: () => {
        onClose?.();
        onReply?.(message);
      },
    });
  }
  if (text) {
    const copied = copiedAction === 'copy';
    actionItems.push({
      key: 'copy',
      icon: copied ? Check : Copy,
      label: copied ? t('copied') : t('copyText'),
      tint: copied ? '#0E9F6E' : undefined,
      onPress: () => copyValue('copy', text),
    });
    actionItems.push({
      key: 'share',
      icon: Share2,
      label: t('shareMessage'),
      onPress: () => shareValue(text),
    });
  }
  if (callUrl) {
    const copied = copiedAction === 'copyLink';
    actionItems.push({
      key: 'copyLink',
      icon: copied ? Check : Link2,
      label: copied ? t('copied') : t('copyLink'),
      tint: copied ? '#0E9F6E' : undefined,
      onPress: () => copyValue('copyLink', callUrl),
    });
    actionItems.push({
      key: 'shareLink',
      icon: Share2,
      label: t('shareLink'),
      onPress: () => shareValue(callUrl),
    });
  }
  if (attachmentUrl) {
    actionItems.push({
      key: 'open',
      icon: isImage ? ImageIcon : Paperclip,
      label: t('openFile'),
      onPress: () => {
        onClose?.();
        onOpenAttachment?.(attachmentUrl);
      },
    });
  }
  if (canEdit) {
    actionItems.push({
      key: 'edit',
      icon: Pencil,
      label: t('edit'),
      description: t('editMessageHint'),
      onPress: handleEdit,
    });
  }

  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [56, 0] });
  const sheetVisible = Boolean(visible && message);

  const preview = hasPreview ? (
    <View style={styles.preview}>
      <View style={[styles.previewAccent, { backgroundColor: accentColor }]} />
      {PreviewIcon ? (
        <View style={[styles.previewIcon, { backgroundColor: `${accentColor}14` }]}>
          <PreviewIcon size={17} color={accentColor} strokeWidth={2.3} />
        </View>
      ) : null}
      <Text style={styles.previewText} numberOfLines={2}>{previewText}</Text>
    </View>
  ) : null;

  return (
    <Modal
      visible={sheetVisible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={closeSheet}
    >
      <View style={styles.root}>
        <Animated.View style={[styles.backdrop, { opacity: slide }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={closeSheet}
            accessibilityRole="button"
            accessibilityLabel={t('close')}
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
            {
              paddingBottom: Math.max(insets.bottom, 12) + 8,
              transform: [{ translateY }],
            },
          ]}
        >
          <View style={styles.handle} />

          {confirming ? (
            <View style={styles.confirmBody}>
              <View style={styles.dangerIconWrap}>
                <AlertTriangle size={24} color={DANGER} strokeWidth={2.2} />
              </View>
              <Text style={styles.confirmTitle}>{t('deleteMessageTitle')}</Text>
              <Text style={styles.confirmText}>{t('deleteMessageWarning')}</Text>
              {preview}
              {error ? <Text style={styles.errorText}>{error}</Text> : null}
              <View style={styles.confirmActions}>
                <Pressable
                  style={({ pressed }) => [
                    styles.confirmBtn,
                    styles.confirmCancel,
                    pressed && { opacity: 0.82 },
                  ]}
                  onPress={() => {
                    if (deleting) return;
                    setConfirming(false);
                    setError('');
                  }}
                  disabled={deleting}
                  accessibilityRole="button"
                  accessibilityLabel={t('cancel')}
                >
                  <Text style={styles.confirmCancelText}>{t('cancel')}</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.confirmBtn,
                    styles.confirmDelete,
                    (pressed || deleting || busy) && { opacity: 0.78 },
                  ]}
                  onPress={confirmDelete}
                  disabled={deleting || busy}
                  accessibilityRole="button"
                  accessibilityLabel={t('delete')}
                >
                  {deleting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Trash2 size={16} color="#FFFFFF" strokeWidth={2.3} />
                  )}
                  <Text style={styles.confirmDeleteText}>
                    {deleting ? t('loading') : t('delete')}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <>
              <View style={styles.header}>
                <Text style={styles.title}>{t('messageActionsTitle')}</Text>
                <Pressable
                  onPress={closeSheet}
                  style={({ pressed }) => [styles.closeBtn, pressed && { opacity: 0.7 }]}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={t('close')}
                >
                  <X size={18} color={MUTED} strokeWidth={2.3} />
                </Pressable>
              </View>

              {preview}

              {actionItems.length ? (
                <View style={styles.group}>
                  {actionItems.map((item, index) => (
                    <React.Fragment key={item.key}>
                      <ActionRow
                        icon={item.icon}
                        label={item.label}
                        description={item.description}
                        tint={item.tint}
                        onPress={item.onPress}
                      />
                      {index < actionItems.length - 1 ? <View style={styles.separator} /> : null}
                    </React.Fragment>
                  ))}
                </View>
              ) : null}

              {canDelete ? (
                <View style={[styles.group, styles.dangerGroup]}>
                  <ActionRow
                    icon={Trash2}
                    label={t('delete')}
                    tint={DANGER}
                    onPress={handleDeletePress}
                    pressedStyle={styles.actionRowDangerPressed}
                  />
                </View>
              ) : null}

              <Pressable
                onPress={closeSheet}
                style={({ pressed }) => [styles.cancelBtn, pressed && { opacity: 0.78 }]}
                accessibilityRole="button"
                accessibilityLabel={t('cancel')}
              >
                <Text style={styles.cancelBtnText}>{t('cancel')}</Text>
              </Pressable>
            </>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(17, 10, 27, 0.48)',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 16,
    paddingTop: 10,
    shadowColor: '#160A24',
    shadowOpacity: 0.22,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -8 },
    elevation: 20,
  },
  handle: {
    alignSelf: 'center',
    width: 42,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#E3DDEC',
    marginBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  title: {
    color: INK,
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F4F1F8',
  },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F8F6FC',
    borderRadius: 18,
    paddingVertical: 11,
    paddingHorizontal: 12,
    marginBottom: 14,
    overflow: 'hidden',
  },
  previewAccent: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
  },
  previewIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewText: {
    flex: 1,
    color: '#3D3550',
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '600',
  },
  group: {
    backgroundColor: '#FAF9FD',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#EFEAF6',
    paddingHorizontal: 6,
    marginBottom: 10,
  },
  dangerGroup: {
    backgroundColor: '#FFF7F6',
    borderColor: '#FBE3E0',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 10,
    paddingVertical: 12,
    borderRadius: 14,
  },
  actionRowPressed: {
    backgroundColor: '#F0EAF8',
  },
  actionRowDangerPressed: {
    backgroundColor: '#FDEBE8',
  },
  actionIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#ECE6F4',
  },
  actionCopy: {
    flex: 1,
    minWidth: 0,
  },
  actionLabel: {
    color: INK,
    fontSize: 15,
    fontWeight: '700',
  },
  actionDescription: {
    color: MUTED,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#E9E3F1',
    marginLeft: 60,
    marginRight: 10,
  },
  cancelBtn: {
    height: 50,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F4F1F8',
    marginTop: 2,
  },
  cancelBtnText: {
    color: '#4A4358',
    fontSize: 15,
    fontWeight: '800',
  },
  confirmBody: {
    paddingHorizontal: 2,
  },
  dangerIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF0EE',
    marginBottom: 12,
  },
  confirmTitle: {
    color: INK,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.2,
    marginBottom: 6,
  },
  confirmText: {
    color: MUTED,
    fontSize: 13.5,
    lineHeight: 20,
    marginBottom: 14,
  },
  errorText: {
    color: DANGER,
    fontSize: 12.5,
    fontWeight: '700',
    marginTop: -4,
    marginBottom: 10,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  confirmBtn: {
    flex: 1,
    height: 50,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  confirmCancel: {
    backgroundColor: '#F4F1F8',
  },
  confirmDelete: {
    backgroundColor: DANGER,
  },
  confirmCancelText: {
    color: '#4A4358',
    fontSize: 15,
    fontWeight: '800',
  },
  confirmDeleteText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
});
