/**
 * lib/image.js — image generation (Cloudflare Workers AI) and signed prompts.
 * Shared by api/game.js, api/generate-image.js and api/generate-text.js.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

const CF_MODEL = "@cf/black-forest-labs/flux-1-schnell";
const SIGNATURE_TTL_MS = 15 * 60 * 1000;
const MAX_ARTICLE_PROMPT_CHARS = 500;

const STYLE_PROMPTS = {
  realista: "photorealistic photograph, natural lighting, high detail",
  desenho : "simple hand-drawn pencil sketch illustration, black and white line art",
  animacao: "colorful cartoon illustration, flat vector animation style",
};

const CONTEXT_SUFFIX = {
  seeandtype: "Simple, single clear subject centered in frame depicted with absolute precision, plain solid-color background, no text or watermarks, kid-friendly educational illustration for children learning vocabulary.",
  article: "dynamic sports photography, clear subject in action, Brazilian football soccer, stadium atmosphere, no text or watermarks, editorial sports photograph",
};

export function buildPrompt(prompt, style, context) {
  const styleDescription = STYLE_PROMPTS[style] || STYLE_PROMPTS.animacao;
  const suffix = CONTEXT_SUFFIX[context] || CONTEXT_SUFFIX.seeandtype;
  return `${prompt}, ${styleDescription}. ${suffix}`;
}

/** Final prompt for an article: the model's own image prompt, else the title, else the text. */
export function buildArticlePrompt({ title, content, imagePrompt }) {
  let prompt = (imagePrompt || "").trim().slice(0, MAX_ARTICLE_PROMPT_CHARS);
  if (!prompt) {
    prompt = (title || "").replace(/["']/g, "").trim() ||
             (content || "").replace(/\s+/g, " ").trim().slice(0, 120);
    prompt = prompt.slice(0, 200);
  }
  if (!prompt) return null;
  if (!/football|soccer|futebol/i.test(prompt)) prompt = "football soccer " + prompt;
  return buildPrompt(prompt, "realista", "article");
}

// ── Signed prompts ─────────────────────────────────────────────

function hmac(prompt, exp) {
  const secret = process.env.IMAGE_SIGNING_SECRET;
  if (!secret) throw new Error("IMAGE_SIGNING_SECRET is not configured");
  return createHmac("sha256", secret).update(`${exp}\n${prompt}`).digest();
}

/** { prompt, exp, sig } for the browser to hand back to /api/generate-image. */
export function signPrompt(prompt, now = Date.now()) {
  const exp = now + SIGNATURE_TTL_MS;
  return { prompt, exp, sig: hmac(prompt, exp).toString("hex") };
}

export function verifySignedPrompt({ prompt, exp, sig } = {}, now = Date.now()) {
  if (typeof prompt !== "string" || !prompt || !Number.isSafeInteger(exp) || typeof sig !== "string") return false;
  const given = Buffer.from(sig, "hex");
  const expected = hmac(prompt, exp);
  return given.length === expected.length && timingSafeEqual(given, expected) && now < exp;
}

// ── Cloudflare ─────────────────────────────────────────────────

export class ImageError extends Error {
  constructor(message, detail) {
    super(message);
    this.name = "ImageError";
    this.promptRejected = /NSFW/i.test(String(detail)); // retrying the same prompt won't help
  }
}

/** Generate an image from a final prompt. label identifies the caller in the runtime logs. */
export async function generateImage(fullPrompt, label) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken  = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !apiToken) throw new Error("CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN not configured");

  // One line per request in Vercel runtime logs
  console.log(`[${label}] image request`, JSON.stringify({ fullPrompt }));

  const fail = (message, detail) => {
    console.error(`[${label}] ${message}:`, detail, "| prompt:", JSON.stringify(fullPrompt));
    return new ImageError(message, detail);
  };

  const apiRes = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${CF_MODEL}`, {
    method : "POST",
    headers: {
      "Authorization": `Bearer ${apiToken}`,
      "Content-Type" : "application/json",
      "Accept"       : "application/json", // force JSON response with base64, not raw bytes
    },
    body: JSON.stringify({ prompt: fullPrompt }),
  });

  if (!apiRes.ok) throw fail("Cloudflare error", `${apiRes.status} ${await apiRes.text()}`);

  let base64;
  if ((apiRes.headers.get("content-type") || "").includes("application/json")) {
    const data = await apiRes.json();
    if (!data.success) throw fail("Cloudflare returned failure", JSON.stringify(data.errors));
    base64 = data.result?.image;
  } else {
    // Fallback: raw binary image bytes
    base64 = Buffer.from(await apiRes.arrayBuffer()).toString("base64");
  }
  if (!base64) throw fail("No image returned", "");

  return { base64, mimeType: "image/jpeg" };
}
