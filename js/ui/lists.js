// Draws the three pages and the Focus strip.
import * as store from '../store.js';
import * as M from '../model.js';
import { el, richText, fmtDate, todayStr, PAGE_NAMES, TOP_NAMES } from '../util.js';
import { autoGrow } from './text.js';
import { ui, isOpen, toggleOpen, render } from './state.js';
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
  if (total) {
    const open = ui.expanded.has(it.id);
    meta.append(el('button', { class: 'proj-toggle', 'aria-expanded': String(open), title: open ? 'Hide steps' : 'Show steps' }, `${open ? '▾' : '▸'} ${nDone}/${total}`));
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
  row.append(el('button', { class: 'more', 'aria-label': 'Item menu', title: 'More' }, '⋯'));
  const frag = [row];
  if (total && ui.expanded.has(it.id)) frag.push(stepsInline(it));
  return frag;
}

function localDate(ms) {
  const d = new Date(ms || Date.now());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function stepsInline(it) {
  const box = el('div', { class: 'steps-inline', dataset: { item: it.id } });
  for (const s of it.steps) {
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
  if (!count) classes.push('empty');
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
      )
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

// Edit a row's text in place. Enter or clicking away saves, Esc cancels.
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
  titleEl.replaceWith(ta);
  row.classList.add('editing');
  let finished = false;
  const finish = async (save) => {
    if (finished) return;
    finished = true;
    if (ui.inlineEdit?.id === rec.id) ui.inlineEdit = null;
    const v = ta.value.replace(/\n/g, ' ').trim();
    if (save && v && v !== rec.title && store.get(rec.id)) {
      if (rec.resurfaced) await M.clearResurfaced(rec.id);
      const res = await M.setTitle(rec.id, v);
      if (res?.moved) {
        const s = res.sectionId && store.get(res.sectionId);
        done(`Moved to ${s ? M.sectionLabel(s) : TOP_NAMES[rec.page] || 'To Do'}`);
        landed(res.sectionId, rec.id);
      }
    }
    render();
  };
  ui.inlineEdit = { id: rec.id, finish, cancel: () => finish(false) };
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      finish(true);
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
      if (ui.expanded.has(id)) ui.expanded.delete(id);
      else ui.expanded.add(id);
      render();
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
      newSection(target.closest('.add-section').dataset.page);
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
