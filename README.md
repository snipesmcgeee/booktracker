# Book Tracker

Tracks book series: what's read, what's next, and when unreleased books come out.
Runs on GitHub Pages with no build step.

## Files

- `js/model.js`: the rules for read, next and upcoming, plus sorting. No page or network code.
- `js/app.js`: screens, sheets and drag to reorder
- `js/store.js`: saves on the device and to Firebase
- `js/hardcover.js`: series search, order, release dates and covers from Hardcover
- `js/covers.js`: finds missing covers on Open Library
- `js/config.js`: Firebase config and Hardcover client ID (both public by design)
- `firestore.rules`: paste into Firebase > Firestore > Rules

## How it behaves

- The order of `series` in the saved data is the priority order.
- A book moves from Upcoming to To Read by itself on its release date.
- Update checks never change anything typed in by hand.
- A device that has never synced takes the cloud copy, so it can't overwrite your list.

## Tests

`node test.mjs`
