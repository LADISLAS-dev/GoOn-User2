const appointmentAvailabilityService = require('./appointmentAvailabilityService');
const { asArray, normalizeNow } = require('./aiAction/actionCore');

const DEFAULT_TIMEZONE = 'UTC';
const DEFAULT_WORKING_DAYS = [1, 2, 3, 4, 5];
const DEFAULT_WORKING_HOURS = { start: '09:00', end: '18:00' };

function timeToMinutes(value) {
  const [hours, minutes] = String(value || '00:00').split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0;
  return Math.max(0, Math.min(24 * 60, hours * 60 + minutes));
}

function minutesToTime(total) {
  const value = Math.max(0, Math.min(24 * 60 - 1, Math.round(total)));
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}

function safeTimeZone(value) {
  const timezone = String(value || DEFAULT_TIMEZONE).trim();
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
    return timezone;
  } catch (_) {
    return DEFAULT_TIMEZONE;
  }
}

function normalizePreferences(preferences = {}, fallback = {}) {
  const source = preferences && typeof preferences === 'object' ? preferences : {};
  const workDays = Array.isArray(source.workingDays)
    ? source.workingDays.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    : DEFAULT_WORKING_DAYS;
  const start = String(source.workingHours?.start || source.workStart || fallback.workingHours?.start || DEFAULT_WORKING_HOURS.start).slice(0, 5);
  const end = String(source.workingHours?.end || source.workEnd || fallback.workingHours?.end || DEFAULT_WORKING_HOURS.end).slice(0, 5);
  const startMin = timeToMinutes(start);
  const endMin = timeToMinutes(end);
  return {
    timezone: safeTimeZone(source.timezone || fallback.timezone || DEFAULT_TIMEZONE),
    workingDays: workDays.length ? [...new Set(workDays)] : DEFAULT_WORKING_DAYS,
    workingHours: {
      start: minutesToTime(startMin),
      end: minutesToTime(endMin > startMin ? endMin : startMin + 60),
    },
    durationMinutes: Math.min(480, Math.max(15, Number(source.durationMinutes || fallback.durationMinutes) || 60)),
    bufferMinutes: Math.min(240, Math.max(0, Number(source.bufferMinutes || fallback.bufferMinutes) || 0)),
    maxSlots: Math.min(50, Math.max(1, Number(source.maxSlots) || 8)),
    horizonDays: Math.min(31, Math.max(1, Number(source.horizonDays) || 7)),
  };
}

function weekdayForDateKey(dateKey, timezone) {
  const date = appointmentAvailabilityService.zonedTimeToUtc(dateKey, '12:00', timezone);
  return date.getUTCDay();
}

function parseBlock(entry = {}) {
  const start = new Date(entry.startAt || entry.date || entry.scheduledAt || entry.start || '');
  const endValue = entry.endAt || entry.end;
  let end = endValue ? new Date(endValue) : null;
  if ((!end || !Number.isFinite(end.getTime())) && Number.isFinite(start.getTime())) {
    const minutes = Number(entry.durationMinutes) || 60;
    end = new Date(start.getTime() + minutes * 60000);
  }
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end?.getTime?.()) || end <= start) return null;
  return {
    id: entry._id ? String(entry._id) : (entry.id ? String(entry.id) : ''),
    title: String(entry.title || entry.message || entry.subject || 'Occupé').slice(0, 160),
    startAt: start.toISOString(),
    endAt: end.toISOString(),
    startMs: start.getTime(),
    endMs: end.getTime(),
    status: entry.status || 'busy',
  };
}

function normalizeBusyBlocks(entries = [], { durationMinutes = 60 } = {}) {
  return asArray(entries)
    .map((entry) => parseBlock({ durationMinutes, ...entry }))
    .filter(Boolean)
    .sort((left, right) => left.startMs - right.startMs);
}

function detectConflicts({ startAt, endAt, durationMinutes = 60, busy = [], appointments = [] } = {}) {
  const start = new Date(startAt);
  let end = endAt ? new Date(endAt) : null;
  if (!end || !Number.isFinite(end.getTime())) end = new Date(start.getTime() + durationMinutes * 60000);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
    const error = new Error('Le créneau demandé est invalide.');
    error.status = 400;
    error.code = 'INVALID_CALENDAR_SLOT';
    throw error;
  }
  const blocks = normalizeBusyBlocks([...asArray(busy), ...asArray(appointments)], { durationMinutes });
  const conflicts = blocks.filter((block) => start.getTime() < block.endMs && end.getTime() > block.startMs);
  return {
    startAt: start.toISOString(),
    endAt: end.toISOString(),
    durationMinutes: Math.round((end.getTime() - start.getTime()) / 60000),
    hasConflict: conflicts.length > 0,
    conflicts,
  };
}

