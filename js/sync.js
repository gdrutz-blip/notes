// Google Drive sync.
//
// How data is stored (chosen for safety):
// - Permission is drive.file only: the app can see just the files it made.
// - Each device writes ONE file of its own ("device-....json") holding every
//   record it knows, deletions included. No two devices ever write the same
//   file, so one upload can never overwrite another device's changes.
// - To sync, a device reads the other devices' files and merges them record
//   by record: the newest revision of each item, note, section or contact
//   wins. Deletions are kept as markers so a deleted item can't come back.
// - Images are separate Drive files, uploaded once.
// - Nothing here ever blocks typing. If sync fails, local changes stay marked
//   as "not uploaded yet" and go up on the next try.

import * as store from './store.js';
import * as db from './db.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_NAME = 'Notes app data';

export const state = { status: 'off', lastSync: null, error: '', pendingImages: 0 };
const listeners = new Set();
let tokenClient = null;
let syncing = false;
let again = false;
let timer = null;
let retryDelay = 15000;
let gisPromise = null;

export function onState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setState(patch) {
  Object.assign(state, patch);
  for (const fn of listeners) fn(state);
}

export function clientId() {
  return localStorage.getItem('notes.clientId') || '';
}

export function setClientId(id) {
  localStorage.setItem('notes.clientId', id.trim());
  tokenClient = null;
}

export function enabled() {
  return localStorage.getItem('notes.syncOn') === '1';
}

function token() {
  try {
    const t = JSON.parse(localStorage.getItem('notes.token') || 'null');
    if (t && t.expiresAt > Date.now()) return t.accessToken;
  } catch (e) {
    /* ignore */
  }
  return null;
}

function saveToken(accessToken, expiresIn) {
  localStorage.setItem('notes.token', JSON.stringify({ accessToken, expiresAt: Date.now() + (Number(expiresIn || 3600) - 120) * 1000 }));
}

// The Google account sync uses, kept on this device so reconnecting doesn't ask which account.
function account() {
  return localStorage.getItem('notes.account') || '';
}

async function rememberAccount() {
  if (account()) return;
  try {
    const res = await api('GET', `${API}/about?fields=user(emailAddress)`);
    const email = res?.user?.emailAddress;
    if (email) localStorage.setItem('notes.account', email);
  } catch (e) {
    /* not needed for syncing */
  }
}

function dropToken() {
  localStorage.removeItem('notes.token');
}

class AuthError extends Error {}

function loadGis() {
  if (globalThis.google?.accounts?.oauth2) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => res();
    s.onerror = () => {
      gisPromise = null;
      rej(new Error('Could not reach Google (offline?)'));
    };
    document.head.append(s);
  });
  return gisPromise;
}

// Opens Google's sign-in popup. Must be called from a tap or click.
export async function connect() {
  const id = clientId();
  if (!id) {
    setState({ status: 'off', error: 'Paste your Google client ID first.' });
    return;
  }
  try {
    await loadGis();
  } catch (e) {
    setState({ status: 'offline', error: e.message });
    return;
  }
  const firstTime = !enabled();
  return new Promise((resolve) => {
    if (!tokenClient) {
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: id,
        scope: SCOPE,
        callback: () => {},
        error_callback: () => {},
      });
    }
    tokenClient.callback = (resp) => {
      if (resp && resp.access_token) {
        saveToken(resp.access_token, resp.expires_in);
        localStorage.setItem('notes.syncOn', '1');
        setState({ status: 'idle', error: '' });
        rememberAccount();
        requestSync(0);
      } else {
        setState({ status: enabled() ? 'reconnect' : 'off', error: resp?.error_description || resp?.error || 'Sign-in was cancelled.' });
      }
      resolve();
    };
    tokenClient.error_callback = (err) => {
      setState({ status: enabled() ? 'reconnect' : 'off', error: err?.message || err?.type || 'Sign-in was cancelled.' });
      resolve();
    };
    // Google's sign-in from a web page lasts about an hour. Reconnecting names the account
    // already used, so Google can usually finish on its own without asking anything.
    const opts = { prompt: firstTime ? 'consent' : '' };
    if (!firstTime && account()) opts.login_hint = account();
    tokenClient.requestAccessToken(opts);
  });
}

