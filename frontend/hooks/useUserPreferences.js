import { useEffect, useState } from 'react';
import { useUser } from '../context/UserContext';
import { getGrowthOnboarding } from '../services/api';
import { orderedCategoryIds } from '../utils/userPreferences';

// Small shared cache: the home screen and the "For you" rail load the choices once.
let cachedIds = [];
let cacheLoaded = false;
let inFlight = null;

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

/** Reloads the choices, for example after the user changes them. */
export function refreshUserPreferences() {
  cachedIds = [];
  cacheLoaded = false;
  inFlight = null;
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

export function resetUserPreferencesCache() {
  cachedIds = [];
  cacheLoaded = false;
  inFlight = null;
}
