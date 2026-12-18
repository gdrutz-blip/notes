// What the app knows about items, notes, sections and contacts, and every
// action that changes them. No DOM here, so it can be tested on its own.

import * as store from './store.js';
import { uid, todayStr, PAGE_NAMES, TOP_NAMES } from './util.js';

// ---------- defaults ----------

const KEY_NAMES = {
  phone: 'Phone',
  computer: 'Computer',
  errands: 'Errands',
  waiting: 'Waiting on',
  someday: 'Someday/Maybe',
};

export const KEY_LABELS = {
  phone: 'Phone (calls and texts)',
  waiting: 'Waiting on',
  errands: 'Errands (Personal only)',
  someday: 'Someday/Maybe',
  computer: 'Computer',
};

export const PAGE_KEYS = {
  personal: ['phone', 'computer', 'errands', 'waiting', 'someday'],
  teaching: ['phone', 'computer', 'waiting', 'someday'],
  reference: [],
};

export const DEFAULT_SHORTCUTS = { phone: ['p', 'c'], waiting: ['w'], errands: ['e'], someday: ['s'], computer: ['m'] };

function sec(id, page, name, order, extra = {}) {
  return { id, type: 'section', page, name, order, parentId: null, ...extra };
}

export function defaultSections() {
  const P = 'personal';
  const T = 'teaching';
  return [
    sec('d-personal-phone', P, 'Phone', 1, { key: 'phone' }),
    sec('d-personal-computer', P, 'Computer', 2, { key: 'computer' }),
    sec('d-personal-errands', P, 'Errands', 3, { key: 'errands' }),
    sec('d-personal-waiting', P, 'Waiting on', 4, { key: 'waiting' }),
    sec('d-personal-someday', P, 'Someday/Maybe', 5, { key: 'someday' }),
    sec('d-personal-someday-house', P, 'House', 1, { parentId: 'd-personal-someday' }),
    sec('d-personal-someday-reading', P, 'Reading', 2, { parentId: 'd-personal-someday' }),
    sec('d-personal-someday-shopping', P, 'Shopping', 3, { parentId: 'd-personal-someday' }),
    sec('d-personal-shopping', P, 'Shopping', 6, { key: 'shopping' }),
    sec('d-personal-shopping-costco', P, 'Costco', 1, { parentId: 'd-personal-shopping' }),
    sec('d-personal-shopping-grocery', P, 'Grocery', 2, { parentId: 'd-personal-shopping' }),
    sec('d-personal-shopping-dollar', P, 'Dollar store', 3, { parentId: 'd-personal-shopping' }),
    sec('d-personal-shopping-amazon', P, 'Amazon', 4, { parentId: 'd-personal-shopping' }),
    sec('d-personal-deb', P, '@Deb', 7),
    sec('d-teaching-phone', T, 'Phone', 1, { key: 'phone' }),
    sec('d-teaching-computer', T, 'Computer', 2, { key: 'computer' }),
    sec('d-teaching-waiting', T, 'Waiting on', 3, { key: 'waiting' }),
    sec('d-teaching-someday', T, 'Someday/Maybe', 4, { key: 'someday' }),
    sec('d-teaching-someday-po', T, 'Next purchase order', 1, { parentId: 'd-teaching-someday' }),
    sec('d-teaching-deedra', T, '@Deedra', 5),
    { id: 'setting-shortcuts', type: 'setting', value: DEFAULT_SHORTCUTS },
  ];
}

export async function seedDefaults() {
  return store.seed(defaultSections());
}

// ---------- queries ----------

export const today = () => todayStr();

export function shortcuts() {
  const s = store.get('setting-shortcuts');
  return { ...DEFAULT_SHORTCUTS, ...(s?.value || {}) };
}

export function sections(page) {
  return store.all('section').filter((s) => s.page === page).sort(byOrder);
}

export function topSections(page) {
  return sections(page).filter((s) => !s.parentId || !store.get(s.parentId));
}

