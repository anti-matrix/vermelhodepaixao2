/**
 * api/score.js — Per-user score storage
 */

import { Redis } from "@upstash/redis";

const kv = new Redis({
  url  : process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});

const POINTS_PER_CORRECT = 10;
const PENALTY_POINTS     = 5;

// DECRBY with a floor at 0, in one atomic step on the Redis side
const PENALTY_SCRIPT = `
local v = redis.call("DECRBY", KEYS[1], ARGV[1])
if v < 0 then
  redis.call("SET", KEYS[1], 0)
  v = 0
end
return v`;

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin",  "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") { res.status(204).end(); return; }

  try {
    if (req.method === "GET") {
      const { userId } = req.query;
      if (!userId) { res.status(400).json({ error: "Missing 'userId'" }); return; }

      const score = await kv.get(`score:${userId}`);
      res.status(200).json({ score: score || 0 });
      return;
    }

    if (req.method === "POST") {
      const { userId, action } = req.body;
      if (!userId) { res.status(400).json({ error: "Missing 'userId'" }); return; }

      // Missed word (all attempts used): deduct PENALTY_POINTS, never below 0 (atomic)
      if (action === "penalty") {
        const newScore = await kv.eval(PENALTY_SCRIPT, [`score:${userId}`], [PENALTY_POINTS]);
        res.status(200).json({ score: Number(newScore) });
        return;
      }

      // Atomic increment: each correct answer is worth POINTS_PER_CORRECT coins
      const newScore = await kv.incrby(`score:${userId}`, POINTS_PER_CORRECT);
      res.status(200).json({ score: newScore });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });

  } catch (err) {
    console.error("[api/score]", err);
    res.status(500).json({ error: err.message });
  }
}