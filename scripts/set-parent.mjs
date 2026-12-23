#!/usr/bin/env node
/**
 * scripts/set-parent.mjs — lets a See and Type profile use seeandtype-pais.html.
 *
 * Run: node scripts/set-parent.mjs <username>   (reads .env.local if the variable isn't set)
 */

import { existsSync } from "node:fs";
import { query, end } from "../lib/gamedb.js";

if (!process.env.GAME_DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");

const username = (process.argv[2] ?? "").trim().normalize("NFC");

try {
  if (!username) throw new Error("usage: node scripts/set-parent.mjs <username>");
  const { rows } = await query(
    "UPDATE players SET is_parent = true WHERE lower(username) = lower($1) RETURNING username, display_name",
    [username]
  );
  if (!rows.length) throw new Error(`no profile has the username "${username}"`);
  console.log(`${rows[0].username} (${rows[0].display_name}) is now a parent.`);
} catch (err) {
  console.error("Nothing was changed:", err.message);
  process.exitCode = 1;
} finally {
  await end();
}
