// One global search across everything, including Done and Tickler.
import * as store from './store.js';
import { isTickled, sectionLabel } from './model.js';
import { todayStr, topLabel, searchWords } from './util.js';

// Every word has to be somewhere in the item (its text, subtasks, notes, tags or section
// name), in any order. The lines shown are the ones that match the most words.
export function search(query, limit = 150) {
  const phrase = query.trim().toLowerCase();
  const words = searchWords(phrase);
  if (!words.length) return [];
  const t = todayStr();
  const out = [];
  for (const r of store.all()) {
    if (r.type !== 'item' && r.type !== 'note' && r.type !== 'contact') continue;
    const { base, fields } = fieldsOf(r, t);
    const s = r.sectionId && store.get(r.sectionId);
    const everything = [...fields.map((f) => f.text || ''), s ? s.name : ''].join('\n').toLowerCase();
    if (!words.every((w) => everything.includes(w))) continue;
    // The best line of each field.
    const hits = [];
    for (const f of fields) {
      let best = null;
      String(f.text || '').split('\n').forEach((line, lineIndex) => {
        const l = line.toLowerCase();
        const n = words.filter((w) => l.includes(w)).length + (l.includes(phrase) ? 0.5 : 0);
        if (n && (!best || n > best.n)) best = { n, line, lineIndex };
      });
      if (best) hits.push({ rec: r, field: f.field, ...f.extra, ...best, ...base });
    }
    const top = Math.max(0, ...hits.map((h) => h.n));
    const all = hits.filter((h) => h.n >= words.length);
    if (all.length) out.push(...all);
    // The words are spread over the item (or some are only in the section's name).
    else if (hits.length) out.push(hits.find((h) => h.n === top));
    else out.push({ rec: r, field: fields[0].field, line: fields[0].text || '', lineIndex: 0, n: 0, ...base });
  }
  // Best match first, then titles, then active before Tickler before Done.
  const rank = { Active: 0, Note: 0, Contact: 1, Tickler: 2, Done: 3 };
  const whole = (h) => (h.n >= words.length ? 0 : h.n > 0 ? 1 : 2);
  const inTitle = (h) => (h.field === 'title' || h.field === 'name' ? 0 : 1);
  out.sort((a, b) => whole(a) - whole(b) || inTitle(a) - inTitle(b) || rank[a.status] - rank[b.status] || b.n - a.n || (b.rec.updatedAt || 0) - (a.rec.updatedAt || 0));
  return out.slice(0, limit);
}

function fieldsOf(r, t) {
  const f = (field, text, extra = {}) => ({ field, text, extra });
  if (r.type === 'contact') {
    return { base: { page: 'contacts', status: 'Contact' }, fields: [f('name', r.name), f('phone', r.phone), f('email', r.email), f('cnote', r.note)] };
  }
  const steps = (r.steps || []).map((st) => f('step', st.text, { stepId: st.id }));
  if (r.type === 'note') {
    const tags = (r.tags || []).map((x) => '#' + x).join(' ');
    return { base: { page: 'reference', status: 'Note' }, fields: [f('title', r.title), f('body', r.body), ...steps, f('tags', tags)] };
  }
  const waiting = (r.steps || []).filter((st) => st.waitingOn).map((st) => f('step', `Waiting on ${st.waitingOn}`, { stepId: st.id }));
  const next = (r.followUps || []).map((x) => f('followup', 'Follow-up: ' + x));
  return { base: { page: r.page, status: r.done ? 'Done' : isTickled(r, t) ? 'Tickler' : 'Active' }, fields: [f('title', r.title), ...steps, ...waiting, f('note', r.note), ...next] };
}

export function where(rec) {
  if (rec.type === 'contact') return 'Contacts';
  const s = rec.sectionId && store.get(rec.sectionId);
  return s ? sectionLabel(s) : topLabel(rec.page);
}
