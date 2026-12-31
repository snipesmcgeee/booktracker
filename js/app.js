import * as store from './store.js';
import * as hc from './hardcover.js';
import * as covers from './covers.js';
import { firebaseConfig } from './config.js';
import { view, sortViews, reorder, sortBooks, mergeRemote, makeSeries, fmtDate, daysUntil, uid, UNTITLED } from './model.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (d) => `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const I = {
  plus: icon('M10 4v12M4 10h12'), check: icon('M4 10.5l4 4 8-9'), close: icon('M5 5l10 10M15 5L5 15'), up: icon('M5 12l5-5 5 5'), down: icon('M5 8l5 5 5-5'),
  grip: icon('M4 6h12M4 10h12M4 14h12'), dots: icon('M4 10h.01M10 10h.01M16 10h.01'), sliders: icon('M3 6h8M15 6h2M3 14h2M9 14h8M13 4v4M7 12v4'),
};
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

let S = store.load();
let tab = 'toread';
let ordering = false;
const open = new Set();
let sheet = null; // { type, ... } for the open dialog

const byId = (id) => S.series.find((s) => s.id === id);
function commit() { if (!store.save()) toast('This device is blocking storage, so changes may not be kept.'); render(); }

let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3500);
}

/* ---------- main screens ---------- */

function coverHTML(b, s, kind, small) {
  const url = b.cover || covers.cached(b.title, s.author);
  if (!url && b.title !== UNTITLED) covers.want(b.title, s.author, renderSoon);
  return `<span class="cover ${kind} ${small ? 'small' : ''} ${url ? 'has' : ''}">${url ? `<img src="${esc(url)}" alt="" loading="lazy">` : ''}<i>${esc(b.n)}</i></span>`;
}
let soon;
function renderSoon() { clearTimeout(soon); soon = setTimeout(() => { if (!dragging) render(); }, 300); }

const whenText = (b) => (b.date ? fmtDate(b.date) : 'No date announced');
const spines = (v) => `<div class="spines" role="img" aria-label="${v.done.length} read, ${v.reading.length} being read, ${v.waiting.length} to read, ${v.coming.length} not out yet">${v.s.books.map((b) => `<span class="${b.status || (v.coming.includes(b) ? 'coming' : '')}"></span>`).join('')}</div>`;
const headHTML = (v, label) => `<div class="s-head"><h2>${esc(v.s.name)}</h2>${label ? `<b>${label}</b>` : ''}<button class="round plain" data-act="edit" data-s="${esc(v.s.id)}" aria-label="Edit ${esc(v.s.name)}">${I.dots}</button></div><div class="muted">${esc(v.s.author)}</div>`;
const attrs = (v, b) => `data-s="${esc(v.s.id)}" data-b="${esc(b.id)}"`;

function toReadHTML(v) {
  const now = v.reading.map((b) => `<div class="row">${coverHTML(b, v.s, 'solid')}<div class="txt"><div class="lab now">Reading now</div><div class="ttl">${esc(b.title)}</div></div>
    <button class="round line" data-act="finish" ${attrs(v, b)} aria-label="Mark ${esc(b.title)} as read">${I.check}</button></div>`).join('');
  const n = v.waiting[0];
  const next = n ? `<div class="row">${coverHTML(n, v.s, v.reading.length ? '' : 'solid')}<div class="txt"><div class="lab">Next up</div><div class="ttl">${esc(n.title)}</div></div>
    ${v.reading.length ? '' : `<button class="pill" data-act="start" ${attrs(v, n)} aria-label="Start reading ${esc(n.title)}">Start</button>`}</div>` : '';
  const rest = v.waiting.slice(1), key = 't-' + v.s.id, isOpen = open.has(key);
  const more = rest.length ? `<button class="more" data-act="toggle" data-k="${esc(key)}" aria-expanded="${isOpen}">${isOpen ? 'Hide the rest' : `Show ${rest.length} more`}</button>
    ${isOpen ? rest.map((b) => `<div class="row">${coverHTML(b, v.s, '', true)}<div class="txt ttl">${esc(b.title)}</div></div>`).join('') : ''}` : '';
  const c = v.coming[0];
  const then = c ? `<div class="then">Then book ${esc(c.n)}: ${c.date ? 'out ' + fmtDate(c.date) : 'no date announced'}</div>` : '';
  return `<section style="--c:${v.s.color}">${headHTML(v, `${v.left} left`)}${spines(v)}${now}${next}${more}${then}</section>`;
}

