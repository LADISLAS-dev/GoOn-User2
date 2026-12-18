const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizePersonalAppointmentInput,
  serializePersonalAppointment,
  serializeAgendaAppointment,
} = require('../services/personalAppointmentService');
const PersonalAppointment = require('../models/PersonalAppointment');
const { notificationEngine } = require('../services/notificationEngine');
const {
  processPersonalAppointmentReminder,
  processPersonalAppointmentStartPrompt,
} = require('../services/appointmentReminderService');

test('normalizePersonalAppointmentInput validates and normalizes a manual appointment', () => {
  const value = normalizePersonalAppointmentInput({
    title: '  Dentiste  ',
    startAt: '2026-12-20T09:30:00.000Z',
    location: '  Centre-ville ',
    notes: '  Contrôle annuel ',
    durationMinutes: 45,
  });
  assert.equal(value.title, 'Dentiste');
  assert.equal(value.startAt.toISOString(), '2026-12-20T09:30:00.000Z');
  assert.equal(value.location, 'Centre-ville');
  assert.equal(value.notes, 'Contrôle annuel');
  assert.equal(value.durationMinutes, 45);
  assert.equal(value.videoLink, '');
  assert.equal(value.reminderMinutesBefore, 0);
});

test('normalizePersonalAppointmentInput applies defaults and supports partial updates', () => {
  const created = normalizePersonalAppointmentInput({ title: 'Réunion', startAt: '2026-12-21T14:00:00.000Z' });
  assert.equal(created.durationMinutes, 60);
  assert.equal(created.location, '');
  const updated = normalizePersonalAppointmentInput({ status: 'completed' }, { partial: true });
  assert.deepEqual(updated, { status: 'completed' });
});

test('normalizePersonalAppointmentInput accepts a video link and reminder delay', () => {
  const value = normalizePersonalAppointmentInput({
    title: 'Meeting',
    startAt: '2026-12-21T14:00:00.000Z',
    videoLink: ' https://meet.google.com/abc-defg-hij ',
    reminderMinutesBefore: 15,
  });
  assert.equal(value.videoLink, 'https://meet.google.com/abc-defg-hij');
  assert.equal(value.reminderMinutesBefore, 15);
  const updated = normalizePersonalAppointmentInput({ videoLink: '', reminderMinutesBefore: 0 }, { partial: true });
  assert.deepEqual(updated, { videoLink: '', reminderMinutesBefore: 0 });
});

test('normalizePersonalAppointmentInput rejects invalid fields', () => {
  assert.throws(() => normalizePersonalAppointmentInput({ title: '', startAt: new Date() }), /intitulé/i);
  assert.throws(() => normalizePersonalAppointmentInput({ title: 'Test', startAt: 'not-a-date' }), /date/i);
  assert.throws(() => normalizePersonalAppointmentInput({ title: 'Test', startAt: new Date(), durationMinutes: 2 }), /durée/i);
  assert.throws(() => normalizePersonalAppointmentInput({ title: 'Test', startAt: new Date(), videoLink: 'javascript:alert(1)' }), /lien visio/i);
  assert.throws(() => normalizePersonalAppointmentInput({ title: 'Test', startAt: new Date(), videoLink: 'not-a-url' }), /lien visio/i);
  assert.throws(() => normalizePersonalAppointmentInput({ title: 'Test', startAt: new Date(), reminderMinutesBefore: 7 }), /rappel/i);
  assert.throws(() => normalizePersonalAppointmentInput({}, { partial: true }), /Aucune modification/i);
  assert.throws(() => normalizePersonalAppointmentInput({ status: 'unknown' }, { partial: true }), /Statut/i);
});

test('serializePersonalAppointment exposes a stable client contract', () => {
  const result = serializePersonalAppointment({
    _id: 'p1',
    title: 'Médecin',
    startAt: new Date('2026-12-20T09:30:00.000Z'),
    durationMinutes: 30,
    status: 'planned',
  });
  assert.equal(result.id, 'p1');
  assert.equal(result.kind, 'personal');
  assert.equal(result.startAt, '2026-12-20T09:30:00.000Z');
  assert.equal(result.status, 'planned');
  assert.equal(result.videoLink, '');
  assert.equal(result.reminderMinutesBefore, 0);
});

test('serializePersonalAppointment exposes saved video link and reminder', () => {
  const result = serializePersonalAppointment({
    _id: 'p2',
    title: 'Meeting',
    startAt: new Date('2026-12-21T14:00:00.000Z'),
    videoLink: 'https://meet.google.com/abc-defg-hij',
    reminderMinutesBefore: 30,
    status: 'planned',
  });
  assert.equal(result.videoLink, 'https://meet.google.com/abc-defg-hij');
  assert.equal(result.reminderMinutesBefore, 30);
});