export function subsections(parentId) {
  return store.all('section').filter((s) => s.parentId === parentId).sort(byOrder);
}

export function byOrder(a, b) {
  return (a.order ?? 0) - (b.order ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0) || (a.id < b.id ? -1 : 1);
}

export function sectionLabel(s) {
  if (!s) return '';
  const parent = s.parentId && store.get(s.parentId);
  return parent ? `${parent.name} › ${s.name}` : s.name;
}

export function isTickled(it, t = today()) {
  return !!(it.showOn && it.showOn > t);
}

// Active = not done and not waiting in Tickler.
export function activeItems(page, sectionId, t = today()) {
  return store
    .all('item')
    .filter((i) => i.page === page && !i.done && !isTickled(i, t) && effectiveSection(i) === (sectionId || null))
    .sort(byOrder);
}

// An item whose section was deleted (e.g. on another device) shows at the top of its page.
export function effectiveSection(i) {
  if (!i.sectionId) return null;
  const s = store.get(i.sectionId);
  return s && s.page === i.page ? i.sectionId : null;
}

export function ticklerItems(page, t = today()) {
  return store
    .all('item')
    .filter((i) => i.page === page && !i.done && isTickled(i, t))
    .sort((a, b) => (a.showOn < b.showOn ? -1 : a.showOn > b.showOn ? 1 : byOrder(a, b)));
}

export function doneItems(page) {
  return store
    .all('item')
    .filter((i) => i.page === page && i.done)
    .sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
}

export function sectionCount(s, t = today()) {
  let n = s.page === 'reference' ? notesIn(s.id).length : activeItems(s.page, s.id, t).length;
  for (const sub of subsections(s.id)) n += sectionCount(sub, t);
  return n;
}

export function notesIn(sectionId) {
  return store
    .all('note')
    .filter((n) => effectiveNoteSection(n) === (sectionId || null))
    .sort(byOrder);
}

export function effectiveNoteSection(n) {
  if (!n.sectionId) return null;
  const s = store.get(n.sectionId);
  return s && s.page === 'reference' ? n.sectionId : null;
}

export function focusList() {
  return [...store.all('item').filter((i) => i.starred && !i.done), ...store.all('note').filter((n) => n.starred)].sort(
    (a, b) => (a.starredAt || 0) - (b.starredAt || 0)
  );
}

export function stepCounts(it) {
  const steps = it.steps || [];
  return { total: steps.length, done: steps.filter((s) => s.done).length };
}

export function isProject(it) {
  return (it.steps || []).length > 0;
}

export function sectionByKey(page, key) {
  return sections(page).find((s) => s.key === key) || null;
}

export function contacts() {
  return store.all('contact').sort((a, b) => a.name.localeCompare(b.name));
}

// Find a contact mentioned in a title: whole name, or first name as first word.
export function contactFor(title) {
  const t = (title || '').toLowerCase();
  if (!t) return null;
  const first = t.split(/\s+/)[0];
  let best = null;
  for (const c of contacts()) {
    const n = c.name.toLowerCase().trim();
    if (!n) continue;
    const re = new RegExp(`(^|\\W)${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|\\W)`);
    if (re.test(t)) {
      if (!best || n.length > best.name.length) best = c;
    } else if (!best && n.split(/\s+/)[0] === first) {
      best = c;
    }
  }
  return best;
}

// ---------- capture parsing ----------

const norm = (s) => s.replace(/^@/, '').trim().toLowerCase();

