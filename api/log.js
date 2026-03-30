/**
 * api/log.js — Vercel Serverless Function
 * Receives tracker payloads and persists them to a single
 * logs.json file stored in Vercel Blob.
 *
 * Exposed automatically at: POST /api/log
 */

import { put, list, del } from "@vercel/blob";

const BLOB_PREFIX = "logs"; // Vercel appends a hash → "logs-xK3p9a.json"

/* ─────────────────────────────────────────────
 * Helpers
 * ───────────────────────────────────────────── */

/** Find the current logs blob URL (if any) */
async function findBlob() {
  const { blobs } = await list({ prefix: BLOB_PREFIX });
  return blobs.length ? blobs[0] : null;
}

/** Pull the current logs array from Blob storage */
async function readLogs() {
  try {
    const blob = await findBlob();
    if (!blob) return [];
    const bust = `?t=${Date.now()}`; // force CDN bypass
    const res  = await fetch(blob.url + bust, { cache: "no-store" });
    return await res.json();
  } catch {
    return [];
  }
}

/** Delete old blob (if any) then write fresh — keeps the key stable */
async function writeLogs(logs) {
  const existing = await findBlob();
  if (existing) await del(existing.url);

  await put("logs.json", JSON.stringify(logs, null, 2), {
    access         : "public",
    contentType    : "application/json",
    cacheControlMaxAge: 0,
  });
}

/** Extract real client IP, works behind Vercel's edge proxies */
function clientIp(req) {
  return (
    req.headers["x-real-ip"] ||
    req.headers["x-forwarded-for"]?.split(",")[0].trim() ||
    "unknown"
  );
}

/* ─────────────────────────────────────────────
 * Handler
 * ───────────────────────────────────────────── */

export default async function handler(req, res) {
  // CORS — adjust origin in production to your actual domain
  res.setHeader("Access-Control-Allow-Origin",  "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  try {
    const payload = req.body; // Vercel parses JSON body automatically

    if (!payload || typeof payload !== "object") {
      res.status(400).json({ error: "Invalid payload" });
      return;
    }

    // Stamp server-side metadata the client cannot fake
    payload.serverSideIp     = clientIp(req);
    payload.serverReceivedAt = new Date().toISOString();
    payload.userAgent        = req.headers["user-agent"] || null; // server-confirmed UA

    const logs     = await readLogs();
    const existing = logs.findIndex(e => e.userId === payload.userId);

    let visitCount;
    if (existing !== -1) {
      const prev       = logs[existing];
      visitCount       = (prev.visitCount || 1) + 1;
      logs[existing]   = {
        ...payload,
        firstSeenAt: prev.firstSeenAt || prev.visitedAt,
        visitCount,
      };
    } else {
      payload.firstSeenAt = payload.visitedAt;
      payload.visitCount  = 1;
      visitCount          = 1;
      logs.push(payload);
    }

    await writeLogs(logs);

    res.status(200).json({ status: "ok", userId: payload.userId, visits: visitCount });
  } catch (err) {
    console.error("[api/log]", err);
    res.status(500).json({ error: err.message });
  }
}