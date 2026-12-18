// One global search across everything, including Done and Tickler.
import * as store from './store.js';
import { isTickled, sectionLabel } from './model.js';
import { todayStr, topLabel } from './util.js';

export function search(query, limit = 150) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const t = todayStr();
  const out = [];
  const hit = (rec, field, text, extra = {}) => {
    const s = String(text || '');
    const lines = s.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(q)) {
        out.push({ rec, field, line: lines[i], lineIndex: i, ...extra });
        return true;
      }
    }
    return false;
  };
  for (const r of store.all()) {
    if (r.type === 'item') {
      const status = r.done ? 'Done' : isTickled(r, t) ? 'Tickler' : 'Active';
      const base = { page: r.page, status };
      let found = hit(r, 'title', r.title, base);
      for (const st of r.steps || []) {
        if (hit(r, 'step', st.text, { ...base, stepId: st.id })) found = true;
        else if (st.waitingOn && hit(r, 'step', `Waiting on ${st.waitingOn}`, { ...base, stepId: st.id })) found = true;
      }
      if (hit(r, 'note', r.note, base)) found = true;
      for (const f of r.followUps || []) if (hit(r, 'followup', 'Follow-up: ' + f, base)) found = true;
    } else if (r.type === 'note') {
      const base = { page: 'reference', status: 'Note' };
      hit(r, 'title', r.title, base);
      hit(r, 'body', r.body, base);
      for (const st of r.steps || []) hit(r, 'step', st.text, { ...base, stepId: st.id });
      if ((r.tags || []).length) hit(r, 'tags', r.tags.map((x) => '#' + x).join(' '), base);
    } else if (r.type === 'contact') {
      const base = { page: 'contacts', status: 'Contact' };
      hit(r, 'name', r.name, base) ||
        hit(r, 'phone', r.phone, base) ||
        hit(r, 'email', r.email, base) ||
        hit(r, 'cnote', r.note, base);
    } else if (r.type === 'section') {
      // Sections aren't results themselves, but help find where things are.
      continue;
    }
    if (out.length > limit * 3) break;
  }
  // Titles first, then active before Tickler before Done.
  const rank = { Active: 0, Note: 0, Contact: 1, Tickler: 2, Done: 3 };
  out.sort((a, b) => (a.field === 'title' ? 0 : 1) - (b.field === 'title' ? 0 : 1) || rank[a.status] - rank[b.status] || (b.rec.updatedAt || 0) - (a.rec.updatedAt || 0));
  return out.slice(0, limit);
}

export function where(rec) {
  if (rec.type === 'contact') return 'Contacts';
  const s = rec.sectionId && store.get(rec.sectionId);
  return s ? sectionLabel(s) : topLabel(rec.page);
}
