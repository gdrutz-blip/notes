// In-memory copy of every record, kept in step with IndexedDB.
// Every change gets a new revision from a hybrid clock (time + counter +
// device), so the newest edit of each record wins when devices merge.

import * as db from './db.js';
import { uid } from './util.js';

const recs = new Map();
const listeners = new Set();
const undoStack = [];
const redoStack = []; // undone steps, for Redo (Ctrl+Y); cleared by any new change
let deviceId = null;
let clock = { l: 0, c: 0 };
const MAX_C = 36 ** 4 - 1;
export let writeSeq = 0;

export function getDeviceId() {
  return deviceId;
}

export async function load() {
  deviceId = await db.getMeta('deviceId');
  if (!deviceId) {
    deviceId = uid('d');
    await db.setMeta('deviceId', deviceId);
  }
  clock = (await db.getMeta('clock')) || { l: 0, c: 0 };
  recs.clear();
  for (const r of await db.allRecords()) {
    recs.set(r.id, r);
    observeRev(r.rev);
  }
}

function newRev() {
  const now = Date.now();
  if (now > clock.l) {
    clock.l = now;
    clock.c = 0;
  } else {
    clock.c += 1;
    // The counter has 4 base-36 digits. If it ever fills, move the time on by 1 ms
    // so revisions still sort correctly as text.
    if (clock.c > MAX_C) {
      clock.l += 1;
      clock.c = 0;
    }
  }
  return `${clock.l.toString(36).padStart(10, '0')}.${clock.c.toString(36).padStart(4, '0')}.${deviceId}`;
}

function observeRev(rev) {
  if (!rev || rev[0] === '0' && rev.length < 5) return;
  const [l, c] = rev.split('.');
  const lt = parseInt(l, 36);
  const ct = Math.min(parseInt(c, 36) || 0, MAX_C);
  if (!isFinite(lt)) return;
  if (lt > clock.l) {
    clock.l = lt;
    clock.c = ct;
  } else if (lt === clock.l && ct > clock.c) {
    clock.c = ct;
  }
}

export function get(id) {
  const r = recs.get(id);
  return r && !r.deleted ? r : null;
}

export function getRaw(id) {
  return recs.get(id) || null;
}

export function all(type) {
  const out = [];
  for (const r of recs.values()) if (!r.deleted && (!type || r.type === type)) out.push(r);
  return out;
}

export function allRaw() {
  return [...recs.values()];
}

export function on(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(info) {
  for (const fn of listeners) {
    try {
      fn(info);
    } catch (e) {
      console.error(e);
    }
  }
}

// Seed records use revision "0" so any real edit (on any device) wins.
export async function seed(list) {
  const fresh = [];
  for (const r of list) {
    if (recs.has(r.id)) continue;
    const rec = { ...r, rev: '0', updatedAt: 0, createdAt: 0 };
    recs.set(rec.id, rec);
    fresh.push(rec);
  }
  if (fresh.length) await db.putRecords(fresh);
  return fresh.length;
}

// Save one or more records. `label` (optional) makes the change undoable.
export async function save(list, label = null, opts = {}) {
  if (!Array.isArray(list)) list = [list];
  if (!list.length) return [];
  const now = Date.now();
  const before = [];
  const out = [];
  for (const r of list) {
    const prev = recs.get(r.id);
    before.push(prev ? structuredClone(prev) : null);
    const rec = { ...r, rev: newRev(), updatedAt: now };
    if (!rec.createdAt) rec.createdAt = prev?.createdAt || now;
    recs.set(rec.id, rec);
    out.push(rec);
  }
  writeSeq++;
  if (label) {
    undoStack.push({ label, before, ids: out.map((r) => r.id) });
    if (undoStack.length > 60) undoStack.shift();
    if (!opts.keepRedo) redoStack.length = 0;
  }
  await db.putRecords(out);
  await db.setMeta('clock', clock);
  await db.setMeta('dirty', true);
  emit({ local: true, ids: out.map((r) => r.id), quiet: opts.quiet });
  return out;
}

export function tombstone(r) {
  const t = { id: r.id, type: r.type, page: r.page, deleted: true, createdAt: r.createdAt };
  // An image's part count is kept so whichever device syncs next can remove its copy.
  if (r.type === 'image' && r.cloudParts) t.cloudParts = r.cloudParts;
  return t;
}

export async function remove(list, label = null) {
  if (!Array.isArray(list)) list = [list];
  return save(list.filter(Boolean).map(tombstone), label);
}

export function canUndo() {
  return undoStack.length > 0;
}

export function lastUndoLabel() {
  return undoStack.length ? undoStack[undoStack.length - 1].label : null;
}

// Puts records back to saved copies (null = didn't exist, so it becomes a tombstone).
function restoreList(copies, ids) {
  return copies
    .map((prev, i) => {
      if (prev) {
        const { rev, updatedAt, ...rest } = prev;
        return rest;
      }
      const cur = recs.get(ids[i]);
      return cur ? tombstone(cur) : null;
    })
    .filter(Boolean);
}

const snapshot = (ids) => ids.map((id) => (recs.get(id) ? structuredClone(recs.get(id)) : null));

export async function undo() {
  const entry = undoStack.pop();
  if (!entry) return null;
  const after = snapshot(entry.ids);
  await save(restoreList(entry.before, entry.ids), null);
  redoStack.push({ label: entry.label, after, ids: entry.ids });
  if (redoStack.length > 60) redoStack.shift();
  return entry.label;
}

export function canRedo() {
  return redoStack.length > 0;
}

export function lastRedoLabel() {
  return redoStack.length ? redoStack[redoStack.length - 1].label : null;
}

// Redo the last undone step (his ask, Dec 19). It can be undone again.
export async function redo() {
  const entry = redoStack.pop();
  if (!entry) return null;
  const before = snapshot(entry.ids);
  await save(restoreList(entry.after, entry.ids), null);
  undoStack.push({ label: entry.label, before, ids: entry.ids });
  return entry.label;
}

// Merge records that came from another device (or an import file).
// Newest revision wins per record; returns how many changed.
export async function applyRemote(list) {
  const changed = [];
  for (const r of list) {
    if (!r || !r.id || !r.rev) continue;
    observeRev(r.rev);
    const cur = recs.get(r.id);
    if (!cur || r.rev > cur.rev) {
      recs.set(r.id, r);
      changed.push(r);
    }
  }
  if (changed.length) {
    await db.putRecords(changed);
    await db.setMeta('clock', clock);
    emit({ local: false, ids: changed.map((r) => r.id) });
  }
  return changed.length;
}

export function clearMemory() {
  recs.clear();
  undoStack.length = 0;
  redoStack.length = 0;
}
