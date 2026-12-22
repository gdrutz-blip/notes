// The detail view: an item (context note + steps) or a Reference note,
// opened as a slide-over panel. Also the contact editor.
import * as store from '../store.js';
import * as M from '../model.js';
import * as db from '../db.js';
import * as sync from '../sync.js';
import { el, icon, richText, fmtDate, todayStr, uid, PAGE_NAMES, TOP_NAMES, topLabel, debounce, mailtoHref } from '../util.js';
import { attachListEditing, autoGrow, renderListText, toggleCheckLine } from './text.js';
import { itemMenu, moveMenu, dueMenu, showOnMenu, followUp, landed, done, complete, star } from './actions.js';
import { openDialog, promptText, pickDate, closeMenus } from './menu.js';
import { ui } from './state.js';

let panel = null;
let current = null; // { id, opts }
let editing = false;

export function isPanelOpen() {
  return !!current;
}

export function closePanel() {
  if (!current) return false;
  flushPending();
  current = null;
  panel?.classList.remove('open');
  document.body.classList.remove('panel-open');
  setTimeout(() => {
    if (!current && panel) panel.innerHTML = '';
  }, 220);
  return true;
}

let pending = [];
function flushPending() {
  for (const fn of pending.splice(0)) fn();
}

export function openPanel(id, opts = {}) {
  panel = panel || document.getElementById('panel');
  flushPending();
  current = { id, opts };
  draw();
  panel.classList.add('open');
  document.body.classList.add('panel-open');
  if (opts.highlight) {
    requestAnimationFrame(() => {
      const m = panel.querySelector('mark');
      if (m) {
        m.scrollIntoView({ block: 'center' });
        m.closest('.hl-target, .step-row, .rt-li, .rt-p, .detail-title')?.classList.add('hl-flash');
      }
    });
  }
}

// Called when data changes. Redraw unless I'm typing in the panel.
export function refreshPanel() {
  if (!current || editing) return;
  if (panel.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  const rec = store.get(current.id);
  if (!rec) {
    closePanel();
    return;
  }
  draw();
}

function draw() {
  flushPending();
  const rec = store.get(current.id);
  if (!rec) return closePanel();
  if (current.opts.highlight && current.drawn) current.opts.highlight = '';
  current.drawn = true;
  panel.innerHTML = '';
  if (rec.type === 'contact') {
    closePanel();
    return contactEditor(rec);
  }
  panel.append(rec.type === 'note' ? noteView(rec) : itemView(rec));
}

function head(rec) {
  return el(
    'div',
    { class: 'panel-head' },
    el('button', { class: 'icon-btn', 'aria-label': 'Close', title: 'Close (Esc)', onclick: () => closePanel() }, icon('close')),
    el('span', { class: 'panel-where' }, rec.type === 'note' ? 'Reference' : PAGE_NAMES[rec.page]),
    el(
      'button',
      { class: 'icon-btn star-btn' + (rec.starred ? ' on' : ''), 'aria-label': rec.starred ? 'Unstar' : 'Star', title: rec.starred ? 'Unstar' : 'Star (Focus)', onclick: () => star(rec.id) },
      icon('star')
    ),
    el('button', { class: 'icon-btn', 'aria-label': 'Menu', title: 'More', onclick: (e) => itemMenu(e.currentTarget, store.get(rec.id)) }, icon('more'))
  );
}

// Title that shows live links, and turns into a box when tapped.
function titleEditor(rec, hlq) {
  const wrap = el('div', { class: 'detail-title hl-target' });
  const show = () => {
    wrap.innerHTML = '';
    const r = store.get(rec.id) || rec;
    const disp = el('div', { class: 'title-display', html: richText(r.title || 'Untitled', hlq), tabindex: '0', role: 'button', 'aria-label': 'Edit title' });
    disp.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      edit();
    });
    disp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        edit();
      }
    });
    wrap.append(disp);
  };
  const edit = () => {
    editing = true;
    wrap.innerHTML = '';
    const r = store.get(rec.id) || rec;
    const input = el('textarea', { class: 'title-input', rows: 1, spellcheck: 'true', autocapitalize: 'sentences', 'aria-label': 'Title' });
    input.value = r.title;
    let committed = false;
    const commit = async () => {
      if (committed) return;
      committed = true;
      editing = false;
      const v = input.value.replace(/\n/g, ' ').trim();
      if (v && v !== r.title) {
        const res = await M.setTitle(rec.id, v);
        if (res?.intoTask) {
          done(`Moved into ${res.intoTask} as a ${rec.type === 'note' ? 'sub-note' : 'subtask'}`);
          return openPanel(res.intoId);
        }
        if (res?.moved) {
          const s = res.sectionId && store.get(res.sectionId);
          done(`Moved to ${s ? M.sectionLabel(s) : TOP_NAMES[rec.page] || 'To Do'}`);
          landed(res.sectionId, rec.id);
        }
      }
      if (current?.id === rec.id) draw();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        input.blur();
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        committed = true;
        editing = false;
        show();
      }
    });
    input.addEventListener('blur', commit);
    pending.push(commit);
    wrap.append(input);
    autoGrow(input);
    input.focus();
    input.selectionStart = input.selectionEnd = input.value.length;
  };
  show();
  return wrap;
}