async function loadAppointmentBlocks({ companyId, models, from, to }) {
  const Model = models?.Appointment;
  if (!Model || typeof Model.find !== 'function' || !companyId) return [];
  try {
    let query = Model.find({
      companyId: String(companyId),
      status: { $in: ['pending', 'accepted'] },
    });
    if (query && typeof query.lean === 'function') query = query.lean();
    const rows = await query;
    const fromMs = from instanceof Date ? from.getTime() : new Date(from).getTime();
    const toMs = to instanceof Date ? to.getTime() : new Date(to).getTime();
    return asArray(rows).map((row) => ({
      _id: row._id,
      title: row.message || 'Rendez-vous',
      startAt: row.date || row.startAt,
      durationMinutes: 60,
      status: row.status,
    })).filter((row) => {
      const block = parseBlock(row);
      return block && block.endMs >= fromMs && block.startMs <= toMs;
    });
  } catch (_) {
    return [];
  }
}

async function suggestSlots({
  companyId = null,
  from = new Date(),
  timezone = '',
  durationMinutes = 60,
  workingHours = null,
  workingDays = null,
  preferences = {},
  busy = [],
  appointments = [],
  models = null,
  now = new Date(),
  maxSlots = 8,
  horizonDays = null,
} = {}) {
  const at = normalizeNow(now);
  const prefs = normalizePreferences({
    durationMinutes,
    workingHours: workingHours || undefined,
    workingDays: workingDays || undefined,
    timezone: timezone || undefined,
    ...preferences,
  });
  const startDate = from ? new Date(from) : at;
  const safeStart = Number.isFinite(startDate.getTime()) ? startDate : at;
  const fromDate = safeStart.getTime() < at.getTime() ? at : safeStart;
  const horizon = horizonDays ? Math.min(31, Math.max(1, Number(horizonDays))) : prefs.horizonDays;
  const windowEnd = new Date(fromDate.getTime() + horizon * 86400000);
  const loaded = await loadAppointmentBlocks({ companyId, models, from: fromDate, to: windowEnd });
  const blocks = normalizeBusyBlocks([...asArray(busy), ...asArray(appointments), ...loaded], { durationMinutes: prefs.durationMinutes });
  const slotMs = (prefs.durationMinutes + prefs.bufferMinutes) * 60000;
  const slots = [];
  const firstDateKey = appointmentAvailabilityService.formatDateKey(fromDate, prefs.timezone);
  let dateKey = firstDateKey;
  for (let dayOffset = 0; dayOffset <= horizon && slots.length < prefs.maxSlots; dayOffset += 1) {
    if (dayOffset > 0) dateKey = appointmentAvailabilityService.addDaysToDateKey(firstDateKey, dayOffset);
    const weekday = weekdayForDateKey(dateKey, prefs.timezone);
    if (!prefs.workingDays.includes(weekday)) continue;
    const openMin = timeToMinutes(prefs.workingHours.start);
    const closeMin = timeToMinutes(prefs.workingHours.end);
    for (let minutes = openMin; minutes + prefs.durationMinutes <= closeMin && slots.length < prefs.maxSlots; minutes += 30) {
      const startLocal = minutesToTime(minutes);
      const startAt = appointmentAvailabilityService.zonedTimeToUtc(dateKey, startLocal, prefs.timezone);
      const startMs = startAt.getTime();
      if (startMs < fromDate.getTime()) continue;
      const endMs = startMs + prefs.durationMinutes * 60000;
      if (blocks.some((block) => startMs < block.endMs && endMs > block.startMs)) continue;
      slots.push({
        startAt: startAt.toISOString(),
        endAt: new Date(endMs).toISOString(),
        dateKey,
        time: startLocal,
        weekday,
        timezone: prefs.timezone,
        durationMinutes: prefs.durationMinutes,
        available: true,
      });
      minutes += prefs.bufferMinutes > 0 ? (Math.floor(prefs.bufferMinutes / 30) * 30) : 0;
    }
  }
  return {
    companyId: companyId ? String(companyId) : null,
    timezone: prefs.timezone,
    durationMinutes: prefs.durationMinutes,
    preferences: prefs,
    slots,
    slotCount: slots.length,
    busyCount: blocks.length,
    conflictsDetected: blocks.length > 0,
    generatedAt: at.toISOString(),
    note: slots.length
      ? 'Créneaux proposés selon vos préférences, votre fuseau horaire et les rendez-vous existants. Aucun calendrier externe n’est modifié.'
      : 'Aucun créneau disponible sur la période. Ajustez la durée, les horaires ou la période.',
  };
}

