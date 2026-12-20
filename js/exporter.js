// "Export everything": one JSON file with all data (images included),
// plus an optional plain-text copy of the Reference notes.
import * as store from './store.js';
import * as db from './db.js';
import * as M from './model.js';
import { uid } from './util.js';

function blobToDataUrl(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(u) {
  const [head, b64] = u.split(',');
  const mime = (head.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

export async function buildExport() {
  const records = store.all();
  const images = {};
  for (const r of records) {
    if (r.type !== 'image') continue;
    const b = await db.getBlob(r.id);
    if (b) images[r.id] = await blobToDataUrl(b);
  }
  return { format: 'notes-app-export', version: 1, exportedAt: new Date().toISOString(), records, images };
}

export function referenceText() {
  const out = [];
  const write = (n) => {
    out.push(`## ${n.title || 'Untitled'}`);
    if ((n.tags || []).length) out.push(n.tags.map((t) => '#' + t).join(' '));
    if (n.body) out.push(n.body);
    for (const st of n.steps || []) {
      const t = (st.text || '').trim();
      if (t) out.push('  '.repeat(st.level || 0) + '- ' + t.replace(/\n/g, '\n' + '  '.repeat((st.level || 0) + 1)));
    }
    out.push('');
  };
  M.notesIn(null).forEach(write);
  for (const s of M.topSections('reference')) {
    const list = M.notesIn(s.id);
    if (!list.length) continue;
    out.push(`# ${s.name}`, '');
    list.forEach(write);
  }
  return out.join('\n');
}

export function download(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

export function stamp() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Restores from an export file. Newer versions already on this device win,
// and anything deleted since the export stays deleted.
export async function importExport(json) {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  if (data.format !== 'notes-app-export' || !Array.isArray(data.records)) throw new Error("This isn't a Notes export file.");
  for (const [id, u] of Object.entries(data.images || {})) {
    if (!(await db.getBlob(id))) await db.putBlob(id, await dataUrlToBlob(u));
  }
  const n = await store.applyRemote(data.records.filter((r) => r.id && r.rev));
  await db.setMeta('dirty', true); // so restored records also sync
  return n;
}

export { uid };
