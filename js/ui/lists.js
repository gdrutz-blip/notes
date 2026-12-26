// Draws the three pages and the Focus strip.
import * as store from '../store.js';
import * as M from '../model.js';
import { el, icon, richText, fmtDate, todayStr, PAGE_NAMES, TOP_NAMES } from '../util.js';
import { autoGrow } from './text.js';
import { ui, isOpen, toggleOpen, render, renderSync, persist } from './state.js';
import { sectionMenu, openDetail, complete, newSection, clearDone, done, landed, star } from './actions.js';

// ---------- rows ----------

function phoneLinks(it) {
  const s = it.sectionId && store.get(it.sectionId);
  if (!s || s.key !== 'phone') return null;
  const c = M.contactFor(it.title);
  if (!c || !c.phone) return null;
  const num = c.phone.replace(/[^\d+]/g, '');
  return el(
    'span',
    { class: 'quick' },
    el('a', { class: 'q-btn', href: `tel:${num}`, title: `Call ${c.name}`, 'aria-label': `Call ${c.name}` }, icon('phone')),
    el('a', { class: 'q-btn', href: `sms:${num}`, title: `Text ${c.name}`, 'aria-label': `Text ${c.name}` }, icon('text'))
  );
}

export function itemRow(it, opts = {}) {
  const t = todayStr();
  const { total, done: nDone } = M.stepCounts(it);
  // Once every subtask is ticked off (or there are none), the count and the list go;
  // finished subtasks stay in the task's details.
  const hasOpenSteps = total > 0 && nDone < total;
  const classes = ['row', 'item'];
  if (it.done) classes.push('is-done');
  if (it.resurfaced && !opts.today) classes.push('resurfaced');
  if (ui.flash.has(it.id)) classes.push('flash');
  const row = el('div', { class: classes.join(' '), dataset: { id: it.id, kind: 'item', page: it.page }, tabindex: '-1' });
  const cb = el('input', { type: 'checkbox', class: 'cb', 'aria-label': it.done ? 'Restore' : 'Mark done' });
  cb.checked = !!it.done;
  row.append(cb);
  const meta = el('div', { class: 'row-meta' });
  if (opts.pageLabel) meta.append(el('span', { class: 'tag page-tag' }, PAGE_NAMES[it.page]));
  if (opts.today && it.sectionId && store.get(it.sectionId)) meta.append(el('span', { class: 'muted' }, M.sectionLabel(store.get(it.sectionId))));
  if ((it.resurfaced || (opts.today && it.backOn === t)) && !it.done) meta.append(el('span', { class: 'tag back-tag' }, 'Back from Tickler'));
  if (it.done) meta.append(el('span', { class: 'muted' }, `Done ${fmtDate(localDate(it.doneAt), t)}`));
  if (opts.tickler) meta.append(el('span', { class: 'date-label' }, `Shows ${fmtDate(it.showOn, t)}`));
  if ((opts.tickler || it.done) && it.sectionId && store.get(it.sectionId)) meta.append(el('span', { class: 'muted' }, M.sectionLabel(store.get(it.sectionId))));
  if (it.due) meta.append(el('span', { class: 'date-label' + (it.due <= t && !it.done ? ' due' : '') }, fmtDate(it.due, t)));
  if (hasOpenSteps && !opts.today) {
    const open = !ui.collapsed.has(it.id);
    meta.append(el('button', { class: 'proj-toggle', 'aria-expanded': String(open), title: open ? 'Hide subtasks' : 'Show subtasks' }, icon('chevron')));
  }
  const waiting = (it.steps || []).filter((s) => s.waitingOn && !s.done);
  if (waiting.length) meta.append(el('span', { class: 'muted' }, icon('wait'), ` ${waiting.map((s) => s.waitingOn).join(', ')}`));
  if ((it.images || []).length) meta.append(el('span', { class: 'muted' }, icon('image'), ` ${it.images.length}`));
  if (it.starred && !opts.pageLabel) meta.append(el('span', { class: 'star-on', title: 'In Focus' }, icon('star')));
  const pl = !it.done && phoneLinks(it);
  if (pl) meta.append(pl);
  const main = el('div', { class: 'row-main' }, el('div', { class: 'row-title', html: richText(it.title) }));
  if (meta.childNodes.length) main.append(meta);
  row.append(main);
  if (!it.done && !opts.today) row.append(el('button', { class: 'item-add', 'aria-label': 'Add a subtask', title: 'Add a subtask' }, icon('plus')));
  const frag = [row];
  // On a computer, a ✕ takes it off Today (a phone swipes it away instead).
  if (opts.today && !it.done) row.append(el('button', { class: 'today-x', 'aria-label': 'Take off Today', title: 'Take off Today' }, '✕'));
  if (opts.today) return frag; // the Today strip shows one line each; the rest is in its section
  if (hasOpenSteps && !ui.collapsed.has(it.id)) frag.push(stepsInline(it));
  // Follow-ups show under the task, so he can see what comes next (his ask, Dec 19).
  // They become tasks of their own when this one is ticked off.
  if ((it.followUps || []).length && !it.done) frag.push(followUpsInline(it));
  return frag;
}

