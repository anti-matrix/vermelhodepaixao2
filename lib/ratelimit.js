/**
 * lib/ratelimit.js — Redis client and fixed-window counters shared by the API.
 */

import { Redis } from "@upstash/redis";

let client;

export function redis() {
  client ??= new Redis({
    url  : process.env.KV_REST_API_URL,
    token: process.env.KV_REST_API_TOKEN,
  });
  return client;
}

// INCR and EXPIRE in one step, so a counter can never be left without a deadline
const HIT_SCRIPT = `
local n = redis.call("INCR", KEYS[1])
if n == 1 then redis.call("EXPIRE", KEYS[1], ARGV[1]) end
return n`;

/** Count one use of key. Returns true while it is within the limit for the window. */
export async function hit(key, limit, windowSeconds) {
  const n = await redis().eval(HIT_SCRIPT, [key], [windowSeconds]);
  return Number(n) <= limit;
}

/** Vercel sets x-real-ip itself, so clients can't forge it. */
export function clientIp(req) {
  return (
    req.headers["x-real-ip"] ||
    req.headers["x-forwarded-for"]?.split(",")[0].trim() ||
    "unknown"
  );
}
