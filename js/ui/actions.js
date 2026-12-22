// Menus for items, notes and sections, and the Move-to list.
import * as store from '../store.js';
import * as M from '../model.js';
import { PAGES, PAGE_NAMES, TOP_NAMES, topLabel, todayStr, fmtDate } from '../util.js';
import { openMenu, openDialog, promptText, pickDate, toast, confirmDialog } from './menu.js';
import { flashSection, ui, render, persist } from './state.js';
import { el } from '../util.js';

let openDetailFn = () => {};
export function setOpenDetail(fn) {
  openDetailFn = fn;
}
export function openDetail(id, opts) {
  openDetailFn(id, opts);
}

// Shows where something landed: opens and flashes its section (and parent).
export function landed(sectionId, rowId = null) {
  if (sectionId) {
    const s = store.get(sectionId);
    if (s?.parentId) {
      ui.tempOpen.add(s.parentId);
      setTimeout(() => {
        ui.tempOpen.delete(s.parentId);
        render();
      }, 2600);
    }
    flashSection(sectionId);
  } else if (rowId) {
    // Landed in the page's To Do group: open it if it was closed, so the new row shows.
    const page = store.get(rowId)?.page;
    if (page && ui.open[`top-closed-${page}`]) {
      delete ui.open[`top-closed-${page}`];
      persist();
    }
  }
  if (rowId) {
    ui.flash.add(rowId);
    render();
    setTimeout(() => {
      ui.flash.delete(rowId);
      render();
    }, 1600);
  }
}

export async function doUndo() {
  const label = await store.undo();
  if (label) toast(`Undone: ${label}`, { ms: 4000, action: { label: 'Redo', run: doRedo } });
  else toast('Nothing to undo', { ms: 1800 });
}

export async function doRedo() {
  const label = await store.redo();
  if (label) toast(`Redone: ${label}`, { ms: 2500, undo: doUndo });
  else toast('Nothing to redo', { ms: 1800 });
}

export function done(label) {
  toast(label, { undo: doUndo });
}

export async function complete(id) {
  const it = store.get(id);
  if (!it) return;
  const res = await M.completeItem(id);
  if (!res) return;
  const n = res.followUps.length;
  done(n ? `Done. ${n} follow-up${n > 1 ? 's' : ''} added` : 'Done');
  for (const f of res.followUps) landed(f.sectionId, f.id);
}

// ---------- Move to ----------

function destinations(rec) {
  const list = [];
  for (const page of PAGES) {
    list.push({ heading: PAGE_NAMES[page] });
    list.push({ label: TOP_NAMES[page], onClick: () => move(rec.id, { page, sectionId: null }) });
    // Reference has no sections (Dec 20): a note goes in as a note of its own.
    if (page === 'reference') continue;
    for (const s of M.topSections(page)) {
      list.push({ label: s.name, hint: countHint(s), onClick: () => move(rec.id, { page, sectionId: s.id }) });
      for (const sub of M.subsections(s.id)) {
        list.push({ label: sub.name, indent: true, hint: countHint(sub), onClick: () => move(rec.id, { page, sectionId: sub.id }) });
      }
    }
    if (page !== 'reference' && rec.type === 'item' && !rec.done) {
      list.push({ label: 'Tickler…', muted: true, onClick: () => showOnMenu(rec.id, page) });
    }
    list.push({
      label: 'New section…',
      muted: true,
      onClick: async () => {
        const name = await promptText(`New section on ${PAGE_NAMES[page]}`, { placeholder: 'e.g. @Sam or Garden', okLabel: 'Create and move' });
        if (name && name.trim()) move(rec.id, { page, newName: name.trim() });
      },
    });
  }
  return list;
}

function countHint(s) {
  const n = M.sectionCount(s);
  return n ? String(n) : 'empty';
}

async function move(id, dest) {
  const res = await M.moveTo(id, dest);
  if (!res) return;
  const where = res.sectionId ? M.sectionLabel(store.get(res.sectionId)) : topLabel(dest.page);
  done(`Moved to ${where}`);
  landed(res.sectionId, res.record.id);
}

export function moveMenu(anchor, rec) {
  openMenu(anchor, destinations(rec), 'Move to');
}

export async function showOnMenu(id, page) {
  const it = store.get(id);
  if (!it) return;
  if (it.page !== page) await M.moveTo(id, { page, sectionId: null });
  const d = await pickDate('Show on…', { current: it.showOn || '', clearLabel: 'Take out of Tickler' });
  if (d === null) return;
  await M.setShowOn(id, d);
  done(d ? `In Tickler until ${fmtDate(d)}` : 'Back from Tickler');
  if (d) flashSection(`tickler-${page}`);
}

// ---------- Item menu ----------

