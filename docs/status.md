# Status

Last updated: 2026-12-17

## Done

- Specification v1 written and reviewed ([spec.md](spec.md)).
- Decisions confirmed: name FixIt, 800-word cap, Alt+Shift+G, Gemini backup included.
- Repository created, GitHub linked, write access confirmed.
- Project docs and README added.
- Worker proxy written: `worker/src/index.js`, `worker/wrangler.toml`, placeholder `worker/public/index.html`. Checked with a mocked run only (no real API calls, since no keys are available to the builder).
- Shared logic written: `shared/chunk.js`, `shared/diff.js`, `shared/cache.js`. Checked with temporary scripts (not committed): chunks always rejoin to the original, the diff reconstructs both texts for any mix of accepted and rejected changes, and the cache keeps 50 entries.

- Chrome and Edge extension written in `extension/` (manifest, background, content script, panel styles, toolbar popup, settings page), with a copy of `shared/`. Added `shared/ui.js` (review display, copy, error messages), which the extension and the Android app both use. Checked with temporary mocked scripts (not committed): the background logic, the page panel in a simulated page, and frame picking. It has not been run in a real browser yet.
- Android web app written in `worker/public/`: `index.html`, `app.js`, `app.css`, `sw.js`, `manifest.json`, three icons, a copy of `extension/panel.css`, and a copy of `shared/` in `worker/public/shared/`. Checked with temporary mocked scripts (not committed): first launch and settings, fixing, review and copy, Share button, saved results, long text in chunks, every error message, no-mistakes message, shared-text pickup, connection test, paste, and the service worker's share handling and offline caching. It has not been run on a real phone yet.
- Sync script `scripts/sync.js` written. `node scripts/sync.js` copies `shared/*.js` into `extension/shared/` and `worker/public/shared/`, and `extension/panel.css` into `worker/public/panel.css`. `node scripts/sync.js --check` only reports copies that differ. Checked by hand: it detects drift and a missing file, and repairs both.

- README setup steps and troubleshooting written: tools, keys, secret, deploy, extension and Android install, updating, and a table of messages and fixes. Commands were written from the code and Cloudflare's documented behavior, and have not been run against a real account.

- Daily allowance display added: the Worker passes Groq's daily request allowance (`quota`) in the `/fix` reply, and the extension panel, popup and Android app show "About N of M fixes left today". Checked with temporary mocked scripts (not committed): header passthrough and edge cases, wording and warning level, the 24-hour rule, saved results, Gemini answering, long text, and the Android app. The extension panel's display was checked only by reading the code and a syntax check.

- Words to keep as written added: new `shared/words.js`, the `keep` list in the Worker (with stronger "leave names and jargon alone" instructions), a settings box in the extension and the Android app, the names guard, and learning. Checked with temporary mocked scripts (not committed): list parsing and matching, the names guard (sentence starts, list items, capital-only fixes, multi-word entries), learning, the Worker's cleaning and prompt, the extension background (keep sent, cache key, learn message), the page panel on both the one-click and review paths, the popup, the settings pages and the Android app.

## Next

1. End-of-build guidance with the owner (see below). All code steps are done.

Rule for edits: change only the originals (`shared/` and `extension/panel.css`), then run `node scripts/sync.js` before committing.

Each step is proposed to the owner and approved before any code is written or committed.

## Waiting on the owner

All of these are needed only for deploying and testing. None blocks writing the code.

- [ ] Groq API key created, and the daily request limit for `openai/gpt-oss-120b` noted from the limits page
- [ ] Gemini API key created, and the exact name of a current Flash model noted (check first that AI Studio works in the owner's region)
- [ ] Cloudflare account created
- [ ] Node.js (LTS), Git and Wrangler installed, and `wrangler login` done
- [ ] Repo cloned locally
- [ ] Shared secret generated and stored safely (never pasted into chat)

## End-of-build guidance

When the application is finished, walk the owner through these steps in order, with exact commands:

1. Confirm the checklist above is complete. Check the Gemini region question first, and drop Gemini from `MODEL_CHAIN` if it is not available.
2. Pull the latest code, then `cd worker`.
3. Edit `wrangler.toml` and replace `REPLACE_WITH_GEMINI_FLASH_MODEL` with the exact Gemini model name from AI Studio.
4. `wrangler deploy`. Note the `https://fixit.<account>.workers.dev` address it prints.
5. Set the secrets, one at a time. Each command asks for the value in the terminal, so nothing is pasted into chat: `wrangler secret put APP_SECRET`, `wrangler secret put GROQ_API_KEY`, `wrangler secret put GEMINI_API_KEY`.
6. Check the proxy: `GET /ping` with the secret should return `{"ok":true}`, then one `POST /fix` with a short sentence containing a mistake.
7. Laptop: open `chrome://extensions` or `edge://extensions`, turn on Developer mode, choose Load unpacked, pick the `extension` folder. The settings page opens on its own after install: enter the Worker URL and secret, choose Save and accept the permission prompt, then choose Test connection.
8. Android: open the Worker URL in Chrome, choose Install app, enter the secret once, then try Share from another app.
9. Run through the acceptance tests in [spec.md](spec.md) together. Note any failures here and fix them.

## Notes

- Keys and the shared secret are never committed or shared in chat. They are set in Cloudflare with `wrangler secret put`.
- Groq's free limits reportedly dropped to 100 requests per model per day on 14 December 2026. Confirm on the owner's own limits page.
- Unverified assumptions to watch during testing: the Groq header names for the daily allowance (`x-ratelimit-limit-requests` and `x-ratelimit-remaining-requests`; if the line never appears after a fix, check them with `curl -i` against Groq), Groq accepting `reasoning_effort: "low"` for gpt-oss models (the Worker retries without it on a 400), and Gemini's OpenAI-style endpoint path.
- Extension things to watch during testing, because they could only be simulated here:
  - The first time the shortcut or menu is used on a page inside an iframe from another site, injection may be refused. The menu click falls back to the clicked frame.
  - Replacing text in rich-text editors uses typing-style insertion. Editors drawn on a canvas (such as Google Docs) cannot be changed this way, so use Copy there.
  - Alt+Shift+G may clash with another extension's shortcut. It can be changed on the browser's shortcuts page.
  - After Save or Test connection in settings, the browser shows a permission prompt for the proxy address. This is expected.
  - If the extension is reloaded while a page is open, reload that page before using FixIt on it.
- Words to keep, things to watch during testing:
  - Whether the AI follows the stronger instructions, and how often the names guard holds back a real typo (a capitalized misspelling in the middle of a sentence is kept as written).
  - Names at the start of a sentence can still be changed. Add them to the list, or keep them twice in a review.
  - The Worker must be redeployed (`wrangler deploy`) for the list and the new instructions to take effect.
- Android things to watch during testing, because they could only be simulated here:
  - FixIt appears in the Share menu only after the app is installed (Chrome menu, Install app). Some apps do not offer Share for selected text.
  - The Paste button needs the browser's clipboard permission. If it is refused, press and hold in the text box and choose Paste.
  - After a new version is deployed, the app updates on the next open after a reload, because pages and scripts are fetched from the network first.
  - If the app was installed before the Worker was deployed with the final files, remove it and install it again.
