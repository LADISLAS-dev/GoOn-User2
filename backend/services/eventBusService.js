const { EventEmitter } = require('events');
const MeetingEvent = require('../models/MeetingEvent');

const MEETING_EVENT_TYPES = new Set([
  'meeting.created',
  'meeting.started',
  'meeting.paused',
  'meeting.resumed',
  'meeting.completed',
  'meeting.cancelled',
  'meeting.settings.updated',
  'meeting.feature.updated',
  'meeting.transcript.ready',
  'meeting.summary.ready',
  'meeting.tasks.generated',
  'meeting.memory.updated',
  'meeting.ai.failed',
  'meeting.recording.started',
  'meeting.recording.uploaded',
  'meeting.recording.ready',
  'meeting.speaker.detected',
  'meeting.transcription.started',
  'meeting.transcription.completed',
  'meeting.transcription.failed',
  'meeting.actions.generated',
  'meeting.decisions.generated',
  'meeting.risks.detected',
  'meeting.opportunities.detected',
  'meeting.crm.updated',
  'meeting.coach.ready',
  // Phase 3 — AI Experience & Business Brain.
  'ai.home.viewed',
  'ai.brief.generated',
  'ai.brief.read',
  'ai.brain.queried',
  'ai.search.executed',
  'ai.search.global_executed',
  'ai.meeting.prepared',
  'ai.followup.generated',
  'ai.followup.validated',
  'ai.coach.suggestion',
  'ai.memory.created',
  'ai.memory.updated',
  'ai.memory.archived',
  'ai.automation.configured',
  'ai.automation.approved',
  'ai.automation.rejected',
  'ai.automation.executed',
  'ai.analytics.viewed',
  'ai.widgets.updated',
  // Phase 4 — AI Action Layer & Intelligent Automation.
  'ai.action.planned',
  'ai.action.approved',
  'ai.action.modified',
  'ai.action.rejected',
  'ai.action.postponed',
  'ai.action.cancelled',
  'ai.action.execution_started',
  'ai.action.completed',
  'ai.action.failed',
  'ai.action.retried',
  'ai.action.rolled_back',
  'ai.workflow.created',
  'ai.workflow.updated',
  'ai.workflow.triggered',
  'ai.workflow.run_completed',
  'ai.workflow.run_failed',
  'ai.communication.drafted',
  'ai.communication.sent',
  'ai.calendar.suggested',
  'ai.crm.suggested',
  'ai.document.generated',
  'ai.crm.autopilot_configured',
  'customer.created',
  'invoice.pending',
  'appointment.created',
  // Phase 5 — Autonomous Business AI Platform.
  'ai.memory.node_created',
  'ai.memory.node_archived',
  'ai.memory.policy_created',
  'ai.knowledge.indexed',
  'ai.rag.queried',
  'ai.copilot.viewed',
  'ai.workflow.scheduled',
  'ai.workflow.condition_evaluated',
  'ai.security.input_blocked',
  'ai.security.output_redacted',
  'ai.security.policy_enforced',
  'ai.quality.evaluated',
  'ai.feedback.recorded',
  'ai.learning.applied',
  'ai.analytics.business_viewed',
  'ai.insight.generated',
  'condition.met',
  'anomaly.detected',
  // Phase 6 — Personal AI Assistant & Daily Companion Layer.
  'personal.assistant.updated',
  'personal.privacy.updated',
  'personal.brief.generated',
  'personal.reflection.generated',
  'personal.meeting.prepared',
  'personal.report.generated',
  'personal.recording.started',
  'personal.recording.completed',
  'personal.insight.created',
  'personal.memory.created',
  'personal.memory.deleted',
  'personal.suggestion.created',
  'personal.suggestion.approved',
  'personal.suggestion.rejected',
  'personal.coach.generated',
  'personal.search.executed',
  'personal.data.deleted',
]);

const WILDCARD = '*';
const emitter = new EventEmitter();
emitter.setMaxListeners(100);
const transports = new Map();

function invalidEvent(message) {
  const error = new Error(message);
  error.status = 400;
  error.code = 'INVALID_MEETING_EVENT';
  return error;
}

function normalizeEventType(type) {
  const value = String(type || '').trim();
  if (!MEETING_EVENT_TYPES.has(value)) {
    throw invalidEvent(`Type d’événement de réunion invalide : ${value}`);
  }
  return value;
}

function listMeetingEventTypes() {
  return [...MEETING_EVENT_TYPES];
}

// Future drivers (Redis/BullMQ, AWS SQS) plug in here without changing callers.
function registerEventTransport(name, transport) {
  const key = String(name || '').trim();
  if (!key || typeof transport?.publish !== 'function') {
    throw new Error('Un transport d’événements requiert un nom et une méthode publish.');
  }
  transports.set(key, transport);
  return () => transports.delete(key);
}

function subscribeMeetingEvent(type, listener) {
  const eventType = type === WILDCARD ? WILDCARD : normalizeEventType(type);
  if (typeof listener !== 'function') throw new Error('Un abonné d’événement doit être une fonction.');
  emitter.on(eventType, listener);
  return () => emitter.off(eventType, listener);
}

function dispatchLocal(event) {
  const listeners = [...emitter.listeners(event.type), ...emitter.listeners(WILDCARD)];
  for (const listener of listeners) {
    try {
      Promise.resolve(listener(event)).catch(() => {});
    } catch (_) {
      // Listener failures must never break the emitting flow.
    }
  }
}

function publishMeetingEvent(type, payload = {}, options = {}) {
  const eventType = normalizeEventType(type);
  const source = payload && typeof payload === 'object' ? payload : {};
  const event = {
    type: eventType,
    companyId: source.companyId || null,
    meetingId: source.meetingId || null,
    actorId: source.actorId || null,
    traceId: String(source.traceId || '').slice(0, 80),
    payload: source.payload && typeof source.payload === 'object' ? source.payload : {},
    occurredAt: new Date(),
  };

  dispatchLocal(event);

  for (const [, transport] of transports) {
    Promise.resolve()
      .then(() => transport.publish(event))
      .catch(() => {});
  }

  if (options.persist !== false) {
    Promise.resolve()
      .then(() => MeetingEvent.create(event))
      .catch(() => {});
  }

  return event;
}

module.exports = {
  MEETING_EVENT_TYPES,
  listMeetingEventTypes,
  normalizeEventType,
  publishMeetingEvent,
  registerEventTransport,
  subscribeMeetingEvent,
};