export function matchSection(page, token, rest = '') {
  const tok = norm(token);
  if (!tok) return null;
  const cands = sections(page).filter((s) => norm(s.name).startsWith(tok));
  if (!cands.length) return null;
  cands.sort((a, b) => {
    const ea = norm(a.name) === tok ? 0 : 1;
    const eb = norm(b.name) === tok ? 0 : 1;
    if (ea !== eb) return ea - eb;
    const ta = a.parentId ? 1 : 0;
    const tb = b.parentId ? 1 : 0;
    if (ta !== tb) return ta - tb;
    return byOrder(a, b);
  });
  // Prefer a section whose full (multi-word) name matches more of the text.
  const restL = rest.toLowerCase();
  let best = cands[0];
  let consumed = '';
  for (const s of cands) {
    const n = norm(s.name);
    if (n.length > tok.length && n.startsWith(tok)) {
      const extra = n.slice(tok.length); // e.g. " store"
      if (extra.startsWith(' ') && (restL + ' ').startsWith(extra.trim() + ' ') && extra.trim().length > consumed.length) {
        best = s;
        consumed = extra.trim();
      }
    }
  }
  return { section: best, consumed: consumed ? rest.slice(0, consumed.length) : '' };
}

// Works out where a line of text goes and what its title is.
// Returns { title, dest, label } where dest is
//   { page, sectionId: null }              top of the page
//   { page, sectionId }                    an existing section
//   { page, newName }                      a section that will be created
//   { page, key }                          a shortcut section that has to be recreated
export function parseLine(page, text) {
  const raw = (text || '').replace(/^\s+/, '');
  const top = { page, sectionId: null };
  const topLabel = `→ ${TOP_NAMES[page]}`;
  let m = raw.match(/^@(\S+)(?:\s+([\s\S]*))?$/);
  if (m) {
    const token = m[1];
    let rest = m[2] || '';
    const found = matchSection(page, token, rest);
    if (found) {
      if (found.consumed) rest = rest.slice(found.consumed.length).replace(/^\s+/, '');
      return { title: rest, dest: { page, sectionId: found.section.id }, label: `→ ${sectionLabel(found.section)}`, prefixed: true };
    }
    const name = '@' + token;
    return { title: rest, dest: { page, newName: name }, label: `New section: ${name}`, prefixed: true, isNew: true };
  }
  m = raw.match(/^([A-Za-z])\s+([\s\S]*)$/);
  if (m && PAGE_KEYS[page].length) {
    const letter = m[1].toLowerCase();
    const sc = shortcuts();
    const key = PAGE_KEYS[page].find((k) => (sc[k] || []).includes(letter));
    if (key) {
      const s = sectionByKey(page, key);
      const title = m[2];
      if (s) return { title, dest: { page, sectionId: s.id }, label: `→ ${s.name}`, prefixed: true };
      return { title, dest: { page, key }, label: `→ ${KEY_NAMES[key]}`, prefixed: true };
    }
  }
  return { title: raw, dest: top, label: topLabel, prefixed: false };
}

// Preview text for the pill next to a capture bar.
export function previewLabel(page, text) {
  if (!text.trim()) return '';
  const main = text.split('>>')[0];
  if (page === 'reference') {
    const first = main.split('\n')[0];
    return parseLine(page, first).label;
  }
  return parseLine(page, main).label;
}

// Turns a parsed destination into a real section id, creating sections as needed.
// Returns { sectionId, created: [records] }.
export function resolveDest(dest) {
  if (dest.sectionId !== undefined && dest.newName === undefined && dest.key === undefined) {
    return { sectionId: dest.sectionId, created: [] };
  }
  const order = Math.max(0, ...topSections(dest.page).map((s) => s.order || 0)) + 1;
  if (dest.key) {
    const s = { id: uid('s'), type: 'section', page: dest.page, name: KEY_NAMES[dest.key], key: dest.key, parentId: null, order };
    return { sectionId: s.id, created: [s] };
  }
  const s = { id: uid('s'), type: 'section', page: dest.page, name: dest.newName, parentId: dest.parentId || null, order };
  return { sectionId: s.id, created: [s] };
}

export function topOrder(page, sectionId, type = 'item') {
  const list =
    type === 'note'
      ? store.all('note').filter((n) => effectiveNoteSection(n) === (sectionId || null))
      : store.all('item').filter((i) => i.page === page && !i.done && effectiveSection(i) === (sectionId || null));
  if (!list.length) return 0;
  return Math.min(...list.map((i) => i.order ?? 0)) - 1;
}

// ---------- actions ----------