export function disconnect() {
  const t = token();
  if (t && globalThis.google?.accounts?.oauth2) google.accounts.oauth2.revoke(t, () => {});
  dropToken();
  localStorage.removeItem('notes.syncOn');
  localStorage.removeItem('notes.account');
  setState({ status: 'off', error: '' });
}

async function api(method, url, { body, headers = {}, raw = false } = {}) {
  const t = token();
  if (!t) throw new AuthError('Sign-in has lapsed');
  let resp;
  try {
    resp = await fetch(url, { method, body, headers: { Authorization: `Bearer ${t}`, ...headers } });
  } catch (e) {
    throw new Error('offline');
  }
  if (resp.status === 401 || (resp.status === 403 && /auth|scope|insufficientPermissions/i.test(await resp.clone().text()))) {
    dropToken();
    throw new AuthError('Sign-in has lapsed');
  }
  if (!resp.ok) throw new Error(`Drive error ${resp.status}`);
  if (raw) return resp;
  const txt = await resp.text();
  return txt ? JSON.parse(txt) : null;
}

const q = (s) => encodeURIComponent(s);

async function findFolder() {
  let id = await db.getMeta('folderId');
  if (id) return id;
  const res = await api('GET', `${API}/files?q=${q("appProperties has { key='notesKind' and value='folder' } and trashed=false")}&fields=files(id,createdTime)&orderBy=createdTime&spaces=drive`);
  if (res.files.length) id = res.files[0].id;
  else {
    const f = await api('POST', `${API}/files?fields=id`, {
      body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder', appProperties: { notesKind: 'folder' } }),
      headers: { 'Content-Type': 'application/json' },
    });
    id = f.id;
  }
  await db.setMeta('folderId', id);
  return id;
}

function multipart(meta, content, mime) {
  const b = 'notes' + Math.random().toString(36).slice(2);
  const body = new Blob([
    `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${b}\r\nContent-Type: ${mime}\r\n\r\n`,
    content,
    `\r\n--${b}--`,
  ]);
  return { body, headers: { 'Content-Type': `multipart/related; boundary=${b}` } };
}

function deviceLabel() {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad/.test(ua)) return 'iphone';
  if (/Android/.test(ua)) return 'android';
  if (/Mac/.test(ua)) return 'mac';
  if (/Windows/.test(ua)) return 'windows';
  if (/CrOS/.test(ua)) return 'chromebook';
  return 'device';
}

// Ask for a sync soon. Many quick edits collapse into one upload.
export function requestSync(delay = 2500) {
  if (!enabled()) return;
  clearTimeout(timer);
  timer = setTimeout(syncNow, delay);
}

