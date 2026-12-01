export function isAdminGoOnAnnouncement(notification) {
  const type = String(notification?.type || notification?.metadata?.type || '').trim().toLowerCase();
  return type === 'announcement'
    || Boolean(notification?.campaignId || notification?.metadata?.campaignId);
}

export function getAdminNotificationMedia(notification) {
  const mediaUrl = String(
    notification?.mediaUrl
      || notification?.metadata?.mediaUrl
      || notification?.imageUrl
      || '',
  ).trim();
  const requestedType = String(
    notification?.mediaType
      || notification?.metadata?.mediaType
      || (notification?.imageUrl ? 'image' : 'none'),
  ).trim().toLowerCase();
  const mediaType = mediaUrl && ['image', 'video'].includes(requestedType) ? requestedType : 'none';
  return { mediaUrl, mediaType };
}