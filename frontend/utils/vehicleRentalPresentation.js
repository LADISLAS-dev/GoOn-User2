export const VEHICLE_RENTAL_IMAGES = [
  'https://images.unsplash.com/photo-1492144534655-ae79c964c9d7?auto=format&fit=crop&w=1200&q=85',
  'https://images.unsplash.com/photo-1503376780353-7e6692767b70?auto=format&fit=crop&w=1200&q=85',
  'https://images.unsplash.com/photo-1502161254066-6c74afbf07aa?auto=format&fit=crop&w=1200&q=85',
];

export const MOTORCYCLE_RENTAL_IMAGES = [
  'https://images.unsplash.com/photo-1558981806-ec527fa84c39?auto=format&fit=crop&w=1200&q=85',
  'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?auto=format&fit=crop&w=1200&q=85',
  'https://images.unsplash.com/photo-1558981806-ec527fa84c39?auto=format&fit=crop&w=1200&q=82',
];

export const UTILITY_RENTAL_IMAGES = [
  'https://images.unsplash.com/photo-1601584115197-04ecc0da31d7?auto=format&fit=crop&w=1200&q=85',
  'https://images.unsplash.com/photo-1519003722824-194d4455a60c?auto=format&fit=crop&w=1200&q=85',
  'https://images.unsplash.com/photo-1570125909232-eb263c188f7e?auto=format&fit=crop&w=1200&q=85',
];

export function isVehicleRentalCompany(company, services = [], businessTypeLabel = '') {
  const rentalBusinessText = `${company?.name || ''} ${company?.description || ''} ${businessTypeLabel || ''} ${services.map((service) => service?.name || '').join(' ')}`;
  const hasVehicleContext = /\b(car|cars|vehicle|vehicles|auto|automobile|voiture|voitures|véhicule|véhicules|suv|sedan|truck|van|camion|motorcycle|moto|scooter)\b/i.test(rentalBusinessText);
  const hasRentalIntent = /\b(rent|rental|rentals|hire|leasing|lease|location|location de|louer|loueur)\b/i.test(rentalBusinessText);
  const hasVehicleSpecifications = services.some((service) => service?.brand || service?.vehicleType || service?.fuelType || service?.transmission);
  return hasVehicleSpecifications || (hasVehicleContext && hasRentalIntent);
}

export function getVehicleRentalKind(company, services = []) {
  const context = `${company?.name || ''} ${company?.description || ''} ${services.map((service) => `${service?.name || ''} ${service?.category || ''} ${service?.vehicleType || ''}`).join(' ')}`.toLowerCase();
  if (/motorcycle|motorbike|scooter|moto|motocyclette/.test(context)) return 'motorcycle';
  if (/truck|van|camion|utilitaire|fourgon/.test(context)) return 'utility';
  return 'car';
}

export function getVehicleRentalVocabulary(kind, isFrench = false) {
  if (isFrench) {
    return kind === 'motorcycle'
      ? { singular: 'moto', plural: 'motos', find: 'Trouvez la moto idéale', search: 'Rechercher une moto', featured: 'Motos en vedette', explore: 'Explorer les motos' }
      : kind === 'utility'
        ? { singular: 'utilitaire', plural: 'utilitaires', find: 'Trouvez le bon utilitaire', search: 'Rechercher un utilitaire', featured: 'Utilitaires en vedette', explore: 'Explorer les utilitaires' }
        : { singular: 'voiture', plural: 'voitures', find: 'Trouvez la voiture idéale', search: 'Rechercher une voiture', featured: 'Voitures en vedette', explore: 'Explorer les voitures' };
  }
  return kind === 'motorcycle'
    ? { singular: 'motorcycle', plural: 'motorcycles', find: 'Find your next motorcycle', search: 'Search motorcycles, brands, models', featured: 'Featured motorcycles', explore: 'Explore motorcycles' }
    : kind === 'utility'
      ? { singular: 'utility vehicle', plural: 'utility vehicles', find: 'Find the right utility vehicle', search: 'Search vans, trucks, models', featured: 'Featured utility vehicles', explore: 'Explore utility vehicles' }
      : { singular: 'car', plural: 'cars', find: 'Find your perfect car', search: 'Search cars, brands, models', featured: 'Featured cars', explore: 'Explore cars' };
}

export function getVehicleRentalImageSet(kind) {
  if (kind === 'motorcycle') return MOTORCYCLE_RENTAL_IMAGES;
  if (kind === 'utility') return UTILITY_RENTAL_IMAGES;
  return VEHICLE_RENTAL_IMAGES;
}

export function getVehicleRentalCardImage(service, index, kind) {
  const imageSet = getVehicleRentalImageSet(kind);
  const fallbackImage = imageSet[Math.max(0, index) % imageSet.length];
  const storedImages = [...(Array.isArray(service?.images) ? service.images : []), service?.image]
    .map((image) => String(image || '').trim())
    .filter(Boolean);
  return service?.imageSource === 'owner' ? storedImages[0] || fallbackImage : fallbackImage;
}

// Build one clean title: "Honda Civic" + "Honda" must not read "Honda Civic Honda".
export function getVehicleRentalDisplayName(service) {
  const words = [service?.brand, service?.name]
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .join(' ')
    .split(/\s+/)
    .filter(Boolean);
  const seen = new Set();
  const unique = words.filter((word) => {
    const key = word.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const title = unique.join(' ').trim();
  return title || String(service?.name || '').trim();
}

export const VEHICLE_RENTAL_PRICE_UNITS = ['day', 'week', 'month'];

export function getVehicleRentalPriceUnit(service) {
  const unit = String(service?.priceUnit || '').toLowerCase();
  return VEHICLE_RENTAL_PRICE_UNITS.includes(unit) ? unit : 'day';
}

export function getVehicleRentalPriceUnitLabel(service, isFrench = false) {
  const unit = getVehicleRentalPriceUnit(service);
  if (unit === 'week') return isFrench ? '/ semaine' : '/ week';
  if (unit === 'month') return isFrench ? '/ mois' : '/ month';
  return isFrench ? '/ jour' : '/ day';
}

// Number of billable periods for a rental of N days.
export function getVehicleRentalBillingUnits(service, days) {
  const count = Math.max(1, Number(days) || 1);
  const unit = getVehicleRentalPriceUnit(service);
  if (unit === 'week') return Math.ceil(count / 7);
  if (unit === 'month') return Math.ceil(count / 30);
  return count;
}

export function formatVehicleRentalPrice(service, isFrench = false) {
  const price = Number(service?.price);
  if (!Number.isFinite(price) || price <= 0) return isFrench ? 'Sur demande' : 'Price on request';
  return isFrench ? `${price.toLocaleString('fr-FR')} $` : `$${price.toFixed(2)}`;
}