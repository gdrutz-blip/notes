// UI-only state for this device (not synced): what's collapsed, which page
// is current, which projects are expanded.
const LS = 'notes.ui';

function loadLS() {
  try {
    return JSON.parse(localStorage.getItem(LS) || '{}');
  } catch (e) {
    return {};
  }
}

const saved = loadLS();

export const ui = {
  open: saved.open || {}, // sectionId/blockId -> true when expanded (collapsed is the default)
  focusOnly: !!saved.focusOnly,
  spaceJump: saved.spaceJump !== false,
  tabJump: saved.tabJump !== false,
  dismissedNames: saved.dismissedNames || {},
  currentPage: 'personal',
  tempOpen: new Set(), // sections opened briefly after something lands
  flash: new Set(),
  expanded: new Set(), // projects expanded inline
  dragging: false,
  inlineEdit: null, // { id, cancel } while a row's text is being edited in place
};

export function persist() {
  localStorage.setItem(
    LS,
    JSON.stringify({ open: ui.open, focusOnly: ui.focusOnly, spaceJump: ui.spaceJump, tabJump: ui.tabJump, dismissedNames: ui.dismissedNames })
  );
}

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
export function setRender(fn) {
  renderFn = fn;
}
export function render() {
  renderFn();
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