function newItem(page, sectionId, title, extra = {}) {
  return {
    id: uid('i'),
    type: 'item',
    page,
    sectionId: sectionId || null,
    title: title.trim(),
    note: '',
    steps: [],
    followUps: [],
    order: topOrder(page, sectionId),
    done: false,
    ...extra,
  };
}

// Builds the records for one capture line (does not save).
function buildItem(page, line) {
  const parts = line.split('>>').map((p) => p.trim());
  const main = parts.shift();
  const followUps = parts.filter(Boolean);
  const parsed = parseLine(page, main);
  if (!parsed.title.trim()) return null;
  const { sectionId, created } = resolveDest(parsed.dest);
  const item = newItem(page, sectionId, parsed.title, { followUps });
  return { item, created, sectionId };
}

// Capture from a page's bar. Returns { records, sectionId, item|note } or null.
export async function capture(page, text) {
  if (!text || !text.trim()) return null;
  if (page === 'reference') {
    const lines = text.replace(/\r/g, '').split('\n');
    const first = lines.shift();
    const parsed = parseLine('reference', first);
    const title = parsed.title.trim();
    const body = lines.join('\n').replace(/^\n+|\s+$/g, '');
    if (!title && !body) return null;
    const { sectionId, created } = resolveDest(parsed.dest);
    const note = {
      id: uid('n'),
      type: 'note',
      page: 'reference',
      sectionId: sectionId || null,
      title: title || body.split('\n')[0],
      body: title ? body : body.split('\n').slice(1).join('\n'),
      tags: [],
      images: [],
      order: topOrder('reference', sectionId, 'note'),
    };
    await store.save([...created, note], 'Add note');
    return { note, sectionId, newSection: created[0] || null };
  }
  const b = buildItem(page, text);
  if (!b) return null;
  // Keep a newly created section from colliding in order with the item list.
  await store.save([...b.created, b.item], 'Add item');
  return { item: b.item, sectionId: b.sectionId, newSection: b.created[0] || null };
}

export async function updateItem(id, patch, label = null) {
  const cur = store.get(id);
  if (!cur) return null;
  const [rec] = await store.save({ ...cur, ...patch }, label);
  return rec;
}

// Editing a title works like capture: a prefix moves the item.
// Removing a prefix never moves it back.
export async function setTitle(id, text) {
  const cur = store.get(id);
  if (!cur) return null;
  if (cur.type === 'note') {
    const parsed = parseLine('reference', text);
    if (parsed.prefixed && parsed.title.trim()) {
      const { sectionId, created } = resolveDest(parsed.dest);
      await store.save([...created, { ...cur, title: parsed.title.trim(), sectionId, order: topOrder('reference', sectionId, 'note') }], 'Edit note');
      return { moved: true, sectionId };
    }
    if (text.trim() !== cur.title) await store.save({ ...cur, title: text.trim() }, 'Edit note');
    return { moved: false };
  }
  const parts = text.split('>>').map((p) => p.trim());
  const main = parts.shift();
  const extraFollow = parts.filter(Boolean);
  const parsed = parseLine(cur.page, main);
  const title = parsed.title.trim();
  if (!title) return { moved: false };
  const followUps = [...(cur.followUps || []), ...extraFollow];
  if (parsed.prefixed) {
    const { sectionId, created } = resolveDest(parsed.dest);
    const moved = sectionId !== cur.sectionId;
    await store.save(
      [...created, { ...cur, title, followUps, sectionId, order: moved ? topOrder(cur.page, sectionId) : cur.order }],
      'Edit item'
    );
    return { moved, sectionId };
  }
  if (title !== cur.title || extraFollow.length) await store.save({ ...cur, title, followUps }, 'Edit item');
  return { moved: false };
}

