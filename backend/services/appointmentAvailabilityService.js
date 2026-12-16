'use strict';

const DEFAULT_TIMEZONE = 'Africa/Libreville';
const DAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const HOLD_DURATION_MINUTES = 8;
const BOOKABLE_STATUSES = ['pending', 'accepted'];

function invalid(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function defaultWeekly() {
  return [
    { day: 0, closed: true, open: '09:00', close: '17:00', breakStart: '', breakEnd: '' },
    { day: 1, closed: false, open: '09:00', close: '17:00', breakStart: '12:00', breakEnd: '13:00' },
    { day: 2, closed: false, open: '09:00', close: '17:00', breakStart: '12:00', breakEnd: '13:00' },
    { day: 3, closed: false, open: '09:00', close: '17:00', breakStart: '12:00', breakEnd: '13:00' },
    { day: 4, closed: false, open: '09:00', close: '17:00', breakStart: '12:00', breakEnd: '13:00' },
    { day: 5, closed: false, open: '09:00', close: '17:00', breakStart: '12:00', breakEnd: '13:00' },
    { day: 6, closed: false, open: '09:00', close: '13:00', breakStart: '', breakEnd: '' },
  ];
}

function defaultDeposit() {
  return { enabled: false, type: 'percent', value: 20, minAmount: 0, refundWindowHours: 24 };
}

function defaultBookingSettings() {
  return {
    enabled: false,
    slotDurationMinutes: 60,
    bufferMinutes: 10,
    minNoticeMinutes: 120,
    maxAdvanceDays: 60,
    maxParallelBookings: 1,
    autoAccept: false,
    timezone: DEFAULT_TIMEZONE,
    weekly: defaultWeekly(),
    exceptions: [],
    deposit: defaultDeposit(),
  };
}

function clampNumber(value, { min, max, fallback, integer = true, label }) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max || (integer && !Number.isInteger(parsed))) {
    throw invalid(`${label} est invalide.`);
  }
  return parsed;
}

function normalizeTime(value, label, { allowEmpty = false } = {}) {
  const text = String(value || '').trim();
  if (!text) {
    if (allowEmpty) return '';
    throw invalid(`${label} est requis (format HH:MM).`);
  }
  if (!TIME_PATTERN.test(text)) throw invalid(`${label} doit être au format HH:MM.`);
  return text;
}

function timeToMinutes(value) {
  const [hours, minutes] = String(value || '0:0').split(':').map(Number);
  return hours * 60 + minutes;
}

function validateTimeZone(timeZone) {
  const value = String(timeZone || '').trim() || DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
    return value;
  } catch (_) {
    throw invalid('Le fuseau horaire est invalide.');
  }
}

function normalizeWeekly(input, base) {
  const source = Array.isArray(input) && input.length
    ? input
    : (Array.isArray(base) && base.length ? base : defaultWeekly());
  if (source.length !== 7) throw invalid('La semaine doit contenir 7 jours.');
  const byDay = new Map();
  source.forEach((item) => {
    const day = Number(item?.day);
    if (!Number.isInteger(day) || day < 0 || day > 6) throw invalid('Jour de la semaine invalide.');
    if (byDay.has(day)) throw invalid('Chaque jour de la semaine doit apparaître une seule fois.');
    byDay.set(day, item);
  });
  return [0, 1, 2, 3, 4, 5, 6].map((day) => {
    const item = byDay.get(day) || {};
    const closed = Boolean(item.closed);
    const open = normalizeTime(item.open ?? '09:00', `Ouverture (${DAY_KEYS[day]})`, { allowEmpty: closed });
    const close = normalizeTime(item.close ?? '17:00', `Fermeture (${DAY_KEYS[day]})`, { allowEmpty: closed });
    const breakStart = normalizeTime(item.breakStart ?? '', `Pause début (${DAY_KEYS[day]})`, { allowEmpty: true });
    const breakEnd = normalizeTime(item.breakEnd ?? '', `Pause fin (${DAY_KEYS[day]})`, { allowEmpty: true });
    if (!closed && timeToMinutes(open) >= timeToMinutes(close)) {
      throw invalid(`L’heure de fermeture doit être après l’ouverture (${DAY_KEYS[day]}).`);
    }
    if (!closed && (breakStart || breakEnd)) {
      if (!breakStart || !breakEnd) throw invalid(`La pause doit avoir un début et une fin (${DAY_KEYS[day]}).`);
      const breakStartMin = timeToMinutes(breakStart);
      const breakEndMin = timeToMinutes(breakEnd);
      if (breakStartMin >= breakEndMin) throw invalid(`La pause doit finir après son début (${DAY_KEYS[day]}).`);
      if (breakStartMin < timeToMinutes(open) || breakEndMin > timeToMinutes(close)) {
        throw invalid(`La pause doit être comprise dans les horaires (${DAY_KEYS[day]}).`);
      }
    }
    return { day, closed, open: closed ? '09:00' : open, close: closed ? '17:00' : close, breakStart, breakEnd };
  });
}

