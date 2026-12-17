// FixIt shared logic: the pieces of display that the extension panel, the extension popup and
// the Android web app all use.
//
// A plain script (no build step). It adds `FixIt.ui` to the global object and needs
// `FixIt.diff` (shared/diff.js) to be loaded first. Styles are in extension/panel.css.
//
//   const review = FixIt.ui.createReview(diff.segments);
//   container.appendChild(review.element);   // click a change to keep the original words
//   review.getText();                        // the text with the current choices applied
//   review.setAll(true);                     // accept every change again
//
// Text is always inserted as plain text, never as HTML.

(function (root) {
  "use strict";

  // Shows the text with its changes marked. Every change starts accepted. Clicking a change
  // (or pressing Enter or Space on it) switches between the fix and the original words.
  //   options.initialRejected: ids of changes that start out kept as the user wrote them.
  //   options.onReject(segment): called when the user switches a change to the original words.
  function createReview(segments, doc, onChange, options) {
    const opts = options || {};
    const d = doc || root.document;
    const element = d.createElement("div");
    element.className = "fi-review";

    const accepted = new Map(); // change id -> true when the fix is used
    const chips = new Map(); // change id -> its element
    const bySegment = new Map(); // change id -> its segment

    function paint(id) {
      const chip = chips.get(id);
      const on = accepted.get(id);
      chip.classList.toggle("is-accepted", on);
      chip.classList.toggle("is-rejected", !on);
      chip.setAttribute("aria-pressed", String(on));
      chip.title = on ? "Click to keep your original words" : "Click to use the fix";
    }

    function toggle(id) {
      accepted.set(id, !accepted.get(id));
      paint(id);
      if (!accepted.get(id) && opts.onReject) opts.onReject(bySegment.get(id));
      if (onChange) onChange();
    }

    for (const seg of segments) {
      if (seg.type === "equal") {
        element.appendChild(d.createTextNode(seg.text));
        continue;
      }

      const chip = d.createElement("span");
      chip.className = "fi-change";
      chip.tabIndex = 0;
      chip.setAttribute("role", "button");

      if (seg.removed) {
        const del = d.createElement("del");
        del.className = "fi-del";
        del.textContent = seg.removed;
        chip.appendChild(del);
      }
      if (seg.added) {
        const ins = d.createElement("ins");
        ins.className = "fi-ins";
        ins.textContent = seg.added;
        chip.appendChild(ins);
      }

      const id = seg.id;
      chip.addEventListener("click", () => toggle(id));
      chip.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          toggle(id);
        }
      });

      accepted.set(id, !(opts.initialRejected && opts.initialRejected.has(id)));
      bySegment.set(id, seg);
      chips.set(id, chip);
      element.appendChild(chip);
      paint(id);
    }

    return {
      element,
      changeCount: accepted.size,
      acceptedCount() {
        let count = 0;
        accepted.forEach((on) => {
          if (on) count++;
        });
        return count;
      },
      setAll(on) {
        accepted.forEach((_, id) => {
          accepted.set(id, on);
          paint(id);
        });
        if (onChange) onChange();
      },
      getText() {
        return root.FixIt.diff.applyChoices(segments, (id) => accepted.get(id));
      },
    };
  }

  // Copies text to the clipboard. Returns true when it worked.
  async function copyText(text, doc) {
    const d = doc || root.document;
    try {
      await root.navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the older method.
    }
    try {
      const box = d.createElement("textarea");
      box.value = text;
      box.setAttribute("readonly", "");
      box.style.position = "fixed";
      box.style.opacity = "0";
      d.body.appendChild(box);
      box.select();
      const ok = d.execCommand("copy");
      box.remove();
      return ok;
    } catch {
      return false;
    }
  }

  // What the user reads for each error code. `retry` adds a Retry button and `settings` adds
  // an Open settings button.
  const ERRORS = {
    empty: { message: "Select some text first." },
    too_short: { message: "Select at least 3 words." },
    not_set_up: { message: "FixIt isn't set up yet.", settings: true },
    no_permission: {
      message: "FixIt needs permission to reach your proxy. Open settings and save again.",
      settings: true,
    },
    bad_secret: { message: "Check your secret in settings.", settings: true },
    quota: { message: "Daily free limit reached. Try again after midnight UTC." },
    network: { message: "Can't reach the service.", retry: true },
    provider: { message: "The AI services failed. Try again.", retry: true },
    proxy_not_configured: {
      message: "The proxy isn't fully set up. Check its secrets and MODEL_CHAIN in Cloudflare.",
    },
    too_long: { message: "That text is too long. Try a shorter selection." },
    unknown: { message: "Something went wrong. Try again.", retry: true },
  };

  function errorInfo(code) {
    return ERRORS[code] || ERRORS.unknown;
  }

  // Words for the daily allowance Groq reports. Returns { text, warn } or null.
  // `quota` is { remaining, limit }. The count is for the model that answered, so it is a floor:
  // the proxy falls back to other models with their own allowances.
  function quotaNote(quota) {
    if (!quota || !Number.isFinite(quota.remaining) || !Number.isFinite(quota.limit) || quota.limit <= 0) {
      return null;
    }
    const remaining = Math.max(0, Math.round(quota.remaining));
    const limit = Math.round(quota.limit);
    if (remaining === 0) {
      return { text: "No fixes left on the main model today. The backup service takes over.", warn: true };
    }
    return {
      text: "About " + remaining + " of " + limit + " fixes left today.",
      warn: remaining / limit <= 0.1,
    };
  }

  // The small lines shown under a result. `info` is { usedBackup, quota }.
  function statusNotes(info) {
    const notes = [];
    if (info && info.usedBackup) notes.push({ text: "Fixed with backup service.", warn: false });
    const quota = quotaNote(info && info.quota);
    if (quota) notes.push(quota);
    return notes;
  }

  // A saved allowance is only trusted for a day. Returns { remaining, limit } or null.
  const QUOTA_MAX_AGE_MS = 24 * 60 * 60 * 1000;
  function freshQuota(saved, now) {
    if (!saved || !Number.isFinite(saved.at)) return null;
    const age = (now === undefined ? Date.now() : now) - saved.at;
    if (age < 0 || age > QUOTA_MAX_AGE_MS) return null;
    return { remaining: saved.remaining, limit: saved.limit };
  }

  // Checks a quota object from the proxy. Returns { remaining, limit } or null.
  function cleanQuota(quota) {
    if (!quota || !Number.isFinite(quota.remaining) || !Number.isFinite(quota.limit)) return null;
    if (quota.limit <= 0 || quota.remaining < 0) return null;
    return { remaining: quota.remaining, limit: quota.limit };
  }

  const api = { createReview, copyText, errorInfo, quotaNote, statusNotes, freshQuota, cleanQuota };

  root.FixIt = root.FixIt || {};
  root.FixIt.ui = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
