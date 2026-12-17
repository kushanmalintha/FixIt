# Decisions

Newest first. Each entry says what was decided and why.

## 2026-12-17

| Decision | Reason |
| --- | --- |
| The app is named **FixIt** | Short, and easy to find in the Android Share menu |
| Groq is the primary provider | Free tier with no credit card, and fast responses |
| Gemini is the automatic backup | It has a separate free quota. Google's free tier may use inputs to improve its products, so the apps show a "backup used" note. |
| One Cloudflare Worker proxy holds all keys | Keeps keys off every device, and also serves the Android web app so there is one deployment |
| The model returns the whole corrected text, and the app computes the changes | Avoids wrong edit positions and uses fewer tokens than asking for a list of edits |
| Cap of 800 words per request, longer text split by paragraph | Fits free token limits |
| Default shortcut Alt+Shift+G | Rarely used by browsers or web apps |
| Android uses a PWA with the Share menu, not an extension | Chrome and Edge on Android cannot run extensions |
| Plain JavaScript, no framework and no build step | Small project, easy to read and change, extension loads straight from its folder |
| No automated tests are written | The owner tests the finished system by hand |
| No code change or commit without the owner's approval | Owner's working rule |
| Model chain lives in config (`MODEL_CHAIN`) | Model names and free limits change often |
