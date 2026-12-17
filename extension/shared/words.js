// FixIt shared logic: words that must stay exactly as written (names, brands, jargon).
//
// A plain script (no build step). It adds `FixIt.words` to the global object.
//
// Three layers keep those words safe:
//   1. The proxy tells the AI to leave them alone (it is sent only the list entries that
//      appear in the text: `relevant`).
//   2. After the reply, `protectedIds` finds every change that would alter a listed word, or
//      that rewrites a capitalized word in the middle of a sentence (probably a name). Those
//      changes are switched back to the original wording. The user can still accept them.
//   3. `noteRejection` learns: when the user keeps the same original word twice in the review
//      screen, it is added to the list.
//
// The list itself is stored by each app (extension storage or the web app's localStorage).

(function (root) {
  "use strict";

  const MAX_ENTRIES = 200;
  const MAX_LENGTH = 60;
  const MAX_HIT_WORDS = 200; // how many "kept once" words are remembered
  const LEARN_AFTER = 2; // keeping the same word this many times adds it to the list

  const LETTERS = "\\p{L}\\p{M}\\p{N}_";
  const WORD = new RegExp("[" + LETTERS + "]+(?:['\\u2019-][" + LETTERS + "]+)*", "gu");
  const SINGLE_WORD = new RegExp("^[" + LETTERS + "]+(?:['\\u2019-][" + LETTERS + "]+)*$", "u");

  // Cleans one entry: one line, single spaces. Returns "" when it cannot be used.
  function cleanEntry(entry) {
    const text = String(entry === null || entry === undefined ? "" : entry).replace(/\s+/g, " ").trim();
    return text.length > MAX_LENGTH ? "" : text;
  }

  // Text from the settings box (one entry per line) -> a clean list without repeats.
  function parseList(text) {
    const seen = new Set();
    const list = [];
    for (const line of String(text || "").split(/\r?\n/)) {
      const entry = cleanEntry(line);
      const key = entry.toLowerCase();
      if (!entry || seen.has(key)) continue;
      seen.add(key);
      list.push(entry);
      if (list.length >= MAX_ENTRIES) break;
    }
    return list;
  }

  function formatList(list) {
    return (Array.isArray(list) ? list : []).join("\n");
  }

  // A regular expression that finds the entry as a whole word, ignoring case.
  function entryPattern(entry, flags) {
    const body = entry
      .replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&")
      .replace(/\s+/g, "\\s+");
    return new RegExp("(?<![" + LETTERS + "])" + body + "(?![" + LETTERS + "])", flags || "iu");
  }

  // The entries that appear in the text. Only these are sent to the proxy.
  function relevant(text, list) {
    const source = String(text || "");
    const found = [];
    for (const raw of Array.isArray(list) ? list : []) {
      const entry = cleanEntry(raw);
      if (entry && entryPattern(entry).test(source)) found.push(entry);
    }
    return found;
  }

  // A short string that changes when the relevant entries change. Used in the cache key, so a
  // result made with other words is never reused.
  function signature(entries) {
    return (Array.isArray(entries) ? entries : [])
      .map((entry) => cleanEntry(entry).toLowerCase())
      .filter(Boolean)
      .sort()
      .join("\u0002");
  }

  // Every part of the original text that matches an entry, as [start, end) positions.
  function entrySpans(original, entries) {
    const spans = [];
    for (const raw of Array.isArray(entries) ? entries : []) {
      const entry = cleanEntry(raw);
      if (!entry) continue;
      for (const match of original.matchAll(entryPattern(entry, "giu"))) {
        spans.push([match.index, match.index + match[0].length]);
      }
    }
    return spans;
  }

  // True when the word at `position` starts a sentence, a line or a list item.
  function startsSentence(original, position) {
    const before = original.slice(0, position);
    const line = before.slice(before.lastIndexOf("\n") + 1);
    if (/^[\s\-*\u2022>\d.)#"'\u201c\u2018(\[]*$/u.test(line)) return true;
    return /[.!?\u2026:]["'\u201d\u2019)\]]*\s*$/u.test(line);
  }

  // Does the removed text hold a capitalized word in the middle of a sentence, like a name?
  function hasNameLikeWord(original, start, removed) {
    for (const match of removed.matchAll(WORD)) {
      const word = match[0];
      if ([...word].length < 2 || !/^\p{Lu}/u.test(word)) continue;
      if (!startsSentence(original, start + match.index)) return true;
    }
    return false;
  }

  // The ids of changes that should start out rejected (kept as the user wrote them).
  //   keep: the entries of the user's list that appear in the text.
  function protectedIds(segments, keep) {
    const held = new Set();
    const list = Array.isArray(segments) ? segments : [];

    let original = "";
    for (const seg of list) original += seg.type === "equal" ? seg.text : seg.removed;
    const spans = entrySpans(original, keep);

    let offset = 0;
    for (const seg of list) {
      if (seg.type === "equal") {
        offset += seg.text.length;
        continue;
      }
      const start = offset;
      const end = offset + seg.removed.length;
      offset = end;

      // A change that touches a listed word.
      const touches = spans.some(([from, to]) =>
        end === start ? from < start && start < to : start < to && end > from
      );
      if (touches) {
        held.add(seg.id);
        continue;
      }

      // A change that rewrites a probable name. A fix that only changes capitals is allowed.
      if (seg.removed && seg.removed.toLowerCase() !== seg.added.toLowerCase()) {
        if (hasNameLikeWord(original, start, seg.removed)) held.add(seg.id);
      }
    }
    return held;
  }

  // The original word of a change, when it is one plain word. Returns null otherwise.
  function singleWord(removed) {
    const word = String(removed || "").trim();
    return word.length >= 2 && word.length <= MAX_LENGTH && SINGLE_WORD.test(word) ? word : null;
  }

  // The user kept this original word. After LEARN_AFTER times it joins the list.
  //   state: { list: [...], hits: { "word": count } }
  //   returns { list, hits, added: true|false }
  function noteRejection(state, word) {
    const list = Array.isArray(state && state.list) ? state.list.slice() : [];
    const hits = Object.assign({}, state && state.hits);
    const entry = cleanEntry(word);
    const key = entry.toLowerCase();
    if (!entry || list.some((item) => cleanEntry(item).toLowerCase() === key)) {
      return { list, hits, added: false };
    }

    hits[key] = (hits[key] || 0) + 1;
    if (hits[key] >= LEARN_AFTER && list.length < MAX_ENTRIES) {
      delete hits[key];
      list.push(entry);
      return { list, hits, added: true };
    }

    const keys = Object.keys(hits);
    for (let i = 0; keys.length - i > MAX_HIT_WORDS; i++) delete hits[keys[i]]; // forget the oldest
    return { list, hits, added: false };
  }

  const api = {
    MAX_ENTRIES,
    MAX_LENGTH,
    LEARN_AFTER,
    parseList,
    formatList,
    relevant,
    signature,
    protectedIds,
    singleWord,
    noteRejection,
  };

  root.FixIt = root.FixIt || {};
  root.FixIt.words = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
