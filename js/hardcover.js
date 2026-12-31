// Looks up series, release dates and covers on hardcover.app.
// Sign-in is Hardcover's browser flow (OAuth with PKCE); it only asks to read the public catalog.
// Docs: https://docs.hardcover.app/api/oauth/getting-started-spa/
import { hardcoverClientId } from './config.js';
import { todayISO } from './model.js';

const ISSUER = 'https://api.hardcover.app';
const API = ISSUER + '/v1/graphql';
const TOKEN = 'booktracker-hc';
const PENDING = 'booktracker-hc-pending';

const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); } catch { /* storage blocked */ } };

export const available = () => !!hardcoverClientId;
export const connected = () => available() && !!read(TOKEN);
const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');

const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));

export async function connect() {
  const verifier = random(), state = random();
  write(PENDING, { verifier, state });
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  location.assign('https://hardcover.app/oauth2/authorize?' + new URLSearchParams({
    response_type: 'code', client_id: hardcoverClientId, redirect_uri: redirectUri(), state,
    code_challenge: challenge, code_challenge_method: 'S256', scope: 'read:catalog',
  }));
}

// Call once at startup. Returns 'connected', 'denied', or null when this isn't a return from Hardcover.
export async function finishConnect() {
  const q = new URLSearchParams(location.search);
  if (!q.has('state') || !(q.has('code') || q.has('error'))) return null;
  const pending = read(PENDING);
  write(PENDING, null);
  history.replaceState(null, '', location.pathname);
  if (q.has('error') || !pending || q.get('state') !== pending.state || q.get('iss') !== ISSUER) return 'denied';
  try {
    await token({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri(), code_verifier: pending.verifier });
    return 'connected';
  } catch (e) { console.error(e); return 'denied'; }
}

async function token(params) {
  const res = await fetch(ISSUER + '/oauth2/token', { method: 'POST', body: new URLSearchParams({ client_id: hardcoverClientId, ...params }) });
  if (!res.ok) { const e = new Error('Hardcover sign-in failed: ' + res.status); e.status = res.status; throw e; }
  const t = await res.json();
  write(TOKEN, { access: t.access_token, refresh: t.refresh_token, exp: Date.now() + (t.expires_in || 3600) * 1000 });
}

export async function disconnect() {
  const t = read(TOKEN);
  write(TOKEN, null);
  if (t) await fetch(ISSUER + '/oauth2/revoke', { method: 'POST', body: new URLSearchParams({ token: t.access, token_type_hint: 'access_token', client_id: hardcoverClientId }) }).catch(() => {});
}

// Each refresh token works once, so overlapping calls must share a single refresh.
let refreshing = null;
async function accessToken() {
  const t = read(TOKEN);
  if (!t) throw new Error('Not connected to Hardcover');
  if (t.exp - 60000 > Date.now()) return t.access;
  refreshing ||= token({ grant_type: 'refresh_token', refresh_token: t.refresh })
    .catch((e) => { if (e.status === 400 || e.status === 401) write(TOKEN, null); throw e; })
    .finally(() => { refreshing = null; });
  await refreshing;
  return read(TOKEN).access;
}

async function gql(query, variables) {
  const res = await fetch(API, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await accessToken() },
    body: JSON.stringify({ query, variables }),
  });
  if (res.status === 401) write(TOKEN, null);
  if (!res.ok) throw new Error('Hardcover returned ' + res.status);
  const out = await res.json();
  if (out.errors) throw new Error(out.errors[0].message);
  return out.data;
}

const parsed = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
export const hits = (results) => ((parsed(results) || {}).hits || []).map((h) => h.document);

const SEARCH = 'query($q:String!,$t:String!){search(query:$q,query_type:$t,per_page:8,page:1){results}}';
export async function search(q) {
  const [s, b] = await Promise.all(['Series', 'Book'].map((t) => gql(SEARCH, { q, t })));
  return {
    series: hits(s.search.results).filter((d) => d.slug).map((d) => ({ slug: d.slug, name: d.name, author: d.author_name || '', count: d.primary_books_count || d.books_count || 0 })),
    books: hits(b.search.results).filter((d) => d.slug && !d.compilation).map((d) => ({ slug: d.slug, title: d.title, author: (d.author_names || [])[0] || '', year: d.release_year || null })),
  };
}

const cover = (img) => { const u = (parsed(img) || {}).url; return /^https:\/\//.test(u || '') ? u : ''; };

// Unknown date: a past year means it's out; otherwise treat it as not announced.
export function bookFrom(b, n, today = todayISO()) {
  const date = b.release_date || null;
  const thisYear = Number(today.slice(0, 4));
  return { n, title: b.title, date, tba: !date && !(b.release_year && b.release_year <= thisYear), cover: cover(b.cached_image) };
}

const BOOK = 'title release_date release_year cached_image';
export async function getSeries(slug) {
  const data = await gql(`query($slug:String!){series(where:{slug:{_eq:$slug}}){slug name author{name} book_series(
    order_by:{position:asc}, where:{compilation:{_eq:false},book:{canonical_id:{_is_null:true}}}){position book{${BOOK} is_partial_book users_count}}}}`, { slug });
  const s = data.series[0];
  if (!s) throw new Error('Series not found');
  return { slug: s.slug, name: s.name, author: s.author ? s.author.name : '', books: seriesBooks(s.book_series) };
}
// Main books only: whole-number positions, which leaves out novellas and collections.
// is_partial_book is often blank on unreleased books, so only an explicit true counts as partial.
// If two entries share a position, the one more readers have saved wins.
export function seriesBooks(rows, today) {
  const best = new Map();
  for (const { position: n, book } of rows) {
    if (!(n > 0) || !Number.isInteger(n) || !book || !book.title || book.is_partial_book === true) continue;
    const have = best.get(n);
    if (!have || (book.users_count || 0) > (have.users_count || 0)) best.set(n, book);
  }
  return [...best].sort((a, b) => a[0] - b[0]).map(([n, book]) => bookFrom(book, n, today));
}

export async function getBook(slug) {
  const data = await gql(`query($slug:String!){books(where:{slug:{_eq:$slug}},limit:1){${BOOK}}}`, { slug });
  if (!data.books[0]) throw new Error('Book not found');
  return bookFrom(data.books[0], 1);
}

const norm = (t) => t.toLowerCase().replace(/[^a-z]/g, '');
// Finds the catalog entry for a series that was typed in by hand. Author must match too.
export async function findSlug(name, author) {
  const data = await gql(SEARCH, { q: name, t: 'Series' });
  const last = norm(author.split(' ').pop() || '');
  const strip = (n) => norm(n.replace(/^the /i, ''));
  const hit = hits(data.search.results).find((d) => d.slug && last && norm(d.author_name || '').includes(last) && [strip(name), strip(name + ' saga'), strip(name + ' series')].includes(strip(d.name)));
  return hit ? hit.slug : null;
}
