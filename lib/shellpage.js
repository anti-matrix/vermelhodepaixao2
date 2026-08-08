/**
 * lib/shellpage.js — The browser terminal page for the vdp shell.
 *
 * Served by the shell endpoint when the URL contains &browser=open:
 *   /api/shell?key=KEY&browser=open
 *
 * The page reads the key from its own URL and calls the API for every
 * command — the API stays stateless; this is a pure client.
 */

export const SHELL_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>vdp shell</title>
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
    caret-color: transparent; padding: 0; margin: 0;
  }
  #cursor { display: inline-block; width: 8px; background: #33ff66;
            animation: blink 1s steps(1) infinite; }
  @keyframes blink { 50% { opacity: 0; } }
  .dim { color: #1d8f3f; }
  .err { color: #ff5a5a; }
</style>
</head>
<body>
<pre id="term"></pre>
<div style="padding: 0 16px 12px;">
  <span>vdp@anti-matrix:~$&nbsp;</span><input id="prompt" autocomplete="off" spellcheck="false">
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

  const out = (text, cls) => {
    const node = document.createElement("div");
    if (cls) node.className = cls;
    node.textContent = text;
    term.appendChild(node);
    term.scrollTop = term.scrollHeight;
  };

  const banner = () => {
    out("");
    out("======================================================================");
    out("vdp shell — vermelhodepaixaox");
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
    try {
      const p = new URLSearchParams({ key, cmd: line });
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

  const commit = () => {
    if (closed) return;
    const line = input.value.trim();
    input.value = "";
    histIdx = -1;
    if (line && hist[hist.length - 1] !== line) hist.push(line);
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
  if (key) exec("whoami");
})();
</script>
</body>
</html>
`;