function normalizeExceptions(input) {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) throw invalid('Les exceptions doivent former une liste.');
  if (input.length > 200) throw invalid('Trop d’exceptions (200 maximum).');
  const seen = new Set();
  return input.map((item) => {
    const date = String(item?.date || '').trim();
    if (!DATE_KEY_PATTERN.test(date) || Number.isNaN(new Date(`${date}T00:00:00Z`).getTime())) {
      throw invalid('Date d’exception invalide.');
    }
    if (seen.has(date)) throw invalid('Une date d’exception ne peut apparaître qu’une fois.');
    seen.add(date);
    const closed = Boolean(item?.closed);
    const open = normalizeTime(item?.open ?? '', 'Ouverture exceptionnelle', { allowEmpty: closed }) || '09:00';
    const close = normalizeTime(item?.close ?? '', 'Fermeture exceptionnelle', { allowEmpty: closed }) || '17:00';
    if (!closed && timeToMinutes(open) >= timeToMinutes(close)) {
      throw invalid('L’heure de fermeture exceptionnelle doit être après l’ouverture.');
    }
    return {
      date,
      closed,
      open: closed ? '' : open,
      close: closed ? '' : close,
      reason: String(item?.reason || '').trim().slice(0, 80),
    };
  });
}

function normalizeDeposit(input, base) {
  const fallback = base && typeof base === 'object' ? base : defaultDeposit();
  const source = input && typeof input === 'object' ? input : {};
  const type = String(source.type ?? fallback.type ?? 'percent').toLowerCase();
  if (!['fixed', 'percent'].includes(type)) throw invalid('Le type d’acompte est invalide.');
  const maxValue = type === 'percent' ? 100 : 100000;
  const enabled = Boolean(source.enabled ?? fallback.enabled ?? false);
  const value = clampNumber(source.value, { min: 0, max: maxValue, fallback: type === 'percent' ? 20 : 0, label: 'Le montant de l’acompte' });
  if (enabled && value <= 0) throw invalid('Le montant de l’acompte doit être supérieur à 0.');
  return {
    enabled,
    type,
    value,
    minAmount: clampNumber(source.minAmount, { min: 0, max: 100000, fallback: 0, label: 'Le minimum d’acompte' }),
    refundWindowHours: clampNumber(source.refundWindowHours, { min: 0, max: 720, fallback: 24, label: 'Le délai de remboursement' }),
  };
}

/**
 * Validate and normalize booking settings. Accepts a full or partial object.
 */