function followUpsInline(it) {
  const box = el('div', { class: 'fu-inline', dataset: { item: it.id }, title: 'Becomes a task when this one is done. Tap to change, ✕ to remove.' });
  for (const [i, line] of it.followUps.entries()) {
    const p = M.parseLine(it.page, line);
    const r = el('div', { class: 'fu-li' }, el('span', { class: 'fu-arrow', 'aria-hidden': 'true' }, '↳'), el('span', { class: 'fu-t', html: richText('Then: ' + (p.title || line)) }));
    if (p.prefixed && p.label) r.append(el('span', { class: 'muted fu-dest' }, p.label.replace(/^New section: /, '→ ')));
    r.append(el('button', { class: 'fu-x', dataset: { idx: String(i) }, 'aria-label': 'Remove follow-up', title: 'Remove follow-up' }, icon('close')));
    box.append(r);
  }
  return box;
}

function localDate(ms) {
  const d = new Date(ms || Date.now());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// A task's subtasks (with tick boxes) or a note's sub-notes (with a dot, no tick box).
function stepsInline(it) {
  const isNote = it.type === 'note';
  const box = el('div', { class: 'steps-inline' + (isNote ? ' sub-notes' : ''), dataset: { item: it.id } });
  for (const s of it.steps || []) {
    if (!(s.text || '').trim()) continue;
    // Ticked-off subtasks leave the list (his ask, Dec 20); they stay in the task's details.
    if (!isNote && s.done) continue;
    const r = el('div', { class: 'step-li' + (isNote ? ' sub-note' : s.done ? ' checked' : ''), style: `--lvl:${s.level || 0}`, dataset: { step: s.id } });
    if (isNote) r.append(el('span', { class: 'step-dot', 'aria-hidden': 'true' }, '•'));
    else {
      const cb = el('input', { type: 'checkbox', class: 'step-cb', 'aria-label': 'Step done' });
      cb.checked = !!s.done;
      r.append(cb);
    }
    r.append(el('span', { class: 'step-t', html: richText(s.text || ' ') }));
    if (s.waitingOn) r.append(el('span', { class: 'muted wait-chip' }, icon('wait'), ` ${s.waitingOn}${s.waitingDate ? ' · ' + fmtDate(s.waitingDate) : ''}`));
    box.append(r);
  }
  return box;
}

export function noteRow(n, opts = {}) {
  const classes = ['row', 'note'];
  if (ui.flash.has(n.id)) classes.push('flash');
  const row = el('div', { class: classes.join(' '), dataset: { id: n.id, kind: 'note', page: 'reference' }, tabindex: '-1' });
  const first = (n.body || '').split('\n').find((l) => l.trim()) || '';
  const main = el('div', { class: 'row-main' }, el('div', { class: 'row-title', html: richText(n.title || 'Untitled') }));
  const meta = el('div', { class: 'row-meta' });
  if (opts.pageLabel) meta.append(el('span', { class: 'tag page-tag' }, 'Reference'));
  if (first) meta.append(el('span', { class: 'preview', html: richText(first.replace(/^\s*(- |\[(?: |x|X)?\] )/, '')) }));
  for (const t of n.tags || []) meta.append(el('span', { class: 'tag' }, '#' + t));
  if ((n.images || []).length) meta.append(el('span', { class: 'muted' }, icon('image'), ` ${n.images.length}`));
  if (n.starred && !opts.pageLabel) meta.append(el('span', { class: 'star-on' }, icon('star')));
  const { total } = M.stepCounts(n);
  const open = total > 0 && !ui.collapsed.has(n.id);
  if (total) meta.append(el('button', { class: 'proj-toggle', 'aria-expanded': String(open), title: open ? 'Hide sub-notes' : 'Show sub-notes' }, icon('chevron')));
  if (meta.childNodes.length) main.append(meta);
  row.append(
    el('span', { class: 'note-icon', 'aria-hidden': 'true' }, '▤'),
    main,
    el('button', { class: 'item-add', 'aria-label': 'Add a sub-note', title: 'Add a sub-note' }, icon('plus'))
  );
  return open ? [row, stepsInline(n)] : [row];
}

// ---------- sections ----------

function sectionBlock(s, t) {
  const count = M.sectionCount(s, t);
  const open = isOpen(s.id);
  const classes = ['sec'];
  // Reference sections stay in view even when empty, so a new (sub)section doesn't vanish.
  if (!count && !ui.shownEmpty.has(s.id) && s.page !== 'reference') classes.push('empty');
  if (ui.flash.has(s.id)) classes.push('flash');
  if (s.parentId) classes.push('sub');
  if (s.colour && s.colour !== 'none' && M.COLOURS.includes(s.colour)) classes.push('hc', 'hc-' + s.colour);
  const block = el('div', { class: classes.join(' '), dataset: { sectionId: s.id, page: s.page, parentId: s.parentId || '' } });
  const head = el(
    'div',
    { class: 'sec-head sec-drag', title: 'Drag to reorder', dataset: { drop: 'section', sectionId: s.id, page: s.page } },
    el(
      'button',
      { class: 'sec-toggle', 'aria-expanded': String(open) },
      el('span', { class: 'caret' }, icon('chevron')),
      el('span', { class: 'sec-name' }, s.name),
      count ? el('span', { class: 'sec-count' }, String(count)) : el('span', { class: 'sec-count drop-hint' }, ' (empty, drop here)')
    ),
    // + comes last, so every + on the page sits in one column at the right edge.
    el('button', { class: 'more sec-more', 'aria-label': `${s.name} menu`, title: 'Section menu' }, icon('more')),
    addBtn(s.name)
  );
  block.append(head);
  if (open) {
    const body = el('div', { class: 'sec-body', dataset: { container: s.id, page: s.page } });
    const rows = s.page === 'reference' ? M.notesIn(s.id).flatMap((n) => noteRow(n)) : M.activeItems(s.page, s.id, t).flatMap((i) => itemRow(i));
    body.append(...rows);
    for (const sub of M.subsections(s.id)) body.append(sectionBlock(sub, t));
    block.append(body);
  }
  return block;
}

// The + on a section heading: adds a new line at the top of that section.
function addBtn(name) {
  return el('button', { class: 'sec-add', 'aria-label': `Add to ${name}`, title: `Add to ${name}` }, icon('plus'));
}

function virtualBlock(id, title, count, rows, extra = null) {
  const open = isOpen(id);
  const block = el('div', { class: 'sec virtual' + (ui.flash.has(id) ? ' flash' : '') + (count ? '' : ' empty'), dataset: { block: id } });
  block.append(
    el(
      'div',
      { class: 'sec-head' },
      el(
        'button',
        { class: 'sec-toggle', 'aria-expanded': String(open), dataset: { block: id } },
        el('span', { class: 'caret' }, icon('chevron')),
        el('span', { class: 'sec-name' }, title),
        el('span', { class: 'sec-count' }, String(count))
      )
    )
  );
  if (open) {
    const body = el('div', { class: 'sec-body' }, ...rows);
    if (extra) body.append(extra);
    block.append(body);
  }
  return block;
}

// The page's own group for items without a section. Open unless he closes it.
function topBlock(page, t) {
  const key = `top-closed-${page}`;
  const open = !isOpen(key);
  const rows = page === 'reference' ? M.notesIn(null).flatMap((n) => noteRow(n)) : M.activeItems(page, null, t).flatMap((i) => itemRow(i));
  const count = page === 'reference' ? M.notesIn(null).length : M.activeItems(page, null, t).length;
  const block = el('div', { class: 'sec top-group' + (ui.flash.has(`top-${page}`) ? ' flash' : ''), dataset: { page } });
  // Reference has no "To file" group: loose notes sit at the top as headings of their own.
  if (page === 'reference') {
    block.classList.add('bare');
    block.append(el('div', { class: 'sec-body', dataset: { container: '', page } }, ...rows));
    return block;
  }
  block.append(
    el(
      'div',
      { class: 'sec-head' },
      el(
        'button',
        { class: 'sec-toggle', 'aria-expanded': String(open), dataset: { block: key } },
        el('span', { class: 'caret' }, icon('chevron')),
        el('span', { class: 'sec-name' }, TOP_NAMES[page]),
        count ? el('span', { class: 'sec-count' }, String(count)) : null
      ),
      addBtn(TOP_NAMES[page])
    )
  );
  if (open) {
    const body = el('div', { class: 'sec-body', dataset: { container: '', page } }, ...rows);
    block.append(body);
  }
  return block;
}

export function renderPage(page, listEl) {
  const t = todayStr();
  const scroll = listEl.scrollTop;
  listEl.innerHTML = '';
  // Unsorted items land in the To Do group at the top, laid out like the sections below it.
  listEl.append(topBlock(page, t));
  for (const s of M.topSections(page)) listEl.append(sectionBlock(s, t));
  if (page !== 'reference') {
    const tick = M.ticklerItems(page, t);
    if (tick.length || ui.flash.has(`tickler-${page}`)) {
      listEl.append(virtualBlock(`tickler-${page}`, 'Tickler', tick.length, tick.flatMap((i) => itemRow(i, { tickler: true }))));
    }
  }
  if (page !== 'reference') {
    const doneList = M.doneItems(page);
    if (doneList.length) {
      const clear = el('button', { class: 'link-btn clear-done', dataset: { page } }, 'Clear done');
      listEl.append(virtualBlock(`done-${page}`, 'Done', doneList.length, doneList.flatMap((i) => itemRow(i)), clear));
    }
  }
  listEl.scrollTop = scroll;
}

// Today: due, overdue and just back from Tickler, gathered from every section, so nothing
// waits unseen in a closed one. It's gone when there's nothing in it, and never notifies.
export function renderToday(box) {
  bindTodaySwipe(box);
  const list = M.todayList();
  box.innerHTML = '';
  box.hidden = !list.length;
  if (!list.length) return;
  const open = !ui.todayClosed;
  const head = el(
    'button',
    { class: 'today-head', 'aria-expanded': String(open) },
    el('span', { class: 'caret' }, icon('chevron')),
    el('span', { class: 'today-title' }, 'Today'),
    el('span', { class: 'sec-count' }, String(list.length))
  );
  box.append(head);
  if (open) box.append(el('div', { class: 'focus-rows' }, ...list.flatMap((i) => itemRow(i, { pageLabel: true, today: true }))));
}

// Swipe a Today row left or right to take it off Today (Undo in the toast).
// The Today strip sits outside the page scroller, so this swipe never turns the page.
function bindTodaySwipe(box) {
  if (box.dataset.swipe) return;
  box.dataset.swipe = '1';
  let s = null;
  const reset = (row) => {
    row.style.transition = 'transform 0.18s, opacity 0.18s';
    row.style.transform = '';
    row.style.opacity = '';
  };
  box.addEventListener('pointerdown', (e) => {
    const row = e.target.closest('.focus-rows .row');
    if (!row || e.button > 0 || e.target.closest('.cb, a, .inline-edit, .today-x')) return;
    s = { row, id: row.dataset.id, x: e.clientX, y: e.clientY, dx: 0, on: false, pid: e.pointerId };
  });
  box.addEventListener('pointermove', (e) => {
    if (!s || e.pointerId !== s.pid) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (!s.on) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { s = null; return; } // a scroll
      if (Math.abs(dx) < 12) return;
      s.on = true;
      try { box.setPointerCapture?.(e.pointerId); } catch {}
    }
    s.dx = dx;
    s.row.style.transition = 'none';
    s.row.style.transform = `translateX(${dx}px)`;
    s.row.style.opacity = String(Math.max(0.25, 1 - Math.abs(dx) / 260));
  });
  const end = async (e) => {
    if (!s || (e && e.pointerId !== s.pid)) return;
    const { row, id, dx, on } = s;
    s = null;
    if (!on) return;
    ui.swipedAt = Date.now(); // so the click that follows doesn't open the task
    const width = row.getBoundingClientRect().width || 300;
    if (Math.abs(dx) > Math.min(110, width * 0.3)) {
      row.style.transition = 'transform 0.16s, opacity 0.16s';
      row.style.transform = `translateX(${dx > 0 ? width : -width}px)`;
      row.style.opacity = '0';
      setTimeout(async () => {
        await M.dismissToday(id);
        done('Taken off Today');
      }, 160);
    } else reset(row);
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', (e) => {
    if (s && s.on) reset(s.row);
    s = null;
  });
}

