// FixIt settings page: proxy address, shared secret, connection test, shortcut and saved results.

(function () {
  "use strict";

  const proxyInput = document.getElementById("proxyUrl");
  const secretInput = document.getElementById("secret");
  const status = document.getElementById("status");
  const wordsInput = document.getElementById("words");
  const wordsStatus = document.getElementById("words-status");

  const MESSAGES = {
    bad_secret: "The proxy rejected the secret. Check it and try again.",
    network: "Can't reach the proxy. Check the address and your connection.",
    not_fixit: "That address does not look like a FixIt proxy.",
    not_set_up: "Enter a proxy address that starts with https://.",
    no_permission: "Permission to reach the proxy was not granted.",
  };

  function setStatus(text, className) {
    status.className = "fi-msg" + (className ? " " + className : "");
    status.textContent = text;
  }

  // Only https addresses are accepted, plus localhost for testing. Only the origin is kept.
  function normalizeBase(input) {
    try {
      const url = new URL(String(input).trim());
      const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
      if (url.protocol === "https:" || (url.protocol === "http:" && local)) return url.origin;
    } catch (error) {
      // Not a valid address.
    }
    return null;
  }

  // Asks the browser for permission to reach this one address. Must run from a click.
  async function requestAccess(base) {
    try {
      return await chrome.permissions.request({ origins: [base + "/*"] });
    } catch (error) {
      return false;
    }
  }

  async function load() {
    const stored = await chrome.storage.local.get(["proxyUrl", "secret", "words"]);
    proxyInput.value = stored.proxyUrl || "";
    secretInput.value = stored.secret || "";
    wordsInput.value = FixIt.words.formatList(stored.words);

    const commands = await chrome.commands.getAll();
    const command = commands.find((c) => c.name === "fix-selection");
    document.getElementById("shortcut").textContent =
      command && command.shortcut ? command.shortcut : "Not set";
  }

  document.getElementById("show").addEventListener("change", (event) => {
    secretInput.type = event.target.checked ? "text" : "password";
  });

  document.getElementById("save").addEventListener("click", async () => {
    const base = normalizeBase(proxyInput.value);
    const secret = secretInput.value.trim();
    if (!base) return setStatus(MESSAGES.not_set_up, "fi-error");
    if (!secret) return setStatus("Enter the shared secret.", "fi-error");

    if (!(await requestAccess(base))) return setStatus(MESSAGES.no_permission, "fi-error");
    await chrome.storage.local.set({ proxyUrl: base, secret });
    proxyInput.value = base;
    setStatus("Saved.", "fi-ok");
  });

  document.getElementById("test").addEventListener("click", async () => {
    const base = normalizeBase(proxyInput.value);
    const secret = secretInput.value.trim();
    if (!base) return setStatus(MESSAGES.not_set_up, "fi-error");

    if (!(await requestAccess(base))) return setStatus(MESSAGES.no_permission, "fi-error");
    setStatus("Testing...");
    let reply;
    try {
      reply = await chrome.runtime.sendMessage({ type: "ping", proxyUrl: base, secret });
    } catch (error) {
      reply = { ok: false, error: "network" };
    }
    if (reply && reply.ok) return setStatus("Connected. The proxy accepted the secret.", "fi-ok");
    setStatus(MESSAGES[reply && reply.error] || "The connection test failed.", "fi-error");
  });

  document.getElementById("save-words").addEventListener("click", async () => {
    const list = FixIt.words.parseList(wordsInput.value);
    try {
      await chrome.storage.local.set({ words: list });
      wordsInput.value = FixIt.words.formatList(list);
      wordsStatus.className = "fi-msg fi-ok";
      wordsStatus.textContent =
        "Saved " + list.length + (list.length === 1 ? " word." : " words.") +
        (list.length >= FixIt.words.MAX_ENTRIES ? " That is the most FixIt can keep." : "");
    } catch (error) {
      wordsStatus.className = "fi-msg fi-error";
      wordsStatus.textContent = "Could not save the words.";
    }
  });

  document.getElementById("change-shortcut").addEventListener("click", () => {
    const scheme = navigator.userAgent.includes("Edg/") ? "edge" : "chrome";
    chrome.tabs.create({ url: scheme + "://extensions/shortcuts" });
  });

  document.getElementById("clear").addEventListener("click", async () => {
    const clearStatus = document.getElementById("clear-status");
    try {
      await chrome.runtime.sendMessage({ type: "clear-cache" });
      clearStatus.textContent = "Saved results cleared.";
    } catch (error) {
      clearStatus.textContent = "Could not clear saved results.";
    }
  });

  load();
})();