test('serializeAgendaAppointment exposes GoOn appointments with company and services', () => {
  const result = serializeAgendaAppointment({
    _id: 'a1',
    companyId: { _id: 'c1', name: 'Salon Awa', logo: '/logo.png', location: 'Libreville', city: 'Libreville' },
    serviceSelections: [{ name: 'Coupe' }, { name: 'Brushing' }],
    date: '2026-12-22T10:00:00.000Z',
    status: 'accepted',
    message: 'Bonjour',
  });
  assert.equal(result.id, 'a1');
  assert.equal(result.kind, 'goon');
  assert.equal(result.title, 'Coupe, Brushing');
  assert.equal(result.companyName, 'Salon Awa');
  assert.equal(result.location, 'Libreville');
  assert.equal(result.status, 'accepted');
});

test('processPersonalAppointmentReminder notifies the owner in the trigger window', async (context) => {
  const notify = context.mock.method(notificationEngine, 'notify', async (payload) => payload);
  const updateOne = context.mock.method(PersonalAppointment, 'updateOne', async () => ({ modifiedCount: 1 }));
  const appointment = {
    _id: 'personal-1',
    userId: 'user-1',
    title: 'Meeting client',
    startAt: '2026-12-21T14:00:00.000Z',
    status: 'planned',
    videoLink: 'https://meet.google.com/abc-defg-hij',
    reminderMinutesBefore: 15,
    reminderSentAt: null,
  };
  const users = new Map([
    ['user-1', { _id: 'user-1', language: 'fr', expoPushToken: 'ExpoPushToken[user]' }],
  ]);
  const sent = await processPersonalAppointmentReminder(appointment, users, new Date('2026-12-21T13:45:00.000Z'));
  assert.equal(sent, true);
  assert.equal(notify.mock.callCount(), 1);
  assert.equal(updateOne.mock.callCount(), 1);
  const payload = notify.mock.calls[0].arguments[0];
  assert.equal(payload.notification.type, 'appointment');
  assert.equal(payload.notification.senderType, 'system');
  assert.equal(payload.notification.status, 'personal_reminder_15m');
  assert.equal(payload.notification.idempotencyKey, 'personal-appointment:personal-1:2026-12-21T14:00:00.000Z:reminder_15m');
  assert.equal(payload.notification.metadata.personalAppointmentId, 'personal-1');
  assert.equal(payload.data.personalAppointmentId, 'personal-1');
  assert.match(payload.notification.message, /Meeting client/);
  assert.equal(payload.skipDelivery, false);
});

test('processPersonalAppointmentReminder uses a new idempotency key after rescheduling', async (context) => {
  const notify = context.mock.method(notificationEngine, 'notify', async (payload) => payload);
  context.mock.method(PersonalAppointment, 'updateOne', async () => ({ modifiedCount: 1 }));
  const users = new Map([['user-1', { _id: 'user-1', language: 'fr' }]]);
  const base = {
    _id: 'personal-reschedule',
    userId: 'user-1',
    title: 'Meeting',
    status: 'planned',
    reminderMinutesBefore: 15,
    reminderSentAt: null,
  };
  const original = { ...base, startAt: '2026-12-21T14:00:00.000Z' };
  const rescheduled = { ...base, startAt: '2026-12-22T14:00:00.000Z' };
  assert.equal(await processPersonalAppointmentReminder(original, users, new Date('2026-12-21T13:45:00.000Z')), true);
  assert.equal(await processPersonalAppointmentReminder(rescheduled, users, new Date('2026-12-22T13:45:00.000Z')), true);
  assert.equal(notify.mock.callCount(), 2);
  const firstKey = notify.mock.calls[0].arguments[0].notification.idempotencyKey;
  const secondKey = notify.mock.calls[1].arguments[0].notification.idempotencyKey;
  assert.equal(firstKey, 'personal-appointment:personal-reschedule:2026-12-21T14:00:00.000Z:reminder_15m');
  assert.equal(secondKey, 'personal-appointment:personal-reschedule:2026-12-22T14:00:00.000Z:reminder_15m');
  assert.notEqual(firstKey, secondKey);
});

