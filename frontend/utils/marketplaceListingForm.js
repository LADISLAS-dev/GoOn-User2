export function validateMarketplaceListingForm(form, isFrench) {
  const error = (fr, en) => ({ error: isFrench ? fr : en });
  if (!String(form.title || '').trim() || !String(form.category || '').trim()) {
    return error('Le titre et la catégorie sont obligatoires.', 'Title and category are required.');
  }
  if (!form.listingType) return error('Choisissez un type d’annonce.', 'Choose a listing type.');
  const currency = String(form.currency || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return error('Saisissez une devise à 3 lettres.', 'Enter a 3-letter currency code.');
  const price = String(form.price || '').trim();
  if (price && (!/^\d+(?:[.,]\d{1,2})?$/.test(price) || Number(price.replace(',', '.')) > 1000000000)) {
    return error('Saisissez un prix valide.', 'Enter a valid price.');
  }
  const latitude = String(form.latitude || '').trim();
  const longitude = String(form.longitude || '').trim();
  if (Boolean(latitude) !== Boolean(longitude)) return error('Renseignez les deux coordonnées.', 'Enter both coordinates.');
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (latitude && (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180)) {
    return error('Les coordonnées sont invalides.', 'The coordinates are invalid.');
  }
  const image = String(form.image || '').trim();
  const images = [...new Set([...(Array.isArray(form.images) ? form.images : []), image].filter(Boolean))];
  if (images.length > 10) return error('Ajoutez au maximum 10 photos.', 'Add up to 10 photos.');
  if (images.some((item) => typeof item !== 'string' || item.length > 2048 || !/^(https?:\/\/|\/uploads\/)/i.test(item))) {
    return error('Saisissez une adresse d’image valide.', 'Enter a valid image address.');
  }
  return {
    priceMinor: price ? Math.round(Number(price.replace(',', '.')) * 100) : null,
    currency,
    coordinates: latitude ? { latitude: lat, longitude: lon } : undefined,
    image,
    images,
  };
}

export function updateMarketplaceLocation(form, location) {
  return { ...form, location, latitude: '', longitude: '' };
}

export function formatMarketplaceLocation(place) {
  const street = [place?.streetNumber, place?.street].filter(Boolean).join(' ');
  return [...new Set([street || place?.name, place?.city || place?.subregion, place?.region, place?.postalCode, place?.country].map((part) => String(part || '').trim()).filter(Boolean))].join(', ');
}