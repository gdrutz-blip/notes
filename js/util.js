// Small helpers shared by every module.

export function uid(prefix = '') {
  const a = new Uint8Array(10);
  globalThis.crypto.getRandomValues(a);
  return prefix + Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 16);
}

// Local calendar date as YYYY-MM-DD (uses the device's own time zone).
export function todayStr(d = new Date()) {
  return dateStr(d);
}

export function dateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return dateStr(d);
}

export function nextMonday(s) {
  const d = parseDate(s);
  const day = d.getDay(); // 0 Sun .. 6 Sat
  const add = ((8 - day) % 7) || 7;
  d.setDate(d.getDate() + add);
  return dateStr(d);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function fmtDate(s, today = todayStr()) {
  if (!s) return '';
  if (s === today) return 'Today';
  if (s === addDays(today, 1)) return 'Tomorrow';
  if (s === addDays(today, -1)) return 'Yesterday';
  const d = parseDate(s);
  const t = parseDate(today);
  const base = `${DAYS[d.getDay()]} ${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === t.getFullYear() ? base : `${base}, ${d.getFullYear()}`;
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const URL_RE = /\b((?:https?:\/\/|www\.)[^\s<>"']+)/gi;

// Escapes text, turns web links into clickable links (new tab) and
// optionally wraps matches of `highlight` in <mark>.
export function richText(text, highlight = '') {
  const src = String(text ?? '');
  let out = '';
  let last = 0;
  src.replace(URL_RE, (m, _g, offset) => {
    let url = m;
    // Trailing punctuation is usually not part of the link.
    const trail = url.match(/[).,;:!?]+$/);
    if (trail) url = url.slice(0, -trail[0].length);
    out += hl(src.slice(last, offset), highlight);
    const href = /^https?:/i.test(url) ? url : 'https://' + url;
    out += `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${hl(url, highlight)}</a>`;
    last = offset + url.length;
    return m;
  });
  out += hl(src.slice(last), highlight);
  return out;
}

// The words of a search. A plural also finds the singular ("filters" finds "filter").
export function searchWords(q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  return [...new Set(words)].map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

// Marks every word of the search, on the plain text, so it never cuts into an escaped "&amp;".
function hl(text, q) {
  const words = searchWords(q);
  if (!words.length) return escapeHtml(text);
  words.sort((a, b) => b.length - a.length);
  const re = new RegExp(`(${words.map(escapeRegExp).join('|')})`, 'gi');
  return String(text)
    .split(re)
    .map((part, i) => (i % 2 ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part)))
    .join('');
}

// Line icons, drawn in the text colour, so they look the same on every device.
const ICONS = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  more: '<g fill="currentColor" stroke="none"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></g>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  star: '<path d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
  folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  wait: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  image: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="m5 17.5 5-4.5 3 2.5 3-3 4 4"/>',
  phone: '<path d="M6 4h3l1.5 4.5-2 1.5a11 11 0 0 0 5.5 5.5l1.5-2L20 15v3a2 2 0 0 1-2.2 2A15.5 15.5 0 0 1 4 6.2 2 2 0 0 1 6 4z"/>',
  text: '<path d="M4 6.5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9.5L5 20.5v-4a1 1 0 0 1-1-1z"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m4 7.5 8 6 8-6"/>',
};

export function icon(name, cls = '') {
  const s = document.createElement('span');
  s.className = `ic ic-${name}${cls ? ' ' + cls : ''}`;
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return s;
}

export function debounce(fn, ms) {
  let t;
  const run = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  run.cancel = () => clearTimeout(t);
  return run;
}

// A mailto: link that can't pick up extra fields (cc, body) from the address.
export function mailtoHref(email) {
  return 'mailto:' + encodeURIComponent(String(email).trim()).replace(/%40/g, '@');
}

export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return e;
}

export const PAGES = ['personal', 'teaching', 'reference'];
export const PAGE_NAMES = { personal: 'Personal', teaching: 'Teaching', reference: 'Reference' };
// The group at the top of each page for things without a section.
export const TOP_NAMES = { personal: 'To Do', teaching: 'To Do', reference: 'Notes' };
export const topLabel = (page) => `${TOP_NAMES[page]} (${PAGE_NAMES[page]})`;

export function isTyping(target) {
  if (!target || !target.tagName) return false;
  const t = target.tagName;
  if (t === 'TEXTAREA' || t === 'SELECT') return true;
  if (t === 'INPUT') {
    const type = (target.type || 'text').toLowerCase();
    return !['checkbox', 'radio', 'button', 'submit', 'range', 'file'].includes(type);
  }
  return !!target.isContentEditable;
}
