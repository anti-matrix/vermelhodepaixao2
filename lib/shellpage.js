/**
 * lib/shellpage.js — The browser terminal page for the vdp shell.
 *
 * Served by the shell endpoint when the URL contains &browser=open:
 *   /api/shell?key=KEY&browser=open
 *
 * Reads the key from its own URL and calls the API for every command.
 * Tracks a session cwd client-side (cd, relative paths for dir/cat/edit).
 */

export const SHELL_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>vpx shell</title>
<style>
  html, body { margin: 0; height: 100%; background: #050805; }
  body {
    font: 14px/1.5 Consolas, "Courier New", monospace;
    color: #33ff66;
    display: flex; flex-direction: column;
  }
  #term { flex: 1; overflow-y: auto; padding: 12px 16px; white-space: pre-wrap;
          word-break: break-word; }
  #prompt {
    font: 14px/1.5 Consolas, "Courier New", monospace;
    color: #33ff66; background: transparent; border: 0; outline: none;
    caret-color: #33ff66; padding: 0; margin: 0;
    flex: 1; min-width: 0;
  }
  #inputrow { padding: 0 16px 12px; display: flex; align-items: baseline; }
  #inputrow span { white-space: nowrap; }
  .dim { color: #1d8f3f; }
  .err { color: #ff5a5a; }
</style>
</head>
<body>
<pre id="term"></pre>
<div id="inputrow">
  <span id="ps1">vpx@anti-matrix:/$&nbsp;</span><input id="prompt" autocomplete="off" spellcheck="false">
</div>
<script>
(() => {
  const term = document.getElementById("term");
  const input = document.getElementById("prompt");
  const q = new URLSearchParams(location.search);
  const key = q.get("key") || "";
  const api = location.pathname;
  const hist = [];
  let histIdx = -1;
  let closed = false;
  let cwd = "";
  let pending = null;   // { cmd, path } — multi-line content mode
  let contentLines = [];
  const ps1 = document.getElementById("ps1");

  const updatePrompt = () => {
    ps1.textContent = pending
      ? "> "
      : "vpx@anti-matrix:/" + cwd + "$ ";
  };

  /** Resolve a path argument against the session cwd (cmd-style). */
  const toAbs = (p) => {
    const parts = (p.startsWith("/") ? p : (cwd ? cwd + "/" + p : p)).split("/");
    const out = [];
    for (const s of parts) {
      if (!s || s === ".") continue;
      if (s === "..") out.pop();
      else out.push(s);
    }
    return out.join("/");
  };

  /** Save a raw file via the File System Access API, else plain download. */
  const saveRaw = async (url, name) => {
    try {
      if (window.showSaveFilePicker) {
        const handle = await window.showSaveFilePicker({ suggestedName: name });
        const res = await fetch(url);
        const blob = await res.blob();
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        return;
      }
    } catch (e) {
      if (e.name === "AbortError") return; // user cancelled the picker
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const out = (text, cls) => {
    const node = document.createElement("div");
    if (cls) node.className = cls;
    if (text.includes("raw: ")) {
      for (const part of text.split("\\n")) {
        const m = part.match(/^raw: (.+)$/);
        if (m) {
          const a = document.createElement("a");
          a.href = m[1];
          a.textContent = "download " + m[1].split("/").pop();
          a.style.color = "#33ff66";
          a.addEventListener("click", (ev) => {
            ev.preventDefault();
            saveRaw(a.href, a.textContent.replace(/^download /, ""));
          });
          node.appendChild(a);
        } else {
          node.appendChild(document.createTextNode(part + "\\n"));
        }
      }
    } else {
      node.textContent = text;
    }
    term.appendChild(node);
    term.scrollTop = term.scrollHeight;
  };

  const banner = () => {
    out("");
    out("======================================================================");
    out("vpx shell — vermelhodepaixaox");
    out("======================================================================");
    if (!key) out("No ?key= in this URL — commands will be rejected.", "err");
  };

  const exec = async (line) => {
    if (!line) return;
    out("$ " + line, "dim");

    if (line === "clear" || line === "cls") { term.textContent = ""; banner(); return; }
    if (line === "exit" || line === "quit") {
      out("session closed — you may close this tab.", "dim");
      closed = true;
      return;
    }

    // cd: local navigation (validated against the repo)
    if (line === "cd" || line.startsWith("cd ")) {
      const target = line.slice(3).trim();
      if (!target) { out(cwd ? "/" + cwd : "/"); return; }
      const resolved = toAbs(target);
      try {
        const p = new URLSearchParams({ key, cmd: "dir " + resolved });
        const r = await fetch(api + "?" + p.toString());
        const text = await r.text();
        if (!r.ok || text.includes("not found")) {
          out("cd: " + target + ": no such directory", "err");
          return;
        }
        cwd = resolved;
        updatePrompt();
        out("→ /" + cwd);
      } catch (e) {
        out("cd failed: " + e.message, "err");
      }
      return;
    }

    // Rewrite relative paths for path-taking commands against cwd
    let apiCmd = line;
    const m = line.match(/^(\S+)(?:\s+(.*))?$/);
    if (m && ["dir", "ls", "cat", "edit", "add"].includes(m[1])) {
      const [first, ...others] = m[2] ? m[2].split(/\s+/) : [];
      let pathArg = first ? toAbs(first) : (m[1] === "dir" || m[1] === "ls" ? cwd : "");
      apiCmd = m[1] + (pathArg ? " " + pathArg : "") + (others.length ? " " + others.join(" ") : "");
    }

    try {
      const p = new URLSearchParams({ key, cmd: apiCmd });
      const r = await fetch(api + "?" + p.toString());
      const text = await r.text();
      if (!r.ok) {
        try { out(JSON.stringify(JSON.parse(text), null, 2), "err"); }
        catch { out(text, "err"); }
        return;
      }
      out(text);
    } catch (e) {
      out("request failed: " + e.message, "err");
    }
  };

  /** Upload a local file for add/edit; keeps its extension on the path. */
  const uploadPrompt = (cmd, pathArg) => {
    const pick = document.createElement("input");
    pick.type = "file";
    pick.addEventListener("change", async () => {
      const file = pick.files && pick.files[0];
      if (!file) return;
      const ext = (file.name.match(/\.[^./\\]+$/) || [""])[0];
      let p = toAbs(pathArg);
      if (ext && !p.split("/").pop().includes(".")) p += ext;
      out("uploading " + file.name + " → " + p + " ...", "dim");
      try {
        const text = await file.text();
        const content = text.replace(/\r?\n/g, "\\n");
        const r = await fetch(api + "?key=" + encodeURIComponent(key), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cmd: cmd + " " + p + " " + content }),
        });
        const res = await r.text();
        if (!r.ok) {
          try { out(JSON.stringify(JSON.parse(res), null, 2), "err"); }
          catch { out(res, "err"); }
          return;
        }
        out(res);
      } catch (e) {
        out("upload failed: " + e.message, "err");
      }
      input.focus();
    });
    pick.addEventListener("cancel", () => {
      pending = { cmd, path: pathArg };
      contentLines = [];
      out("(content mode — paste lines, end with a line containing only '.')", "dim");
      updatePrompt();
      input.focus();
    });
    pick.click();
  };

  const commit = () => {
    if (closed) return;
    const raw = input.value;
    input.value = "";
    histIdx = -1;

    if (pending) {
      if (raw.trim() === ".") {
        const apiCmd = pending.cmd + " " + pending.path + " " + contentLines.join("\\\\n");
        pending = null;
        contentLines = [];
        updatePrompt();
        exec(apiCmd);
      } else {
        contentLines.push(raw);
        out("  " + raw, "dim");
      }
      return;
    }

    const line = raw.trim();
    if (line && hist[hist.length - 1] !== line) hist.push(line);

    // add/edit <path> with no content → pick a local file to upload
    const mm = line.match(/^(add|edit)\s+(\S+)$/);
    if (mm) {
      uploadPrompt(mm[1], mm[2]);
      return;
    }

    exec(line);
  };

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); commit(); }
    else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!hist.length) return;
      histIdx = histIdx < 0 ? hist.length - 1 : Math.max(0, histIdx - 1);
      input.value = hist[histIdx];
    }
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (histIdx < 0) return;
      histIdx++;
      input.value = histIdx < hist.length ? hist[histIdx] : "";
      if (histIdx >= hist.length) histIdx = -1;
    }
    else if (e.key === "l" && e.ctrlKey) { e.preventDefault(); term.textContent = ""; banner(); }
  });

  document.addEventListener("click", () => input.focus());
  input.focus();

  banner();
})();
</script>
</body>
</html>
`;
