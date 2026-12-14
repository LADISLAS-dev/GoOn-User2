'use strict';

require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../config/database');
const EnterpriseSnapshot = require('../models/EnterpriseSnapshot');
const EnterpriseGoal = require('../models/EnterpriseGoal');
const EnterpriseWorkflow = require('../models/EnterpriseWorkflow');
const EnterpriseWorkflowRun = require('../models/EnterpriseWorkflowRun');

async function main() {
  await connectDB();
  for (const model of [EnterpriseSnapshot, EnterpriseGoal, EnterpriseWorkflow, EnterpriseWorkflowRun]) {
    await model.createIndexes();
    console.log(`[enterprise] index created: ${model.modelName}`);
  }
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error('[enterprise] index creation failed:', error.message);
  try { await mongoose.disconnect(); } catch {}
  process.exit(1);
});