function readHTML(v) {
  const key = 'r-' + v.s.id, isOpen = open.has(key), out = v.done.length + v.left;
  const label = v.left ? `${v.done.length} of ${out}` : v.coming.length ? 'Caught up' : 'Finished';
  return `<section style="--c:${v.s.color}">${headHTML(v, label)}${spines(v)}
    <button class="more" data-act="toggle" data-k="${esc(key)}" aria-expanded="${isOpen}">${isOpen ? 'Hide books' : `Show ${plural(v.done.length, 'book')}`}</button>
    ${isOpen ? v.done.map((b) => `<div class="row">${coverHTML(b, v.s, 'solid', true)}<div class="txt ttl">${esc(b.title)}</div><button class="more" style="margin:0" data-act="undo" ${attrs(v, b)} aria-label="Move ${esc(b.title)} back to To Read">Undo</button></div>`).join('') : ''}</section>`;
}

function upcomingHTML(v) {
  return `<section style="--c:${v.s.color}">${headHTML(v, '')}${v.coming.map((b) => {
    const d = b.date ? daysUntil(b.date) : null;
    return `<div class="row">${coverHTML(b, v.s, 'dash')}<div class="txt"><div class="ttl">${esc(b.title)}</div><div class="muted">${whenText(b)}</div></div>
      ${d === null ? '' : `<div class="count"><strong>${d}</strong><span>${d === 1 ? 'day' : 'days'}</span></div>`}</div>`;
  }).join('')}</section>`;
}

const status = (v) => (v.reading.length ? `Reading book ${v.reading[0].n}` : v.waiting.length ? `Next is book ${v.waiting[0].n}` : `Waiting for book ${v.coming[0].n}`);
function orderHTML(views) {
  const list = views.filter((v) => !v.finished);
  return `<ol class="order" id="order">${list.map((v, i) => `<li data-id="${esc(v.s.id)}"><span class="grip" aria-hidden="true">${I.grip}</span><span class="rank">${i + 1}</span>
    <div class="txt"><div class="nm">${esc(v.s.name)}</div><small>${esc(status(v))}</small></div>
    <button class="round plain" data-act="up" ${i ? '' : 'disabled'} aria-label="Move ${esc(v.s.name)} up">${I.up}</button>
    <button class="round plain" data-act="down" ${i < list.length - 1 ? '' : 'disabled'} aria-label="Move ${esc(v.s.name)} down">${I.down}</button></li>`).join('')}</ol>
    <p class="note">This order is used on all three tabs. Finished series are left out.</p>`;
}

function noticeHTML() {
  const st = store.getStatus();
  if (st === 'signedout') return '<div class="notice"><span>Sign in to save your list to your account.</span><button class="link" data-act="signin">Sign in</button></div>';
  if (st === 'error') return '<div class="notice"><span>Cloud saving failed. Your changes are safe on this device.</span><button class="link" data-act="settings">Details</button></div>';
  return '';
}