export function renderFocus(box) {
  const list = M.focusList();
  box.innerHTML = '';
  box.hidden = !list.length;
  document.body.classList.toggle('focus-only', ui.focusOnly && list.length > 0);
  if (!list.length) return;
  const head = el(
    'div',
    { class: 'focus-head' },
    el('span', { class: 'focus-title' }, icon('star'), 'Focus', el('span', { class: 'sec-count' }, String(list.length))),
    el(
      'label',
      { class: 'focus-only-toggle' },
      (() => {
        const c = el('input', { type: 'checkbox', class: 'focus-only-cb' });
        c.checked = ui.focusOnly;
        return c;
      })(),
      ' Show only Focus'
    ),
    el('button', { class: 'link-btn focus-clear' }, 'Clear all')
  );
  const rows = el('div', { class: 'focus-rows' });
  for (const r of list) rows.append(...(r.type === 'note' ? noteRow(r, { pageLabel: true }) : itemRow(r, { pageLabel: true })));
  box.append(head, rows);
}

// ---------- events (delegated) ----------

const DOUBLE_MS = 400;
let lastTap = { id: null, t: 0 };

// The same keys on every page, in every line you type in:
// Enter saves and closes the line (his ask, Dec 19: no new line opening by itself),
// Alt+Enter saves and opens a new line below, Ctrl+Enter (Cmd+Enter) saves and opens a line
// under it (a subtask, or a sub-note in Reference), Shift+Enter is a line break.

