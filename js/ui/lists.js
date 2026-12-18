// Draws the three pages and the Focus strip.
import * as store from '../store.js';
import * as M from '../model.js';
import { el, richText, fmtDate, todayStr, PAGE_NAMES, TOP_NAMES } from '../util.js';
import { autoGrow } from './text.js';
import { ui, isOpen, toggleOpen, render, renderSync, persist } from './state.js';
import { itemMenu, sectionMenu, openDetail, complete, newSection, clearDone, done, landed, star } from './actions.js';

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
    el('a', { class: 'q-btn', href: `tel:${num}`, title: `Call ${c.name}`, 'aria-label': `Call ${c.name}` }, '📞'),
    el('a', { class: 'q-btn', href: `sms:${num}`, title: `Text ${c.name}`, 'aria-label': `Text ${c.name}` }, '💬')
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
  if (it.resurfaced) classes.push('resurfaced');
  if (ui.flash.has(it.id)) classes.push('flash');
  const row = el('div', { class: classes.join(' '), dataset: { id: it.id, kind: 'item', page: it.page }, tabindex: '-1' });
  const cb = el('input', { type: 'checkbox', class: 'cb', 'aria-label': it.done ? 'Restore' : 'Mark done' });
  cb.checked = !!it.done;
  row.append(cb);
  const meta = el('div', { class: 'row-meta' });
  if (opts.pageLabel) meta.append(el('span', { class: 'tag page-tag' }, PAGE_NAMES[it.page]));
  if (it.done) meta.append(el('span', { class: 'muted' }, `Done ${fmtDate(localDate(it.doneAt), t)}`));
  if (opts.tickler) meta.append(el('span', { class: 'date-label' }, `Shows ${fmtDate(it.showOn, t)}`));
  if ((opts.tickler || it.done) && it.sectionId && store.get(it.sectionId)) meta.append(el('span', { class: 'muted' }, M.sectionLabel(store.get(it.sectionId))));
  if (it.due) meta.append(el('span', { class: 'date-label' + (it.due <= t && !it.done ? ' due' : '') }, fmtDate(it.due, t)));
  if (hasOpenSteps) {
    const open = !ui.collapsed.has(it.id);
    meta.append(el('button', { class: 'proj-toggle', 'aria-expanded': String(open), title: open ? 'Hide subtasks' : 'Show subtasks' }, `${open ? '▾' : '▸'} ${nDone}/${total}`));
  }
  if ((it.followUps || []).length && !it.done) meta.append(el('span', { class: 'muted', title: 'Follow-ups appear when this is done' }, `» ${it.followUps.length}`));
  const waiting = (it.steps || []).filter((s) => s.waitingOn && !s.done);
  if (waiting.length) meta.append(el('span', { class: 'muted' }, `⏳ ${waiting.map((s) => s.waitingOn).join(', ')}`));
  if ((it.images || []).length) meta.append(el('span', { class: 'muted' }, `🖼 ${it.images.length}`));
  if (it.starred && !opts.pageLabel) meta.append(el('span', { class: 'star-on', title: 'In Focus' }, '★'));
  const pl = !it.done && phoneLinks(it);
  if (pl) meta.append(pl);
  const main = el('div', { class: 'row-main' }, el('div', { class: 'row-title', html: richText(it.title) }));
  if (meta.childNodes.length) main.append(meta);
  row.append(main);
  if (!it.done) row.append(el('button', { class: 'item-add', 'aria-label': 'Add a subtask', title: 'Add a subtask' }, '+'));
  row.append(el('button', { class: 'more', 'aria-label': 'Item menu', title: 'More' }, '⋯'));
  const frag = [row];
  if (hasOpenSteps && !ui.collapsed.has(it.id)) frag.push(stepsInline(it));
  return frag;
}

