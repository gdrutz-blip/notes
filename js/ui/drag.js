// Drag to reorder. Mouse: press and move. Touch: press and hold, then move.
// Dropping on the middle of another task makes it a subtask there (a sub-note in Reference).
// Sections drag by their heading, among the sections at the same level.
// Holding a dragged item near the top or bottom of the list scrolls it. On a phone, holding
// it at the left or right edge of the screen moves to the next page, where it can be dropped.
// On a computer, items can go between columns and into empty sections, which show up as
// drop zones while dragging.
// Deleting is done by dropping on the trash spot that shows while dragging (his ask, Dec 19:
// swiping between pages was deleting things by accident, so swipe to delete is gone).
// Subtasks and sub-notes can be held and dragged too, onto the trash.
// To give up on a move (his ask, Dec 20): drop it on Cancel beside the trash, or back on
// the spot it came from. Nothing changes either way.
// In Reference, dragging a sub-note to the strip along the left side of the page makes it
// a note of its own (his ask, Dec 20; Reference has no sections). The strip floats over the
// list, so nothing moves.
import * as store from '../store.js';
import * as M from '../model.js';
import { ui, render, persist } from './state.js';
import { done, landed, deleteSec, makeNote, showOnMenu } from './actions.js';
import { PAGES, PAGE_NAMES, el } from '../util.js';

const isPhone = () => globalThis.matchMedia?.('(max-width: 899px)').matches ?? false;

let drag = null; // { id, kind, page, view, ghost, x, y, target }
let tickTimer = null;
const EDGE = 24; // px from the screen's side that turns the page
const ZONE = 40; // px from the list's top or bottom that scrolls it
const SETTLE = 12; // px the item must move after pickup before any scrolling or page turn
const TURN_MS = 700;
let hoverTimer = null;
let hoverKey = null;
// Nesting waits for the pointer to rest on the middle of another row (his ask, Dec 19:
// rows were swallowing the dragged one instead of making room). Passing over just shows
// where it would go.
const NEST_MS = 650;
let nest = null; // { id, at }
const LEFT_W = 64; // width of the "Own note" strip on the Reference page's left side
const LEFT_PULL = 24; // px it must be pulled left first, so grabbing near the left doesn't count

// What a press can grab: a row, or a section's heading (not its ⋯ button).
function grabbable(target) {
  if (target.closest('.sec-more, .inline-edit')) return null;
  const head = target.closest('.sec-head.sec-drag');
  if (head) return head;
  const step = target.closest('.steps-inline .step-li[data-step]');
  if (step) return target.closest('input, button, a, textarea') || step.closest('.focus-strip') ? null : step;
  const row = target.closest('.row[data-id]');
  if (!row || target.closest('input, button, a, textarea, .proj-toggle') || row.closest('.focus-strip')) return null;
  return row;
}

function startDrag(node, x, y) {
  if (node.classList.contains('sec-head')) return startSectionDrag(node, x, y);
  if (node.classList.contains('step-li')) return startStepDrag(node, x, y);
  const row = node;
  const rec = store.get(row.dataset.id);
  if (!rec || rec.done) return false;
  // A task waiting in Tickler can be dragged out: dropping it in a list takes it out of Tickler.
  const tickled = rec.type === 'item' && M.isTickled(rec);
  const rect = row.getBoundingClientRect();
  const ghost = row.cloneNode(true);
  ghost.classList.add('drag-ghost');
  ghost.style.width = rect.width + 'px';
  ghost.style.left = rect.left + 'px';
  ghost.style.top = rect.top + 'px';
  document.body.append(ghost);
  drag = { id: rec.id, kind: rec.type, tickled, page: rec.page, view: rec.page, ghost, dx: x - rect.left, dy: y - rect.top, x, y, target: null, phone: isPhone(), edge: null };
  startTicks();
  row.classList.add('drag-src');
  ui.dragging = true;
  document.body.classList.add('dragging');
  if (rec.type === 'item') document.body.classList.add('dragging-item');
  setPageSpots();
  if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) { /* ignore */ }
  return true;
}

