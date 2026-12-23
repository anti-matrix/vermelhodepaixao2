/**
 * api/game.js — See and Type: profiles, rounds, coins and the shop, all decided by the server.
 *
 *   POST { action: "signup", username, password, displayName, importCoins }
 *   POST { action: "login", username, password }
 *   POST { action: "logout" }
 *   POST { action: "me" }                        -> { player | null, oldCoins }
 *   POST { action: "round" }                     -> { roundId, image }
 *   POST { action: "answer", roundId, answer }   -> { result, attemptsLeft, coins, coinsVersion, word? }
 *   POST { action: "shop" }                      -> { items, coinsPerReal, coins, coinsVersion, orders }
 *   POST { action: "buy", itemId, requestId }    -> { order, coins, coinsVersion }
 *
 * Only for players with is_parent (403 for anyone else):
 *   POST { action: "parent_orders" }             -> { coinsPerReal, orders, players }
 *   POST { action: "parent_deliver", orderId }   -> { ok }
 *   POST { action: "parent_cancel", orderId }    -> { ok }   (returns the coins)
 *
 * The player always comes from the session cookie, never from the request body.
 * Every transaction that touches rounds, orders or coins locks the player row first.
 * coinsVersion grows with every coin change, so the page can ignore replies that arrive late.
 */

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { query, withTransaction } from "../lib/gamedb.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { redis, hit, clientIp } from "../lib/ratelimit.js";
import { buildPrompt, generateImage, ImageError } from "../lib/image.js";
import { getWord, isCorrectAnswer, normalize, pickWord, REPEAT_GAP } from "../lib/words.js";
import { COINS_PER_REAL, getItem, ITEMS } from "../lib/shop.js";

const POINTS_PER_CORRECT = 10;
const PENALTY_POINTS     = 5;
const MAX_ATTEMPTS       = 5;
const MAX_OPEN_ROUNDS    = 2;
const MAX_ROUNDS_PER_DAY = 300;
const MAX_WORD_TRIES     = 3; // other words to try when a prompt is rejected

const SESSION_COOKIE = "seeandtype_session";
const SESSION_DAYS   = 180;

const LOGIN_WINDOW_SECONDS = 15 * 60;
const LOGINS_PER_USERNAME  = 10;
const LOGINS_PER_IP        = 30;

const SIGNUP_WINDOW_SECONDS = 24 * 60 * 60;
const SIGNUPS_PER_IP        = 5;

const USERNAME_RE = /^\S{3,15}$/u;
const UUID_RE     = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ORDER_ID_RE = /^\d{1,18}$/;

/** An expected failure: its message (in Portuguese) is shown to the player. */
class GameError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ── Cookies and sessions ───────────────────────────────────────

/** Raw cookie value, not decoded: the old game used it that way in score:<userId>. */
function readCookie(req, name) {
  const match = (req.headers.cookie || "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? match[1] : null;
}

function setSessionCookie(res, token, maxAge) {
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`);
}

function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

async function createSession(db, playerId) {
  const token = randomBytes(32).toString("base64url");
  await db.query("DELETE FROM sessions WHERE player_id = $1 AND expires_at < now()", [playerId]);
  await db.query(
    "INSERT INTO sessions (token_hash, player_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))",
    [sha256(token), playerId, SESSION_DAYS]
  );
  return token;
}

/**
 * Every coin change adds a ledger row while the player row is locked, so the newest row's id
 * works as a version number for that player's coins.
 */
const COINS_VERSION = "(SELECT COALESCE(max(l.id), 0) FROM coin_ledger l WHERE l.player_id = p.id)::float8 AS version";

/** Inside a transaction, call it after locking the player row (and after any change). */
async function readCoins(db, playerId) {
  const { rows: [{ coins, version }] } = await db.query(
    `SELECT p.coins, ${COINS_VERSION} FROM players p WHERE p.id = $1`, [playerId]);
  return { coins, coinsVersion: version };
}

async function findPlayer(req) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const { rows } = await query(
    `SELECT p.id, p.display_name, p.coins, p.is_parent, ${COINS_VERSION} FROM sessions s JOIN players p ON p.id = s.player_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [sha256(token)]
  );
  return rows[0] || null;
}

async function requirePlayer(req) {
  const player = await findPlayer(req);
  if (!player) throw new GameError(401, "no_session", "Entre no seu perfil para jogar.");
  return player;
}

