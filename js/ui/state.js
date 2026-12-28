// UI-only state for this device (not synced): what's collapsed, which page
// is current, which tasks have their subtasks hidden.
const LS = 'notes.ui';

function loadLS() {
  try {
    return JSON.parse(localStorage.getItem(LS) || '{}');
  } catch (e) {
    return {};
  }
}

const saved = loadLS();

// Text size choices: the base font size every em-based size follows.
export const TEXT_SIZES = { normal: 16, large: 18, larger: 20 };

export const ui = {
  open: saved.open || {}, // sectionId/blockId -> true when expanded (collapsed is the default)
  focusOnly: !!saved.focusOnly,
  todayClosed: !!saved.todayClosed, // the Today strip folded to its heading
  spaceJump: saved.spaceJump !== false,
  tabJump: saved.tabJump !== false,
  textSize: TEXT_SIZES[saved.textSize] ? saved.textSize : 'normal', // this device only (his ask Dec 28)
  dismissedNames: saved.dismissedNames || {},
  currentPage: 'personal',
  tempOpen: new Set(), // sections opened briefly after something lands
  flash: new Set(),
  collapsed: new Set(saved.collapsed || []), // tasks whose subtasks are hidden (open is the default)
  shownEmpty: new Set(), // empty sections kept in view this session (just made, or being added to)
  dragging: false,
  kbSel: null, // the row the arrow keys are on (keys.js)
  kbOn: false, // whether that row is highlighted
  inlineEdit: null, // { id, cancel } while a row's text is being edited in place
};

export function persist() {
  localStorage.setItem(
    LS,
    JSON.stringify({ open: ui.open, focusOnly: ui.focusOnly, todayClosed: ui.todayClosed, spaceJump: ui.spaceJump, tabJump: ui.tabJump, textSize: ui.textSize, dismissedNames: ui.dismissedNames, collapsed: [...ui.collapsed] })
  );
}

export function applyTextSize() {
  if (typeof document === 'undefined' || !document.documentElement) return;
  document.documentElement.style.setProperty('--base-fs', `${TEXT_SIZES[ui.textSize] || 16}px`);
}
applyTextSize();

export function isOpen(id) {
  return !!ui.open[id] || ui.tempOpen.has(id);
}

export function toggleOpen(id) {
  if (ui.tempOpen.has(id)) {
    ui.tempOpen.delete(id);
    ui.open[id] = true;
  } else if (ui.open[id]) delete ui.open[id];
  else ui.open[id] = true;
  persist();
}

let renderFn = () => {};
let renderNowFn = () => {};
export function setRender(fn, nowFn) {
  renderFn = fn;
  renderNowFn = nowFn || fn;
}
export function render() {
  renderFn();
}
// Redraws straight away (used when a new blank line has to sit next to something just saved).
export function renderSync() {
  renderNowFn();
}

// Opens a section for a moment and makes it flash, so I can see where something landed.
export function flashSection(id, ms = 2600) {
  if (!id) return;
  ui.flash.add(id);
  const wasOpen = !!ui.open[id];
  if (!wasOpen) ui.tempOpen.add(id);
  render();
  setTimeout(() => {
    ui.flash.delete(id);
    ui.tempOpen.delete(id);
    render();
  }, ms);
}
