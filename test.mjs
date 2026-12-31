// Quick checks of the data rules. Run with: node test.mjs
import assert from 'node:assert/strict';
globalThis.window = { addEventListener() {} };
globalThis.document = { addEventListener() {} };
const m = await import('./js/model.js');
const { pickCopy } = await import('./js/store.js');
const { seriesBooks, hits } = await import('./js/hardcover.js');
const T = '2026-12-30';

const start = m.starterState();
const v = Object.fromEntries(start.series.map((s) => [s.name, m.view(s, T)]));
assert.equal(v['Red Rising'].reading[0].title, 'Dark Age');
assert.equal(v['Red Rising'].waiting[0].title, 'Light Bringer');
assert.equal(v['Red Rising'].coming[0].title, 'Red God');
assert.equal(v['Dungeon Crawler Carl'].left, 2);
assert.equal(v.Hierarchy.left, 0);
assert.ok(v['Harry Potter'].finished);

// Dates: upcoming until the day, then out.
const b = { date: '2027-01-19' };
assert.equal(m.isOut(b, '2027-01-18'), false);
assert.equal(m.isOut(b, '2027-01-19'), true);
assert.equal(m.daysUntil('2027-01-19', T), 20);

// Reordering keeps finished series, at the end.
assert.deepEqual(m.reorder(start.series, ['hierarchy', 'redrising', 'dungeoncrawlercarl']).map((s) => s.id), ['hierarchy', 'redrising', 'dungeoncrawlercarl', 'harrypotter']);

// Catalog updates fill gaps, add new books, and leave hand edits and progress alone.
const rr = structuredClone(start.series[0]);
rr.books[4].edited = { cover: true }; rr.books[4].cover = 'https://mine/x.jpg';
const row = (position, title, extra = {}) => ({ position, book: { title, release_date: null, release_year: null, cached_image: null, ...extra } });
const remote = seriesBooks([row(0.5, 'Prequel'), row(5, 'Dark Age', { release_date: '2019-07-30', cached_image: { url: 'https://hc/5.jpg' } }), row(7, 'Red God', { release_date: '2027-08-03' }), row(8, 'Eighth')], T);
assert.deepEqual(remote.map((r) => r.n), [5, 7, 8]);
assert.ok(m.mergeRemote(rr, remote));
assert.equal(rr.books[4].cover, 'https://mine/x.jpg');
assert.equal(rr.books[4].status, 'reading');
assert.equal(rr.books[6].date, '2027-08-03');
assert.equal(rr.books[7].tba, true);
assert.equal(m.mergeRemote(rr, remote), false);
rr.books[6].edited = { date: true }; rr.books[6].date = '2027-09-01';
m.mergeRemote(rr, remote);
assert.equal(rr.books[6].date, '2027-09-01');

// Unreleased books often have a blank partial flag: keep them. Real partials and less-read duplicates go.
assert.deepEqual(seriesBooks([row(3, 'Three', { is_partial_book: null, release_date: '2027-05-01' }), row(1, 'Part of One', { is_partial_book: true, users_count: 9 }), row(1, 'One', { is_partial_book: false, users_count: 5 }), row(1, 'One again', { users_count: 1 })], T).map((r) => r.title), ['One', 'Three']);

// Adding part-way through a series.
const s = m.makeSeries({ name: 'X', author: 'Y', books: [{ title: 'a' }, { title: 'b' }, { title: 'c', tba: true }], readCount: 1, readingNext: true });
assert.deepEqual(s.books.map((x) => x.status), ['read', 'reading', '']);

// Which copy wins.
assert.equal(pickCopy({ updated: 99 }, { updated: 5 }, false), 'remote');
assert.equal(pickCopy({ updated: 99 }, { updated: 5 }, true), 'local');
assert.equal(pickCopy({ updated: 5 }, { updated: 99 }, true), 'remote');
assert.equal(pickCopy({ updated: 0 }, null, false), 'local');

assert.equal(m.cleanState({ nope: 1 }), null);
assert.equal(hits('{"hits":[{"document":{"slug":"a"}}]}')[0].slug, 'a');
console.log('All checks passed');
