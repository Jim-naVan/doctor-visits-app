// Pure date and file logic. Dates are "YYYY-MM-DD" and times "HH:MM" (or "" if unknown), in local time.
const p2 = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const toDate = (s, t = '12:00') => { const [y, m, d] = s.split('-').map(Number), [h, n] = t.split(':').map(Number); return new Date(y, m - 1, d, h, n); };
const validDate = s => typeof s === 'string' && /^(19|20)\d\d-\d\d-\d\d$/.test(s) && iso(toDate(s)) === s;
const validTime = s => s === '' || (typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s));
const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
const STARTERS = ['Primary care', 'Dentist', 'Eye doctor', 'Gastroenterologist', 'Gynecologist'];

// US numbers are shown as (###) ###-####, keeping any extension. Anything else, such as a foreign number, stays as typed.
function formatPhone(s) {
  s = s.trim();
  const m = /^(?:\+?1[\s.-]*)?\(?([2-9]\d\d)\)?[\s.-]*(\d{3})[\s.-]*(\d{4})(?:\s*((?:x|ext|[,;#]).*))?$/i.exec(s);
  if (m) return `(${m[1]}) ${m[2]}-${m[3]}${m[4] ? ` ${m[4]}` : ''}`;
  const d = s.replace(/\D/g, '');
  return d.length === 7 && /^[\d\s().-]+$/.test(s) ? `${d.slice(0, 3)}-${d.slice(3)}` : s; // no area code
}
// The same shape while a number is still being typed.
function typingPhone(s) {
  const d = s.replace(/\D/g, '');
  if (!/^\+?[\d\s().-]*$/.test(s)) return s;
  if (/^1\d{10}$/.test(d)) return formatPhone(s);
  if (s.includes('+') || /^[01]/.test(d) || d.length < 4) return s;
  if (d.length > 10) return d;
  const shaped = `(${d.slice(0, 3)}) ${d.slice(3, 6)}${d.length > 6 ? `-${d.slice(6)}` : ''}`;
  return s.startsWith(shaped) ? s : shaped; // keeps a space or dash just typed, for example before an extension
}

// Every category belongs to a family member. Ones saved before there were members have no personId and belong to the first.
const firstPerson = () => ({ id: 'me', name: 'Me' });
const ownerOf = (d, t) => d.people.find(p => p.id === t.personId) || d.people[0];

// Moves a member's tab one place. Categories without a personId go by "first member", so they are tied to their owner before the order changes.
function movePerson(d, id, step) {
  const i = d.people.findIndex(p => p.id === id), j = i + step;
  if (i < 0 || j < 0 || j >= d.people.length) return;
  for (const t of d.types) t.personId = ownerOf(d, t).id;
  [d.people[i], d.people[j]] = [d.people[j], d.people[i]];
}

// A doctor can have several addresses. Records from before that have a single "place".
const placesOf = t => t.places || (t.place ? [t.place] : []);
// Each address can have its own phone, kept at the same position in "phones". "phone" is the main one.
const phoneAt = (t, place) => t.phones?.[placesOf(t).indexOf(place)] || '';
const mainPhoneLabel = t => t.phones?.some(Boolean) ? 'Main phone' : 'Phone';
// With several locations nothing is assumed, so a wrong address can't slip into an appointment.
const usualPlace = t => { const p = placesOf(t); return p.length === 1 ? p[0] : ''; };

// Gives a category and its appointments to another member. If they already have one with that name, the two are
// combined, unless both have different doctor details: then both are kept, so nothing is lost.
function moveType(d, id, personId) {
  const type = d.types.find(t => t.id === id), key = t => t.name.trim().toLowerCase();
  const parts = [t => t.doctor, t => formatPhone(t.phone), t => t.hours || '', t => placesOf(t).length ? JSON.stringify(placesOf(t).map(p => [p, formatPhone(phoneAt(t, p))])) : ''];
  const twin = d.types.find(t => t.id !== id && ownerOf(d, t).id === personId && key(t) === key(type) && parts.every(f => !f(t) || !f(type) || f(t) === f(type)));
  type.personId = personId;
  if (!twin) return;
  for (const k of ['doctor', 'phone', 'hours']) if (!type[k] && twin[k]) type[k] = twin[k];
  if (!placesOf(type).length && placesOf(twin).length) Object.assign(type, { place: twin.place, places: placesOf(twin), phones: placesOf(twin).map(p => phoneAt(twin, p)) });
  for (const a of d.visits) if (a.typeId === twin.id) a.typeId = id;
  d.types = d.types.filter(t => t !== type).map(t => t === twin ? type : t); // takes the other one's position
}

const at = a => `${a.date}T${a.time || '00:00'}`;
const newest = (a, b) => at(a) < at(b) ? 1 : at(a) > at(b) ? -1 : 0;
// An appointment without a time stays upcoming until the day is over.
const isUpcoming = (a, now) => a.time ? toDate(a.date, a.time) >= now : a.date >= iso(now);

const compact = s => s.replace(/[-:]/g, '');
function span(a) { // calendar start and end: one hour, or the whole day when there is no time
  if (!a.time) return [compact(a.date), compact(addDays(a.date, 1))];
  const [y, m, d] = a.date.split('-').map(Number), [h, n] = a.time.split(':').map(Number), e = new Date(Date.UTC(y, m - 1, d, h + 1, n));
  return [`${compact(a.date)}T${compact(a.time)}00`, `${e.getUTCFullYear()}${p2(e.getUTCMonth() + 1)}${p2(e.getUTCDate())}T${p2(e.getUTCHours())}${p2(e.getUTCMinutes())}00`];
}
// Notes are left out on purpose: only the visit type, doctor, place, time and (with several members) who it is for go to a calendar.
const eventTitle = (a, type, who) => `${who ? `${who}: ` : ''}${type.name} appointment${a.doctor ? ` (${a.doctor})` : ''}`;
function google(text, dates, place) {
  const q = new URLSearchParams({ action: 'TEMPLATE', text, dates: dates.join('/') });
  if (place) q.set('location', place);
  return 'https://calendar.google.com/calendar/render?' + q;
}
const googleVisit = (a, type, who) => google(eventTitle(a, type, who), span(a), a.place);
// A separate event at 9 AM the day before, or null when that moment has passed.
function googleDayBefore(a, type, now, timeText, who) {
  const day = addDays(a.date, -1);
  if (toDate(day, '09:00') <= now) return null;
  return google(`Tomorrow${timeText ? ` at ${timeText}` : ''}: ${eventTitle(a, type, who)}`, span({ date: day, time: '09:00' }).map((s, i) => i ? s.replace(/T.*/, 'T093000') : s), a.place);
}
function makeICS(a, type, now = new Date(), who) {
  const esc = s => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n'), title = eventTitle(a, type, who), [s, e] = span(a), day = a.time ? '' : ';VALUE=DATE';
  const alarm = t => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(title)}`, `TRIGGER:${t}`, 'END:VALARM'];
  const fold = line => { let out = '', size = 0; for (const c of line) { const n = new TextEncoder().encode(c).length; if (size + n > 74) { out += '\r\n '; size = 1; } out += c; size += n; } return out; };
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Doctor Visits//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', `UID:${a.id}-${compact(at(a))}@doctor-visits`,
    `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART${day}:${s}`, `DTEND${day}:${e}`, `SUMMARY:${esc(title)}`, ...(a.place ? [`LOCATION:${esc(a.place)}`] : []),
    ...(a.time ? [...alarm('-P1D'), ...alarm('-PT2H')] : alarm('-PT15H')), 'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
function toCSV(data) {
  const q = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
  return '\uFEFF' + [['Date', 'Time', 'Family member', 'Type', 'Doctor', 'Place', 'Reason for Visit/Notes'], ...[...data.visits].sort(newest).map(a => {
    const type = data.types.find(t => t.id === a.typeId);
    return [a.date, a.time, ownerOf(data, type).name, type.name, a.doctor, a.place, a.note]; })].map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
}
function readBackup(text) {
  const bad = () => { throw new Error('That file isn’t a backup from this app.'); };
  let d; try { d = JSON.parse(text); } catch { bad(); }
  if (d?.format !== 'doctor-visits-backup' || ![d.types, d.visits].every(Array.isArray)) bad();
  const str = s => typeof s === 'string', ids = new Set(d.types.map(t => t.id));
  const people = d.people ?? [firstPerson()], members = new Set(Array.isArray(people) ? people.map(p => p?.id) : []);
  const good = members.size && members.size === people.length && people.every(p => str(p?.id) && str(p.name))
    && d.types.every(t => (t.personId == null || members.has(t.personId)) && [t.id, t.name, t.doctor, t.phone, t.place].every(str) && (t.places == null || (Array.isArray(t.places) && t.places.every(str))) && (t.phones == null || (Array.isArray(t.phones) && t.phones.every(str))) && (t.hours == null || str(t.hours)))
    && d.visits.every(a => [a.id, a.doctor, a.place, a.note].every(str) && ids.has(a.typeId) && validDate(a.date) && validTime(a.time) && (a.photo == null || str(a.photo)));
  if (!good) throw new Error('That backup is damaged, so nothing was changed.');
  return { version: 1, people, types: d.types, visits: d.visits, allName: str(d.allName) ? d.allName.slice(0, 30) : '' };
}
if (typeof module !== 'undefined') module.exports = { iso, toDate, validDate, validTime, addDays, STARTERS, newest, isUpcoming, span, googleVisit, googleDayBefore, makeICS, toCSV, readBackup, placesOf, usualPlace, phoneAt, mainPhoneLabel, firstPerson, ownerOf, movePerson, moveType, formatPhone, typingPhone };
