/**
 * api/logs.js — The shell endpoint.
 *
 * With a valid key you land on the shell:
 *   ?key=KEY                → shell banner + help
 *   ?key=KEY&cmd=usersid    → run one command
 *   ?key=KEY&cmd=help       → command list
 *   POST {"commands":[...]} → run several commands
 * Legacy query params (flat, keys, userId, field, tree) still work.
 */

import { Redis } from "@upstash/redis";
import { createShellHandler } from "../lib/shell.js";

const kv = new Redis({
  url  : process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});

export default createShellHandler(kv);
