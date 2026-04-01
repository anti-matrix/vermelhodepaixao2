/**
 * api/logs.js — View all stored logs
 * Exposed at: GET /api/logs
 *
 * Now reads from users/ prefix (one blob per user).
 * ⚠️  Remove or password-protect this in production.
 */

import { list } from "@vercel/blob";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    // Paginate through all user blobs
    const allBlobs = [];
    let cursor;
    do {
      const page = await list({ prefix: "users/", limit: 100, cursor });
      allBlobs.push(...page.blobs);
      cursor = page.cursor;
    } while (cursor);

    if (!allBlobs.length) {
      res.status(200).json({ message: "No logs yet.", logs: [] });
      return;
    }

    // Fetch all user blobs in parallel
    const users = await Promise.all(
      allBlobs.map(async blob => {
        try {
          const r = await fetch(blob.url + `?t=${Date.now()}`, { cache: "no-store" });
          return await r.json();
        } catch {
          return null;
        }
      })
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
}