export async function completeItem(id) {
  const cur = store.get(id);
  if (!cur || cur.done) return null;
  const recs = [{ ...cur, done: true, doneAt: Date.now(), resurfaced: false }];
  const landed = [];
  const n = (cur.followUps || []).length;
  // Follow-ups are created after the item is marked done, each filed by its own shortcut.
  for (const line of cur.followUps || []) {
    const b = buildItem(cur.page, line);
    if (!b) continue;
    // Avoid creating the same new section twice in one batch.
    for (const c of b.created) {
      const dup = recs.find((r) => r.type === 'section' && r.page === c.page && r.name === c.name && !r.parentId);
      if (dup) {
        b.item.sectionId = dup.id;
      } else recs.push(c);
    }
    b.item.order = topOrder(cur.page, b.item.sectionId) - (n - landed.length);
    recs.push(b.item);
    landed.push(b.item);
  }
  await store.save(recs, landed.length ? `Done, ${landed.length} follow-up${landed.length > 1 ? 's' : ''} added` : 'Done');
  return { followUps: landed };
}

export async function restoreItem(id) {
  const cur = store.get(id);
  if (!cur) return null;
  const sectionId = effectiveSection(cur);
  return updateItem(id, { done: false, doneAt: null, sectionId, order: topOrder(cur.page, sectionId) }, 'Restore');
}

export async function deleteRecords(ids, label = 'Delete') {
  const list = ids.map((id) => store.get(id)).filter(Boolean);
  // Images belong to their note.
  for (const r of [...list]) if (r.type === 'note') for (const imgId of r.images || []) list.push(store.get(imgId));
  return store.remove(list.filter(Boolean), label);
}

export async function clearDone(page) {
  return deleteRecords(doneItems(page).map((i) => i.id), 'Clear Done');
}

export async function setDue(id, date) {
  return updateItem(id, { due: date || null }, date ? 'Set due date' : 'Clear due date');
}

export async function setShowOn(id, date) {
  const cur = store.get(id);
  if (!cur) return null;
  return updateItem(id, { showOn: date || null, resurfaced: false }, date ? 'Moved to Tickler' : 'Back from Tickler');
}

export async function toggleStar(id) {
  const cur = store.get(id);
  if (!cur) return null;
  return store.save({ ...cur, starred: !cur.starred, starredAt: cur.starred ? null : Date.now() }, cur.starred ? 'Unstar' : 'Star');
}

export async function clearFocus() {
  const list = focusList().map((r) => ({ ...r, starred: false, starredAt: null }));
  return store.save(list, 'Clear Focus');
}

export async function addFollowUp(id, text) {
  const cur = store.get(id);
  if (!cur || !text.trim()) return null;
  const add = text.split('>>').map((p) => p.trim()).filter(Boolean);
  return updateItem(id, { followUps: [...(cur.followUps || []), ...add] }, 'Add follow-up');
}

export async function clearResurfaced(id) {
  const cur = store.get(id);
  if (cur && cur.resurfaced) await store.save({ ...cur, resurfaced: false }, null, { quiet: true });
}

// Items whose Tickler date has come go back to the top of their section,
// highlighted. Runs every time the app opens or comes back into view.
export async function processTickler(t = today()) {
  const due = store.all('item').filter((i) => i.showOn && i.showOn <= t && !i.done);
  if (!due.length) return 0;
  const recs = [];
  const bump = {};
  for (const i of due.sort((a, b) => (a.showOn < b.showOn ? 1 : -1))) {
    const sid = effectiveSection(i);
    const k = i.page + '|' + sid;
    bump[k] = (bump[k] || 0) + 1;
    recs.push({ ...i, showOn: null, resurfaced: true, order: topOrder(i.page, sid) - bump[k] });
  }
  await store.save(recs, null);
  return recs.length;
}

// ---------- moving ----------