// Context note / note body: reads as formatted text, edits as plain text.
function bodyEditor(rec, field, placeholder, hlq) {
  const wrap = el('div', { class: 'body-edit hl-target' });
  const save = async (value) => {
    const cur = store.get(rec.id);
    if (cur && cur[field] !== value) await store.save({ ...cur, [field]: value }, null, { quiet: true });
  };
  const show = () => {
    wrap.innerHTML = '';
    const r = store.get(rec.id) || rec;
    const text = r[field] || '';
    if (!text.trim()) {
      wrap.append(el('button', { class: 'placeholder', onclick: () => edit() }, placeholder));
      return;
    }
    const disp = renderListText(text, {
      highlight: hlq,
      onToggle: async (line, checked) => {
        await save(toggleCheckLine(text, line, checked));
        show();
      },
    });
    disp.classList.add('body-display');
    disp.tabIndex = 0;
    disp.addEventListener('click', (e) => {
      if (e.target.closest('a, input')) return;
      edit();
    });
    wrap.append(disp);
  };
  const edit = () => {
    editing = true;
    wrap.innerHTML = '';
    const r = store.get(rec.id) || rec;
    const ta = el('textarea', { class: 'body-input', spellcheck: 'true', autocapitalize: 'sentences', placeholder: field === 'body' ? 'Write here. "- " starts a bullet, "[] " a checkbox.' : 'Context, links, phone numbers… "- " starts a bullet.' });
    ta.value = r[field] || '';
    const later = debounce(() => !closed && save(ta.value), 600);
    ta.addEventListener('input', later);
    attachListEditing(ta);
    let closed = false;
    const finish = async () => {
      if (closed) return;
      closed = true;
      later.cancel();
      editing = false;
      await save(ta.value);
      if (current?.id === rec.id) show();
    };
    ta.addEventListener('blur', finish);
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        ta.blur();
      }
    });
    pending.push(finish);
    wrap.append(ta);
    autoGrow(ta);
    ta.focus();
    ta.selectionStart = ta.selectionEnd = ta.value.length;
  };
  show();
  return wrap;
}

// ---------- item ----------

