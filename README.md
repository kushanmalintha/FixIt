# FixIt

FixIt corrects grammar, spelling and punctuation in selected text. It runs on Chrome and Edge (laptop) and on Android, and it is free to run: it uses the Groq API, with Gemini as a backup, through a small private proxy.

## How it works

- **Chrome and Edge extension:** select text, press Alt+Shift+G (or right-click, then "Fix grammar"), and the selection is fixed in place.
- **Android web app:** select text in any app, tap Share, choose FixIt, review the changes and copy the result.
- **Proxy (Cloudflare Worker):** holds the API keys, calls Groq first and falls back to Gemini when Groq's free limits run out. It also serves the Android web app.

## Status

All three parts are written: the Worker proxy, the Chrome and Edge extension and the Android web app. They have been checked with simulated runs only, not yet with real API keys, a real browser or a real phone. See [docs/status.md](docs/status.md) for what is done and what is next.

## Setup

You need about 30 minutes, a free Groq account, a free Google AI Studio account (for Gemini) and a free Cloudflare account. No credit card is needed for any of them.

### 1. Get the tools and the code

1. Install [Node.js](https://nodejs.org) (LTS) and [Git](https://git-scm.com).
2. Clone the repository and install Wrangler, Cloudflare's command-line tool:

   ```
   git clone https://github.com/kushanmalintha/FixIt.git
   cd FixIt
   npm install -g wrangler
   wrangler login
   ```

   `wrangler login` opens a browser window to sign in to Cloudflare.

### 2. Get the API keys

- **Groq:** create a key at [console.groq.com](https://console.groq.com). Open the limits page there and note the daily request limit for `openai/gpt-oss-120b`.
- **Gemini:** create a key at [aistudio.google.com](https://aistudio.google.com). Note the exact name of a current Flash model shown there. If AI Studio is not available in your region, skip Gemini and delete the `gemini:` entry from `MODEL_CHAIN` in `worker/wrangler.toml`.

Keys are only ever typed into your own terminal. Never commit them or paste them into a chat.

### 3. Make the shared secret

The secret is a password that stops other people from using your proxy. Generate one:

```
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

Copy it into a password manager. You will enter it in the proxy, in the extension and in the Android app.

### 4. Deploy the proxy

1. Open `worker/wrangler.toml` and replace `REPLACE_WITH_GEMINI_FLASH_MODEL` with the Gemini model name from step 2.
2. Deploy:

   ```
   cd worker
   wrangler deploy
   ```

   Note the address it prints, like `https://fixit.<your-account>.workers.dev`.
3. Store the secrets, one at a time. Each command asks for the value in the terminal:

   ```
   wrangler secret put APP_SECRET
   wrangler secret put GROQ_API_KEY
   wrangler secret put GEMINI_API_KEY
   ```

4. Check it works (use `curl.exe` instead of `curl` in Windows PowerShell):

   ```
   curl https://fixit.<your-account>.workers.dev/ping -H "x-app-secret: YOUR_SECRET"
   ```

   The answer should be `{"ok":true}`. Then try a real fix:

   ```
   curl https://fixit.<your-account>.workers.dev/fix -H "x-app-secret: YOUR_SECRET" -H "content-type: application/json" -d "{\"text\":\"i has a apple and she go to school\"}"
   ```

### 5. Install the extension (Chrome or Edge)

1. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
2. Choose **Load unpacked** and pick the `extension` folder of the cloned repo.
3. The settings page opens. Enter the Worker address and the secret, choose **Save**, accept the permission prompt, then choose **Test connection**.
4. On any page, select at least three words and press **Alt+Shift+G**, or right-click and choose **Fix grammar with FixIt**.

### 6. Install the Android app

1. On the phone, open the Worker address in Chrome.
2. Open the Chrome menu and choose **Install app** (or **Add to Home screen**).
3. Open FixIt, enter the secret once and choose **Save**.
4. In any app, select text, tap **Share** and choose **FixIt**. The text appears in the box. Tap **Fix grammar**, review the changes and tap **Copy fixed text**.

### Updating later

Pull the latest code, then run `wrangler deploy` again from the `worker` folder. For the extension, choose the reload button on its card in `chrome://extensions`, then reload any open pages. The Android app updates the next time it is opened with a connection.

## Words to keep as written

FixIt can leave names, brands and jargon exactly as you wrote them. Open the extension's settings (or the Android app's Settings) and type one word or phrase per line under **Words to keep as written**. FixIt also keeps a capitalized word in the middle of a sentence, which is probably a name, and adds a word to your list by itself when you keep it unchanged twice in a review. Each device has its own list. Deploy the Worker again (`wrangler deploy`) after updating, so it understands the list.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| "Check your secret in settings." | The secret in the extension or app differs from the one stored with `wrangler secret put APP_SECRET`. Enter it again, or set the Worker's secret again. |
| "Daily free limit reached." | Every provider's free quota is used up. It resets after midnight UTC. Check the limits page in the Groq console, and that the Gemini key and model name are set. |
| "Can't reach the service." | No connection, or the Worker address is wrong. Open `<address>/ping` in a browser: a `401` means the Worker is up and only the secret is missing. |
| "The proxy isn't fully set up." | The Worker has no `APP_SECRET`, or no provider key. Run the three `wrangler secret put` commands, then try again. |
| "The AI services failed." (502) | Every provider returned an error. Check the model names in `MODEL_CHAIN`, and the key names with `wrangler secret list`. Live logs: `wrangler tail`. |
| Nothing happens when pressing Alt+Shift+G | Another extension may use that shortcut. Change it at `chrome://extensions/shortcuts`. On pages the browser protects (such as the Web Store), the toolbar icon shows a red "!". |
| The extension stopped working after a reload | Reload the page you are on. Pages opened before the extension reloaded lose the connection. |
| A name was changed anyway | Names at the start of a sentence can still be changed. Add the name to **Words to keep as written**, or keep it unchanged twice in a review and FixIt adds it for you. |
| A real typo was left alone | A capitalized word in the middle of a sentence is treated as a name and kept as written. Click the change in the review to use the fix. |
| Can't replace text in Google Docs or other canvas editors | These editors cannot be changed from outside. Use **Copy** in the panel and paste. |
| FixIt is missing from the Android Share menu | The app must be installed first (Chrome menu, Install app). Some apps do not show Share for selected text: copy the text and use the **Paste** button in FixIt instead. |
| The **Paste** button does nothing on Android | The browser refused clipboard access. Press and hold in the text box and choose Paste. |
| The Android app shows an old version | Close it fully and open it again with a connection. If it still shows the old version, remove the app and install it again. |

## Working on the code

The extension and the Android app each need their own copy of the shared scripts and `panel.css`. Edit only the originals (`shared/*.js` and `extension/panel.css`), then run this from the repo root before committing:

```
node scripts/sync.js
```

`node scripts/sync.js --check` only reports copies that are out of date.

## Documentation

All project documentation lives in [docs/](docs/README.md).
