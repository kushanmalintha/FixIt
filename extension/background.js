// FixIt background service worker.
//
// - Adds the right-click menu item and listens for the Alt+Shift+G shortcut.
// - On request, injects the content script into the page (it is never injected on page load).
// - Does the real work of a fix: checks the text, splits it into chunks, asks the proxy,
//   remembers results, and puts the chunks back together.

importScripts("shared/chunk.js", "shared/cache.js", "shared/ui.js", "shared/words.js");

const MENU_ID = "fixit-fix";
const INJECT_FILES = ["shared/chunk.js", "shared/diff.js", "shared/ui.js", "shared/words.js", "content.js"];
const REQUEST_TIMEOUT_MS = 45000; // the proxy may try four providers, 8 seconds each

const cache = FixIt.cache.createCache(FixIt.cache.chromeStorageAdapter());
let cssText = null;

// ---------------------------------------------------------------- menu and shortcut

chrome.runtime.onInstalled.addListener((details) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: "Fix grammar with FixIt",
      contexts: ["selection"],
    });
  });
  if (details.reason === "install") chrome.runtime.openOptionsPage();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_ID && tab) triggerFix(tab, info.frameId);
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "fix-selection") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) triggerFix(tab);
});

async function getCss() {
  if (cssText === null) {
    const response = await fetch(chrome.runtime.getURL("panel.css"));
    cssText = await response.text();
  }
  return cssText;
}

// Puts the content script into the page, finds the frame that holds the selection, and starts.
async function triggerFix(tab, clickedFrameId) {
  let target = { tabId: tab.id, allFrames: true };
  try {
    await chrome.scripting.executeScript({ target, files: INJECT_FILES });
  } catch {
    // Some frames can refuse injection. The menu click tells us which frame was used.
    if (typeof clickedFrameId !== "number") return flagUnavailable(tab.id);
    target = { tabId: tab.id, frameIds: [clickedFrameId] };
    try {
      await chrome.scripting.executeScript({ target, files: INJECT_FILES });
    } catch {
      return flagUnavailable(tab.id);
    }
  }

  let probes = [];
  try {
    const results = await chrome.scripting.executeScript({
      target,
      func: () => (globalThis.__fixit ? globalThis.__fixit.probe() : null),
    });
    probes = results.filter((r) => r.result);
  } catch {
    return flagUnavailable(tab.id);
  }

  const css = await getCss();
  const withSelection = probes.filter((r) => r.result.has);
  const pick = withSelection.find((r) => r.result.focused) || withSelection[0];

  if (pick) {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [pick.frameId] },
      func: (styles) => globalThis.__fixit.start(styles),
      args: [css],
    });
    return;
  }

  const message = probes.some((r) => r.result.password)
    ? "FixIt doesn't work in password fields."
    : "Select some text first.";
  const frame = probes.find((r) => r.frameId === 0) || probes[0];
  if (!frame) return flagUnavailable(tab.id);
  await chrome.scripting.executeScript({
    target: { tabId: tab.id, frameIds: [frame.frameId] },
    func: (styles, text) => globalThis.__fixit.hint(styles, text),
    args: [css, message],
  });
}

// Browser pages and the Chrome Web Store cannot be changed by extensions.
function flagUnavailable(tabId) {
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#b42318" });
  chrome.action.setBadgeText({ tabId, text: "!" });
  chrome.action.setTitle({ tabId, title: "FixIt can't run on this page" });
  setTimeout(() => {
    chrome.action.setBadgeText({ tabId, text: "" });
    chrome.action.setTitle({ tabId, title: "FixIt: paste text to fix" });
  }, 4000);
}

// ---------------------------------------------------------------- messages from the pages

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    switch (message && message.type) {
      case "fix":
        return fixText(String(message.text || ""));
      case "ping":
        return pingProxy(message.proxyUrl, message.secret);
      case "open-options":
        chrome.runtime.openOptionsPage();
        return { ok: true };
      case "learn":
        return learnWord(String(message.word || ""));
      case "clear-cache":
        await cache.clear();
        return { ok: true };
      default:
        return { ok: false, error: "unknown" };
    }
  })().then(sendResponse, () => sendResponse({ ok: false, error: "unknown" }));
  return true; // the reply is sent later
});

// ---------------------------------------------------------------- the fix itself

async function getSettings() {
  const stored = await chrome.storage.local.get(["proxyUrl", "secret"]);
  return { proxyUrl: stored.proxyUrl || "", secret: stored.secret || "" };
}

// The words to keep as written, and how many times each one was kept in a review.
async function getWordState() {
  const stored = await chrome.storage.local.get(["words", "wordHits"]).catch(() => ({}));
  return {
    list: Array.isArray(stored.words) ? stored.words : [],
    hits: stored.wordHits && typeof stored.wordHits === "object" ? stored.wordHits : {},
  };
}