function itemView(rec) {
  const hlq = current.opts.highlight || '';
  const t = todayStr();
  const box = el('div', { class: 'detail' });
  box.append(head(rec));
  const topRow = el('div', { class: 'detail-top' });
  const cb = el('input', { type: 'checkbox', class: 'cb big', 'aria-label': rec.done ? 'Restore' : 'Mark done' });
  cb.checked = !!rec.done;
  cb.addEventListener('change', async () => {
    if (rec.done) {
      await M.restoreItem(rec.id);
      done('Restored');
    } else {
      await complete(rec.id);
      closePanel();
    }
  });
  topRow.append(cb, titleEditor(rec, hlq));
  box.append(topRow);

  // Chips: where it lives, due date, Tickler.
  const chips = el('div', { class: 'chips' });
  const sec = rec.sectionId && store.get(rec.sectionId);
  chips.append(el('button', { class: 'chip', title: 'Move to', onclick: (e) => moveMenu(e.currentTarget, store.get(rec.id)) }, icon('folder'), ` ${sec ? M.sectionLabel(sec) : topLabel(rec.page)}`));
  chips.append(
    el('button', { class: 'chip' + (rec.due && rec.due <= t && !rec.done ? ' due' : ''), onclick: () => dueMenu(rec.id) }, rec.due ? `Due ${fmtDate(rec.due, t)}` : '+ Due date')
  );
  // Tap to change the date or take it out of Tickler.
  if (rec.showOn && rec.showOn > t) chips.append(el('button', { class: 'chip', title: 'Change the date or take it out of Tickler', onclick: () => showOnMenu(rec.id, rec.page) }, `Tickler: shows ${fmtDate(rec.showOn, t)}`));
  if (rec.done) chips.append(el('span', { class: 'chip static' }, 'Done'));
  box.append(chips);

  // Phone and contacts.
  const cbox = contactBox(rec);
  if (cbox) box.append(cbox);

  box.append(el('div', { class: 'detail-label' }, 'Context note'));
  box.append(bodyEditor(rec, 'note', '+ Add a context note', hlq));

  box.append(el('div', { class: 'detail-label' }, 'Steps'));
  box.append(stepsEditor(rec, hlq));

  if ((rec.images || []).length) box.append(imagesView(rec, false));

  // Follow-ups.
  const fu = rec.followUps || [];
  box.append(el('div', { class: 'detail-label' }, 'Follow-ups', el('span', { class: 'label-hint' }, ' (created when this is checked off)')));
  const fuBox = el('div', { class: 'followups hl-target' });
  fu.forEach((f, i) => {
    fuBox.append(
      el(
        'div',
        { class: 'fu-row' },
        el('span', { html: richText(f, hlq) }),
        el('button', { class: 'icon-btn small', 'aria-label': 'Remove follow-up', onclick: async () => { const cur = store.get(rec.id); const list = [...(cur.followUps || [])]; list.splice(i, 1); await M.updateItem(rec.id, { followUps: list }, 'Remove follow-up'); } }, '✕')
      )
    );
  });
  fuBox.append(el('button', { class: 'link-btn', onclick: () => followUp(rec.id) }, '+ Add follow-up'));
  box.append(fuBox);

  box.append(el('div', { class: 'detail-foot' }, `Added ${new Date(rec.createdAt || Date.now()).toLocaleDateString()} · Changed ${new Date(rec.updatedAt || Date.now()).toLocaleString()}`));
  return box;
}

