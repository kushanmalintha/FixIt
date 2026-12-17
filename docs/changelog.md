# Changelog

Newest first.

## 2026-12-17 (ninth commit)

- Added the words to keep as written. New `shared/words.js`. `shared/ui.js` `createReview` gained `initialRejected` and `onReject` options. `worker/src/index.js` accepts an optional `keep` list and uses stronger instructions about names, brands and jargon. The extension (`background.js`, `content.js`, `popup.html`, `popup.js`, `options.html`, `options.js`) and the Android app (`index.html`, `app.js`, `sw.js`) gained the settings box, the names guard and learning. Copies re-synced.
- Updated `docs/spec.md`, `docs/architecture.md`, `docs/decisions.md`, `docs/status.md` and `README.md`.

## 2026-12-17 (eighth commit)

- Added the daily allowance display. `worker/src/index.js` returns `quota` from Groq's rate-limit headers. `shared/ui.js` gained `quotaNote`, `statusNotes`, `freshQuota` and `cleanQuota`. The extension's `background.js`, `content.js` and `popup.js` and the Android `app.js` show "About N of M fixes left today". Copies of `shared/ui.js` re-synced.
- Updated `docs/spec.md`, `docs/architecture.md`, `docs/decisions.md` and `docs/status.md`.

## 2026-12-17 (seventh commit)

- Wrote the README setup steps (tools, keys, shared secret, deploy, extension, Android app, updating) and a troubleshooting table.
- Updated `docs/status.md`.

## 2026-12-17 (sixth commit)

- Added `scripts/sync.js`, which copies the shared scripts and `panel.css` to the places that need their own copy, with a `--check` mode.
- Updated `docs/status.md`, `docs/decisions.md`, `docs/architecture.md` and `README.md`.

## 2026-12-17 (fifth commit)

- Added the Android web app in `worker/public/`: `index.html` (replaces the placeholder), `app.js`, `app.css`, `sw.js`, `manifest.json`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, a copy of `panel.css`, and a copy of the shared scripts in `worker/public/shared/`.
- Updated `docs/status.md`, `docs/decisions.md`, `docs/architecture.md`, `docs/spec.md` and `README.md`.

## 2026-12-17 (fourth commit)

- Added the Chrome and Edge extension in `extension/`: `manifest.json`, `background.js`, `content.js`, `panel.css`, `popup.html`, `popup.js`, `options.html`, `options.js`, and a copy of the shared files in `extension/shared/`.
- Added `shared/ui.js`: the review display, copy helper and error messages, used by the extension and, later, the Android app.
- Updated `docs/status.md`, `docs/decisions.md`, `docs/architecture.md`, `docs/spec.md` and `README.md`.

## 2026-12-17 (third commit)

- Added shared logic: `shared/chunk.js`, `shared/diff.js`, `shared/cache.js`.
- Updated `docs/status.md`, `docs/decisions.md` and `docs/architecture.md`.

## 2026-12-17 (second commit)

- Added the Worker proxy: `worker/src/index.js`, `worker/wrangler.toml`, placeholder `worker/public/index.html`.
- Added `GET /ping`, which checks the shared secret without using any AI quota. The apps' Test connection buttons will use it.
- Added a 500 `not_configured` error for a missing `APP_SECRET` or when no provider has a key.
- Added an "End-of-build guidance" section to `docs/status.md`.
- Updated `docs/spec.md`, `docs/decisions.md` and `README.md` to match.

## 2026-12-17

- Added project docs and README: `README.md`, `.gitignore`, `docs/README.md`, `docs/spec.md`, `docs/architecture.md`, `docs/decisions.md`, `docs/status.md`, `docs/changelog.md`. No application code.
