/**
 * lib/auth.js — API key verification for Vercel endpoints.
 *
 * Accepts the key via Authorization Bearer, X-API-Key header or ?key=,
 * and compares it timing-safe against the VPX_API_KEY env var.
 */

import { timingSafeEqual } from "node:crypto";

export function extractApiKey(req) {
  const auth = req.headers["authorization"];
  if (auth && /^Bearer\s+/i.test(auth)) return auth.slice(7).trim();

  const header = req.headers["x-api-key"];
  if (header) return header;

  const query = req.query?.key;
  if (query) return query;

  return null;
}

export async function isValidApiKey(key) {
  const accepted = process.env.VPX_API_KEY;
  if (!accepted || !key) return false;

  const presented = Buffer.from(key);
  const expected  = Buffer.from(accepted);

  if (presented.length !== expected.length) return false;
  return timingSafeEqual(presented, expected);
}

/**
 * DEVTOOL-level keys: read from the VPX_DEVTOOLS_KEYS env var
 * (comma-separated), for the public articles API (lower privilege than
 * the OWNER key).
 */
export function devToolKeys() {
  const raw = process.env.VPX_DEVTOOLS_KEYS || "";
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map(k => String(k).trim()).filter(Boolean);
    }
  } catch (e) { /* not a JSON array — treat as comma-separated */ }
  return raw.split(",").map(k => k.trim()).filter(Boolean);
}

export function isValidDevToolKey(key) {
  if (!key) return false;
  return devToolKeys().some(accepted => {
    const a = Buffer.from(accepted);
    const b = Buffer.from(key);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

/**
 * Wrap an endpoint handler with DEVTOOL-level auth.
 * OPTIONS is always allowed through.
 */
export function requireDevTool(handler) {
  return async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin",  "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-API-Key");

    if (req.method === "OPTIONS") { res.status(204).end(); return; }
    if (req.method !== "GET") {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }

    const key = extractApiKey(req);
    if (!key) {
      res.status(401).json({ error: "Missing API key" });
      return;
    }
    if (!isValidDevToolKey(key)) {
      res.status(401).json({ error: "Invalid API key" });
      return;
    }

    return handler(req, res);
  };
}

/**
 * Wrap an endpoint handler with API key auth.
 * OPTIONS is always allowed through.
 */
export function requireApiKey(handler) {
  return async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin",  "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-API-Key");

    if (req.method === "OPTIONS") { res.status(204).end(); return; }

    const key = extractApiKey(req);
    if (!key) {
      res.status(401).json({ error: "Missing API key" });
      return;
    }

    const valid = await isValidApiKey(key);
    if (!valid) {
      res.status(401).json({ error: "Invalid API key" });
      return;
    }

    return handler(req, res);
  };
}
