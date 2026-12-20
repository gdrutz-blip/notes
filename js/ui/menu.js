// Menus, dialogs, date picker and the Undo toast.
import { el, todayStr, addDays, nextMonday, fmtDate } from '../util.js';

let openLayer = null;

export function closeMenus() {
  if (openLayer) {
    const l = openLayer;
    openLayer = null;
    l.onClose?.();
    l.node.remove();
    return true;
  }
  return false;
}

export function menuIsOpen() {
  return !!openLayer;
}

const isPhone = () => globalThis.matchMedia?.('(max-width: 899px)').matches ?? false;

// items: [{label, onClick, danger, checked, hint, heading, sub: () => items, disabled}]
export function openMenu(anchor, items, title = '') {
  closeMenus();
  const sheet = el('div', { class: 'menu', role: 'menu' });
  const scrim = el('div', { class: 'scrim', onclick: () => closeMenus() });
  const wrap = el('div', { class: 'layer' + (isPhone() ? ' as-sheet' : ' as-pop') }, scrim, sheet);
  const stack = [];
  const show = (list, heading) => {
    sheet.innerHTML = '';
    if (stack.length) {
      sheet.append(
        el('button', { class: 'menu-back', onclick: () => { const prev = stack.pop(); show(prev.list, prev.heading); } }, '‹ Back')
      );
    }
    if (heading) sheet.append(el('div', { class: 'menu-title' }, heading));
    for (const it of list) {
      if (!it) continue;
      if (it.heading) {
        sheet.append(el('div', { class: 'menu-heading' }, it.heading));
        continue;
      }
      const b = el(
        'button',
        {
          class: 'menu-item' + (it.danger ? ' danger' : '') + (it.indent ? ' indent' : '') + (it.muted ? ' muted' : ''),
          role: 'menuitem',
          disabled: it.disabled,
          onclick: (e) => {
            e.stopPropagation();
            if (it.sub) {
              stack.push({ list, heading });
              show(it.sub(), it.label);
            } else {
              closeMenus();
              it.onClick?.();
            }
          },
        },
        it.dot ? el('span', { class: 'mi-dot sw-' + it.dot, 'aria-hidden': 'true' }) : null,
        el('span', { class: 'mi-label' }, it.label),
        it.hint ? el('span', { class: 'mi-hint' }, it.hint) : null,
        it.sub ? el('span', { class: 'mi-arrow' }, '›') : null
      );
      sheet.append(b);
    }
    position();
  };
  const position = () => {
    if (isPhone() || !anchor) return;
    const r = anchor.getBoundingClientRect();
    const w = 260;
    let left = Math.min(r.right - w, window.innerWidth - w - 8);
    left = Math.max(8, left);
    sheet.style.left = left + 'px';
    const below = r.bottom + 4;
    sheet.style.top = below + 'px';
    sheet.style.maxHeight = Math.max(200, window.innerHeight - below - 12) + 'px';
    requestAnimationFrame(() => {
      const h = sheet.offsetHeight;
      if (below + h > window.innerHeight - 8 && r.top - h - 4 > 8) {
        sheet.style.top = r.top - h - 4 + 'px';
      }
    });
  };
  document.body.append(wrap);
  openLayer = { node: wrap };
  show(items, title);
  sheet.querySelector('.menu-item')?.focus({ preventScroll: true });
}

// A small dialog. body: Node. actions: [{label, primary, danger, onClick: () => false|undefined}]
export function openDialog({ title, body, actions = [], onClose }) {
  closeMenus();
  const box = el('div', { class: 'dialog', role: 'dialog', 'aria-label': title || '' });
  const scrim = el('div', { class: 'scrim', onclick: () => closeMenus() });
  const wrap = el('div', { class: 'layer as-dialog' }, scrim, box);
  if (title) box.append(el('div', { class: 'dialog-title' }, title));
  if (body) box.append(body);
  const row = el('div', { class: 'dialog-actions' });
  for (const a of actions) {
    row.append(
      el(
        'button',
        {
          class: 'btn' + (a.primary ? ' primary' : '') + (a.danger ? ' danger' : ''),
          onclick: () => {
            const keep = a.onClick?.() === false;
            if (!keep) closeMenus();
          },
        },
        a.label
      )
    );
  }
  if (actions.length) box.append(row);
  document.body.append(wrap);
  openLayer = { node: wrap, onClose };
  const first = box.querySelector('input, textarea, select');
  if (first) setTimeout(() => first.focus(), 30);
  return box;
}

