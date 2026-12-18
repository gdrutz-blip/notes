// Search results, Contacts, Shortcuts and Settings screens.
import * as store from '../store.js';
import * as M from '../model.js';
import * as sync from '../sync.js';
import * as db from '../db.js';
import * as sample from '../sample.js';
import * as exporter from '../exporter.js';
import { search, where } from '../search.js';
import { el, richText, PAGE_NAMES, mailtoHref } from '../util.js';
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
    el('div', { class: 'screen-head' }, el('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: closeScreen }, '✕'), el('h2', {}, title)),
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
            num ? el('a', { class: 'q-btn', href: `tel:${num}`, 'aria-label': `Call ${c.name}` }, '📞') : null,
            num ? el('a', { class: 'q-btn', href: `sms:${num}`, 'aria-label': `Text ${c.name}` }, '💬') : null,
            c.email ? el('a', { class: 'q-btn', href: mailtoHref(c.email), 'aria-label': `Email ${c.name}` }, '✉') : null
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
    body.append(el('p', { class: 'muted' }, 'Type the letter and a space before an item. "@Name" files into any section by its first letters. ">>" adds follow-ups.'));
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
  if (!sync.enabled()) return 'Not connected. Everything is saved on this device only.';
  switch (s.status) {
    case 'syncing':
      return 'Syncing…';
    case 'idle':
      return s.lastSync ? `Synced at ${new Date(s.lastSync).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : 'Connected.';
    case 'offline':
      return 'Offline. Changes are saved here and will upload when you are back online.';
    case 'reconnect':
      return 'Google sign-in lasts about an hour, so it has lapsed. Changes are saved here and upload once you tap reconnect.';
    case 'error':
      return `Sync will retry shortly (${s.error}). Changes are safe on this device.`;
    default:
      return 'Connected.';
  }
}

export function openSettings() {
  openScreen('Settings', (body) => {
    // Sync
    const cid = el('input', { class: 'field', type: 'text', spellcheck: 'false', autocapitalize: 'off', placeholder: '1234567890-abc123.apps.googleusercontent.com', 'aria-label': 'Google client ID' });
    cid.value = sync.clientId();
    const status = el('p', { class: 'sync-status' }, statusText());
    if (sync.state.error && sync.state.status !== 'error') status.append(el('br'), el('span', { class: 'error' }, sync.state.error));
    const syncBox = el(
      'section',
      { class: 'set-block' },
      el('h3', {}, 'Sync with Google Drive'),
      el('p', { class: 'muted' }, 'Your data goes to your own Drive, in a folder called "Notes app data". The app can only see files it made itself.'),
      status,
      el('label', { class: 'field-label' }, 'Google client ID (from the setup steps)'),
      cid,
      el(
        'div',
        { class: 'screen-row wrap' },
        el('button', { class: 'btn', onclick: () => { sync.setClientId(cid.value); toast('Client ID saved', { ms: 1800 }); } }, 'Save ID'),
        el(
          'button',
          { class: 'btn primary', onclick: async () => { if (cid.value.trim() !== sync.clientId()) sync.setClientId(cid.value); await sync.connect(); refreshScreen(); } },
          sync.enabled() ? 'Reconnect Google' : 'Connect Google'
        ),
        sync.enabled() ? el('button', { class: 'btn', onclick: () => sync.syncNow() }, 'Sync now') : null,
        sync.enabled()
          ? el('button', { class: 'btn', onclick: async () => { if (await confirmDialog('Disconnect?', 'This device stops syncing. Nothing is deleted here or in Drive.', 'Disconnect')) { sync.disconnect(); refreshScreen(); } } }, 'Disconnect')
          : null
      )
    );
    body.append(syncBox);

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
        el('p', { class: 'muted small' }, '/ search · Esc close or clear · Ctrl+Z undo · Enter next item or step · Tab and Shift+Tab indent steps · While editing an item: Ctrl+Enter new item below, Ctrl+Shift+Enter new subtask · + on a section heading adds to it')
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
        el('p', { class: 'muted' }, 'Erasing removes everything stored in this browser. Anything already synced stays in Drive and comes back when you reconnect.'),
        el(
          'button',
          {
            class: 'btn danger',
            onclick: async () => {
              if (!(await confirmDialog('Erase this device?', 'All notes and items stored in this browser will be removed. Export first if they are not synced.', 'Erase', true))) return;
              await db.eraseAll();
              localStorage.removeItem('notes.token');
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
