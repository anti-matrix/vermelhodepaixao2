/**
 * api/logs.js — View all stored logs
 * Exposed at: GET /api/logs
 *
 * ⚠️  Remove or password-protect this in production.
 */

import { list } from "@vercel/blob";

const BLOB_PREFIX = "logs"; // matches whatever hash Vercel appended

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const { blobs } = await list({ prefix: BLOB_PREFIX });
    if (!blobs.length) {
      res.status(200).json({ message: "No logs yet.", logs: [] });
      return;
    }

    const bust = `?t=${Date.now()}`;
    const raw  = await fetch(blobs[0].url + bust, { cache: "no-store" });
    if (!raw.ok) {
      res.status(500).json({ error: `Failed to fetch blob: ${raw.status} ${raw.statusText}` });
      return;
    }

    const logs = await raw.json();

    const { userId, field, value, name, flat, keys } = req.query;

    let result = logs;

    if (userId)
      result = result.filter(e => e.user?.userId === userId);

    if (name) {
      const q = name.toLowerCase();
      result = result.filter(e => {
        const u = e.user || {};
        return [
          u.userId,
          u.identity?.city,
          u.identity?.countryName,
          u.identity?.org,
          u.identity?.region,
        ].some(v => v && String(v).toLowerCase().includes(q));
      });
    }

    if (field && value)
      result = result.filter(e => {
        const parts = field.split(".");
        const got   = parts.reduce((o, k) => o?.[k], e.user);
        return String(got).toLowerCase() === value.toLowerCase();
      });

    // ?keys=true → return all unique dot-notation field names across all user objects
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

    // ?flat=true → unwrap { user: {...} } envelope, return plain user objects
    if (flat === "true") {
      res.status(200).json(result.map(e => e.user));
      return;
    }

    res.status(200).json(result);

  } catch (err) {
    // Surface the actual error so you can diagnose from the browser
    console.error("[api/logs] Error:", err);
    res.status(500).json({
      error: err.message,
      stack: process.env.NODE_ENV !== "production" ? err.stack : undefined,
    });
  }
}