function enterKind(e) {
  if (e.key !== 'Enter' || e.isComposing) return null;
  if (e.shiftKey && !(e.ctrlKey || e.metaKey)) return 'break';
  if (e.ctrlKey || e.metaKey) return 'sub';
  if (e.altKey) return 'enter';
  return 'done';
}

export function insertBreak(ta) {
  ta.setRangeText('\n', ta.selectionStart, ta.selectionEnd, 'end');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

const isEmptyBackspace = (e, ta) => e.key === 'Backspace' && !ta.value && !e.isComposing;
const cleanText = (ta) => ta.value.replace(/\r/g, '').trim();

function pageList(page) {
  return document.querySelector(`.page[data-page="${page}"] .list`);
}

// The row of a record in its page's list, plus its subtasks box when it has one.
function rowParts(page, id) {
  const row = pageList(page)?.querySelector(`.row[data-id="${id}"]`);
  if (!row) return {};
  const nx = row.nextElementSibling;
  const steps = nx?.classList.contains('steps-inline') && nx.dataset.item === id ? nx : null;
  const nf = (steps || row).nextElementSibling;
  const fu = nf?.classList.contains('fu-inline') && nf.dataset.item === id ? nf : null;
  return { row, steps, fu };
}

// Where in the text a click landed, as a character offset, so the edit box can put the
// cursor right there (his ask, Dec 19). Null when the browser can't tell.
function clickOffset(container, e) {
  if (!e || e.clientX == null) return null;
  const doc = container.ownerDocument;
  let node = null;
  let off = 0;
  if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(e.clientX, e.clientY);
    if (p) ({ offsetNode: node, offset: off } = p);
  } else if (doc.caretRangeFromPoint) {
    const r = doc.caretRangeFromPoint(e.clientX, e.clientY);
    if (r) ({ startContainer: node, startOffset: off } = r);
  }
  if (!node || !container.contains(node) || node.nodeType !== 3) return null;
  const walker = doc.createTreeWalker(container, 4 /* text */);
  let total = 0;
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (t === node) return total + off;
    total += t.nodeValue.length;
  }
  return null;
}

