// Starts the app: loads local data, draws the pages, wires up keys and sync.
import * as store from './store.js';
import * as M from './model.js';
import * as sync from './sync.js';
import { PAGES, PAGE_NAMES, isTyping, el, icon, todayStr } from './util.js';
import { ui, setRender, persist } from './ui/state.js';
import { renderPage, renderFocus, renderToday, bindListEvents, openNewStep } from './ui/lists.js';
import { openPanel, closePanel, refreshPanel, isPanelOpen, contactEditor, guessName, googleUrl } from './ui/detail.js';
import { setOpenDetail, landed, done, doUndo, doRedo } from './ui/actions.js';
import { openMenu, closeMenus, menuIsOpen, toast } from './ui/menu.js';
import { renderSearch, openContacts, openShortcuts, openSettings, closeScreen } from './ui/screens.js';
import { bindDrag, cancelDrag } from './ui/drag.js';
import { bindBack } from './ui/back.js';
import { navKey, reapplySel, letGo, bindKeys } from './ui/keys.js';

export const APP_VERSION = '1.3.11';
globalThis.APP_VERSION = APP_VERSION;

const $ = (sel, root = document) => root.querySelector(sel);
const isTouch = () => globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;
const isPhone = () => globalThis.matchMedia?.('(max-width: 899px)').matches ?? false;

let scheduled = false;
function render() {
  if (scheduled) return;
  scheduled = true;
  const raf = globalThis.requestAnimationFrame || ((f) => setTimeout(f, 0));
  raf(() => {
    scheduled = false;
    renderNow();
  });
}

// Each page's background colour, from Settings (synced between devices).
function applyColours() {
  const c = M.pageColours();
  for (const page of PAGES) {
    const p = $(`.page[data-page="${page}"]`);
    if (!p) continue;
    for (const k of M.COLOURS) p.classList.toggle('tint-' + k, c[page] === k);
  }
}

export function renderNow() {
  applyColours();
  if (ui.inlineEdit) {
    // Rebuilding the list would throw away what's being typed; it redraws when editing ends.
    drawSync();
    return;
  }
  renderToday($('#today'));
  renderFocus($('#focus'));
  for (const page of PAGES) renderPage(page, $(`.page[data-page="${page}"] .list`));
  const q = $('#search').value;
  if (q.trim()) renderSearch($('#results'), q);
  refreshPanel();
  reapplySel();
  drawSync();
}

// ---------- capture bars ----------

