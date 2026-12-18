// Sync through Firebase, with the day planner's sign-in.
//
// How it stays safe:
// - Everything lives on the device first (IndexedDB). Firebase holds a copy.
// - Each item, note, section and contact is its own document. Devices merge
//   record by record: the newest revision of each one wins. Deletions are kept
//   as markers so a deleted item can't come back.
// - If an older revision ever lands in Firebase after a newer one, the device
//   holding the newer one sends it again, so every device ends up the same.
// - Pictures are stored as their own documents, in parts.
// - Nothing here ever blocks typing. If sync fails, local changes wait and go
//   up on the next try.

import * as store from './store.js';
import * as db from './db.js';
import * as real from './cloud.js';

const cloud = () => globalThis.__notesCloud || real;
const PART = 700000; // characters of a picture per document (Firestore's limit is 1 MB)
const MAX_IMAGE = 6e6; // bigger pictures stay on this device
const SLOW = globalThis.__notesSlowMs || 20000; // no answer this long means we're offline

export const state = { status: 'off', lastSync: null, error: '', pendingImages: 0, bigImages: 0, email: '' };
const listeners = new Set();
const inFlight = new Map();
let user = null;
let authKnown = false;
let watching = false;
let syncing = false;
let again = false;
let timer = null;
let retryDelay = 15000;

export function onState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setState(patch) {
  Object.assign(state, patch);
  for (const fn of listeners) fn(state);
}

// Sync is on for this device unless it was stopped here.
export function enabled() {
  return localStorage.getItem('notes.syncOn') === '1';
}

export function signedIn() {
  return !!user;
}

function friendly(e) {
  const c = e?.code || e?.message || '';
  if (/wrong-password|invalid-credential|user-not-found|invalid-email|invalid-login/.test(c)) return "That email and password didn't match. Use the same ones as your day planner.";
  if (/too-many-requests/.test(c)) return 'Too many tries. Wait a few minutes and try again.';
  if (/network|offline|unavailable/.test(c)) return "Can't reach Firebase right now (offline?).";
  if (/permission-denied/.test(c)) return 'Firebase refused the sync (permission).';
  return e?.message || 'Something went wrong.';
}

function offlineNow() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

async function handleUser(u) {
  user = u;
  authKnown = true;
  // First time on this device and already signed in (for example in the day planner): start syncing.
  if (u && localStorage.getItem('notes.syncOn') === null) localStorage.setItem('notes.syncOn', '1');
  setState({ email: u?.email || '' });
  if (!enabled()) {
    stopWatch();
    setState({ status: 'off', error: '' });
    return;
  }
  if (!u) {
    stopWatch();
    setState({ status: 'signin' });
    return;
  }
  setState({ status: 'idle', error: '' });
  await startWatch();
  requestSync(0);
}

export async function signIn(email, pw) {
  if (!email || !pw) {
    setState({ error: 'Type your email and password.' });
    return false;
  }
  const prev = localStorage.getItem('notes.syncOn');
  localStorage.setItem('notes.syncOn', '1');
  try {
    await ensureAuth();
    await cloud().signIn(email.trim(), pw);
  } catch (e) {
    if (prev === null) localStorage.removeItem('notes.syncOn');
    else localStorage.setItem('notes.syncOn', prev);
    setState({ error: friendly(e) });
    return false;
  }
  setState({ error: '' });
  const u = cloud().currentUser();
  if (u) await handleUser(u);
  return true;
}

export async function resetPassword(email) {
  if (!email) {
    setState({ error: 'Type your email first.' });
    return false;
  }
  try {
    await cloud().resetPw(email.trim());
    setState({ error: '' });
    return true;
  } catch (e) {
    setState({ error: friendly(e) });
    return false;
  }
}

// Turns sync back on here, after "Stop syncing".
export function resume() {
  localStorage.setItem('notes.syncOn', '1');
  if (authKnown) handleUser(user);
  else ensureAuth();
}

// Stops syncing on this device. The sign-in stays, so the day planner isn't signed out.
export function stop() {
  localStorage.setItem('notes.syncOn', '0');
  stopWatch();
  clearTimeout(timer);
  setState({ status: 'off', error: '' });
}