// The click's spot in the shown text, matched to the text being edited (they're the same
// unless the row showed something else, like "Untitled"). Falls back to the end.
function cursorAt(shownEl, value, e) {
  const off = clickOffset(shownEl, e);
  if (off == null) return value.length;
  const shown = shownEl.textContent;
  if (shown !== value && !value.startsWith(shown.slice(0, off))) return value.length;
  return Math.max(0, Math.min(off, value.length));
}

// Edit a row's text in place. Clicking away saves, Esc cancels, Enter / Ctrl+Enter save and
// open the next line, Shift+Enter adds a line (extra lines go into the task's note or the
// note's body). Backspace in an emptied line deletes the task or note (Undo brings it back).
// Prefixes work here too ("e milk" moves it to Errands, "A >> B" adds a follow-up).
// Phones: putting the keyboard away (Android's back button) hides it without leaving the
// text box, which left an edit box sitting on the list. Save and close the edit then.
let kbWatch = null;
export function watchKeyboard() {
  const vv = globalThis.visualViewport;
  if (!vv || kbWatch) return;
  kbWatch = { full: vv.height, up: false };
  vv.addEventListener('resize', () => {
    const h = vv.height;
    const typing = document.activeElement?.matches?.('input, textarea, [contenteditable="true"]');
    if (!ui.inlineEdit) {
      if (!typing) kbWatch.full = h;
      kbWatch.up = false;
      return;
    }
    if (h < kbWatch.full - 120) kbWatch.up = true;
    else if (kbWatch.up && h >= kbWatch.full - 60) {
      kbWatch.up = false;
      ui.inlineEdit.finish(true);
    }
  });
}

export function startInlineEdit(row, rec, clickEv = null) {
  if (ui.inlineEdit) {
    if (ui.inlineEdit.id === rec.id) return;
    ui.inlineEdit.finish(true);
  }
  const titleEl = row.querySelector('.row-title');
  if (!titleEl) return;
  const ta = el('textarea', { class: 'inline-edit', rows: 1, spellcheck: 'true', autocapitalize: 'sentences', enterkeyhint: 'done', 'aria-label': 'Edit text' });
  ta.value = rec.title || '';
  const pos = cursorAt(titleEl, ta.value, clickEv);
  titleEl.replaceWith(ta);
  row.classList.add('editing');
  // Back from Tickler: the highlight has done its job once the row is touched.
  if (rec.resurfaced) {
    row.classList.remove('resurfaced');
    row.querySelector('.back-tag')?.remove();
    M.clearResurfaced(rec.id);
  }
  watchKeyboard();
  let finished = false;
  const finish = async (save, next = null) => {
    if (finished) return;
    finished = true;
    if (ui.inlineEdit?.id === rec.id) ui.inlineEdit = null;
    const v = cleanText(ta);
    // Show the plain row again straight away: the list can't redraw while another row is being edited.
    const shown = (save && v ? v.split('\n')[0] : rec.title) || (rec.type === 'note' ? 'Untitled' : '');
    if (ta.isConnected) ta.replaceWith(el('div', { class: 'row-title', html: richText(shown) }));
    row.classList.remove('editing');
    let id = rec.id;
    if (save && v && v !== rec.title && store.get(rec.id)) {
      const res = await M.setTitle(rec.id, v);
      if (res?.intoTask) {
        done(`Moved into ${res.intoTask} as a ${rec.type === 'note' ? 'sub-note' : 'subtask'}`);
        id = null;
      } else if (res?.moved) {
        const s = res.sectionId && store.get(res.sectionId);
        done(`Moved to ${s ? M.sectionLabel(s) : TOP_NAMES[rec.page] || 'To Do'}`);
        landed(res.sectionId, rec.id);
      }
    }
    const cur = id && store.get(id);
    if (next && cur && !cur.done) {
      renderSync();
      if (next === 'enter') return openNewLine({ page: cur.page, afterId: cur.id, sectionId: cur.type === 'note' ? cur.sectionId || null : M.effectiveSection(cur) });
      if (next === 'sub') return openNewStep(cur.id);
    }
    render();
  };
  const remove = async () => {
    if (finished) return;
    finished = true;
    if (ui.inlineEdit?.id === rec.id) ui.inlineEdit = null;
    row.remove();
    if (store.get(rec.id)) {
      await M.deleteRecords([rec.id], 'Delete');
      done(rec.type === 'note' ? 'Note deleted' : 'Deleted');
    } else render();
  };
  ui.inlineEdit = { id: rec.id, finish, cancel: () => finish(false) };
  ta.addEventListener('keydown', (e) => {
    const k = enterKind(e);
    if (k === 'break') {
      e.preventDefault();
      insertBreak(ta);
    } else if (k) {
      e.preventDefault();
      finish(true, k);
    } else if (isEmptyBackspace(e, ta)) {
      e.preventDefault();
      remove();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    }
  });
  ta.addEventListener('blur', () => finish(true));
  autoGrow(ta);
  ta.focus();
  ta.selectionStart = ta.selectionEnd = pos;
}

