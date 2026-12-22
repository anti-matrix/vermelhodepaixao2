/**
 * api/game.js — See and Type: profiles, rounds and coins, all decided by the server.
 *
 *   POST { action: "signup", username, password, displayName, importCoins }
 *   POST { action: "login", username, password }
 *   POST { action: "logout" }
 *   POST { action: "me" }                        -> { player | null, oldCoins }
 *   POST { action: "round" }                     -> { roundId, image }
 *   POST { action: "answer", roundId, answer }   -> { result, attemptsLeft, coins, word? }
 *
 * The player always comes from the session cookie, never from the request body.
 * Every transaction that touches rounds or coins locks the player row first.
 */

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { query, withTransaction } from "../lib/gamedb.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { redis, hit, clientIp } from "../lib/ratelimit.js";
import { buildPrompt, generateImage, ImageError } from "../lib/image.js";
import { getWord, isCorrectAnswer, normalize, pickWord, REPEAT_GAP } from "../lib/words.js";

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

const USERNAME_RE = /^\S{3,15}$/u;
const UUID_RE     = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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

async function findPlayer(req) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const { rows } = await query(
    `SELECT p.id, p.display_name, p.coins FROM sessions s JOIN players p ON p.id = s.player_id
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

const publicPlayer = (p) => ({ name: p.display_name, coins: p.coins });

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

  const passHash = await hashPassword(password);
  const oldKey = body.importCoins === true ? oldScoreKey(req) : null;
  let taken = 0; // coins removed from Redis, to be put back if the transaction fails

  try {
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
          player.coins = taken;
        }
      }
      return { player, token: await createSession(db, player.id) };
    });

    setSessionCookie(res, token, SESSION_DAYS * 86400);
    return { player: publicPlayer(player) };
  } catch (err) {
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
    "SELECT id, pass_hash, display_name, coins FROM players WHERE lower(username) = lower($1)",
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
        const image = await generateImage(buildPrompt(reserved.word.prompt, reserved.style, "seeandtype"), "api/game");
        await openRound(player.id, reserved);
        return { roundId: reserved.id, image }; // nothing here may hint at the word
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
      return { result: current.status === "won" ? "correct" : "lost", attemptsLeft: 0, coins, word: word.pt };
    }

    const attempts = current.attempts + 1;
    const won = isCorrectAnswer(text, word);

    if (!won && attempts < MAX_ATTEMPTS) {
      await db.query("UPDATE rounds SET attempts = $2 WHERE id = $1", [roundId, attempts]);
      return { result: "wrong", attemptsLeft: MAX_ATTEMPTS - attempts, coins };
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
    return { result: won ? "correct" : "lost", attemptsLeft: 0, coins: coins + delta, word: word.pt };
  });
}

// ── Handler ────────────────────────────────────────────────────

const ACTIONS = { me, signup, login, logout, round, answer };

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
