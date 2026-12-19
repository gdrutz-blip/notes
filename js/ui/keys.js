// Keyboard moves on a computer (his pick, Dec 19): arrow keys pick a row,
// Space ticks it off, E edits it, Enter opens its details, Esc lets go.
import * as store from '../store.js';
import * as M from '../model.js';
import { PAGES } from '../util.js';
import { ui } from './state.js';
import { complete, openDetail, done } from './actions.js';
import { startInlineEdit } from './lists.js';

const doc = () => globalThis.document;

function rowsOf(page) {
  return [...doc().querySelectorAll(`.page[data-page="${page}"] .list .row[data-id]`)];
}

function findRow(id) {
  if (!id) return null;
  return doc().querySelector(`.page .list .row[data-id="${id}"]`);
}

// The highlighted row, if the keyboard has picked one.
export function selRow() {
  return ui.kbOn ? findRow(ui.kbSel) : null;
}

function clearMarks() {
  for (const r of doc().querySelectorAll('.row.kb-sel')) r.classList.remove('kb-sel');
}

function select(row) {
  clearMarks();
  if (!row) {
    ui.kbSel = null;
    ui.kbOn = false;
    return;
  }
  ui.kbSel = row.dataset.id;
  ui.kbOn = true;
  row.classList.add('kb-sel');
  row.focus?.({ preventScroll: true });
  row.scrollIntoView?.({ block: 'nearest' });
  const page = row.closest('.page')?.dataset.page;
  if (page && page !== ui.currentPage) doc().dispatchEvent(new CustomEvent('notes:page', { detail: page }));
}

export function letGo() {
  if (!ui.kbOn) return false;
  clearMarks();
  ui.kbOn = false;
  return true;
}

// After a redraw the rows are new, so the highlight goes back on the same item.
export function reapplySel() {
  if (!ui.kbOn || !ui.kbSel) return;
  const r = findRow(ui.kbSel);
  if (!r) {
    ui.kbOn = false;
    ui.kbSel = null;
    return;
  }
  r.classList.add('kb-sel');
  const a = doc().activeElement;
  if (!a || a === doc().body) r.focus?.({ preventScroll: true });
}

// The row to pick once this one has gone (ticked off): the next one, or the one above.
function neighbour(row) {
  const list = rowsOf(row.closest('.page').dataset.page);
  const i = list.indexOf(row);
  return list[i + 1] || list[i - 1] || null;
}

// Returns true when the key was a keyboard move and has been handled.
export function navKey(e) {
  const k = e.key;
  const sel = selRow();
  if (k === 'ArrowDown' || k === 'ArrowUp') {
    const down = k === 'ArrowDown';
    // A row he last clicked is where the arrows start from.
    const start = sel || findRow(ui.kbSel);
    const page = start?.closest('.page')?.dataset.page || ui.currentPage;
    const list = rowsOf(page);
    if (!list.length) return false;
    e.preventDefault();
    if (!sel && start) {
      select(start);
      return true;
    }
    const i = sel ? list.indexOf(sel) : -1;
    const j = i < 0 ? (down ? 0 : list.length - 1) : Math.max(0, Math.min(list.length - 1, i + (down ? 1 : -1)));
    select(list[j]);
    return true;
  }
  if (k === 'ArrowLeft' || k === 'ArrowRight') {
    if (!sel) return false;
    e.preventDefault();
    const cur = sel.closest('.page').dataset.page;
    const p = PAGES[PAGES.indexOf(cur) + (k === 'ArrowRight' ? 1 : -1)];
    if (!p) return true;
    const from = rowsOf(cur).indexOf(sel);
    const list = rowsOf(p);
    if (list.length) select(list[Math.min(from, list.length - 1)]);
    else {
      letGo();
      doc().dispatchEvent(new CustomEvent('notes:page', { detail: p }));
    }
    return true;
  }
  if (!sel) return false;
  const id = sel.dataset.id;
  const rec = store.get(id);
  if (!rec) return false;
  const key = k.length === 1 ? k.toLowerCase() : k;
  if (key === ' ') {
    e.preventDefault();
    if (rec.type !== 'item') return true; // Reference notes don't tick off
    if (rec.done) {
      M.restoreItem(id).then(() => done('Restored'));
      return true;
    }
    const next = neighbour(sel);
    ui.kbSel = next?.dataset.id || null;
    if (!next) ui.kbOn = false;
    const cb = sel.querySelector('.cb');
    if (cb) cb.checked = true;
    sel.classList.add('completing');
    setTimeout(() => complete(id), 180);
    return true;
  }
  if (key === 'e') {
    e.preventDefault();
    if (rec.type === 'item' || rec.type === 'note') startInlineEdit(sel, rec);
    return true;
  }
  if (key === 'Enter') {
    e.preventDefault();
    if (rec.resurfaced) M.clearResurfaced(id);
    openDetail(id);
    return true;
  }
  return false;
}

// A click puts the arrows' starting point on that row, without the highlight.
export function bindKeys() {
  doc().addEventListener(
    'pointerdown',
    (e) => {
      const row = e.target.closest?.('.page .list .row[data-id]');
      clearMarks();
      ui.kbOn = false;
      if (row) ui.kbSel = row.dataset.id;
    },
    true
  );
}
