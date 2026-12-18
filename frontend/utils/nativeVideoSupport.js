import { Platform } from 'react-native';
import Constants from 'expo-constants';

/**
 * Expo Go 54 on iOS can crash inside the native VideoView deallocator
 * (AVPlayerViewController / AVTransitionController). Real builds, including
 * the iOS Simulator build, keep the native player; Expo Go and the web use
 * the WebView player instead.
 */
export function shouldUseNativeVideo() {
  if (Platform.OS === 'web') return false;
  if (Platform.OS !== 'ios') return true;
  const isExpoGo = Constants.appOwnership === 'expo' || Constants.executionEnvironment === 'storeClient';
  return !isExpoGo;
}
