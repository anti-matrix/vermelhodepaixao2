import { Redis } from "@upstash/redis";
import { requireApiKey } from "../lib/auth.js";

const kv = new Redis({
  url  : process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});

export default requireApiKey(async function handler(req, res) {
  if (req.method !== "GET") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    // Get all userIds from the set
    const userIds = await kv.smembers("userIds");

    if (!userIds || !userIds.length) {
      res.status(200).json({ message: "No logs yet.", logs: [] });
      return;
    }

    // Fetch all users in parallel
    const users = await Promise.all(
      userIds.map(id => kv.get(`user:${id}`))
    );

    const logs = users.filter(Boolean).map(u => ({ user: u }));

    // ── Query param filtering ──────────────────────
    const { userId, field, value, flat, keys } = req.query;

    let result = logs;

    if (userId)
      result = result.filter(e => e.user?.userId === userId);

    if (field && value)
      result = result.filter(e => {
        const parts = field.split(".");
        const got   = parts.reduce((o, k) => o?.[k], e.user);
        return String(got).toLowerCase() === value.toLowerCase();
      });

    if (keys === "true") {
      function collectKeys(obj, prefix = "") {
        return Object.entries(obj || {}).flatMap(([k, v]) => {
          const path = prefix ? `${prefix}.${k}` : k;
          return v && typeof v === "object" && !Array.isArray(v)
            ? collectKeys(v, path)
            : [path];
        });
      }
      const allKeys = [...new Set(result.flatMap(e => collectKeys(e.user)))].sort();
      res.status(200).json(allKeys);
      return;
    }

    if (flat === "true") {
      res.status(200).json(result.map(e => e.user));
      return;
    }

    res.status(200).json(result);

  } catch (err) {
    console.error("[api/logs] Error:", err);
    res.status(500).json({ error: err.message });
  }
});