// FixIt shared logic: remembers the last 50 results on the device, so fixing the same text
// again costs no new request.
//
// A plain script (no build step). It adds `FixIt.cache` to the global object.
//
//   const cache = FixIt.cache.createCache(FixIt.cache.chromeStorageAdapter());   // extension
//   const cache = FixIt.cache.createCache(FixIt.cache.localStorageAdapter());    // web app
//
//   const hit = await cache.get(text);                 // { text, provider, model } or null
//   await cache.set(text, { text, provider, model });  // after a successful fix
//   await cache.clear();                               // used by the settings page
//
// Results stay on the device. Failures are never cached, and a storage error never breaks a fix.

(function (root) {
  "use strict";

  const DEFAULT_KEY = "fixit_cache";
  const DEFAULT_LIMIT = 50;

  function createCache(storage, options) {
    const opts = options || {};
    const key = opts.key || DEFAULT_KEY;
    const limit = opts.limit || DEFAULT_LIMIT;

    async function load() {
      try {
        const value = await storage.get(key);
        return Array.isArray(value) ? value : [];
      } catch {
        return [];
      }
    }

    async function save(entries) {
      try {
        await storage.set(key, entries);
      } catch {
        // Storage may be full. Keep the newest half and try once more.
        try {
          await storage.set(key, entries.slice(0, Math.ceil(entries.length / 2)));
        } catch {
          // Give up quietly. The cache is only a convenience.
        }
      }
    }

    return {
      // Returns the remembered result for exactly this text, or null.
      async get(text) {
        const entries = await load();
        const index = entries.findIndex((entry) => entry.original === text);
        if (index === -1) return null;
        const [entry] = entries.splice(index, 1);
        entries.unshift(entry); // most recently used first
        await save(entries);
        return { text: entry.corrected, provider: entry.provider, model: entry.model };
      },

      async set(text, result) {
        if (!result || typeof result.text !== "string") return;
        const entries = (await load()).filter((entry) => entry.original !== text);
        entries.unshift({
          original: text,
          corrected: result.text,
          provider: result.provider || "",
          model: result.model || "",
          time: Date.now(),
        });
        await save(entries.slice(0, limit));
      },

      async size() {
        return (await load()).length;
      },

      async clear() {
        try {
          await storage.remove(key);
        } catch {
          // Nothing to clear.
        }
      },
    };
  }

  // Storage for the web app (window.localStorage).
  function localStorageAdapter(area) {
    const store = area || root.localStorage;
    return {
      async get(key) {
        const raw = store.getItem(key);
        return raw ? JSON.parse(raw) : undefined;
      },
      async set(key, value) {
        store.setItem(key, JSON.stringify(value));
      },
      async remove(key) {
        store.removeItem(key);
      },
    };
  }

  // Storage for the extension (chrome.storage.local, also used by Edge).
  function chromeStorageAdapter(area) {
    const store = area || (root.chrome && root.chrome.storage && root.chrome.storage.local);
    return {
      async get(key) {
        const result = await store.get(key);
        return result[key];
      },
      async set(key, value) {
        await store.set({ [key]: value });
      },
      async remove(key) {
        await store.remove(key);
      },
    };
  }

  const api = { createCache, localStorageAdapter, chromeStorageAdapter };

  root.FixIt = root.FixIt || {};
  root.FixIt.cache = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
