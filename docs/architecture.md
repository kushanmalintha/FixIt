# Architecture

Both apps send selected text to one Cloudflare Worker proxy. The proxy is the only part that knows the API keys.

```
Chrome / Edge extension ─┐
                         ├── POST /fix + x-app-secret ──► Cloudflare Worker proxy ──► Groq (primary)
Android web app (PWA) ───┘                                  (holds keys and secret)  └─► Gemini (backup)
        ▲                                                          │
        └──────────────── GET /  (Worker serves the app) ──────────┘
```

## Components

| Component | Technology | Responsibility |
| --- | --- | --- |
| Proxy | Cloudflare Worker, JavaScript, deployed with Wrangler | Checks the secret and text size, builds the prompt, tries providers in order, serves the Android web app |
| Extension | Manifest V3, plain JavaScript, HTML, CSS | Menu, shortcut, replaces text in place, review panel, settings page |
| Android app | PWA with service worker and Web Share Target | Receives shared text, review screen, Copy and Share buttons |
| Shared logic | Plain JavaScript | Word-level diff, paragraph splitting, last-50 result cache |

No framework, no bundler, no database.

## Keeping copies in step

The extension and the Android app can each load files only from their own folder, so the shared scripts and `panel.css` exist as copies. The originals are `shared/*.js` and `extension/panel.css`. Never edit a copy.

| Command | What it does |
| --- | --- |
| `node scripts/sync.js` | Copies the originals over `extension/shared/`, `worker/public/shared/` and `worker/public/panel.css` |
| `node scripts/sync.js --check` | Changes nothing. Lists copies that differ and exits with 1 if any do |

Run the sync after editing any original and before committing.

## Shared logic

Plain scripts in `shared/`. Each attaches itself to a global `FixIt` object, so the same file works as a web page script, an extension content script and a service worker import (`importScripts`).

| File | Namespace | Main functions |
| --- | --- | --- |
| `chunk.js` | `FixIt.chunk` | `splitIntoChunks(text)` splits at paragraph ends, then sentence ends, then words, and joining the chunks always gives the original text back. `edges(chunk)` separates leading and trailing whitespace so it can be restored after the fix. `checkInput(text)` returns `"empty"`, `"too_short"` or `null`. `isShortText(text)` is true for one or two sentences, which get the one-click fix. |
| `diff.js` | `FixIt.diff` | `diffText(original, corrected)` returns segments, each `equal` or a `change` with an id, the removed words and the added words. `applyChoices(segments, accepted)` builds the final text from the accepted change ids. |
| `cache.js` | `FixIt.cache` | `createCache(storage)` with `get`, `set`, `size` and `clear`, keeping the last 50 results. Storage adapters: `chromeStorageAdapter()` for the extension and `localStorageAdapter()` for the web app. |
| `ui.js` | `FixIt.ui` | `createReview(segments)` builds the list of changes where a click keeps the original words, with `getText()` and `setAll(true)`. `copyText(text)` copies to the clipboard. `statusNotes({usedBackup, quota})` gives the small lines under a result (backup used, daily allowance left), `quotaNote`, `freshQuota` and `cleanQuota` support it. `errorInfo(code)` gives the message and whether to offer Retry or Open settings. Text is always inserted as plain text, never as HTML. Styles are in `extension/panel.css`. |

| `words.js` | `FixIt.words` | The words to keep as written. `parseList(text)` and `formatList(list)` convert the settings box. `relevant(text, list)` picks the entries that appear in the text (whole words, ignoring case). `signature(entries)` is part of the cache key. `protectedIds(segments, keep)` returns the ids of changes that touch a listed word or rewrite a capitalized word in the middle of a sentence. `singleWord(removed)` and `noteRejection(state, word)` implement learning. |

An extension can only load files inside its own folder, so `shared/` is copied into `extension/shared/` and `worker/public/shared/` when those apps are built. A sync script keeps the copies identical to the originals.

## Extension

| File | Role |
| --- | --- |
| `manifest.json` | Manifest V3. Permissions: context menus, active tab, scripting, storage. Optional access to the proxy address, requested when settings are saved. Command `fix-selection` on Alt+Shift+G. |
| `background.js` | Service worker. Adds the right-click item, listens for the shortcut, injects the content script on demand, and does the work of a fix: validates, splits into chunks, asks the proxy, uses the cache, rejoins chunks with their original whitespace. Also answers the settings page's connection test. |
| `content.js` | Reads the selection (text field, editable area, plain page text, or password field, which is refused). Shows the panel in a closed shadow root. Replaces text with typing-style insertion so Ctrl+Z works, and offers Undo for 8 seconds. |
| `panel.css` | Styles for the panel, popup and settings page, with a dark mode. |
| `popup.html`, `popup.js` | Toolbar button: paste box, review of changes, Copy. |
| `options.html`, `options.js` | Settings: proxy address and secret, Save and Test connection, shortcut display, clear saved results, privacy note. |
| `shared/` | Copy of the shared scripts, since an extension can only load files from its own folder. |

