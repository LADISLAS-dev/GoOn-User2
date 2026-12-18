const mongoose = require('mongoose');
const eventOutboxService = require('./eventOutboxService');

function transactionError(message, code = 'MEETING_TRANSACTION_FAILED', status = 500) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function transactionsAvailable() {
  return typeof mongoose.startSession === 'function' && mongoose.connection?.readyState === 1;
}

// Runs work inside one MongoDB transaction when a connection/session factory is available.
// Falls back to a non-transactional call when no connection exists (unit tests, standalone scripts).
async function withMeetingTransaction(work, options = {}) {
  if (typeof work !== 'function') {
    throw transactionError('Une fonction d’action est requise.', 'INVALID_MEETING_TRANSACTION', 400);
  }

  const customStart = typeof options.startSession === 'function' ? options.startSession : null;
  const startSession = customStart || (transactionsAvailable() ? () => mongoose.startSession() : null);

  if (!startSession) {
    if (options.requireTransactions) {
      throw transactionError(
        'Transactions MongoDB indisponibles : une connexion replica set est requise.',
        'MEETING_TRANSACTION_UNAVAILABLE',
        503
      );
    }
    return work(null, { transactional: false, session: null });
  }

  const session = await startSession();
  try {
    session.startTransaction(options.transactionOptions || undefined);
    const result = await work(session, { transactional: true, session });
    await session.commitTransaction();
    return result;
  } catch (error) {
    try {
      if (typeof session.abortTransaction === 'function') await session.abortTransaction();
    } catch (_) {
      // Keep the original error; rollback errors are secondary.
    }
    throw error;
  } finally {
    try {
      if (typeof session.endSession === 'function') await session.endSession();
    } catch (_) {
      // Ignore endSession errors.
    }
  }
}

// Executes one business action and its outbox event in the same MongoDB transaction.
// `event` can be an object or a function (result) => eventInput.
async function executeMeetingAction({
  action = '',
  work,
  event = null,
  createEvent = null,
  options = {},
} = {}) {
  if (typeof work !== 'function') {
    throw transactionError('Une fonction d’action est requise.', 'INVALID_MEETING_TRANSACTION', 400);
  }
  const createOutboxEvent = typeof createEvent === 'function'
    ? createEvent
    : (eventInput) => eventOutboxService.createEvent(eventInput);

  return withMeetingTransaction(async (session, context) => {
    const result = await work(session, context);
    const events = [];
    if (event !== null && event !== undefined) {
      const resolved = typeof event === 'function' ? await event(result) : event;
      const list = Array.isArray(resolved) ? resolved : (resolved ? [resolved] : []);
      for (const item of list) {
        if (!item) continue;
        const eventInput = session ? { ...item, session } : item;
        events.push(await createOutboxEvent(eventInput));
      }
    }
    return {
      action,
      result,
      event: events[0] || null,
      events,
      transactional: context.transactional,
    };
  }, options);
}

module.exports = {
  executeMeetingAction,
  transactionsAvailable,
  withMeetingTransaction,
};
