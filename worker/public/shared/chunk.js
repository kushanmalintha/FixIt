// FixIt shared logic: splitting text into request-sized chunks.
//
// A plain script (no build step). It adds `FixIt.chunk` to the global object, so it works as a
// browser script, a content script, a service worker (importScripts) and in Node (require).
//
// Splitting never changes the text: joining the chunks always gives back the original exactly.
// Chunks break at paragraph ends first, then sentence ends, then between words.

(function (root) {
  "use strict";

  const MIN_WORDS = 3;
  const MAX_WORDS = 800;
  const MAX_CHARS = 6000;
  const SHORT_SENTENCES = 2;

  // Each separator stays attached to the end of the piece before it.
  const PARAGRAPH_BREAK = /\n[ \t]*\n\s*/g;
  const SENTENCE_BREAK = /[.!?]+["'\u201d\u2019)\]]*\s+/g;
  const WORD_BREAK = /\s+/g;
  const LEVELS = [PARAGRAPH_BREAK, SENTENCE_BREAK, WORD_BREAK];

  function countWords(text) {
    const words = String(text).match(/\S+/g);
    return words ? words.length : 0;
  }

  // Splits text after every separator match. The pieces always join back to the original text.
  function splitKeep(text, separator) {
    const re = new RegExp(separator.source, "g");
    const pieces = [];
    let last = 0;
    let match;
    while ((match = re.exec(text)) !== null) {
      if (match[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      const end = match.index + match[0].length;
      pieces.push(text.slice(last, end));
      last = end;
    }
    if (last < text.length) pieces.push(text.slice(last));
    return pieces;
  }

  function hardSplit(text, maxChars) {
    const parts = [];
    for (let i = 0; i < text.length; i += maxChars) parts.push(text.slice(i, i + maxChars));
    return parts;
  }

  function pack(text, level, limits) {
    const words = countWords(text);
    if (words <= limits.maxWords && text.length <= limits.maxChars) return [text];
    if (level >= LEVELS.length) return hardSplit(text, limits.maxChars);

    const pieces = splitKeep(text, LEVELS[level]);
    if (pieces.length < 2) return pack(text, level + 1, limits);

    const chunks = [];
    let current = "";
    let currentWords = 0;
    const flush = () => {
      if (current) chunks.push(current);
      current = "";
      currentWords = 0;
    };

    for (const piece of pieces) {
      const pieceWords = countWords(piece);
      const pieceFits = pieceWords <= limits.maxWords && piece.length <= limits.maxChars;
      if (!pieceFits) {
        flush();
        for (const part of pack(piece, level + 1, limits)) chunks.push(part);
      } else if (
        currentWords + pieceWords <= limits.maxWords &&
        current.length + piece.length <= limits.maxChars
      ) {
        current += piece;
        currentWords += pieceWords;
      } else {
        flush();
        current = piece;
        currentWords = pieceWords;
      }
    }
    flush();
    return chunks;
  }

  // Splits text into chunks that each fit the request limits (800 words and 6,000 characters
  // by default). Text that already fits comes back as a single chunk.
  function splitIntoChunks(text, options) {
    const opts = options || {};
    const limits = {
      maxWords: opts.maxWords || MAX_WORDS,
      maxChars: opts.maxChars || MAX_CHARS,
    };
    const value = String(text);
    if (!value) return [];
    return pack(value, 0, limits);
  }

  // Leading and trailing whitespace of a chunk. The model may change it, so the apps send the
  // body only and put the original edges back on the corrected text.
  function edges(text) {
    const value = String(text);
    const trimmedStart = value.trimStart();
    const lead = value.slice(0, value.length - trimmedStart.length);
    const body = trimmedStart.trimEnd();
    const trail = trimmedStart.slice(body.length);
    return { lead, body, trail };
  }

  // Returns null when the text can be sent, or a reason: "empty" or "too_short".
  function checkInput(text) {
    const words = countWords(text);
    if (words === 0) return "empty";
    if (words < MIN_WORDS) return "too_short";
    return null;
  }

  function countSentences(text) {
    return splitKeep(String(text).trim(), SENTENCE_BREAK).filter((s) => s.trim()).length;
  }

  // True for one or two sentences that fit a single request. These get the one-click fix.
  function isShortText(text) {
    const value = String(text);
    return (
      countSentences(value) <= SHORT_SENTENCES &&
      countWords(value) <= MAX_WORDS &&
      value.length <= MAX_CHARS
    );
  }

  const api = {
    MIN_WORDS,
    MAX_WORDS,
    MAX_CHARS,
    countWords,
    splitIntoChunks,
    edges,
    checkInput,
    countSentences,
    isShortText,
  };

  root.FixIt = root.FixIt || {};
  root.FixIt.chunk = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