function render() {
  const all = S.series.map((s) => view(s));
  const sets = {
    read: all.filter((v) => v.done.length), toread: all.filter((v) => v.left), upcoming: all.filter((v) => v.coming.length),
  };
  const count = { read: sets.read.reduce((n, v) => n + v.done.length, 0), toread: sets.toread.reduce((n, v) => n + v.left, 0), upcoming: sets.upcoming.reduce((n, v) => n + v.coming.length, 0) };
  const nowN = sets.toread.reduce((n, v) => n + v.reading.length, 0);
  const dated = sets.upcoming.reduce((n, v) => n + v.coming.filter((b) => b.date).length, 0);
  const sub = {
    read: `${plural(count.read, 'book')} in ${sets.read.length} series`,
    toread: `${plural(count.toread, 'book')}${nowN ? `, reading ${nowN} now` : ''}`,
    upcoming: dated ? `${dated} with dates, ${count.upcoming - dated} without` : `${plural(count.upcoming, 'book')}, no dates announced yet`,
  };
  const title = { read: 'Read', toread: 'To Read', upcoming: 'Upcoming' };

  $('head').innerHTML = ordering
    ? '<div><h1>My order</h1><div class="sub">Drag, or use the arrows</div></div><button class="pill main" data-act="order-done">Done</button>'
    : `<div><h1>${title[tab]}</h1><div class="sub">${sub[tab]}</div></div><div class="head-btns"><button class="round" data-act="settings" aria-label="Settings">${I.sliders}</button><button class="round" data-act="add" aria-label="Add a book or series">${I.plus}</button></div>`;
  $('tabs').innerHTML = ['read', 'toread', 'upcoming'].map((t) => `<button data-act="tab" data-t="${t}" ${t === tab && !ordering ? 'aria-current="page"' : ''}>${title[t]} <span>${count[t]}</span></button>`).join('');

  if (ordering) { $('main').innerHTML = orderHTML(all); return; }
  const how = S.sort[tab] || 'mine';
  const sorts = [['mine', 'My order'], ['az', 'A to Z'], tab === 'upcoming' ? ['soonest', 'Soonest'] : ['recent', 'Recent']];
  const bar = `<div class="sortbar"><div role="group" aria-label="Sort">${sorts.map(([k, l]) => `<button class="pill ${k === how ? 'on' : ''}" data-act="sort" data-k="${k}" aria-pressed="${k === how}">${l}</button>`).join('')}</div>${how === 'mine' ? '<button class="link" data-act="order">Edit order</button>' : ''}</div>`;
  const draw = { read: readHTML, toread: toReadHTML, upcoming: upcomingHTML }[tab];
  const none = { read: 'Books you finish will show up here.', toread: 'Nothing left to read. Add a series to get going.', upcoming: 'No unreleased books in your series.' }[tab];
  $('main').innerHTML = noticeHTML() + (sets[tab].length ? bar + sortViews(sets[tab], how).map(draw).join('') : `<div class="empty"><p>${none}</p><button class="pill main" data-act="add">Add a series</button></div>`);
}

/* ---------- drag to reorder ---------- */

let dragging = false;
function readOrder() { return [...$('order').children].map((li) => li.dataset.id); }
$('main').addEventListener('pointerdown', (e) => {
  const grip = e.target.closest('.grip');
  if (!grip || dragging) return;
  e.preventDefault();
  const li = grip.closest('li'), ol = li.parentElement;
  dragging = true;
  li.classList.add('drag');
  let y = e.clientY;
  // Only the neighbour moves in the page: moving the row under the finger would end the touch on iPhone.
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    const h = li.offsetHeight, prev = li.previousElementSibling, next = li.nextElementSibling;
    if (next && ev.clientY - y > h * 0.6) { ol.insertBefore(next, li); y += h; } else if (prev && y - ev.clientY > h * 0.6) { ol.insertBefore(prev, li.nextSibling); y -= h; } else return;
    [...ol.children].forEach((x, i) => { x.querySelector('.rank').textContent = i + 1; });
  };
  const end = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    ['pointermove', 'pointerup', 'pointercancel'].forEach((t) => window.removeEventListener(t, t === 'pointermove' ? move : end));
    dragging = false;
    S.series = reorder(S.series, readOrder());
    commit();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
});

/* ---------- sheets ---------- */

const shell = (title, body) => `<div class="sh-head"><h2>${esc(title)}</h2><button class="round plain" data-act="close" aria-label="Close">${I.close}</button></div><div class="sh-body">${body}</div>`;
function show(next) {
  sheet = next;
  $('sheet').innerHTML = SHEETS[next.type](next);
  if (!$('sheet').open) $('sheet').showModal();
}
function closeSheet() { sheet = null; if ($('sheet').open) $('sheet').close(); }
$('sheet').addEventListener('close', () => { sheet = null; });
$('sheet').addEventListener('click', (e) => { if (e.target === $('sheet')) closeSheet(); });