function normalizeBookingSettings(input = {}, base = null) {
  const baseSettings = base && typeof base === 'object' ? base : defaultBookingSettings();
  const source = input && typeof input === 'object' ? input : {};
  const pick = (key, fallback) => (Object.prototype.hasOwnProperty.call(source, key) ? source[key] : fallback);
  return {
    enabled: Boolean(pick('enabled', baseSettings.enabled)),
    slotDurationMinutes: clampNumber(pick('slotDurationMinutes', baseSettings.slotDurationMinutes), { min: 5, max: 480, fallback: 60, label: 'La durée d’un créneau' }),
    bufferMinutes: clampNumber(pick('bufferMinutes', baseSettings.bufferMinutes), { min: 0, max: 240, fallback: 10, label: 'Le temps tampon' }),
    minNoticeMinutes: clampNumber(pick('minNoticeMinutes', baseSettings.minNoticeMinutes), { min: 0, max: 43200, fallback: 120, label: 'Le délai minimum' }),
    maxAdvanceDays: clampNumber(pick('maxAdvanceDays', baseSettings.maxAdvanceDays), { min: 1, max: 365, fallback: 60, label: 'Le nombre de jours réservables' }),
    maxParallelBookings: clampNumber(pick('maxParallelBookings', baseSettings.maxParallelBookings), { min: 1, max: 50, fallback: 1, label: 'Le nombre de rendez-vous en parallèle' }),
    autoAccept: Boolean(pick('autoAccept', baseSettings.autoAccept)),
    timezone: validateTimeZone(pick('timezone', baseSettings.timezone)),
    weekly: normalizeWeekly(pick('weekly', baseSettings.weekly), baseSettings.weekly),
    exceptions: normalizeExceptions(Object.prototype.hasOwnProperty.call(source, 'exceptions') ? source.exceptions : baseSettings.exceptions),
    deposit: normalizeDeposit(pick('deposit', baseSettings.deposit), baseSettings.deposit),
  };
}

// ─── Time zone helpers (no external dependency) ───────────────────────────

function getDateTimePartsInTimeZone(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timeZone || DEFAULT_TIMEZONE,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
  });
  const parts = formatter.formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value || '';
  const weekdayShort = get('weekday');
  const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const rawHour = Number(get('hour'));
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(get('minute')),
    second: Number(get('second')),
    weekday: weekdayMap[weekdayShort] ?? 0,
  };
}