export function itemMenu(anchor, rec) {
  if (rec.type === 'note') return noteMenu(anchor, rec);
  if (rec.done) {
    return openMenu(anchor, [
      { label: 'Restore', onClick: async () => { await M.restoreItem(rec.id); done('Restored'); landed(M.effectiveSection(rec), rec.id); } },
      { label: 'Delete', danger: true, onClick: async () => { await M.deleteRecords([rec.id]); done('Deleted'); } },
    ]);
  }
  openMenu(anchor, [
    { label: 'Move to top', onClick: () => toTop(rec) },
    { label: 'Move to', sub: () => destinations(rec) },
    { label: rec.due ? `Due date (${fmtDate(rec.due)})` : 'Due date…', onClick: () => dueMenu(rec.id) },
    { label: rec.showOn && rec.showOn > todayStr() ? `Show on (${fmtDate(rec.showOn)})` : 'Show on… (Tickler)', onClick: () => showOnMenu(rec.id, rec.page) },
    { label: rec.starred ? 'Unstar (remove from Focus)' : 'Star (add to Focus)', onClick: () => star(rec.id) },
    { label: 'Add to Google Calendar', onClick: () => addToCalendar(rec) },
    { label: 'Add follow-up…', onClick: () => followUp(rec.id) },
    ...((rec.followUps || []).length ? [{ label: rec.followUps.length > 1 ? 'Remove follow-ups' : 'Remove follow-up', onClick: async () => { await M.removeFollowUp(rec.id); done(rec.followUps.length > 1 ? 'Follow-ups removed' : 'Follow-up removed'); } }] : []),
    { label: 'Delete', danger: true, onClick: async () => { await M.deleteRecords([rec.id]); done('Deleted'); } },
  ]);
}

async function toTop(rec) {
  await M.moveToTop(rec.id);
  done('Moved to the top');
  landed(null, rec.id);
}

function noteMenu(anchor, rec) {
  openMenu(anchor, [
    { label: 'Move to top', onClick: () => toTop(rec) },
    { label: 'Move to', sub: () => destinations(rec) },
    ...(subNotes(rec).length ? [{ label: 'Move a sub-note to top level', sub: () => subNotes(rec) }] : []),
    { label: rec.starred ? 'Unstar (remove from Focus)' : 'Star (add to Focus)', onClick: () => star(rec.id) },
    { label: 'Add to Google Calendar', onClick: () => addToCalendar(rec) },
    { label: 'Delete', danger: true, onClick: async () => { await M.deleteRecords([rec.id]); done('Note deleted'); } },
  ]);
}

// The note's sub-notes, each one a choice that pulls it out to the top level.
function subNotes(rec) {
  return (rec.steps || [])
    .filter((s) => M.canMakeNote(rec.id, s.id))
    .map((s) => ({ label: '\u00a0\u00a0'.repeat(s.level || 0) + s.text.trim().split('\n')[0].slice(0, 60), onClick: () => makeNote(rec.id, s.id) }));
}

// A Reference sub-note pulled out to be a note of its own (his ask, Dec 20).
export async function makeNote(id, stepId) {
  const note = await M.stepToNote(id, stepId);
  if (!note) return null;
  done(`${note.title} is now its own note`);
  landed(null, note.id);
  return note;
}

export async function star(id) {
  const [r] = await M.toggleStar(id);
  done(r.starred ? 'Starred' : 'Unstarred');
}

export async function dueMenu(id) {
  const it = store.get(id);
  const d = await pickDate('Due date', { current: it?.due || '' });
  if (d === null) return;
  await M.setDue(id, d);
  done(d ? `Due ${fmtDate(d)}` : 'Due date cleared');
}

export async function followUp(id) {
  const t = await promptText('Add follow-up', {
    placeholder: 'e.g. w sally to confirm',
    okLabel: 'Add',
  });
  if (t && t.trim()) {
    await M.addFollowUp(id, t);
    done('Follow-up added (it appears when this is done)');
  }
}

export function calendarUrl(rec) {
  const d = (rec.due || rec.showOn || todayStr()).replace(/-/g, '');
  const next = new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8) + 1);
  const end = `${next.getFullYear()}${String(next.getMonth() + 1).padStart(2, '0')}${String(next.getDate()).padStart(2, '0')}`;
  const details = rec.type === 'note' ? rec.body || '' : rec.note || '';
  const p = new URLSearchParams({ action: 'TEMPLATE', text: rec.title || '', dates: `${d}/${end}`, details });
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

function addToCalendar(rec) {
  window.open(calendarUrl(rec), '_blank', 'noopener');
}

// ---------- Section menu ----------

