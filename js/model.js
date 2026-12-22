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
    sec('d-personal-shopping', P, 'Shopping', 6, { key: 'shopping' }),
    sec('d-personal-deb', P, '@Deb', 7),
    sec('d-teaching-phone', T, 'Phone', 1, { key: 'phone' }),
    sec('d-teaching-computer', T, 'Computer', 2, { key: 'computer' }),
    sec('d-teaching-waiting', T, 'Waiting on', 3, { key: 'waiting' }),
    sec('d-teaching-someday', T, 'Someday/Maybe', 4, { key: 'someday' }),
    sec('d-teaching-deedra', T, '@Deedra', 5),
    { id: 'setting-shortcuts', type: 'setting', value: DEFAULT_SHORTCUTS },
  ];
}

export async function seedDefaults() {
  const n = await store.seed(defaultSections());
  await foldSubsections();
  await flattenReference();
  return n;
}

// Subsections are gone from Personal and Teaching: a task with subtasks does that job now.
// Reference keeps its subsections (his ask, Dec 18), so they are left alone here. Each subsection becomes a
// task in its parent section, and its plain items become that task's subtasks. Items with
// more to them (a note, dates, steps, follow-ups, pictures, a star) move up to the parent
// section as their own tasks, so nothing is lost. Reference notes move up and keep the
// subsection's name as a tag. An empty built-in subsection is just removed.
// Ids are fixed, so two devices doing this agree.
const plainItem = (i) =>
  !i.done && !(i.note || '').trim() && !(i.steps || []).length && !i.due && !i.showOn && !(i.followUps || []).length && !(i.images || []).length && !i.starred && !i.resurfaced;

const plainNote = (n) => !(n.images || []).length && !(n.tags || []).length && !n.starred && !(n.steps || []).filter((s) => (s.text || '').trim()).length;

export async function foldSubsections() {
  const subs = store.all('section').filter((x) => x.parentId);
  if (!subs.length) return 0;
  const top = (x) => {
    let cur = x;
    for (let k = 0; k < 10 && cur?.parentId; k++) cur = store.get(cur.parentId);
    return cur && !cur.parentId ? cur : null;
  };
  const out = new Map();
  const put = (rec) => out.set(rec.id, rec);
  const latest = (id) => out.get(id) || store.get(id);
  const subIds = new Set(subs.map((x) => x.id));
  for (const sub of subs.slice().sort(byOrder)) {
    const parent = top(sub);
    const parentId = parent ? parent.id : null;
    const page = sub.page;
    if (page === 'reference') {
      // A Reference subsection becomes a note in its parent section, and its plain notes
      // become that note's sub-notes. Notes with more to them (tags, pictures, a star,
      // sub-notes of their own) move up to the parent section as they are.
      const inSub = store.all('note').filter((n) => n.sectionId === sub.id).sort(byOrder);
      const noteId = 'f-' + sub.id;
      const existing = latest(noteId);
      if (!inSub.length && !existing && sub.rev === '0') {
        put(store.tombstone(sub));
        continue;
      }
      const note = existing || {
        id: noteId,
        type: 'note',
        page: 'reference',
        sectionId: parentId,
        title: sub.name.replace(/^@/, ''),
        body: '',
        tags: [],
        images: [],
        steps: [],
        order: (parentId ? Math.max(0, ...notesIn(parentId).map((n) => n.order ?? 0)) : topOrder('reference', null, 'note')) + 1 + (sub.order || 0) / 100,
      };
      const steps = [...(note.steps || [])];
      for (const n of inSub) {
        if (plainNote(n)) {
          const text = (n.title || '').trim() + ((n.body || '').trim() ? '\n' + n.body.trim() : '');
          if (text.trim() && !steps.some((st) => st.id === 'f-' + n.id)) steps.push({ id: 'f-' + n.id, text: text.trim(), level: 0, done: false });
          put(store.tombstone(n));
        } else {
          put({ ...n, sectionId: parentId });
        }
      }
      put({ ...note, steps });
    } else {
      const inSub = store.all('item').filter((i) => i.sectionId === sub.id).sort(byOrder);
      const taskId = 'f-' + sub.id;
      const existing = latest(taskId);
      // An untouched built-in subsection with nothing in it simply goes.
      if (!inSub.length && !existing && sub.rev === '0') {
        put(store.tombstone(sub));
        continue;
      }
      const task = existing || {
        id: taskId,
        type: 'item',
        page,
        sectionId: parentId,
        title: sub.name.replace(/^@/, ''),
        note: '',
        steps: [],
        followUps: [],
        order: (parentId ? Math.min(0, ...activeItems(page, parentId).map((i) => i.order ?? 0)) : topOrder(page, null)) - 1 + (sub.order || 0) / 100,
        done: false,
      };
      const steps = [...(task.steps || [])];
      let after = task.order;
      for (const i of inSub) {
        if (plainItem(i)) {
          if (!steps.some((st) => st.id === 'f-' + i.id)) steps.push({ id: 'f-' + i.id, text: i.title, level: 0, done: false });
          put(store.tombstone(i));
        } else {
          after += 0.001;
          put({ ...i, sectionId: parentId, order: i.done ? i.order : after });
        }
      }
      put({ ...task, steps });
    }
    put(store.tombstone(sub));
  }
  // Anything else still pointing at a removed subsection goes to its parent.
  for (const r of [...store.all('item'), ...store.all('note')]) {
    if (subIds.has(r.sectionId) && !out.has(r.id)) {
      const sub = store.get(r.sectionId);
      put({ ...r, sectionId: top(sub)?.id || null });
    }
  }
  await store.save([...out.values()]);
  return subs.length;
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

// What needs a look today, from both pages: due or overdue, or back from Tickler today.
// Starred ones are left to Focus, right below, so nothing shows twice.
export function todayList(t = today()) {
  const isBack = (i) => i.backOn === t || !!i.resurfaced;
  return store
    .all('item')
    .filter((i) => !i.done && !i.starred && i.todayOff !== t && !isTickled(i, t) && ((i.due && i.due <= t) || isBack(i)))
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || byOrder(a, b));
}