async function requireParent(req) {
  const player = await requirePlayer(req);
  if (!player.is_parent) throw new GameError(403, "not_parent", "Esta página é só para os pais.");
  return player;
}

const publicPlayer = (p) => ({ name: p.display_name, coins: p.coins, coinsVersion: p.version ?? 0 });

// ── Coins from the old game (Redis score:<userId>) ─────────────

function oldScoreKey(req) {
  const userId = readCookie(req, "userId");
  return userId && userId.length <= 100 ? `score:${userId}` : null;
}

function toCoins(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 1_000_000 ? n : 0;
}

// ── Actions ────────────────────────────────────────────────────

async function me(req) {
  const player = await findPlayer(req);
  if (player) return { player: publicPlayer(player) };

  let oldCoins = 0;
  try {
    const key = oldScoreKey(req);
    if (key) oldCoins = toCoins(await redis().get(key));
  } catch (err) {
    console.error("[api/game] old coins lookup failed:", err.message); // login must still work
  }
  return { player: null, oldCoins };
}

async function signup(req, res, body) {
  const username = String(body.username ?? "").trim().normalize("NFC");
  const password = String(body.password ?? "");
  const displayName =
    String(body.displayName ?? "").replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 20).trim() || username;

  if (!USERNAME_RE.test(username)) {
    throw new GameError(400, "bad_username", "O usuário precisa ter de 3 a 15 letras, sem espaços.");
  }
  if (password.length < 6 || password.length > 200) {
    throw new GameError(400, "bad_password", "A senha precisa ter pelo menos 6 letras ou números.");
  }

  // Counted before creating, so parallel requests can't slip through. Failures are given back below.
  const ipKey = `limit:signup:ip:${clientIp(req)}`;
  if (!(await hit(ipKey, SIGNUPS_PER_IP, SIGNUP_WINDOW_SECONDS))) {
    throw new GameError(429, "too_many_signups", "Muitos perfis novos por hoje. Tente de novo amanhã.");
  }

  const oldKey = body.importCoins === true ? oldScoreKey(req) : null;
  let taken = 0; // coins removed from Redis, to be put back if the transaction fails

  try {
    const passHash = await hashPassword(password);
    const { player, token } = await withTransaction(async (db) => {
      const inserted = await db.query(
        "INSERT INTO players (username, pass_hash, display_name) VALUES ($1, $2, $3) RETURNING id, display_name, coins",
        [username, passHash, displayName]
      );
      const player = inserted.rows[0];

      if (oldKey) {
        taken = toCoins(await redis().getdel(oldKey)); // atomic: two signups can't both get them
        if (taken) {
          await db.query("UPDATE players SET coins = $2 WHERE id = $1", [player.id, taken]);
          await db.query("INSERT INTO coin_ledger (player_id, delta, reason) VALUES ($1, $2, 'import')", [player.id, taken]);
          const now = await readCoins(db, player.id);
          Object.assign(player, { coins: now.coins, version: now.coinsVersion });
        }
      }
      return { player, token: await createSession(db, player.id) };
    });

    setSessionCookie(res, token, SESSION_DAYS * 86400);
    return { player: publicPlayer(player) };
  } catch (err) {
    await redis().decr(ipKey).catch((e) => console.error("[api/game] signup limit:", e.message));
    if (taken) {
      await redis().incrby(oldKey, taken).catch((e) =>
        console.error(`[api/game] could not restore ${taken} coins to ${oldKey}:`, e.message));
    }
    if (err.code === "23505") throw new GameError(409, "username_taken", "Esse usuário já existe. Escolha outro!");
    throw err;
  }
}

