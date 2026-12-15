import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import api, { getNearbyBusinessGeofenceRegions } from './api';

const TASK_NAME = 'goon-nearby-business-geofencing';

if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(TASK_NAME)) {
  TaskManager.defineTask(TASK_NAME, async ({ data, error }) => {
    if (error || !data || data.eventType !== Location.GeofencingEventType.Enter) return;
    const region = data.region;
    if (!Number.isFinite(region?.latitude) || !Number.isFinite(region?.longitude)) return;

    try {
      await api.post('/recommendations/nearby-check', {
        latitude: region.latitude,
        longitude: region.longitude,
        businessId: String(region.identifier || ''),
      });
    } catch (requestError) {
      console.warn('background geofence notification failed:', requestError?.message || requestError);
    }
  });
}

export async function syncNearbyBusinessGeofences() {
  // Simulators do not support background geofencing and can crash SpringBoard.
  if (Platform.OS === 'web' || !Device.isDevice || !(await TaskManager.isAvailableAsync().catch(() => false))) return false;

  const [foregroundPermission, backgroundPermission] = await Promise.all([
    Location.getForegroundPermissionsAsync(),
    Location.getBackgroundPermissionsAsync(),
  ]);
  if (foregroundPermission.status !== 'granted' || backgroundPermission.status !== 'granted') return false;

  const regions = await getNearbyBusinessGeofenceRegions();
  if (!regions.length) {
    if (await Location.hasStartedGeofencingAsync(TASK_NAME).catch(() => false)) {
      await Location.stopGeofencingAsync(TASK_NAME);
    }
    return true;
  }

  await Location.startGeofencingAsync(TASK_NAME, regions);
  return true;
}

export async function stopNearbyBusinessGeofences() {
  if (Platform.OS === 'web' || !(await TaskManager.isAvailableAsync().catch(() => false))) return false;
  if (await Location.hasStartedGeofencingAsync(TASK_NAME).catch(() => false)) {
    await Location.stopGeofencingAsync(TASK_NAME);
  }
  return true;
}