// Pure data rules: what counts as read, next, or upcoming, and how lists are sorted.
// Nothing here touches the page, storage or the network.

export const PALETTE = ['#DD7B6C', '#D6A24A', '#6FA8DC', '#8FB06A', '#C590C4', '#5FB0A8', '#E0915A', '#9AA5E8'];
export const UNTITLED = 'Title not announced';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function todayISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function fmtDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}
export function daysUntil(iso, today = todayISO()) {
  const n = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
  return n(iso) - n(today);
}
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// A book is out unless its date is unannounced (tba) or still ahead of today.
export function isOut(b, today = todayISO()) {
  if (b.date) return b.date <= today;
  return !b.tba;
}

export function view(s, today = todayISO()) {
  const done = [], reading = [], waiting = [], coming = [];
  for (const b of s.books) {
    if (b.status === 'read') done.push(b);
    else if (b.status === 'reading') reading.push(b);
    else if (isOut(b, today)) waiting.push(b);
    else coming.push(b);
  }
  const left = reading.length + waiting.length;
  return { s, done, reading, waiting, coming, left, finished: !left && !coming.length };
}

const bare = (n) => n.replace(/^(the|an?) /i, '');
const soonest = (v) => v.coming.reduce((m, b) => (b.date && b.date < m ? b.date : m), '9999');

// `views` arrive in the owner's priority order, and Array.sort is stable, so ties keep it.
export function sortViews(views, how) {
  const list = [...views];
  if (how === 'az') list.sort((a, b) => bare(a.s.name).localeCompare(bare(b.s.name)));
  if (how === 'recent') list.sort((a, b) => (b.s.touched || 0) - (a.s.touched || 0));
  if (how === 'soonest') list.sort((a, b) => soonest(a).localeCompare(soonest(b)));
  return list;
}

// Put `ids` in the given order at the top; anything not listed (finished series) keeps its order below.
export function reorder(series, ids) {
  const by = new Map(series.map((s) => [s.id, s]));
  return [...ids.map((id) => by.get(id)).filter(Boolean), ...series.filter((s) => !ids.includes(s.id))];
}

export function sortBooks(books) {
  return books.sort((a, b) => (parseFloat(a.n) || 0) - (parseFloat(b.n) || 0));
}

const norm = (t) => t.toLowerCase().replace(/^(the|an?) /, '').replace(/[^a-z0-9]/g, '');

// Fold catalog data into a series without undoing anything the owner typed or marked.
export function mergeRemote(s, remote) {
  let changed = false;
  const set = (o, k, v) => { if (o[k] !== v) { o[k] = v; changed = true; } };
  for (const r of remote) {
    const b = s.books.find((x) => parseFloat(x.n) === parseFloat(r.n)) || s.books.find((x) => norm(x.title) === norm(r.title));
    if (!b) {
      if ((s.removed || []).includes(String(r.n))) continue;
      s.books.push({ id: uid(), n: String(r.n), title: r.title, date: r.date || null, tba: !!r.tba, cover: r.cover || '', status: '' });
      changed = true;
      continue;
    }
    const own = b.edited || {};
    if (!own.title && b.title === UNTITLED && r.title) set(b, 'title', r.title);
    if (!own.cover && r.cover) set(b, 'cover', r.cover);
    if (!own.date && r.date) { set(b, 'date', r.date); set(b, 'tba', false); }
    // A date that was pulled goes back to "not announced", but a book already out never does.
    if (!own.date && !r.date && r.tba && b.date && !isOut(b)) { set(b, 'date', null); set(b, 'tba', true); }
  }
  if (changed) sortBooks(s.books);
  return changed;
}

export function makeSeries({ name, author, books, readCount = 0, readingNext = false, hc = null }, colorIndex = 0) {
  const s = {
    id: uid(), name, author, color: PALETTE[colorIndex % PALETTE.length], touched: Date.now(), hc,
    books: books.map((b, i) => ({
      id: uid(), n: String(b.n ?? i + 1), title: b.title, date: b.date || null, tba: !!b.tba, cover: b.cover || '',
      status: i < readCount ? 'read' : '',
    })),
  };
  const next = s.books[readCount];
  if (readingNext && next && isOut(next)) next.status = 'reading';
  return s;
}

// Checks a backup or cloud copy before it replaces anything.
export function cleanState(raw) {
  if (!raw || !Array.isArray(raw.series)) return null;
  const series = raw.series.filter((s) => s && s.name && Array.isArray(s.books)).map((s, i) => ({
    ...s, id: String(s.id || uid()), name: String(s.name), author: String(s.author || ''),
    color: /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : PALETTE[i % PALETTE.length], touched: Number(s.touched) || 0,
    books: s.books.filter((b) => b && b.title).map((b, j) => ({
      ...b, id: String(b.id || uid()), n: String(b.n ?? j + 1), title: String(b.title),
      date: /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : null, tba: !!b.tba,
      cover: /^https:\/\//.test(b.cover || '') ? b.cover : '', status: ['read', 'reading'].includes(b.status) ? b.status : '',
    })),
  }));
  return { series, sort: { read: 'mine', toread: 'mine', upcoming: 'mine', ...(raw.sort || {}) }, updated: Number(raw.updated) || 0 };
}

// What a brand-new device shows. updated: 0 means it can never overwrite a cloud copy.
export function starterState() {
  const mk = (name, author, color, titles, read, reading, coming = []) => ({
    id: norm(name), name, author, color, touched: 0, hc: null,
    books: [...titles, ...coming].map((title, i) => ({
      id: `${norm(name)}-${i + 1}`, n: String(i + 1), title, date: null, tba: i >= titles.length, cover: '',
      status: i < read ? 'read' : reading && i === read ? 'reading' : '',
    })),
  });
  return cleanState({
    updated: 0,
    series: [
      mk('Red Rising', 'Pierce Brown', PALETTE[0], ['Red Rising', 'Golden Son', 'Morning Star', 'Iron Gold', 'Dark Age', 'Light Bringer'], 4, true, ['Red God']),
      mk('Dungeon Crawler Carl', 'Matt Dinniman', PALETTE[1], ['Dungeon Crawler Carl', 'Carl’s Doomsday Scenario', 'The Dungeon Anarchist’s Cookbook', 'The Gate of the Feral Gods', 'The Butcher’s Masquerade', 'The Eye of the Bedlam Bride', 'This Inevitable Ruin', 'A Parade of Horribles'], 6, true, [UNTITLED, UNTITLED]),
      mk('Hierarchy', 'James Islington', PALETTE[2], ['The Will of the Many', 'The Strength of the Few'], 2, false, ['The Justice of One']),
      mk('Harry Potter', 'J. K. Rowling', PALETTE[4], ['Harry Potter and the Sorcerer’s Stone', 'Harry Potter and the Chamber of Secrets', 'Harry Potter and the Prisoner of Azkaban', 'Harry Potter and the Goblet of Fire', 'Harry Potter and the Order of the Phoenix', 'Harry Potter and the Half-Blood Prince', 'Harry Potter and the Deathly Hallows'], 7, false),
    ],
  });
}