function stepsEditor(rec, hlq) {
  const wrap = el('div', { class: 'steps-edit' });
  let steps = structuredClone(store.get(rec.id)?.steps || []);
  let active = null;
  let redrawing = false;
  const save = async (label = null) => {
    const cur = store.get(rec.id);
    if (!cur) return;
    if (JSON.stringify(cur.steps || []) === JSON.stringify(steps)) return;
    await store.save({ ...cur, steps: structuredClone(steps) }, label, { quiet: true });
  };
  let dead = false; // set when the panel closes or redraws, so late timers can't save over an Undo
  const saveLater = debounce(() => !dead && save(), 500);
  pending.push(() => {
    if (dead) return;
    saveLater.cancel();
    save();
    dead = true;
  });

  const drawSteps = (caretAt = 'end') => {
    redrawing = true;
    wrap.innerHTML = '';
    steps.forEach((s, i) => {
      const row = el('div', { class: 'step-row' + (s.done ? ' checked' : ''), style: `--lvl:${s.level || 0}`, dataset: { step: s.id } });
      const cb = el('input', { type: 'checkbox', class: 'step-cb', 'aria-label': 'Step done' });
      cb.checked = !!s.done;
      cb.addEventListener('change', () => {
        s.done = cb.checked;
        row.classList.toggle('checked', s.done);
        save('Step');
      });
      row.append(cb);
      if (active === s.id) {
        const input = el('textarea', { class: 'step-input', rows: 1, spellcheck: 'true', autocapitalize: 'sentences', 'aria-label': 'Step', placeholder: 'Step' });
        input.value = s.text;
        input.addEventListener('input', () => {
          s.text = input.value;
          saveLater();
        });
        input.addEventListener('keydown', (e) => onKey(e, i, input));
        input.addEventListener('blur', () => {
          if (redrawing) return;
          setTimeout(() => {
            if (dead) return;
            if (active === s.id && !wrap.contains(document.activeElement)) {
              active = null;
              editing = false;
              save();
              drawSteps();
            }
          }, 120);
        });
        row.append(input);
        autoGrow(input);
        requestAnimationFrame(() => {
          input.focus();
          const p = caretAt === 'start' ? 0 : input.value.length;
          input.setSelectionRange(p, p);
        });
      } else {
        const disp = el('div', { class: 'step-text', tabindex: '0', html: s.text ? richText(s.text, hlq) : '<span class="muted">Step</span>' });
        disp.addEventListener('click', (e) => {
          if (e.target.closest('a')) return;
          activate(s.id);
        });
        disp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            activate(s.id);
          }
        });
        row.append(disp);
      }
      const wbtn = el(
        'button',
        { class: 'wait-btn' + (s.waitingOn ? ' on' : ''), title: 'Waiting on…', 'aria-label': 'Waiting on' },
        icon('wait'),
        s.waitingOn ? ` ${s.waitingOn}${s.waitingDate ? ' · ' + fmtDate(s.waitingDate) : ''}` : null
      );
      // Keeps the step's text box open while the button is pressed.
      wbtn.addEventListener('mousedown', (e) => e.preventDefault());
      wbtn.addEventListener('click', () => waitingDialog(s));
      // Only on a step that's waiting on someone, or the one being edited.
      if (s.waitingOn || active === s.id) row.append(wbtn);
      wrap.append(row);
    });
    wrap.append(
      el('button', { class: 'link-btn add-step', onclick: () => {
        const last = steps[steps.length - 1];
        const s = M.newStep('', last ? last.level : 0);
        steps.push(s);
        activate(s.id);
      } }, '+ Add step')
    );
    if (!steps.length) wrap.append(el('div', { class: 'hint' }, 'Adding a step turns this into a project. Enter adds the next step, Tab indents, Shift+Tab brings it back.'));
    redrawing = false;
  };

  const activate = (id, caret) => {
    editing = true;
    active = id;
    drawSteps(caret);
  };

  const onKey = (e, i, input) => {
    const s = steps[i];
    if (e.isComposing) return;
    // A subtask can hold several lines: Shift+Enter breaks the line, and the arrows only
    // leave it from its first or last line.
    if (e.key === 'Enter' && e.shiftKey) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      const ns = M.newStep('', s.level || 0);
      steps.splice(i + 1, 0, ns);
      save();
      activate(ns.id, 'start');
    } else if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      const prev = steps[i - 1];
      const max = prev ? Math.min((prev.level || 0) + 1, 3) : 0;
      s.level = Math.min((s.level || 0) + 1, max);
      save();
      activate(s.id);
    } else if (e.key === 'Tab' && e.shiftKey) {
      e.preventDefault();
      s.level = Math.max(0, (s.level || 0) - 1);
      save();
      activate(s.id);
    } else if (e.key === 'Backspace' && !input.value && input.selectionStart === 0) {
      e.preventDefault();
      steps.splice(i, 1);
      save('Delete step');
      const prev = steps[i - 1] || steps[0];
      if (prev) activate(prev.id);
      else {
        active = null;
        editing = false;
        drawSteps();
      }
    } else if (e.key === 'ArrowUp' && i > 0 && !input.value.slice(0, input.selectionStart).includes('\n')) {
      e.preventDefault();
      activate(steps[i - 1].id);
    } else if (e.key === 'ArrowDown' && i < steps.length - 1 && !input.value.slice(input.selectionEnd).includes('\n')) {
      e.preventDefault();
      activate(steps[i + 1].id);
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      input.blur();
    }
  };

  const waitingDialog = (s) => {
    const name = el('input', { class: 'field', type: 'text', placeholder: 'Who? e.g. Sally', spellcheck: 'true', value: s.waitingOn || '' });
    name.value = s.waitingOn || '';
    const date = el('input', { class: 'field', type: 'date' });
    date.value = s.waitingDate || todayStr();
    const actions = [{ label: 'Cancel' }];
    if (s.waitingOn) actions.push({ label: 'Not waiting', onClick: () => { delete s.waitingOn; delete s.waitingDate; save('Waiting'); drawSteps(); } });
    actions.push({
      label: 'Save',
      primary: true,
      onClick: () => {
        if (!name.value.trim()) return false;
        s.waitingOn = name.value.trim();
        s.waitingDate = date.value || null;
        save('Waiting');
        drawSteps();
      },
    });
    openDialog({
      title: 'Waiting on',
      body: el('div', {}, el('label', { class: 'field-label' }, 'Name'), name, el('label', { class: 'field-label' }, 'Since / asked on'), date),
      actions,
    });
  };

  if (current.opts.stepId) active = null;
  drawSteps();
  return wrap;
}

