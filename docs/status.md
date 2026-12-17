# Status

Last updated: 2026-12-17

## Done

- Specification v1 written and reviewed ([spec.md](spec.md)).
- Decisions confirmed: name FixIt, 800-word cap, Alt+Shift+G, Gemini backup included.
- Repository created, GitHub linked, write access confirmed.
- Project docs and README added.
- Worker proxy written: `worker/src/index.js`, `worker/wrangler.toml`, placeholder `worker/public/index.html`. Checked with a mocked run only (no real API calls, since no keys are available to the builder).
- Shared logic written: `shared/chunk.js`, `shared/diff.js`, `shared/cache.js`. Checked with temporary scripts (not committed): chunks always rejoin to the original, the diff reconstructs both texts for any mix of accepted and rejected changes, and the cache keeps 50 entries.

## Next

1. Chrome and Edge extension. Includes copying `shared/` into the extension folder, since an extension can only load files inside its own folder.
2. Android web app, served from the Worker (replaces the placeholder `worker/public/index.html`). Includes copying `shared/` into `worker/public/shared/`.
3. A small sync script so the copies of `shared/` never drift from the originals.
4. README setup steps and troubleshooting.
5. End-of-build guidance with the owner (see below).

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
7. Laptop: open `chrome://extensions` or `edge://extensions`, turn on Developer mode, choose Load unpacked, pick the `extension` folder, then enter the Worker URL and secret in the extension's settings.
8. Android: open the Worker URL in Chrome, choose Install app, enter the secret once, then try Share from another app.
9. Run through the acceptance tests in [spec.md](spec.md) together. Note any failures here and fix them.

## Notes

- Keys and the shared secret are never committed or shared in chat. They are set in Cloudflare with `wrangler secret put`.
- Groq's free limits reportedly dropped to 100 requests per model per day on 14 December 2026. Confirm on the owner's own limits page.
- Unverified assumptions to watch during testing: Groq accepting `reasoning_effort: "low"` for gpt-oss models (the Worker retries without it on a 400), and Gemini's OpenAI-style endpoint path.