// dest: { page, sectionId|null } or with newName/key (from Move menu "New section...")
export async function moveTo(id, dest) {
  const cur = store.get(id);
  if (!cur) return null;
  const { sectionId, created } = resolveDest(dest);
  if (cur.type === 'item' && dest.page === 'reference') {
    const note = itemToNote(cur, sectionId);
    await store.save([...created, note], 'Moved to Reference');
    return { record: note, sectionId };
  }
  if (cur.type === 'note' && dest.page !== 'reference') {
    const item = noteToItem(cur, dest.page, sectionId);
    await store.save([...created, item], `Moved to ${PAGE_NAMES[dest.page]}`);
    return { record: item, sectionId };
  }
  if (cur.type === 'note') {
    const out = await store.save([...created, { ...cur, sectionId, order: topOrder('reference', sectionId, 'note') }], 'Move');
    return { record: out[out.length - 1], sectionId };
  }
  const recs = await store.save(
    [...created, { ...cur, page: dest.page, sectionId, order: topOrder(dest.page, sectionId), showOn: null, resurfaced: false }],
    'Move'
  );
  return { record: recs[recs.length - 1], sectionId };
}

// Item → Reference note. The item text becomes the title; context note and
// steps go into the body so nothing is lost. Same id, so undo and search keep working.
export function itemToNote(it, sectionId) {
  const lines = [];
  if (it.note) lines.push(it.note);
  for (const s of it.steps || []) lines.push(`${'  '.repeat(s.level || 0)}[${s.done ? 'x' : ''}] ${s.text}`);
  return {
    id: it.id,
    type: 'note',
    page: 'reference',
    sectionId: sectionId || null,
    title: it.title,
    body: lines.join('\n'),
    tags: [],
    images: [],
    starred: !!it.starred,
    starredAt: it.starredAt || null,
    order: topOrder('reference', sectionId, 'note'),
    createdAt: it.createdAt,
  };
}

export function noteToItem(n, page, sectionId) {
  return {
    id: n.id,
    type: 'item',
    page,
    sectionId: sectionId || null,
    title: n.title,
    note: n.body || '',
    steps: [],
    followUps: [],
    done: false,
    images: n.images || [],
    tags: n.tags || [],
    starred: !!n.starred,
    starredAt: n.starredAt || null,
    order: topOrder(page, sectionId),
    createdAt: n.createdAt,
  };
}

// Reorder by drag: put record `id` into container (page, sectionId) just
// before `beforeId` (or at the end when beforeId is null).
export async function placeAt(id, page, sectionId, beforeId, afterId) {
  let cur = store.get(id);
  if (!cur) return null;
  if (cur.type === 'item' && page === 'reference') {
    cur = itemToNote(cur, sectionId);
  } else if (cur.type === 'note' && page !== 'reference') {
    cur = noteToItem(cur, page, sectionId);
  }
  const list = (cur.type === 'note' ? notesIn(sectionId) : activeItems(page, sectionId)).filter((r) => r.id !== id);
  let order;
  const bi = beforeId ? list.findIndex((r) => r.id === beforeId) : -1;
  const ai = afterId ? list.findIndex((r) => r.id === afterId) : -1;
  if (bi >= 0) {
    const prev = list[bi - 1];
    const next = list[bi];
    order = prev ? (prev.order + next.order) / 2 : next.order - 1;
  } else if (ai >= 0) {
    const prev = list[ai];
    const next = list[ai + 1];
    order = next ? (prev.order + next.order) / 2 : prev.order + 1;
  } else {
    order = list.length ? Math.min(...list.map((r) => r.order)) - 1 : 0;
  }
  const rec = { ...cur, page, sectionId: sectionId || null, order };
  if (rec.type === 'item') rec.showOn = null;
  await store.save(rec, 'Move');
  return true;
}

// ---------- sections ----------

export async function addSection(page, name, parentId = null) {
  const siblings = parentId ? subsections(parentId) : topSections(page);
  const s = {
    id: uid('s'),
    type: 'section',
    page,
    name: name.trim(),
    parentId,
    order: Math.max(0, ...siblings.map((x) => x.order || 0)) + 1,
  };
  await store.save(s, 'Add section');
  return s;
}

export async function renameSection(id, name) {
  const cur = store.get(id);
  if (!cur || !name.trim()) return null;
  return store.save({ ...cur, name: name.trim() }, 'Rename section');
}