function contactBox(rec) {
  const sec = rec.sectionId && store.get(rec.sectionId);
  const c = M.contactFor(rec.title);
  if (!c && sec?.key !== 'phone') return null;
  const box = el('div', { class: 'contact-box' });
  if (c) {
    const num = (c.phone || '').replace(/[^\d+]/g, '');
    box.append(el('span', { class: 'contact-name' }, `👤 ${c.name}`));
    if (num) box.append(el('a', { class: 'btn small', href: `tel:${num}` }, 'Call'), el('a', { class: 'btn small', href: `sms:${num}` }, 'Text'));
    if (c.email) box.append(el('a', { class: 'btn small', href: mailtoHref(c.email) }, 'Email'));
    box.append(el('button', { class: 'link-btn', onclick: () => contactEditor(c) }, 'Edit contact'));
    if (c.note) box.append(el('div', { class: 'contact-note', html: richText(c.note) }));
  } else {
    const name = guessName(rec.title);
    box.append(el('span', { class: 'contact-name' }, `No contact for "${name}"`));
    box.append(el('button', { class: 'btn small', onclick: () => contactEditor({ name }) }, 'Add number'));
    box.append(el('a', { class: 'btn small', href: googleUrl(rec.title), target: '_blank', rel: 'noopener noreferrer' }, 'Search Google'));
  }
  return box;
}

export function guessName(title) {
  const words = (title || '').trim().split(/\s+/);
  return words.length <= 3 ? words.join(' ') : words[0];
}

export function googleUrl(q) {
  return 'https://www.google.com/search?q=' + encodeURIComponent(q || '');
}

// ---------- note ----------

function noteView(rec) {
  const hlq = current.opts.highlight || '';
  const box = el('div', { class: 'detail note-detail' });
  box.append(head(rec));
  box.append(titleEditor(rec, hlq));
  const chips = el('div', { class: 'chips' });
  const sec = rec.sectionId && store.get(rec.sectionId);
  chips.append(el('button', { class: 'chip', onclick: (e) => moveMenu(e.currentTarget, store.get(rec.id)) }, icon('folder'), ` ${sec ? sec.name : TOP_NAMES.reference}`));
  box.append(chips);
  box.append(tagsEditor(rec, hlq));
  const subs = (rec.steps || []).filter((x) => (x.text || '').trim());
  if (subs.length) {
    // Sub-notes are edited in the list (click one); here they are shown for reading.
    const list = el('div', { class: 'sub-notes-view hl-target' });
    for (const x of subs) list.append(el('div', { class: 'step-li sub-note', style: `--lvl:${x.level || 0}` }, el('span', { class: 'step-dot', 'aria-hidden': 'true' }, '•'), el('span', { class: 'step-t', html: richText(x.text, hlq) })));
    box.append(list);
  }
  box.append(bodyEditor(rec, 'body', '+ Write something', hlq));
  box.append(imagesView(rec, true));
  box.append(el('div', { class: 'detail-foot' }, `Added ${new Date(rec.createdAt || Date.now()).toLocaleDateString()} · Changed ${new Date(rec.updatedAt || Date.now()).toLocaleString()}`));
  return box;
}

function tagsEditor(rec, hlq) {
  const wrap = el('div', { class: 'tags-edit hl-target' });
  const r = store.get(rec.id) || rec;
  for (const t of r.tags || []) {
    wrap.append(
      el(
        'span',
        { class: 'tag' },
        el('span', { html: richText('#' + t, hlq) }),
        el('button', { class: 'tag-x', 'aria-label': `Remove tag ${t}`, onclick: async () => { const cur = store.get(rec.id); await store.save({ ...cur, tags: (cur.tags || []).filter((x) => x !== t) }, 'Remove tag'); } }, '×')
      )
    );
  }
  const input = el('input', { class: 'tag-input', type: 'text', placeholder: '+ tag', spellcheck: 'true', 'aria-label': 'Add tag' });
  const add = async () => {
    const vals = input.value.split(/[,\s]+/).map((v) => v.replace(/^#/, '').trim()).filter(Boolean);
    if (!vals.length) return;
    const cur = store.get(rec.id);
    const tags = [...new Set([...(cur.tags || []), ...vals])];
    input.value = '';
    editing = false;
    await store.save({ ...cur, tags }, 'Add tag');
  };
  input.addEventListener('focus', () => (editing = true));
  input.addEventListener('blur', () => {
    editing = false;
    add();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add();
    }
  });
  wrap.append(input);
  return wrap;
}

// ---------- images ----------

const urls = new Map();
async function imageUrl(imgId) {
  if (urls.has(imgId)) return urls.get(imgId);
  let blob = await db.getBlob(imgId);
  if (!blob) {
    const rec = store.get(imgId);
    blob = await sync.fetchImage(rec);
  }
  if (!blob) return null;
  const u = URL.createObjectURL(blob);
  urls.set(imgId, u);
  return u;
}

function imagesView(rec, canAdd) {
  const wrap = el('div', { class: 'images' });
  for (const imgId of rec.images || []) {
    const fig = el('div', { class: 'thumb' }, el('span', { class: 'muted' }, 'Loading…'));
    imageUrl(imgId).then((u) => {
      fig.innerHTML = '';
      if (!u) {
        fig.append(el('span', { class: 'muted small' }, 'Image not on this device yet (it downloads once synced).'));
        return;
      }
      const img = el('img', { src: u, alt: 'Image in note', loading: 'lazy' });
      img.addEventListener('click', () => openDialog({ title: '', body: el('img', { class: 'full-img', src: u, alt: 'Image' }), actions: [{ label: 'Close' }] }));
      fig.append(img);
    });
    if (canAdd) {
      fig.append(
        el('button', { class: 'thumb-x', 'aria-label': 'Remove image', onclick: async (e) => { e.stopPropagation(); const cur = store.get(rec.id); const img = store.get(imgId); await store.save([{ ...cur, images: (cur.images || []).filter((x) => x !== imgId) }, ...(img ? [store.tombstone(img)] : [])], 'Remove image'); } }, '×')
      );
    }
    wrap.append(fig);
  }
  if (canAdd) {
    const file = el('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', 'aria-label': 'Add image' });
    file.addEventListener('change', async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      await addImage(rec.id, f);
      file.value = '';
    });
    const btn = el('button', { class: 'link-btn', onclick: () => file.click() }, '+ Add image');
    wrap.append(btn, file);
  }
  return wrap;
}

