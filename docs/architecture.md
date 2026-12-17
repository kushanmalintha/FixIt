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
| Android app | PWA with service worker and Web Share Target | Receives shared text, review screen, Copy button |
| Shared logic | Plain JavaScript | Word-level diff, paragraph splitting, last-50 result cache |

No framework, no bundler, no database.

## Shared logic

Three plain scripts in `shared/`. Each attaches itself to a global `FixIt` object, so the same file works as a web page script, an extension content script and a service worker import (`importScripts`).

| File | Namespace | Main functions |
| --- | --- | --- |
| `chunk.js` | `FixIt.chunk` | `splitIntoChunks(text)` splits at paragraph ends, then sentence ends, then words, and joining the chunks always gives the original text back. `edges(chunk)` separates leading and trailing whitespace so it can be restored after the fix. `checkInput(text)` returns `"empty"`, `"too_short"` or `null`. `isShortText(text)` is true for one or two sentences, which get the one-click fix. |
| `diff.js` | `FixIt.diff` | `diffText(original, corrected)` returns segments, each `equal` or a `change` with an id, the removed words and the added words. `applyChoices(segments, accepted)` builds the final text from the accepted change ids. |
| `cache.js` | `FixIt.cache` | `createCache(storage)` with `get`, `set`, `size` and `clear`, keeping the last 50 results. Storage adapters: `chromeStorageAdapter()` for the extension and `localStorageAdapter()` for the web app. |

An extension can only load files inside its own folder, so `shared/` is copied into `extension/shared/` and `worker/public/shared/` when those apps are built. A sync script keeps the copies identical to the originals.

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