// A subtask or sub-note: it can only go to the trash (or, for a sub-note, the left strip).
function startStepDrag(li, x, y) {
  const itemId = li.closest('.steps-inline')?.dataset.item;
  const rec = itemId && store.get(itemId);
  if (!rec || !(rec.steps || []).some((s) => s.id === li.dataset.step)) return false;
  const rect = li.getBoundingClientRect();
  const ghost = li.cloneNode(true);
  ghost.classList.add('drag-ghost', 'step-ghost');
  ghost.style.width = rect.width + 'px';
  ghost.style.left = rect.left + 'px';
  ghost.style.top = rect.top + 'px';
  document.body.append(ghost);
  drag = { id: rec.id, stepId: li.dataset.step, kind: 'step', recType: rec.type, page: rec.page, view: rec.page, ghost, dx: x - rect.left, dy: y - rect.top, x, y, target: null, phone: isPhone(), edge: null };
  if (rec.type === 'note' && rec.page === 'reference') showLeftStrip();
  startTicks();
  li.classList.add('drag-src');
  ui.dragging = true;
  document.body.classList.add('dragging', 'dragging-step');
  if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) { /* ignore */ }
  return true;
}

function startSectionDrag(head, x, y) {
  if (ui.inlineEdit) return false;
  const block = head.closest('.sec[data-section-id]');
  const rec = block && store.get(block.dataset.sectionId);
  if (!rec) return false;
  const rect = head.getBoundingClientRect();
  const ghost = head.cloneNode(true);
  ghost.classList.add('drag-ghost', 'sec-ghost');
  ghost.style.width = rect.width + 'px';
  ghost.style.left = rect.left + 'px';
  ghost.style.top = rect.top + 'px';
  document.body.append(ghost);
  drag = { id: rec.id, kind: 'section', page: rec.page, view: rec.page, parentId: rec.parentId || '', ghost, dx: x - rect.left, dy: y - rect.top, x, y, target: null, phone: isPhone(), edge: null };
  startTicks();
  block.classList.add('drag-src');
  ui.dragging = true;
  document.body.classList.add('dragging', 'dragging-section');
  if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) { /* ignore */ }
  return true;
}

// While a section is dragged: find the sibling section under the pointer.
function moveSectionDrag(under, y) {
  // On a computer, a list's heading dragged into the other column (Personal <-> Teaching)
  // moves the whole list there (his ask, Dec 22).
  const col = under.closest('.page[data-page]')?.dataset.page;
  if (!drag.phone && col && col !== drag.page && !drag.parentId && drag.page !== 'reference' && col !== 'reference') {
    let m = under.closest('.sec[data-section-id]');
    while (m && m.dataset.parentId) m = m.parentElement?.closest('.sec[data-section-id]') || null;
    if (m && m.dataset.page === col) {
      const hr = (m.querySelector(':scope > .sec-head') || m).getBoundingClientRect();
      const before = y < hr.top + hr.height / 2;
      m.classList.add(before ? 'drop-before' : 'drop-after');
      drag.target = { page: col, beforeId: before ? m.dataset.sectionId : null, afterId: before ? null : m.dataset.sectionId };
    } else {
      under.closest('.page[data-page]').classList.add('drop-page');
      drag.target = { page: col, beforeId: null, afterId: null };
    }
    return;
  }
  let n = under.closest('.sec[data-section-id]');
  while (n && (n.dataset.page !== drag.page || (n.dataset.parentId || '') !== drag.parentId)) {
    n = n.parentElement?.closest('.sec[data-section-id]') || null;
  }
  if (!n || n.dataset.sectionId === drag.id) return;
  const head = n.querySelector(':scope > .sec-head') || n;
  const r = head.getBoundingClientRect();
  const before = y < r.top + r.height / 2;
  n.classList.add(before ? 'drop-before' : 'drop-after');
  drag.target = { beforeId: before ? n.dataset.sectionId : null, afterId: before ? null : n.dataset.sectionId };
}

// The strip sits over the left side of the Reference page, below the page's top,
// clear of the phone's page-turn edge.
function showLeftStrip() {
  const pageEl = listFor('reference');
  const strip = leftStrip();
  if (!pageEl || !strip) return;
  const r = pageEl.getBoundingClientRect();
  const left = r.left + (drag.phone ? EDGE : 0);
  drag.left = { from: left, to: left + LEFT_W };
  strip.style.left = left + 'px';
  strip.style.width = LEFT_W + 'px';
  strip.style.top = r.top + 'px';
  strip.style.height = (r.height || 0) + 'px';
  strip.classList.add('show');
}

