const test = require('node:test');
const assert = require('node:assert/strict');

const {
  addDaysToDateKey,
  computeDepositMinor,
  defaultWeekly,
  formatDateKey,
  generateDayAvailability,
  getAvailabilityDays,
  isDepositRefundable,
  isSlotBookable,
  normalizeBookingSettings,
  zonedTimeToUtc,
} = require('../services/appointmentAvailabilityService');
const { buildAppointmentStats } = require('../services/appointmentBookingStatsService');

function buildSettings(overrides = {}) {
  return normalizeBookingSettings({
    enabled: true,
    timezone: 'Africa/Libreville',
    slotDurationMinutes: 60,
    bufferMinutes: 10,
    minNoticeMinutes: 0,
    maxAdvanceDays: 30,
    maxParallelBookings: 1,
    weekly: defaultWeekly(),
    ...overrides,
  });
}

test('booking settings normalize defaults and reject invalid input', () => {
  const settings = normalizeBookingSettings({});
  assert.equal(settings.enabled, false);
  assert.equal(settings.weekly.length, 7);
  assert.equal(settings.timezone, 'Africa/Libreville');
  assert.equal(settings.deposit.enabled, false);

  assert.throws(() => normalizeBookingSettings({ timezone: 'Not/AZone' }), /fuseau horaire/i);
  assert.throws(() => normalizeBookingSettings({ slotDurationMinutes: 0 }), /durée d’un créneau/i);
  assert.throws(() => normalizeBookingSettings({ deposit: { enabled: true, type: 'fixed', value: 0 } }), /acompte/i);
  assert.throws(() => normalizeBookingSettings({ weekly: [{ day: 1, closed: false, open: '18:00', close: '09:00' }] }), /7 jours|fermeture/i);
  assert.throws(() => normalizeBookingSettings({ exceptions: [{ date: '2026-13-99', closed: true }] }), /Date d’exception invalide/i);

  // Existing companies store an empty weekly list: defaults must fill it.
  const legacy = normalizeBookingSettings({ enabled: false, weekly: [] });
  assert.equal(legacy.weekly.length, 7);
  assert.equal(legacy.weekly[1].open, '09:00');
});

test('slots follow company timezone, opening hours, lunch break and closed days', () => {
  const settings = buildSettings();
  const now = new Date('2026-12-16T07:00:00Z'); // Wednesday 08:00 in Libreville
  const wednesday = generateDayAvailability({ settings, dateKey: '2026-12-16', now });
  assert.equal(wednesday.closed, false);
  const labels = wednesday.slots.map((slot) => slot.label);
  assert.deepEqual(labels, ['09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00']);
  assert.equal(wednesday.slots[0].start, '2026-12-16T08:00:00.000Z');
  assert.equal(zonedTimeToUtc('2026-12-16', '09:00', 'Africa/Libreville').toISOString(), '2026-12-16T08:00:00.000Z');

  const sunday = generateDayAvailability({ settings, dateKey: '2026-12-20', now });
  assert.equal(sunday.closed, true);
  assert.equal(sunday.slots.length, 0);

  const saturday = generateDayAvailability({ settings, dateKey: '2026-12-19', now });
  assert.deepEqual(saturday.slots.map((slot) => slot.label), ['09:00', '10:00', '11:00', '12:00']);
});

test('exceptions override weekly hours and min notice hides too-early slots', () => {
  const settings = buildSettings({
    minNoticeMinutes: 120,
    exceptions: [{ date: '2026-12-17', closed: true, reason: 'Congé' }],
  });
  const now = new Date('2026-12-16T08:30:00Z'); // 09:30 local
  const today = generateDayAvailability({ settings, dateKey: '2026-12-16', now });
  assert.equal(today.slots.find((slot) => slot.label === '10:00').available, false);
  assert.equal(today.slots.find((slot) => slot.label === '11:00').available, false);
  assert.equal(today.slots.find((slot) => slot.label === '13:00').available, true);

  const exceptionDay = generateDayAvailability({ settings, dateKey: '2026-12-17', now });
  assert.equal(exceptionDay.closed, true);
  assert.equal(exceptionDay.isException, true);
  assert.equal(exceptionDay.reason, 'Congé');
});