How a fix starts: the menu click or shortcut makes the background script inject the content script into the page, ask each frame whether it holds a selection, and start the fix in the one that does (preferring the focused frame). If nothing is selected, a short hint panel appears. On pages the browser protects, the toolbar icon shows a red "!" for a few seconds.

## Android web app

All files are in `worker/public/` and are served by the Worker's static-assets binding.

| File | Role |
| --- | --- |
| `index.html` | Two screens in one page: the main screen (text box, Fix grammar, Paste, Clear, result) and settings (shared secret, Test connection, clear saved results, privacy note). The address `#settings` shows the settings screen. |
| `app.js` | Stores the secret in `localStorage`, runs a fix (check, chunk, cache, `POST /fix`, rejoin), shows the review, Copy and Share, picks up shared text, and registers the service worker. The proxy address is the page's own address. |
| `app.css`, `panel.css` | Layout for phones, and the shared panel and review styles (copy of `extension/panel.css`). |
| `sw.js` | Receives the Share menu's POST at `/share-target`, keeps the text in the `fixit-share` cache and redirects to `/?shared=1`. Caches the app files and serves them network first, with the cache as fallback when offline. Never touches `/fix` or `/ping`. |
| `manifest.json` | Name, colors, icons, standalone display, and the `share_target` entry that puts FixIt in the Share menu. |
| `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` | App icons. |
| `shared/` | Copy of the shared scripts (`chunk`, `diff`, `cache`, `ui`). |

Share flow: Android Share menu, then `POST /share-target`, then the service worker stores the text and redirects to `/?shared=1`, then `app.js` reads and removes the stored text, fills the box and cleans the address. The user taps Fix grammar.

## Words to keep

The list lives on each device: in `chrome.storage.local` (`words`, plus `wordHits` for learning) in the extension, and in `localStorage` (`fixit_words`, `fixit_word_hits`) in the Android app. For each part of the text, only the entries found in it are sent to the Worker as `keep`. The Worker cleans the list again, caps it at 200 entries of 60 characters and appends it to the system prompt as a JSON array described as data. The cache key is the text plus the signature of the entries sent, so a changed list never reuses an old result.

After a reply, the page, popup or app compares the original and fixed text, asks `FixIt.words.protectedIds` which changes to hold back, and starts those as rejected in the review (`createReview` options `initialRejected` and `onReject`). The extension content script and popup report an `onReject` to the background script (message `learn`), which counts it and may extend the list.

## Daily allowance display

Groq answers every request with the headers `x-ratelimit-limit-requests` and `x-ratelimit-remaining-requests`, its daily request allowance for the model that answered. The Worker copies both into a `quota` field of the `/fix` reply, only when Groq answered. The extension's background script and the Android app keep the last number (with a timestamp, trusted for 24 hours) in their own storage and pass it to `FixIt.ui.statusNotes`. The saved results never include the number, since it changes with every request. No counter, database or extra Cloudflare service is used.

## Request flow

1. The user selects text and triggers FixIt (shortcut, menu, or Share on Android).
2. The app checks the text: at least 3 words, split into chunks under 800 words if longer.
3. The app checks its on-device cache of the last 50 results. A hit skips the network.
4. The app sends `POST /fix` with the text and the `x-app-secret` header.
5. The proxy checks the secret and text size, then builds the grammar-fix prompt.
6. The proxy calls the first provider in the chain. On a 429, a 5xx or an 8-second timeout it moves to the next one.
7. The proxy returns the corrected text and the provider and model used.
8. The app compares the original and corrected text word by word and shows the changes. Short text is replaced at once with Undo. Longer text opens the review panel.

## Provider chain

| Order | Provider | Model |
| --- | --- | --- |
| 1 | Groq | `openai/gpt-oss-120b` |
| 2 | Groq | `openai/gpt-oss-20b` |
| 3 | Groq | `qwen/qwen3.8-27b` |
| 4 | Gemini | Flash model, set in config |

The chain is stored in the `MODEL_CHAIN` variable, because model names change often.

## Secrets and configuration

Stored as Cloudflare Worker secrets and variables only: `APP_SECRET`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `MODEL_CHAIN`. Nothing secret is committed to this repository.
