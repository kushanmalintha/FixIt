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
| Chain entries are skipped when their key secret is missing or the model is still a `REPLACE_WITH` placeholder | Lets the Worker run Groq-only, and lets the Gemini model name be filled in at deploy time without a code change |
| Added `GET /ping` | The apps' Test connection buttons can check the secret without spending any AI quota |
| Groq gpt-oss models are called with `reasoning_effort: "low"`, and retried without it on a 400 | Faster replies and fewer free-tier tokens used. The option is unverified, so the retry stops it from breaking the chain. |
| A 429 is returned only when every provider failed with 429, otherwise 502 | The "daily limit reached" message should only appear when it is true |
| Shared files are plain scripts that attach to a `FixIt` global, not ES modules | One file works unchanged as a web page script, an extension content script and a service worker import, with no build step |
| Chunks always rejoin to the original text exactly, and leading and trailing whitespace is restored per chunk after the model replies | The model may trim or change edge whitespace, and long text must come back with its original paragraph breaks |
| The diff splits text into words, whitespace and single punctuation marks, and merges two changes separated only by spaces | Per-word accept or reject stays precise, and "has a" to "have an" reads as one change |
| Above 6 million comparison cells the diff shows the middle as one change | Protects phones from slow or memory-heavy comparisons on heavily rewritten text |
| The cache compares the exact original text and keeps the 50 most recently used results | Simple and safe. A storage error never breaks a fix. |
| The cache stores both the original and corrected text on the device | Needed to match repeat requests. Users can clear it in settings. |
| The extension injects its content script only when the user starts a fix, using the active-tab permission | No "read all websites" permission, so installing is less alarming and nothing runs on pages the user did not ask about |
| The proxy address is an optional permission, requested when the user saves settings | The extension can only reach the one address the user entered |
| All network calls to the proxy are made by the background script, not the page | Page security rules (CORS) cannot block them, and the secret never enters the page |
| The probe step picks the frame that holds the selection, preferring the focused one | Works for selections inside iframes and rich editors, and only one panel opens |
| The page panel lives in a closed shadow root with a constructed style sheet | Page styles cannot break it, and a page's content security policy cannot block its styling |
| Undo uses the browser's own undo while the page has not been edited since, with a direct fallback for fields | Keeps Ctrl+Z working and avoids undoing the wrong thing after the user types |
| Password fields are never read | Privacy |
| A new shared file `shared/ui.js` holds the review display, copy and error messages | The extension panel, the popup and the Android app need identical behavior, so it is written once |
| No icons in v1 for the extension | The browser shows a default letter icon. Icons can be added as polish. |
| Words to keep are protected in three layers: model instructions, the user's list, and a guard applied after the reply | A prompt alone cannot be trusted, so the guard switches changes back even if the AI ignores the instruction |
| Only list entries that appear in the text are sent to the proxy | Smaller prompts, and the whole list is never sent to the AI providers |
| A capitalized word in the middle of a sentence is treated as a name, but not at the start of a sentence, line or list item | Names are the most common false fix. At a sentence start a capital proves nothing, so the list covers those. |
| A fix that only changes capital letters is never held back | "the Store" to "the store" is a real fix and not a name change |
| The list matches whole words and ignores case | "fixit" protects "FixIt" and "FIXIT", but not "fixits" |
| Learning: the second time a user keeps the same original word in a review, it is added to the list | Needs no extra tap. The word can be removed in settings. Only single words are counted, and only review rejections, since Undo does not say which word was wrong. |
| The list is stored per device and not synced | No account or storage on the Worker in v1. Syncing is a v2 idea. |
| The cache key includes the entries that applied | Changing the list never reuses a result made with other words |
| The daily allowance is read from Groq's response headers and passed to the apps, not counted by the Worker | No database or extra Cloudflare service, and the number is Groq's own. It is for the model that answered, so it understates the total, and nothing is shown when Gemini answers. Header names are from Groq's documentation and unverified until the first real request. |
| The last known allowance is kept for 24 hours, and not stored with saved results | Fixes answered from saved results use no allowance, so the last number still holds. Groq's daily reset makes older numbers misleading. |
| The Worker forwards `quota` only for Groq | Another provider's rate-limit headers would mean something different |
| One plain Node script, `scripts/sync.js`, keeps the copies in step, and the originals are the only files edited | An extension and a Worker's static files can only load files from their own folders, and there is no build step. A script with a `--check` mode makes drift easy to catch. |
| The Android app repeats the fix steps from `extension/background.js` in `worker/public/app.js` | The two run in different places (page versus extension background) with different storage and error paths. Keep them in step when changing either. |
| The Share target uses POST, and the service worker hands the shared text to the page through the Cache API | A POST cannot be read by a static page. The service worker catches it, stores the text, and redirects to `/?shared=1`. Nothing is sent to the proxy until the user taps Fix. |
| Shared text is not fixed automatically | Spends no quota until the user chooses, and lets the user edit first |
| The web app manifest is named `manifest.json` | Served as a plain static file by the Worker, with no special content type needed |
| Android shows the review screen for text of any length, with a Copy fixed text button | There is nothing to replace in the other app, so one-click replace does not apply |
| A Share button appears in the result when the browser supports it | Lets the user send the fixed text straight to another app without copying |
| Pages and scripts are fetched network first, with the cache as the offline fallback | Updates arrive as soon as the phone is online, and the screen still opens offline |
| The app icons were generated (blue rounded square with a white check mark) | Placeholder artwork so the app is installable. Can be replaced with any 192 and 512 pixel PNGs. |
