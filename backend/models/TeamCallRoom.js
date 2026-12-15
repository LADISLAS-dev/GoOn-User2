const mongoose = require('mongoose');

const teamCallRoomSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      unique: true,
      index: true,
    },
    roomCode: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    meetingUrl: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    lastSharedAt: {
      type: Date,
      default: null,
    },
    lastSharedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('TeamCallRoom', teamCallRoomSchema);