export function stepCounts(it) {
  // Blank subtasks (an empty "+ Add step" line) don't count.
  const steps = (it.steps || []).filter((s) => (s.text || '').trim());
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

// A task on this page whose title starts with the word after @ (exact match first,
// then tasks that already have subtasks).
export function matchTask(page, token) {
  const tok = norm(token);
  if (!tok) return null;
  const cands = store.all('item').filter((i) => i.page === page && !i.done && norm(i.title || '').startsWith(tok));
  if (!cands.length) return null;
  const score = (i) => (norm(i.title) === tok ? 0 : 2) + ((i.steps || []).length ? 0 : 1);
  return cands.sort((a, b) => score(a) - score(b) || byOrder(a, b))[0];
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
    if (page === 'reference') {
      // Reference has no sections: "@Name text" adds a sub-note to the note called Name,
      // and makes that note first if there isn't one.
      const hit = matchNote(token, rest);
      if (hit) {
        if (hit.consumed) rest = rest.slice(hit.consumed.length).replace(/^\s+/, '');
        return { title: rest, dest: { page, noteId: hit.note.id }, label: `→ ${hit.note.title} (sub-note)`, prefixed: true };
      }
      return { title: rest, dest: { page, newNote: token }, label: `New note: ${token}`, prefixed: true, isNew: true };
    }
    const found = matchSection(page, token, rest);
    const task = page !== 'reference' ? matchTask(page, token) : null;
    // "@Costco milk" adds a subtask to the task called Costco, unless a section matches better.
    if (task && (!found || (norm(task.title) === norm(token) && norm(found.section.name) !== norm(token)))) {
      return { title: rest, dest: { page, itemId: task.id }, label: `→ ${task.title} (subtask)`, prefixed: true };
    }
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
  // Reference has no sections any more, so nothing there makes one.
  if (dest.page === 'reference' && (dest.newName !== undefined || dest.key !== undefined || dest.noteId || dest.newNote)) {
    return { sectionId: null, created: [] };
  }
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

// "@Garden" on its own (nothing after it) makes an empty section, now that there's
// no + section button (his ask, Dec 19). A name that matches a section or task is left alone.
async function sectionOnly(page, text) {
  if (!/^\s*@\S+\s*$/.test(text)) return null;
  const parsed = parseLine(page, text.trim());
  if (!parsed.isNew || parsed.title.trim()) return null;
  if (page === 'reference') {
    // "@Name" alone in Reference makes an empty note called Name.
    const note = newNoteRec(null, parsed.dest.newNote);
    await store.save(note, 'Add note');
    return { note, sectionId: null };
  }
  const { sectionId, created } = resolveDest(parsed.dest);
  await store.save(created, 'Add section');
  return { section: created[0], sectionId, newSection: created[0] };
}

// Capture from a page's bar. Returns { records, sectionId, item|note } or null.
export async function capture(page, text) {
  if (!text || !text.trim()) return null;
  const bare = await sectionOnly(page, text);
  if (bare) return bare;
  if (page === 'reference') {
    const lines = text.replace(/\r/g, '').split('\n');
    const first = lines.shift();
    const parsed = parseLine('reference', first);
    const title = parsed.title.trim();
    const body = lines.join('\n').replace(/^\n+|\s+$/g, '');
    if (!title && !body) return null;
    if (parsed.dest.noteId || parsed.dest.newNote) {
      const text = [title, body].filter(Boolean).join('\n');
      let target = parsed.dest.noteId ? store.get(parsed.dest.noteId) : null;
      const recs = [];
      if (!target) {
        target = newNoteRec(null, parsed.dest.newNote);
        recs.push(target);
      }
      const step = newStep(text);
      recs.push({ ...target, steps: [...(target.steps || []).filter((x) => (x.text || '').trim()), step] });
      await store.save(recs, 'Add sub-note');
      return { note: store.get(target.id), step, sectionId: null, newNote: recs.length > 1 };
    }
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
  const head = parseLine(page, text.split('>>')[0]);
  if (head.dest.itemId) {
    const step = await addStep(head.dest.itemId, head.title);
    if (!step) return null;
    const item = store.get(head.dest.itemId);
    return { item, step, sectionId: item.sectionId || null, newSection: null };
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
  let cur = store.get(id);
  if (!cur) return null;
  if (cur.type === 'note') {
    // Lines after the first (Ctrl+Enter) go to the top of the note's body.
    const nt = splitNote(text);
    if (!nt.title) return { moved: false };
    const body = nt.body ? nt.body + (cur.body ? '\n' + cur.body : '') : cur.body;
    const parsed = parseLine('reference', nt.title);
    if (parsed.prefixed && parsed.title.trim() && (parsed.dest.noteId || parsed.dest.newNote)) {
      // "@Name" at the start of a Reference note moves it into the note called Name.
      const updated = { ...cur, title: parsed.title.trim(), body };
      let target = parsed.dest.noteId && parsed.dest.noteId !== cur.id ? store.get(parsed.dest.noteId) : null;
      const recs = [];
      if (!target && parsed.dest.newNote) {
        target = newNoteRec(null, parsed.dest.newNote);
        recs.push(target);
      }
      if (target && !(updated.images || []).length && !(updated.tags || []).length) {
        await store.save([...recs.filter((r) => r.id !== target.id), ...nestRecs(updated, target)], 'Edit note');
        return { intoTask: target.title, intoId: target.id };
      }
      await store.save(updated, 'Edit note');
      return { moved: false };
    }
    if (parsed.prefixed && parsed.title.trim()) {
      const { sectionId, created } = resolveDest(parsed.dest);
      await store.save([...created, { ...cur, title: parsed.title.trim(), body, sectionId, order: topOrder('reference', sectionId, 'note') }], 'Edit note');
      return { moved: true, sectionId };
    }
    if (nt.title !== cur.title || body !== cur.body) await store.save({ ...cur, title: nt.title, body }, 'Edit note');
    return { moved: false };
  }
  // Lines after the first (Shift+Enter) go to the top of the task's note.
  const ml = splitNote(text);
  const parts = ml.title.split('>>').map((p) => p.trim());
  const main = parts.shift();
  const extraFollow = parts.filter(Boolean);
  const parsed = parseLine(cur.page, main);
  const title = parsed.title.trim();
  if (!title) return { moved: false };
  if (ml.body) {
    cur = { ...cur, note: ml.body + ((cur.note || '').trim() ? '\n' + cur.note : '') };
  }
  const followUps = [...(cur.followUps || []), ...extraFollow];
  if (parsed.dest.itemId) {
    // "@Costco milk": a plain task becomes a subtask of Costco. Anything with more to it
    // (or the task itself) just keeps the new title.
    const target = store.get(parsed.dest.itemId);
    if (target && target.id !== cur.id && !ml.body && plainItem({ ...cur, followUps })) {
      await store.save([{ ...target, steps: [...(target.steps || []), newStep(title)] }, store.tombstone(cur)], 'Make subtask');
      return { moved: true, sectionId: target.sectionId || null, intoTask: target.title, intoId: target.id };
    }
    if (title !== cur.title || extraFollow.length || ml.body) await store.save({ ...cur, title: main.trim(), followUps }, 'Edit item');
    return { moved: false };
  }
  if (parsed.prefixed) {
    const { sectionId, created } = resolveDest(parsed.dest);
    const moved = sectionId !== cur.sectionId;
    await store.save(
      [...created, { ...cur, title, followUps, sectionId, order: moved ? topOrder(cur.page, sectionId) : cur.order }],
      'Edit item'
    );
    return { moved, sectionId };
  }
  if (title !== cur.title || extraFollow.length || ml.body) await store.save({ ...cur, title, followUps }, 'Edit item');
  return { moved: false };
}

// Adds the records for ticking one item off (and its follow-ups) to recs and landed.
function completeRecs(cur, recs, landed) {
  recs.push({ ...cur, done: true, doneAt: Date.now(), resurfaced: false });
  const n = (cur.followUps || []).length;
  let k = 0;
  const base = landed.length; // follow-ups already placed by earlier items in this batch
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
    b.item.order = topOrder(cur.page, b.item.sectionId) - (n - k) - base;
    k++;
    recs.push(b.item);
    landed.push(b.item);
  }
}

export async function completeItem(id) {
  const cur = store.get(id);
  if (!cur || cur.done) return null;
  const recs = [];
  const landed = [];
  completeRecs(cur, recs, landed);
  await store.save(recs, landed.length ? `Done, ${landed.length} follow-up${landed.length > 1 ? 's' : ''} added` : 'Done');
  return { followUps: landed };
}

// The open items in a section and its subsections (a list he can tick off or clear in one go).
export function listItems(sectionId) {
  const s = store.get(sectionId);
  if (!s) return [];
  const ids = new Set([sectionId, ...subsections(sectionId).map((x) => x.id)]);
  if (s.page === 'reference') return store.all('note').filter((n) => ids.has(effectiveNoteSection(n)));
  return store.all('item').filter((i) => i.page === s.page && !i.done && ids.has(effectiveSection(i)));
}

// Ticks off everything on a list, after a shopping trip or a batch of calls (his ask, Dec 19).
// Follow-ups still turn into tasks. One Undo brings it all back.
export async function completeAll(sectionId) {
  const list = listItems(sectionId).filter((r) => r.type === 'item');
  if (!list.length) return null;
  const recs = [];
  const landed = [];
  for (const it of list) completeRecs(it, recs, landed);
  await store.save(recs, `Ticked off ${list.length}`);
  return { count: list.length, followUps: landed };
}

// Empties a list but keeps the section (deletes its items or notes; Undo brings them back).
export async function clearList(sectionId) {
  const list = listItems(sectionId);
  if (!list.length) return null;
  await deleteRecords(list.map((r) => r.id), `Cleared ${list.length}`);
  return { count: list.length };
}

// Moves a task or note to the top of its own list (his ask, Dec 19).
export async function moveToTop(id) {
  const cur = store.get(id);
  if (!cur) return null;
  const sid = cur.type === 'note' ? effectiveNoteSection(cur) : effectiveSection(cur);
  const order = topOrder(cur.page, sid, cur.type === 'note' ? 'note' : 'item');
  return store.save({ ...cur, order }, 'Move to top');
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

// Takes one follow-up off a task (index), or all of them (index null). His ask, Dec 20.
export async function removeFollowUp(id, index = null) {
  const cur = store.get(id);
  if (!cur || !(cur.followUps || []).length) return null;
  const list = index == null ? [] : cur.followUps.filter((_, i) => i !== index);
  return updateItem(id, { followUps: list }, index == null ? 'Remove follow-ups' : 'Remove follow-up');
}

export async function addFollowUp(id, text) {
  const cur = store.get(id);
  if (!cur || !text.trim()) return null;
  const add = text.split('>>').map((p) => p.trim()).filter(Boolean);
  return updateItem(id, { followUps: [...(cur.followUps || []), ...add] }, 'Add follow-up');
}

// Swiped off the Today list (his ask, Dec 22): the task stays where it is in its section.
// "Back from Tickler" is cleared for good; something due or overdue is hidden for today only.
export async function dismissToday(id, t = today()) {
  const cur = store.get(id);
  if (!cur) return null;
  return store.save({ ...cur, resurfaced: false, resurfacedOn: null, backOn: null, todayOff: t }, 'Taken off Today');
}

export async function clearResurfaced(id) {
  const cur = store.get(id);
  if (cur && cur.resurfaced) await store.save({ ...cur, resurfaced: false, resurfacedOn: null }, null, { quiet: true });
}

// Items whose Tickler date has come go back to the top of their section,
// highlighted. Runs every time the app opens or comes back into view.
// The "back from Tickler" highlight lasts for the day the task came back, then goes by itself
// (a tap on the task clears it sooner). Highlights from before this rule get today as their day.
async function fadeResurfaced(t) {
  const recs = [];
  for (const i of store.all('item')) {
    if (!i.resurfaced) continue;
    if (!i.resurfacedOn) recs.push({ ...i, resurfacedOn: t });
    else if (i.resurfacedOn < t || i.done) recs.push({ ...i, resurfaced: false, resurfacedOn: null });
  }
  if (recs.length) await store.save(recs, null, { quiet: true });
}

export async function processTickler(t = today()) {
  await fadeResurfaced(t);
  const due = store.all('item').filter((i) => i.showOn && i.showOn <= t && !i.done);
  if (!due.length) return 0;
  const recs = [];
  const bump = {};
  for (const i of due.sort((a, b) => (a.showOn < b.showOn ? 1 : -1))) {
    const sid = effectiveSection(i);
    const k = i.page + '|' + sid;
    bump[k] = (bump[k] || 0) + 1;
    recs.push({ ...i, showOn: null, resurfaced: true, resurfacedOn: t, backOn: t, order: topOrder(i.page, sid) - bump[k] });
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

// Item → Reference note. The item text becomes the title, its note the body and its
// subtasks the note's sub-notes, so nothing is lost. Same id, so undo and search keep working.
export function itemToNote(it, sectionId) {
  return {
    id: it.id,
    type: 'note',
    page: 'reference',
    sectionId: sectionId || null,
    title: it.title,
    body: it.note || '',
    steps: (it.steps || []).map((s) => ({ id: s.id, text: s.text, level: s.level || 0, done: !!s.done })),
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
    steps: (n.steps || []).map((s) => ({ ...s, done: !!s.done })),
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

// Delete a section with everything in it (its subsections, notes or tasks, done ones and
// pictures too), as one step so a single Undo brings it all back (his ask, Dec 19).
export async function deleteSectionAll(id) {
  const cur = store.get(id);
  if (!cur) return null;
  const doomed = [cur, ...subsections(id)];
  const ids = new Set(doomed.map((s) => s.id));
  const list = [...store.all('item'), ...store.all('note')].filter((r) => r.page === cur.page && ids.has(r.sectionId));
  for (const r of [...list]) for (const imgId of r.images || []) list.push(store.get(imgId));
  return store.remove([...list.filter(Boolean), ...doomed], `Deleted section ${cur.name}`);
}

// How many records deleteSectionAll would delete (not counting sections and pictures).
export function sectionContents(id) {
  const cur = store.get(id);
  if (!cur) return 0;
  const ids = new Set([id, ...subsections(id).map((s) => s.id)]);
  return [...store.all('item'), ...store.all('note')].filter((r) => r.page === cur.page && ids.has(r.sectionId)).length;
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

// Move a whole list to the other page, Personal <-> Teaching (his ask, Dec 22: "move my science
// shopping list over to teaching"). Everything in it goes along, done and Tickler ones too, and it
// lands at the bottom of that page's lists. If that page already has a list with the same name, the
// tasks join it. A letter shortcut already used there is dropped. One Undo puts it all back.
export async function moveSectionToPage(id, page) {
  const cur = store.get(id);
  if (!cur || cur.type !== 'section' || cur.page === page || cur.page === 'reference' || !['personal', 'teaching'].includes(page)) return null;
  const doomed = [cur, ...subsections(id)];
  const ids = new Set(doomed.map((x) => x.id));
  const norm = (n) => (n || '').replace(/^@/, '').trim().toLowerCase();
  const same = topSections(page).find((x) => norm(x.name) === norm(cur.name));
  const recs = [];
  const items = store.all('item').filter((i) => i.page === cur.page && ids.has(i.sectionId));
  if (same) {
    let order = topOrder(page, same.id);
    for (const i of items) recs.push({ ...i, page, sectionId: i.sectionId === id ? same.id : i.sectionId, order: i.done ? i.order : --order });
    for (const x of doomed) if (x.id === id) recs.push(store.tombstone(x)); else recs.push({ ...x, page, parentId: same.id });
    await store.save(recs, `Moved ${cur.name} to ${PAGE_NAMES[page]}`);
    return { into: same, count: items.length };
  }
  const keys = new Set(sections(page).map((x) => x.key).filter(Boolean));
  const order = Math.max(0, ...topSections(page).map((x) => x.order || 0)) + 1;
  for (const x of doomed) {
    const moved = { ...x, page };
    if (x.id === id) moved.order = order;
    if (moved.key && keys.has(moved.key)) delete moved.key;
    recs.push(moved);
  }
  for (const i of items) recs.push({ ...i, page });
  await store.save(recs, `Moved ${cur.name} to ${PAGE_NAMES[page]}`);
  return { into: null, count: items.length };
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

// Put a new task just below another one, in the same section (Ctrl+Enter).
// A prefix in the text ("e milk") still sends it to that section instead.
export async function addItemAfter(afterId, text) {
  const ref = store.get(afterId);
  if (!ref || (ref.type !== 'item' && ref.type !== 'note') || !text || !text.trim()) return null;
  // Only "@name" moves it elsewhere; letter shortcuts don't apply when adding in place.
  if (/^\s*@\S/.test(text)) return capture(ref.page, text);
  const nt = splitNote(text);
  const parts = nt.title.split('>>').map((x) => x.trim());
  const title = ref.type === 'note' ? nt.title : parts.shift();
  if (!title) return null;
  const sid = ref.type === 'note' ? ref.sectionId || null : effectiveSection(ref);
  const rec = ref.type === 'note' ? newNoteRec(sid, title, nt.body) : newItem(ref.page, sid, title, { followUps: parts.filter(Boolean), note: nt.body || '' });
  const list = ref.type === 'note' ? notesIn(sid) : activeItems(ref.page, sid);
  const k = list.findIndex((r) => r.id === afterId);
  const next = k >= 0 ? list[k + 1] : null;
  rec.order = next ? ((ref.order ?? 0) + (next.order ?? 0)) / 2 : (ref.order ?? 0) + 1;
  await store.save(rec, ref.type === 'note' ? 'Add note' : 'Add item');
  return ref.type === 'note' ? { note: rec, sectionId: sid } : { item: rec, sectionId: sid };
}

function newNoteRec(sectionId, title, body = '') {
  return { id: uid('n'), type: 'note', page: 'reference', sectionId: sectionId || null, title: title.trim(), body, tags: [], images: [], order: topOrder('reference', sectionId, 'note') };
}

// A note typed with line breaks (Ctrl+Enter): the first line is the title, the rest is the body.
export function splitNote(text) {
  const lines = (text || '').replace(/\r/g, '').split('\n');
  const first = lines.shift().trim();
  const body = lines.join('\n').replace(/^\n+|\s+$/g, '');
  if (first) return { title: first, body };
  const b = body.split('\n');
  return { title: (b.shift() || '').trim(), body: b.join('\n').replace(/^\n+/, '') };
}

// Quick add from a section's + button: lands at the top of that section
// (sectionId null is the To Do group). A shortcut prefix still wins.
export async function addToSection(page, sectionId, text) {
  if (!text || !text.trim()) return null;
  // Only "@name" moves it elsewhere; letter shortcuts don't apply when adding in place.
  if (/^\s*@\S/.test(text)) return capture(page, text);
  const sid = sectionId && store.get(sectionId) ? sectionId : null;
  if (page === 'reference') {
    const nt = splitNote(text);
    if (!nt.title) return null;
    const note = newNoteRec(sid, nt.title, nt.body);
    await store.save(note, 'Add note');
    return { note, sectionId: sid };
  }
  const nt = splitNote(text);
  const parts = nt.title.split('>>').map((x) => x.trim());
  const title = parts.shift();
  if (!title) return null;
  const item = newItem(page, sid, title, { followUps: parts.filter(Boolean), note: nt.body || '' });
  await store.save(item, 'Add item');
  return { item, sectionId: sid };
}

// Add a subtask to a task, or a sub-note to a Reference note. By default it goes at the end.
// With afterId it goes after that step: as its first child when child is set (Ctrl+Enter),
// otherwise after the step and everything under it (Enter).
export async function addStep(itemId, text, { level = null, afterId = null, child = false } = {}) {
  const cur = store.get(itemId);
  if (!cur || (cur.type !== 'item' && cur.type !== 'note') || !text || !text.trim()) return null;
  const steps = [...(cur.steps || [])];
  let at = steps.length;
  let lvl = level ?? 0;
  const k = afterId ? steps.findIndex((s) => s.id === afterId) : -1;
  if (k >= 0) {
    const base = steps[k].level || 0;
    if (child) {
      lvl = level ?? Math.min(base + 1, 3);
      at = k + 1;
    } else {
      lvl = level ?? base;
      at = k + 1;
      while (at < steps.length && (steps[at].level || 0) > base) at++;
    }
  }
  const st = newStep(text.replace(/\r/g, '').trim(), Math.max(0, Math.min(lvl, 3)));
  steps.splice(at, 0, st);
  await updateItem(itemId, { steps }, cur.type === 'note' ? 'Add sub-note' : 'Add subtask');
  return st;
}

export async function setStepText(itemId, stepId, text) {
  const cur = store.get(itemId);
  if (!cur) return null;
  const t = (text || '').replace(/\r/g, '').trim();
  const steps = (cur.steps || []).map((s) => (s.id === stepId ? { ...s, text: t } : s));
  return updateItem(itemId, { steps }, 'Edit');
}

// Remove one step; anything indented under it moves up a level.
export async function deleteStep(itemId, stepId) {
  const cur = store.get(itemId);
  if (!cur) return null;
  const steps = [...(cur.steps || [])];
  const k = steps.findIndex((s) => s.id === stepId);
  if (k < 0) return null;
  const base = steps[k].level || 0;
  for (let j = k + 1; j < steps.length && (steps[j].level || 0) > base; j++) steps[j] = { ...steps[j], level: Math.max(0, (steps[j].level || 0) - 1) };
  steps.splice(k, 1);
  return updateItem(itemId, { steps }, 'Delete');
}

// Drag a task onto another task (or a note onto a note) to make it a subtask (sub-note).
// Its own subtasks come along one level in; a task's note or a note's body joins its text
// on a new line. Things with more to them (dates, follow-ups, pictures, tags) stay as they are.
export function canNest(id, targetId) {
  const a = store.get(id);
  const b = store.get(targetId);
  if (!a || !b || a.id === b.id || a.type !== b.type || a.done || b.done) return false;
  if (a.type === 'item') return !a.due && !a.showOn && !(a.followUps || []).length && !(a.images || []).length;
  if (a.type === 'note') return !(a.images || []).length && !(a.tags || []).length;
  return false;
}

// The records that put a inside b: b with a (and a's own subtasks) added, and a gone.
function nestRecs(a, b) {
  const extra = ((a.type === 'note' ? a.body : a.note) || '').trim();
  const text = (a.title || '').trim() + (extra ? '\n' + extra : '');
  const steps = [...(b.steps || []).filter((s) => (s.text || '').trim()), { id: uid('t'), text, level: 0, done: false }];
  for (const s of a.steps || []) if ((s.text || '').trim()) steps.push({ ...s, level: Math.min((s.level || 0) + 1, 3) });
  return [{ ...b, steps }, store.tombstone(a)];
}

export async function nestInto(id, targetId) {
  if (!canNest(id, targetId)) return null;
  const a = store.get(id);
  const b = store.get(targetId);
  await store.save(nestRecs(a, b), a.type === 'note' ? 'Make sub-note' : 'Make subtask');
  return store.get(targetId);
}

// Reference has no sections (his call, Dec 20): every item is a top-level note, and
// sub-notes sit inside. A sub-note can be pulled back out to be a note of its own.
// Its own sub-notes come along one level up. It goes just below the note it came from.
export function canMakeNote(id, stepId) {
  const n = store.get(id);
  if (!n || n.type !== 'note' || n.page !== 'reference') return false;
  return (n.steps || []).some((s) => s.id === stepId && (s.text || '').trim());
}

function orderAfter(note) {
  const list = notesIn(effectiveNoteSection(note));
  const k = list.findIndex((x) => x.id === note.id);
  const next = k >= 0 ? list[k + 1] : null;
  const o = note.order ?? 0;
  return next ? (o + (next.order ?? 0)) / 2 : o + 1;
}

export async function stepToNote(id, stepId) {
  if (!canMakeNote(id, stepId)) return null;
  const n = store.get(id);
  const steps = n.steps || [];
  const k = steps.findIndex((s) => s.id === stepId);
  const lvl = steps[k].level || 0;
  let end = k + 1;
  while (end < steps.length && (steps[end].level || 0) > lvl) end++;
  const [title, ...rest] = steps[k].text.trim().split('\n');
  const kids = steps
    .slice(k + 1, end)
    .filter((s) => (s.text || '').trim())
    .map((s) => ({ ...s, level: Math.max(0, (s.level || 0) - lvl - 1) }));
  const note = { id: uid('n'), type: 'note', page: 'reference', sectionId: effectiveNoteSection(n), title: title.trim(), body: rest.join('\n').trim(), tags: [], images: [], steps: kids, order: orderAfter(n) };
  await store.save([note, { ...n, steps: [...steps.slice(0, k), ...steps.slice(end)] }], 'Make note');
  return note;
}

// Turns any Reference sections into top-level notes: the section's name becomes the note,
// and the notes in it become its sub-notes (their own sub-notes one level in). A note with
// more to it (pictures, tags, a star) can't be a sub-note, so it stays a note, just below.
// Runs at start-up and every minute, so sections made on an older copy of the app get
// turned too. Ids are fixed, so two devices doing it at once make the same records.
const keepsAsNote = (n) => (n.images || []).length || (n.tags || []).length || n.starred;

export async function flattenReference() {
  const secs = store.all('section').filter((s) => s.page === 'reference');
  if (!secs.length) return 0;
  const out = new Map();
  const put = (rec) => out.set(rec.id, rec);
  const secIds = new Set(secs.map((s) => s.id));
  const loose = store.all('note').filter((n) => !secIds.has(n.sectionId) && !effectiveNoteSection(n));
  let order = Math.max(0, ...loose.map((n) => n.order ?? 0));
  const tops = secs.filter((s) => !s.parentId || !secIds.has(s.parentId)).sort(byOrder);
  const kidsOf = (id) => secs.filter((s) => s.parentId === id).sort(byOrder);
  for (const sec of tops) {
    // Any leftover subsections are taken in with their parent.
    const group = [sec, ...kidsOf(sec.id)];
    const inSec = group.flatMap((g) => store.all('note').filter((n) => n.sectionId === g.id).sort(byOrder));
    if (!inSec.length && sec.rev === '0' && group.length === 1) {
      put(store.tombstone(sec));
      continue;
    }
    const noteId = 'r-' + sec.id;
    const existing = store.get(noteId);
    order += 1;
    const note = existing || { id: noteId, type: 'note', page: 'reference', sectionId: null, title: sec.name.replace(/^@/, '').trim() || 'Untitled', body: '', tags: [], images: [], steps: [], order };
    const steps = [...(note.steps || [])];
    let after = note.order ?? order;
    for (const n of inSec) {
      if (keepsAsNote(n)) {
        after += 0.001;
        put({ ...n, sectionId: null, order: after });
        continue;
      }
      const sid = 'r-' + n.id;
      if (!steps.some((st) => st.id === sid)) {
        const text = (n.title || '').trim() + ((n.body || '').trim() ? '\n' + n.body.trim() : '');
        if (text.trim()) steps.push({ id: sid, text: text.trim(), level: 0, done: false });
        for (const st of n.steps || []) {
          if ((st.text || '').trim()) steps.push({ ...st, id: sid + '-' + st.id, level: Math.min((st.level || 0) + 1, 3) });
        }
      }
      put(store.tombstone(n));
    }
    put({ ...note, sectionId: null, steps });
    for (const g of group) put(store.tombstone(g));
  }
  await store.save([...out.values()]);
  return secs.length;
}

// "@Name" in Reference: the top-level note called Name (or that starts with it).
export function matchNote(token, rest = '') {
  const tok = norm(token);
  if (!tok) return null;
  const cands = notesIn(null).filter((n) => norm(n.title || '').startsWith(tok));
  if (!cands.length) return null;
  cands.sort((a, b) => (norm(a.title) === tok ? 0 : 1) - (norm(b.title) === tok ? 0 : 1) || byOrder(a, b));
  // Prefer a note whose full (multi-word) name matches more of the text.
  const restL = rest.toLowerCase();
  let best = cands[0];
  let consumed = '';
  for (const n of cands) {
    const extra = norm(n.title).slice(tok.length);
    if (extra.startsWith(' ') && (restL + ' ').startsWith(extra.trim() + ' ') && extra.trim().length > consumed.length) {
      best = n;
      consumed = extra.trim();
    }
  }
  return { note: best, consumed };
}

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

// ---------- page colours (synced) ----------

export const COLOURS = ['none', 'blue', 'green', 'yellow', 'orange', 'pink', 'purple', 'grey'];

export function pageColours() {
  return { ...(store.get('setting-colours')?.value || {}) };
}

export async function setPageColour(page, colour) {
  const cur = store.get('setting-colours') || { id: 'setting-colours', type: 'setting' };
  const value = { ...(cur.value || {}) };
  if (!colour || colour === 'none') delete value[page];
  else value[page] = colour;
  return store.save({ ...cur, value }, 'Colour');
}

// A colour for one section heading (his pick, Dec 19). Synced with the section.
export async function setSectionColour(id, colour) {
  const s = store.get(id);
  if (!s || s.type !== 'section') return null;
  const next = { ...s };
  if (!colour || colour === 'none' || !COLOURS.includes(colour)) delete next.colour;
  else next.colour = colour;
  return store.save(next, 'Heading colour');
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
