# FixIt documentation

This folder holds the project's working documents. Read `status.md` first.

| File | What it holds |
| --- | --- |
| [status.md](status.md) | What is done, what is next, what is waiting on the owner |
| [spec.md](spec.md) | The v1 specification |
| [architecture.md](architecture.md) | Components, request flow and provider order |
| [decisions.md](decisions.md) | Choices made and the reasons |
| [changelog.md](changelog.md) | Log of every change and commit |

## Working rules

- No code change or commit is made without the owner's approval first.
- No application tests are written. The owner tests the system at the end.
- API keys and the shared secret are never committed or pasted into chat. They are set in Cloudflare with `wrangler secret put`.
- After every change, `status.md` and `changelog.md` are updated.
