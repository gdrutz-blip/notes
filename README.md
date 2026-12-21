# Notes

A quiet notes and task app with three pages: Personal, Teaching and Reference. It works offline on your phone and computer, and syncs through the same Firebase account as your day planner.

Live site (once GitHub Pages is on): https://gdrutz-blip.github.io/notes/

## Try it first with made-up items

Open the site, tap ☰ → **Settings, sync and export** → **Add sample items**. Everything starting with "Sample" can be removed again with **Remove sample items**. Nothing leaves the device until you sign in to sync.

## Today

A strip above the pages gathers what's due, overdue or back from Tickler today, from every section. It hides when it's empty, folds with a tap on its heading, and never sends notifications. Starred items stay in Focus instead.

## Turn on sync (one time per device)

Open the app → ☰ → **Settings, sync and export** → type the **same email and password you use for the day planner** → **Sign in**.

That's it: no Google Cloud setup. Firebase keeps you signed in on that device for months, like the day planner. If the day planner is already signed in on the same browser, the notes app picks up that sign-in and starts syncing by itself.

On an iPhone, an app added to the Home Screen keeps its own sign-in, so sign in once inside it.

If you are ever signed out (for example after changing the password), a small "Sync is paused. Tap to sign in" bar appears. Your typing is never blocked and nothing is lost.

## Where the data lives

- On each device, in the browser's storage (IndexedDB). It works fully offline, and every change is saved here first.
- In your day planner's Firebase project (`day-plans-d10f7`), under your own account: `users/{you}/notes/` holds one document per item, note, section and contact, and `users/{you}/notesimg/` holds photos, split into parts. The day planner's security rules already keep everything under `users/{you}` readable and writable by you alone.
- Devices merge item by item: the newest change of each item wins, and deletions are remembered.
- Photos over about 6 MB stay on the device they were added on.

## Export

☰ → **Settings, sync and export** → **Export everything** saves one file with all items, notes, contacts and photos. **Reference as text** saves the Reference notes as plain text. **Restore from export…** brings an export back.

## Shortcuts

Type a letter and a space at the start: `p` or `c` Phone, `w` Waiting on, `e` Errands (Personal), `s` Someday/Maybe, `m` Computer. `@Name` files into any section by its first letters, or makes a new one. `A >> B >> C` makes A now, then B and C when A is checked off. Change the letters under ☰ → **Shortcuts**.

Keys when you're not typing: `/` search, `Space` or `Tab` jump to the capture bar (turn either off in Settings), `Ctrl+Z` undo, `Esc` close.

## For developers

Plain HTML, CSS and ES modules, no build step. Bump `?v=` in `index.html` and `V` in `sw.js` when files change.
