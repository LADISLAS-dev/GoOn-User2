'use strict';

const { EventEmitter } = require('events');
const AIEvent = require('../../models/AIEvent');

const emitter = new EventEmitter();
emitter.setMaxListeners(50);

function emitAIEvent(type, payload = {}) {
  const event = {
    type: String(type || 'ai.event').slice(0, 80),
    moduleKey: String(payload.moduleKey || '').slice(0, 60),
    userId: payload.userId || null,
    companyId: payload.companyId || null,
    payload: payload.payload && typeof payload.payload === 'object' ? payload.payload : {},
  };
  emitter.emit(event.type, event);
  AIEvent.create(event).catch(() => {});
  return event;
}

function onAIEvent(type, listener) {
  emitter.on(type, listener);
  return () => emitter.off(type, listener);
}

module.exports = { emitAIEvent, onAIEvent };
