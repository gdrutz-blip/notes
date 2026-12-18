# Notes

A quiet notes and task app with three pages: Personal, Teaching and Reference. It works offline on your phone and computer, and keeps your data in your own Google Drive.

Live site (once GitHub Pages is on): https://gdrutz-blip.github.io/notes/

## Try it first with made-up items

Open the site, tap ☰ → **Settings, sync and export** → **Add sample items**. Everything starting with "Sample" can be removed again with **Remove sample items**. Nothing leaves the device until you connect Google.

## Turn on sync with your Google account (one time, about 10 minutes)

Do this on a computer, signed in to your personal Gmail.

1. Go to https://console.cloud.google.com/ and accept the terms if asked.
2. At the top, click the project picker → **New project**. Name it `Notes app` → **Create**. Make sure it is selected at the top.
3. Open ☰ → **APIs & Services** → **Library**. Search **Google Drive API**, open it, click **Enable**.
4. Open **APIs & Services** → **OAuth consent screen** (it may be called **Google Auth Platform**). Click **Get started**.
   - App name: `Notes app`. User support email: your Gmail.
   - Audience: **External**.
   - Contact email: your Gmail. Agree and **Create**.
5. Still there, open **Data access** (or **Scopes**) → **Add or remove scopes**. Tick `.../auth/drive.file` ("See, edit, create and delete only the specific Google Drive files you use with this app"). **Update** → **Save**.
6. Open **Audience** → under **Test users** click **Add users**, add your own Gmail, **Save**.
7. Open **Clients** (or **Credentials** → **Create credentials** → **OAuth client ID**).
   - Application type: **Web application**. Name: `Notes web`.
   - **Authorized JavaScript origins** → **Add URI**: `https://gdrutz-blip.github.io` (no slash or path at the end).
   - Leave redirect URIs empty. **Create**.
8. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`). No client secret is needed.
9. Open the app → ☰ → **Settings, sync and export** → paste it into **Google client ID** → **Save ID** → **Connect Google**.
10. Google shows "Google hasn't verified this app". That's expected for your own app: click **Continue**, then allow access to the files this app makes.
11. Do steps 9 and 10 once on each device (phone and computer), using the same client ID.

Optional: on the **Audience** page, **Publish app** moves it out of Testing. That stops Google's 7-day limit on test apps. You'd still see the "unverified" screen, which is fine for an app only you use.

Sign-ins from Google last about an hour. When one lapses, a small "Sync paused. Tap to reconnect." bar appears; your typing is never blocked and nothing is lost.

## Where the data lives

- On each device, in the browser's storage (IndexedDB). It works fully offline.
- In Drive, in a folder called **Notes app data**. Each device writes only its own file, and every device merges the others' files item by item (the newest change of each item wins; deletions are remembered). Photos are separate files in the same folder.
- The app's permission is `drive.file`: it can only see files it made, nothing else in your Drive.

## Export

☰ → **Settings, sync and export** → **Export everything** saves one file with all items, notes, contacts and photos. **Reference as text** saves the Reference notes as plain text. **Restore from export…** brings an export back.

## Shortcuts

Type a letter and a space at the start: `p` or `c` Phone, `w` Waiting on, `e` Errands (Personal), `s` Someday/Maybe, `m` Computer. `@Name` files into any section by its first letters, or makes a new one. `A >> B >> C` makes A now, then B and C when A is checked off. Change the letters under ☰ → **Shortcuts**.

Keys when you're not typing: `/` search, `Space` or `Tab` jump to the capture bar (turn either off in Settings), `Ctrl+Z` undo, `Esc` close.

## For developers

Plain HTML, CSS and ES modules, no build step. Bump `?v=` in `index.html` and `V` in `sw.js` when files change.
