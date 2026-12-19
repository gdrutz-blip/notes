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

function hl(text, q) {
  const esc = escapeHtml(text);
  if (!q) return esc;
  const re = new RegExp(escapeRegExp(escapeHtml(q)), 'gi');
  return esc.replace(re, (m) => `<mark>${m}</mark>`);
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
export const TOP_NAMES = { personal: 'To Do', teaching: 'To Do', reference: 'No section' };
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
