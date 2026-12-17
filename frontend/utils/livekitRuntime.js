import Constants from 'expo-constants';
import { Platform } from 'react-native';

let cachedAvailability = null;

/**
 * LiveKit needs native WebRTC modules. Expo Go does not ship them, so calls
 * fall back to the web room there. Development and production builds include
 * the modules and use LiveKit.
 */
export function canUseLiveKit() {
  if (cachedAvailability !== null) return cachedAvailability;
  if (Platform.OS === 'web') {
    cachedAvailability = false;
    return cachedAvailability;
  }
  const executionEnvironment = Constants.executionEnvironment || '';
  const appOwnership = Constants.appOwnership || '';
  if (executionEnvironment === 'storeClient' || appOwnership === 'expo') {
    cachedAvailability = false;
    return cachedAvailability;
  }
  try {
    require('@livekit/react-native');
    cachedAvailability = true;
  } catch (_) {
    cachedAvailability = false;
  }
  return cachedAvailability;
}

export function resetLiveKitRuntimeCacheForTests() {
  cachedAvailability = null;
}
