#!/usr/bin/env node
/**
 * scripts/shell.js — Interactive shell for /api/logs
 *
 * Usage:
 *   node scripts/shell.js            # prompts for the API key
 *   node scripts/shell.js <API_KEY>  # key passed as argument
 *
 * Commands: help, whoami, usersid, userid=<id>, user <id>, flat,
 *           keys, field <path> [value <val>], key <newkey>, clear, exit
 */

import { createInterface } from "node:readline";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { stdin, stdout } from "node:process";

const BASE = "https://vermelhodepaixaox.vercel.app/api/logs";
const SEP  = "-".repeat(70);
const isTTY = !!stdin.isTTY;
const SKIP_TREE = new Set(["node_modules", ".git"]);

const HELP = [
  "",
  "Commands:",
  "  help                       show this help",
  "  whoami                     show API key acceptance + access header",
  "  usersid                    list all userIds (JSON)",
  "  userid=<id>                show one user's record",
  "  user <id>                  same as userid=<id>",
  "  flat                       all users, unwrapped",
  "  keys                       all key paths",
  "  tree                       show all files in the root directory",
  "  field <path>               distinct values of a field",
  "  field <path> value <val>   filter records by field value",
  "  key <newkey>               switch API key",
  "  clear                      clear screen",
  "  exit / quit                leave the shell",
  "",
].join("\n");

function parseBody(text) {
  const idx = text.indexOf(SEP);
  if (idx === -1) return null;
  try { return JSON.parse(text.slice(idx + SEP.length).trim()); }
  catch { return null; }
}

async function call(key, params = {}) {
  const qs = new URLSearchParams({ key, ...params });
  const res = await fetch(`${BASE}?${qs}`);
  return { status: res.status, text: await res.text() };
}

function print(res) {
  if (res.status !== 200) {
    console.log(`HTTP ${res.status}: ${res.text}`);
    return false;
  }
  console.log(res.text);
  return true;
}

const rl = createInterface({ input: stdin, output: stdout, terminal: isTTY });
rl.setPrompt("vdp> ");

let key = process.argv[2] || null;
let chain = Promise.resolve();

function enqueue(fn) { chain = chain.then(fn); }
function prompt() { if (isTTY) rl.prompt(); }

async function verifyAndSet(k) {
  const res = await call(k, { userId: "__verify__" });
  if (res.status === 200) {
    key = k;
    console.log(res.text);
    return true;
  }
  console.log(`HTTP ${res.status}: ${res.text}`);
  return false;
}

async function walkTree(dir, prefix, lines, isRoot) {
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

async function handle(line) {
  const [cmd, ...rest] = line.split(/\s+/);

  if (cmd === "exit" || cmd === "quit") { rl.close(); return; }
  if (cmd === "help" || cmd === "?") { console.log(HELP); return; }
  if (cmd === "clear" || cmd === "cls") { console.clear(); return; }

  if (cmd === "key") {
    const k = rest[0];
    if (!k) { console.log("Usage: key <newkey>"); return; }
    if (await verifyAndSet(k)) console.log("Key switched.");
    return;
  }

  if (cmd === "whoami") {
    print(await call(key, { userId: "__verify__" }));
    return;
  }

  if (cmd === "usersid") {
    const res = await call(key, { flat: "true" });
    if (res.status !== 200) { console.log(`HTTP ${res.status}: ${res.text}`); return; }
    const ids = (parseBody(res.text)?.logs ?? []).map(u => u.userId).filter(Boolean);
    console.log(JSON.stringify(ids));
    console.log(`${ids.length} userIds`);
    return;
  }

  if (cmd === "flat") { print(await call(key, { flat: "true" })); return; }
  if (cmd === "keys") { print(await call(key, { keys: "true" })); return; }

  if (cmd === "tree") {
    const root = process.cwd();
    const lines = [root];
    await walkTree(root, "", lines, true);
    console.log(lines.join("\n"));
    return;
  }

  if (cmd === "user" || cmd === "userid" || line.startsWith("userid=")) {
    let id = rest[0];
    if (line.startsWith("userid=")) id = line.slice("userid=".length).trim();
    if (!id) { console.log("Usage: userid=<id>  |  user <id>"); return; }
    print(await call(key, { userId: id, flat: "true" }));
    return;
  }

  if (cmd === "field") {
    const path = rest[0];
    if (!path) { console.log("Usage: field <path> [value <val>]"); return; }
    const vIdx = rest.indexOf("value");
    const params = { field: path };
    if (vIdx !== -1 && rest[vIdx + 1]) params.value = rest[vIdx + 1];
    print(await call(key, params));
    return;
  }

  console.log(`Unknown command: '${cmd}' — type 'help' for commands.`);
}

rl.on("line", line => {
  enqueue(async () => {
    if (!key) {
      if (!(await verifyAndSet(line.trim()))) {
        console.log("Try again with a valid key.");
        if (isTTY) process.stdout.write("API key: ");
      }
    } else {
      await handle(line.trim());
    }
    prompt();
  });
});

rl.on("close", () => chain.then(() => process.exit(0)));

if (!key) process.stdout.write("API key: ");
else prompt();