function getTimeZoneOffsetMs(date, timeZone) {
  const parts = getDateTimePartsInTimeZone(date, timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return Math.round((asUtc - date.getTime()) / 60000) * 60000;
}

function zonedTimeToUtc(dateKey, timeText, timeZone) {
  const [year, month, day] = String(dateKey).split('-').map(Number);
  const [hour, minute] = String(timeText).split(':').map(Number);
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const offset = getTimeZoneOffsetMs(new Date(guess), timeZone);
  return new Date(guess - offset);
}

function formatDateKey(date, timeZone) {
  const parts = getDateTimePartsInTimeZone(date, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

function addDaysToDateKey(dateKey, days) {
  const [year, month, day] = String(dateKey).split('-').map(Number);
  const base = new Date(Date.UTC(year, month - 1, day));
  base.setUTCDate(base.getUTCDate() + days);
  return `${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(2, '0')}-${String(base.getUTCDate()).padStart(2, '0')}`;
}

function getWeekdayForDateKey(dateKey) {
  return new Date(`${dateKey}T00:00:00Z`).getUTCDay();
}

function isValidDateKey(value) {
  return DATE_KEY_PATTERN.test(String(value || '')) && !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime());
}

function getDayRule(settings, dateKey) {
  const exception = (settings.exceptions || []).find((item) => item.date === dateKey);
  if (exception) {
    return {
      closed: Boolean(exception.closed),
      open: exception.open || '09:00',
      close: exception.close || '17:00',
      breakStart: '',
      breakEnd: '',
      isException: true,
      reason: exception.reason || '',
    };
  }
  const weekday = getWeekdayForDateKey(dateKey);
  const day = (settings.weekly || defaultWeekly()).find((item) => Number(item.day) === weekday);
  return {
    closed: day ? Boolean(day.closed) : true,
    open: day?.open || '09:00',
    close: day?.close || '17:00',
    breakStart: day?.breakStart || '',
    breakEnd: day?.breakEnd || '',
    isException: false,
    reason: '',
  };
}

// ─── Slot computation ────────────────────────────────────────────────────

function normalizeSettings(settings) {
  if (!settings || typeof settings !== 'object') return defaultBookingSettings();
  return {
    ...defaultBookingSettings(),
    ...settings,
    weekly: Array.isArray(settings.weekly) && settings.weekly.length === 7 ? settings.weekly : defaultWeekly(),
    exceptions: Array.isArray(settings.exceptions) ? settings.exceptions : [],
    deposit: { ...defaultDeposit(), ...(settings.deposit || {}) },
  };
}

function buildBusyBlocks({ appointments = [], holds = [], slotMinutes, bufferMinutes, now, excludeAppointmentId }) {
  const blockMs = (slotMinutes + bufferMinutes) * 60000;
  const blocks = [];
  appointments.forEach((appointment) => {
    if (!appointment) return;
    if (excludeAppointmentId && String(appointment._id) === String(excludeAppointmentId)) return;
    const status = String(appointment.status || 'pending').toLowerCase();
    if (!BOOKABLE_STATUSES.includes(status)) return;
    const startMs = new Date(appointment.date).getTime();
    if (!Number.isFinite(startMs)) return;
    blocks.push({ startMs, endMs: startMs + blockMs });
  });
  holds.forEach((hold) => {
    if (!hold) return;
    const expiresMs = hold.expiresAt ? new Date(hold.expiresAt).getTime() : 0;
    if (expiresMs && expiresMs <= now.getTime()) return;
    const startMs = new Date(hold.startAt).getTime();
    if (!Number.isFinite(startMs)) return;
    blocks.push({ startMs, endMs: startMs + blockMs });
  });
  return blocks;
}

function countOverlaps(blocks, startMs, endMs) {
  let count = 0;
  blocks.forEach((block) => {
    if (block.startMs < endMs && block.endMs > startMs) count += 1;
  });
  return count;
}

function generateDayAvailability({ settings, dateKey, now, appointments = [], holds = [], excludeAppointmentId }) {
  const normalized = normalizeSettings(settings);
  const timeZone = normalized.timezone;
  const slotMinutes = normalized.slotDurationMinutes;
  const rule = getDayRule(normalized, dateKey);
  if (rule.closed) {
    return { date: dateKey, weekday: getWeekdayForDateKey(dateKey), closed: true, open: '', close: '', isException: rule.isException, reason: rule.reason, slots: [] };
  }

  const openMin = timeToMinutes(rule.open);
  const closeMin = timeToMinutes(rule.close);
  const breakStartMin = rule.breakStart ? timeToMinutes(rule.breakStart) : null;
  const breakEndMin = rule.breakEnd ? timeToMinutes(rule.breakEnd) : null;
  const blocks = buildBusyBlocks({
    appointments,
    holds,
    slotMinutes,
    bufferMinutes: normalized.bufferMinutes,
    now,
    excludeAppointmentId,
  });
  const earliestMs = now.getTime() + normalized.minNoticeMinutes * 60000;
  const latestMs = now.getTime() + normalized.maxAdvanceDays * 86400000;
  const blockMs = (slotMinutes + normalized.bufferMinutes) * 60000;
  const slotMs = slotMinutes * 60000;
  const slots = [];

  for (let minutes = openMin; minutes + slotMinutes <= closeMin; minutes += slotMinutes) {
    const startText = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    const startAt = zonedTimeToUtc(dateKey, startText, timeZone);
    const startMs = startAt.getTime();
    if (startMs + slotMs <= now.getTime()) continue; // Past slot: never show it.
    if (breakStartMin !== null && minutes < breakEndMin && minutes + slotMinutes > breakStartMin) continue;
    const overlaps = countOverlaps(blocks, startMs, startMs + blockMs);
    const withinNotice = startMs >= earliestMs && startMs <= latestMs;
    const parallelOk = overlaps < normalized.maxParallelBookings;
    slots.push({
      start: startAt.toISOString(),
      label: startText,
      available: Boolean(withinNotice && parallelOk),
    });
  }

  return {
    date: dateKey,
    weekday: getWeekdayForDateKey(dateKey),
    closed: false,
    open: rule.open,
    close: rule.close,
    isException: rule.isException,
    reason: rule.reason,
    slots,
  };
}

function getAvailabilityDays({ settings, from, days = 14, now = new Date(), appointments = [], holds = [], excludeAppointmentId, maxDays = 31 }) {
  const normalized = normalizeSettings(settings);
  const timeZone = normalized.timezone;
  const todayKey = formatDateKey(now, timeZone);
  const startKey = isValidDateKey(from) && from >= todayKey ? from : todayKey;
  const dayCount = Math.min(Math.max(1, Number(days) || 14), maxDays);
  const result = [];
  for (let index = 0; index < dayCount; index += 1) {
    result.push(generateDayAvailability({
      settings: normalized,
      dateKey: addDaysToDateKey(startKey, index),
      now,
      appointments,
      holds,
      excludeAppointmentId,
    }));
  }
  return result;
}

function isSlotBookable({ settings, startAt, now = new Date(), appointments = [], holds = [], excludeAppointmentId }) {
  const normalized = normalizeSettings(settings);
  const startDate = new Date(startAt);
  if (!startAt || Number.isNaN(startDate.getTime())) return { ok: false, reason: 'Choisissez une date et une heure valides.' };
  const dateKey = formatDateKey(startDate, normalized.timezone);
  const day = generateDayAvailability({
    settings: normalized,
    dateKey,
    now,
    appointments,
    holds,
    excludeAppointmentId,
  });
  if (day.closed) return { ok: false, reason: 'L’entreprise est fermée à cette date.' };
  const slot = day.slots.find((item) => item.start === startDate.toISOString());
  if (!slot) return { ok: false, reason: 'Ce créneau ne fait pas partie des horaires proposés.' };
  if (!slot.available) return { ok: false, reason: 'Ce créneau n’est plus disponible. Choisissez-en un autre.' };
  return { ok: true, dateKey };
}

// ─── Deposit, refund and public helpers ───────────────────────────────────

function computeDepositMinor(settings, totalMinor) {
  const normalized = normalizeSettings(settings);
  const deposit = normalized.deposit;
  if (!deposit?.enabled || !Number.isSafeInteger(totalMinor) || totalMinor <= 0) return 0;
  let amount = deposit.type === 'fixed'
    ? Math.round(Number(deposit.value || 0) * 100)
    : Math.round((totalMinor * Number(deposit.value || 0)) / 100);
  const minMinor = Math.round(Number(deposit.minAmount || 0) * 100);
  if (minMinor > 0) amount = Math.max(amount, minMinor);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.min(amount, totalMinor);
}

function isDepositRefundable({ settings, appointmentDate, now = new Date(), rejectedByBusiness = false }) {
  if (rejectedByBusiness) return true;
  const normalized = normalizeSettings(settings);
  const windowHours = Number(normalized.deposit?.refundWindowHours ?? 24);
  const startMs = new Date(appointmentDate).getTime();
  if (!Number.isFinite(startMs)) return true;
  return now.getTime() <= startMs - windowHours * 3600000;
}

function getPublicBookingSettings(settings) {
  const normalized = normalizeSettings(settings);
  return {
    enabled: normalized.enabled,
    slotDurationMinutes: normalized.slotDurationMinutes,
    bufferMinutes: normalized.bufferMinutes,
    minNoticeMinutes: normalized.minNoticeMinutes,
    maxAdvanceDays: normalized.maxAdvanceDays,
    maxParallelBookings: normalized.maxParallelBookings,
    autoAccept: normalized.autoAccept,
    timezone: normalized.timezone,
    weekly: normalized.weekly,
    exceptions: normalized.exceptions,
    deposit: normalized.deposit,
    holdDurationMinutes: HOLD_DURATION_MINUTES,
  };
}

module.exports = {
  DEFAULT_TIMEZONE,
  HOLD_DURATION_MINUTES,
  addDaysToDateKey,
  computeDepositMinor,
  defaultBookingSettings,
  defaultDeposit,
  defaultWeekly,
  formatDateKey,
  generateDayAvailability,
  getAvailabilityDays,
  getDateTimePartsInTimeZone,
  getDayRule,
  getPublicBookingSettings,
  getWeekdayForDateKey,
  isDepositRefundable,
  isSlotBookable,
  isValidDateKey,
  normalizeBookingSettings,
  timeToMinutes,
  zonedTimeToUtc,
};
