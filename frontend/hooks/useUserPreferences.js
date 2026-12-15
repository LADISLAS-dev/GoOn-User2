import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useUser } from '../context/UserContext';
import { getGrowthOnboarding, updateGrowthOnboarding } from '../services/api';
import { orderedCategoryIds } from '../utils/userPreferences';

// Small shared cache: the home screen and the "For you" rail load the choices once.
let cachedIds = [];
let cacheLoaded = false;
let inFlight = null;

// Categories the user hides from the home screen. Saved on the device and on the account when signed in.
// The cache belongs to one owner (account id, or "guest"): another account never reads it.
const HIDDEN_CATEGORIES_KEY = '@goon:hidden-home-categories';
let cachedHiddenIds = [];
let hiddenCacheOwner = '';
let hiddenCacheLoaded = false;
let hiddenInFlight = null;
let hiddenInFlightOwner = '';
let hiddenRequestedOwner = '';

const normalizeIds = (value) => [...new Set(
  (Array.isArray(value) ? value : []).map((item) => String(item ?? '').trim()).filter(Boolean),
)];

const hiddenStorageKey = (owner) => `${HIDDEN_CATEGORIES_KEY}:${owner}`;

function fetchPreferences() {
  if (inFlight) return inFlight;
  inFlight = getGrowthOnboarding()
    .then((data) => {
      cachedIds = orderedCategoryIds({
        favoriteCategories: data?.favoriteCategories,
        interests: data?.interests,
      });
      cacheLoaded = true;
      return cachedIds;
    })
    .catch(() => cachedIds)
    .finally(() => { inFlight = null; });
  return inFlight;
}

async function fetchHiddenPreferences(owner, canUseServer) {
  if (hiddenInFlight && hiddenInFlightOwner === owner) return hiddenInFlight;
  hiddenInFlightOwner = owner;
  hiddenInFlight = (async () => {
    let stored = [];
    try {
      const raw = await AsyncStorage.getItem(hiddenStorageKey(owner));
      stored = normalizeIds(JSON.parse(raw || '[]'));
    } catch (_) {
      stored = [];
    }
    let server = null;
    if (canUseServer) {
      try {
        const data = await getGrowthOnboarding();
        // An old server has no hidden list: keep the local choice.
        if (Array.isArray(data?.hiddenCategories)) server = normalizeIds(data.hiddenCategories);
      } catch (_) {
        server = null;
      }
    }
    const next = server !== null ? server : stored;
    AsyncStorage.setItem(hiddenStorageKey(owner), JSON.stringify(next)).catch(() => {});
    // A slow answer for a previous account must not overwrite the current one.
    if (hiddenRequestedOwner === owner) {
      cachedHiddenIds = next;
      hiddenCacheOwner = owner;
      hiddenCacheLoaded = true;
    }
    return next;
  })().finally(() => {
    if (hiddenInFlightOwner === owner) {
      hiddenInFlight = null;
      hiddenInFlightOwner = '';
    }
  });
  return hiddenInFlight;
}

/** Reloads the choices, for example after the user changes them. */
export function refreshUserPreferences() {
  cachedIds = [];
  cacheLoaded = false;
  inFlight = null;
  hiddenCacheLoaded = false;
  hiddenInFlight = null;
  hiddenInFlightOwner = '';
  return fetchPreferences();
}

export function useUserPreferences() {
  const { isAuthenticated, isGuest } = useUser();
  const [ids, setIds] = useState(cachedIds);

  useEffect(() => {
    let active = true;
    if (!isAuthenticated || isGuest) {
      // Sign-out clears the cache: the next account loads its own choices.
      cachedIds = [];
      cacheLoaded = false;
      setIds([]);
      return () => { active = false; };
    }
    setIds(cachedIds);
    if (!cacheLoaded) {
      fetchPreferences().then((next) => {
        if (active) setIds(next);
      });
    }
    return () => { active = false; };
  }, [isAuthenticated, isGuest]);

  return ids;
}

/** Hidden home categories, with a setter that saves the choice. */
export function useHiddenCategories() {
  const { user, isAuthenticated, isGuest } = useUser();
  const canUseServer = Boolean(isAuthenticated && !isGuest);
  const owner = canUseServer ? String(user?._id || 'account') : 'guest';
  const [hiddenIds, setHiddenIds] = useState(() => (hiddenCacheOwner === owner ? cachedHiddenIds : []));

  useEffect(() => {
    let active = true;
    hiddenRequestedOwner = owner;
    if (hiddenCacheOwner === owner && hiddenCacheLoaded) {
      setHiddenIds(cachedHiddenIds);
      return () => { active = false; };
    }
    // Never show the previous account's choice while the new one loads.
    if (hiddenCacheOwner !== owner) setHiddenIds([]);
    fetchHiddenPreferences(owner, canUseServer).then((next) => {
      if (active && hiddenRequestedOwner === owner) setHiddenIds(next);
    });
    return () => { active = false; };
  }, [owner, canUseServer]);

  const updateHiddenIds = useCallback(async (next) => {
    const clean = normalizeIds(next);
    cachedHiddenIds = clean;
    hiddenCacheOwner = owner;
    hiddenCacheLoaded = true;
    setHiddenIds(clean);
    AsyncStorage.setItem(hiddenStorageKey(owner), JSON.stringify(clean)).catch(() => {});
    if (canUseServer) {
      updateGrowthOnboarding({ hiddenCategories: clean }).catch(() => {});
    }
    return clean;
  }, [owner, canUseServer]);

  return { hiddenIds, updateHiddenIds };
}

export function resetUserPreferencesCache() {
  cachedIds = [];
  cacheLoaded = false;
  inFlight = null;
  cachedHiddenIds = [];
  hiddenCacheOwner = '';
  hiddenCacheLoaded = false;
  hiddenInFlight = null;
  hiddenInFlightOwner = '';
  hiddenRequestedOwner = '';
}
