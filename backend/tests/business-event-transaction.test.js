const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const BusinessEvent = require('../models/BusinessEvent');
const { createBusinessEventEngine } = require('../services/businessEventEngine');

const uri = process.env.GOON_EVENT_TRANSACTION_TEST_MONGO_URI;
const probeSchema = new mongoose.Schema({ label: { type: String, required: true } });
const Probe = mongoose.models.BusinessEventTransactionProbe
  || mongoose.model('BusinessEventTransactionProbe', probeSchema);

test('business event writes participate in the producer MongoDB transaction', { skip: !uri }, async () => {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 });
  try {
    await Promise.all([BusinessEvent.init(), Probe.init()]);
    await Promise.all([BusinessEvent.deleteMany({}), Probe.deleteMany({})]);
    const engine = createBusinessEventEngine();

    const aborted = await mongoose.startSession();
    try {
      await assert.rejects(aborted.withTransaction(async () => {
        await Probe.create([{ label: 'rollback' }], { session: aborted });
        await engine.publish({ eventId: 'transaction-rollback', eventType: 'BUSINESS_CREATED', businessId: new mongoose.Types.ObjectId() }, { session: aborted });
        throw new Error('force rollback');
      }), /force rollback/);
    } finally {
      await aborted.endSession();
    }
    assert.equal(await Probe.countDocuments({}), 0);
    assert.equal(await BusinessEvent.countDocuments({}), 0);

    const committed = await mongoose.startSession();
    try {
      await committed.withTransaction(async () => {
        await Probe.create([{ label: 'commit' }], { session: committed });
        await engine.publish({ eventId: 'transaction-commit', eventType: 'BUSINESS_CREATED', businessId: new mongoose.Types.ObjectId() }, { session: committed });
      });
    } finally {
      await committed.endSession();
    }
    assert.equal(await Probe.countDocuments({ label: 'commit' }), 1);
    assert.equal(await BusinessEvent.countDocuments({ eventId: 'transaction-commit' }), 1);
  } finally {
    await mongoose.disconnect();
  }
});