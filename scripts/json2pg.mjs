/**
 * scripts/json2pg.mjs — Loads scripts/api_materias.json into the Postgres
 * "materias" table (idempotent: re-runs update existing rows).
 *
 * Reads POSTGRES_URL from the .env file (or the environment).
 */

import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { Client } from "pg";

function envUrl() {
  if (process.env.POSTGRES_URL) return process.env.POSTGRES_URL;
  try {
    const raw = readFileSync(new URL("../.env", import.meta.url), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^POSTGRES_URL=(.*)$/);
      if (m) return m[1].trim();
    }
  } catch (e) { /* no .env */ }
  return null;
}

const COLS = [
  "_id", "_titulo", "_conteudo", "_data", "_hora", "_autor",
  "_imgsrc", "_imgwth", "_imghgt", "_videosrc", "_videowth", "_videohgt",
];

const url = envUrl();
if (!url) {
  console.error("POSTGRES_URL not found (environment or .env)");
  process.exit(1);
}

const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();

await client.query(`
  CREATE TABLE IF NOT EXISTS materias (
    _id        INTEGER PRIMARY KEY,
    _titulo    TEXT,
    _conteudo  TEXT,
    _data      TEXT,
    _hora      TEXT,
    _autor     TEXT,
    _imgsrc    TEXT,
    _imgwth    TEXT,
    _imghgt    TEXT,
    _videosrc  TEXT,
    _videowth  TEXT,
    _videohgt  TEXT
  )
`);

const articles = JSON.parse(
  await readFile(new URL("../scripts/api_materias.json", import.meta.url), "utf8")
);
console.log("Articles to load:", articles.length);

const colsSql = COLS.join(", ");
const placeholders = (from) => COLS.map((_, i) => `$${from + i}`).join(", ");

const BATCH = 1000;
for (let i = 0; i < articles.length; i += BATCH) {
  const chunk = articles.slice(i, i + BATCH);
  const values = [];
  for (const a of chunk) {
    for (const c of COLS) values.push(a[c] === undefined ? null : a[c]);
  }
  const rowsSql = chunk
    .map((_, k) => `(${placeholders(k * COLS.length + 1)})`)
    .join(", ");
  const updateSql = COLS.slice(1).map(c => `${c} = EXCLUDED.${c}`).join(", ");
  await client.query(
    `INSERT INTO materias (${colsSql}) VALUES ${rowsSql}
     ON CONFLICT (_id) DO UPDATE SET ${updateSql}`,
    values
  );
  console.log(`  loaded ${Math.min(i + BATCH, articles.length)} / ${articles.length}`);
}

const { rows } = await client.query("SELECT COUNT(*)::int AS n FROM materias");
console.log("Total rows in materias:", rows[0].n);

await client.end();
