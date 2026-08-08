#!/usr/bin/env node

const BASE = "https://vermelhodepaixaox.vercel.app/api/logs";

const args = process.argv.slice(2);
const key = args[0];
if (!key) {
  console.error("Usage: node scripts/api.js <API_KEY> [command...]");
  process.exit(1);
}

const params = { key };
const rest = args.slice(1);

for (let i = 0; i < rest.length; i++) {
  const c = rest[i];
  if (c === "logs") {
    // default view, nothing to set
  } else if (c === "flat") {
    params.flat = "true";
  } else if (c === "keys") {
    params.keys = "true";
  } else if (c === "user") {
    params.userId = rest[++i];
    if (!params.userId) { console.error("Missing value for 'user'"); process.exit(1); }
  } else if (c === "field") {
    params.field = rest[++i];
    if (!params.field) { console.error("Missing value for 'field'"); process.exit(1); }
  } else if (c === "value") {
    params.value = rest[++i];
    if (!params.value) { console.error("Missing value for 'value'"); process.exit(1); }
  } else {
    console.error(`Unknown command: '${c}'`);
    process.exit(1);
  }
}

const qs = new URLSearchParams(params).toString();

async function main() {
  const res = await fetch(`${BASE}?${qs}`);
  const text = await res.text();

  let data;
  try { data = JSON.parse(text); } catch { console.error(text); process.exit(1); }

  if (!res.ok) {
    console.error(`HTTP ${res.status}: ${data.error || text}`);
    process.exit(1);
  }

  const { message, granted, owner, grantedAt, count, ...body } = data;

  console.log("=".repeat(70));
  console.log(message || "API response");
  console.log("=".repeat(70));

  const header = [
    ["granted"   , granted],
    ["owner"     , owner],
    ["grantedAt" , grantedAt],
    ["count"     , count],
  ].filter(([, v]) => v !== undefined);
  console.log(header.map(([k, v]) => `${k.padEnd(10)}: ${v}`).join("\n"));

  console.log("-".repeat(70));
  console.log(JSON.stringify(body, null, 2));
}

main().catch(err => { console.error(err); process.exit(1); });