// Shrinks big photos (longest side 2000 px) so sync stays light.
async function shrink(file) {
  try {
    if (!globalThis.createImageBitmap || file.type === 'image/gif' || file.type === 'image/svg+xml') return file;
    const bmp = await createImageBitmap(file);
    const max = 2000;
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1.5e6) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const out = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
    return out || file;
  } catch (e) {
    return file;
  }
}

export async function addImage(noteId, file) {
  const blob = await shrink(file);
  const img = { id: uid('m'), type: 'image', noteId, mime: blob.type || 'image/jpeg' };
  await db.putBlob(img.id, blob);
  const cur = store.get(noteId);
  await store.save([img, { ...cur, images: [...(cur.images || []), img.id] }], 'Add image');
}

// ---------- contacts ----------

export function contactEditor(c = {}) {
  const f = (label, key, type = 'text', ph = '') => {
    const input = el(key === 'note' ? 'textarea' : 'input', { class: 'field', type, placeholder: ph, spellcheck: key === 'phone' || key === 'email' ? 'false' : 'true', rows: 2 });
    input.value = c[key] || '';
    input.dataset.key = key;
    return [el('label', { class: 'field-label' }, label), input];
  };
  const body = el('div', { class: 'contact-form' }, ...f('Name', 'name'), ...f('Phone', 'phone', 'tel', '905 555 0100'), ...f('Email', 'email', 'email'), ...f('Note', 'note', 'text', 'e.g. plumber, did the basement'));
  const val = (k) => body.querySelector(`[data-key="${k}"]`).value;
  const links = el('div', { class: 'contact-links' });
  if (c.id) {
    const num = (c.phone || '').replace(/[^\d+]/g, '');
    if (num) links.append(el('a', { class: 'btn small', href: `tel:${num}` }, 'Call'), el('a', { class: 'btn small', href: `sms:${num}` }, 'Text'));
    if (c.email) links.append(el('a', { class: 'btn small', href: mailtoHref(c.email) }, 'Email'));
  }
  links.append(el('a', { class: 'btn small', href: googleUrl(c.name || ''), target: '_blank', rel: 'noopener noreferrer' }, 'Search Google'));
  body.append(links);
  const actions = [];
  if (c.id) actions.push({ label: 'Delete', danger: true, onClick: async () => { await M.deleteRecords([c.id], 'Delete contact'); done('Contact deleted'); } });
  actions.push({ label: 'Cancel' });
  actions.push({
    label: 'Save',
    primary: true,
    onClick: async () => {
      if (!val('name').trim()) return false;
      await M.saveContact({ id: c.id, name: val('name'), phone: val('phone'), email: val('email'), note: val('note') });
      done(c.id ? 'Contact saved' : 'Contact added');
    },
  });
  openDialog({ title: c.id ? 'Contact' : 'New contact', body, actions });
}
