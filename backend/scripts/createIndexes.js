'use strict';

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('../config/database');

async function main() {
  await connectDB();
  const modelsDir = path.join(__dirname, '../models');
  for (const file of fs.readdirSync(modelsDir)) {
    if (!file.endsWith('.js')) continue;
    require(path.join(modelsDir, file));
  }
  const models = Object.values(mongoose.models);
  const results = [];
  for (const model of models) {
    try {
      await model.createIndexes();
      results.push({ model: model.modelName, status: 'ok' });
    } catch (error) {
      results.push({ model: model.modelName, status: 'error', error: String(error?.message || error) });
    }
  }
  const failed = results.filter((entry) => entry.status === 'error');
  console.log(JSON.stringify({ models: results.length, failed: failed.length, results }, null, 2));
  await mongoose.connection.close(false);
  if (failed.length) process.exitCode = 1;
}

main().catch(async (error) => {
  console.error('Index creation failed:', error?.message || error);
  await mongoose.connection.close(false).catch(() => {});
  process.exit(1);
});
