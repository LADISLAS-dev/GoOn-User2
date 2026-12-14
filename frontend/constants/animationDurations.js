import Constants from 'expo-constants';

export const APP_TRANSITION_DURATION_MS =
  Number(Constants.expoConfig?.extra?.gifSplashDurationMs) || 4500;