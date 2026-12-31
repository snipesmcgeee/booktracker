// Finds covers on Open Library for books that don't have one yet.
// Results stay on this device; one lookup at a time, a little over a second apart.
const KEY = 'booktracker-covers';
const RETRY = 14 * 864e5;

let cache = {};
try { cache = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* start empty */ }
const queue = new Map();
let running = false;

const keyOf = (title, author) => (title + '|' + author).toLowerCase();
export function cached(title, author) { const c = cache[keyOf(title, author)]; return c ? c.url : ''; }

export function want(title, author, onFound) {
  const k = keyOf(title, author), c = cache[k];
  if (queue.has(k) || (c && (c.url || Date.now() - c.at < RETRY))) return;
  queue.set(k, { title, author, onFound });
  if (!running) run();
}

async function run() {
  running = true;
  while (queue.size) {
    const [k, job] = queue.entries().next().value;
    try {
      const q = new URLSearchParams({ title: job.title.replace(/’/g, "'"), author: job.author, fields: 'cover_i', limit: '5' });
      const res = await fetch('https://openlibrary.org/search.json?' + q);
      if (!res.ok) throw new Error(String(res.status));
      const hit = (await res.json()).docs.find((d) => d.cover_i > 0);
      cache[k] = { url: hit ? `https://covers.openlibrary.org/b/id/${hit.cover_i}-M.jpg` : '', at: Date.now() };
      try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* fine, look it up again next time */ }
      if (hit) job.onFound();
    } catch (e) {
      // Offline or refused: stop for now and try again next time the app opens.
      console.warn('Cover lookup stopped', e);
      break;
    }
    queue.delete(k);
    await new Promise((r) => setTimeout(r, 1200));
  }
  queue.clear();
  running = false;
}
