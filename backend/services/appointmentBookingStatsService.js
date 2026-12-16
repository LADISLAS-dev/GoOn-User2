'use strict';

const {
  formatDateKey,
  getDateTimePartsInTimeZone,
  normalizeBookingSettings,
  timeToMinutes,
  getDayRule,
  getWeekdayForDateKey,
} = require('./appointmentAvailabilityService');

const MINUTE_MS = 60000;

function computeCapacityMinutes({ settings, fromDateKey, daysCount, addDaysToDateKey }) {
  const normalized = normalizeBookingSettings(settings);
  let capacityMinutes = 0;
  for (let index = 0; index < daysCount; index += 1) {
    const dateKey = addDaysToDateKey(fromDateKey, index);
    const rule = getDayRule(normalized, dateKey);
    if (rule.closed) continue;
    let minutes = Math.max(0, timeToMinutes(rule.close) - timeToMinutes(rule.open));
    if (rule.breakStart && rule.breakEnd) {
      minutes -= Math.max(0, timeToMinutes(rule.breakEnd) - timeToMinutes(rule.breakStart));
    }
    capacityMinutes += Math.max(0, minutes) * normalized.maxParallelBookings;
  }
  return capacityMinutes;
}

function getTopHours(appointments, timeZone) {
  const counts = new Map();
  appointments.forEach((appointment) => {
    const date = new Date(appointment.date);
    if (Number.isNaN(date.getTime())) return;
    const parts = getDateTimePartsInTimeZone(date, timeZone);
    const key = `${String(parts.hour).padStart(2, '0')}:00`;
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  return [...counts.entries()]
    .map(([hour, count]) => ({ hour, count }))
    .sort((left, right) => right.count - left.count || left.hour.localeCompare(right.hour))
    .slice(0, 5);
}

function buildAppointmentStats({ company, appointments = [], now = new Date(), addDaysToDateKey }) {
  const settings = normalizeBookingSettings(company?.bookingSettings);
  const timeZone = settings.timezone;
  const valid = appointments.filter((appointment) => appointment && appointment.status !== 'deleted');
  const countBy = (...statuses) => valid.filter((appointment) => statuses.includes(String(appointment.status || '').toLowerCase())).length;
  const cancelled = countBy('cancelled', 'rejected');
  const total = valid.length;
  const paidAppointments = valid.filter((appointment) => appointment.paymentStatus === 'paid');
  const revenueMinor = paidAppointments.reduce((sum, appointment) => sum + Number(appointment.paidMinor || appointment.totalMinor || 0), 0);

  const slotMinutes = settings.slotDurationMinutes;
  const todayKey = formatDateKey(now, timeZone);
  const previousStartKey = addDaysToDateKey(todayKey, -30);
  const upcomingEndKey = addDaysToDateKey(todayKey, 30);
  const capacityMinutes = company?.bookingSettings?.enabled
    ? computeCapacityMinutes({ settings, fromDateKey: previousStartKey, daysCount: 60, addDaysToDateKey })
    : 0;

  const occupied = valid.filter((appointment) => ['pending', 'accepted', 'completed', 'no_show'].includes(String(appointment.status || '').toLowerCase()));
  const bookedMinutes = occupied.length * (slotMinutes + settings.bufferMinutes);
  const fillRate = capacityMinutes > 0 ? Math.min(100, Math.round((bookedMinutes / (capacityMinutes + occupied.length * settings.bufferMinutes)) * 100)) : null;

  return {
    total,
    upcoming: valid.filter((appointment) => new Date(appointment.date).getTime() >= now.getTime() && !['cancelled', 'rejected'].includes(String(appointment.status || '').toLowerCase())).length,
    pending: countBy('pending'),
    accepted: countBy('accepted'),
    completed: countBy('completed'),
    cancelled,
    noShow: countBy('no_show'),
    cancellationRate: total ? Math.round((cancelled / total) * 100) : 0,
    noShowRate: total ? Math.round((countBy('no_show') / total) * 100) : 0,
    revenueMinor,
    fillRate,
    slotMinutes,
    topHours: getTopHours(valid, timeZone),
    period: { from: previousStartKey, to: upcomingEndKey },
  };
}

module.exports = { buildAppointmentStats, computeCapacityMinutes };