// A blank line for typing something new. Enter or Ctrl+Enter with text saves it and opens
// the next line; Esc, an empty Enter, Backspace on the empty line or clicking away with
// nothing typed closes it. Ctrl+Enter on the empty line calls onEmptySub (a subtask line
// moves in a level), or does nothing.
function blankLine({ place, cls, style = '', label, save, onNext, onEmptySub = null }) {
  if (ui.inlineEdit) ui.inlineEdit.finish(true);
  const ta = el('textarea', { class: 'inline-edit', rows: 1, spellcheck: 'true', autocapitalize: 'sentences', enterkeyhint: 'done', 'aria-label': label });
  const box = el('div', { class: cls, style }, ta);
  place(box);
  let finished = false;
  let own = null;
  const finish = async (mode) => {
    if (finished) return;
    finished = true;
    if (ui.inlineEdit === own) ui.inlineEdit = null;
    const v = cleanText(ta);
    // Plain text while it saves, so it never looks like a second open edit box.
    if (mode && v) ta.replaceWith(el('div', { class: 'row-title', html: richText(v.split('\n')[0]) }));
    else box.remove();
    const res = mode && v ? await save(v) : null;
    box.remove();
    if ((mode === 'enter' || mode === 'sub' || mode === 'done') && v) {
      renderSync();
      onNext(mode, res);
      if (mode === 'done') render();
      return;
    }
    render();
  };
  // finish(true) from elsewhere (another row clicked) means "save, don't open another".
  own = { id: '__new__', finish: (keep) => finish(keep ? 'blur' : null), cancel: () => finish(null) };
  ui.inlineEdit = own;
  ta.addEventListener('keydown', (e) => {
    const k = enterKind(e);
    if (k === 'break') {
      e.preventDefault();
      insertBreak(ta);
    } else if (k === 'sub' && !cleanText(ta)) {
      e.preventDefault();
      if (onEmptySub) onEmptySub(box);
    } else if (k) {
      e.preventDefault();
      finish(k);
    } else if (isEmptyBackspace(e, ta) || e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish(null);
    }
  });
  ta.addEventListener('blur', () => finish('blur'));
  autoGrow(ta);
  ta.focus();
  return box;
}

// A new item or note: after afterId, or at the top of a section (sectionId null is To Do).
export function openNewLine({ page, sectionId = null, afterId = null }) {
  let place = null;
  if (afterId) {
    const { row, steps, fu } = rowParts(page, afterId);
    const anchor = fu || steps || row;
    if (anchor) place = (box) => anchor.after(box);
  } else {
    const list = pageList(page);
    const body = sectionId ? list?.querySelector(`.sec[data-section-id="${sectionId}"] > .sec-body`) : list?.querySelector('.top-group > .sec-body');
    if (body) {
      body.querySelector(':scope > .top-empty')?.remove();
      place = (box) => body.prepend(box);
    }
  }
  if (!place) return render();
  const isNote = page === 'reference';
  blankLine({
    place,
    cls: 'row new-row' + (isNote ? ' note' : ' item'),
    label: isNote ? 'New note' : 'New task',
    save: (text) => (afterId ? M.addItemAfter(afterId, text) : M.addToSection(page, sectionId, text)),
    onNext: (mode, res) => {
      const rec = res && (res.note || res.item);
      const stayed = rec && !res.step && (res.sectionId || null) === (sectionId || null);
      if (res && !stayed) done(res.step ? `Added a subtask to ${res.item.title}` : `Added to ${res.sectionId && store.get(res.sectionId) ? M.sectionLabel(store.get(res.sectionId)) : TOP_NAMES[page]}`);
      if (mode === 'done') return;
      if (mode === 'sub' && stayed) return openNewStep(rec.id);
      openNewLine({ page, sectionId, afterId: stayed ? rec.id : afterId });
    },
  });
}

// The last step in the run that starts at index k (the step and everything indented under it).
function subtreeEnd(steps, k) {
  const base = steps[k].level || 0;
  let j = k;
  while (j + 1 < steps.length && (steps[j + 1].level || 0) > base) j++;
  return j;
}