export function promptText(title, { value = '', placeholder = '', okLabel = 'Save', multiline = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const input = multiline
      ? el('textarea', { class: 'field', rows: 3, placeholder, spellcheck: 'true' })
      : el('input', { class: 'field', type: 'text', placeholder, spellcheck: 'true', autocapitalize: 'sentences' });
    input.value = value;
    if (value) {
      // Rename: start with the old text selected so typing replaces it.
      let picked = false;
      const pick = () => {
        if (picked) return;
        picked = true;
        const all = () => {
          try {
            input.setSelectionRange(0, input.value.length);
          } catch {
            input.select();
          }
        };
        all();
        setTimeout(all, 0);
      };
      input.addEventListener('focus', pick);
    }
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !multiline) {
        e.preventDefault();
        finish(input.value);
        closeMenus();
      }
    });
    openDialog({
      title,
      body: input,
      onClose: () => finish(null),
      actions: [
        { label: 'Cancel', onClick: () => finish(null) },
        { label: okLabel, primary: true, onClick: () => finish(input.value) },
      ],
    });
  });
}

export function confirmDialog(title, text, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (!done) {
        done = true;
        resolve(v);
      }
    };
    openDialog({
      title,
      body: el('p', { class: 'dialog-text' }, text),
      onClose: () => finish(false),
      actions: [
        { label: 'Cancel', onClick: () => finish(false) },
        { label: okLabel, primary: !danger, danger, onClick: () => finish(true) },
      ],
    });
  });
}

// Date picker with quick picks. Resolves to 'YYYY-MM-DD', '' (clear) or null (cancel).
export function pickDate(title, { current = '', quick = true, clearLabel = 'Clear' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (!done) {
        done = true;
        resolve(v);
      }
    };
    const t = todayStr();
    const input = el('input', { class: 'field', type: 'date', value: current || '' });
    const body = el('div', { class: 'date-body' });
    if (quick) {
      const picks = [
        ['Tomorrow', addDays(t, 1)],
        ['Next Monday', nextMonday(t)],
        ['Next week', addDays(t, 7)],
      ];
      const row = el('div', { class: 'quick-picks' });
      for (const [label, d] of picks) {
        row.append(
          el('button', { class: 'chip-btn', onclick: () => { finish(d); closeMenus(); } }, el('b', {}, label), el('span', {}, fmtDate(d, t)))
        );
      }
      body.append(row);
    }
    body.append(el('label', { class: 'field-label' }, 'Or pick a date'), input);
    const actions = [{ label: 'Cancel', onClick: () => finish(null) }];
    if (current) actions.push({ label: clearLabel, onClick: () => finish('') });
    actions.push({ label: 'Set', primary: true, onClick: () => { if (!input.value) return false; finish(input.value); } });
    openDialog({ title, body, actions, onClose: () => finish(null) });
  });
}

// ---------- toast ----------
let toastTimer = null;
export function toast(text, { undo = null, action = null, ms = 5000 } = {}) {
  let t = document.getElementById('toast');
  if (!t) {
    t = el('div', { id: 'toast', class: 'toast', role: 'status' });
    document.body.append(t);
  }
  t.innerHTML = '';
  t.append(el('span', {}, text));
  if (undo) {
    t.append(
      el('button', { class: 'toast-undo', onclick: () => { hideToast(); undo(); } }, 'Undo')
    );
  }
  if (action) {
    t.append(el('button', { class: 'toast-undo', onclick: () => { hideToast(); action.run(); } }, action.label));
  }
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, ms);
}

export function hideToast() {
  document.getElementById('toast')?.classList.remove('show');
}