async function login(req, res, body) {
  const username = String(body.username ?? "").trim().normalize("NFC");
  const password = String(body.password ?? "");
  if (!username || !password) throw new GameError(400, "missing_fields", "Digite o usuário e a senha.");

  // Each try is counted before checking the password, so parallel guesses can't slip through.
  const userKey = `limit:login:user:${username.toLowerCase().slice(0, 50)}`;
  const ipKey   = `limit:login:ip:${clientIp(req)}`;
  const allowed = await Promise.all([
    hit(userKey, LOGINS_PER_USERNAME, LOGIN_WINDOW_SECONDS),
    hit(ipKey, LOGINS_PER_IP, LOGIN_WINDOW_SECONDS),
  ]);
  if (allowed.includes(false)) {
    throw new GameError(429, "too_many_logins", "Muitas tentativas. Espere 15 minutos e tente de novo.");
  }

  const { rows } = await query(
    `SELECT p.id, p.pass_hash, p.display_name, p.coins, ${COINS_VERSION} FROM players p
      WHERE lower(p.username) = lower($1)`,
    [username]
  );
  const player = rows[0];
  if (!player || !(await verifyPassword(password, player.pass_hash))) {
    throw new GameError(401, "bad_login", "Usuário ou senha errados.");
  }

  // Only failures count
  await Promise.all([redis().del(userKey), redis().decr(ipKey)]);

  const token = await withTransaction((db) => createSession(db, player.id));
  setSessionCookie(res, token, SESSION_DAYS * 86400);
  return { player: publicPlayer(player) };
}

async function logout(req, res) {
  const token = readCookie(req, SESSION_COOKIE);
  if (token) await query("DELETE FROM sessions WHERE token_hash = $1", [sha256(token)]);
  setSessionCookie(res, "", 0);
  return { ok: true };
}

/**
 * The round is saved before its image exists, so parallel requests can't pass the daily limit.
 * It stays 'expired' (can't be answered) until the image is ready, and is deleted if that fails.
 */
async function reserveRound(playerId) {
  return withTransaction(async (db) => {
    await db.query("SELECT 1 FROM players WHERE id = $1 FOR UPDATE", [playerId]);

    const { rows: [{ today }] } = await db.query(
      `SELECT count(*)::int AS today FROM rounds
        WHERE player_id = $1
          AND created_at >= date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'`,
      [playerId]
    );
    if (today >= MAX_ROUNDS_PER_DAY) {
      throw new GameError(429, "daily_limit", "Por hoje chega! Amanhã tem mais palavras. 💜");
    }

    const { rows } = await db.query(
      "SELECT word_id FROM rounds WHERE player_id = $1 ORDER BY created_at DESC LIMIT $2",
      [playerId, REPEAT_GAP]
    );
    const recentIds = rows.map((r) => r.word_id);
    const picked = pickWord(recentIds);
    const id = randomUUID();
    await db.query(
      "INSERT INTO rounds (id, player_id, word_id, style, status) VALUES ($1, $2, $3, $4, 'expired')",
      [id, playerId, picked.word.id, picked.style]
    );
    return { id, recentIds, ...picked };
  });
}

async function openRound(playerId, round) {
  await withTransaction(async (db) => {
    await db.query("SELECT 1 FROM players WHERE id = $1 FOR UPDATE", [playerId]);
    await db.query(
      `UPDATE rounds SET status = 'expired', finished_at = now()
        WHERE id IN (SELECT id FROM rounds WHERE player_id = $1 AND status = 'open'
                      ORDER BY created_at DESC OFFSET $2)`,
      [playerId, MAX_OPEN_ROUNDS - 1]
    );
    await db.query(
      "UPDATE rounds SET status = 'open', word_id = $2, style = $3 WHERE id = $1",
      [round.id, round.word.id, round.style]
    );
  });
}

async function round(req) {
  const player = await requirePlayer(req);
  const reserved = await reserveRound(player.id);
  const rejected = [];

  try {
    for (;;) {
      try {
        const fullPrompt = buildPrompt(reserved.word.prompt, reserved.style, "seeandtype");
        const image = await generateImage(fullPrompt, "api/game");
        await openRound(player.id, reserved);
        // TEMPORARY, for testing: debug shows the answer in the browser console of every player.
        // Remove it (or send it only if player.is_parent) when testing ends: coins buy real treats.
        const debug = { word: reserved.word, style: reserved.style, fullPrompt };
        return { roundId: reserved.id, image, debug };
      } catch (err) {
        if (!(err instanceof ImageError) || !err.promptRejected || rejected.length + 1 >= MAX_WORD_TRIES) throw err;
        // Same history rules, but skip the words whose prompts were just refused
        rejected.push(reserved.word.id);
        let next;
        do { next = pickWord(reserved.recentIds); } while (rejected.includes(next.word.id));
        Object.assign(reserved, next);
      }
    }
  } catch (err) {
    await query("DELETE FROM rounds WHERE id = $1 AND status = 'expired'", [reserved.id]);
    if (err instanceof ImageError) throw new GameError(502, "image_failed", "A imagem não ficou pronta.");
    throw err;
  }
}

