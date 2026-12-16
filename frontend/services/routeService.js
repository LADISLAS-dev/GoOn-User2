import { getBusinessCoordinates, getDistanceKm } from '../utils/businessLocation';

const MODES = { driving: 'auto', bicycling: 'bicycle', walking: 'pedestrian', transit: 'multimodal' };
const ESTIMATE_SETTINGS = {
  driving: { factor: 1.2, speedKmh: 28 },
  bicycling: { factor: 1.15, speedKmh: 15 },
  walking: { factor: 1.05, speedKmh: 4.8 },
  transit: { factor: 1.2, speedKmh: 20, extraSeconds: 300 },
};
const DEMO_URL = 'https://valhalla1.openstreetmap.de';
let routeSharingAccepted = false;

export function hasRouteSharingConsent() {
  return routeSharingAccepted;
}

export function acceptRouteSharing() {
  routeSharingAccepted = true;
}

export function getRoutingServiceUrl() {
  const configuredUrl = process.env.EXPO_PUBLIC_VALHALLA_URL;
  const baseUrl = String(configuredUrl || ((typeof __DEV__ !== 'undefined' && __DEV__) ? DEMO_URL : '')).replace(/\/+$/, '');
  return /^https:\/\//i.test(baseUrl) ? baseUrl : null;
}

// Local fallback that never sends coordinates to a third party.
export function getEstimatedRoutePreview(origin, destination, mode) {
  const start = getBusinessCoordinates(origin);
  const end = getBusinessCoordinates(destination);
  const settings = ESTIMATE_SETTINGS[mode];
  if (!start || !end || !settings) throw Object.assign(new Error('Invalid route'), { code: 'INVALID_ROUTE' });
  const straightLineKm = getDistanceKm(start, end);
  if (!Number.isFinite(straightLineKm)) throw Object.assign(new Error('Invalid route'), { code: 'INVALID_ROUTE' });
  const distanceMeters = Math.max(0, Math.round(straightLineKm * settings.factor * 1000));
  const durationSeconds = Math.max(30, (distanceMeters / 1000 / settings.speedKmh) * 3600 + (settings.extraSeconds || 0));
  return {
    coordinates: [start, end],
    distanceMeters,
    durationSeconds,
    estimated: true,
    source: 'local',
  };
}

export async function getRoutePreview(origin, destination, mode, options = {}) {
  const start = getBusinessCoordinates(origin);
  const end = getBusinessCoordinates(destination);
  if (!start || !end || !MODES[mode]) throw Object.assign(new Error('Invalid route'), { code: 'INVALID_ROUTE' });
  const baseUrl = options.baseUrl === undefined ? getRoutingServiceUrl() : String(options.baseUrl || '').replace(/\/+$/, '');
  if (!baseUrl || !/^https:\/\//i.test(baseUrl)) throw Object.assign(new Error('Routing unavailable'), { code: 'ROUTING_UNAVAILABLE' });

  const request = {
    locations: [{ lat: start.latitude, lon: start.longitude }, { lat: end.latitude, lon: end.longitude }],
    costing: MODES[mode],
    format: 'osrm',
    shape_format: 'geojson',
    units: 'kilometers',
  };
  const controller = new AbortController();
  const abortRequest = () => controller.abort();
  if (options.signal?.aborted) abortRequest();
  else options.signal?.addEventListener('abort', abortRequest, { once: true });
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await (options.fetchImpl || fetch)(`${baseUrl}/route?json=${encodeURIComponent(JSON.stringify(request))}`, { signal: controller.signal });
    const result = await response.json().catch(() => null);
    if (result?.code === 'NoRoute') throw Object.assign(new Error('No route'), { code: 'NO_ROUTE' });
    if (result?.code === 'DistanceExceeded') throw Object.assign(new Error('Route too long'), { code: 'DISTANCE_EXCEEDED' });
    if (!response.ok || !result) throw Object.assign(new Error('Routing request failed'), { code: 'ROUTING_UNAVAILABLE' });
    if (!result.routes?.length) throw Object.assign(new Error('No route'), { code: 'NO_ROUTE' });
    const route = result.routes[0];
    const points = route.geometry?.type === 'LineString' && Array.isArray(route.geometry.coordinates)
      ? route.geometry.coordinates : [];
    if (points.length < 2 || points.length > 10000 || !Number.isFinite(route.distance) || route.distance < 0 || !Number.isFinite(route.duration) || route.duration < 0) {
      throw Object.assign(new Error('Invalid route response'), { code: 'ROUTING_UNAVAILABLE' });
    }
    const coordinates = points.map((point) => getBusinessCoordinates({ latitude: point?.[1], longitude: point?.[0] }));
    if (coordinates.some((point) => !point)) throw Object.assign(new Error('Invalid route response'), { code: 'ROUTING_UNAVAILABLE' });
    return {
      coordinates,
      distanceMeters: route.distance,
      durationSeconds: route.duration,
      estimated: false,
      source: 'valhalla',
    };
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abortRequest);
  }
}