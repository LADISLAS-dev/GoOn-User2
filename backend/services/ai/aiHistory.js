'use strict';

const AIHistory = require('../../models/AIHistory');

async function recordAIHistory(entry = {}) {
  try {
    return await AIHistory.create({
      moduleKey: String(entry.moduleKey || 'unknown').slice(0, 60),
      action: String(entry.action || 'run').slice(0, 80),
      actorType: ['user', 'merchant', 'admin', 'system'].includes(entry.actorType) ? entry.actorType : 'system',
      actorId: entry.actorId || null,
      userId: entry.userId || null,
      companyId: entry.companyId || null,
      inputSummary: String(entry.inputSummary || '').slice(0, 300),
      outputSummary: String(entry.outputSummary || '').slice(0, 300),
      explanation: String(entry.explanation || '').slice(0, 600),
      durationMs: Math.max(0, Number(entry.durationMs) || 0),
    });
  } catch {
    return null;
  }
}

module.exports = { recordAIHistory };
