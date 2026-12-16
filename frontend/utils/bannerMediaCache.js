import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { API_URL } from '../env';
import { resolveAvatarUri } from './profileUtils';

// Keeps the banner list and its media on the phone.
// When the network or the database fails, the home screen still shows the posters.

const LIST_KEY = '@goon:banner-list-cache:v1';
const MEDIA_KEY = '@goon:banner-media-cache:v1';
// Document directory survives app restarts; cacheDirectory can be cleared by the system.
const MEDIA_ROOT = FileSystem.documentDirectory || FileSystem.cacheDirectory || '';
const MEDIA_DIR = `${MEDIA_ROOT}banner-media/`;
/** First frame of a Cloudinary video, used as a still poster. */
export function videoPosterUrl(mediaUrl) {
  const url = String(mediaUrl || '').trim();
  if (!/res\.cloudinary\.com\/.*\/video\/upload\//i.test(url)) return '';
  return url.replace('/video/upload/', '/video/upload/so_0/').replace(/\.(mp4|mov|webm|m4v)$/i, '.jpg');
}

const MAX_MEDIA = 24;
const MAX_VIDEO_BYTES = 12 * 1024 * 1024;

let mediaMap = null;
let mediaMapLoading = null;
const listeners = new Set();

function notify() {
  listeners.forEach((listener) => {
    try { listener(); } catch (_) {}
  });
}

export function subscribeBannerMedia(listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function fileExtension(url, mediaType) {
  const fromUrl = String(url || '').split('?')[0].match(/\.([a-z0-9]{2,4})$/i)?.[1]?.toLowerCase();
  if (fromUrl) return fromUrl;
  return mediaType === 'video' ? 'mp4' : 'jpg';
}

function fileKey(url) {
  let hash = 0;
  for (let index = 0; index < url.length; index += 1) {
    hash = (hash * 31 + url.charCodeAt(index)) % 2147483647;
  }
  return `banner-${Math.abs(hash)}`;
}

export async function loadBannerMediaMap() {
  if (mediaMap) return mediaMap;
  if (mediaMapLoading) return mediaMapLoading;
  mediaMapLoading = AsyncStorage.getItem(MEDIA_KEY)
    .then(async (raw) => {
      const stored = raw ? (JSON.parse(raw) || {}) : {};
      // Drop files the system removed or that came out empty.
      const alive = {};
      await Promise.all(Object.entries(stored).map(async ([url, path]) => {
        try {
          const info = await FileSystem.getInfoAsync(path);
          const size = Number(info.size || 0);
          const heavyVideo = /\.(mp4|mov|m4v)$/i.test(path) && size > MAX_VIDEO_BYTES;
          if (info.exists && size > 0 && !heavyVideo) alive[url] = path;
          else if (info.exists) await FileSystem.deleteAsync(path, { idempotent: true });
        } catch (_) {}
      }));
      mediaMap = alive;
      return mediaMap;
    })
    .catch(() => {
      mediaMap = {};
      return mediaMap;
    })
    .finally(() => {
      mediaMapLoading = null;
      notify();
    });
  return mediaMapLoading;
}

/** Local file of a banner media, or '' when it is not downloaded yet. */
export function getCachedBannerMediaUri(url) {
  const key = String(url || '').trim();
  if (!key || !mediaMap) return '';
  return String(mediaMap[key] || '');
}

export async function saveBannerListCache(banners) {
  try {
    await AsyncStorage.setItem(LIST_KEY, JSON.stringify({
      savedAt: Date.now(),
      banners: Array.isArray(banners) ? banners : [],
    }));
  } catch (_) {}
}

export async function readBannerListCache() {
  try {
    const raw = await AsyncStorage.getItem(LIST_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    const banners = Array.isArray(parsed?.banners) ? parsed.banners : [];
    return banners;
  } catch (_) {
    return [];
  }
}

/** Downloads the poster or the video once, so it plays again with no network. */
export async function downloadBannerMedia(banners) {
  if (!MEDIA_ROOT) return;
  const map = await loadBannerMediaMap();
  const list = (Array.isArray(banners) ? banners : []).slice(0, MAX_MEDIA);

  try {
    const dirInfo = await FileSystem.getInfoAsync(MEDIA_DIR);
    if (!dirInfo.exists) await FileSystem.makeDirectoryAsync(MEDIA_DIR, { intermediates: true });
  } catch (_) {
    return;
  }

  const persistMap = async () => {
    try { await AsyncStorage.setItem(MEDIA_KEY, JSON.stringify(map)); } catch (_) {}
    notify();
  };

  for (const banner of list) {
    const rawUrl = String(banner?.mediaUrl || '').trim();
    if (!rawUrl) continue;
    const posterUrl = banner?.mediaType === 'video' ? videoPosterUrl(rawUrl) : '';
    const mediaItems = [
      ...(posterUrl ? [{ key: posterUrl, mediaType: 'image' }] : []),
      { key: rawUrl, mediaType: banner?.mediaType },
    ];

    for (const media of mediaItems) {
      if (map[media.key]) continue;
      const sourceUrl = resolveAvatarUri(media.key, API_URL);
      if (!/^https?:\/\//i.test(sourceUrl)) continue;
      const target = `${MEDIA_DIR}${fileKey(media.key)}.${fileExtension(media.key, media.mediaType)}`;
      try {
        const info = await FileSystem.getInfoAsync(target);
        if (!info.exists || Number(info.size || 0) <= 0) {
          if (info.exists) await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
          await FileSystem.downloadAsync(sourceUrl, target);
        }
        const saved = await FileSystem.getInfoAsync(target);
        const size = Number(saved?.size || 0);
        const tooBigVideo = media.mediaType === 'video' && size > MAX_VIDEO_BYTES;
        if (!saved?.exists || size <= 0 || tooBigVideo) {
          await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
          continue;
        }
        map[media.key] = target;
        // Save each file at once so a later close does not lose the downloaded banners.
        await persistMap();
      } catch (_) {}
    }
  }
}
