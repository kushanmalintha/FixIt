// FixIt content script.
//
// It is injected on demand (never on page load) when the user starts a fix from the right-click
// menu or the shortcut. It reads the selected text, asks the background script for the fix,
// and shows the result in a small panel next to the selection.
//
//   one or two sentences -> replaced at once, with an Undo button for 8 seconds
//   longer text          -> review panel: click a change to keep the original, then Apply or Copy
//   read-only text       -> review panel with Copy only, since the page text cannot be replaced
//
// The panel lives in a closed shadow root so the page's own styles cannot break it, and all text
// is inserted as plain text, never as HTML.

(function () {
  "use strict";
  if (globalThis.__fixit) return;

  const UNDO_MS = 8000;
  const FIELD_TYPES = new Set(["", "text", "search", "url", "tel", "email"]);

  let panel = null; // the open panel, if any
  let runId = 0; // changes on every run and close, so late replies are ignored
  let applying = false; // true while FixIt itself edits the page
  let dirty = false; // true once the page is edited after a fix, which disables Undo

  document.addEventListener("input", () => {
    if (!applying) dirty = true;
  }, true);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && panel) closePanel();
  }, true);

  // ------------------------------------------------------------ reading the selection

  function activeElement() {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    return el;
  }

  // The outermost editable element that holds a node, or null when the node is not editable.
  function editingHost(node) {
    let el = node && node.nodeType === 1 ? node : node && node.parentElement;
    if (!el || !el.isContentEditable) return null;
    while (el.parentElement && el.parentElement.isContentEditable) el = el.parentElement;
    return el;
  }

  // What the user selected: a text field, an editable area, plain page text, or a password field.
  function getTarget() {
    const el = activeElement();

    if (el && el.tagName === "INPUT" && (el.getAttribute("type") || "").toLowerCase() === "password") {
      return { kind: "password" };
    }

    const isField =
      el &&
      (el.tagName === "TEXTAREA" ||
        (el.tagName === "INPUT" && FIELD_TYPES.has((el.getAttribute("type") || "").toLowerCase())));
    if (isField) {
      let start = null;
      let end = null;
      try {
        start = el.selectionStart;
        end = el.selectionEnd;
      } catch (error) {
        // Some input types have no selection.
      }
      if (typeof start === "number" && typeof end === "number" && end > start) {
        return {
          kind: "field",
          el,
          start,
          end,
          text: el.value.slice(start, end),
          rect: el.getBoundingClientRect(),
        };
      }
    }

    const selection = document.getSelection();
    if (selection && selection.rangeCount && !selection.isCollapsed) {
      const text = selection.toString();
      if (text.trim()) {
        const range = selection.getRangeAt(0).cloneRange();
        const host = editingHost(range.commonAncestorContainer);
        return {
          kind: host ? "editable" : "readonly",
          host,
          range,
          text,
          rect: range.getBoundingClientRect(),
        };
      }
    }
    return null;
  }

  // Tells the background script whether this frame holds a selection.
  function probe() {
    const target = getTarget();
    return {
      has: !!target && target.kind !== "password",
      password: !!target && target.kind === "password",
      focused: document.hasFocus(),
    };
  }

  // ------------------------------------------------------------ changing the page

  // Returns { ok: true, method } or { ok: false, reason }.
  function applyText(target, newText) {
    dirty = false;
    applying = true;
    try {
      if (target.kind === "field") return applyToField(target, newText);
      if (target.kind === "editable") return applyToEditable(target, newText);
      return { ok: false, reason: "readonly" };
    } finally {
      applying = false;
    }
  }

  // Typing-style insertion keeps the browser's own Ctrl+Z working. If it is refused, the text is
  // set directly instead.
  function applyToField(target, newText) {
    const el = target.el;
    if (!el.isConnected || el.value.slice(target.start, target.end) !== target.text) {
      return { ok: false, reason: "changed" };
    }
    el.focus();
    el.setSelectionRange(target.start, target.end);

    let done = false;
    try {
      done = document.execCommand("insertText", false, newText);
    } catch (error) {
      done = false;
    }
    if (done && el.value.slice(target.start, target.start + newText.length) === newText) {
      return { ok: true, method: "native" };
    }

    if (el.value.slice(target.start, target.end) === target.text) {
      el.setRangeText(newText, target.start, target.end, "end");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return { ok: true, method: "range" };
    }
    return { ok: false, reason: "changed" };
  }

  function applyToEditable(target, newText) {
    const host = target.host;
    if (!host || !host.isConnected) return { ok: false, reason: "changed" };
    host.focus();
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(target.range);
    if (selection.toString() !== target.text) return { ok: false, reason: "changed" };

    let done = false;
    try {
      done = document.execCommand("insertText", false, newText);
    } catch (error) {
      done = false;
    }
    return done ? { ok: true, method: "native" } : { ok: false, reason: "failed" };
  }

  // Undo only works until the page is edited again. After that, the browser's own Ctrl+Z is the way.
  function undoApply(target, applied, original, newText) {
    if (dirty) return false;
    applying = true;
    try {
      if (applied.method === "native") {
        (target.el || target.host).focus();
        return document.execCommand("undo");
      }
      target.el.setRangeText(original, target.start, target.start + newText.length, "end");
      target.el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    } catch (error) {
      return false;
    } finally {
      applying = false;
    }
  }

  // ------------------------------------------------------------ the panel

  function openPanel(css, rect) {
    closePanel();

    const host = document.createElement("div");
    host.setAttribute("data-fixit", "");
    host.style.setProperty("all", "initial");
    host.style.setProperty("position", "fixed");
    host.style.setProperty("z-index", "2147483647");
    host.style.setProperty("top", "0");
    host.style.setProperty("left", "0");

    const root = host.attachShadow({ mode: "closed" });
    try {
      // A constructed style sheet is not blocked by a page's content security policy.
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      root.adoptedStyleSheets = [sheet];
    } catch (error) {
      const style = document.createElement("style");
      style.textContent = css;
      root.appendChild(style);
    }

    const el = document.createElement("div");
    el.className = "fi-panel";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "FixIt");
    // Keep the page's selection and focus while the user clicks in the panel.
    el.addEventListener("mousedown", (event) => event.preventDefault());

    const head = document.createElement("div");
    head.className = "fi-head";
    const title = document.createElement("span");
    title.className = "fi-title";
    title.textContent = "FixIt";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "fi-close";
    close.setAttribute("aria-label", "Close");
    close.textContent = "\u00d7";
    close.addEventListener("click", closePanel);
    head.append(title, close);

    const body = document.createElement("div");
    body.className = "fi-body";
    const actions = document.createElement("div");
    actions.className = "fi-actions";

    el.append(head, body, actions);
    root.appendChild(el);
    (document.body || document.documentElement).appendChild(host);

    panel = { host, el, body, actions, rect, timer: null };
    return panel;
  }

  function closePanel() {
    runId++;
    if (!panel) return;
    clearTimeout(panel.timer);
    panel.host.remove();
    panel = null;
  }

  function autoClose(p, ms) {
    clearTimeout(p.timer);
    p.timer = setTimeout(() => {
      if (panel === p) closePanel();
    }, ms);
  }

  function makeButton(def) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "fi-btn" + (def.primary ? " primary" : "");
    button.textContent = def.label;
    button.addEventListener("click", () => def.onClick(button));
    return button;
  }

  function line(text, className) {
    const div = document.createElement("div");
    div.className = className || "fi-msg";
    div.textContent = text;
    return div;
  }

  function setContent(p, nodes, buttons) {
    clearTimeout(p.timer);
    p.body.replaceChildren(...nodes);
    p.actions.replaceChildren(...buttons.map(makeButton));
    reposition(p);
  }

  function reposition(p) {
    const margin = 8;
    const width = p.el.offsetWidth;
    const height = p.el.offsetHeight;
    const rect = p.rect;
    const hasRect = rect && (rect.width > 0 || rect.height > 0);

    let left = hasRect ? rect.left : margin;
    let top = hasRect ? rect.bottom + margin : margin;
    if (top + height > window.innerHeight - margin) {
      const above = (hasRect ? rect.top : 0) - margin - height;
      top = above >= margin ? above : Math.max(margin, window.innerHeight - height - margin);
    }
    left = Math.min(Math.max(margin, left), Math.max(margin, window.innerWidth - width - margin));

    p.el.style.left = left + "px";
    p.el.style.top = top + "px";
  }

  // ------------------------------------------------------------ the flow

  function showBusy(p) {
    const row = document.createElement("div");
    row.className = "fi-busy";
    const spinner = document.createElement("span");
    spinner.className = "fi-spin";
    const label = document.createElement("span");
    label.textContent = "Fixing...";
    row.append(spinner, label);
    setContent(p, [row], []);
  }

  function showError(css, target, p, code) {
    const info = FixIt.ui.errorInfo(code);
    const buttons = [];
    if (info.retry) buttons.push({ label: "Retry", primary: true, onClick: () => run(css, target) });
    if (info.settings) {
      buttons.push({
        label: "Open settings",
        primary: true,
        onClick: () => chrome.runtime.sendMessage({ type: "open-options" }),
      });
    }
    buttons.push({ label: "Close", onClick: closePanel });
    setContent(p, [line(info.message, "fi-msg fi-error")], buttons);
  }

  // Adds the small lines under a result: backup service used, and the daily allowance left.
  function addNotes(nodes, info) {
    for (const note of FixIt.ui.statusNotes(info)) {
      nodes.push(line(note.text, "fi-note" + (note.warn ? " fi-warn" : "")));
    }
  }

  function showApplied(css, target, p, applied, original, newText, info) {
    const nodes = [line("Fixed.", "fi-msg fi-ok")];
    addNotes(nodes, info);

    const buttons = [
      {
        label: "Undo",
        onClick: () => {
          if (undoApply(target, applied, original, newText)) {
            setContent(p, [line("Undone.")], [{ label: "Close", onClick: closePanel }]);
            autoClose(p, 2000);
          } else {
            setContent(
              p,
              [line("The text was edited since. Press Ctrl+Z to undo.")],
              [{ label: "Close", onClick: closePanel }]
            );
          }
        },
      },
      { label: "Close", onClick: closePanel },
    ];
    setContent(p, nodes, buttons);
    autoClose(p, UNDO_MS);
  }

  // The user kept an original word. The background script counts it and may add it to the list.
  function learnFrom(segment, learned, p) {
    const word = FixIt.words.singleWord(segment && segment.removed);
    if (!word) return;
    chrome.runtime.sendMessage({ type: "learn", word }).then(
      (reply) => {
        if (!reply || !reply.added) return;
        learned.textContent = "FixIt will now keep \u201c" + word + "\u201d as written.";
        learned.hidden = false;
        reposition(p);
      },
      () => {}
    );
  }

  function showReview(css, target, p, diff, info, notice) {
    // Changes to names and to the user's own words start out kept as written.
    const held = FixIt.words.protectedIds(diff.segments, info && info.keep);
    const learned = line("", "fi-note");
    learned.hidden = true;
    const review = FixIt.ui.createReview(diff.segments, undefined, undefined, {
      initialRejected: held,
      onReject: (segment) => learnFrom(segment, learned, p),
    });
    const canReplace = target.kind !== "readonly";

    const nodes = [];
    if (notice) nodes.push(line(notice, "fi-note fi-warn"));
    nodes.push(
      line(
        diff.changes + (diff.changes === 1 ? " change." : " changes.") +
          " Click a change to keep your original words.",
        "fi-note"
      )
    );
    if (held.size) {
      nodes.push(
        line(
          held.size + (held.size === 1 ? " change was" : " changes were") +
            " kept as you wrote it (a name or one of your words). Click to use the fix.",
          "fi-note"
        )
      );
    }
    addNotes(nodes, info);
    nodes.push(learned);
    nodes.push(review.element);

    const buttons = [];
    if (canReplace) {
      buttons.push({
        label: "Apply",
        primary: true,
        onClick: () => {
          const finalText = review.getText();
          const applied = applyText(target, finalText);
          if (applied.ok) {
            showApplied(css, target, p, applied, target.text, finalText, info);
          } else {
            FixIt.ui.copyText(finalText);
            showReview(css, target, p, diff, info, "The text changed, so it could not be replaced. The fixed text was copied instead.");
          }
        },
      });
    }
    buttons.push({ label: "Accept all", onClick: () => review.setAll(true) });
    buttons.push({
      label: "Copy",
      primary: !canReplace,
      onClick: async (button) => {
        const ok = await FixIt.ui.copyText(review.getText());
        button.textContent = ok ? "Copied" : "Copy failed";
        setTimeout(() => {
          button.textContent = "Copy";
        }, 1500);
      },
    });
    buttons.push({ label: "Close", onClick: closePanel });
    setContent(p, nodes, buttons);
  }

  function handleResult(css, target, p, result) {
    if (!result.ok) return showError(css, target, p, result.error);

    const diff = FixIt.diff.diffText(target.text, result.text);
    if (diff.identical) {
      setContent(p, [line("No mistakes found.", "fi-msg fi-ok")], [{ label: "Close", onClick: closePanel }]);
      autoClose(p, 2500);
      return;
    }

    if (target.kind !== "readonly" && FixIt.chunk.isShortText(target.text)) {
      // On the one-click path, changes to names and the user's own words are simply not applied.
      const held = FixIt.words.protectedIds(diff.segments, result.keep);
      const newText = held.size ? FixIt.diff.applyChoices(diff.segments, (id) => !held.has(id)) : result.text;
      if (newText === target.text) {
        setContent(p, [line("No mistakes found.", "fi-msg fi-ok")], [{ label: "Close", onClick: closePanel }]);
        autoClose(p, 2500);
        return;
      }
      const applied = applyText(target, newText);
      if (applied.ok) {
        return showApplied(css, target, p, applied, target.text, newText, result);
      }
      return showReview(css, target, p, diff, result, "The text changed, so it could not be replaced. Copy the result instead.");
    }
    showReview(css, target, p, diff, result);
  }

  function run(css, target) {
    const p = openPanel(css, target.rect); // closes any old panel first
    const id = ++runId;

    const problem = FixIt.chunk.checkInput(target.text);
    if (problem) return showError(css, target, p, problem);

    showBusy(p);
    chrome.runtime.sendMessage({ type: "fix", text: target.text }).then(
      (result) => {
        if (id === runId && panel === p) handleResult(css, target, p, result || { ok: false, error: "unknown" });
      },
      () => {
        if (id === runId && panel === p) showError(css, target, p, "unknown");
      }
    );
  }

  // Called by the background script.
  function start(css) {
    const target = getTarget();
    if (!target) return hint(css, "Select some text first.");
    if (target.kind === "password") return hint(css, "FixIt doesn't work in password fields.");
    run(css, target);
  }

  function hint(css, message) {
    const width = Math.min(380, window.innerWidth - 16);
    const p = openPanel(css, {
      left: (window.innerWidth - width) / 2,
      top: 16,
      bottom: 16,
      width: 1,
      height: 1,
    });
    setContent(p, [line(message)], [{ label: "Close", onClick: closePanel }]);
    autoClose(p, 3500);
  }

  globalThis.__fixit = { probe, start, hint };
})();