// A new subtask (or sub-note, in Reference) on a task or note. At the end of the list by
// default; after afterId as its next sibling, or as its first child when child is set.
export function openNewStep(itemId, { afterId = null, child = false } = {}) {
  const it = store.get(itemId);
  if (!it || (it.type !== 'item' && it.type !== 'note')) return render();
  if (ui.collapsed.delete(itemId)) {
    persist();
    renderSync();
  }
  const { row, steps } = rowParts(it.page, itemId);
  if (!row) return render();
  let box = steps;
  if (!box) {
    box = el('div', { class: 'steps-inline', dataset: { item: itemId } });
    row.after(box);
  }
  const all = it.steps || [];
  const k = afterId ? all.findIndex((s) => s.id === afterId) : -1;
  let lvl = 0;
  let anchorId = null;
  if (k >= 0) {
    const base = all[k].level || 0;
    lvl = child ? Math.min(base + 1, 3) : base;
    const j = child ? k : subtreeEnd(all, k);
    // the last step at or before j that shows in the list
    for (let x = j; x >= 0 && !anchorId; x--) if ((all[x].text || '').trim()) anchorId = all[x].id;
  }
  const anchor = anchorId && box.querySelector(`.step-li[data-step="${anchorId}"]`);
  const isNote = it.type === 'note';
  blankLine({
    place: (b) => (anchor ? anchor.after(b) : k >= 0 ? box.prepend(b) : box.append(b)),
    cls: 'step-li new-step' + (isNote ? ' sub-note' : ''),
    style: `--lvl:${lvl}`,
    label: isNote ? 'New sub-note' : 'New subtask',
    save: (text) => (k >= 0 ? M.addStep(itemId, text, { afterId, child, level: lvl }) : M.addStep(itemId, text, { level: lvl })),
    onEmptySub: (b) => {
      lvl = Math.min(lvl + 1, 3);
      b.style.setProperty('--lvl', lvl);
    },
    onNext: (mode, st) => {
      if (!st || mode === 'done') return render();
      openNewStep(itemId, { afterId: st.id, child: mode === 'sub' });
    },
  });
}

// Edit a subtask or sub-note right in the list. Same keys as everywhere: Enter adds the next
// one, Ctrl+Enter one under it, Shift+Enter a line break, Backspace in an emptied line
// deletes it, Esc cancels, clicking away saves.
export function startStepEdit(stepEl, itemId, stepId, clickEv = null) {
  const it = store.get(itemId);
  const step = it && (it.steps || []).find((s) => s.id === stepId);
  if (!step) return;
  const key = `${itemId}:${stepId}`;
  if (ui.inlineEdit) {
    if (ui.inlineEdit.id === key) return;
    ui.inlineEdit.finish(true);
  }
  const textEl = stepEl.querySelector('.step-t');
  if (!textEl) return;
  const ta = el('textarea', { class: 'inline-edit', rows: 1, spellcheck: 'true', autocapitalize: 'sentences', enterkeyhint: 'done', 'aria-label': 'Edit text' });
  ta.value = step.text || '';
  const pos = cursorAt(textEl, ta.value, clickEv);
  textEl.replaceWith(ta);
  stepEl.classList.add('editing');
  let finished = false;
  const finish = async (save, next = null) => {
    if (finished) return;
    finished = true;
    if (ui.inlineEdit?.id === key) ui.inlineEdit = null;
    const v = cleanText(ta);
    if (ta.isConnected) ta.replaceWith(el('span', { class: 'step-t', html: richText((save && v) || step.text || ' ') }));
    stepEl.classList.remove('editing');
    if (save && v && v !== step.text) await M.setStepText(itemId, stepId, v);
    if ((next === 'enter' || next === 'sub') && store.get(itemId)) {
      renderSync();
      return openNewStep(itemId, { afterId: stepId, child: next === 'sub' });
    }
    render();
  };
  const remove = async () => {
    if (finished) return;
    finished = true;
    if (ui.inlineEdit?.id === key) ui.inlineEdit = null;
    stepEl.remove();
    await M.deleteStep(itemId, stepId);
    done(it.type === 'note' ? 'Sub-note deleted' : 'Subtask deleted');
  };
  ui.inlineEdit = { id: key, finish, cancel: () => finish(false) };
  ta.addEventListener('keydown', (e) => {
    const k = enterKind(e);
    if (k === 'break') {
      e.preventDefault();
      insertBreak(ta);
    } else if (k) {
      e.preventDefault();
      finish(true, k);
    } else if (isEmptyBackspace(e, ta)) {
      e.preventDefault();
      remove();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    }
  });
  ta.addEventListener('blur', () => finish(true));
  autoGrow(ta);
  ta.focus();
  ta.selectionStart = ta.selectionEnd = pos;
}