function onLeftStrip(x) {
  const z = drag.left;
  if (!z || !drag.moved || drag.view !== 'reference') return false;
  if (x < z.from || x >= z.to) return false;
  return drag.x0 >= z.to || x <= drag.x0 - LEFT_PULL;
}

function leftStrip() {
  let strip = document.querySelector('.drop-left');
  if (!strip && document.body) {
    strip = el('div', { class: 'drop-left', 'aria-hidden': 'true' }, el('span', {}, 'Own note'));
    document.body.append(strip);
  }
  return strip;
}

function clearIndicator() {
  document.querySelector('.drop-left')?.classList.remove('left-on');
  document.querySelector('.trash')?.classList.remove('trash-on');
  document.querySelector('.drop-cancel')?.classList.remove('cancel-on');
  document.querySelector('.drop-tickler')?.classList.remove('tickler-on');
  document.querySelectorAll('.drop-to.to-on').forEach((n) => n.classList.remove('to-on'));
  document.querySelectorAll('.drop-before, .drop-after, .drop-into, .drop-page').forEach((n) => n.classList.remove('drop-before', 'drop-after', 'drop-into', 'drop-page'));
}

// While dragging: scroll the list when the finger or pointer rests near its top or bottom,
// and on a phone turn to the next page after a moment at the screen's left or right edge.
function startTicks() {
  clearInterval(tickTimer);
  tickTimer = setInterval(tick, 30);
}

function stopTicks() {
  clearInterval(tickTimer);
  tickTimer = null;
}

function listFor(page) {
  return document.querySelector(`.page[data-page="${page}"]`);
}

function tick() {
  if (!drag) return stopTicks();
  const { x, y } = drag;
  if (drag.target?.trash || drag.target?.cancel || drag.target?.outdent || drag.target?.toPage || drag.target?.tickler) return; // resting on the bar or strip: no scrolling or page turns
  // Picking something up near an edge shouldn't start the list moving (his ask, Dec 20):
  // nothing scrolls or turns until the item has actually been moved.
  if (!drag.moved) return;
  if (nest && (drag.kind === 'item' || drag.kind === 'note') && !drag.target?.into && Date.now() - nest.at >= NEST_MS) moveDrag(x, y);
  // Scroll up or down.
  let pageEl = null;
  if (drag.phone) pageEl = listFor(drag.view);
  else {
    drag.ghost.style.display = 'none';
    pageEl = document.elementFromPoint(x, y)?.closest?.('.page') || null;
    drag.ghost.style.display = '';
  }
  if (pageEl) {
    const r = pageEl.getBoundingClientRect();
    const cap = pageEl.querySelector(':scope > .capture');
    const bottom = r.bottom - (cap ? cap.getBoundingClientRect().height : 0);
    let dy = 0;
    if (r.height && y < r.top + ZONE) dy = -Math.ceil(((r.top + ZONE - y) / ZONE) * 14);
    else if (r.height && y > bottom - ZONE) dy = Math.ceil(((y - (bottom - ZONE)) / ZONE) * 14);
    if (dy) {
      const before = pageEl.scrollTop;
      pageEl.scrollTop = before + dy;
      if (pageEl.scrollTop !== before) moveDrag(x, y);
    }
  }
  // Turn the page (phone, items only).
  if (!drag.phone || drag.kind === 'section' || drag.kind === 'step') return;
  const w = window.innerWidth || document.documentElement.clientWidth;
  const side = x < EDGE ? -1 : x > w - EDGE ? 1 : 0;
  if (!side) {
    drag.edge = null;
    return;
  }
  const now = Date.now();
  if (!drag.edge || drag.edge.side !== side) {
    drag.edge = { side, at: now };
    return;
  }
  if (now - drag.edge.at < TURN_MS) return;
  const i = PAGES.indexOf(drag.view) + side;
  drag.edge = { side, at: now + 400 }; // a short pause before it turns again
  if (i < 0 || i >= PAGES.length) return;
  drag.view = PAGES[i];
  setPageSpots();
  clearIndicator();
  drag.target = null;
  document.dispatchEvent(new CustomEvent('notes:page', { detail: drag.view }));
  if (navigator.vibrate) try { navigator.vibrate(10); } catch (e) { /* ignore */ }
}

