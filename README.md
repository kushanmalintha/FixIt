# FixIt

FixIt corrects grammar, spelling and punctuation in selected text. It runs on Chrome and Edge (laptop) and on Android, and it is free to run: it uses the Groq API, with Gemini as a backup, through a small private proxy.

## How it works

- **Chrome and Edge extension:** select text, press Alt+Shift+G (or right-click, then "Fix grammar"), and the selection is fixed in place.
- **Android web app:** select text in any app, tap Share, choose FixIt, review the changes and copy the result.
- **Proxy (Cloudflare Worker):** holds the API keys, calls Groq first and falls back to Gemini when Groq's free limits run out. It also serves the Android web app.

## Status

Planning is done and the specification is in [docs/spec.md](docs/spec.md). The Worker proxy, the Chrome and Edge extension and the Android web app are written. The sync script is done. Setup steps and troubleshooting are next. See [docs/status.md](docs/status.md) for what is done and what is next.

## Setup

Setup steps will be added here. For now, [docs/status.md](docs/status.md) lists the deployment steps.

## Working on the code

The extension and the Android app each need their own copy of the shared scripts and `panel.css`. Edit only the originals (`shared/*.js` and `extension/panel.css`), then run this from the repo root before committing:

```
node scripts/sync.js
```

`node scripts/sync.js --check` only reports copies that are out of date.

## Documentation

All project documentation lives in [docs/](docs/README.md).