let authStarting = null;
function ensureAuth() {
  if (authStarting) return authStarting;
  authStarting = cloud()
    .onUser((u) => handleUser(u))
    .catch((e) => {
      authStarting = null;
      if (enabled()) setState({ status: 'offline', error: '' });
      throw e;
    });
  authStarting.catch(() => {});
  return authStarting;
}

async function startWatch() {
  if (watching || !user) return;
  watching = true;
  const since = (await db.getMeta('pulledAt')) || 0;
  // The first answer is waited for, so this device learns what Firebase has before sending.
  let first;
  const firstSnap = new Promise((r) => (first = r));
  try {
    await cloud().watchRecords(since, async (rows) => {
      await onRemote(rows);
      first();
    }, (e) => {
      first();
      watching = false;
      setState({ status: /permission/.test(e?.code || e?.message || '') ? 'error' : 'offline', error: friendly(e) });
      clearTimeout(timer);
      timer = setTimeout(syncNow, retryDelay);
    });
    await withinTime(firstSnap);
  } catch (e) {
    stopWatch();
    throw e;
  }
}

function stopWatch() {
  if (watching) cloud().unwatch();
  watching = false;
}

async function onRemote(rows) {
  if (!rows.length) return;
  const pushed = (await db.getMeta('pushed')) || {};
  let maxAt = (await db.getMeta('pulledAt')) || 0;
  let resend = false;
  for (const { rec, at } of rows) {
    if (at > maxAt) maxAt = at;
    const cur = store.getRaw(rec.id);
    if (cur && rec.rev && cur.rev > rec.rev) {
      delete pushed[rec.id]; // Firebase has an older copy: send ours again
      resend = true;
    } else if (rec.rev) pushed[rec.id] = rec.rev; // Firebase already has this one
  }
  await store.applyRemote(rows.map((r) => r.rec));
  await db.setMeta('pushed', pushed);
  await db.setMeta('pulledAt', maxAt);
  setState({ lastSync: Date.now() });
  if (resend) requestSync(500);
}

// Ask for a sync soon. Many quick edits collapse into one upload.
export function requestSync(delay = 2500) {
  if (!enabled()) return;
  clearTimeout(timer);
  timer = setTimeout(syncNow, delay);
}