function moveDrag(x, y) {
  if (!drag) return;
  if (drag.x0 == null) { drag.x0 = x; drag.y0 = y; }
  else if (!drag.moved && Math.hypot(x - drag.x0, y - drag.y0) > SETTLE) drag.moved = true;
  drag.x = x;
  drag.y = y;
  drag.ghost.style.left = x - drag.dx + 'px';
  drag.ghost.style.top = y - drag.dy + 'px';
  drag.ghost.style.display = 'none';
  const under = document.elementFromPoint(x, y);
  drag.ghost.style.display = '';
  clearIndicator();
  drag.target = null;
  if (!under) return;
  // Phone: the page buttons above Cancel / Delete send it straight to another page.
  const to = under.closest('.drop-to');
  if (to && to.dataset.page) {
    to.classList.add('to-on');
    drag.target = { toPage: to.dataset.page };
    nest = null;
    return;
  }
  // Tasks: drop on Tickler, then pick the day it comes back (Dec 22, his ask).
  const tk = drag.kind === 'item' && under.closest('.drop-tickler');
  if (tk) {
    tk.classList.add('tickler-on');
    drag.target = { tickler: true };
    nest = null;
    return;
  }
  const stop = under.closest('.drop-cancel');
  if (stop) {
    stop.classList.add('cancel-on');
    drag.target = { cancel: true };
    nest = null;
    return;
  }
  if (drag.left && onLeftStrip(x)) {
    leftStrip()?.classList.add('left-on');
    drag.target = { outdent: true };
    nest = null;
    return;
  }
  // Back over where it started: dropping there changes nothing.
  if (onOwnSpot(under)) {
    nest = null;
    return;
  }
  const bin = under.closest('.trash');
  if (bin) {
    bin.classList.add('trash-on');
    drag.target = { trash: true };
    nest = null;
    return;
  }
  if (drag.kind === 'step') return; // subtasks only go to the trash
  if (drag.kind === 'section') return moveSectionDrag(under, y);
  const pageEl = under.closest('.page');
  const page = pageEl?.dataset.page;
  if (!page) return;
  if (drag.phone && page !== drag.view) return;
  const row = under.closest('.row[data-id]');
  if (row && row.dataset.id !== drag.id && !row.closest('.focus-strip') && !row.closest('.sec.virtual')) {
    const r = row.getBoundingClientRect();
    // The middle of another task (or note) makes it a subtask (sub-note) of that one;
    // the top and bottom edges place it before or after, as before.
    const f = r.height ? (y - r.top) / r.height : (y < r.top ? 0 : 1);
    if (f > 0.25 && f < 0.75 && M.canNest(drag.id, row.dataset.id)) {
      const now = Date.now();
      if (!nest || nest.id !== row.dataset.id) nest = { id: row.dataset.id, at: now };
      if (now - nest.at >= NEST_MS) {
        row.classList.add('drop-into');
        drag.target = { into: row.dataset.id };
        return;
      }
    } else nest = null;
    const before = f < 0.5;
    row.classList.add(before ? 'drop-before' : 'drop-after');
    const container = row.closest('[data-container]');
    drag.target = { page, sectionId: container ? container.dataset.container || null : null, beforeId: before ? row.dataset.id : null, afterId: before ? null : row.dataset.id };
    return;
  }
  nest = null;
  const head = under.closest('.sec-head[data-drop="section"]');
  if (head) {
    // The top part of a heading places the row at the end of the list just above it,
    // so the next section doesn't swallow it; lower down drops it into the section.
    const hr = head.getBoundingClientRect();
    const above = hr.height && y < hr.top + hr.height * 0.4 ? listAbove(head.closest('.sec[data-section-id]')) : undefined;
    if (above !== undefined) {
      const list = (page === 'reference' ? M.notesIn(above) : M.activeItems(page, above)).filter((r) => r.id !== drag.id);
      const last = list[list.length - 1];
      head.classList.add('drop-before');
      drag.target = { page, sectionId: above, beforeId: null, afterId: last ? last.id : null, keep: true };
      return;
    }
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

// The list that ends just above a section's heading: the section before it, or the rows of
// the section (or page group) it sits in. Undefined when there is none.
function listAbove(block) {
  if (!block) return undefined;
  const prev = block.previousElementSibling;
  if (prev?.matches('.sec[data-section-id]')) return prev.dataset.sectionId;
  if (prev?.matches('.top-group')) return null;
  const box = block.parentElement?.closest('[data-container]');
  if (box) return box.dataset.container || null;
  return undefined;
}

async function endDrag(commit = true) {
  if (!drag) return;
  const d = drag;
  drag = null;
  nest = null;
  stopTicks();
  clearTimeout(hoverTimer);
  hoverKey = null;
  d.ghost.remove();
  clearIndicator();
  document.querySelectorAll('.drag-src').forEach((n) => n.classList.remove('drag-src'));
  document.body.classList.remove('dragging', 'dragging-section', 'dragging-step', 'dragging-pages', 'dragging-item');
  document.querySelector('.drop-left')?.classList.remove('show');
  ui.tempOpen.clear();
  // Keep ui.dragging true for a moment so the drop doesn't count as a tap.
  setTimeout(() => {
    ui.dragging = false;
  }, 50);
  if (commit && d.target?.cancel) {
    // left as it was
  } else if (commit && d.target?.tickler && d.kind === 'item') {
    await showOnMenu(d.id, d.page);
  } else if (commit && d.target?.toPage && (d.kind === 'item' || d.kind === 'note')) {
    const page = d.target.toPage;
    const res = await M.moveTo(d.id, { page, sectionId: null });
    if (res) done(`Moved to ${PAGE_NAMES[page]}`);
  } else if (commit && d.target?.outdent) {
    if (d.kind === 'step') await makeNote(d.id, d.stepId);
  } else if (commit && d.target?.trash) {
    await dropInTrash(d);
  } else if (commit && d.target?.page && d.kind === 'section' && d.target.page !== d.page) {
    const t = d.target;
    const res = await M.moveSectionToPage(d.id, t.page);
    if (res && !res.into && (t.beforeId || t.afterId)) await M.placeSection(d.id, t.beforeId, t.afterId);
    const rec = store.get(d.id) || res?.into;
    if (res) done(res.into ? `Moved into ${M.sectionLabel(res.into)} on ${PAGE_NAMES[t.page]}` : `Moved ${rec?.name || 'list'} to ${PAGE_NAMES[t.page]}`);
  } else if (commit && d.target && d.kind === 'section') {
    const res = await M.placeSection(d.id, d.target.beforeId, d.target.afterId);
    if (res?.length) done('Section moved');
  } else if (commit && d.target?.into) {
    const tgt = await M.nestInto(d.id, d.target.into);
    if (tgt) {
      if (ui.collapsed.delete(tgt.id)) persist();
      done(`Now a ${tgt.type === 'note' ? 'sub-note' : 'subtask'} of ${tgt.title}`);
    }
  } else if (commit && d.target) {
    const t = d.target;
    await M.placeAt(d.id, t.page, t.sectionId, t.beforeId, t.afterId);
    if (d.tickled && t.page !== 'reference') done('Out of Tickler');
    else if (t.page !== d.page) done(t.page === 'reference' ? 'Moved to Reference as a note' : 'Moved');
    else done('Moved');
    if (!t.beforeId && !t.afterId && !t.keep) landed(t.sectionId, d.id);
  }
  render();
}

async function dropInTrash(d) {
  if (d.kind === 'step') {
    await M.deleteStep(d.id, d.stepId);
    done(d.recType === 'note' ? 'Sub-note deleted' : 'Subtask deleted');
    return;
  }
  const rec = store.get(d.id);
  if (!rec) return;
  // A section asks first, with the usual choice of moving or deleting what's in it.
  if (d.kind === 'section') return deleteSec(rec);
  await M.deleteRecords([rec.id], 'Delete');
  done(rec.type === 'note' ? 'Note deleted' : 'Deleted');
}

// True when the finger is back over the thing being dragged (found by id too,
// in case the list was redrawn mid-drag and lost its .drag-src mark).
function onOwnSpot(under) {
  if (under.closest('.drag-src')) return true;
  if (!drag) return false;
  if (drag.kind === 'step') return under.closest('.step-li')?.dataset.step === drag.stepId;
  if (drag.kind === 'section') return under.closest('.sec[data-section-id]')?.dataset.sectionId === drag.id;
  return under.closest('.row[data-id]')?.dataset.id === drag.id;
}

function trashSpot() {
  let bar = document.querySelector('.drop-bar');
  if (!bar) {
    bar = el(
      'div',
      { class: 'drop-bar', 'aria-hidden': 'true' },
      el('div', { class: 'drop-pages' }, el('div', { class: 'drop-to' }), el('div', { class: 'drop-to' })),
      el(
        'div',
        { class: 'drop-row' },
        el('div', { class: 'drop-cancel' }, el('span', { class: 'trash-icon' }, '✕'), el('span', {}, 'Cancel')),
        el('div', { class: 'drop-tickler' }, el('span', { class: 'trash-icon' }, '⏰'), el('span', {}, 'Tickler')),
        el('div', { class: 'trash' }, el('span', { class: 'trash-icon' }, '🗑'), el('span', {}, 'Delete'))
      )
    );
    document.body.append(bar);
  }
  return bar;
}

// Phone, dragging a task or note: two buttons name the other pages (Dec 22, his "struggling to
// send something to the tab to the right"). Dropping on one moves it to the top of that page.
function setPageSpots() {
  const bar = trashSpot();
  const on = drag && drag.phone && (drag.kind === 'item' || drag.kind === 'note');
  document.body.classList.toggle('dragging-pages', !!on);
  if (!on) return;
  const here = PAGES.indexOf(drag.view);
  const others = PAGES.filter((p) => p !== drag.view);
  bar.querySelectorAll('.drop-to').forEach((b, k) => {
    const p = others[k];
    b.dataset.page = p;
    const left = PAGES.indexOf(p) < here;
    b.textContent = left ? `← ${PAGE_NAMES[p]}` : `${PAGE_NAMES[p]} →`;
    b.setAttribute('aria-label', `Move to ${PAGE_NAMES[p]}`);
  });
}

export function bindDrag(root) {
  trashSpot();
  // ----- mouse -----
  let pending = null;
  root.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const node = grabbable(e.target);
    if (!node) return;
    pending = { row: node, x: e.clientX, y: e.clientY };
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
  // The move and end listeners go on the touched element itself: touch events keep going
  // to it even if the list redraws under the finger, when they would no longer reach root.
  let hold = null;
  let held = null; // the element the finger went down on
  const onMove = (e) => {
    const t = e.touches[0];
    if (!t) return;
    if (drag) {
      e.preventDefault(); // no scrolling while dragging
      moveDrag(t.clientX, t.clientY);
      return;
    }
    // The browser has started scrolling the list or swiping the page: that's not a hold.
    if (hold && (!e.cancelable || Math.hypot(t.clientX - hold.x, t.clientY - hold.y) > 8)) {
      clearTimeout(hold.timer);
      hold = null;
    }
  };
  const endTouch = (commit) => {
    if (hold) clearTimeout(hold.timer);
    hold = null;
    if (held) {
      held.removeEventListener('touchmove', onMove);
      held.removeEventListener('touchend', onEnd);
      held.removeEventListener('touchcancel', onCancel);
      held = null;
    }
    if (drag) endDrag(commit);
  };
  function onEnd(e) {
    if (drag) e.preventDefault();
    endTouch(true);
  }
  function onCancel() {
    endTouch(false);
  }
  root.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return;
      const row = grabbable(e.target);
      if (!row) return;
      endTouch(false);
      const t = e.touches[0];
      held = e.target;
      held.addEventListener('touchmove', onMove, { passive: false });
      held.addEventListener('touchend', onEnd);
      held.addEventListener('touchcancel', onCancel);
      const pagesEl = document.querySelector('.pages');
      const pageEl = row.closest('.page');
      const sx = pagesEl ? pagesEl.scrollLeft : 0;
      const sy = pageEl ? pageEl.scrollTop : 0;
      hold = { row, x: t.clientX, y: t.clientY, timer: setTimeout(() => {
        if (!hold) return;
        // If the list or the pages moved while the finger was down, it was a scroll or a swipe.
        if (pagesEl && Math.abs(pagesEl.scrollLeft - sx) > 2) { hold = null; return; }
        if (pageEl && Math.abs(pageEl.scrollTop - sy) > 2) { hold = null; return; }
        if (startDrag(hold.row, hold.x, hold.y)) moveDrag(hold.x, hold.y);
      }, 420) };
    },
    { passive: true }
  );
  root.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.row[data-id], .sec-head') && (hold || drag)) e.preventDefault();
  });
}

export function cancelDrag() {
  if (drag) endDrag(false);
}
