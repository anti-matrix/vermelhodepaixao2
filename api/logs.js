import { Redis } from "@upstash/redis";
import { requireApiKey } from "../lib/auth.js";

const kv = new Redis({
  url  : process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});

// API owner shown in the access-granted message.
const OWNER = process.env.VPX_OWNER || "anti-matrix";

/** Accept "true", "1", "yes", "on" or a bare flag (?flat) as true. */
function toBool(v) {
  if (v == null) return false;
  if (typeof v === "boolean") return v;
  return ["true", "1", "yes", "on", ""].includes(String(v).toLowerCase());
}

/** Render the payload as human-readable text (title, header, pretty JSON). */
function renderPretty(payload) {
  const { message, granted, owner, grantedAt, count, ...data } = payload;
  const header = ["granted", "owner", "grantedAt", "count"]
    .map(k => `${k.padEnd(10)}: ${payload[k]}`);
  return [
    "=".repeat(70),
    message || "API response",
    "=".repeat(70),
    ...header,
    "-".repeat(70),
    JSON.stringify(data, null, 2),
  ].join("\n");
}

export default requireApiKey(async function handler(req, res) {
  if (req.method !== "GET") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  // This point is only reached after requireApiKey validated the key,
  // so every response leads with the access-granted message, formatted.
  const access = {
    message  : `API key accepted. User ${OWNER} granted access to the API.`,
    granted  : true,
    owner    : OWNER,
    grantedAt: new Date().toISOString(),
  };

  const respond = payload => {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.status(200).send(renderPretty(payload));
  };

  const send = (count, data) => respond({ ...access, count, ...data });

  try {
    // Get all userIds from the set
    const userIds = await kv.smembers("userIds");

    if (!userIds || !userIds.length) {
      respond({ ...access, message: "No logs yet.", count: 0, logs: [] });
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
      result = result.filter(e => e.user?.userId === String(userId).trim());

    if (field) {
      const parts = String(field).split(".");
      const get   = o => parts.reduce((acc, k) => acc?.[k], o);

      if (value !== undefined) {
        const want = String(value).toLowerCase();
        result = result.filter(e => {
          const got = get(e.user);
          return got !== undefined && String(got).toLowerCase() === want;
        });
      } else {
        // field without value → distinct values of that path
        const values = [...new Set(
          result
            .map(e => get(e.user))
            .filter(v => v !== undefined)
            .map(v => (typeof v === "object" && v !== null ? JSON.stringify(v) : String(v)))
        )].sort();
        send(values.length, { values });
        return;
      }
    }

    if (toBool(keys)) {
      function collectKeys(obj, prefix = "") {
        return Object.entries(obj || {}).flatMap(([k, v]) => {
          const path = prefix ? `${prefix}.${k}` : k;
          return v && typeof v === "object" && !Array.isArray(v)
            ? collectKeys(v, path)
            : [path];
        });
      }
      const allKeys = [...new Set(result.flatMap(e => collectKeys(e.user)))].sort();
      send(allKeys.length, { keys: allKeys });
      return;
    }

    if (toBool(flat)) {
      send(result.length, { logs: result.map(e => e.user) });
      return;
    }

    send(result.length, { logs: result });

  } catch (err) {
    console.error("[api/logs] Error:", err);
    res.status(500).json({ error: err.message });
  }
});
