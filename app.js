const $ = id => document.getElementById(id), KEY = 'doctor-visits.data', TAB = 'doctor-visits.current', WHO = 'doctor-visits.person';
let data = { people: [firstPerson()], types: [], visits: [] }, typeId = null, personId = null, locked = false, ready = null; // ready: a prepared backup file
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2);
const fmt = s => toDate(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const fmtTime = t => toDate('2026-01-15', t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const k in props) k in n ? n[k] = props[k] : n.setAttribute(k, props[k]);
  n.append(...kids.filter(k => k != null && k !== false && k !== '')); return n;
}
const button = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, onclick, className });
function problem(t) { $('problem').textContent = t; $('problem').hidden = !t; }

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    data = { people: [firstPerson()], types: [], visits: [] };
    if (raw) { const d = JSON.parse(raw); if (![d.types, d.visits].every(Array.isArray)) throw 0; if (!d.people?.length) d.people = [firstPerson()]; data = d; }
    typeId = localStorage.getItem(TAB); personId = localStorage.getItem(WHO); locked = false;
  } catch { locked = true; problem('Your saved appointments could not be opened. Saving is turned off so nothing gets overwritten.'); }
}
// Changes are made on a copy, so a failed save leaves the screen and storage in step.
const photoIds = d => new Set(d.visits.map(x => x.photo).filter(Boolean));
function change(fn) {
  if (locked) return false;
  const next = structuredClone(data); fn(next);
  try { localStorage.setItem(KEY, JSON.stringify(next)); }
  catch { problem('That could not be saved on this device.'); return false; }
  const keep = photoIds(next);
  for (const id of photoIds(data)) if (!keep.has(id)) photoDelete(id); // its record was deleted or its picture replaced
  data = next; ready = null; $('backup').textContent = 'Save backup';
  problem(''); draw(); return true;
}
const person = () => data.people.find(p => p.id === personId) || data.people[0];
// The primary doctor and pharmacy are recognized by name ("Primary care", "PCP", "CVS Pharmacy") and stay on screen as buttons, apart from the sorted list.
const PINNED = [/^\s*(primary|pcp)\b/i, /\bpharmac(y|ies|ist)\b/i];
const pinRank = t => { const i = PINNED.findIndex(r => r.test(t.name)); return i < 0 ? PINNED.length : i; };
const isPinned = t => pinRank(t) < PINNED.length;
const typesFor = p => data.types.filter(t => ownerOf(data, t).id === p.id).sort((a, b) => pinRank(a) - pinRank(b) || byName(a, b));
const whoFor = type => data.people.length > 1 ? ownerOf(data, type).name : ''; // only worth saying when there are several members
function pickPerson(id) { personId = id; localStorage.setItem(WHO, id); pickType('all'); }
function pickType(id) { typeId = id; localStorage.setItem(TAB, id); draw(); }

// Picture picker for a form. Nothing is stored until the form is saved.
function photoField(id) {
  let kept = id || null, fresh = null, turn = 0, busy = false;
  const img = el('img', { alt: 'Chosen picture', hidden: true }), file = el('input', { type: 'file', accept: 'image/*', hidden: true }),
    camera = el('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true }), note = el('p', { className: 'error', role: 'alert' });
  // Two buttons, because newer Android phones offer only the gallery for a plain picture input.
  const snap = button('Take photo', () => camera.click()), pick = button('Choose picture', () => file.click()), remove = button('Remove', () => { turn++; kept = fresh = null; busy = false; show(null); }, 'danger');
  const show = url => { img.hidden = !url; if (url) img.src = url; pick.textContent = 'Choose picture'; remove.hidden = !(kept || fresh); };
  show(null);
  if (kept) { const t = turn; thumbURL(kept).then(u => { if (t === turn) show(u); }); }
  file.onchange = camera.onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const t = ++turn; busy = true; note.textContent = ''; pick.textContent = 'Preparing…';
    try { const p = await shrinkPhoto(f); if (t !== turn) return; fresh = p; show(jpegURL(p.thumb)); }
    catch { if (t !== turn) return; note.textContent = 'That picture couldn’t be opened. Try another one.'; pick.textContent = 'Choose picture'; }
    busy = false;
  };
  return { node: el('div', { className: 'photo' }, 'Picture (optional)', el('div', {}, img, snap, pick, remove), file, camera, note), get kept() { return kept; }, get fresh() { return fresh; }, get busy() { return busy; } };
}
function thumb(id, text) {
  const img = el('img', { alt: '' });
  thumbURL(id).then(u => { if (u) img.src = u; });
  return el('button', { type: 'button', className: 'thumb', ariaLabel: 'View picture', onclick: e => { e.stopPropagation(); viewPhoto(id, text); } }, img);
}
async function viewPhoto(id, text) {
  const p = await photoGet(id).catch(() => null);
  if (!p) return alert('That picture couldn’t be found on this device.');
  const url = jpegURL(p.full);
  $('viewer-img').src = url; $('viewer-text').textContent = text;
  $('viewer').onclose = () => { $('viewer-img').removeAttribute('src'); URL.revokeObjectURL(url); };
  $('viewer').showModal();
}
$('viewer-close').onclick = () => $('viewer').close();

