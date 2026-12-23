#!/usr/bin/env node
/**
 * scripts/migrate-game.mjs — creates the See and Type tables in GAME_DATABASE_URL.
 * Safe to run again: it only creates what is missing and never drops or edits data.
 *
 * Run: node scripts/migrate-game.mjs   (reads .env.local if the variable isn't set)
 */

import { existsSync } from "node:fs";
import { withTransaction, end } from "../lib/gamedb.js";

if (!process.env.GAME_DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");

const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS players (
     id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     username     TEXT NOT NULL,
     pass_hash    TEXT NOT NULL,
     display_name TEXT NOT NULL,
     coins        INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0),
     created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS players_username_lower ON players (lower(username))`,

  `CREATE TABLE IF NOT EXISTS sessions (
     token_hash TEXT PRIMARY KEY,
     player_id  BIGINT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
     expires_at TIMESTAMPTZ NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS sessions_player ON sessions (player_id)`,

  `CREATE TABLE IF NOT EXISTS rounds (
     id          UUID PRIMARY KEY,
     player_id   BIGINT NOT NULL REFERENCES players(id),
     word_id     INTEGER NOT NULL,
     style       TEXT NOT NULL,
     attempts    INTEGER NOT NULL DEFAULT 0,
     status      TEXT NOT NULL CHECK (status IN ('open', 'won', 'lost', 'expired')),
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     finished_at TIMESTAMPTZ
   )`,
  `CREATE INDEX IF NOT EXISTS rounds_player_created ON rounds (player_id, created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS coin_ledger (
     id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     player_id  BIGINT NOT NULL REFERENCES players(id),
     delta      INTEGER NOT NULL,
     reason     TEXT NOT NULL,
     round_id   UUID REFERENCES rounds(id),
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     UNIQUE (round_id, reason)
   )`,
  `CREATE INDEX IF NOT EXISTS coin_ledger_player ON coin_ledger (player_id)`,
  // Imports have no round_id, so UNIQUE (round_id, reason) doesn't cover them.
  `CREATE UNIQUE INDEX IF NOT EXISTS coin_ledger_one_import ON coin_ledger (player_id) WHERE reason = 'import'`,

  // Lojinha: treats bought with coins, handed over in person
  `ALTER TABLE players ADD COLUMN IF NOT EXISTS is_parent BOOLEAN NOT NULL DEFAULT false`,
  `CREATE TABLE IF NOT EXISTS orders (
     id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     player_id   BIGINT NOT NULL REFERENCES players(id),
     item_id     TEXT NOT NULL,
     item_name   TEXT NOT NULL,
     price       INTEGER NOT NULL CHECK (price > 0),
     request_id  UUID NOT NULL UNIQUE,
     status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'cancelled')),
     created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     resolved_at TIMESTAMPTZ
   )`,
  `CREATE INDEX IF NOT EXISTS orders_player_created ON orders (player_id, created_at DESC)`,
  `ALTER TABLE coin_ledger ADD COLUMN IF NOT EXISTS order_id BIGINT REFERENCES orders(id)`,
  // One purchase and at most one refund per order
  `CREATE UNIQUE INDEX IF NOT EXISTS coin_ledger_order_reason ON coin_ledger (order_id, reason)`,

  // When the player saw that the order was delivered or cancelled. Orders resolved before this
  // column existed count as seen; that must happen only once, or a rerun would hide new messages.
  `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = current_schema() AND table_name = 'orders' AND column_name = 'seen_at') THEN
       ALTER TABLE orders ADD COLUMN seen_at TIMESTAMPTZ;
       UPDATE orders SET seen_at = now() WHERE status <> 'pending';
     END IF;
   END $$`,

  // The catalog, edited on seeandtype-pais.html. Treats are hidden (active = false), never deleted.
  `CREATE TABLE IF NOT EXISTS shop_items (
     id       TEXT PRIMARY KEY,
     name     TEXT NOT NULL,
     price    INTEGER NOT NULL CHECK (price BETWEEN 10 AND 10000),
     icon     TEXT NOT NULL,
     active   BOOLEAN NOT NULL DEFAULT true,
     position INTEGER NOT NULL
   )`,
  `INSERT INTO shop_items (id, name, price, icon, position) VALUES
     ('pirulito', 'Pirulito',        50,  'pirulito', 1),
     ('chiclete', 'Chiclete',        50,  'chiclete', 2),
     ('mentos',   'Mentos',          150, 'mentos',   3),
     ('pipoca',   'Pipoca',          150, 'pipoca',   4),
     ('fini',     'Fini pequena',    200, 'fini',     5),
     ('treloso',  'Bolinho Treloso', 250, 'treloso',  6),
     ('kitkat',   'Kit Kat',         400, 'kitkat',   7)
   ON CONFLICT (id) DO NOTHING`,
];

try {
  await withTransaction(async (db) => {
    for (const sql of STATEMENTS) await db.query(sql);
    const { rows } = await db.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY 1"
    );
    console.log("Game database ready. Tables:", rows.map((r) => r.table_name).join(", "));
  });
} catch (err) {
  console.error("Migration failed, nothing was changed:", err.message);
  process.exitCode = 1;
} finally {
  await end();
}