export async function syncNow() {
  if (!enabled()) return;
  if (!authKnown) {
    ensureAuth();
    return;
  }
  if (!user) {
    setState({ status: 'signin' });
    return;
  }
  if (syncing) {
    again = true;
    return;
  }
  if (offlineNow()) {
    setState({ status: 'offline' });
    return;
  }
  syncing = true;
  setState({ status: 'syncing' });
  try {
    if (!watching) await startWatch();
    await runSync();
    retryDelay = 15000;
    setState({ status: 'idle', lastSync: Date.now(), error: '' });
  } catch (e) {
    if (e?.code === 'signed-out' || /unauthenticated/.test(e?.code || '')) {
      setState({ status: 'signin', error: '' });
    } else {
      const off = e?.message === 'offline' || /unavailable|network/.test(e?.code || '');
      setState({ status: off ? 'offline' : 'error', error: off ? '' : friendly(e) });
      clearTimeout(timer);
      timer = setTimeout(syncNow, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 5 * 60 * 1000);
    }
  } finally {
    syncing = false;
    if (again) {
      again = false;
      requestSync(500);
    }
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Waits for Firebase, but gives up waiting (not sending) after a while.
async function withinTime(p) {
  const res = await Promise.race([p.then(() => 'done'), sleep(SLOW).then(() => 'slow')]);
  if (res === 'slow') throw new Error('offline');
}

function needsPush(r, pushed) {
  return r.rev && r.rev !== '0' && pushed[r.id] !== r.rev;
}

async function runSync() {
  // 1. Pictures first, so the records that point at them carry their part count.
  const imageFailures = await pushImages();

  // 2. Every record whose newest revision Firebase doesn't have yet.
  const pushed = (await db.getMeta('pushed')) || {};
  const out = store.allRaw().filter((r) => needsPush(r, pushed) && inFlight.get(r.id) !== r.rev);
  if (out.length) {
    out.forEach((r) => inFlight.set(r.id, r.rev));
    const done = () => out.forEach((r) => inFlight.get(r.id) === r.rev && inFlight.delete(r.id));
    const p = cloud()
      .putRecords(out)
      .then(async () => {
        const pm = (await db.getMeta('pushed')) || {};
        for (const r of out) pm[r.id] = r.rev;
        await db.setMeta('pushed', pm);
        done();
      });
    p.catch(done);
    await withinTime(p);
  }
  const now = (await db.getMeta('pushed')) || {};
  if (!store.allRaw().some((r) => needsPush(r, now))) await db.setMeta('dirty', false);
  else if (!inFlight.size) again = true;
  if (imageFailures) throw new Error(`${imageFailures} picture${imageFailures > 1 ? 's' : ''} didn't upload yet`);
}

async function blobToParts(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  const b64 = btoa(bin);
  const parts = [];
  for (let i = 0; i < b64.length; i += PART) parts.push(b64.slice(i, i + PART));
  return parts.length ? parts : [''];
}

function partsToBlob(parts, mime) {
  const bin = atob(parts.join(''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime || 'image/jpeg' });
}

async function pushImages() {
  const cleared = (await db.getMeta('clearedImages')) || {};
  let pending = 0;
  let failed = 0;
  let big = 0;
  for (const r of store.allRaw()) {
    if (r.type !== 'image') continue;
    if (r.deleted) {
      if (r.cloudParts && !cleared[r.id]) {
        try {
          await withinTime(cloud().deleteImage(r.id, r.cloudParts));
        } catch (e) {
          if (e?.code === 'signed-out' || e?.message === 'offline') throw e;
          failed++;
          continue;
        }
        cleared[r.id] = true;
        await db.setMeta('clearedImages', cleared);
      }
      continue;
    }
    // A picture brought back with Undo after its Firebase copy was removed goes up again.
    if (r.cloudParts && !cleared[r.id]) continue;
    const blob = await db.getBlob(r.id);
    if (cleared[r.id] && blob) {
      delete cleared[r.id];
      await db.setMeta('clearedImages', cleared);
    } else if (r.cloudParts) continue;
    if (!blob) continue; // made on another device; that device sends it
    if (blob.size > MAX_IMAGE) {
      big++;
      continue;
    }
    pending++;
    try {
      const parts = await blobToParts(blob);
      await withinTime(cloud().putImage(r.id, parts, r.mime || blob.type || 'image/jpeg'));
      const cur = store.getRaw(r.id);
      if (cur && !cur.deleted) {
        const { driveFileId, ...rest } = cur;
        await store.save({ ...rest, cloudParts: parts.length }, null, { quiet: true });
      }
      pending--;
    } catch (e) {
      // Sign-in problems and being offline stop the whole sync. Any other
      // failure skips this picture; the notes still sync and it retries soon.
      if (e?.code === 'signed-out' || e?.message === 'offline') throw e;
      failed++;
    }
  }
  setState({ pendingImages: pending, bigImages: big });
  return failed;
}

// Gets a picture made on another device. Returns a Blob or null.
export async function fetchImage(rec) {
  if (!rec?.cloudParts || !enabled() || !user) return null;
  try {
    const parts = await cloud().getImage(rec.id, rec.cloudParts);
    if (!parts) return null;
    const blob = partsToBlob(parts, rec.mime);
    await db.putBlob(rec.id, blob);
    return blob;
  } catch (e) {
    return null;
  }
}

// Start-up: Firebase remembers the sign-in, so sync just carries on.
let started = false;
export function start() {
  if (started) return;
  started = true;
  // Left over from Google Drive sync, no longer used.
  for (const k of ['notes.token', 'notes.clientId', 'notes.account']) localStorage.removeItem(k);
  setState({ status: enabled() ? 'syncing' : 'off' });
  store.on((info) => {
    if (info.local) requestSync();
  });
  if (cloud().configured()) ensureAuth();
  globalThis.addEventListener?.('online', () => {
    if (!authKnown) ensureAuth();
    requestSync(0);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') requestSync(0);
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') requestSync(0);
  }, 60000);
}