const options = (list, picked) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(picked) ? 'selected' : ''}>${esc(l)}</option>`).join('');

const SHEETS = {
  add: (o) => shell('Add a book or series', `
    ${hc.connected() ? `<form data-form="search"><label>Search by series, title or author<input name="q" type="search" value="${esc(o.q || '')}" enterkeyhint="search" autocomplete="off"></label></form>`
    : hc.available() ? '<p class="muted">Connect Hardcover to search for a series and fill in its order, covers and release dates.</p><button class="pill main" data-act="hc-connect">Connect Hardcover</button>' : ''}
    ${o.busy ? '<p class="muted">Searching…</p>' : ''}${o.error ? `<p class="danger">${esc(o.error)}</p>` : ''}
    ${o.results ? resultsHTML(o.results) : ''}
    <button class="link" data-act="manual">Type it in yourself</button>`),

  confirm: (o) => {
    const out = o.found.books.filter((b) => !b.tba && !(b.date && daysUntil(b.date) > 0)).length;
    return shell(o.found.name, `<p class="muted">${esc(o.found.author)} · ${plural(o.found.books.length, 'book')}${out < o.found.books.length ? `, ${o.found.books.length - out} not out yet` : ''}</p>
      <form data-form="confirm"><label>How far are you?<select name="read">${options([[0, 'Not started'], ...o.found.books.slice(0, out).map((b, i) => [i + 1, `Finished ${b.n}: ${b.title}`])], 0)}</select></label>
      <label class="check"><input type="checkbox" name="reading">I’m reading the next one now</label><button class="pill main">Add to my list</button></form>
      <ol class="list">${o.found.books.map((b) => `<li><button type="button" disabled style="opacity:1"><span class="txt"><span class="nm">${esc(b.n)}. ${esc(b.title)}</span><br><small>${b.date ? fmtDate(b.date) : b.tba ? 'No date announced' : 'Out'}</small></span></button></li>`).join('')}</ol>`);
  },

  manual: () => shell('Type in a series', `<form data-form="manual">
    <label>Series name<input name="name" required autocomplete="off"></label>
    <label>Author<input name="author" autocomplete="off"></label>
    <label>Book titles, one per line, in order<textarea name="titles" placeholder="For a standalone, leave this empty"></textarea></label>
    <label>How many have you finished?<input name="read" type="number" min="0" inputmode="numeric" value="0"></label>
    <label class="check"><input type="checkbox" name="reading">I’m reading the next one now</label>
    <button class="pill main">Add to my list</button></form>
    <p class="muted">Book not out yet? Add it here, then open the series and set its release date.</p>`),

  series: ({ id }) => {
    const s = byId(id);
    const st = { read: 'Read', reading: 'Reading now' };
    return shell(s.name, `<form data-form="series"><label>Series name<input name="name" value="${esc(s.name)}" required></label><label>Author<input name="author" value="${esc(s.author)}"></label><button class="pill">Save name</button></form>
      <h3>Books</h3><ol class="list" style="margin-top:8px">${s.books.map((b) => `<li><button data-act="book" data-s="${esc(s.id)}" data-b="${esc(b.id)}"><span class="txt"><span class="nm">${esc(b.n)}. ${esc(b.title)}</span><br><small>${st[b.status] || (b.date ? fmtDate(b.date) : b.tba ? 'No date announced' : 'To read')}</small></span>Edit</button></li>`).join('')}</ol>
      <div class="btns"><button class="pill" data-act="book-new" data-s="${esc(s.id)}">Add a book</button>${hc.connected() ? `<button class="pill" data-act="refresh-one" data-s="${esc(s.id)}">Check for updates</button>` : ''}</div>
      <button class="link danger" data-act="series-remove" data-s="${esc(s.id)}">Remove this series</button>`);
  },

  book: ({ sid, bid }) => {
    const s = byId(sid), b = s.books.find((x) => x.id === bid) || { n: String(Math.floor(Math.max(0, ...s.books.map((x) => parseFloat(x.n) || 0))) + 1), title: '', date: null, tba: false, cover: '', status: '' };
    return shell(bid ? 'Edit book' : 'Add a book', `<form data-form="book"><div class="two"><label>Number<input name="n" value="${esc(b.n)}" inputmode="decimal" required></label><label>Title<input name="title" value="${esc(b.title)}" required></label></div>
      <label>Status<select name="status">${options([['', 'To read'], ['reading', 'Reading now'], ['read', 'Read']], b.status)}</select></label>
      <label>Release date<input name="date" type="date" value="${esc(b.date || '')}"></label>
      <label class="check"><input type="checkbox" name="tba" ${b.tba ? 'checked' : ''}>Not out yet, no date announced</label>
      <label>Cover image link<input name="cover" type="url" value="${esc(b.cover)}" placeholder="https://" pattern="https://.*"></label>
      <div class="btns"><button class="pill main">Save</button><button type="button" class="pill" data-act="edit" data-s="${esc(sid)}">Cancel</button></div></form>
      ${bid ? `<button class="link danger" data-act="book-remove" data-s="${esc(sid)}" data-b="${esc(bid)}">Remove this book</button>` : ''}`);
  },

  sure: (o) => shell(o.title, `<p>${esc(o.text)}</p><div class="btns"><button class="pill main" data-act="sure-yes">${esc(o.yes)}</button><button class="pill" data-act="close">Cancel</button></div>`),

  settings: () => {
    const u = store.user(), st = store.getStatus();
    const line = {
      off: 'Cloud saving isn’t set up yet. Your list is saved on this device only, so export a backup now and then.',
      loading: 'Connecting…', signedout: 'You’re not signed in. Your list is saved on this device only.',
      saving: 'Saving…', saved: 'Saved to your account.', offline: 'You’re offline. Changes are kept here and will upload when you reconnect.',
      error: 'Cloud saving failed. Changes are kept on this device. If this keeps happening, check the Firestore rules.',
    }[st];
    return shell('Settings', `<div><h3>Saving</h3><p class="muted">${line}${u ? `<br>Signed in as ${esc(u.email || u.displayName || 'you')}.` : ''}</p>
      ${firebaseConfig ? (u ? '<button class="link" data-act="signout">Sign out</button>' : '<button class="pill main" style="margin-top:10px" data-act="signin">Sign in with Google</button>') : ''}</div>
      <div><h3>Book search</h3><p class="muted">${!hc.available() ? 'Hardcover isn’t set up yet, so series are typed in by hand.' : hc.connected() ? 'Connected to Hardcover. Release dates and new books are checked once a day.' : 'Connect Hardcover to search for series and keep release dates current.'}</p>
      ${!hc.available() ? '' : hc.connected() ? '<div class="btns"><button class="link" data-act="refresh-all">Check for updates now</button><button class="link" data-act="hc-off">Disconnect</button></div>' : '<button class="pill main" style="margin-top:10px" data-act="hc-connect">Connect Hardcover</button>'}</div>
      <div><h3>Backup</h3><div class="btns" style="margin-top:10px"><button class="pill" data-act="export">Export</button><button class="pill" data-act="import">Restore from a file</button></div><input type="file" id="file" accept=".json,application/json" hidden></div>
      <p class="muted">Covers from Open Library${hc.available() ? ' and <a href="https://hardcover.app" target="_blank" rel="noopener">Hardcover</a>' : ''}.</p>`);
  },
};

function resultsHTML(r) {
  if (!r.series.length && !r.books.length) return '<p class="muted">No matches. Try the series name or the author.</p>';
  const have = new Set(S.series.map((s) => s.hc).filter(Boolean));
  const row = (act, slug, nm, small, extra = '') => `<li><button data-act="${act}" data-slug="${esc(slug)}" ${extra} ${have.has(slug) ? 'disabled' : ''}><span class="txt"><span class="nm">${esc(nm)}</span><br><small>${small}</small></span>${have.has(slug) ? 'Added' : 'Add'}</button></li>`;
  return `${r.series.length ? `<div><h3>Series</h3><ul class="list" style="margin-top:8px">${r.series.map((d) => row('pick-series', d.slug, d.name, `${esc(d.author)} · ${plural(d.count, 'book')}`)).join('')}</ul></div>` : ''}
    ${r.books.length ? `<div><h3>Single books</h3><ul class="list" style="margin-top:8px">${r.books.map((d) => row('pick-book', d.slug, d.title, `${esc(d.author)}${d.year ? ` · ${d.year}` : ''}`, `data-title="${esc(d.title)}" data-author="${esc(d.author)}"`)).join('')}</ul></div>` : ''}`;
}

/* ---------- actions ---------- */

function setStatus(d, value) {
  const s = byId(d.s), b = s.books.find((x) => x.id === d.b);
  b.status = value;
  s.touched = Date.now();
  commit();
}
const failed = (e) => { console.error(e); return navigator.onLine ? 'Hardcover didn’t respond. Try again in a minute.' : 'You’re offline, so search isn’t available.'; };
function nudge(li, by) {
  const ids = readOrder(), i = ids.indexOf(li.dataset.id);
  [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
  S.series = reorder(S.series, ids);
  commit();
  const btn = document.querySelector(`[data-id="${CSS.escape(li.dataset.id)}"] [data-act="${by < 0 ? 'up' : 'down'}"]`);
  if (btn && !btn.disabled) btn.focus();
}
async function pick(load) {
  const from = sheet;
  show({ type: 'add', q: from.q, results: from.results, busy: true });
  try { const found = await load(); if (sheet) show({ type: 'confirm', found }); } catch (e) { if (sheet) show({ ...from, busy: false, error: failed(e) }); }
}

const ACTS = {
  tab: (d) => { tab = d.t; ordering = false; render(); $('main').scrollTop = 0; },
  sort: (d) => { S.sort[tab] = d.k; commit(); },
  order: () => { ordering = true; render(); $('main').scrollTop = 0; },
  'order-done': () => { ordering = false; render(); },
  up: (d, el) => nudge(el.closest('li'), -1),
  down: (d, el) => nudge(el.closest('li'), 1),
  toggle: (d) => { open.has(d.k) ? open.delete(d.k) : open.add(d.k); render(); },
  finish: (d) => { setStatus(d, 'read'); toast('Moved to Read'); },
  start: (d) => setStatus(d, 'reading'),
  undo: (d) => { setStatus(d, ''); toast('Moved back to To Read'); },

  close: closeSheet,
  add: () => { show({ type: hc.available() ? 'add' : 'manual' }); },
  manual: () => show({ type: 'manual' }),
  settings: () => show({ type: 'settings' }),
  edit: (d) => show({ type: 'series', id: d.s }),
  book: (d) => show({ type: 'book', sid: d.s, bid: d.b }),
  'book-new': (d) => show({ type: 'book', sid: d.s }),
  'book-remove': (d) => {
    const s = byId(d.s), b = s.books.find((x) => x.id === d.b);
    show({ type: 'sure', title: 'Remove this book?', text: `“${b.title}” will be taken off your list.`, yes: 'Remove', run: () => {
      s.books = s.books.filter((x) => x !== b);
      s.removed = [...(s.removed || []), b.n]; // so an update check doesn't add it back
      if (!s.books.length) S.series = S.series.filter((x) => x !== s);
      commit(); closeSheet();
    } });
  },
  'series-remove': (d) => {
    const s = byId(d.s);
    show({ type: 'sure', title: 'Remove this series?', text: `${s.name} and everything you’ve marked in it will be deleted.`, yes: 'Remove', run: () => { S.series = S.series.filter((x) => x !== s); commit(); closeSheet(); } });
  },
  'sure-yes': () => sheet.run(),

  'pick-series': (d) => pick(() => hc.getSeries(d.slug)),
  'pick-book': (d) => pick(async () => ({ name: d.title, author: d.author, single: true, books: [await hc.getBook(d.slug)] })),
  'hc-connect': () => hc.connect().catch(() => toast('Couldn’t open Hardcover')),
  'hc-off': async () => { await hc.disconnect(); show({ type: 'settings' }); },
  'refresh-all': async () => { closeSheet(); toast('Checking for updates…'); toast(updateText(await refresh(S.series))); },
  'refresh-one': async (d) => { toast('Checking for updates…'); toast(updateText(await refresh([byId(d.s)]))); if (sheet && sheet.type === 'series') show(sheet); },

  signin: async () => { try { await store.signIn(); } catch (e) { console.error(e); if (!/popup-closed|cancelled/.test(e.code || '')) toast(e.code === 'auth/unauthorized-domain' ? 'Add snipesmcgeee.github.io to Firebase’s authorized domains.' : 'Sign-in didn’t work. Try again.'); } },
  signout: async () => { await store.signOut(); show({ type: 'settings' }); },
  export: () => store.exportFile(),
  import: () => $('file').click(),
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el && !el.disabled) ACTS[el.dataset.act](el.dataset, el);
});

const FORMS = {
  search: async (f) => {
    const q = f.get('q').trim();
    if (!q) return;
    show({ type: 'add', q, busy: true });
    const mine = sheet;
    let next;
    try { next = { type: 'add', q, results: await hc.search(q) }; } catch (e) { next = { type: 'add', q, error: failed(e) }; }
    if (sheet === mine) show(next);
  },
  confirm: (f) => { const { found } = sheet; addSeries({ ...found, hc: found.single ? null : found.slug, readCount: Number(f.get('read')), readingNext: !!f.get('reading') }); },
  manual: (f) => {
    const name = f.get('name').trim();
    const titles = f.get('titles').split('\n').map((t) => t.trim()).filter(Boolean);
    addSeries({ name, author: f.get('author').trim(), books: (titles.length ? titles : [name]).map((title) => ({ title })), readCount: Number(f.get('read')) || 0, readingNext: !!f.get('reading') });
  },
  series: (f) => { const s = byId(sheet.id); s.name = f.get('name').trim() || s.name; s.author = f.get('author').trim(); commit(); show(sheet); toast('Saved'); },
  book: (f) => {
    const s = byId(sheet.sid);
    let b = s.books.find((x) => x.id === sheet.bid);
    const v = { n: f.get('n').trim(), title: f.get('title').trim(), status: f.get('status'), date: f.get('date') || null, cover: f.get('cover').trim() };
    v.tba = !v.date && !!f.get('tba');
    if (!b) { b = { id: uid() }; s.books.push(b); }
    // Remember what was typed by hand, so an update check leaves it alone.
    b.edited = { ...(b.edited || {}) };
    if (b.title !== v.title) b.edited.title = true;
    if ((b.date || null) !== v.date || !!b.tba !== v.tba) b.edited.date = true;
    if ((b.cover || '') !== v.cover) b.edited.cover = !!v.cover;
    if ((b.status || '') !== v.status) s.touched = Date.now();
    Object.assign(b, v);
    sortBooks(s.books);
    commit();
    show({ type: 'series', id: s.id });
  },
};
function addSeries(data) {
  S.series.push(makeSeries(data, S.series.length));
  commit(); closeSheet();
  toast(`${data.name} added at the end of My order`);
}
document.addEventListener('submit', (e) => {
  const kind = e.target.dataset.form;
  if (!kind) return;
  e.preventDefault();
  FORMS[kind](new FormData(e.target));
});

document.addEventListener('change', async (e) => {
  if (e.target.id !== 'file' || !e.target.files[0]) return;
  const text = await e.target.files[0].text();
  let n;
  try { n = JSON.parse(text).series.length; } catch { toast('That isn’t a Book Tracker backup.'); return; }
  show({ type: 'sure', title: 'Restore this backup?', text: `It has ${n} series and will replace your current list.`, yes: 'Restore', run: () => {
    try { S = store.importText(text); render(); toast('Backup restored'); } catch { toast('That isn’t a Book Tracker backup.'); }
    closeSheet();
  } });
});

// A cover that won't load falls back to the numbered block.
document.addEventListener('error', (e) => { if (e.target.matches && e.target.matches('.cover img')) { e.target.parentElement.classList.remove('has'); e.target.remove(); } }, true);

/* ---------- catalog updates ---------- */

const updateText = (r) => (r.failed ? 'Couldn’t check every series. Try again later.' : r.changed ? `Updated ${r.changed} series` : 'Everything is up to date');
async function refresh(list) {
  const out = { changed: 0, failed: 0 };
  for (const { id } of list) {
    try {
      const s = byId(id);
      if (!s || !hc.connected()) { if (s) out.failed++; continue; }
      if (s.books.length < 2 && !s.hc) continue; // standalone
      const slug = s.hc || await hc.findSlug(s.name, s.author);
      if (!slug) continue;
      const remote = await hc.getSeries(slug);
      const now = byId(id); // the list may have been replaced by a cloud copy meanwhile
      if (!now) continue;
      const linked = now.hc !== slug;
      now.hc = slug;
      if (mergeRemote(now, remote.books)) out.changed++; else if (linked) store.save();
    } catch (e) { console.error(e); out.failed++; }
  }
  if (out.changed) commit();
  return out;
}
const CHECKED = 'booktracker-checked';
async function dailyRefresh() {
  if (!hc.connected()) return;
  const day = new Date().toDateString();
  try { if (localStorage.getItem(CHECKED) === day) return; } catch { return; }
  const r = await refresh(S.series);
  if (!r.failed) localStorage.setItem(CHECKED, day);
  if (r.changed) toast(updateText(r));
}

/* ---------- start ---------- */

let started = false;
const startChecks = () => { if (!started) { started = true; dailyRefresh(); } };

render();
hc.finishConnect().then((r) => {
  if (r === 'connected') toast('Hardcover connected');
  if (r === 'denied') toast('Hardcover wasn’t connected');
  // Wait for the cloud copy first, so updates aren't applied to an old list.
  if (!firebaseConfig) startChecks();
  store.initCloud({
    onRemote: (next) => { S = next; if (!dragging) render(); },
    onStatus: (st) => {
      if (!dragging) render();
      if (sheet && sheet.type === 'settings') show(sheet);
      if (['saved', 'signedout'].includes(st)) startChecks();
    },
  });
});
// Countdown days should be right when the app is reopened the next morning.
document.addEventListener('visibilitychange', () => { if (!document.hidden && !dragging) render(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
