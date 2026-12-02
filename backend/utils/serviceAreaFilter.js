const EARTH_RADIUS_KM = 6371;
const MAX_SERVICE_RADIUS_KM = 500;

function exactText(value) {
  return new RegExp(`^${String(value).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
}

function buildServiceAreaFilter({ latitude, longitude, city = '', state = '', country = '' } = {}) {
  if (typeof latitude !== 'number' || typeof longitude !== 'number'
    || !Number.isFinite(latitude) || Math.abs(latitude) > 90
    || !Number.isFinite(longitude) || Math.abs(longitude) > 180) return null;
  const latitudeRadians = latitude * Math.PI / 180;
  const companyLatitude = { $degreesToRadians: { $ifNull: ['$latitude', 0] } };
  const longitudeDelta = { $degreesToRadians: { $subtract: [{ $ifNull: ['$longitude', 0] }, longitude] } };
  const sphericalCosine = {
    $add: [
      { $multiply: [Math.sin(latitudeRadians), { $sin: companyLatitude }] },
      { $multiply: [Math.cos(latitudeRadians), { $cos: companyLatitude }, { $cos: longitudeDelta }] },
    ],
  };
  const serviceRadius = {
    $ifNull: ['$serviceArea.radiusKm', {
      $cond: [{ $or: [
        { $eq: ['$businessTypeId', '2'] },
        { $eq: ['$categoryId', '2'] },
        { $in: ['2', { $ifNull: ['$categoryIds', []] }] },
      ] }, 20, 10],
    }],
  };
  const clauses = [
    { 'serviceArea.visibilityType': 'global' },
    { $and: [
      { $or: [{ 'serviceArea.visibilityType': 'local' }, { 'serviceArea.visibilityType': { $exists: false } }] },
      { locationPoint: { $geoWithin: { $centerSphere: [[longitude, latitude], MAX_SERVICE_RADIUS_KM / EARTH_RADIUS_KM] } } },
      { $expr: { $lte: [
        { $multiply: [EARTH_RADIUS_KM, { $acos: { $max: [-1, { $min: [1, sphericalCosine] }] } }] },
        serviceRadius,
      ] } },
    ] },
  ];
  const countryFilter = String(country).trim() ? { country: exactText(country) } : {};
  if (String(city).trim()) {
    clauses.push(
      { 'serviceArea.visibilityType': 'city', city: exactText(city), ...countryFilter },
      { 'serviceArea.visibilityType': 'multi_city', 'serviceArea.cities': exactText(city), ...countryFilter },
    );
  }
  if (String(state).trim()) clauses.push({ 'serviceArea.visibilityType': 'state', state: exactText(state), ...countryFilter });
  if (String(country).trim()) clauses.push({ 'serviceArea.visibilityType': 'national', ...countryFilter });
  return { $or: clauses };
}

module.exports = { buildServiceAreaFilter };