// FixIt Android web app.
//
// Text arrives by typing, pasting, or the Android Share menu (handled by sw.js, which leaves the
// shared text for this page to pick up). The user taps Fix, reviews the changes, and copies the
// result. The app is served by the same Worker as the proxy, so it calls /fix on its own address.
//
// The fixing steps (check, split into chunks, cache, proxy call, rejoin) mirror
// extension/background.js. Keep the two in step when changing either.

(function () {
  "use strict";

  const SECRET_KEY = "fixit_secret";
  const QUOTA_KEY = "fixit_quota";
  const WORDS_KEY = "fixit_words"; // the list, as a JSON array
  const HITS_KEY = "fixit_word_hits"; // how often each original word was kept in a review
  const SHARE_CACHE = "fixit-share"; // must match sw.js
  const SHARE_KEY = "/__shared"; // must match sw.js
  const REQUEST_TIMEOUT_MS = 45000; // the proxy may try four providers, 8 seconds each

  const $ = (id) => document.getElementById(id);
  const cache = FixIt.cache.createCache(FixIt.cache.localStorageAdapter());

  const input = $("input");
  const fixButton = $("fix");
  const status = $("status");
  const result = $("result");

  // ---------------------------------------------------------------- the secret

  function getSecret() {
    try {
      return localStorage.getItem(SECRET_KEY) || "";
    } catch (error) {
      return "";
    }
  }

  function saveSecret(value) {
    try {
      localStorage.setItem(SECRET_KEY, value);
      return true;
    } catch (error) {
      return false;
    }
  }

  function loadSavedQuota() {
    try {
      return FixIt.ui.freshQuota(JSON.parse(localStorage.getItem(QUOTA_KEY)));
    } catch (error) {
      return null;
    }
  }

  function saveQuota(quota) {
    try {
      localStorage.setItem(QUOTA_KEY, JSON.stringify({ ...quota, at: Date.now() }));
    } catch (error) {
      // Not worth failing a fix over.
    }
  }

  function getWordList() {
    try {
      const list = JSON.parse(localStorage.getItem(WORDS_KEY));
      return Array.isArray(list) ? list : [];
    } catch (error) {
      return [];
    }
  }

  function saveWordList(list) {
    try {
      localStorage.setItem(WORDS_KEY, JSON.stringify(list));
      return true;
    } catch (error) {
      return false;
    }
  }

  // The user kept an original word in a review. After two times it joins the list.
  function learnWord(word) {
    let hits = {};
    try {
      hits = JSON.parse(localStorage.getItem(HITS_KEY)) || {};
    } catch (error) {
      hits = {};
    }
    const next = FixIt.words.noteRejection({ list: getWordList(), hits }, word);
    try {
      localStorage.setItem(HITS_KEY, JSON.stringify(next.hits));
    } catch (error) {
      // Not worth failing for.
    }
    if (next.added) saveWordList(next.list);
    return next.added;
  }

  // ---------------------------------------------------------------- talking to the proxy

  async function callProxy(secret, text, keep) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response;
    try {
      response = await fetch("/fix", {
        method: "POST",
        signal: controller.signal,
        headers: { "content-type": "application/json", "x-app-secret": secret },
        body: JSON.stringify(keep && keep.length ? { text, keep } : { text }),
      });
    } catch (error) {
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
      } catch (error) {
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

  // Result: { ok: true, text, usedBackup } or { ok: false, error: "<code>" }.
  async function fixText(text, onProgress) {
    const secret = getSecret();
    if (!secret) return { ok: false, error: "not_set_up" };

    const problem = FixIt.chunk.checkInput(text);
    if (problem) return { ok: false, error: problem };

    const chunks = FixIt.chunk.splitIntoChunks(text);
    const wordList = getWordList();
    const parts = [];
    let usedBackup = false;
    let quota = null; // from the last fresh Groq answer in this fix
    let freshCalls = 0;

    // Chunks go one after another. Each success is remembered, so a retry skips finished chunks.
    for (let i = 0; i < chunks.length; i++) {
      if (onProgress) onProgress(i, chunks.length);
      const { lead, body, trail } = FixIt.chunk.edges(chunks[i]);
      if (!body) {
        parts.push(chunks[i]);
        continue;
      }

      // Results made with other words to keep are not reused, so the cache key includes them.
      const keepHere = FixIt.words.relevant(body, wordList);
      const cacheKey = keepHere.length ? body + "\u0001" + FixIt.words.signature(keepHere) : body;

      let reply = await cache.get(cacheKey);
      if (!reply) {
        reply = await callProxy(secret, body, keepHere);
        if (reply.error) return { ok: false, error: reply.error };
        freshCalls++;
        quota = reply.provider === "groq" ? reply.quota || null : null;
        // The allowance changes with every request, so it is not kept with the saved result.
        await cache.set(cacheKey, { text: reply.text, provider: reply.provider, model: reply.model });
      }
      if (reply.provider === "gemini") usedBackup = true;
      parts.push(lead + reply.text.trim() + trail);
    }
    // A fix answered from saved results used no allowance, so the last known number still holds.
    if (freshCalls > 0) {
      if (quota) saveQuota(quota);
    } else {
      quota = loadSavedQuota();
    }
    return { ok: true, text: parts.join(""), usedBackup, quota, keep: FixIt.words.relevant(text, wordList) };
  }

  // ---------------------------------------------------------------- main screen

  function setStatus(text, className) {
    status.className = "fi-msg" + (className ? " " + className : "");
    status.textContent = text;
  }

  function addButtonRow(buttons) {
    const row = document.createElement("div");
    row.className = "fi-row";
    for (const def of buttons) {
      const button = document.createElement(def.href ? "a" : "button");
      if (def.href) button.href = def.href;
      else button.type = "button";
      button.className = "fi-btn" + (def.primary ? " primary" : "");
      button.textContent = def.label;
      if (def.onClick) button.addEventListener("click", () => def.onClick(button));
      row.appendChild(button);
    }
    result.appendChild(row);
  }

  function showError(code) {
    const info = FixIt.ui.errorInfo(code);
    setStatus(info.message, "fi-error");
    result.replaceChildren();
    const buttons = [];
    if (info.retry) buttons.push({ label: "Retry", primary: true, onClick: fix });
    if (info.settings) buttons.push({ label: "Open settings", primary: true, href: "#settings" });
    if (buttons.length) addButtonRow(buttons);
  }

  function showResult(original, reply) {
    const diff = FixIt.diff.diffText(original, reply.text);
    if (diff.identical) {
      setStatus("No mistakes found.", "fi-ok");
      return;
    }

    // Changes to names and to the user's own words start out kept as written.
    const held = FixIt.words.protectedIds(diff.segments, reply.keep);

    const parts = [diff.changes + (diff.changes === 1 ? " change." : " changes.")];
    parts.push("Tap a change to keep your original words.");
    if (held.size) {
      parts.push(held.size + (held.size === 1 ? " change was" : " changes were") + " kept as you wrote it (a name or one of your words).");
    }
    const notes = FixIt.ui.statusNotes(reply);
    for (const note of notes) parts.push(note.text);
    setStatus(parts.join(" "), "fi-note" + (notes.some((note) => note.warn) ? " fi-warn" : ""));

    const learned = document.createElement("div");
    learned.className = "fi-note";
    learned.hidden = true;
    const review = FixIt.ui.createReview(diff.segments, undefined, undefined, {
      initialRejected: held,
      onReject: (segment) => {
        const word = FixIt.words.singleWord(segment && segment.removed);
        if (word && learnWord(word)) {
          learned.textContent = "FixIt will now keep \u201c" + word + "\u201d as written.";
          learned.hidden = false;
        }
      },
    });
    result.append(learned, review.element);

    const buttons = [
      {
        label: "Copy fixed text",
        primary: true,
        onClick: async (button) => {
          const ok = await FixIt.ui.copyText(review.getText());
          button.textContent = ok ? "Copied" : "Copy failed";
          setTimeout(() => {
            button.textContent = "Copy fixed text";
          }, 1500);
        },
      },
    ];
    if (typeof navigator.share === "function") {
      buttons.push({
        label: "Share",
        onClick: async () => {
          try {
            await navigator.share({ text: review.getText() });
          } catch (error) {
            // The user closed the share sheet.
          }
        },
      });
    }
    buttons.push({ label: "Accept all", onClick: () => review.setAll(true) });
    addButtonRow(buttons);
  }

  async function fix() {
    const text = input.value;
    result.replaceChildren();

    const problem = FixIt.chunk.checkInput(text);
    if (problem) return showError(problem);

    fixButton.disabled = true;
    setStatus("Fixing...");
    let reply;
    try {
      reply = await fixText(text, (index, total) => {
        if (total > 1) setStatus("Fixing part " + (index + 1) + " of " + total + "...");
      });
    } catch (error) {
      reply = { ok: false, error: "unknown" };
    }
    fixButton.disabled = false;

    if (!reply.ok) return showError(reply.error);
    showResult(text, reply);
  }

  fixButton.addEventListener("click", fix);

  $("clear-text").addEventListener("click", () => {
    input.value = "";
    result.replaceChildren();
    setStatus("");
    input.focus();
  });

  $("paste").addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        input.value = text;
        result.replaceChildren();
        setStatus("");
      } else {
        setStatus("The clipboard is empty.");
      }
    } catch (error) {
      setStatus("Couldn't read the clipboard. Press and hold in the box, then choose Paste.", "fi-error");
    }
  });

  // ---------------------------------------------------------------- settings screen

  const settingsStatus = $("settings-status");

  function setSettingsStatus(text, className) {
    settingsStatus.className = "fi-msg" + (className ? " " + className : "");
    settingsStatus.textContent = text;
  }

  $("show").addEventListener("change", (event) => {
    $("secret").type = event.target.checked ? "text" : "password";
  });

  $("save").addEventListener("click", () => {
    const secret = $("secret").value.trim();
    if (!secret) return setSettingsStatus("Enter the shared secret.", "fi-error");
    if (!saveSecret(secret)) return setSettingsStatus("Could not save on this device.", "fi-error");
    setSettingsStatus("Saved.", "fi-ok");
    setTimeout(() => {
      location.hash = "";
    }, 600);
  });

  $("test").addEventListener("click", async () => {
    const secret = $("secret").value.trim();
    if (!secret) return setSettingsStatus("Enter the shared secret first.", "fi-error");
    setSettingsStatus("Testing...");
    try {
      const response = await fetch("/ping", { headers: { "x-app-secret": secret } });
      if (response.status === 401) {
        return setSettingsStatus("The proxy rejected the secret. Check it and try again.", "fi-error");
      }
      const data = response.status === 200 ? await response.json().catch(() => null) : null;
      if (data && data.ok === true) {
        return setSettingsStatus("Connected. The proxy accepted the secret.", "fi-ok");
      }
      setSettingsStatus("The proxy answered, but not as expected.", "fi-error");
    } catch (error) {
      setSettingsStatus("Can't reach the proxy. Check your connection.", "fi-error");
    }
  });

  $("save-words").addEventListener("click", () => {
    const list = FixIt.words.parseList($("words").value);
    const status = $("words-status");
    if (!saveWordList(list)) {
      status.className = "fi-msg fi-error";
      status.textContent = "Could not save on this device.";
      return;
    }
    $("words").value = FixIt.words.formatList(list);
    status.className = "fi-msg fi-ok";
    status.textContent =
      "Saved " + list.length + (list.length === 1 ? " word." : " words.") +
      (list.length >= FixIt.words.MAX_ENTRIES ? " That is the most FixIt can keep." : "");
  });

  $("clear-cache").addEventListener("click", async () => {
    await cache.clear();
    $("clear-status").textContent = "Saved results cleared.";
  });

  // ---------------------------------------------------------------- screens and start-up

  function route() {
    const settings = location.hash === "#settings";
    $("screen-main").hidden = settings;
    $("screen-settings").hidden = !settings;
    if (settings) {
      $("secret").value = getSecret();
      $("words").value = FixIt.words.formatList(getWordList());
      $("words-status").textContent = "";
      $("proxy-address").textContent = location.origin;
      $("clear-status").textContent = "";
    }
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);

  // Text shared from another app is left by sw.js. A plain link with ?text= also works.
  async function loadSharedText() {
    const params = new URLSearchParams(location.search);
    let text = "";

    if (params.get("shared") === "1" && "caches" in window) {
      try {
        const store = await caches.open(SHARE_CACHE);
        const saved = await store.match(SHARE_KEY);
        if (saved) {
          text = await saved.text();
          await store.delete(SHARE_KEY);
        }
      } catch (error) {
        // Nothing shared.
      }
    } else if (params.has("text") || params.has("title")) {
      text = params.get("text") || params.get("title") || "";
    }

    if (location.search) history.replaceState(null, "", location.pathname + location.hash);
    if (text) {
      input.value = text;
      setStatus("Shared text is ready. Tap Fix grammar.");
    }
  }

  async function start() {
    await loadSharedText();
    if (!getSecret()) {
      location.hash = "#settings";
      setSettingsStatus("Enter your shared secret to start.");
    }
    route();

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // The app still works without offline support or the Share menu entry.
      });
    }
  }

  start();
})();
