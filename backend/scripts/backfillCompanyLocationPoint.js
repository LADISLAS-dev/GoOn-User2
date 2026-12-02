require('dotenv').config();

const mongoose = require('mongoose');
const Company = require('../models/company');

const BATCH_SIZE = 500;

function isValidCoordinates(latitude, longitude) {
  return Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
    && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
}

async function backfillCompanyLocationPoints() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');
  await mongoose.connect(process.env.MONGODB_URI);

  const cursor = Company.collection.find({
    latitude: { $type: 'number' },
    longitude: { $type: 'number' },
    $or: [
      { locationPoint: { $exists: false } },
      { locationPoint: null },
    ],
  }, {
    projection: { _id: 1, latitude: 1, longitude: 1 },
    batchSize: BATCH_SIZE,
  });

  let scanned = 0;
  let updated = 0;
  let invalid = 0;
  let operations = [];

  async function flush() {
    if (!operations.length) return;
    const result = await Company.collection.bulkWrite(operations, { ordered: false });
    updated += result.modifiedCount || 0;
    operations = [];
  }

  for await (const company of cursor) {
    scanned += 1;
    const latitude = Number(company.latitude);
    const longitude = Number(company.longitude);
    if (!isValidCoordinates(latitude, longitude)) {
      invalid += 1;
      continue;
    }
    operations.push({
      updateOne: {
        filter: { _id: company._id, $or: [{ locationPoint: { $exists: false } }, { locationPoint: null }] },
        update: { $set: { locationPoint: { type: 'Point', coordinates: [longitude, latitude] } } },
      },
    });
    if (operations.length >= BATCH_SIZE) await flush();
  }
  await flush();

  await Company.collection.createIndex(
    { locationPoint: '2dsphere' },
    { name: 'company_location_point_2dsphere' },
  );
  await Company.collection.createIndex(
    { latitude: 1, longitude: 1 },
    { name: 'company_legacy_coordinates' },
  );
  await Company.collection.createIndex(
    { setupStatus: 1, createdAt: -1, _id: -1 },
    { name: 'company_discovery_recent_status' },
  );
  await Company.collection.createIndex(
    { createdAt: -1, _id: -1 },
    { name: 'company_discovery_recent' },
  );
  await Company.collection.createIndex(
    { businessTypeId: 1, createdAt: -1, _id: -1 },
    { name: 'company_discovery_business_type_recent' },
  );
  await Company.collection.createIndex(
    { categoryId: 1, createdAt: -1, _id: -1 },
    { name: 'company_discovery_category_recent' },
  );
  await Company.collection.createIndex(
    { categoryIds: 1, createdAt: -1, _id: -1 },
    { name: 'company_discovery_categories_recent' },
  );
  await Company.collection.createIndex({
    name: 'text',
    location: 'text',
    neighborhood: 'text',
    city: 'text',
    state: 'text',
    country: 'text',
    'serviceArea.cities': 'text',
  }, {
    name: 'company_discovery_text',
    weights: { name: 10, city: 8, neighborhood: 7, 'serviceArea.cities': 7, location: 5, state: 3, country: 2 },
  });

  return { scanned, updated, invalid };
}

if (require.main === module) {
  backfillCompanyLocationPoints()
    .then(async (summary) => {
      console.log(`Discovery location backfill complete: ${summary.updated}/${summary.scanned} updated, ${summary.invalid} invalid coordinates skipped.`);
      await mongoose.disconnect();
    })
    .catch(async (error) => {
      console.error('Discovery location backfill failed:', error?.message || error);
      try { await mongoose.disconnect(); } catch (_) { /* ignore */ }
      process.exitCode = 1;
    });
}

module.exports = { backfillCompanyLocationPoints, isValidCoordinates };