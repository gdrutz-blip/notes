// Drag to reorder. Mouse: press and move. Touch: press and hold, then move.
// On a phone, dragging stays within the page you're on (use Move to go
// between pages). On a computer, items can go between columns and into
// empty sections, which show up as drop zones while dragging.
import * as store from '../store.js';
import * as M from '../model.js';
import { ui, render } from './state.js';
import { done, landed } from './actions.js';

const isPhone = () => globalThis.matchMedia?.('(max-width: 899px)').matches ?? false;

let drag = null; // { id, kind, page, ghost, startX, startY, target }
let hoverTimer = null;
let hoverKey = null;

function startDrag(row, x, y) {
  const rec = store.get(row.dataset.id);
  if (!rec || rec.done) return false;
  if (rec.type === 'item' && M.isTickled(rec)) return false;
  const rect = row.getBoundingClientRect();
  const ghost = row.cloneNode(true);
  ghost.classList.add('drag-ghost');
  ghost.style.width = rect.width + 'px';
  ghost.style.left = rect.left + 'px';
  ghost.style.top = rect.top + 'px';
  document.body.append(ghost);
  drag = { id: rec.id, kind: rec.type, page: rec.page, ghost, dx: x - rect.left, dy: y - rect.top, target: null, phone: isPhone() };
  row.classList.add('drag-src');
  ui.dragging = true;
  document.body.classList.add('dragging');
  if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) { /* ignore */ }
  return true;
}

function clearIndicator() {
  document.querySelectorAll('.drop-before, .drop-after, .drop-into').forEach((n) => n.classList.remove('drop-before', 'drop-after', 'drop-into'));
}

function moveDrag(x, y) {
  if (!drag) return;
  drag.ghost.style.left = x - drag.dx + 'px';
  drag.ghost.style.top = y - drag.dy + 'px';
  drag.ghost.style.display = 'none';
  const under = document.elementFromPoint(x, y);
  drag.ghost.style.display = '';
  clearIndicator();
  drag.target = null;
  if (!under) return;
  const pageEl = under.closest('.page');
  const page = pageEl?.dataset.page;
  if (!page) return;
  if (drag.phone && page !== drag.page) return;
  const row = under.closest('.row[data-id]');
  if (row && row.dataset.id !== drag.id && !row.closest('.focus-strip') && !row.closest('.sec.virtual')) {
    const r = row.getBoundingClientRect();
    const before = y < r.top + r.height / 2;
    row.classList.add(before ? 'drop-before' : 'drop-after');
    const container = row.closest('[data-container]');
    drag.target = { page, sectionId: container ? container.dataset.container || null : null, beforeId: before ? row.dataset.id : null, afterId: before ? null : row.dataset.id };
    return;
  }
  const head = under.closest('.sec-head[data-drop="section"]');
  if (head) {
    head.classList.add('drop-into');
    drag.target = { page, sectionId: head.dataset.sectionId, beforeId: null, afterId: null };
    // Hovering over a closed section for a moment opens it.
    const key = head.dataset.sectionId;
    if (hoverKey !== key) {
      hoverKey = key;
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => {
        if (drag && !ui.open[key]) {
          ui.tempOpen.add(key);
          render();
        }
      }, 650);
    }
    return;
  }
  const top = under.closest('.top-group');
  if (top) {
    top.classList.add('drop-into');
    drag.target = { page, sectionId: null, beforeId: null, afterId: null };
  }
}

async function endDrag(commit = true) {
  if (!drag) return;
  const d = drag;
  drag = null;
  clearTimeout(hoverTimer);
  hoverKey = null;
  d.ghost.remove();
  clearIndicator();
  document.querySelectorAll('.drag-src').forEach((n) => n.classList.remove('drag-src'));
  document.body.classList.remove('dragging');
  ui.tempOpen.clear();
  // Keep ui.dragging true for a moment so the drop doesn't count as a tap.
  setTimeout(() => {
    ui.dragging = false;
  }, 50);
  if (commit && d.target) {
    const t = d.target;
    await M.placeAt(d.id, t.page, t.sectionId, t.beforeId, t.afterId);
    if (t.page !== d.page) done(t.page === 'reference' ? 'Moved to Reference as a note' : 'Moved');
    else done('Moved');
    if (!t.beforeId && !t.afterId) landed(t.sectionId, d.id);
  }
  render();
}

export function bindDrag(root) {
  // ----- mouse -----
  let pending = null;
  root.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const row = e.target.closest('.row[data-id]');
    if (!row || e.target.closest('input, button, a, textarea, .proj-toggle') || row.closest('.focus-strip')) return;
    pending = { row, x: e.clientX, y: e.clientY };
  });
  document.addEventListener('mousemove', (e) => {
    if (pending && !drag) {
      if (Math.hypot(e.clientX - pending.x, e.clientY - pending.y) > 6) {
        if (!startDrag(pending.row, pending.x, pending.y)) pending = null;
      }
    }
    if (drag) {
      e.preventDefault();
      moveDrag(e.clientX, e.clientY);
    }
  });
  document.addEventListener('mouseup', () => {
    pending = null;
    if (drag) endDrag(true);
  });

  // ----- touch: press and hold -----
  let hold = null;
  root.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return;
      const row = e.target.closest('.row[data-id]');
      if (!row || e.target.closest('input, button, a, textarea, .proj-toggle') || row.closest('.focus-strip')) return;
      const t = e.touches[0];
      hold = { row, x: t.clientX, y: t.clientY, timer: setTimeout(() => {
        if (hold && startDrag(hold.row, hold.x, hold.y)) moveDrag(hold.x, hold.y);
      }, 420) };
    },
    { passive: true }
  );
  root.addEventListener(
    'touchmove',
    (e) => {
      const t = e.touches[0];
      if (drag) {
        e.preventDefault(); // no scrolling while dragging
        moveDrag(t.clientX, t.clientY);
        return;
      }
      if (hold && Math.hypot(t.clientX - hold.x, t.clientY - hold.y) > 8) {
        clearTimeout(hold.timer);
        hold = null;
      }
    },
    { passive: false }
  );
  const endTouch = (commit) => {
    if (hold) clearTimeout(hold.timer);
    hold = null;
    if (drag) endDrag(commit);
  };
  root.addEventListener('touchend', (e) => {
    if (drag) e.preventDefault();
    endTouch(true);
  });
  root.addEventListener('touchcancel', () => endTouch(false));
  root.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.row[data-id]') && (hold || drag)) e.preventDefault();
  });
}

export function cancelDrag() {
  if (drag) endDrag(false);
}
