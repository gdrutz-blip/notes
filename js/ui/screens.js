// Search results, Contacts, Shortcuts and Settings screens.
import * as store from '../store.js';
import * as M from '../model.js';
import * as sync from '../sync.js';
import * as db from '../db.js';
import * as sample from '../sample.js';
import * as exporter from '../exporter.js';
import { search, where } from '../search.js';
import { el, icon, richText, PAGES, PAGE_NAMES, mailtoHref } from '../util.js';
import { ui, persist, render } from './state.js';
import { openDetail, done } from './actions.js';
import { contactEditor, googleUrl } from './detail.js';
import { confirmDialog, toast } from './menu.js';

// ---------- full-screen sheet ----------
let screenEl = null;
let screenRefresh = null;

export function openScreen(title, build) {
  closeScreen();
  screenEl = el('div', { class: 'screen-layer' });
  const sheet = el('div', { class: 'screen', role: 'dialog', 'aria-label': title });
  const body = el('div', { class: 'screen-body' });
  sheet.append(
    el('div', { class: 'screen-head' }, el('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: closeScreen }, icon('close')), el('h2', {}, title)),
    body
  );
  screenEl.append(el('div', { class: 'scrim', onclick: closeScreen }), sheet);
  document.body.append(screenEl);
  screenRefresh = () => {
    if (screenEl?.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    body.innerHTML = '';
    build(body);
  };
  build(body);
}

export function closeScreen() {
  if (!screenEl) return false;
  screenEl.remove();
  screenEl = null;
  screenRefresh = null;
  return true;
}

export function refreshScreen() {
  screenRefresh?.();
}

// ---------- search ----------
export function renderSearch(box, query) {
  box.innerHTML = '';
  const results = search(query);
  box.append(el('div', { class: 'results-head' }, results.length ? `${results.length}${results.length >= 150 ? '+' : ''} result${results.length === 1 ? '' : 's'}` : 'No matches'));
  for (const r of results) {
    const rec = r.rec;
    const title = rec.type === 'contact' ? rec.name : rec.title;
    const page = r.page === 'contacts' ? 'Contacts' : PAGE_NAMES[r.page];
    const row = el(
      'button',
      { class: 'result', onclick: () => openResult(r, query) },
      el(
        'div',
        { class: 'result-top' },
        el('span', { class: 'tag page-tag' }, page),
        el('span', { class: 'tag status-' + r.status.toLowerCase() }, r.status),
        el('span', { class: 'muted' }, where(rec))
      ),
      el('div', { class: 'result-title', html: richText(title || 'Untitled', r.field === 'title' || r.field === 'name' ? query : '') }),
      r.field !== 'title' && r.field !== 'name' ? el('div', { class: 'result-line', html: richText(r.line.trim(), query) }) : null
    );
    box.append(row);
  }
}

function openResult(r, query) {
  const rec = r.rec;
  if (rec.type === 'contact') return contactEditor(rec);
  openDetail(rec.id, { highlight: query, field: r.field, stepId: r.stepId });
}

// ---------- contacts ----------
export function openContacts() {
  let filter = '';
  openScreen('Contacts', function build(body) {
    const input = el('input', { class: 'field', type: 'search', placeholder: 'Find a contact', spellcheck: 'false', value: filter });
    input.value = filter;
    const list = el('div', { class: 'contact-list' });
    const fill = () => {
      list.innerHTML = '';
      const q = filter.toLowerCase();
      const cs = M.contacts().filter((c) => !q || [c.name, c.phone, c.email, c.note].join(' ').toLowerCase().includes(q));
      if (!cs.length) list.append(el('p', { class: 'muted' }, q ? 'No match.' : 'No contacts yet. They are also offered when you file a call to someone new.'));
      for (const c of cs) {
        const num = (c.phone || '').replace(/[^\d+]/g, '');
        list.append(
          el(
            'div',
            { class: 'contact-row' },
            el('button', { class: 'contact-main', onclick: () => contactEditor(c) }, el('b', {}, c.name), c.note ? el('span', { class: 'muted' }, c.note) : null),
            num ? el('a', { class: 'q-btn', href: `tel:${num}`, 'aria-label': `Call ${c.name}` }, icon('phone')) : null,
            num ? el('a', { class: 'q-btn', href: `sms:${num}`, 'aria-label': `Text ${c.name}` }, icon('text')) : null,
            c.email ? el('a', { class: 'q-btn', href: mailtoHref(c.email), 'aria-label': `Email ${c.name}` }, icon('mail')) : null
          )
        );
      }
    };
    input.addEventListener('input', () => {
      filter = input.value;
      fill();
    });
    body.append(
      el('div', { class: 'screen-row' }, input, el('button', { class: 'btn primary', onclick: () => contactEditor({ name: filter }) }, '+ New')),
      list,
      filter ? el('a', { class: 'link-btn', href: googleUrl(filter), target: '_blank', rel: 'noopener noreferrer' }, `Search Google for "${filter}"`) : null
    );
    fill();
  });
}

// ---------- shortcuts ----------
export function openShortcuts() {
  openScreen('Shortcuts', (body) => {
    const sc = M.shortcuts();
    body.append(el('p', { class: 'muted' }, 'Type the letter and a space before an item. "@Name" files into any section by its first letters. ">>" adds follow-ups; tap ✕ beside one to remove it.'));
    const inputs = {};
    for (const key of Object.keys(M.KEY_LABELS)) {
      const input = el('input', { class: 'field short', type: 'text', spellcheck: 'false', autocapitalize: 'off', 'aria-label': M.KEY_LABELS[key] });
      input.value = (sc[key] || []).join(', ');
      inputs[key] = input;
      body.append(el('div', { class: 'sc-row' }, el('label', {}, M.KEY_LABELS[key]), input));
    }
    const msg = el('p', { class: 'error' });
    body.append(
      msg,
      el(
        'div',
        { class: 'screen-row' },
        el('button', { class: 'btn', onclick: () => { for (const k of Object.keys(inputs)) inputs[k].value = M.DEFAULT_SHORTCUTS[k].join(', '); } }, 'Reset to p/c, w, e, s, m'),
        el(
          'button',
          {
            class: 'btn primary',
            onclick: async () => {
              const map = {};
              for (const [k, i] of Object.entries(inputs)) map[k] = i.value.toLowerCase().split(/[\s,]+/).filter(Boolean);
              const err = M.validateShortcuts(map);
              if (err) {
                msg.textContent = err;
                return;
              }
              await M.saveShortcuts(map);
              msg.textContent = '';
              toast('Shortcuts saved', { ms: 2000 });
            },
          },
          'Save'
        )
      ),
      el('div', { class: 'help' }, el('b', {}, 'Examples'), el('pre', {}, 'p Trudy            → Phone\n@Deb clothes       → @Deb\n@Dollar bleach     → Shopping › Dollar store\nw bill >> w sally to confirm >> w mary to confirm'))
    );
  });
}

// ---------- settings ----------
function statusText() {
  const s = sync.state;
  if (!sync.enabled()) return sync.signedIn() ? 'Sync is stopped on this device. Everything is saved here only.' : 'Not syncing yet. Everything is saved on this device only.';
  switch (s.status) {
    case 'syncing':
      return 'Syncing…';
    case 'idle':
      return s.lastSync ? `Synced at ${new Date(s.lastSync).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : 'Signed in.';
    case 'offline':
      return 'Offline. Changes are saved here and will upload when you are back online.';
    case 'signin':
      return 'Signed out, so sync is paused. Changes are saved here and upload once you sign in.';
    case 'error':
      return `Sync will retry shortly (${s.error}). Changes are safe on this device.`;
    default:
      return 'Signed in.';
  }
}

// Kept while the screen redraws, so a status change doesn't wipe what's being typed.
let typedEmail = '';
let typedPw = '';

export function openSettings() {
  openScreen('Settings', (body) => {
    // Sync
    const status = el('p', { class: 'sync-status' }, statusText());
    if (sync.state.error && sync.state.status !== 'error') status.append(el('br'), el('span', { class: 'error' }, sync.state.error));
    if (sync.state.bigImages) status.append(el('br'), el('span', { class: 'muted' }, `${sync.state.bigImages} picture${sync.state.bigImages > 1 ? 's are' : ' is'} too big to sync and stay${sync.state.bigImages > 1 ? '' : 's'} on this device.`));
    const showForm = !sync.signedIn();
    let form = null;
    if (showForm) {
      const email = el('input', { class: 'field', type: 'email', autocomplete: 'username', spellcheck: 'false', autocapitalize: 'off', placeholder: 'Email', 'aria-label': 'Email' });
      const pw = el('input', { class: 'field', type: 'password', autocomplete: 'current-password', placeholder: 'Password', 'aria-label': 'Password' });
      email.value = typedEmail;
      pw.value = typedPw;
      email.addEventListener('input', () => (typedEmail = email.value));
      pw.addEventListener('input', () => (typedPw = pw.value));
      const go = async () => {
        if (await sync.signIn(email.value, pw.value)) {
          typedPw = '';
          toast('Signed in. Syncing now.', { ms: 2200 });
        }
        refreshScreen();
      };
      pw.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') go();
      });
      form = el(
        'div',
        {},
        el('label', { class: 'field-label' }, 'Your day planner email and password'),
        email,
        pw,
        el(
          'div',
          { class: 'screen-row wrap' },
          el('button', { class: 'btn primary', onclick: go }, 'Sign in'),
          el(
            'button',
            {
              class: 'btn',
              onclick: async () => {
                if (await sync.resetPassword(email.value)) toast('Firebase sent a reset email.', { ms: 2500 });
                refreshScreen();
              },
            },
            'Forgot password'
          )
        )
      );
    }
    const syncBox = el(
      'section',
      { class: 'set-block' },
      el('h3', {}, 'Sync between your devices'),
      el('p', { class: 'muted' }, 'Uses the same Firebase account as your day planner. Sign in once on each device and it stays signed in.'),
      status,
      sync.signedIn() ? el('p', { class: 'muted small' }, `Signed in as ${sync.state.email}`) : null,
      form,
      sync.signedIn()
        ? el(
            'div',
            { class: 'screen-row wrap' },
            sync.enabled() ? el('button', { class: 'btn', onclick: () => sync.syncNow() }, 'Sync now') : el('button', { class: 'btn primary', onclick: () => { sync.resume(); refreshScreen(); } }, 'Turn sync on'),
            sync.enabled()
              ? el('button', { class: 'btn', onclick: async () => { if (await confirmDialog('Stop syncing here?', 'This device stops syncing. Nothing is deleted here or in your other devices, and the day planner stays signed in.', 'Stop syncing')) { sync.stop(); refreshScreen(); } } }, 'Stop syncing')
              : null
          )
        : null
    );
    body.append(syncBox);

    // Colours (his ask, Dec 19)
    const cols = M.pageColours();
    const colourBlock = el('section', { class: 'set-block' }, el('h3', {}, 'Colours'), el('p', { class: 'muted' }, 'A background colour for each page. It follows you to your other devices. For a section heading, use Heading colour in that heading\'s ⋯ menu.'));
    for (const page of PAGES) {
      const row = el('div', { class: 'swatches', role: 'group', 'aria-label': `${PAGE_NAMES[page]} colour` });
      for (const c of M.COLOURS) {
        const on = (cols[page] || 'none') === c;
        row.append(
          el(
            'button',
            {
              class: `swatch sw-${c}`,
              title: c === 'none' ? 'No colour' : c[0].toUpperCase() + c.slice(1),
              'aria-label': c === 'none' ? 'No colour' : c,
              'aria-pressed': on ? 'true' : 'false',
              onclick: async () => {
                await M.setPageColour(page, c);
                refreshScreen();
              },
            },
            c === 'none' ? '✕' : ''
          )
        );
      }
      colourBlock.append(el('label', { class: 'field-label' }, PAGE_NAMES[page]), row);
    }
    body.append(colourBlock);

    // Keyboard
    const cbx = (label, key) => {
      const c = el('input', { type: 'checkbox' });
      c.checked = ui[key];
      c.addEventListener('change', () => {
        ui[key] = c.checked;
        persist();
      });
      return el('label', { class: 'check-row' }, c, ' ', label);
    };
    body.append(
      el(
        'section',
        { class: 'set-block' },
        el('h3', {}, 'Keyboard (computer)'),
        el('p', { class: 'muted' }, 'When you are not typing in a box, these jump to the capture bar of the page you are on. Try both, then keep the one you like.'),
        cbx('Space jumps to the capture bar', 'spaceJump'),
        cbx('Tab jumps to the capture bar (Tab again moves to the next page)', 'tabJump'),
        el('p', { class: 'muted small' }, '/ search · Esc close or clear · Ctrl+Z undo · Ctrl+Y redo · Enter saves · Alt+Enter saves and opens a new line below · Ctrl+Enter saves and opens a subtask (sub-note) line · Shift+Enter line break · + on a section heading adds to it · Section ⋯ menu: Tick off all, Clear list or Heading colour · ↑ ↓ pick an item · ← → next page · Space ticks it off · E edits it · Enter opens its details · Esc lets go · Hold or drag any item, subtask or section onto Delete to delete it, or onto Cancel (or back where it was) to leave it · In Reference, "@Name text" adds a sub-note to the note Name (and makes it if needed); drag a sub-note onto the Own note strip on the left (or double-click the note and use its ⋯ menu, Move a sub-note to top level) to make it a note of its own')
      )
    );

    // Try it
    body.append(
      el(
        'section',
        { class: 'set-block' },
        el('h3', {}, 'Try it with fake items'),
        el('p', { class: 'muted' }, 'Adds about 20 made-up items, notes and a contact, all starting with "Sample". Remove them all with one tap when you are done.'),
        el(
          'div',
          { class: 'screen-row wrap' },
          el('button', { class: 'btn', onclick: async () => { const n = await sample.addSamples(); done(`Added ${n} sample records`); refreshScreen(); } }, 'Add sample items'),
          sample.hasSamples() ? el('button', { class: 'btn', onclick: async () => { const n = await sample.removeSamples(); done(`Removed ${n} sample records`); refreshScreen(); } }, 'Remove sample items') : null
        )
      )
    );

    // Export
    const file = el('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', 'aria-label': 'Import file' });
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      if (!f) return;
      try {
        const n = await exporter.importExport(await f.text());
        toast(`Restored ${n} record${n === 1 ? '' : 's'} from the file`, { ms: 3000 });
        sync.requestSync(0);
      } catch (e) {
        toast(e.message, { ms: 4000 });
      }
      file.value = '';
    });
    body.append(
      el(
        'section',
        { class: 'set-block' },
        el('h3', {}, 'Export'),
        el(
          'div',
          { class: 'screen-row wrap' },
          el('button', { class: 'btn primary', onclick: async () => { const data = await exporter.buildExport(); exporter.download(`notes-export-${exporter.stamp()}.json`, JSON.stringify(data, null, 1)); } }, 'Export everything'),
          el('button', { class: 'btn', onclick: () => exporter.download(`reference-notes-${exporter.stamp()}.txt`, exporter.referenceText(), 'text/plain') }, 'Reference as text'),
          el('button', { class: 'btn', onclick: () => file.click() }, 'Restore from export…'),
          file
        )
      )
    );

    // Device
    body.append(
      el(
        'section',
        { class: 'set-block' },
        el('h3', {}, 'This device'),
        el('p', { class: 'muted' }, 'Erasing removes everything stored in this browser. Anything already synced stays in your Firebase copy and comes back once this device syncs again.'),
        el(
          'button',
          {
            class: 'btn danger',
            onclick: async () => {
              if (!(await confirmDialog('Erase this device?', 'All notes and items stored in this browser will be removed. Export first if they are not synced.', 'Erase', true))) return;
              await db.eraseAll();
              localStorage.removeItem('notes.syncOn');
              localStorage.removeItem('notes.ui');
              location.reload();
            },
          },
          'Erase this device'
        ),
        el('p', { class: 'muted small' }, `Version ${globalThis.APP_VERSION || ''}`)
      )
    );
  });
}

sync.onState(() => refreshScreen());
store.on(() => refreshScreen());
export { render };