function prepareAgenda({
  title = 'Réunion',
  date = new Date(),
  timezone = 'UTC',
  durationMinutes = 60,
  items = [],
  notes = '',
  customer = null,
  meeting = null,
  now = new Date(),
} = {}) {
  const at = normalizeNow(now);
  const tz = safeTimeZone(timezone);
  const start = new Date(date);
  const safeStart = Number.isFinite(start.getTime()) ? start : at;
  const total = Math.min(480, Math.max(15, Number(durationMinutes) || 60));
  const normalizedItems = asArray(items).map((item, index) => {
    const titleText = String(item?.title || item?.label || item || 'Point').trim().slice(0, 180);
    return {
      order: index + 1,
      title: titleText,
      durationMinutes: Math.max(5, Number(item?.durationMinutes) || Math.round(total / Math.max(1, asArray(items).length))),
      owner: String(item?.owner || '').trim().slice(0, 80),
    };
  });
  const covered = normalizedItems.reduce((sum, item) => sum + item.durationMinutes, 0);
  if (!normalizedItems.length) {
    const defaults = [
      { title: 'Objectifs et contexte', durationMinutes: Math.round(total * 0.2) },
      { title: 'Points clés et décisions', durationMinutes: Math.round(total * 0.5) },
      { title: 'Actions et prochaines étapes', durationMinutes: Math.max(5, total - Math.round(total * 0.2) - Math.round(total * 0.5)) },
    ];
    defaults.forEach((item, index) => normalizedItems.push({ order: index + 1, title: item.title, durationMinutes: item.durationMinutes, owner: '' }));
  }
  let cursor = safeStart.getTime();
  const agenda = normalizedItems.map((item) => {
    const startAt = new Date(cursor);
    cursor += item.durationMinutes * 60000;
    return { ...item, startAt: startAt.toISOString(), endAt: new Date(cursor).toISOString() };
  });
  const endAt = new Date(safeStart.getTime() + total * 60000);
  return {
    title: String(meeting?.title || title || 'Réunion').slice(0, 160),
    date: safeStart.toISOString(),
    endAt: endAt.toISOString(),
    timezone: tz,
    durationMinutes: total,
    customerName: customer?.name || '',
    agenda,
    orderOfDay: agenda.map((item, index) => `${index + 1}. ${item.title}`).join('\n'),
    notes: String(notes || '').slice(0, 2000),
    externalCalendarModified: false,
    requiresValidation: true,
    generatedAt: at.toISOString(),
    note: 'Ordre du jour proposé. Aucun événement de calendrier externe n’est créé ou modifié automatiquement.',
  };
}

function buildReminderProposal({
  title = 'Rappel',
  message = '',
  scheduledAt = new Date(),
  meetingId = null,
  customerId = null,
} = {}) {
  const at = new Date(scheduledAt);
  return {
    actionType: 'create_reminder',
    title: String(title || 'Rappel').slice(0, 160),
    payload: {
      title: String(title || 'Rappel').slice(0, 120),
      message: String(message || title || 'Rappel GoOn AI').slice(0, 1000),
      scheduledAt: Number.isFinite(at.getTime()) ? at.toISOString() : new Date().toISOString(),
      channel: 'notification',
      meetingId: meetingId || null,
      customerId: customerId || null,
    },
    requiresApproval: true,
  };
}

module.exports = {
  DEFAULT_TIMEZONE,
  DEFAULT_WORKING_DAYS,
  DEFAULT_WORKING_HOURS,
  buildReminderProposal,
  detectConflicts,
  normalizeBusyBlocks,
  normalizePreferences,
  prepareAgenda,
  safeTimeZone,
  suggestSlots,
};