export function sectionMenu(anchor, s) {
  const sibs = s.parentId ? M.subsections(s.parentId) : M.topSections(s.page);
  const i = sibs.findIndex((x) => x.id === s.id);
  const n = M.listItems(s.id).length;
  const what = s.page === 'reference' ? 'note' : 'item';
  const plural = (k) => `${k} ${what}${k > 1 ? 's' : ''}`;
  openMenu(
    anchor,
    [
      // Empty a list in one go, after a shopping trip or a batch of calls (his ask, Dec 19).
      // Ticking off keeps follow-ups going; clearing just deletes. The section stays either way.
      n && s.page !== 'reference' ? { label: `Tick off all ${n}`, onClick: () => tickAll(s) } : null,
      n ? { label: `Clear list (delete ${plural(n)})`, danger: true, onClick: () => clearList(s) } : null,
      { label: 'Rename', onClick: () => renameSec(s) },
      { label: 'Heading colour', hint: colourName(s.colour), sub: () => colourItems(s) },
      s.page !== 'reference' && !s.parentId ? { label: `Move to ${PAGE_NAMES[s.page === 'personal' ? 'teaching' : 'personal']}`, onClick: () => moveSecToPage(s) } : null,
      { label: 'Move up', disabled: i <= 0, onClick: async () => { await M.moveSection(s.id, -1); done('Section moved'); } },
      { label: 'Move down', disabled: i >= sibs.length - 1, onClick: async () => { await M.moveSection(s.id, 1); done('Section moved'); } },
      { label: 'Delete…', danger: true, onClick: () => deleteSec(s) },
    ].filter(Boolean),
    s.name
  );
}

const colourName = (c) => (!c || c === 'none' ? 'None' : c[0].toUpperCase() + c.slice(1));

function colourItems(s) {
  return M.COLOURS.map((c) => ({
    label: colourName(c),
    dot: c,
    hint: (s.colour || 'none') === c ? '✓' : '',
    onClick: async () => {
      await M.setSectionColour(s.id, c);
      done(c === 'none' ? 'Heading colour removed' : `${s.name} is now ${c}`);
    },
  }));
}

async function moveSecToPage(s) {
  const page = s.page === 'personal' ? 'teaching' : 'personal';
  const res = await M.moveSectionToPage(s.id, page);
  if (!res) return;
  const where = res.into ? `${M.sectionLabel(res.into)} on ${PAGE_NAMES[page]}` : PAGE_NAMES[page];
  done(`Moved ${s.name} to ${where}`);
}

async function tickAll(s) {
  const res = await M.completeAll(s.id);
  if (!res) return;
  const f = res.followUps.length;
  done(`Ticked off ${res.count} in ${s.name}${f ? `, ${f} follow-up${f > 1 ? 's' : ''} added` : ''}`);
  for (const x of res.followUps) landed(x.sectionId, x.id);
}

async function clearList(s) {
  const res = await M.clearList(s.id);
  if (res) done(`Cleared ${s.name} (${res.count})`);
}

async function renameSec(s) {
  const name = await promptText('Rename section', { value: s.name });
  if (name && name.trim() && name.trim() !== s.name) {
    await M.renameSection(s.id, name);
    done('Section renamed');
  }
}

export async function newSection(page) {
  const name = await promptText(`New section on ${PAGE_NAMES[page]}`, { placeholder: page === 'reference' ? 'e.g. Car' : 'e.g. @Sam or Garden', okLabel: 'Add' });
  if (name && name.trim()) {
    const s = await M.addSection(page, name);
    ui.open[s.id] = true;
    ui.shownEmpty.add(s.id);
    persist();
    done(`Section ${s.name} added`);
    return s;
  }
  return null;
}

export function deleteSec(s) {
  const n = M.sectionCount(s);
  const all = M.sectionContents(s.id);
  const what = s.page === 'reference' ? 'note' : 'item';
  const subs = M.subsections(s.id);
  const sel = el('select', { class: 'field' });
  sel.append(el('option', { value: '' }, topLabel(s.page)));
  for (const o of M.sections(s.page)) {
    if (o.id === s.id || o.parentId === s.id) continue;
    sel.append(el('option', { value: o.id }, M.sectionLabel(o)));
  }
  const body = el(
    'div',
    {},
    el(
      'p',
      { class: 'dialog-text' },
      n
        ? `${n} item${n > 1 ? 's' : ''}${subs.length ? ' (including subsections)' : ''} will move to:`
        : subs.length
          ? `Its ${subs.length} subsection${subs.length > 1 ? 's' : ''} will be deleted too. Any items will move to:`
          : 'This section is empty. Done items from it will move to:'
    ),
    sel
  );
  openDialog({
    title: `Delete ${s.name}?`,
    body,
    actions: [
      { label: 'Cancel' },
      {
        label: all ? 'Delete and move' : 'Delete',
        danger: !all,
        onClick: async () => {
          await M.deleteSection(s.id, sel.value || null);
          done(`Deleted ${s.name}`);
          if (sel.value) landed(sel.value);
        },
      },
      // Or delete the section with everything in it (his ask, Dec 19). Undo brings it all back.
      all
        ? {
            label: `Delete all ${all} ${what}${all > 1 ? 's' : ''}`,
            danger: true,
            onClick: async () => {
              await M.deleteSectionAll(s.id);
              done(`Deleted ${s.name} and its ${what}s`);
            },
          }
        : null,
    ].filter(Boolean),
  });
}

export async function clearDone(page) {
  const n = M.doneItems(page).length;
  if (!n) return;
  if (await confirmDialog('Clear Done?', `Delete ${n} done item${n > 1 ? 's' : ''} on ${PAGE_NAMES[page]}? You can undo right after.`, 'Delete', true)) {
    await M.clearDone(page);
    done('Done list cleared');
  }
}
