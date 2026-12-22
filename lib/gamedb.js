/**
 * lib/gamedb.js — Postgres for the See and Type game (Neon "seeandtype-db").
 *
 * Reads ONLY GAME_DATABASE_URL. There is no fallback on purpose: DATABASE_URL and
 * POSTGRES_URL in this project belong to another project's database (see lib/db.js).
 */

import pg from "pg";
const { Pool } = pg;

let pool;

function getPool() {
  if (!pool) {
    const connectionString = process.env.GAME_DATABASE_URL;
    if (!connectionString) throw new Error("GAME_DATABASE_URL is not configured");

    pool = new Pool({
      // Same behavior in today's pg, stated explicitly to avoid its deprecation warning
      connectionString: connectionString.replace("sslmode=require", "sslmode=verify-full"),
      max: 3,
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 10000,
    });
    pool.on("error", (err) => console.error("[gamedb] idle client error", err.message));
  }
  return pool;
}

export async function query(text, params) {
  return getPool().query(text, params);
}

/** Run fn(client) inside BEGIN/COMMIT; any error rolls everything back and is rethrown. */
export async function withTransaction(fn) {
  const client = await getPool().connect();
  let broken;
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch (e) { broken = e; }
    throw err;
  } finally {
    client.release(broken); // a client that can't roll back is discarded, not reused
  }
}

export async function end() {
  if (!pool) return;
  const p = pool;
  pool = undefined;
  await p.end();
}
