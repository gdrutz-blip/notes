// Phones: swipe a line to the left, starting on its right half, to delete it (Undo brings it
// back). Works on tasks, notes, subtasks, sub-notes and a new empty line. A swipe that starts
// on the left half, goes right, or goes mostly up and down still scrolls or turns the page.
import * as store from '../store.js';
import * as M from '../model.js';
import { ui } from './state.js';
import { done } from './actions.js';

const SLOP = 10;
const threshold = (w) => Math.min(110, w * 0.35);

function lineOf(target) {
  const line = target.closest('.step-li, .row');
  if (!line || line.closest('.focus-strip, .drag-ghost')) return null;
  if (line.classList.contains('step-li') && !line.closest('.steps-inline') && !line.classList.contains('new-step')) return null;
  if (line.classList.contains('row') && !line.dataset.id && !line.classList.contains('new-row')) return null;
  return line;
}

async function remove(line) {
  const ta = line.querySelector('.inline-edit');
  if (line.classList.contains('new-row') || line.classList.contains('new-step')) {
    // A new line that hasn't been saved: just close it.
    ta?.dispatchEvent(new ta.ownerDocument.defaultView.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    return;
  }
  if (ta) ui.inlineEdit?.cancel();
  if (line.classList.contains('step-li')) {
    const itemId = line.closest('.steps-inline')?.dataset.item;
    const it = itemId && store.get(itemId);
    if (!it || !line.dataset.step) return;
    await M.deleteStep(itemId, line.dataset.step);
    done(it.type === 'note' ? 'Sub-note deleted' : 'Subtask deleted');
    return;
  }
  const rec = store.get(line.dataset.id);
  if (!rec) return;
  await M.deleteRecords([rec.id], 'Delete');
  done(rec.type === 'note' ? 'Note deleted' : 'Deleted');
}

export function bindSwipe(root) {
  let s = null;
  const clear = (line) => {
    line.classList.remove('swiping', 'swipe-armed');
    line.style.transform = '';
  };
  root.addEventListener(
    'touchstart',
    (e) => {
      s = null;
      if (e.touches.length !== 1 || ui.dragging) return;
      const line = lineOf(e.target);
      if (!line) return;
      const r = line.getBoundingClientRect();
      const t = e.touches[0];
      if (r.width && t.clientX < r.left + r.width / 2) return;
      s = { line, x: t.clientX, y: t.clientY, w: r.width || 300, on: false, dx: 0 };
    },
    { passive: true }
  );
  root.addEventListener(
    'touchmove',
    (e) => {
      if (!s) return;
      const t = e.touches[0];
      if (!t) return;
      if (ui.dragging && !s.on) {
        s = null;
        return;
      }
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      if (!s.on) {
        if (Math.abs(dy) > SLOP && Math.abs(dy) >= Math.abs(dx)) {
          s = null; // scrolling up or down
          return;
        }
        if (dx > SLOP) {
          s = null; // going right: leave it to the page
          return;
        }
        if (dx < 0 && Math.abs(dx) > Math.abs(dy)) e.preventDefault(); // don't start turning the page
        if (dx < -SLOP && Math.abs(dx) > Math.abs(dy) * 1.5) {
          s.on = true;
          s.line.classList.add('swiping');
        } else return;
      }
      e.preventDefault();
      s.dx = Math.min(0, dx);
      s.line.style.transform = `translateX(${s.dx}px)`;
      s.line.classList.toggle('swipe-armed', -s.dx > threshold(s.w));
    },
    { passive: false }
  );
  const end = (commit) => {
    if (!s) return;
    const { line, on, dx, w } = s;
    s = null;
    if (!on) return;
    // The lift at the end of a swipe isn't a tap.
    ui.dragging = true;
    setTimeout(() => {
      ui.dragging = false;
    }, 60);
    if (commit && -dx > threshold(w)) {
      line.style.transform = 'translateX(-100%)';
      remove(line).catch(() => clear(line));
    } else clear(line);
  };
  root.addEventListener('touchend', () => end(true));
  root.addEventListener('touchcancel', () => end(false));
}