function captureBar(page) {
  const isRef = page === 'reference';
  const input = isRef
    ? el('textarea', { class: 'cap-input', rows: 1, spellcheck: 'true', autocapitalize: 'sentences', enterkeyhint: isPhone() || isTouch() ? 'done' : 'enter', 'aria-label': 'Add a note to Reference' })
    : el('input', { class: 'cap-input', type: 'text', spellcheck: 'true', autocapitalize: 'sentences', enterkeyhint: 'enter', 'aria-label': `Add to ${PAGE_NAMES[page]}` });
  const pill = el('span', { class: 'pill', 'aria-live': 'polite' });
  const update = () => {
    const label = M.previewLabel(page, input.value);
    pill.textContent = label;
    pill.classList.toggle('new', label.startsWith('New section') || label.startsWith('New note'));
    pill.hidden = !label;
    if (isRef) {
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight + 2, 240) + 'px';
    }
  };
  const submit = async (sub = false) => {
    const text = input.value;
    if (!text.trim()) return;
    const res = await M.capture(page, text);
    if (!res) {
      toast('Type something after the shortcut', { ms: 2200 });
      return;
    }
    input.value = '';
    update();
    if (res.section) {
      done(`Section ${res.section.name} added`);
      ui.shownEmpty.add(res.section.id);
      landed(res.sectionId, null);
      return;
    }
    const rec = res.item || res.note;
    if (res.step && res.note && ui.collapsed.delete(res.note.id)) persist();
    done(res.step && res.note ? `Added to ${res.note.title}` : isRef ? 'Note added' : 'Added');
    landed(res.sectionId, rec.id);
    if (res.item) offerContact(page, res.item);
    // Ctrl+Enter (Cmd+Enter): the next line is a sub-note / subtask of this one (his ask, Dec 19).
    if (sub && !res.step) {
      renderNow();
      openNewStep(rec.id);
    }
  };
  input.addEventListener('input', update);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      // In Reference, Shift+Enter is a new line in the note; Enter saves (on a phone too).
      if (isRef && e.shiftKey && !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      submit(e.ctrlKey || e.metaKey);
      if (isPhone() || isTouch()) input.blur(); // on a phone, close the keyboard so the list shows
    } else if (e.key === 'Tab' && ui.tabJump && !input.value.trim()) {
      // In an empty capture bar, Tab moves on to the next page's (Personal, Teaching, Reference),
      // Shift+Tab goes back. With text in the box, Tab works as usual.
      e.preventDefault();
      const i = PAGES.indexOf(page);
      const next = PAGES[(i + (e.shiftKey ? PAGES.length - 1 : 1)) % PAGES.length];
      setCurrent(next, true);
      focusCapture(next);
    } else if (e.key === 'Escape') {
      if (input.value) input.value = '';
      update();
      input.blur();
    }
  });
  update();
  return el('div', { class: 'capture' }, pill, el('div', { class: 'cap-row' }, input));
}

// The first time a call goes to someone who isn't in Contacts, offer to add a number.
function offerContact(page, item) {
  const s = item.sectionId && store.get(item.sectionId);
  if (!s || s.key !== 'phone') return;
  if (M.contactFor(item.title)) return;
  const name = guessName(item.title);
  if (!name || ui.dismissedNames[name.toLowerCase()]) return;
  const box = $(`.page[data-page="${page}"] .contact-prompt`);
  box.innerHTML = '';
  const tel = el('input', { class: 'field small', type: 'tel', placeholder: 'Number', 'aria-label': `Number for ${name}` });
  const close = () => {
    box.hidden = true;
    box.innerHTML = '';
  };
  const save = async () => {
    if (!tel.value.trim()) return;
    await M.saveContact({ name, phone: tel.value });
    close();
    done(`Saved ${name}'s number`);
  };
  tel.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      save();
    }
  });
  box.append(
    el('span', {}, `Add a number for ${name}?`),
    tel,
    el('button', { class: 'btn small primary', onclick: save }, 'Save'),
    el('button', { class: 'btn small', onclick: () => { close(); contactEditor({ name }); } }, 'More'),
    el('a', { class: 'btn small', href: googleUrl(item.title), target: '_blank', rel: 'noopener noreferrer' }, 'Google'),
    el('button', { class: 'link-btn', onclick: () => { ui.dismissedNames[name.toLowerCase()] = true; persist(); close(); } }, 'Not now')
  );
  box.hidden = false;
}

// ---------- page switching (phone) ----------

function setCurrent(page, scroll = false) {
  ui.currentPage = page;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
  if (scroll && isPhone()) {
    const pagesEl = $('#pages');
    const i = PAGES.indexOf(page);
    pagesEl.scrollTo({ left: i * pagesEl.clientWidth, behavior: 'smooth' });
  }
}

function focusCapture(page = ui.currentPage) {
  const input = $(`.page[data-page="${page}"] .cap-input`);
  if (!input) return;
  if (ui.focusOnly) {
    ui.focusOnly = false;
    persist();
    render();
  }
  input.focus();
}

// ---------- header ----------

function headerMenu(anchor) {
  openMenu(anchor, [
    { label: 'Contacts', onClick: openContacts },
    { label: 'Shortcuts', onClick: openShortcuts },
    { label: 'Settings, sync and export', onClick: openSettings },
    store.canUndo() ? { label: `Undo: ${store.lastUndoLabel()}`, onClick: doUndo } : null,
    store.canRedo() ? { label: `Redo: ${store.lastRedoLabel()}`, onClick: doRedo } : null,
  ]);
}

