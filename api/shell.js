/**
 * api/shell.js — Alias of the shell endpoint (same handler as /api/logs).
 *
 *   ?key=KEY                    → shell banner + help
 *   ?key=KEY&cmd=usersid        → run one command
 *   POST {"commands":[...]}     → run several commands
 */

import { Redis } from "@upstash/redis";
import { createShellHandler } from "../lib/shell.js";

const kv = new Redis({
  url  : process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});

export default createShellHandler(kv);
