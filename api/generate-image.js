/**
 * api/generate-image.js — article images for index.html.
 *
 *   POST { prompt, exp, sig }  ->  { base64, mimeType }
 *
 * Accepts only prompts signed by api/generate-text.js (valid for 15 minutes).
 * The See and Type game doesn't use this endpoint; see api/game.js.
 */

import { generateImage, verifySignedPrompt, ImageError } from "../lib/image.js";
import { hit, clientIp } from "../lib/ratelimit.js";

const IMAGES_PER_HOUR = 30;

export default async function handler(req, res) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  try {
    const { prompt, exp, sig } = req.body || {};
    if (!verifySignedPrompt({ prompt, exp, sig })) {
      res.status(403).json({ error: "Invalid or expired prompt" });
      return;
    }

    if (!(await hit(`limit:image:${clientIp(req)}`, IMAGES_PER_HOUR, 3600))) {
      res.status(429).json({ error: "Too many images, try again later" });
      return;
    }

    res.status(200).json(await generateImage(prompt, "api/generate-image"));
  } catch (err) {
    if (err instanceof ImageError) { res.status(502).json({ error: "Image generation failed" }); return; }
    console.error("[api/generate-image]", err);
    res.status(500).json({ error: "Internal error" });
  }
}
