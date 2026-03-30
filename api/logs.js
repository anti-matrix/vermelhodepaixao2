/**
 * api/logs.js — View all stored logs
 * Exposed at: GET /api/logs
 *
 * ⚠️  Remove or password-protect this in production.
 */

import { list, head } from "@vercel/blob";

const BLOB_KEY = "logs.json";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    // Try to locate the blob directly by its exact key first
    let blobUrl = null;

    try {
      const meta = await head(BLOB_KEY);
      blobUrl = meta.url;
    } catch {
      // head() throws if key doesn't exist — fall back to list()
      const { blobs } = await list({ prefix: BLOB_KEY });
      if (!blobs.length) {
        res.status(200).json({ message: "No logs yet.", logs: [] });
        return;
      }
      blobUrl = blobs[0].url;
    }

    const raw = await fetch(blobUrl, { cache: "no-store" });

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