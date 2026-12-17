// FixIt toolbar popup: paste text, fix it, review the changes, copy the result.

(function () {
  "use strict";

  const input = document.getElementById("input");
  const fixButton = document.getElementById("fix");
  const status = document.getElementById("status");
  const result = document.getElementById("result");

  document.getElementById("settings").addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
  });
  fixButton.addEventListener("click", fix);
  input.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") fix();
  });

  function setStatus(text, className) {
    status.className = "fi-msg" + (className ? " " + className : "");
    status.textContent = text;
  }

  function showError(code) {
    const info = FixIt.ui.errorInfo(code);
    setStatus(info.message, "fi-error");
    result.replaceChildren();
    if (info.settings) {
      const row = document.createElement("div");
      row.className = "fi-row";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "fi-btn primary";
      button.textContent = "Open settings";
      button.addEventListener("click", () => chrome.runtime.openOptionsPage());
      row.appendChild(button);
      result.appendChild(row);
    }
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
      reply = await chrome.runtime.sendMessage({ type: "fix", text });
    } catch (error) {
      reply = { ok: false, error: "unknown" };
    }
    fixButton.disabled = false;

    if (!reply || !reply.ok) return showError(reply ? reply.error : "unknown");

    const diff = FixIt.diff.diffText(text, reply.text);
    if (diff.identical) {
      setStatus("No mistakes found.", "fi-ok");
      return;
    }

    // Changes to names and to the user's own words start out kept as written.
    const held = FixIt.words.protectedIds(diff.segments, reply.keep);

    const parts = [diff.changes + (diff.changes === 1 ? " change." : " changes.")];
    parts.push("Click a change to keep your original words.");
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
      onReject: async (segment) => {
        const word = FixIt.words.singleWord(segment && segment.removed);
        if (!word) return;
        try {
          const answer = await chrome.runtime.sendMessage({ type: "learn", word });
          if (answer && answer.added) {
            learned.textContent = "FixIt will now keep \u201c" + word + "\u201d as written.";
            learned.hidden = false;
          }
        } catch (error) {
          // Learning is optional.
        }
      },
    });
    const row = document.createElement("div");
    row.className = "fi-row";

    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "fi-btn primary";
    copy.textContent = "Copy";
    copy.addEventListener("click", async () => {
      const ok = await FixIt.ui.copyText(review.getText());
      copy.textContent = ok ? "Copied" : "Copy failed";
      setTimeout(() => {
        copy.textContent = "Copy";
      }, 1500);
    });

    const acceptAll = document.createElement("button");
    acceptAll.type = "button";
    acceptAll.className = "fi-btn";
    acceptAll.textContent = "Accept all";
    acceptAll.addEventListener("click", () => review.setAll(true));

    row.append(copy, acceptAll);
    result.append(learned, review.element, row);
  }
})();
