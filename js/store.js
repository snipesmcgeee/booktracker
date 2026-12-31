// Saves the list on this device, and to Firebase once it's configured and you're signed in.
import { firebaseConfig } from './config.js';
import { cleanState, starterState } from './model.js';

const KEY = 'booktracker-v1';
const SYNCED = 'booktracker-synced-uid';
const ASIDE = 'booktracker-before-signin';
const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';

let state = null;
let fb = null;
let stopWatching = null;
let timer = null;
let status = firebaseConfig ? 'loading' : 'off'; // off | loading | signedout | saving | saved | offline | error
let hooks = { onRemote() {}, onStatus() {} };

const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
};
function setStatus(s) { status = s; hooks.onStatus(s); }
const writeLocal = () => ls.set(KEY, JSON.stringify(state));

export function load() {
  let raw = null;
  try { raw = JSON.parse(ls.get(KEY)); } catch { /* unreadable copy: start fresh */ }
  state = cleanState(raw) || starterState();
  return state;
}
export const get = () => state;
export const getStatus = () => status;
export const user = () => fb && fb.user;

export function save() {
  state.updated = Date.now();
  const kept = writeLocal();
  if (fb && fb.user) {
    setStatus('saving');
    clearTimeout(timer);
    timer = setTimeout(push, 800);
  }
  return kept;
}

async function push() {
  if (!fb || !fb.user) return;
  clearTimeout(timer); timer = null;
  const sent = state.updated;
  if (!navigator.onLine) setStatus('offline');
  try {
    // JSON round trip drops undefined values, which Firestore rejects.
    await fb.fs.setDoc(fb.fs.doc(fb.db, 'users', fb.user.uid), JSON.parse(JSON.stringify(state)));
    if (state.updated === sent) setStatus('saved');
  } catch (e) { console.error('Cloud save failed', e); setStatus('error'); }
}

function adopt(remote) {
  state = remote;
  writeLocal();
  hooks.onRemote(state);
}

// Decides between this device's copy and the cloud's. A device that has never synced
// with this account always takes the cloud copy, so sample data can't replace a real list.
export function pickCopy(local, remote, hasSynced) {
  if (!remote) return 'local';
  if (!hasSynced) return 'remote';
  if (remote.updated > local.updated) return 'remote';
  return remote.updated < local.updated ? 'local' : 'same';
}

function watch(u) {
  const ref = fb.fs.doc(fb.db, 'users', u.uid);
  stopWatching = fb.fs.onSnapshot(ref, (snap) => {
    if (snap.metadata.hasPendingWrites) return;
    const hasSynced = ls.get(SYNCED) === u.uid;
    // Not found in an offline cache is not the same as not existing.
    if (!snap.exists() && snap.metadata.fromCache) return;
    const remote = snap.exists() ? cleanState(snap.data()) : null;
    if (snap.exists() && !remote) { setStatus('error'); return; } // unreadable: never overwrite it
    const pick = pickCopy(state, remote, hasSynced);
    if (pick === 'remote') {
      if (!hasSynced && state.updated) ls.set(ASIDE, JSON.stringify(state));
      adopt(remote);
    }
    ls.set(SYNCED, u.uid);
    if (pick === 'local') { if (!state.updated) state.updated = Date.now(); writeLocal(); push(); } else if (!timer) setStatus('saved');
  }, (e) => { console.error('Cloud read failed', e); setStatus('error'); });
}

export async function initCloud(h) {
  hooks = { ...hooks, ...h };
  if (!firebaseConfig || fb) return;
  try {
    const [{ initializeApp }, auth, fs] = await Promise.all(['app', 'auth', 'firestore'].map((m) => import(`${FB}firebase-${m}.js`)));
    const app = initializeApp(firebaseConfig);
    fb = { authMod: auth, auth: auth.getAuth(app), fs, db: fs.getFirestore(app), user: null };
    auth.onAuthStateChanged(fb.auth, (u) => {
      fb.user = u;
      if (stopWatching) { stopWatching(); stopWatching = null; }
      if (!u) { setStatus('signedout'); return; }
      setStatus('loading');
      watch(u);
    });
  } catch (e) {
    console.error('Firebase did not load', e);
    setStatus('offline');
    window.addEventListener('online', () => initCloud(h), { once: true });
  }
}
window.addEventListener('online', () => { if (status === 'offline' || status === 'error') push(); });
// Don't lose the last edit if the app is closed straight away.
document.addEventListener('visibilitychange', () => { if (document.hidden && timer) push(); });

export async function signIn() {
  if (!fb) throw new Error('Cloud saving did not load. Check your connection and reopen the app.');
  await fb.authMod.signInWithPopup(fb.auth, new fb.authMod.GoogleAuthProvider());
}
export async function signOut() { if (fb) { if (timer) await push(); await fb.authMod.signOut(fb.auth); } }

export function exportFile() {
  const blob = new Blob([JSON.stringify({ app: 'booktracker', ...state }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `booktracker-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export function importText(text) {
  const data = JSON.parse(text);
  const next = data.app === 'booktracker' ? cleanState(data) : null;
  if (!next) throw new Error('not a backup');
  state = next;
  save();
  return state;
}
