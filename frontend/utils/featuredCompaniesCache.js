import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { API_URL } from '../env';
import { resolveAvatarUri } from './profileUtils';

// Keeps the logos of featured companies on the phone.
// The circles and their logos still show when the backend is asleep.

const LOGO_KEY = '@goon:featured-logo-cache:v1';
const LOGO_ROOT = FileSystem.documentDirectory || FileSystem.cacheDirectory || '';
const LOGO_DIR = `${LOGO_ROOT}featured-logos/`;
const MAX_LOGOS = 40;

let logoMap = null;
let logoMapLoading = null;
const listeners = new Set();

function notify() {
  listeners.forEach((listener) => {
    try { listener(); } catch (_) {}
  });
}

export function subscribeFeaturedLogoCache(listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function logoHash(url) {
  let hash = 0;
  for (let index = 0; index < url.length; index += 1) {
    hash = (hash * 31 + url.charCodeAt(index)) % 2147483647;
  }
  return Math.abs(hash);
}

function logoExtension(url) {
  const match = String(url || '').split('?')[0].match(/\.([a-z0-9]{2,4})$/i);
  return match ? match[1].toLowerCase() : 'jpg';
}

export async function loadFeaturedLogoCache() {
  if (logoMap) return logoMap;
  if (logoMapLoading) return logoMapLoading;
  logoMapLoading = AsyncStorage.getItem(LOGO_KEY)
    .then(async (raw) => {
      const stored = raw ? (JSON.parse(raw) || {}) : {};
      const alive = {};
      await Promise.all(Object.entries(stored).map(async ([url, path]) => {
        try {
          const info = await FileSystem.getInfoAsync(path);
          if (info.exists && Number(info.size || 0) > 0) alive[url] = path;
          else if (info.exists) await FileSystem.deleteAsync(path, { idempotent: true }).catch(() => {});
        } catch (_) {}
      }));
      logoMap = alive;
      return logoMap;
    })
    .catch(() => {
      logoMap = {};
      return logoMap;
    })
    .finally(() => {
      logoMapLoading = null;
      notify();
    });
  return logoMapLoading;
}

/** Local file of a featured company logo, or '' when it is not downloaded yet. */
export function getCachedFeaturedLogoUri(url) {
  const key = String(url || '').trim();
  if (!key || !logoMap) return '';
  return String(logoMap[key] || '');
}

/** Downloads featured logos once, so the circles still show them offline. */
export async function downloadFeaturedCompanyLogos(companies) {
  if (!LOGO_ROOT) return;
  const map = await loadFeaturedLogoCache();
  const seen = new Set();
  const targets = [];
  for (const company of Array.isArray(companies) ? companies : []) {
    const key = String(company?.logo || '').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const sourceUrl = resolveAvatarUri(key, API_URL);
    if (!/^https?:\/\//i.test(sourceUrl)) continue;
    targets.push({ key, sourceUrl });
    if (targets.length >= MAX_LOGOS) break;
  }
  if (!targets.length) return;

  try {
    const dirInfo = await FileSystem.getInfoAsync(LOGO_DIR);
    if (!dirInfo.exists) await FileSystem.makeDirectoryAsync(LOGO_DIR, { intermediates: true });
  } catch (_) {
    return;
  }

  const persist = async () => {
    try { await AsyncStorage.setItem(LOGO_KEY, JSON.stringify(map)); } catch (_) {}
    notify();
  };

  for (const entry of targets) {
    if (map[entry.key]) {
      const known = await FileSystem.getInfoAsync(map[entry.key]).catch(() => null);
      if (known?.exists && Number(known.size || 0) > 0) continue;
      delete map[entry.key];
    }
    const target = `${LOGO_DIR}logo-${logoHash(entry.key)}.${logoExtension(entry.sourceUrl)}`;
    try {
      const info = await FileSystem.getInfoAsync(target);
      if (!info.exists || Number(info.size || 0) <= 0) {
        if (info.exists) await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
        await FileSystem.downloadAsync(entry.sourceUrl, target);
      }
      const saved = await FileSystem.getInfoAsync(target);
      if (!saved?.exists || Number(saved.size || 0) <= 0) {
        await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
        continue;
      }
      map[entry.key] = target;
      // Save each logo at once so a later close does not lose the downloaded ones.
      await persist();
    } catch (_) {}
  }
}