async function answer(req, res, body) {
  const player = await requirePlayer(req);
  const roundId = String(body.roundId ?? "");
  const text = String(body.answer ?? "").slice(0, 100);
  if (!UUID_RE.test(roundId)) throw new GameError(404, "no_round", "Essa rodada não existe.");
  if (!normalize(text)) throw new GameError(400, "empty_answer", "Digite uma palavra.");

  return withTransaction(async (db) => {
    const { rows: [{ coins }] } = await db.query("SELECT coins FROM players WHERE id = $1 FOR UPDATE", [player.id]);
    const { rows: [current] } = await db.query(
      "SELECT word_id, attempts, status FROM rounds WHERE id = $1 AND player_id = $2",
      [roundId, player.id]
    );
    if (!current) throw new GameError(404, "no_round", "Essa rodada não existe.");
    if (current.status === "expired") throw new GameError(409, "round_expired", "Essa imagem já passou. Vamos para outra!");

    const word = getWord(current.word_id);

    // Already finished (a repeated request): report the result again, change nothing.
    if (current.status !== "open") {
      return { result: current.status === "won" ? "correct" : "lost", attemptsLeft: 0, ...(await readCoins(db, player.id)), word: word.pt };
    }

    const attempts = current.attempts + 1;
    const won = isCorrectAnswer(text, word);

    if (!won && attempts < MAX_ATTEMPTS) {
      await db.query("UPDATE rounds SET attempts = $2 WHERE id = $1", [roundId, attempts]);
      return { result: "wrong", attemptsLeft: MAX_ATTEMPTS - attempts, ...(await readCoins(db, player.id)) };
    }

    const delta = won ? POINTS_PER_CORRECT : -Math.min(PENALTY_POINTS, coins);
    await db.query(
      "UPDATE rounds SET attempts = $2, status = $3, finished_at = now() WHERE id = $1",
      [roundId, attempts, won ? "won" : "lost"]
    );
    await db.query(
      "INSERT INTO coin_ledger (player_id, delta, reason, round_id) VALUES ($1, $2, $3, $4)",
      [player.id, delta, won ? "correct" : "miss", roundId]
    );
    await db.query("UPDATE players SET coins = coins + $2 WHERE id = $1", [player.id, delta]);
    return { result: won ? "correct" : "lost", attemptsLeft: 0, ...(await readCoins(db, player.id)), word: word.pt };
  });
}

// ── Shop (Lojinha) ─────────────────────────────────────────────

const publicOrder = (o) => ({
  id: o.id, itemId: o.item_id, name: o.item_name, price: o.price,
  status: o.status, createdAt: o.created_at, resolvedAt: o.resolved_at,
});

async function shop(req) {
  const player = await requirePlayer(req);
  // One statement = one snapshot: the coins and the orders always belong together
  const { rows: [{ coins, version, orders }] } = await query(
    `SELECT p.coins, ${COINS_VERSION},
            COALESCE((SELECT json_agg(o ORDER BY o.id DESC) FROM orders o WHERE o.player_id = p.id), '[]') AS orders
       FROM players p WHERE p.id = $1`,
    [player.id]
  );
  return {
    items: ITEMS, coinsPerReal: COINS_PER_REAL, coins, coinsVersion: version,
    orders: orders.map((o) => publicOrder({ ...o, id: String(o.id) })),
  };
}