test('processPersonalAppointmentStartPrompt asks the owner to record at meeting start', async (context) => {
  const notify = context.mock.method(notificationEngine, 'notify', async (payload) => payload);
  const updateOne = context.mock.method(PersonalAppointment, 'updateOne', async () => ({ modifiedCount: 1 }));
  const appointment = {
    _id: 'personal-start',
    userId: 'user-1',
    title: 'Meeting client',
    startAt: '2026-12-21T14:00:00.000Z',
    status: 'planned',
    reminderMinutesBefore: 0,
    reminderSentAt: null,
    startPromptSentAt: null,
  };
  const users = new Map([
    ['user-1', { _id: 'user-1', language: 'fr', expoPushToken: 'ExpoPushToken[user]' }],
  ]);
  const sent = await processPersonalAppointmentStartPrompt(appointment, users, new Date('2026-12-21T14:00:30.000Z'));
  assert.equal(sent, true);
  assert.equal(notify.mock.callCount(), 1);
  assert.equal(updateOne.mock.callCount(), 1);
  const payload = notify.mock.calls[0].arguments[0];
  assert.equal(payload.notification.type, 'appointment');
  assert.equal(payload.notification.status, 'personal_start_record_prompt');
  assert.equal(payload.notification.idempotencyKey, 'personal-appointment:personal-start:2026-12-21T14:00:00.000Z:start_record_prompt');
  assert.match(payload.notification.message, /Voulez-vous enregistrer la réunion « Meeting client »/);
  assert.equal(payload.notification.metadata.personalSection, 'meetings');
  assert.equal(payload.notification.metadata.personalMeetingRecordingPrompt, true);
  assert.equal(payload.notification.metadata.autoStartRecording, true);
  assert.equal(payload.data.personalAppointmentId, 'personal-start');
  assert.equal(payload.data.personalSection, 'meetings');
  assert.equal(payload.data.personalMeetingRecordingPrompt, true);
  assert.equal(payload.data.autoStartRecording, true);
  assert.equal(payload.skipDelivery, false);
});

test('processPersonalAppointmentStartPrompt is idempotent and ignores out-of-window appointments', async (context) => {
  const notify = context.mock.method(notificationEngine, 'notify', async () => null);
  const updateOne = context.mock.method(PersonalAppointment, 'updateOne', async () => ({ modifiedCount: 1 }));
  const base = {
    _id: 'personal-start-2',
    userId: 'user-1',
    title: 'Meeting',
    startAt: '2026-12-21T14:00:00.000Z',
    status: 'planned',
    startPromptSentAt: null,
  };
  const users = new Map([['user-1', { _id: 'user-1', language: 'fr' }]]);
  assert.equal(await processPersonalAppointmentStartPrompt({ ...base, startPromptSentAt: new Date('2026-12-21T14:00:00.000Z') }, users, new Date('2026-12-21T14:00:30.000Z')), false);
  assert.equal(await processPersonalAppointmentStartPrompt({ ...base, status: 'cancelled' }, users, new Date('2026-12-21T14:00:30.000Z')), false);
  assert.equal(await processPersonalAppointmentStartPrompt(base, users, new Date('2026-12-21T13:50:00.000Z')), false);
  assert.equal(await processPersonalAppointmentStartPrompt(base, users, new Date('2026-12-21T14:05:00.000Z')), false);
  assert.equal(notify.mock.callCount(), 0);
  assert.equal(updateOne.mock.callCount(), 0);
});

test('processPersonalAppointmentReminder ignores inactive, duplicate and out-of-window reminders', async (context) => {
  const notify = context.mock.method(notificationEngine, 'notify', async () => null);
  const base = {
    _id: 'personal-2',
    userId: 'user-1',
    title: 'Meeting',
    startAt: '2026-12-21T14:00:00.000Z',
    status: 'planned',
    reminderMinutesBefore: 15,
    reminderSentAt: null,
  };
  const users = new Map([['user-1', { _id: 'user-1', language: 'fr' }]]);
  assert.equal(await processPersonalAppointmentReminder({ ...base, reminderMinutesBefore: 0 }, users, new Date('2026-12-21T14:00:00.000Z')), false);
  assert.equal(await processPersonalAppointmentReminder({ ...base, status: 'cancelled' }, users, new Date('2026-12-21T13:45:00.000Z')), false);
  assert.equal(await processPersonalAppointmentReminder({ ...base, reminderSentAt: new Date('2026-12-21T13:45:00.000Z') }, users, new Date('2026-12-21T13:45:00.000Z')), false);
  assert.equal(await processPersonalAppointmentReminder(base, users, new Date('2026-12-21T13:00:00.000Z')), false);
  assert.equal(notify.mock.callCount(), 0);
});