function localDate(ms) {
  const d = new Date(ms || Date.now());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function stepsInline(it) {
  const box = el('div', { class: 'steps-inline', dataset: { item: it.id } });
  for (const s of it.steps) {
    if (!(s.text || '').trim()) continue;
    const r = el('div', { class: 'step-li' + (s.done ? ' checked' : ''), style: `--lvl:${s.level || 0}`, dataset: { step: s.id } });
    const cb = el('input', { type: 'checkbox', class: 'step-cb', 'aria-label': 'Step done' });
    cb.checked = !!s.done;
    r.append(cb, el('span', { class: 'step-t', html: richText(s.text || ' ') }));
    if (s.waitingOn) r.append(el('span', { class: 'muted wait-chip' }, `⏳ ${s.waitingOn}${s.waitingDate ? ' · ' + fmtDate(s.waitingDate) : ''}`));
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
  if ((n.images || []).length) meta.append(el('span', { class: 'muted' }, `🖼 ${n.images.length}`));
  if (n.starred && !opts.pageLabel) meta.append(el('span', { class: 'star-on' }, '★'));
  if (meta.childNodes.length) main.append(meta);
  row.append(el('span', { class: 'note-icon', 'aria-hidden': 'true' }, '▤'), main, el('button', { class: 'more', 'aria-label': 'Note menu', title: 'More' }, '⋯'));
  return [row];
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
  const block = el('div', { class: classes.join(' '), dataset: { sectionId: s.id, page: s.page, parentId: s.parentId || '' } });
  const head = el(
    'div',
    { class: 'sec-head sec-drag', title: 'Drag to reorder', dataset: { drop: 'section', sectionId: s.id, page: s.page } },
    el(
      'button',
      { class: 'sec-toggle', 'aria-expanded': String(open) },
      el('span', { class: 'caret' }, open ? '▾' : '▸'),
      el('span', { class: 'sec-name' }, s.name),
      count ? el('span', { class: 'sec-count' }, `, ${count}`) : el('span', { class: 'sec-count drop-hint' }, ' (empty, drop here)')
    ),
    addBtn(s.name),
    el('button', { class: 'more sec-more', 'aria-label': `${s.name} menu`, title: 'Section menu' }, '⋯')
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
  return el('button', { class: 'sec-add', 'aria-label': `Add to ${name}`, title: `Add to ${name}` }, '+');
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
        el('span', { class: 'caret' }, open ? '▾' : '▸'),
        el('span', { class: 'sec-name' }, title),
        el('span', { class: 'sec-count' }, `, ${count}`)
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
  block.append(
    el(
      'div',
      { class: 'sec-head' },
      el(
        'button',
        { class: 'sec-toggle', 'aria-expanded': String(open), dataset: { block: key } },
        el('span', { class: 'caret' }, open ? '▾' : '▸'),
        el('span', { class: 'sec-name' }, TOP_NAMES[page]),
        count ? el('span', { class: 'sec-count' }, `, ${count}`) : null
      ),
      addBtn(TOP_NAMES[page])
    )
  );
  if (open) {
    const body = el('div', { class: 'sec-body', dataset: { container: '', page } }, ...rows);
    if (!rows.length) body.append(el('div', { class: 'top-empty' }, page === 'reference' ? 'Notes without a section land here.' : 'New items without a shortcut land here.'));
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
  listEl.append(el('button', { class: 'add-section', dataset: { page } }, '+ section'));
  if (page !== 'reference') {
    const doneList = M.doneItems(page);
    if (doneList.length) {
      const clear = el('button', { class: 'link-btn clear-done', dataset: { page } }, 'Clear done');
      listEl.append(virtualBlock(`done-${page}`, 'Done', doneList.length, doneList.flatMap((i) => itemRow(i)), clear));
    }
  }
  listEl.scrollTop = scroll;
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
    el('span', { class: 'focus-title' }, `★ Focus, ${list.length}`),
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

// Which key was pressed: 'item' for Ctrl+Enter (a new line below), 'step' for
// Ctrl+Shift+Enter (a new subtask), 'enter' for a plain Enter.
// In a Reference note, Ctrl+Enter is a line break instead (first line title, rest body).
function enterKind(e, note = false) {
  if (e.key !== 'Enter' || e.isComposing) return null;
  if ((e.ctrlKey || e.metaKey) && note) return 'break';
  if (e.ctrlKey || e.metaKey) return e.shiftKey ? 'step' : 'item';
  return 'enter';
}

export function insertBreak(ta) {
  ta.setRangeText('\n', ta.selectionStart, ta.selectionEnd, 'end');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

function pageList(page) {
  return document.querySelector(`.page[data-page="${page}"] .list`);
}

// The row of a record in its page's list, plus its subtasks box when it has one.
function rowParts(page, id) {
  const row = pageList(page)?.querySelector(`.row[data-id="${id}"]`);
  if (!row) return {};
  const nx = row.nextElementSibling;
  const steps = nx?.classList.contains('steps-inline') && nx.dataset.item === id ? nx : null;
  return { row, steps };
}

// Edit a row's text in place. Enter or clicking away saves, Esc cancels.
// Ctrl+Enter saves and opens a new line below; Ctrl+Shift+Enter saves and opens a new subtask.
// Prefixes work here too ("e milk" moves it to Errands, "A >> B" adds a follow-up).
export function startInlineEdit(row, rec) {
  if (ui.inlineEdit) {
    if (ui.inlineEdit.id === rec.id) return;
    ui.inlineEdit.finish(true);
  }
  const titleEl = row.querySelector('.row-title');
  if (!titleEl) return;
  const ta = el('textarea', { class: 'inline-edit', rows: 1, spellcheck: 'true', autocapitalize: 'sentences', enterkeyhint: 'done', 'aria-label': 'Edit text' });
  ta.value = rec.title || '';
  const isNote = rec.type === 'note';
  titleEl.replaceWith(ta);
  row.classList.add('editing');
  let finished = false;
  const finish = async (save, next = null) => {
    if (finished) return;
    finished = true;
    if (ui.inlineEdit?.id === rec.id) ui.inlineEdit = null;
    const v = isNote ? ta.value.replace(/\r/g, '').trim() : ta.value.replace(/\n/g, ' ').trim();
    let id = rec.id;
    if (save && v && v !== rec.title && store.get(rec.id)) {
      if (rec.resurfaced) await M.clearResurfaced(rec.id);
      const res = await M.setTitle(rec.id, v);
      if (res?.intoTask) {
        done(`Moved into ${res.intoTask} as a subtask`);
        id = null;
      } else if (res?.moved) {
        const s = res.sectionId && store.get(res.sectionId);
        done(`Moved to ${s ? M.sectionLabel(s) : TOP_NAMES[rec.page] || 'To Do'}`);
        landed(res.sectionId, rec.id);
      }
    }
    const cur = id && store.get(id);
    if (next && cur) {
      renderSync();
      if (next === 'item') return openNewLine({ page: cur.page, afterId: cur.id, sectionId: cur.type === 'note' ? cur.sectionId || null : M.effectiveSection(cur) });
      if (next === 'step' && cur.type === 'item') return openNewStep(cur.id);
    }
    render();
  };
  ui.inlineEdit = { id: rec.id, finish, cancel: () => finish(false) };
  ta.addEventListener('keydown', (e) => {
    const k = enterKind(e, isNote);
    if (k === 'break') {
      e.preventDefault();
      insertBreak(ta);
    } else if (k) {
      e.preventDefault();
      finish(true, k === 'enter' ? null : k);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    }
  });
  ta.addEventListener('blur', () => finish(true));
  autoGrow(ta);
  ta.focus();
  ta.selectionStart = ta.selectionEnd = ta.value.length;
}

// A blank line for typing something new. Enter saves it and opens another;
// Esc, an empty Enter or clicking away with nothing typed closes it.
function blankLine({ place, cls, label, save, onNext, note = false }) {
  if (ui.inlineEdit) ui.inlineEdit.finish(true);
  const ta = el('textarea', { class: 'inline-edit', rows: 1, spellcheck: 'true', autocapitalize: 'sentences', enterkeyhint: 'next', placeholder: label, 'aria-label': label });
  const box = el('div', { class: cls }, ta);
  place(box);
  let finished = false;
  let own = null;
  const finish = async (mode) => {
    if (finished) return;
    finished = true;
    if (ui.inlineEdit === own) ui.inlineEdit = null;
    const v = note ? ta.value.replace(/\r/g, '').trim() : ta.value.replace(/\n/g, ' ').trim();
    const res = mode && v ? await save(v) : null;
    box.remove();
    // Enter with text, Ctrl+Enter or Ctrl+Shift+Enter opens the next line.
    if (mode && mode !== 'blur' && (v || mode !== 'enter')) {
      renderSync();
      onNext(mode, res);
      return;
    }
    render();
  };
  // finish(true) from elsewhere (another row clicked) means "save, don't open another".
  own = { id: '__new__', finish: (keep) => finish(keep ? 'blur' : null), cancel: () => finish(null) };
  ui.inlineEdit = own;
  ta.addEventListener('keydown', (e) => {
    const k = enterKind(e, note);
    if (k === 'break') {
      e.preventDefault();
      insertBreak(ta);
    } else if (k) {
      e.preventDefault();
      finish(k);
    } else if (e.key === 'Escape') {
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
    const { row, steps } = rowParts(page, afterId);
    const anchor = steps || row;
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
    note: isNote,
    save: (text) => (afterId ? M.addItemAfter(afterId, text) : M.addToSection(page, sectionId, text)),
    onNext: (mode, res) => {
      const rec = res && (res.note || res.item);
      const stayed = rec && !res.step && (res.sectionId || null) === (sectionId || null);
      if (res && !stayed) done(res.step ? `Added a subtask to ${res.item.title}` : `Added to ${res.sectionId && store.get(res.sectionId) ? M.sectionLabel(store.get(res.sectionId)) : TOP_NAMES[page]}`);
      if (mode === 'step' && stayed && res.item) return openNewStep(res.item.id);
      openNewLine({ page, sectionId, afterId: stayed ? rec.id : afterId });
    },
  });
}

// A new subtask at the end of a task's subtasks (opens them if hidden).
export function openNewStep(itemId) {
  const it = store.get(itemId);
  if (!it || it.type !== 'item') return render();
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
  blankLine({
    place: (b) => box.append(b),
    cls: 'step-li new-step',
    label: 'New subtask',
    save: (text) => M.addStep(itemId, text),
    onNext: (mode) => {
      if (mode === 'item') return openNewLine({ page: it.page, afterId: itemId, sectionId: M.effectiveSection(it) });
      openNewStep(itemId);
    },
  });
}

export function bindListEvents(root) {
  root.addEventListener('click', async (e) => {
    const target = e.target;
    if (target.closest('a')) return; // links open in a new tab, nothing else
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
    if (target.classList.contains('step-cb')) {
      const itemId = target.closest('.steps-inline').dataset.item;
      const stepId = target.closest('.step-li').dataset.step;
      await M.toggleStep(itemId, stepId);
      return;
    }
    if (target.closest('.proj-toggle') && id) {
      e.stopPropagation();
      if (ui.collapsed.has(id)) ui.collapsed.delete(id);
      else ui.collapsed.add(id);
      persist();
      render();
      return;
    }
    if (target.closest('.item-add') && id) {
      e.stopPropagation();
      openNewStep(id);
      return;
    }
    if (target.closest('.more') && row) {
      e.stopPropagation();
      const rec = store.get(id);
      if (rec) itemMenu(target.closest('.more'), rec);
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
    if (target.closest('.add-section')) {
      const page = target.closest('.add-section').dataset.page;
      const s = await newSection(page);
      if (s) {
        renderSync();
        openNewLine({ page, sectionId: s.id });
      }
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
      if (rec && (rec.type === 'item' || rec.type === 'note')) startInlineEdit(row, rec);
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