// The user kept an original word in a review. After two times it joins the list.
async function learnWord(word) {
  const state = await getWordState();
  const next = FixIt.words.noteRejection(state, word);
  await chrome.storage.local.set({ words: next.list, wordHits: next.hits });
  return { ok: true, added: next.added };
}

// Only https addresses are accepted, plus localhost for testing. Only the origin is kept.
function normalizeBase(input) {
  try {
    const url = new URL(String(input).trim());
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol === "https:" || (url.protocol === "http:" && local)) return url.origin;
  } catch {
    // Not a valid address.
  }
  return null;
}

// Result: { ok: true, text, usedBackup } or { ok: false, error: "<code>" }.
async function fixText(text) {
  const settings = await getSettings();
  if (!settings.proxyUrl || !settings.secret) return { ok: false, error: "not_set_up" };

  const problem = FixIt.chunk.checkInput(text);
  if (problem) return { ok: false, error: problem };

  const wordList = (await getWordState()).list;
  const parts = [];
  let usedBackup = false;
  let quota = null; // from the last fresh Groq answer in this fix
  let freshCalls = 0;

  // Chunks go one after another. Each success is remembered, so a retry skips finished chunks.
  for (const chunk of FixIt.chunk.splitIntoChunks(text)) {
    const { lead, body, trail } = FixIt.chunk.edges(chunk);
    if (!body) {
      parts.push(chunk);
      continue;
    }

    // Results made with other words to keep are not reused, so the cache key includes them.
    const keepHere = FixIt.words.relevant(body, wordList);
    const cacheKey = keepHere.length ? body + "\u0001" + FixIt.words.signature(keepHere) : body;

    let result = await cache.get(cacheKey);
    if (!result) {
      result = await callProxy(settings, body, keepHere);
      if (result.error) return { ok: false, error: result.error };
      freshCalls++;
      quota = result.provider === "groq" ? result.quota || null : null;
      // The allowance changes with every request, so it is not kept with the saved result.
      await cache.set(cacheKey, { text: result.text, provider: result.provider, model: result.model });
    }
    if (result.provider === "gemini") usedBackup = true;
    parts.push(lead + result.text.trim() + trail);
  }

  // A fix answered from saved results used no allowance, so the last known number still holds.
  if (freshCalls > 0) {
    if (quota) await chrome.storage.local.set({ quota: { ...quota, at: Date.now() } }).catch(() => {});
  } else {
    const saved = await chrome.storage.local.get("quota").catch(() => ({}));
    quota = FixIt.ui.freshQuota(saved && saved.quota);
  }

  return { ok: true, text: parts.join(""), usedBackup, quota, keep: FixIt.words.relevant(text, wordList) };
}

async function callProxy(settings, text, keep) {
  const base = normalizeBase(settings.proxyUrl);
  if (!base) return { error: "not_set_up" };
  if (!(await chrome.permissions.contains({ origins: [base + "/*"] }))) {
    return { error: "no_permission" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response;
  try {
    response = await fetch(base + "/fix", {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json", "x-app-secret": settings.secret },
      body: JSON.stringify(keep && keep.length ? { text, keep } : { text }),
    });
  } catch {
    return { error: "network" };
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 200) {
    try {
      const data = await response.json();
      if (typeof data.text === "string" && data.text.trim()) {
        return {
          text: data.text,
          provider: data.provider,
          model: data.model,
          quota: FixIt.ui.cleanQuota(data.quota),
        };
      }
    } catch {
      // Fall through to the provider error.
    }
    return { error: "provider" };
  }
  if (response.status === 401) return { error: "bad_secret" };
  if (response.status === 429) return { error: "quota" };
  if (response.status === 413) return { error: "too_long" };
  if (response.status === 500) return { error: "proxy_not_configured" };
  return { error: "provider" };
}

// Used by the settings page. Checks the address and the secret without using any AI quota.
async function pingProxy(proxyUrl, secret) {
  const base = normalizeBase(proxyUrl);
  if (!base) return { ok: false, error: "not_set_up" };
  if (!(await chrome.permissions.contains({ origins: [base + "/*"] }))) {
    return { ok: false, error: "no_permission" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(base + "/ping", {
      signal: controller.signal,
      headers: { "x-app-secret": String(secret || "") },
    });
    if (response.status === 401) return { ok: false, error: "bad_secret" };
    if (response.status === 200) {
      const data = await response.json().catch(() => null);
      return data && data.ok === true ? { ok: true } : { ok: false, error: "not_fixit" };
    }
    return { ok: false, error: "not_fixit" };
  } catch {
    return { ok: false, error: "network" };
  } finally {
    clearTimeout(timer);
  }
}
