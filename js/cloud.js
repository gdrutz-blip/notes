// Talks to Firebase, the same project your day planner syncs with (day-plans-d10f7).
// The sign-in is the day planner's email and password, and Firebase keeps it on the
// device for months, so there is no hourly reconnecting.
//
// Data layout in Firestore (only you, signed in, can read or write it; the day
// planner's existing rules already cover everything under users/{uid}):
//   users/{uid}/notes/{recordId}       -> { json, rev, at }   one doc per item, note, section, contact
//   users/{uid}/notesimg/{imageId}_{n} -> { d, n, mime }      a picture, split into parts under 1 MB
//
// The Firebase settings below are not secret: the data is protected by the sign-in
// and the security rules. They are the same values as the day planner's config.js.

const CONFIG = {
  apiKey: 'AIzaSyAArWu9O4Xn6ptg8BraP4heyHQvilXxbOo',
  authDomain: 'day-plans-d10f7.firebaseapp.com',
  projectId: 'day-plans-d10f7',
  storageBucket: 'day-plans-d10f7.firebasestorage.app',
  messagingSenderId: '622336906818',
  appId: '1:622336906818:web:86f169e50efeab49f93fdb',
};

export const SDK = '13.4.0';
let fb = null;
let auth = null;
let db = null;
let loading = null;
let unsub = null;

function load() {
  if (fb) return Promise.resolve(fb);
  if (loading) return loading;
  const base = `https://www.gstatic.com/firebasejs/${SDK}/`;
  loading = Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')])
    .then(([app, a, f]) => {
      const inst = app.getApps().length ? app.getApp() : app.initializeApp(CONFIG);
      auth = a.getAuth(inst);
      db = f.getFirestore(inst);
      fb = { ...a, ...f };
      return fb;
    })
    .catch((e) => {
      loading = null; // offline: try again later
      throw new Error('offline');
    });
  return loading;
}

export function configured() {
  return !!CONFIG.apiKey;
}

export async function onUser(cb) {
  await load();
  fb.onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, email: u.email || '' } : null));
}

export async function signIn(email, pw) {
  await load();
  await fb.signInWithEmailAndPassword(auth, email, pw);
}

export async function resetPw(email) {
  await load();
  await fb.sendPasswordResetEmail(auth, email);
}

export function currentUser() {
  const u = auth?.currentUser;
  return u ? { uid: u.uid, email: u.email || '' } : null;
}

function uid() {
  const u = auth?.currentUser;
  if (!u) throw Object.assign(new Error('Not signed in'), { code: 'signed-out' });
  return u.uid;
}

// Writes records. Resolves once Firebase has them (it waits quietly while offline).
export async function putRecords(list) {
  await load();
  const u = uid();
  for (let i = 0; i < list.length; i += 400) {
    const batch = fb.writeBatch(db);
    for (const r of list.slice(i, i + 400)) {
      batch.set(fb.doc(db, 'users', u, 'notes', r.id), { json: JSON.stringify(r), rev: r.rev, at: fb.serverTimestamp() });
    }
    await batch.commit();
  }
}

// Calls cb([{ rec, at }]) with every record changed after sinceMs (server time),
// once straight away (even if empty) and again whenever another device saves something.
export async function watchRecords(sinceMs, cb, onErr) {
  await load();
  const u = uid();
  unwatch();
  const q = fb.query(fb.collection(db, 'users', u, 'notes'), fb.where('at', '>', fb.Timestamp.fromMillis(sinceMs || 0)));
  unsub = fb.onSnapshot(
    q,
    (snap) => {
      const out = [];
      snap.docChanges().forEach((ch) => {
        if (ch.type === 'removed' || ch.doc.metadata.hasPendingWrites) return;
        const x = ch.doc.data();
        try {
          out.push({ rec: JSON.parse(x.json), at: x.at?.toMillis ? x.at.toMillis() : 0 });
        } catch (e) {
          /* skip a damaged doc */
        }
      });
      cb(out);
    },
    (e) => onErr && onErr(e)
  );
}

export function unwatch() {
  if (unsub) unsub();
  unsub = null;
}

export async function putImage(id, parts, mime) {
  await load();
  const u = uid();
  const batch = fb.writeBatch(db);
  parts.forEach((d, i) => batch.set(fb.doc(db, 'users', u, 'notesimg', `${id}_${i}`), { d, n: parts.length, mime }));
  await batch.commit();
}

export async function getImage(id, n) {
  await load();
  const u = uid();
  const parts = [];
  for (let i = 0; i < n; i++) {
    const s = await fb.getDoc(fb.doc(db, 'users', u, 'notesimg', `${id}_${i}`));
    if (!s.exists()) return null;
    parts.push(s.data().d);
  }
  return parts;
}

export async function deleteImage(id, n) {
  await load();
  const u = uid();
  const batch = fb.writeBatch(db);
  for (let i = 0; i < n; i++) batch.delete(fb.doc(db, 'users', u, 'notesimg', `${id}_${i}`));
  await batch.commit();
}
