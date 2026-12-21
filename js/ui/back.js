// The phone's Back button closes what's open (a menu, a screen, search or the detail
// panel) instead of leaving the app. While anything is open there is one extra step in the
// browser's history; Back uses it up, and closing things another way takes it out again.
const doc = () => globalThis.document;

let armed = false; // our extra history step is there
let leaving = false; // we asked to take it out and the browser hasn't answered yet

export function bindBack(closeTop) {
  const anyOpen = () => doc().body.matches('.panel-open, .search-open') || !!doc().querySelector('body > .layer, body > .screen-layer');
  const check = () => {
    if (leaving) return;
    const open = anyOpen();
    if (open && !armed) {
      history.pushState({ notesOpen: true }, '');
      armed = true;
    } else if (!open && armed) {
      armed = false;
      leaving = true;
      history.back();
    }
  };
  let timer = null;
  // A menu that opens a dialog or the panel closes first, so wait a moment before deciding.
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(check, 30);
  };
  globalThis.addEventListener('popstate', () => {
    if (leaving) leaving = false;
    else {
      armed = !!history.state?.notesOpen;
      if (!armed) closeTop();
    }
    soon();
  });
  new MutationObserver(soon).observe(doc().body, { childList: true, attributes: true, attributeFilter: ['class'] });
  // Reloaded with something open: the extra step is still there, but nothing is open now.
  armed = !!history.state?.notesOpen;
  soon();
}
