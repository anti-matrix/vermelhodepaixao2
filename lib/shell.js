/**
 * lib/shell.js — The vdp API shell engine.
 *
 * Both /api/logs and /api/shell are thin wrappers around createShellHandler().
 * With a valid key you land on the shell:
 *   ?key=KEY                → shell banner + help
 *   ?key=KEY&cmd=usersid    → run one command
 *   ?key=KEY&cmd=help       → command list
 *   POST {"commands":[...]} → run several commands
 * Legacy query params (flat, keys, userId, field, tree) still work.
 */

import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { requireApiKey } from "./auth.js";
import { SHELL_PAGE } from "./shellpage.js";

// API owner shown in the access-granted message.
export const OWNER = process.env.VPX_OWNER || "anti-matrix";

// Directories skipped by the tree command.
export const SKIP_TREE = new Set(["node_modules", ".git"]);

const LEGACY_PARAMS = ["userId", "field", "flat", "keys", "tree"];

export const HELP = [
  "",
  "vdp shell — commands (append &cmd=<command> to the URL, or POST {\"commands\":[...]}):",
  "  help / ?                    show this help",
  "  whoami                      show key acceptance + access header",
  "  usersid                     list all userIds (JSON)",
  "  userid=<id> | user <id>     show one user's record",
  "  flat                        all users, unwrapped",
  "  keys                        all key paths",
  "  tree                        all files in the root directory",
  "  field <path> [value <val>]  field values or filtered records",
  "",
].join("\n");

/** Accept "true", "1", "yes", "on" or a bare flag (?flat) as true. */
export function toBool(v) {
  if (v == null) return false;
  if (typeof v === "boolean") return v;
  return ["true", "1", "yes", "on", ""].includes(String(v).toLowerCase());
}

/** The access-granted block every response leads with. */
export function accessHeader() {
  return {
    message  : `API key accepted. USER @${OWNER} authorized.`,
    granted  : true,
    owner    : OWNER,
    grantedAt: new Date().toISOString(),
  };
}

/** Render the payload as human-readable text (title, header, pretty body). */
export function renderPretty(payload) {
  const { message, granted, owner, grantedAt, count, ...data } = payload;
  const header = ["granted", "owner", "grantedAt", "count"]
    .map(k => `${k.padEnd(10)}: ${payload[k]}`);

  const keys = Object.keys(data);
  let body = null;
  if (keys.length === 1 && typeof data[keys[0]] === "string") {
    body = data[keys[0]]; // raw text body (tree, help, ...)
  } else if (keys.length) {
    body = JSON.stringify(data, null, 2);
  }

  const lines = [
    "=".repeat(70),
    message || "API response",
    "=".repeat(70),
    ...header,
  ];
  if (body !== null) lines.push("-".repeat(70), body);
  return lines.join("\n");
}

/** Walk a directory tree (dirs first, then files, alphabetical). */
export async function walkTree(dir, prefix, lines, isRoot) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); }
  catch { return; }

  const dirs  = entries.filter(e => e.isDirectory() && !SKIP_TREE.has(e.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  const files = entries.filter(e => e.isFile())
    .sort((a, b) => a.name.localeCompare(b.name));

  const all = [...dirs, ...files];
  for (let i = 0; i < all.length; i++) {
    const e = all[i];
    const last = i === all.length - 1;
    lines.push((isRoot ? "" : prefix) + (last ? "└── " : "├── ") + e.name);
    if (e.isDirectory()) {
      await walkTree(join(dir, e.name), prefix + (last ? "    " : "│   "), lines, false);
    }
  }
}

function collectKeys(obj, prefix = "") {
  return Object.entries(obj || {}).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" && !Array.isArray(v)
      ? collectKeys(v, path)
      : [path];
  });
}

/**
 * Build a response payload from logs + query params
 * (supports userId, field [value], flat, keys, tree).
 */
export async function buildPayload(a, logs, params) {
  const { userId, field, value, flat, keys, tree } = params;
  let result = logs;

  if (userId)
    result = result.filter(e => e.user?.userId === String(userId).trim());

  if (field) {
    const parts = String(field).split(".");
    const get   = o => parts.reduce((acc, k) => acc?.[k], o);

    if (value !== undefined) {
      const want = String(value).toLowerCase();
      result = result.filter(e => {
        const got = get(e.user);
        return got !== undefined && String(got).toLowerCase() === want;
      });
    } else {
      const values = [...new Set(
        result
          .map(e => get(e.user))
          .filter(v => v !== undefined)
          .map(v => (typeof v === "object" && v !== null ? JSON.stringify(v) : String(v)))
      )].sort();
      return { ...a, count: values.length, values };
    }
  }

  if (toBool(tree)) {
    const lines = [process.cwd()];
    await walkTree(process.cwd(), "", lines, true);
    return { ...a, count: lines.length - 1, tree: lines.join("\n") };
  }

  if (toBool(keys)) {
    const allKeys = [...new Set(result.flatMap(e => collectKeys(e.user)))].sort();
    return { ...a, count: allKeys.length, keys: allKeys };
  }

  if (toBool(flat)) {
    return { ...a, count: result.length, logs: result.map(e => e.user) };
  }

  return { ...a, count: result.length, logs: result };
}

