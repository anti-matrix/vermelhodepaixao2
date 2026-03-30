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
    res.status(200).json(logs);

  } catch (err) {
    // Surface the actual error so you can diagnose from the browser
    console.error("[api/logs] Error:", err);
    res.status(500).json({
      error: err.message,
      stack: process.env.NODE_ENV !== "production" ? err.stack : undefined,
    });
  }
}