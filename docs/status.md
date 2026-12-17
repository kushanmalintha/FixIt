# Status

Last updated: 2026-12-17

## Done

- Specification v1 written and reviewed ([spec.md](spec.md)).
- Decisions confirmed: name FixIt, 800-word cap, Alt+Shift+G, Gemini backup included.
- Repository created, GitHub linked, write access confirmed.
- Project docs and README added (first commit).

## Next

1. Worker proxy: `worker/src/index.js` and `wrangler.toml`.
2. Shared logic: `shared/diff.js`, `shared/chunk.js`, `shared/cache.js`.
3. Chrome and Edge extension.
4. Android web app, served from the Worker.
5. README setup steps and troubleshooting.

Each step is proposed to the owner and approved before any code is written or committed.

## Waiting on the owner

- [ ] Groq API key created, and the daily request limit for `openai/gpt-oss-120b` noted from the limits page
- [ ] Gemini API key created, and the exact name of a current Flash model sent
- [ ] Cloudflare account created
- [ ] Node.js (LTS), Git and Wrangler installed, and `wrangler login` done
- [ ] Repo cloned locally
- [ ] Shared secret generated and stored safely (never pasted into chat)

## Notes

- Keys and the shared secret are never committed or shared in chat. They are set in Cloudflare with `wrangler secret put`.
- Groq's free limits reportedly dropped to 100 requests per model per day on 14 December 2026. Confirm on the owner's own limits page.
