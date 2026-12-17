// FixIt shared logic: word-level comparison of the original and corrected text.
//
// A plain script (no build step). It adds `FixIt.diff` to the global object.
//
// diffText(original, corrected) returns the text as a list of segments:
//   { type: "equal",  text }
//   { type: "change", id, removed, added }
// Joining every "equal" text and every "removed" gives back the original exactly.
// Joining every "equal" text and every "added" gives back the corrected text exactly.
// So any mix of accepted and rejected changes produces a valid text.

(function (root) {
  "use strict";

  // Beyond this size the exact comparison is skipped and the middle is shown as one change.
  const MAX_CELLS = 6000000;

  // Tokens: whitespace runs, words (with inner apostrophes and hyphens), or one other character.
  const TOKEN = /\s+|[\p{L}\p{M}\p{N}_]+(?:['\u2019-][\p{L}\p{M}\p{N}_]+)*|[^\s\p{L}\p{M}\p{N}_]/gu;

  function tokenize(text) {
    return String(text).match(TOKEN) || [];
  }

  // Longest common subsequence of two token lists, as a list of edit steps.
  function lcsOps(x, y) {
    const n = x.length;
    const m = y.length;
    const ops = [];
    if (n === 0 || m === 0 || (n + 1) * (m + 1) > MAX_CELLS) {
      for (const s of x) ops.push({ t: "del", s });
      for (const s of y) ops.push({ t: "ins", s });
      return ops;
    }

    const w = m + 1;
    const dp = new Uint16Array((n + 1) * w);
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        dp[i * w + j] =
          x[i - 1] === y[j - 1]
            ? dp[(i - 1) * w + (j - 1)] + 1
            : Math.max(dp[(i - 1) * w + j], dp[i * w + (j - 1)]);
      }
    }

    let i = n;
    let j = m;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && x[i - 1] === y[j - 1]) {
        ops.push({ t: "eq", s: x[i - 1] });
        i--;
        j--;
      } else if (j > 0 && (i === 0 || dp[i * w + (j - 1)] >= dp[(i - 1) * w + j])) {
        ops.push({ t: "ins", s: y[j - 1] });
        j--;
      } else {
        ops.push({ t: "del", s: x[i - 1] });
        i--;
      }
    }
    return ops.reverse();
  }

  function diffTokens(a, b) {
    let start = 0;
    let endA = a.length;
    let endB = b.length;
    while (start < endA && start < endB && a[start] === b[start]) start++;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
      endA--;
      endB--;
    }

    const ops = [];
    for (let i = 0; i < start; i++) ops.push({ t: "eq", s: a[i] });
    for (const op of lcsOps(a.slice(start, endA), b.slice(start, endB))) ops.push(op);
    for (let i = endA; i < a.length; i++) ops.push({ t: "eq", s: a[i] });
    return ops;
  }

  function buildSegments(ops) {
    const segments = [];
    let current = null;
    for (const op of ops) {
      if (op.t === "eq") {
        if (current && current.type === "equal") {
          current.text += op.s;
        } else {
          current = { type: "equal", text: op.s };
          segments.push(current);
        }
      } else {
        if (!current || current.type !== "change") {
          current = { type: "change", removed: "", added: "" };
          segments.push(current);
        }
        if (op.t === "del") current.removed += op.s;
        else current.added += op.s;
      }
    }

    // Two changes with only spaces between them read better as one change ("has a" to "have an").
    const merged = [];
    for (let k = 0; k < segments.length; k++) {
      const seg = segments[k];
      const prev = merged[merged.length - 1];
      const next = segments[k + 1];
      if (
        seg.type === "equal" &&
        /^\s+$/.test(seg.text) &&
        prev && prev.type === "change" &&
        next && next.type === "change"
      ) {
        prev.removed += seg.text + next.removed;
        prev.added += seg.text + next.added;
        k++;
      } else {
        merged.push(seg);
      }
    }

    let id = 0;
    for (const seg of merged) {
      if (seg.type === "change") seg.id = id++;
    }
    return merged;
  }

  function diffText(original, corrected) {
    const a = String(original);
    const b = String(corrected);
    if (a === b) {
      return { segments: a ? [{ type: "equal", text: a }] : [], changes: 0, identical: true };
    }
    const segments = buildSegments(diffTokens(tokenize(a), tokenize(b)));
    const changes = segments.filter((s) => s.type === "change").length;
    return { segments, changes, identical: changes === 0 };
  }

  // Builds the final text. `accepted` can be a Set or array of change ids, or a function
  // (id) => boolean. Leave it out to accept every change. Rejected changes keep the original words.
  function applyChoices(segments, accepted) {
    let isAccepted = () => true;
    if (typeof accepted === "function") isAccepted = accepted;
    else if (accepted && typeof accepted.has === "function") isAccepted = (id) => accepted.has(id);
    else if (Array.isArray(accepted)) isAccepted = (id) => accepted.indexOf(id) !== -1;

    let out = "";
    for (const seg of segments) {
      if (seg.type === "equal") out += seg.text;
      else out += isAccepted(seg.id) ? seg.added : seg.removed;
    }
    return out;
  }

  const api = { tokenize, diffText, applyChoices };

  root.FixIt = root.FixIt || {};
  root.FixIt.diff = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