test('booked slots and active holds block a slot, expired holds do not', () => {
  const settings = buildSettings();
  const now = new Date('2026-12-16T07:00:00Z');
  const startAt = '2026-12-16T09:00:00.000Z'; // 10:00 local
  const appointment = { _id: 'a1', date: startAt, status: 'accepted' };
  const activeHold = { _id: 'h1', startAt, expiresAt: new Date(now.getTime() + 60000) };
  const expiredHold = { _id: 'h2', startAt, expiresAt: new Date(now.getTime() - 60000) };

  assert.equal(isSlotBookable({ settings, startAt, now }).ok, true);
  assert.equal(isSlotBookable({ settings, startAt, now, appointments: [appointment] }).ok, false);
  assert.equal(isSlotBookable({ settings, startAt, now, holds: [activeHold] }).ok, false);
  assert.equal(isSlotBookable({ settings, startAt, now, holds: [expiredHold] }).ok, true);
  assert.equal(isSlotBookable({ settings, startAt, now, appointments: [appointment], excludeAppointmentId: 'a1' }).ok, true);

  const parallel = buildSettings({ maxParallelBookings: 2 });
  assert.equal(isSlotBookable({ settings: parallel, startAt, now, appointments: [appointment] }).ok, true);
});

test('availability window starts today and respects max days', () => {
  const settings = buildSettings();
  const now = new Date('2026-12-16T07:00:00Z');
  const days = getAvailabilityDays({ settings, from: '2026-12-01', days: 3, now });
  assert.deepEqual(days.map((day) => day.date), ['2026-12-16', '2026-12-17', '2026-12-18']);
  assert.equal(formatDateKey(now, 'Africa/Libreville'), '2026-12-16');
  assert.equal(addDaysToDateKey('2026-12-31', 1), '2027-01-01');
});

test('deposit is computed from percent or fixed amount, with minimum and cap', () => {
  const percent = buildSettings({ deposit: { enabled: true, type: 'percent', value: 30, minAmount: 0, refundWindowHours: 24 } });
  assert.equal(computeDepositMinor(percent, 10000), 3000);
  assert.equal(computeDepositMinor(percent, 1000), 300);

  const withMinimum = buildSettings({ deposit: { enabled: true, type: 'percent', value: 10, minAmount: 25, refundWindowHours: 24 } });
  assert.equal(computeDepositMinor(withMinimum, 10000), 2500);

  const fixed = buildSettings({ deposit: { enabled: true, type: 'fixed', value: 40, minAmount: 0, refundWindowHours: 24 } });
  assert.equal(computeDepositMinor(fixed, 10000), 4000);
  assert.equal(computeDepositMinor(fixed, 3000), 3000);

  const disabled = buildSettings({ deposit: { enabled: false, type: 'percent', value: 30, minAmount: 0, refundWindowHours: 24 } });
  assert.equal(computeDepositMinor(disabled, 10000), 0);
});

test('deposit refund depends on the cancellation window and business rejection', () => {
  const settings = buildSettings({ deposit: { enabled: true, type: 'percent', value: 30, minAmount: 0, refundWindowHours: 24 } });
  const appointmentDate = '2026-12-20T10:00:00.000Z';
  assert.equal(isDepositRefundable({ settings, appointmentDate, now: new Date('2026-12-18T10:00:00Z') }), true);
  assert.equal(isDepositRefundable({ settings, appointmentDate, now: new Date('2026-12-19T12:00:00Z') }), false);
  assert.equal(isDepositRefundable({ settings, appointmentDate, now: new Date('2026-12-19T12:00:00Z'), rejectedByBusiness: true }), true);
});

test('appointment stats compute rates, revenue and top hours', () => {
  const settings = buildSettings();
  const company = { bookingSettings: settings };
  const now = new Date('2026-12-16T10:00:00Z');
  const appointments = [
    { status: 'accepted', date: '2026-12-17T09:00:00.000Z', paymentStatus: 'paid', paidMinor: 3000, totalMinor: 3000 },
    { status: 'accepted', date: '2026-12-18T09:00:00.000Z', paymentStatus: 'unpaid' },
    { status: 'completed', date: '2026-12-10T14:00:00.000Z', paymentStatus: 'paid', paidMinor: 5000, totalMinor: 5000 },
    { status: 'cancelled', date: '2026-12-11T10:00:00.000Z' },
    { status: 'no_show', date: '2026-12-12T10:00:00.000Z' },
  ];
  const stats = buildAppointmentStats({ company, appointments, now, addDaysToDateKey });
  assert.equal(stats.total, 5);
  assert.equal(stats.cancelled, 1);
  assert.equal(stats.noShow, 1);
  assert.equal(stats.revenueMinor, 8000);
  assert.equal(stats.cancellationRate, 20);
  assert.equal(stats.noShowRate, 20);
  assert.equal(stats.topHours[0].hour, '10:00');
  assert.equal(typeof stats.fillRate, 'number');
});