/** Execute one shell command line against a fetched logs array. */
export async function runCommand(logs, line) {
  const [cmd, ...rest] = line.split(/\s+/);
  const a = accessHeader();

  if (!cmd) return "";
  if (cmd === "help" || cmd === "?") return HELP;
  if (cmd === "exit" || cmd === "quit" || cmd === "clear" || cmd === "cls") {
    return "Stateless shell — every request is a fresh session.";
  }

  if (cmd === "whoami") {
    return renderPretty({ ...a, count: logs.length });
  }

  if (cmd === "usersid") {
    const p = await buildPayload(a, logs, { flat: "true" });
    const ids = p.logs.map(u => u.userId).filter(Boolean);
    return renderPretty({ ...a, count: ids.length, userIds: ids })
      + "\n" + `${ids.length} userIds`;
  }

  if (cmd === "user" || cmd === "userid" || line.startsWith("userid=")) {
    let id = rest[0];
    if (line.startsWith("userid=")) id = line.slice("userid=".length).trim();
    if (!id) return "Usage: userid=<id>  |  user <id>";
    return renderPretty(await buildPayload(a, logs, { userId: id, flat: "true" }));
  }

  if (cmd === "flat") return renderPretty(await buildPayload(a, logs, { flat: "true" }));
  if (cmd === "keys") return renderPretty(await buildPayload(a, logs, { keys: "true" }));
  if (cmd === "tree") return renderPretty(await buildPayload(a, logs, { tree: "true" }));

  if (cmd === "field") {
    const path = rest[0];
    if (!path) return "Usage: field <path> [value <val>]";
    const vIdx = rest.indexOf("value");
    const params = { field: path };
    if (vIdx !== -1 && rest[vIdx + 1]) params.value = rest[vIdx + 1];
    return renderPretty(await buildPayload(a, logs, params));
  }

  return `Unknown command: '${cmd}' — use 'help'.`;
}

/**
 * Build the full shell endpoint handler around a Redis client.
 *
 * opts.mode:
 *   "shell" (default) — landing shows the shell banner + help
 *   "logs"            — landing shows the formatted JSON of all logs
 * Commands (?cmd= / POST), legacy params and ?browser=open work in both.
 */
export function createShellHandler(kv, opts = {}) {
  const mode = opts.mode === "logs" ? "logs" : "shell";
  return requireApiKey(async function handler(req, res) {
    if (!["GET", "POST"].includes(req.method)) {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }

    const sendText = text => {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.status(200).send(text);
    };

    // ── Browser mode: ?key=KEY&browser=open → the terminal page ──
    if (req.method === "GET" && req.query?.browser === "open") {
      const ua = String(req.headers?.["user-agent"] || "").toLowerCase();
      const isBrowser = /mozilla|chrome|safari|firefox|edg|opera|webkit|vivaldi|android|iphone|ipad/i.test(ua);

      if (!isBrowser) {
        const proto = req.headers?.["x-forwarded-proto"] || "https";
        const host  = req.headers?.["host"] || "vermelhodepaixaox.vercel.app";
        const url   = `${proto}://${host}${req.url}`;
        sendText([
          "vdp shell is a browser terminal — open it in your browser:",
          "",
          "  " + url,
          "",
          "(curl receives this message; browsers get the interactive page.)",
        ].join("\n"));
        return;
      }

      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.status(200).send(SHELL_PAGE);
      return;
    }

    try {
      const userIds = await kv.smembers("userIds");
      const users = userIds && userIds.length
        ? await Promise.all(userIds.map(id => kv.get(`user:${id}`)))
        : [];
      const logs = users.filter(Boolean).map(u => ({ user: u }));

      // ── Command mode (curl-style shell) ─────────────
      let lines = [];
      if (req.method === "GET" && req.query?.cmd) {
        lines = [String(req.query.cmd)];
      } else if (req.method === "POST") {
        const body = req.body;
        if (typeof body === "string") {
          lines = body.split("\n");
        } else if (body && Array.isArray(body.commands)) {
          lines = body.commands.map(String);
        } else if (body && typeof body.cmd === "string") {
          lines = [body.cmd];
        }
      }

      if (lines.length) {
        const outputs = [];
        for (const line of lines) {
          const out = await runCommand(logs, line.trim());
          if (out) outputs.push(lines.length > 1 ? `$ ${line.trim()}\n${out}` : out);
        }
        sendText(outputs.join("\n\n"));
        return;
      }

      // ── Legacy param mode (?flat=true, ?userId=…, …) ─
      if (LEGACY_PARAMS.some(k => req.query[k] !== undefined)) {
        const payload = await buildPayload(accessHeader(), logs, req.query);
        sendText(renderPretty(payload));
        return;
      }

      // ── Landing: no params → mode decides ──────────
      if (mode === "logs") {
        const payload = await buildPayload(accessHeader(), logs, req.query);
        sendText(renderPretty(payload));
        return;
      }
      sendText(renderPretty({ ...accessHeader(), count: logs.length, help: HELP }));
    } catch (err) {
      console.error("[api/shell] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });
}
