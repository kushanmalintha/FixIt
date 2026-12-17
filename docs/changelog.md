# Changelog

Newest first.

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