// Forms: fields are [key, label, input attributes]; save(values) returns an error message or nothing.
function form(title, fields, save, { intro, saveLabel = 'Save', extra = [], more = [], close = true, photo, setup, nodes = [] } = {}) {
  const pic = photo === undefined ? null : photoField(photo), go = el('button', { textContent: saveLabel, className: 'primary' });
  const inputs = {}, error = el('p', { className: 'error', role: 'alert' });
  const f = el('form', { noValidate: true }, el('h2', { textContent: title }), intro && el('p', { className: 'muted', textContent: intro }));
  for (const [key, label, attrs = {}] of fields) {
    const { tag = 'input', options, ...rest } = attrs, input = el(tag, rest);
    if (options) { input.append(...options.map(([v, t]) => el('option', { value: v, textContent: t }))); input.value = rest.value; }
    inputs[key] = input; f.append(el('label', {}, label, input));
  }
  f.append(...nodes);
  if (pic) f.append(pic.node);
  f.append(error, el('div', { className: 'row' }, close && button('Close', () => $('dialog').close()), go), ...extra.filter(Boolean));
  f.onsubmit = async e => {
    e.preventDefault();
    if (go.disabled) return;
    if (pic?.busy) { error.textContent = 'The picture is still being prepared. Try again in a moment.'; return; }
    const v = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value.trim()]));
    if (!pic?.fresh) { error.textContent = save(v, pic?.kept) || ''; return; }
    // Once Save is tapped the entry is kept, even if the window is closed while the picture is stored.
    const id = newId(), saving = on => { go.disabled = f.inert = on; go.textContent = on ? 'Saving…' : saveLabel; };
    saving(true);
    try { await photoPut(id, pic.fresh); }
    catch { saving(false); if (!$('dialog').open) $('dialog').showModal(); error.textContent = 'The picture couldn’t be saved, so nothing was saved yet. Try again, or remove the picture.'; return; }
    saving(false);
    const failed = save(v, id);
    if (failed) { photoDelete(id); error.textContent = failed; if (!$('dialog').open) $('dialog').showModal(); }
  };
  setup?.(inputs);
  $('dialog').replaceChildren(f, ...more);
  $('dialog').oncancel = close ? null : e => e.preventDefault();
  if (!$('dialog').open) $('dialog').showModal();
  $('dialog').scrollTop = 0;
}
async function shareFile(file) {
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] });
  const a = el('a', { href: URL.createObjectURL(file), download: file.name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const tryShare = async (file, done) => { try { await shareFile(file); done?.(); } catch (e) { if (e.name !== 'AbortError') alert('That didn’t work. Please try again.'); } };

const LINE = { autocomplete: 'off', maxLength: 120 };
const whenText = a => `${toDate(a.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}${a.time ? `, ${fmtTime(a.time)}` : ''}`;
const typeOf = a => data.types.find(t => t.id === a.typeId);
const telHref = p => 'tel:' + p.replace(/\s*(ext\.?|x)\s*/i, ',').replace(/[^\d+,;*#]/g, '');

const telLink = p => el('a', { href: telHref(p), textContent: formatPhone(p) });
// Formats while typing at the end of the box; corrections in the middle and deleting are left alone until the box is left.
const PHONE = { ...LINE, type: 'tel', placeholder: '(###) ###-####',
  oninput: e => { const i = e.target; if (!e.inputType?.startsWith('delete') && i.selectionStart === i.value.length) { const v = typingPhone(i.value); if (v !== i.value) i.value = v; } },
  onblur: e => { e.target.value = formatPhone(e.target.value); } };

function typeForm(type) {
  const owner = person().id;
  const list = el('div'), inputs = [];
  const addPlace = (value = '', number = '') => {
    const input = el('input', { ...LINE, value, placeholder: 'Office name or address' }), phone = el('input', { ...PHONE, value: formatPhone(number) });
    inputs.push({ input, phone }); const n = inputs.length;
    list.append(el('label', {}, `Address ${n} (optional)`, input));
    if (n > 1 || number) list.append(el('label', {}, `Phone for address ${n} (optional)`, phone)); // the first one normally uses the main phone
    return input;
  };
  (type && placesOf(type).length ? placesOf(type) : ['']).forEach(p => addPlace(p, type ? phoneAt(type, p) : ''));
  const more = el('div', { className: 'row' }, button('+ Add another address and phone', () => addPlace().focus()));
  form(type ? `Edit ${type.name}` : 'Add a doctor or category', [
    ['name', 'Name', { value: type?.name || '', placeholder: 'For example, Dermatologist', maxLength: 40 }],
    ['doctor', 'Doctor’s name (optional)', { ...LINE, value: type?.doctor || '' }],
    ['phone', 'Main phone (optional)', { ...PHONE, value: formatPhone(type?.phone || '') }],
    ['hours', 'Office hours and notes (optional)', { tag: 'textarea', rows: 3, maxLength: 2000, value: type?.hours || '', placeholder: 'For example, Mon to Fri 9 AM to 5 PM, closed Wed' }],
  ], v => {
    if (!v.name) return 'Enter a name.';
    v.phone = formatPhone(v.phone); v.places = []; v.phones = [];
    for (const [i, { input, phone }] of inputs.entries()) {
      const place = input.value.trim(), number = formatPhone(phone.value), same = v.places.indexOf(place);
      if (!place) { if (number) return `Enter address ${i + 1} for its phone number, or clear the number.`; continue; }
      if (same < 0) { v.places.push(place); v.phones.push(number); }
      else if (number && v.phones[same] && number !== v.phones[same]) return `Address ${i + 1} is listed twice with different phone numbers.`;
      else v.phones[same] ||= number;
    }
    v.place = v.places[0] || '';
    const id = type?.id || newId();
    if (!change(d => { if (type) Object.assign(d.types.find(t => t.id === id), v); else d.types.push({ id, personId: owner, ...v }); })) return 'That could not be saved.';
    pickType(id); $('dialog').close();
  }, {
    nodes: [list, more],
    intro: type ? 'Changes to the doctor or addresses apply to new appointments. Ones already saved stay as they are. To remove an address, clear it and its phone.' : data.people.length > 1 ? `It’s added to the Category list for ${person().name}. Other family members don’t get it.` : 'It’s added to the Category list at the top.',
    extra: type ? [data.people.length > 1 && el('div', { className: 'row' }, button('Move to another family member', () => moveForm(type))), el('div', { className: 'row' }, button(`Delete ${type.name}`, () => {
      const n = data.visits.filter(a => a.typeId === type.id).length;
      if (!confirm(`Delete ${type.name}${n ? ` and its ${n} appointment${n > 1 ? 's' : ''}` : ''}?`)) return;
      if (change(d => { d.types = d.types.filter(t => t.id !== type.id); d.visits = d.visits.filter(a => a.typeId !== type.id); })) { $('dialog').close(); pickType('all'); }
    }, 'danger'))] : [],
  });
}
function moveForm(type) {
  const from = ownerOf(data, type), others = data.people.filter(p => p.id !== from.id), n = data.visits.filter(a => a.typeId === type.id).length;
  form(`Move ${type.name}`, [['to', 'Move to', { tag: 'select', value: others[0].id, options: others.map(p => [p.id, p.name]) }]], v => {
    if (!change(d => moveType(d, type.id, v.to))) return 'That could not be saved.';
    pickPerson(v.to); pickType(type.id); $('dialog').close();
  }, { saveLabel: 'Move', intro: `This moves ${type.name} from ${from.name}, with the doctor’s details, ${n} appointment${n === 1 ? '' : 's'} and any pictures. Events already in your calendar don’t change.` });
}
// Buttons that move a member's tab right away, with the current order shown below them.
function orderButtons(id) {
  const order = el('p', { className: 'muted', role: 'status' }), move = step => { if (change(d => movePerson(d, id, step))) show(); };
  const left = button('← Move left', () => move(-1)), right = button('Move right →', () => move(1));
  const show = () => {
    const i = data.people.findIndex(p => p.id === id);
    left.disabled = i === 0; right.disabled = i === data.people.length - 1;
    order.replaceChildren('Tab order: ', ...data.people.flatMap((p, n) => [n ? ', ' : '', p.id === id ? el('b', { textContent: p.name }) : p.name]));
  };
  show(); return el('div', {}, el('h3', { textContent: 'Move this tab' }), el('div', { className: 'row' }, left, right), order);
}
function personForm(p) {
  const from = person();
  form(p ? `Edit ${p.name}` : 'Add a family member', [['name', 'Name', { ...LINE, value: p?.name || '', placeholder: 'For example, Mom', maxLength: 30 }]], v => {
    if (!v.name) return 'Enter a name.';
    if (data.people.some(x => x.id !== p?.id && x.name.toLowerCase() === v.name.toLowerCase())) return 'There is already a family member with that name.';
    const id = p?.id || newId(), names = typesFor(from).map(t => t.name);
    if (!change(d => {
      if (p) { d.people.find(x => x.id === id).name = v.name; return; }
      d.people.push({ id, name: v.name });
      d.types.push(...(names.length ? names : STARTERS).map(name => ({ id: newId(), personId: id, name, doctor: '', phone: '', place: '' })));
    })) return 'That could not be saved.';
    if (!p) pickPerson(id);
    $('dialog').close();
  }, {
    intro: p ? 'This is the name on the tab at the top.' : `They get their own tab with the same categories as ${from.name}, ready for their own doctors and appointments. You can add more categories there.`,
    extra: p && data.people.length > 1 ? [orderButtons(p.id), el('div', { className: 'row' }, button(`Delete ${p.name}`, () => {
      const ids = new Set(typesFor(p).map(t => t.id)), n = data.visits.filter(a => ids.has(a.typeId)).length;
      if (!confirm(`Delete ${p.name}, including all their doctors and ${n} appointment${n === 1 ? '' : 's'}? This can’t be undone.`)) return;
      if (change(d => { d.people = d.people.filter(x => x.id !== p.id); d.types = d.types.filter(t => !ids.has(t.id)); d.visits = d.visits.filter(a => !ids.has(a.typeId)); })) { $('dialog').close(); pickPerson(data.people[0].id); }
    }, 'danger'))] : [],
  });
}
function renameAll() {
  form(`Rename “${data.allName || 'All'}”`, [['name', 'Name', { value: data.allName || 'All', maxLength: 30 }]], v => {
    if (!change(d => { d.allName = v.name === 'All' ? '' : v.name; })) return 'That could not be saved.';
    $('dialog').close();
  }, { intro: 'This is the choice that shows every appointment together. It’s always first in the Category list. The name is the same for every family member. Leave it blank to go back to “All”.' });
}
function visitForm(visit) {
  const own = typesFor(visit ? ownerOf(data, typeOf(visit)) : person()), start = visit ? typeOf(visit) : own.find(t => t.id === typeId) || own[0], who = whoFor(start);
  form(`${visit ? 'Edit' : 'Add'} appointment${who ? ` for ${who}` : ''}`, [
    ['typeId', 'Type', { tag: 'select', value: start.id, options: own.map(t => [t.id, t.name]) }],
    ['date', 'Date', { type: 'date', value: visit?.date || '' }],
    ['time', 'Time (leave blank if you don’t remember)', { type: 'time', value: visit?.time || '' }],
    ['doctor', 'Doctor’s name (optional)', { ...LINE, value: visit ? visit.doctor : start.doctor }],
    ['place', 'Office or address (optional)', { ...LINE, value: visit ? visit.place : usualPlace(start) }],
    ['note', 'Reason for visit / notes (optional)', { tag: 'textarea', rows: 3, maxLength: 4000, value: visit?.note || '', placeholder: 'Why you’re going, questions to ask, results…' }],
  ], (v, photo) => {
    v.time = v.time.slice(0, 5);
    if (!validDate(v.date)) return 'Enter the date of the appointment.';
    if (!validTime(v.time)) return 'Enter a valid time, or leave it blank.';
    const id = visit?.id || newId();
    if (!change(d => {
      const next = { ...v, photo: photo || undefined };
      if (visit) Object.assign(d.visits.find(a => a.id === id), next); else d.visits.push({ id, ...next });
    })) return 'That could not be saved.';
    openVisit(id);
  }, {
    photo: visit?.photo || null,
    setup: f => {
      // Fill in the chosen doctor's details unless the person has typed their own.
      let last = start;
      f.typeId.onchange = () => {
        const next = data.types.find(t => t.id === f.typeId.value);
        if (f.doctor.value === '' || f.doctor.value === last.doctor) f.doctor.value = next.doctor;
        if (f.place.value === '' || placesOf(last).includes(f.place.value)) f.place.value = usualPlace(next);
        last = next; showPlaces();
      };
      // Saved addresses as buttons under the address box.
      const chips = el('div', { className: 'chips' });
      const showPlaces = () => {
        const places = placesOf(last);
        chips.replaceChildren(...(places.length > 1 ? [el('p', { className: 'muted', textContent: 'Tap the location for this visit:' }), ...places.map(p => {
          const b = button(p, () => { f.place.value = p; showPlaces(); }, f.place.value === p ? 'primary' : ''); b.setAttribute('aria-pressed', f.place.value === p); return b;
        })] : []));
      };
      f.place.oninput = showPlaces; f.place.parentNode.after(chips); showPlaces();
    },
    extra: visit ? [el('div', { className: 'row' }, button('Delete this appointment', () => {
      if (confirm('Delete this appointment?') && change(d => { d.visits = d.visits.filter(a => a.id !== visit.id); })) $('dialog').close();
    }, 'danger'))] : [],
  });
}
function openVisit(id) {
  const a = data.visits.find(a => a.id === id), type = typeOf(a), who = whoFor(type), now = new Date(), stamp = `${a.date} ${a.time}`;
  const line = (label, text) => text && el('p', { className: 'fact' }, el('small', { textContent: label }), text);
  const call = (label, p) => p && el('p', { className: 'fact' }, el('small', { textContent: label }), telLink(p));
  const box = [el('h2', { textContent: type.name }), el('p', { className: 'when', textContent: whenText(a) }), line('For', who), line('Doctor', a.doctor), line('Where', a.place),
    call('Phone for this location', phoneAt(type, a.place)), call(mainPhoneLabel(type), type.phone), line('Office hours and notes', type.hours), line('Reason for visit / notes', a.note)];
  if (a.photo) box.push(thumb(a.photo, `${type.name}, ${whenText(a)}`));
  if (isUpcoming(a, now)) {
    const mark = () => change(d => { d.visits.find(x => x.id === id).added = stamp; });
    const before = googleDayBefore(a, type, now, a.time && fmtTime(a.time), who);
    const link = (text, href, cls = '') => el('a', { className: `button ${cls}`, href, target: '_blank', rel: 'noopener', textContent: text, onclick: mark });
    box.push(el('h3', { textContent: 'Calendar reminder' }),
      a.added && el('p', { className: 'muted', textContent: a.added === stamp ? 'You opened the calendar for this appointment. Make sure you saved it there.' : 'The date or time changed after you added this to your calendar. Add it again and delete the old event.' }),
      el('div', { className: 'row' }, link('Add to Google Calendar', googleVisit(a, type, who), 'primary')),
      before && el('div', { className: 'row' }, link('Also remind me the day before', before)),
      el('div', { className: 'row' }, button('Calendar file (Apple, Samsung)', () => tryShare(new File([makeICS(a, type, now, who)], 'appointment.ics', { type: 'text/calendar' }), mark))),
      el('p', { className: 'muted', textContent: `The ${who ? 'family member’s name, ' : ''}visit type, doctor, place and time go to your calendar. Your notes and picture don’t.` }));
  }
  box.push(el('div', { className: 'row' }, button('Edit', () => visitForm(a)), button('Close', () => $('dialog').close())));
  $('dialog').replaceChildren(...box.filter(Boolean));
  if (!$('dialog').open) $('dialog').showModal();
  $('dialog').scrollTop = 0;
}

// The category list is built once and only its options change, so it keeps its place while in use.
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
const picker = el('select', { onchange: () => pickType(picker.value) });
const pins = el('div', { className: 'pins' });
$('tabs').before(pins);
$('tabs').append(el('label', {}, 'Category', picker), button('+ Add', () => typeForm(), 'add'));
function drawPicker(list, chosen) {
  const pinned = list.filter(isPinned), on = pinned.some(t => t.id === chosen);
  pins.hidden = !pinned.length;
  pins.replaceChildren(...pinned.map(t => { const b = button(t.name, () => pickType(t.id), t.id === chosen ? 'primary' : ''); b.setAttribute('aria-pressed', t.id === chosen); return b; }));
  picker.replaceChildren(...(on ? [el('option', { value: '', textContent: 'Choose…', disabled: true })] : []),
    ...[{ id: 'all', name: data.allName || 'All' }, ...list.filter(t => !isPinned(t))].map(x => el('option', { value: x.id, textContent: x.name })));
  picker.value = on ? '' : chosen;
}

function draw() {
  const who = person(), own = typesFor(who), type = own.find(t => t.id === typeId) || null, now = new Date(); // null means the All view
  const tab = (id, name, on) => { const b = button(name, () => pickPerson(id), on ? 'primary' : ''); b.setAttribute('aria-pressed', on); return b; };
  $('people').replaceChildren(...data.people.map(p => tab(p.id, p.name, p === who)), button('+ Family member', () => personForm(), 'add'));
  drawPicker(own, type?.id || 'all');
  const add = button('Add appointment', () => visitForm(), 'primary');
  if (type) $('head').replaceChildren(el('h1', { textContent: type.name }),
    ...[type.doctor && el('p', { className: 'muted', textContent: type.doctor }), type.phone && el('p', { className: 'muted' }, type.phones?.some(Boolean) && 'Main phone: ', telLink(type.phone)),
      ...placesOf(type).map(p => el('p', { className: 'muted' }, p, phoneAt(type, p) && el('br'), phoneAt(type, p) && telLink(phoneAt(type, p)))), type.hours && el('p', { className: 'fact' }, el('small', { textContent: 'Office hours and notes' }), type.hours)].filter(Boolean),
    el('div', { className: 'row' }, add), el('div', { className: 'row' }, button('Rename or edit', () => typeForm(type))));
  else $('head').replaceChildren(el('h1', { textContent: data.people.length > 1 ? who.name : data.allName || 'Doctor Visits' }),
    el('div', { className: 'row' }, own.length ? add : button('Add a doctor or category', () => typeForm(), 'primary')), el('div', { className: 'row' }, button(`Edit “${who.name}”`, () => personForm(who)), button(`Rename “${data.allName || 'All'}”`, renameAll)));

  const shown = new Set((type ? [type] : own).map(t => t.id)), list = data.visits.filter(a => shown.has(a.typeId)).sort(newest), today = iso(now);
  const days = a => Math.round((toDate(a.date) - toDate(today)) / 864e5);
  const tag = a => el('span', { className: `tag ${days(a) <= 7 ? 'soon' : 'ok'}`, textContent: days(a) === 0 ? 'Today' : days(a) === 1 ? 'Tomorrow' : `In ${days(a)} days` });
  $('history').replaceChildren(list.length ? el('table', {}, el('thead', {}, el('tr', {}, ...['Date', 'Time', 'Reason for Visit/Notes'].map(t => el('th', { scope: 'col', textContent: t })))),
    el('tbody', {}, ...list.map(a => el('tr', { onclick: () => openVisit(a.id) },
      el('td', {}, el('button', { type: 'button', textContent: fmt(a.date) })), el('td', { textContent: a.time ? fmtTime(a.time) : '–' }),
      el('td', { className: 'note' }, isUpcoming(a, now) && tag(a), !type && el('b', { textContent: typeOf(a).name }), (!type || a.doctor !== type.doctor) && a.doctor && el('small', { textContent: a.doctor }), a.note && el('div', { textContent: a.note }), a.photo && thumb(a.photo, `${typeOf(a).name}, ${whenText(a)}`))))))
    : el('p', { className: 'empty', textContent: 'No appointments yet. They will be listed here, newest first.' }));
}

// Phones only open the share menu right after a tap. If preparing took too long, a second tap saves the file.
async function makeBackup() {
  const parts = [JSON.stringify({ format: 'doctor-visits-backup', ...data }).slice(0, -1), ',"pictures":{']; let n = 0, missing = 0;
  for (const id of photoIds(data)) {
    const p = await photoGet(id);
    if (!p) { missing++; continue; }
    parts.push(new Blob([(n++ ? ',' : '') + JSON.stringify(id) + ':' + JSON.stringify({ full: await toBase64(p.full), thumb: await toBase64(p.thumb) })]));
  }
  return { missing, file: new File([...parts, '}}'], `doctor-visits-backup-${iso(new Date())}.txt`, { type: 'text/plain' }) };
}
$('backup').onclick = async () => {
  const b = $('backup');
  try {
    if (!ready) { b.disabled = true; b.textContent = 'Preparing…'; ready = await makeBackup(); }
    b.disabled = false; b.textContent = 'Save backup file';
    const { file, missing } = ready;
    await shareFile(file);
    ready = null; b.textContent = 'Save backup';
    if (missing) alert(`${missing} picture(s) couldn’t be found and aren’t in this backup.`);
  } catch (e) {
    b.disabled = false;
    if (e.name === 'NotAllowedError' && ready) return alert('Your backup is ready. Tap “Save backup file” to save it.');
    ready = null; b.textContent = 'Save backup';
    if (e.name !== 'AbortError') alert('The backup didn’t work. Please try again.');
  }
};
async function restore(text) {
  const next = readBackup(text), pictures = JSON.parse(text).pictures || {}, had = photoIds(data), added = [];
  if (data.visits.length && !confirm('Replace everything in the app with this backup?')) return;
  const undo = () => added.forEach(id => { if (!had.has(id)) photoDelete(id); });
  try {
    for (const id of photoIds(next)) {
      if (Object.hasOwn(pictures, id)) { await photoPut(id, { full: fromBase64(pictures[id].full), thumb: fromBase64(pictures[id].thumb) }); added.push(id); thumbs.delete(id); }
      else if (!await photoGet(id)) for (const x of next.visits) if (x.photo === id) delete x.photo;
    }
  } catch { undo(); throw new Error('The pictures couldn’t be restored, so nothing was changed.'); }
  if (!change(d => Object.assign(d, next))) { undo(); return; }
  return `Backup restored with ${next.visits.length} appointment(s) and ${photoIds(next).size} picture(s).`;
}
$('csv').onclick = () => tryShare(new File([toCSV(data)], `doctor-visits-${iso(new Date())}.csv`, { type: 'text/csv' }));
$('restore').onclick = () => $('file').click();
$('file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { const msg = await restore(await f.text()); if (msg) alert(msg); } catch (err) { alert(err.message); }
};
load();
if (!locked && !data.version) change(d => { d.version = 1; d.types.push(...STARTERS.map(name => ({ id: newId(), name, doctor: '', phone: '', place: '' }))); });
draw();
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('dialog').open) draw(); });
addEventListener('storage', () => { load(); draw(); });
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
