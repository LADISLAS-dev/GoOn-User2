export function getBusinessCoordinates(company) {
  const latitude = company?.latitude;
  const longitude = company?.longitude;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
    || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

export function getDistanceKm(from, to) {
  const start = getBusinessCoordinates(from);
  const end = getBusinessCoordinates(to);
  if (!start || !end) return null;
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(end.latitude - start.latitude);
  const longitudeDelta = radians(end.longitude - start.longitude);
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(start.latitude)) * Math.cos(radians(end.latitude)) * Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

export function shouldUpdateViewerPosition(previous, next) {
  if (!getBusinessCoordinates(next) || (Number.isFinite(next?.accuracy) && next.accuracy > 150)) return false;
  const distance = getDistanceKm(previous, next);
  return distance === null || distance >= 0.1;
}

export function getBusinessMapRegion(businessCoordinates, viewerCoordinates) {
  const business = getBusinessCoordinates(businessCoordinates);
  const viewer = getBusinessCoordinates(viewerCoordinates);

  if (business && viewer) {
    const latitudeSpan = Math.max(Math.abs(viewer.latitude - business.latitude) * 1.5, 0.012);
    const longitudeSpan = Math.max(Math.abs(viewer.longitude - business.longitude) * 1.5, 0.012);
    return {
      latitude: (business.latitude + viewer.latitude) / 2,
      longitude: (business.longitude + viewer.longitude) / 2,
      latitudeDelta: latitudeSpan,
      longitudeDelta: longitudeSpan,
    };
  }

  if (business) return { ...business, latitudeDelta: 0.012, longitudeDelta: 0.012 };
  if (viewer) return { ...viewer, latitudeDelta: 0.08, longitudeDelta: 0.08 };
  return { latitude: 0, longitude: 0, latitudeDelta: 120, longitudeDelta: 180 };
}

export function getBusinessMapsUrl(company, platform) {
  const coordinates = getBusinessCoordinates(company);
  const address = String(company?.location || '').trim();
  const query = coordinates ? `${coordinates.latitude},${coordinates.longitude}` : address;
  if (!query) return null;
  return platform === 'ios'
    ? `https://maps.apple.com/?q=${encodeURIComponent(query)}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function getBusinessDirectionsUrl(company, mode) {
  const coordinates = getBusinessCoordinates(company);
  const supportedModes = ['driving', 'bicycling', 'walking', 'transit'];
  if (!coordinates || !supportedModes.includes(mode)) return null;
  const destination = `${coordinates.latitude},${coordinates.longitude}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=${mode}`;
}