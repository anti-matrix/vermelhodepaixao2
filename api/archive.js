/**
 * api/archive.js — Public archive API, Postgres-backed.
 *
 *   GET /api/archive?before=<id>&limit=<n>   block of articles, _id DESC (newest first)
 *   GET /api/archive?id=<id>                 single article
 *   GET /api/archive?q=<text>                search _titulo / _conteudo / _autor
 */

import { Pool } from "pg";

let pool;
function getPool() {
  if (!pool) {
    const conn = process.env.POSTGRES_URL || process.env.DATABASE_URL;
    pool = new Pool({ connectionString: conn, max: 1, ssl: { rejectUnauthorized: false } });
  }
  return pool;
}

const MAX_LIMIT = 100;
const SEARCH_LIMIT = 500;

const int = (v, def) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : def;
};

async function handler(req, res) {
  const q = req.query || {};
  try {
    if (q.id != null) {
      const id = int(q.id, 0);
      if (!id) return res.status(400).json({ error: "invalid id" });
      const { rows } = await getPool().query("SELECT * FROM materias WHERE _id = $1", [id]);
      if (!rows.length) return res.status(404).json({ error: `article '${id}' not found` });
      return res.json(rows[0]);
    }

    if (q.q != null) {
      const term = String(q.q).trim();
      if (!term) return res.status(400).json({ error: "empty search term" });
      const like = `%${term}%`;
      const { rows } = await getPool().query(
        `SELECT * FROM materias
         WHERE _titulo ILIKE $1 OR _conteudo ILIKE $1 OR _autor ILIKE $1
         ORDER BY _id DESC
         LIMIT ${SEARCH_LIMIT}`,
        [like]
      );
      return res.json({ total: rows.length, articles: rows });
    }

    const limit = Math.min(int(q.limit, 10), MAX_LIMIT);
    const before = q.before != null ? int(q.before, 0) : null;
    const params = [];
    let where = "";
    if (before) {
      params.push(before);
      where = "WHERE _id < $1";
    }
    params.push(limit + 1);
    const { rows } = await getPool().query(
      `SELECT * FROM materias ${where} ORDER BY _id DESC LIMIT $${params.length}`,
      params
    );
    const hasMore = rows.length > limit;
    const block = rows.slice(0, limit);
    return res.json({
      articles : block,
      hasMore,
      nextBefore: block.length ? block[block.length - 1]._id : null,
    });
  } catch (err) {
    console.error("[api/archive] Error:", err);
    res.status(500).json({ error: err.message });
  }
}

export default async function router(req, res) {
  res.setHeader("Access-Control-Allow-Origin",  "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  if (req.method !== "GET") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  return handler(req, res);
}
