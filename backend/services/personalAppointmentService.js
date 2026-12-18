const PERSONAL_STATUSES = ['planned', 'completed', 'cancelled'];
const PERSONAL_REMINDER_OPTIONS = [0, 15, 30, 60, 1440];

function invalidPersonalAppointment(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function boundedText(value, maxLength, label) {
  const text = String(value ?? '').trim();
  if (text.length > maxLength) {
    throw invalidPersonalAppointment(`${label} ne doit pas dépasser ${maxLength} caractères.`);
  }
  return text;
}

function parseStartAt(value) {
  if (value === undefined || value === null || value === '') {
    throw invalidPersonalAppointment('La date et l’heure du rendez-vous sont requises.');
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw invalidPersonalAppointment('La date et l’heure du rendez-vous sont invalides.');
  }
  return date;
}

function parseDurationMinutes(value) {
  if (value === undefined || value === null || value === '') return 60;
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440) {
    throw invalidPersonalAppointment('La durée doit être comprise entre 5 et 1440 minutes.');
  }
  return minutes;
}

function parseVideoLink(value) {
  const text = boundedText(value, 500, 'Le lien visio');
  if (!text) return '';
  try {
    const url = new URL(text);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) {
      throw new Error('Invalid video link');
    }
  } catch (_) {
    throw invalidPersonalAppointment('Le lien visio doit être une adresse http ou https valide.');
  }
  return text;
}

function parseReminderMinutes(value) {
  if (value === undefined || value === null || value === '') return 0;
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || !PERSONAL_REMINDER_OPTIONS.includes(minutes)) {
    throw invalidPersonalAppointment('Le délai de rappel est invalide.');
  }
  return minutes;
}

function parseStatus(value) {
  const status = String(value || '').trim().toLowerCase();
  if (!PERSONAL_STATUSES.includes(status)) {
    throw invalidPersonalAppointment('Statut de rendez-vous invalide.');
  }
  return status;
}

function normalizePersonalAppointmentInput(input = {}, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidPersonalAppointment('Données du rendez-vous invalides.');
  }

  const output = {};
  if (!partial || input.title !== undefined) {
    const title = boundedText(input.title, 120, 'L’intitulé');
    if (!title) throw invalidPersonalAppointment('L’intitulé du rendez-vous est requis.');
    output.title = title;
  }
  if (!partial || input.startAt !== undefined) {
    output.startAt = parseStartAt(input.startAt);
  }
  if (!partial || input.location !== undefined) {
    output.location = boundedText(input.location, 200, 'Le lieu');
  }
  if (!partial || input.videoLink !== undefined) {
    output.videoLink = parseVideoLink(input.videoLink);
  }
  if (!partial || input.notes !== undefined) {
    output.notes = boundedText(input.notes, 1000, 'Les notes');
  }
  if (!partial || input.durationMinutes !== undefined) {
    output.durationMinutes = parseDurationMinutes(input.durationMinutes);
  }
  if (!partial || input.reminderMinutesBefore !== undefined) {
    output.reminderMinutesBefore = parseReminderMinutes(input.reminderMinutesBefore);
  }
  if (partial && input.status !== undefined) {
    output.status = parseStatus(input.status);
  }
  if (partial && !Object.keys(output).length) {
    throw invalidPersonalAppointment('Aucune modification fournie.');
  }
  return output;
}

function serializePersonalAppointment(doc) {
  const source = typeof doc?.toObject === 'function' ? doc.toObject() : (doc || {});
  const reminderMinutesBefore = Number(source.reminderMinutesBefore);
  return {
    id: String(source._id || source.id || ''),
    kind: 'personal',
    title: String(source.title || ''),
    startAt: source.startAt ? new Date(source.startAt).toISOString() : null,
    durationMinutes: Number(source.durationMinutes) || 60,
    location: String(source.location || ''),
    videoLink: String(source.videoLink || ''),
    notes: String(source.notes || ''),
    reminderMinutesBefore: PERSONAL_REMINDER_OPTIONS.includes(reminderMinutesBefore) ? reminderMinutesBefore : 0,
    status: PERSONAL_STATUSES.includes(source.status) ? source.status : 'planned',
    createdAt: source.createdAt ? new Date(source.createdAt).toISOString() : null,
    updatedAt: source.updatedAt ? new Date(source.updatedAt).toISOString() : null,
  };
}

function serializeAgendaAppointment(doc) {
  const source = typeof doc?.toObject === 'function' ? doc.toObject() : (doc || {});
  const company = source.companyId && typeof source.companyId === 'object' && !source.companyId._bsontype
    ? source.companyId
    : null;
  const selections = Array.isArray(source.serviceSelections) && source.serviceSelections.length
    ? source.serviceSelections
    : source.serviceSelection ? [source.serviceSelection] : [];
  const serviceNames = [...new Set(selections.map((item) => String(item?.name || '').trim()).filter(Boolean))];
  const location = [...new Set([company?.location, company?.neighborhood, company?.city]
    .map((part) => String(part || '').trim())
    .filter(Boolean))].join(', ');
  return {
    id: String(source._id || source.id || ''),
    kind: 'goon',
    title: serviceNames.join(', ') || String(source.message || '').trim(),
    companyId: company ? String(company._id || '') : String(source.companyId || ''),
    companyName: String(company?.name || ''),
    companyLogo: String(company?.logo || ''),
    location,
    date: source.date || null,
    status: String(source.status || 'pending'),
    message: String(source.message || ''),
    createdAt: source.createdAt ? new Date(source.createdAt).toISOString() : null,
  };
}

module.exports = {
  PERSONAL_STATUSES,
  PERSONAL_REMINDER_OPTIONS,
  normalizePersonalAppointmentInput,
  serializePersonalAppointment,
  serializeAgendaAppointment,
};
