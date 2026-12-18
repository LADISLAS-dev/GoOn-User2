const eventBusService = require('../eventBusService');
const { enqueueIntelligencePipeline } = require('./intelligencePipelineService');
const { isValidObjectId } = require('./utils');

let unsubscribeHandlers = [];

// Transcription completed -> enqueue the intelligence pipeline (first stage via worker).
async function handleTranscriptionCompleted(event = {}, options = {}) {
  const companyId = String(event.companyId || event.payload?.companyId || '').trim();
  const meetingId = String(event.meetingId || event.payload?.meetingId || '').trim();
  if (!isValidObjectId(companyId) || !isValidObjectId(meetingId)) {
    return { skipped: true, reason: 'INVALID_EVENT_IDS' };
  }
  try {
    const enqueue = options.enqueue || enqueueIntelligencePipeline;
    const result = await enqueue({
      companyId,
      meetingId,
      actorId: event.actorId || event.payload?.actorId || null,
      traceId: event.traceId || '',
      force: Boolean(event.payload?.force || options.force),
    });
    return { skipped: false, ...result };
  } catch (error) {
    return { skipped: true, reason: 'ENQUEUE_FAILED', error: String(error?.message || error) };
  }
}

function registerIntelligenceEventListeners(options = {}) {
  if (unsubscribeHandlers.length) return () => {};
  const subscribe = options.subscribe || eventBusService.subscribeMeetingEvent;
  unsubscribeHandlers = [
    subscribe('meeting.transcription.completed', (event) => handleTranscriptionCompleted(event, options)),
  ];
  return () => {
    for (const unsubscribe of unsubscribeHandlers) {
      try {
        if (typeof unsubscribe === 'function') unsubscribe();
      } catch (_) {}
    }
    unsubscribeHandlers = [];
  };
}

function resetIntelligenceEventListenersForTests() {
  for (const unsubscribe of unsubscribeHandlers) {
    try {
      if (typeof unsubscribe === 'function') unsubscribe();
    } catch (_) {}
  }
  unsubscribeHandlers = [];
}

module.exports = {
  handleTranscriptionCompleted,
  registerIntelligenceEventListeners,
  resetIntelligenceEventListenersForTests,
};
