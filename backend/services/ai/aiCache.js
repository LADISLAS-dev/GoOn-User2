'use strict';

const mongoose = require('mongoose');
const AICacheEntry = require('../../models/AICacheEntry');

const memory = new Map();
const MAX_MEMORY_ENTRIES = 2000;

function nowMs() {
  return Date.now();
}

function pruneMemory() {
  if (memory.size <= MAX_MEMORY_ENTRIES) return;
  const current = nowMs();
  for (const [key, entry] of memory) {
    if (!entry || entry.expiresAt <= current) memory.delete(key);
  }
  while (memory.size > MAX_MEMORY_ENTRIES) {
    memory.delete(memory.keys().next().value);
  }
}

async function get(key) {
  const normalized = String(key || '');
  if (!normalized) return null;
  const local = memory.get(normalized);
  if (local && local.expiresAt > nowMs()) return local.value;
  if (local) memory.delete(normalized);
  if (mongoose.connection.readyState !== 1) return null;
  try {
    const row = await AICacheEntry.findOne({ key: normalized, expiresAt: { $gt: new Date() } }).lean();
    if (!row) return null;
    memory.set(normalized, { value: row.value, expiresAt: new Date(row.expiresAt).getTime() });
    return row.value;
  } catch {
    return null;
  }
}

async function set(key, value, ttlMs = 15 * 60 * 1000) {
  const normalized = String(key || '');
  if (!normalized) return false;
  const expiresAt = new Date(nowMs() + Math.max(1000, Number(ttlMs) || 1000));
  memory.set(normalized, { value, expiresAt: expiresAt.getTime() });
  pruneMemory();
  if (mongoose.connection.readyState !== 1) return true;
  try {
    await AICacheEntry.updateOne(
      { key: normalized },
      { $set: { value, expiresAt } },
      { upsert: true },
    );
  } catch {
    // Memory cache still works when MongoDB is unavailable.
  }
  return true;
}

async function getOrSet(key, ttlMs, producer) {
  const cached = await get(key);
  if (cached !== null && cached !== undefined) return { value: cached, cached: true };
  const value = await producer();
  await set(key, value, ttlMs);
  return { value, cached: false };
}

async function clear(prefix = '') {
  const normalized = String(prefix || '');
  for (const key of memory.keys()) {
    if (!normalized || key.startsWith(normalized)) memory.delete(key);
  }
  if (mongoose.connection.readyState !== 1) return;
  try {
    if (normalized) {
      const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      await AICacheEntry.deleteMany({ key: { $regex: `^${escaped}` } });
    } else {
      await AICacheEntry.deleteMany({});
    }
  } catch {
    // Ignore cache cleanup failures.
  }
}

function makeKey(...parts) {
  return parts.map((part) => String(part ?? '')).join(':').slice(0, 300);
}

module.exports = { get, set, getOrSet, clear, makeKey };
