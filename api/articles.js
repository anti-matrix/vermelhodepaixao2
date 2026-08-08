/**
 * api/articles.js — Public developer API for the article database.
 *
 * DEVTOOL-level auth. Articles are pulled by _id — the full file is never
 * exposed:
 *
 *   GET /api/articles?snippet=1                        structure preview + usage
 *   GET /api/articles?id=86099                         full article (all fields)
 *   GET /api/articles?id=86099&field=_titulo           one field of an article
 *   GET /api/articles?id=86099&id=54986                several articles (pre-selected)
 *   GET /api/articles?ids=86099,54986&field=_titulo    same, comma-separated
 *
 * Auth: Authorization: Bearer <key>  |  X-API-Key: <key>  |  ?key=<key>
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { requireDevTool, devToolKeys } from "../lib/auth.js";

const DATA_CANDIDATES = [
  join(process.cwd(), "scripts", "api_materias.json"),
  fileURLToPath(new URL("../scripts/api_materias.json", import.meta.url)),
];

let cache = null; // { articles, byId } — reused across warm invocations

async function load() {
  if (cache) return cache;
  let raw = null;
  for (const path of DATA_CANDIDATES) {
    try { raw = await readFile(path, "utf8"); break; } catch (e) { /* try next */ }
  }
  if (raw == null) throw new Error("api_materias.json not found");
  const articles = JSON.parse(raw);
  cache = { articles, byId: new Map(articles.map(a => [a._id, a])) };
  return cache;
}

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

async function handler(req, res) {
  try {
    const q = req.query || {};
    const { field, snippet } = q;
    const { articles, byId } = await load();

    // ?snippet=1 → 5 random articles drawn from the first 100 (never the full file)
    if (snippet !== undefined) {
      const pool = articles.slice(0, 100);
      const sample = [];
      while (sample.length < 5 && pool.length) {
        sample.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      }
      return res.json({
        meta: {
          total : articles.length,
          note  : "the full file is not exposed — pull articles by _id instead",
        },
        sample,
        usage : [
          "GET /api/articles?id=86099",
          "GET /api/articles?id=86099&field=_titulo",
          "GET /api/articles?id=86099&id=54986",
          "GET /api/articles?ids=86099,54986&field=_autor",
          "auth: Authorization: Bearer <DEVTOOL_KEY>",
        ],
      });
    }

    // Collect ids from ?id= (repeated allowed) and ?ids= (comma-separated)
    const rawIds = [];
    if (q.ids != null) rawIds.push(...String(q.ids).split(","));
    if (q.id != null) rawIds.push(...(Array.isArray(q.id) ? q.id : [q.id]));
    const ids = [...new Set(rawIds.map(v => Number(v)))]
      .filter(v => Number.isInteger(v) && v > 0);
    if (!ids.length) {
      return res.status(400).json({
        error: 'use ?id=<num> (or ?ids=<num,num>), optionally ?field=<name> — or ?snippet=1',
      });
    }

    const pick = a => (field === undefined ? a : { [field]: a[field] });

    if (ids.length === 1) {
      const a = byId.get(ids[0]);
      if (!a) return res.status(404).json({ error: `article '${ids[0]}' not found` });
      if (field !== undefined && !hasOwn(a, field)) {
        return res.status(404).json({ error: `unknown field '${field}'` });
      }
      return res.json(pick(a));
    }

    const missing = ids.filter(id => !byId.has(id));
    if (missing.length) {
      return res.status(404).json({ error: `article(s) ${missing.join(", ")} not found` });
    }
    if (field !== undefined && !ids.every(id => hasOwn(byId.get(id), field))) {
      return res.status(404).json({ error: `unknown field '${field}'` });
    }
    return res.json({ count: ids.length, articles: ids.map(id => pick(byId.get(id))) });
  } catch (err) {
    console.error("[api/articles] Error:", err);
    res.status(500).json({ error: err.message });
  }
}

/**
 * Route: ?diag=1[&probe=<key>] is unauthenticated (debugging aid).
 */
export default async function router(req, res) {
  res.setHeader("Access-Control-Allow-Origin",  "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-API-Key");

  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  if (req.method !== "GET") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  if (req.query?.diag !== undefined) {
    const keys = devToolKeys();
    const probe = req.query.probe;
    return res.json({
      keysEnvSet     : Boolean(process.env.VPX_DEVTOOLS_KEYS),
      devtoolKeyCount: keys.length,
      probeMatches   : probe != null ? keys.includes(String(probe)) : undefined,
    });
  }

  return requireDevTool(handler)(req, res);
}