async function buy(req, res, body) {
  const player = await requirePlayer(req);
  const requestId = String(body.requestId ?? "");
  if (!UUID_RE.test(requestId)) throw new GameError(400, "bad_request_id", "Algo deu errado. Tente de novo.");

  try {
    return await withTransaction(async (db) => {
      const { rows: [{ coins }] } = await db.query("SELECT coins FROM players WHERE id = $1 FOR UPDATE", [player.id]);

      // A retry of a purchase that already happened: report it again, change nothing.
      const { rows: [existing] } = await db.query(
        "SELECT * FROM orders WHERE request_id = $1 AND player_id = $2", [requestId, player.id]);
      if (existing) return { order: publicOrder(existing), ...(await readCoins(db, player.id)) };

      const item = getItem(body.itemId); // the price comes from here, never from the request
      if (!item) throw new GameError(404, "no_item", "Esse mimo não existe na Lojinha.");
      if (coins < item.price) {
        throw new GameError(409, "not_enough_coins", `Ainda faltam ${item.price - coins} moedas para esse mimo.`);
      }

      const { rows: [order] } = await db.query(
        "INSERT INTO orders (player_id, item_id, item_name, price, request_id) VALUES ($1, $2, $3, $4, $5) RETURNING *",
        [player.id, item.id, item.name, item.price, requestId]
      );
      await db.query(
        "INSERT INTO coin_ledger (player_id, delta, reason, order_id) VALUES ($1, $2, 'purchase', $3)",
        [player.id, -item.price, order.id]
      );
      await db.query("UPDATE players SET coins = coins - $2 WHERE id = $1", [player.id, item.price]);
      return { order: publicOrder(order), ...(await readCoins(db, player.id)) };
    });
  } catch (err) {
    // The requestId belongs to another player's order
    if (err.code === "23505") throw new GameError(409, "bad_request_id", "Algo deu errado. Tente de novo.");
    throw err;
  }
}

// ── Parent page ────────────────────────────────────────────────

async function parentOrders(req) {
  await requireParent(req);
  const [orders, players] = await Promise.all([
    query(`SELECT o.*, p.display_name FROM orders o JOIN players p ON p.id = o.player_id
            ORDER BY COALESCE(o.resolved_at, o.created_at) DESC, o.id DESC`),
    query(`SELECT p.display_name AS name, p.username, p.coins,
                  COALESCE((SELECT sum(o.price) FROM orders o
                             WHERE o.player_id = p.id AND o.status = 'delivered'), 0)::int AS delivered
             FROM players p ORDER BY p.id`),
  ]);
  return {
    coinsPerReal: COINS_PER_REAL,
    orders: orders.rows.map((o) => ({ ...publicOrder(o), player: o.display_name })),
    players: players.rows,
  };
}

/** Deliver or cancel a pending order. Lock order: the player row, then the order. */
async function resolveOrder(req, body, status) {
  await requireParent(req);
  const orderId = String(body.orderId ?? "");
  const notFound = () => new GameError(404, "no_order", "Esse pedido não existe.");
  if (!ORDER_ID_RE.test(orderId)) throw notFound();

  return withTransaction(async (db) => {
    // An order never changes owner, so this first read needs no lock
    const { rows: [owner] } = await db.query("SELECT player_id FROM orders WHERE id = $1", [orderId]);
    if (!owner) throw notFound();
    await db.query("SELECT 1 FROM players WHERE id = $1 FOR UPDATE", [owner.player_id]);
    const { rows: [order] } = await db.query("SELECT price, status FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
    if (order.status !== "pending") {
      throw new GameError(409, "already_resolved",
        order.status === "delivered" ? "Esse mimo já foi entregue." : "Esse pedido já foi cancelado.");
    }

    await db.query("UPDATE orders SET status = $2, resolved_at = now() WHERE id = $1", [orderId, status]);
    if (status === "cancelled") {
      await db.query(
        "INSERT INTO coin_ledger (player_id, delta, reason, order_id) VALUES ($1, $2, 'refund', $3)",
        [owner.player_id, order.price, orderId]
      );
      await db.query("UPDATE players SET coins = coins + $2 WHERE id = $1", [owner.player_id, order.price]);
    }
    return { ok: true };
  });
}

// ── Handler ────────────────────────────────────────────────────

const ACTIONS = {
  me, signup, login, logout, round, answer, shop, buy,
  parent_orders : parentOrders,
  parent_deliver: (req, res, body) => resolveOrder(req, body, "delivered"),
  parent_cancel : (req, res, body) => resolveOrder(req, body, "cancelled"),
};

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  try {
    const body = req.body || {};
    const { action } = body;
    if (!Object.hasOwn(ACTIONS, action)) throw new GameError(400, "unknown_action", "Ação desconhecida.");

    const result = await ACTIONS[action](req, res, body);
    res.status(200).json(result);
  } catch (err) {
    if (err instanceof GameError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    console.error("[api/game]", err);
    res.status(500).json({ error: "Algo deu errado. Tente de novo.", code: "internal" });
  }
}
