import { Platform } from 'react-native';
import * as Location from 'expo-location';

export function normalizeDiscoveryLocation(value) {
  if (!value || typeof value !== 'object' || typeof value.latitude !== 'number' || typeof value.longitude !== 'number'
    || !Number.isFinite(value.latitude) || Math.abs(value.latitude) > 90
    || !Number.isFinite(value.longitude) || Math.abs(value.longitude) > 180) return null;
  return {
    latitude: value.latitude,
    longitude: value.longitude,
    label: String(value.label || '').trim().slice(0, 500),
    city: String(value.city || '').trim().slice(0, 120),
    state: String(value.state || '').trim().slice(0, 120),
    country: String(value.country || '').trim().slice(0, 120),
    source: value.source === 'manual' ? 'manual' : 'gps',
  };
}

export async function geocodeNativeDiscoveryAddress(address) {
  if (typeof address !== 'string' || address.trim().length < 3 || address.trim().length > 240) throw new Error('LOCATION_INVALID');
  const points = await Location.geocodeAsync(address.trim());
  const results = await Promise.all(points.slice(0, 5).map(async (point) => {
    if (!normalizeDiscoveryLocation(point)) return null;
    const place = (await Location.reverseGeocodeAsync({ latitude: point.latitude, longitude: point.longitude }).catch(() => []))?.[0];
    const label = [place?.streetNumber, place?.street, place?.city, place?.region, place?.postalCode, place?.country].filter(Boolean).join(', ');
    return normalizeDiscoveryLocation({
      latitude: point.latitude,
      longitude: point.longitude,
      label: label || address.trim(),
      city: place?.city || place?.district || place?.subregion || '',
      state: place?.region || '',
      country: place?.country || '',
      source: 'manual',
    });
  }));
  return results.filter(Boolean);
}

export async function resolveDeviceDiscoveryLocation() {
  let coordinates;
  let place;
  if (Platform.OS === 'web') {
    if (typeof navigator === 'undefined' || !navigator.geolocation) throw new Error('LOCATION_UNAVAILABLE');
    coordinates = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
      reject,
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 0 },
    ));
  } else {
    const current = await Location.getForegroundPermissionsAsync();
    const permission = current.status === 'granted' || !current.canAskAgain ? current : await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') throw new Error('LOCATION_PERMISSION_DENIED');
    const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    coordinates = { latitude: position.coords.latitude, longitude: position.coords.longitude };
    place = (await Location.reverseGeocodeAsync(coordinates).catch(() => []))?.[0];
  }
  const location = normalizeDiscoveryLocation({
    ...coordinates,
    label: place?.city || place?.district || '',
    city: place?.city || place?.district || place?.subregion || '',
    state: place?.region || '',
    country: place?.country || '',
    source: 'gps',
  });
  if (!location) throw new Error('LOCATION_UNAVAILABLE');
  return location;
}