export async function syncNow() {
  if (!enabled()) return;
  if (syncing) {
    again = true;
    return;
  }
  if (!token()) {
    setState({ status: 'reconnect', error: '' });
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setState({ status: 'offline' });
    return;
  }
  syncing = true;
  setState({ status: 'syncing' });
  try {
    await runSync();
    retryDelay = 15000;
    setState({ status: 'idle', lastSync: Date.now(), error: '' });
  } catch (e) {
    if (e instanceof AuthError) {
      setState({ status: 'reconnect', error: '' });
    } else {
      setState({ status: e.message === 'offline' ? 'offline' : 'error', error: e.message });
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

async function runSync() {
  const deviceId = store.getDeviceId();
  const folderId = await findFolder();

  // 1. Pull other devices' files that changed since we last read them.
  const list = await api(
    'GET',
    `${API}/files?q=${q("appProperties has { key='notesKind' and value='device' } and trashed=false")}&fields=files(id,modifiedTime,appProperties)&pageSize=200&spaces=drive`
  );
  const seen = (await db.getMeta('seen')) || {};
  let myFileId = await db.getMeta('myFileId');
  for (const f of list.files) {
    if (f.appProperties?.device === deviceId) {
      myFileId = myFileId || f.id;
      continue;
    }
    if (seen[f.id] === f.modifiedTime) continue;
    const data = await api('GET', `${API}/files/${f.id}?alt=media`);
    if (data && Array.isArray(data.records)) await store.applyRemote(data.records);
    seen[f.id] = f.modifiedTime;
    await db.setMeta('seen', seen);
  }

  // 2. Upload images that only exist on this device; trash deleted ones.
  const imageFailures = await pushImages(folderId);

  // 3. Upload this device's file if anything changed here.
  if (await db.getMeta('dirty', true)) {
    const seqAtStart = store.writeSeq;
    const payload = JSON.stringify({ format: 'notes-app-sync', version: 1, deviceId, savedAt: new Date().toISOString(), records: store.allRaw() });
    if (myFileId) {
      try {
        await api('PATCH', `${UPLOAD}/files/${myFileId}?uploadType=media&fields=id`, { body: payload, headers: { 'Content-Type': 'application/json' } });
      } catch (e) {
        if (/ 404$/.test(e.message)) myFileId = null;
        else throw e;
      }
    }
    if (!myFileId) {
      const meta = { name: `device-${deviceLabel()}-${deviceId}.json`, parents: [folderId], mimeType: 'application/json', appProperties: { notesKind: 'device', device: deviceId } };
      const mp = multipart(meta, payload, 'application/json');
      const f = await api('POST', `${UPLOAD}/files?uploadType=multipart&fields=id`, mp);
      myFileId = f.id;
    }
    await db.setMeta('myFileId', myFileId);
    if (store.writeSeq === seqAtStart) await db.setMeta('dirty', false);
    else again = true;
  }
  if (imageFailures) throw new Error(`${imageFailures} picture${imageFailures > 1 ? 's' : ''} didn't upload yet`);
}

async function pushImages(folderId) {
  const trashed = (await db.getMeta('trashedImages')) || {};
  let pending = 0;
  let failed = 0;
  for (const r of store.allRaw()) {
    if (r.type !== 'image') continue;
    if (r.deleted) {
      const live = r.driveFileId;
      if (live && !trashed[r.id]) {
        try {
          await api('PATCH', `${API}/files/${live}`, { body: JSON.stringify({ trashed: true }), headers: { 'Content-Type': 'application/json' } });
        } catch (e) {
          if (e instanceof AuthError) throw e;
          // Already gone from Drive is fine. Anything else: try again next sync.
          if (!/ 404$/.test(e.message)) {
            failed++;
            continue;
          }
        }
        trashed[r.id] = true;
        await db.setMeta('trashedImages', trashed);
      }
      continue;
    }
    // An image brought back with Undo after its Drive copy was trashed gets uploaded again.
    if (r.driveFileId && !trashed[r.id]) continue;
    const blob = await db.getBlob(r.id);
    if (trashed[r.id] && blob) {
      delete trashed[r.id];
      await db.setMeta('trashedImages', trashed);
    } else if (r.driveFileId) continue;
    if (!blob) continue; // made on another device; that device uploads it
    pending++;
    const meta = { name: `image-${r.id}`, parents: [folderId], appProperties: { notesKind: 'image', image: r.id } };
    const mp = multipart(meta, blob, r.mime || blob.type || 'image/jpeg');
    let f;
    try {
      f = await api('POST', `${UPLOAD}/files?uploadType=multipart&fields=id`, mp);
    } catch (e) {
      // Sign-in problems and being offline stop the whole sync. Any other
      // failure skips this picture; the notes still sync and it retries soon.
      if (e instanceof AuthError || e.message === 'offline') throw e;
      failed++;
      continue;
    }
    const cur = store.getRaw(r.id);
    if (cur && !cur.deleted) await store.save({ ...cur, driveFileId: f.id }, null, { quiet: true });
    pending--;
  }
  setState({ pendingImages: pending });
  return failed;
}

// Gets an image made on another device. Returns a Blob or null.
export async function fetchImage(rec) {
  if (!rec?.driveFileId || !enabled() || !token()) return null;
  try {
    const resp = await api('GET', `${API}/files/${rec.driveFileId}?alt=media`, { raw: true });
    const blob = await resp.blob();
    await db.putBlob(rec.id, blob);
    return blob;
  } catch (e) {
    if (e instanceof AuthError) setState({ status: 'reconnect' });
    return null;
  }
}

// Start-up: sync now if connected, then keep up quietly while the app is open.
let started = false;
export function start() {
  if (started) return;
  started = true;
  setState({ status: !enabled() ? 'off' : token() ? 'idle' : 'reconnect' });
  store.on((info) => {
    if (info.local) requestSync();
  });
  requestSync(300);
  globalThis.addEventListener?.('online', () => requestSync(0));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') requestSync(0);
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') requestSync(0);
  }, 60000);
}