export function bindListEvents(root) {
  watchKeyboard();
  root.addEventListener('click', async (e) => {
    const target = e.target;
    if (target.closest('a')) return; // links open in a new tab, nothing else
    if (ui.swipedAt && Date.now() - ui.swipedAt < 400) return; // end of a Today swipe, not a tap
    const tx = target.closest('.today-x');
    if (tx) {
      e.stopPropagation();
      const tid = tx.closest('.row')?.dataset.id;
      if (tid) { await M.dismissToday(tid); done('Taken off Today'); }
      return;
    }
    const row = target.closest('.row');
    const id = row?.dataset.id;
    if (target.classList.contains('cb') && id) {
      e.stopPropagation();
      const it = store.get(id);
      if (!it) return;
      if (it.done) {
        await M.restoreItem(id);
        done('Restored');
      } else {
        target.checked = true;
        row.classList.add('completing');
        setTimeout(() => complete(id), 180);
      }
      return;
    }
    const stepEl = target.closest('.step-li[data-step]');
    if (stepEl && !target.classList.contains('step-cb')) {
      if (target.closest('.inline-edit') || ui.dragging) return;
      const itemId = stepEl.closest('.steps-inline')?.dataset.item;
      if (itemId) startStepEdit(stepEl, itemId, stepEl.dataset.step, e);
      return;
    }
    const fuX = target.closest('.fu-x');
    if (fuX && !ui.dragging) {
      e.stopPropagation();
      const itemId = fuX.closest('.fu-inline').dataset.item;
      await M.removeFollowUp(itemId, Number(fuX.dataset.idx));
      done('Follow-up removed');
      return;
    }
    const fu = target.closest('.fu-inline');
    if (fu && !ui.dragging) {
      openDetail(fu.dataset.item);
      return;
    }
    if (target.classList.contains('step-cb')) {
      const itemId = target.closest('.steps-inline').dataset.item;
      const stepId = target.closest('.step-li').dataset.step;
      const wasDone = store.get(itemId)?.steps?.find((s) => s.id === stepId)?.done;
      await M.toggleStep(itemId, stepId);
      if (!wasDone) done('Ticked off');
      return;
    }
    // Reference: a note with sub-notes reads as a heading, so tapping its name opens or closes
    // the sub-notes, like a list heading on the other pages (his ask, Dec 25). A double tap still
    // opens the details, where the name can be changed.
    const refHead = id && row.classList.contains('note') && !row.classList.contains('editing') && row.closest('.page[data-page="reference"]') && target.closest('.row-title') && !target.closest('.inline-edit, a') && row.querySelector('.proj-toggle');
    if (refHead && !ui.dragging) {
      e.stopPropagation();
      const now = Date.now();
      const second = lastTap.id === id && now - lastTap.t < DOUBLE_MS;
      if (ui.collapsed.has(id)) ui.collapsed.delete(id);
      else ui.collapsed.add(id);
      persist();
      if (second) {
        lastTap = { id: null, t: 0 };
        renderSync();
        openDetail(id);
        return;
      }
      lastTap = { id, t: now };
      render();
      return;
    }
    // The fold arrow, or the empty space to the right of the text on a task with subtasks,
    // folds or unfolds them. Tapping the text itself still edits it.
    const besideText = row && !row.classList.contains('editing') && !target.closest('.row-title, .inline-edit, button, a, input, textarea') && row.querySelector('.proj-toggle');
    if (id && !ui.dragging && (target.closest('.proj-toggle') || besideText)) {
      e.stopPropagation();
      lastTap = { id: null, t: 0 };
      if (ui.collapsed.has(id)) ui.collapsed.delete(id);
      else ui.collapsed.add(id);
      persist();
      render();
      return;
    }
    if (target.closest('.today-head')) {
      ui.todayClosed = !ui.todayClosed;
      persist();
      render();
      return;
    }
    if (target.closest('.item-add') && id) {
      e.stopPropagation();
      // In Focus the task's own section may be closed, so its details are the place to add.
      if (row.closest('.focus-strip')) return openDetail(id);
      openNewStep(id);
      return;
    }
    if (target.closest('.sec-more')) {
      const sid = target.closest('.sec').dataset.sectionId;
      const s = store.get(sid);
      if (s) sectionMenu(target.closest('.sec-more'), s);
      return;
    }
    const add = target.closest('.sec-add');
    if (add && !ui.dragging) {
      const sec = add.closest('.sec');
      const page = sec.dataset.page || sec.closest('.page')?.dataset.page;
      const sid = sec.dataset.sectionId || null;
      if (sid) {
        ui.open[sid] = true;
        ui.shownEmpty.add(sid);
      } else delete ui.open[`top-closed-${page}`];
      persist();
      renderSync();
      openNewLine({ page, sectionId: sid });
      return;
    }
    const tog = target.closest('.sec-toggle');
    if (tog && ui.dragging) return; // the end of a section drag isn't a tap
    if (tog) {
      const sec = tog.closest('.sec');
      const key = sec.dataset.sectionId || tog.dataset.block;
      toggleOpen(key);
      render();
      return;
    }
    if (target.closest('.clear-done')) {
      clearDone(target.closest('.clear-done').dataset.page);
      return;
    }
    if (target.closest('.focus-clear')) {
      await M.clearFocus();
      done('Focus cleared');
      return;
    }
    if (target.closest('.star-toggle') && id) {
      star(id);
      return;
    }
    if (row && id && !ui.dragging) {
      // Double click (or double tap): the full detail panel with every option.
      const now = Date.now();
      if (lastTap.id === id && now - lastTap.t < DOUBLE_MS) {
        lastTap = { id: null, t: 0 };
        ui.inlineEdit?.cancel();
        const rec = store.get(id);
        if (rec?.resurfaced) await M.clearResurfaced(id);
        openDetail(id);
        return;
      }
      lastTap = { id, t: now };
      if (target.closest('.inline-edit')) return; // placing the cursor while editing
      // Single click: edit the text right in the list.
      const rec = store.get(id);
      if (rec && (rec.type === 'item' || rec.type === 'note')) startInlineEdit(row, rec, e);
    }
  });
  root.addEventListener('change', (e) => {
    if (e.target.classList.contains('focus-only-cb')) {
      ui.focusOnly = e.target.checked;
      import('./state.js').then((s) => s.persist());
      render();
    }
  });
}
