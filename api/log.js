import { put, head } from "@vercel/blob";

function userKey(userId) {
  return `users/${userId}.json`;
}

async function readUser(userId) {
  try {
    const meta = await head(userKey(userId));
    const res  = await fetch(meta.url + `?t=${Date.now()}`, { cache: "no-store" });
    return await res.json();
  } catch {
    return null; // new user
  }
}

async function writeUser(userId, data) {
  await put(userKey(userId), JSON.stringify(data, null, 2), {
    access            : "public",
    allowOverwrite    : true,
    contentType       : "application/json",
    cacheControlMaxAge: 0,
  });
}

function clientIp(req) {
  return (
    req.headers["x-real-ip"] ||
    req.headers["x-forwarded-for"]?.split(",")[0].trim() ||
    "unknown"
  );
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin",  "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  if (req.method !== "POST")   { res.status(405).json({ error: "Method not allowed" }); return; }

  try {
    const { user } = req.body;

    if (!user || typeof user !== "object") {
      res.status(400).json({ error: "Invalid payload: missing 'user' object" });
      return;
    }

    user.serverSideIp     = clientIp(req);
    user.serverReceivedAt = new Date().toISOString();
    user.userAgent        = req.headers["user-agent"] || null;

    const existing = await readUser(user.userId);
    let visitCount;

    if (existing) {
      visitCount = (existing.visitCount || 1) + 1;
      await writeUser(user.userId, {
        ...user,
        firstSeenAt: existing.firstSeenAt || existing.visitedAt,
        visitCount,
      });
    } else {
      user.firstSeenAt = user.visitedAt;
      user.visitCount  = 1;
      visitCount       = 1;
      await writeUser(user.userId, user);
    }

    res.status(200).json({ status: "ok", userId: user.userId, visits: visitCount });
  } catch (err) {
    console.error("[api/log]", err);
    res.status(500).json({ error: err.message });
  }
}