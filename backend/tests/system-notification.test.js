const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Notification = require('../models/Notification');

const userId = () => new mongoose.Types.ObjectId();

test('system notifications may omit senderId while retaining a named system sender', async () => {
  const notification = new Notification({
    senderType: 'system',
    senderName: 'GoOn',
    receiverId: userId(),
    title: 'New business',
    message: 'A new business joined GoOn.',
    type: 'business_created',
  });
  await assert.doesNotReject(notification.validate());
});

test('user notifications still require senderId', async () => {
  const notification = new Notification({
    senderType: 'user',
    receiverId: userId(),
    message: 'Existing sender contract',
  });
  await assert.rejects(notification.validate(), (error) => error.errors.senderId?.kind === 'required');
});
