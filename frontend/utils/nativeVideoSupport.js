import { Platform } from 'react-native';
import * as Device from 'expo-device';
import Constants from 'expo-constants';

/**
 * Expo Go 54 on iOS can crash inside the native VideoView deallocator
 * (AVPlayerViewController / AVTransitionController). Real builds keep the
 * native player; Expo Go and the iOS simulator use a static poster instead.
 */
export function shouldUseNativeVideo() {
  if (Platform.OS === 'web') return false;
  if (Platform.OS !== 'ios') return true;
  if (Device.isDevice === false) return false;
  const isExpoGo = Constants.appOwnership === 'expo' || Constants.executionEnvironment === 'storeClient';
  return !isExpoGo;
}
