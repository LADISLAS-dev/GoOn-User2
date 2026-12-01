const test = require('node:test');
const assert = require('node:assert/strict');
const Notification = require('../models/Notification');
const { notificationEngine } = require('../services/notificationEngine');
const { processAppointmentReminder } = require('../services/appointmentReminderService');

test('appointment reminders use the central engine with stable per-recipient keys', async (context) => {
  context.mock.method(Notification, 'exists', async () => false);
  const notify = context.mock.method(notificationEngine, 'notify', async (values) => values);
  const appointment = {
    _id: 'appointment-1', companyId: 'company-1', senderId: 'sender-1', receiverId: 'receiver-1',
    date: '2026-01-01T11:00:00.000Z',
  };
  const users = new Map([
    ['sender-1', { _id: 'sender-1', language: 'en', notificationPreferences: { masterEnabled: false }, expoPushToken: 'ExpoPushToken[sender]' }],
    ['receiver-1', { _id: 'receiver-1', language: 'en' }],
  ]);
  await processAppointmentReminder(appointment, users, new Date('2026-01-01T10:00:00.000Z'));
  assert.equal(notify.mock.callCount(), 2);
  const sender = notify.mock.calls[0].arguments[0];
  const receiver = notify.mock.calls[1].arguments[0];
  assert.equal(sender.notification.idempotencyKey, 'appointment:appointment-1:reminder_60m');
  assert.equal(sender.receiver.notificationPreferences.masterEnabled, false);
  assert.equal(sender.skipDelivery, false);
  assert.equal(receiver.skipDelivery, true);
  assert.equal(receiver.data.appointmentId, 'appointment-1');
});

test('appointment reminders do not recreate historical notifications', async (context) => {
  context.mock.method(Notification, 'exists', async () => true);
  const notify = context.mock.method(notificationEngine, 'notify', async () => null);
  await processAppointmentReminder({
    _id: 'appointment-1', companyId: 'company-1', senderId: 'sender-1', receiverId: 'receiver-1',
    date: '2026-01-01T11:00:00.000Z',
  }, new Map(), new Date('2026-01-01T10:00:00.000Z'));
  assert.equal(notify.mock.callCount(), 0);
});