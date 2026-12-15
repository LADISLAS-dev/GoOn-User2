const mongoose = require('mongoose');
const logger = require('../utils/logger');

// Leftover from a previous auth schema; unique indexes on optional fields block
// Firebase upserts when multiple documents omit the field (stored as null).
const STALE_USER_INDEXES = ['clerkId_1', 'username_1'];

const MAX_POOL_SIZE = Math.max(5, Number(process.env.MONGO_MAX_POOL_SIZE) || 20);
const MIN_POOL_SIZE = Math.min(
  MAX_POOL_SIZE,
  Math.max(0, Number(process.env.MONGO_MIN_POOL_SIZE ?? 10) || 0),
);

const CONNECTION_OPTIONS = {
  serverSelectionTimeoutMS: 5000,
  connectTimeoutMS: 10000,
  socketTimeoutMS: 45000,
  maxPoolSize: MAX_POOL_SIZE,
  minPoolSize: MIN_POOL_SIZE,
  maxConnecting: Math.max(1, Number(process.env.MONGO_MAX_CONNECTING) || 10),
  maxIdleTimeMS: 60000,
};

async function dropStaleUserIndexes() {
  const collection = mongoose.connection.collection('users');
  if (!collection) return;

  for (const indexName of STALE_USER_INDEXES) {
    try {
      await collection.dropIndex(indexName);
      logger.info(`Dropped stale users index: ${indexName}`);
    } catch (error) {
      if (error.codeName !== 'IndexNotFound') {
        logger.warn(`Could not drop users index ${indexName}: ${error.message}`);
      }
    }
  }
}

let closingIntentionally = false;

function markDatabaseClosing() {
  closingIntentionally = true;
}

const connectDB = async () => {
  const uri = process.env.MONGODB_URI;
  const directUri = process.env.MONGODB_URI_DIRECT;

  if (!uri) {
    logger.error('❌ Missing MONGODB_URI in environment. Backend startup aborted.');
    process.exit(1);
  }

  try {
    const conn = await mongoose.connect(uri, CONNECTION_OPTIONS);

    logger.info(`✅ MongoDB connected: ${conn.connection.host}`);
    await dropStaleUserIndexes();

    mongoose.connection.on('disconnected', () => {
      if (!closingIntentionally) logger.warn('⚠️  MongoDB disconnected. Attempting to reconnect...');
    });

    mongoose.connection.on('reconnected', () => {
      logger.info('✅ MongoDB reconnected');
    });

    mongoose.connection.on('error', (err) => {
      logger.error(`MongoDB error: ${err.message}`);
    });
  } catch (error) {
    const message = String(error?.message || error);
    const isSrvResolutionError = /querySrv|ENOTFOUND|ECONNREFUSED/i.test(message);

    if (isSrvResolutionError && directUri) {
      try {
        logger.warn('⚠️ SRV lookup failed; retrying MongoDB connection with MONGODB_URI_DIRECT...');
        const conn = await mongoose.connect(directUri, CONNECTION_OPTIONS);

        logger.info(`✅ MongoDB connected via direct URI: ${conn.connection.host}`);
        await dropStaleUserIndexes();

        mongoose.connection.on('disconnected', () => {
          if (!closingIntentionally) logger.warn('⚠️  MongoDB disconnected. Attempting to reconnect...');
        });

        mongoose.connection.on('reconnected', () => {
          logger.info('✅ MongoDB reconnected');
        });

        mongoose.connection.on('error', (err) => {
          logger.error(`MongoDB error: ${err.message}`);
        });
        return;
      } catch (directError) {
        logger.error(`❌ MongoDB direct connection failed: ${directError.message}`);
      }
    }

    logger.error(`❌ MongoDB connection failed: ${message}`);
    logger.error('Make sure MongoDB is running: mongod --dbpath /data/db');
    process.exit(1);
  }
};

connectDB.markDatabaseClosing = markDatabaseClosing;

module.exports = connectDB;
