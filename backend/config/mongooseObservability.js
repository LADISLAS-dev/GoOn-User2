'use strict';

const mongoose = require('mongoose');
const logger = require('../utils/logger');

const SLOW_QUERY_MS = Math.max(0, Number(process.env.SLOW_QUERY_MS) || 1000);

if (SLOW_QUERY_MS > 0) {
  mongoose.plugin((schema) => {
    const queryPattern = /^(find|findOne|findOneAndUpdate|findOneAndDelete|count|countDocuments|distinct|update|updateOne|updateMany|delete|deleteOne|deleteMany|aggregate)/;

    schema.pre(queryPattern, function markStart(next) {
      this.__goonQueryStartedAt = Date.now();
      next();
    });

    schema.post(queryPattern, function logSlowQuery() {
      const startedAt = this.__goonQueryStartedAt;
      if (!startedAt) return;
      const durationMs = Date.now() - startedAt;
      if (durationMs < SLOW_QUERY_MS) return;
      const model = this.model?.modelName || 'Unknown';
      const operation = this.op || 'query';
      logger.warn(`Slow MongoDB query: ${model}.${operation} took ${durationMs}ms`);
    });

    schema.pre('save', function markSaveStart(next) {
      this.__goonSaveStartedAt = Date.now();
      next();
    });

    schema.post('save', function logSlowSave() {
      const startedAt = this.__goonSaveStartedAt;
      if (!startedAt) return;
      const durationMs = Date.now() - startedAt;
      if (durationMs < SLOW_QUERY_MS) return;
      logger.warn(`Slow MongoDB save: ${this.constructor?.modelName || 'Unknown'} took ${durationMs}ms`);
    });
  });
}

module.exports = { SLOW_QUERY_MS };
