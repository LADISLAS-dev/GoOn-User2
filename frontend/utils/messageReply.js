// Helpers for quoted replies in the chat screens.

export function buildReplySnapshot(message, senderName = '') {
  if (!message?._id) return null;
  return {
    messageId: String(message._id),
    senderName: String(senderName || message.senderName || '').slice(0, 80),
    text: String(message.text || '').slice(0, 280),
    callUrl: message.callUrl || null,
    callType: message.callType || null,
    attachmentName: message.attachmentName || null,
    attachmentMime: message.attachmentMime || null,
  };
}

export function resolveReplyKind(replyTo) {
  if (!replyTo) return 'text';
  if (String(replyTo.text || '').trim()) return 'text';
  if (replyTo.callUrl) return replyTo.callType === 'audio' ? 'audio' : 'video';
  if (String(replyTo.attachmentMime || '').startsWith('image/')) return 'image';
  if (replyTo.attachmentName || replyTo.attachmentMime) return 'file';
  return 'text';
}

export function resolveReplyPreview(replyTo, t) {
  if (!replyTo) return '';
  const text = String(replyTo.text || '').trim();
  if (text) return text;
  if (replyTo.callUrl) {
    return t(replyTo.callType === 'audio' ? 'audioCallTitle' : 'videoCallTitle');
  }
  const attachmentName = String(replyTo.attachmentName || '').trim();
  if (attachmentName || replyTo.attachmentMime) {
    const isImage = String(replyTo.attachmentMime || '').startsWith('image/');
    return attachmentName || t(isImage ? 'photo' : 'document');
  }
  return t('repliedMessageUnavailable', 'Message unavailable');
}
