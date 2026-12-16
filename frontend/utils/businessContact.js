export function sanitizePhoneDigits(value, maxLength = 15) {
  return String(value || '').replace(/\D/g, '').slice(0, maxLength);
}

export function getBusinessContactErrors({ phone = '', email = '' }, previous = {}) {
  const phoneValue = String(phone || '').trim();
  const emailValue = String(email || '').trim();
  const errors = {};
  if (phoneValue && phoneValue !== String(previous.phone || '').trim() && phoneValue.replace(/\D/g, '').length < 6) {
    errors.phone = 'invalidPhone';
  }
  if (emailValue && emailValue !== String(previous.email || '').trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue)) {
    errors.email = 'invalidEmail';
  }
  return errors;
}

export function appendBusinessHours(current, days, start, end, closed, isFrench) {
  const labels = isFrench ? ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const selected = labels.filter((label, index) => days.includes(index));
  if (!selected.length) return { error: 'noDays' };
  if (!closed && (!(start instanceof Date) || Number.isNaN(start.getTime()) || !(end instanceof Date) || Number.isNaN(end.getTime()))) return { error: 'invalidTime' };
  const formatTime = (date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  if (!closed && formatTime(start) === formatTime(end)) return { error: 'sameTime' };
  const line = `${selected.join(', ')}: ${closed ? (isFrench ? 'Fermé' : 'Closed') : `${formatTime(start)} - ${formatTime(end)}`}`;
  const previous = String(current || '').trim();
  if (previous.split('\n').includes(line)) return { value: previous };
  const value = previous ? `${previous}\n${line}` : line;
  if (value.length > 180) return { error: 'tooLong' };
  return { value };
}