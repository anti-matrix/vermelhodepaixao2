/**
 * api/score.js — Per-user score storage
 */

import { Redis } from "@upstash/redis";

const kv = new Redis({
  url  : process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});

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
      const { userId } = req.body;
      if (!userId) { res.status(400).json({ error: "Missing 'userId'" }); return; }

      // Atomic increment — safe even with multiple tabs/requests in flight
      const newScore = await kv.incr(`score:${userId}`);
      res.status(200).json({ score: newScore });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });

  } catch (err) {
    console.error("[api/score]", err);
    res.status(500).json({ error: err.message });
  }
}