import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizeDiscoveryLocation } from '../utils/discoveryLocation';

const STORAGE_KEY = '@goon:discovery-location:v1';
const DiscoveryLocationContext = createContext({ location: null, ready: false, selectLocation: async () => {}, clearLocation: async () => {} });

export function DiscoveryLocationProvider({ children }) {
  const [location, setLocation] = useState(null);
  const [ready, setReady] = useState(false);
  const revision = useRef(0);

  useEffect(() => {
    let active = true;
    const initialRevision = revision.current;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (!active || revision.current !== initialRevision || !stored) return;
        const parsed = normalizeDiscoveryLocation(JSON.parse(stored));
        if (parsed?.source === 'manual') setLocation(parsed);
      })
      .catch(() => {})
      .finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, []);

  const selectLocation = useCallback(async (value) => {
    const next = normalizeDiscoveryLocation(value);
    if (!next) throw new Error('LOCATION_INVALID');
    if (next.source === 'manual') await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else await AsyncStorage.removeItem(STORAGE_KEY);
    revision.current += 1;
    setLocation(next);
    setReady(true);
  }, []);

  const clearLocation = useCallback(async () => {
    await AsyncStorage.removeItem(STORAGE_KEY);
    revision.current += 1;
    setLocation(null);
    setReady(true);
  }, []);

  const value = useMemo(() => ({ location, ready, selectLocation, clearLocation }), [location, ready, selectLocation, clearLocation]);
  return <DiscoveryLocationContext.Provider value={value}>{children}</DiscoveryLocationContext.Provider>;
}

export const useDiscoveryLocation = () => useContext(DiscoveryLocationContext);