// Delete a section (and its subsections); its items go to dest (default top of page).
export async function deleteSection(id, destSectionId = null) {
  const cur = store.get(id);
  if (!cur) return null;
  const doomed = [cur, ...subsections(id)];
  const ids = new Set(doomed.map((s) => s.id));
  if (destSectionId && ids.has(destSectionId)) destSectionId = null;
  const recs = [];
  let order = cur.page === 'reference' ? topOrder('reference', destSectionId, 'note') : topOrder(cur.page, destSectionId);
  for (const r of [...store.all('item'), ...store.all('note')]) {
    if (r.page === cur.page && ids.has(r.sectionId)) {
      recs.push({ ...r, sectionId: destSectionId, order: r.done ? r.order : --order });
    }
  }
  for (const s of doomed) recs.push(store.tombstone(s));
  return store.save(recs, `Deleted section ${cur.name}`);
}

export async function moveSection(id, dir) {
  const cur = store.get(id);
  if (!cur) return null;
  const sibs = cur.parentId ? subsections(cur.parentId) : topSections(cur.page);
  const i = sibs.findIndex((s) => s.id === id);
  const j = i + dir;
  if (j < 0 || j >= sibs.length) return null;
  // Renumber all siblings so swaps are always clean.
  const ordered = sibs.slice();
  [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
  return store.save(ordered.map((s, k) => ({ ...s, order: k + 1 })), 'Move section');
}

// Drag a section: put it just before or after a sibling (same page, same level).
export async function placeSection(id, beforeId = null, afterId = null) {
  const cur = store.get(id);
  if (!cur || cur.type !== 'section') return null;
  const sibs = (cur.parentId ? subsections(cur.parentId) : topSections(cur.page)).filter((s) => s.id !== id);
  let i = sibs.length;
  if (beforeId) i = sibs.findIndex((s) => s.id === beforeId);
  else if (afterId) i = sibs.findIndex((s) => s.id === afterId) + 1;
  if (i < 0) i = sibs.length;
  const ordered = [...sibs.slice(0, i), cur, ...sibs.slice(i)];
  const changed = ordered.map((s, k) => ({ ...s, order: k + 1 })).filter((s, k) => ordered[k].order !== k + 1);
  if (!changed.length) return [];
  return store.save(changed, 'Move section');
}

// ---------- steps (projects) ----------

export function newStep(text = '', level = 0) {
  return { id: uid('t'), text, level, done: false };
}

export async function setSteps(id, steps, label = null) {
  return updateItem(id, { steps }, label);
}

export async function toggleStep(itemId, stepId) {
  const cur = store.get(itemId);
  if (!cur) return null;
  const steps = (cur.steps || []).map((s) => (s.id === stepId ? { ...s, done: !s.done } : s));
  return updateItem(itemId, { steps }, 'Step');
}

// ---------- contacts ----------

export async function saveContact(c) {
  const rec = { type: 'contact', id: c.id || uid('c'), name: (c.name || '').trim(), phone: (c.phone || '').trim(), email: (c.email || '').trim(), note: c.note || '' };
  const cur = store.get(rec.id);
  await store.save({ ...(cur || {}), ...rec }, cur ? 'Edit contact' : 'Add contact');
  return rec;
}

// ---------- shortcuts ----------

export async function saveShortcuts(map) {
  const cur = store.get('setting-shortcuts') || { id: 'setting-shortcuts', type: 'setting' };
  return store.save({ ...cur, value: map }, 'Shortcuts');
}

// Checks a proposed shortcut map: single letters, no letter used twice.
export function validateShortcuts(map) {
  const seen = {};
  for (const [k, letters] of Object.entries(map)) {
    for (const l of letters) {
      if (!/^[a-z]$/.test(l)) return `"${l}" isn't a single letter.`;
      if (seen[l]) return `"${l}" is used for both ${KEY_NAMES[seen[l]]} and ${KEY_NAMES[k]}.`;
      seen[l] = k;
    }
  }
  return null;
}
