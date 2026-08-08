/**
 * api/logs.js — Formatted JSON of the logs (as before).
 *
 *   ?key=KEY                  → all logs, formatted text
 *   ?key=KEY&flat=true        → users unwrapped
 *   ?key=KEY&userId=<id>      → one user
 *   ?key=KEY&field=a.b[&value=v]  → field values or filtered records
 *   ?key=KEY&keys=true / tree=true
 * Shell commands (?cmd=, POST {"commands":[...]}) and ?browser=open also work.
 */

import { Redis } from "@upstash/redis";
import { createShellHandler } from "../lib/shell.js";

const kv = new Redis({
  url  : process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});

export default createShellHandler(kv, { mode: "logs" });
