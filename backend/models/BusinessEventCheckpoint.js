const mongoose = require('mongoose');

const businessEventCheckpointSchema = new mongoose.Schema(
  {
    consumerKey: { type: String, required: true, unique: true, maxlength: 80 },
    lastEventId: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessEvent', default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('BusinessEventCheckpoint', businessEventCheckpointSchema);