function drawSync() {
  const dot = $('#sync-dot');
  const s = sync.state;
  const on = sync.enabled();
  const cls = !on ? 'off' : s.status === 'idle' ? 'ok' : s.status === 'syncing' ? 'busy' : s.status === 'signin' ? 'warn' : 'pending';
  dot.className = 'sync-dot ' + cls;
  dot.title = !on ? 'Not syncing (local only)' : { idle: 'Synced', syncing: 'Syncing…', signin: 'Signed out of sync', offline: 'Offline, saved on this device', error: 'Will retry' }[s.status] || '';
  const banner = $('#banner');
  banner.hidden = !(on && s.status === 'signin');
}

// ---------- keyboard ----------

function onKey(e) {
  const typing = isTyping(e.target);
  if (e.key === 'Escape') {
    if (closeMenus()) return;
    if (closeScreen()) return;
    const search = $('#search');
    if (search.value || document.activeElement === search) {
      search.blur();
      closeSearch();
      return;
    }
    if (typing) return;
    if (letGo()) return;
    cancelDrag();
    closePanel();
    return;
  }
  if (typing) return;
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    doUndo();
    return;
  }
  // Redo: Ctrl+Y, or Ctrl+Shift+Z / Cmd+Shift+Z (his ask, Dec 19).
  if ((e.ctrlKey || e.metaKey) && ((!e.shiftKey && e.key.toLowerCase() === 'y') || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
    e.preventDefault();
    doRedo();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (menuIsOpen()) return;
  if (e.key === '/') {
    e.preventDefault();
    openSearch();
    return;
  }
  // Arrow keys, Space, E and Enter on a picked row (keys.js).
  if (!isPanelOpen() && navKey(e)) return;
  const onControl = e.target && e.target.closest?.('button, a, input, select, label, [role="button"], [tabindex="0"], .step-text, .title-display, .body-display');
  if (e.key === 'Tab' && !e.shiftKey && ui.tabJump && !onControl && !isPanelOpen()) {
    e.preventDefault();
    focusCapture();
    return;
  }
  if (e.key === ' ' && ui.spaceJump && !onControl && !isPanelOpen()) {
    e.preventDefault();
    focusCapture();
  }
}

// Closes whatever is on top, for the phone's Back button.
function closeTop() {
  if (closeMenus() || closeScreen()) return;
  if (isPanelOpen()) closePanel();
  else if (document.body.classList.contains('search-open')) closeSearch();
}

// ---------- search ----------

function openSearch() {
  document.body.classList.add('search-open');
  $('#search').focus();
}

function closeSearch() {
  const search = $('#search');
  search.value = '';
  showResults(false);
  document.body.classList.remove('search-open');
}

function showResults(on) {
  $('#results').hidden = !on;
  document.body.classList.toggle('searching', on);
}

// ---------- boot ----------

function buildLayout() {
  const app = $('#app');
  app.innerHTML = '';
  const search = el('input', { id: 'search', type: 'search', placeholder: 'Search  /', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Search everything' });
  const header = el(
    'header',
    { class: 'topbar' },
    el('div', { class: 'brand' }, 'Notes'),
    el('div', { class: 'search-wrap' }, search),
    el('button', { id: 'search-btn', class: 'icon-btn search-btn', 'aria-label': 'Search', title: 'Search  /' }, icon('search')),
    el('span', { id: 'sync-dot', class: 'sync-dot off', role: 'img', 'aria-label': 'Sync status' }),
    el('button', { id: 'menu-btn', class: 'icon-btn', 'aria-label': 'Menu', title: 'Menu' }, icon('menu'))
  );
  const banner = el('button', { id: 'banner', class: 'banner', hidden: true }, 'Sync is paused. Tap to sign in with your day planner account.');
  const tabs = el('nav', { class: 'tabs', 'aria-label': 'Pages' }, ...PAGES.map((p) => el('button', { dataset: { page: p }, class: p === 'personal' ? 'active' : '' }, PAGE_NAMES[p])));
  const today = el('section', { id: 'today', class: 'focus-strip today-strip', hidden: true, 'aria-label': 'Today' });
  const focus = el('section', { id: 'focus', class: 'focus-strip', hidden: true, 'aria-label': 'Focus' });
  const results = el('div', { id: 'results', class: 'results', hidden: true });
  const pages = el(
    'main',
    { id: 'pages', class: 'pages' },
    ...PAGES.map((p) =>
      el('section', { class: 'page', dataset: { page: p }, 'aria-label': PAGE_NAMES[p] }, el('h2', { class: 'col-title' }, PAGE_NAMES[p]), el('div', { class: 'list' }), el('div', { class: 'contact-prompt', hidden: true }), captureBar(p))
    )
  );
  app.append(header, banner, tabs, today, focus, results, pages, el('div', { id: 'panel', class: 'panel', 'aria-live': 'polite' }));

  search.addEventListener('input', () => {
    const on = !!search.value.trim();
    showResults(on);
    if (on) renderSearch(results, search.value);
  });
  $('#search-btn').addEventListener('click', openSearch);
  // An empty search box folds back into the button when you leave it.
  search.addEventListener('blur', () => {
    if (!search.value.trim()) setTimeout(() => {
      if (document.activeElement !== search && !search.value.trim()) closeSearch();
    }, 150);
  });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const first = results.querySelector('.result');
      if (first) first.click();
    }
  });
  $('#menu-btn').addEventListener('click', (e) => headerMenu(e.currentTarget));
  banner.addEventListener('click', () => openSettings());
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-page]');
    if (b) setCurrent(b.dataset.page, true);
  });
  // A drag held at the screen's edge turns the page (drag.js).
  document.addEventListener('notes:page', (e) => {
    if (PAGES.includes(e.detail)) setCurrent(e.detail, true);
  });
  pages.addEventListener(
    'scroll',
    () => {
      if (!isPhone()) return;
      const i = Math.round(pages.scrollLeft / Math.max(1, pages.clientWidth));
      const p = PAGES[Math.max(0, Math.min(2, i))];
      if (p !== ui.currentPage) setCurrent(p);
    },
    { passive: true }
  );
  // On a computer, the column you last touched is the "current page".
  pages.addEventListener('focusin', (e) => {
    const p = e.target.closest('.page')?.dataset.page;
    if (p && !isPhone()) setCurrent(p);
  });
  pages.addEventListener('pointerdown', (e) => {
    const p = e.target.closest('.page')?.dataset.page;
    if (p && !isPhone()) setCurrent(p);
  });
  bindListEvents(pages);
  bindListEvents(today);
  bindListEvents(focus);
  bindDrag(pages);
  bindKeys();
  document.addEventListener('keydown', onKey);
  bindBack(closeTop);
}

export async function boot() {
  await store.load();
  await M.seedDefaults();
  await M.processTickler();
  buildLayout();
  setRender(render, renderNow);
  setOpenDetail((id, opts) => openPanel(id, opts));
  store.on(() => render());
  sync.onState(() => drawSync());
  renderNow();
  sync.start();
  // Tickler dates are checked whenever the app comes back into view, and each minute.
  // Subsections that arrive from another device get folded into tasks too.
  let day = todayStr();
  const newDay = () => {
    if (day === todayStr()) return;
    day = todayStr();
    render(); // something may be due today that wasn't yesterday
  };
  const tick = () => M.processTickler().then(newDay).then(() => M.foldSubsections()).then(() => M.flattenReference());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') tick();
  });
  setInterval(tick, 60000);
  setTimeout(tick, 4000); // after the first sync has had a moment
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
