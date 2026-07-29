/**
 * api/generate-image.js — Server-side Gemini proxy
 * Exposed at: POST /api/generate-image
 *
 * Uses Google's Gemini 2.5 Flash Image (Nano Banana) 
 *
 * Body: { prompt: "a cat", style: "realista" | "desenho" | "animacao" }
 * Returns: { base64, mimeType, style, prompt }
 */

const GEMINI_MODEL    = "gemini-2.5-flash-image";
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

// Gemini has no style enum -- style is expressed as natural language in the prompt
const STYLE_PROMPTS = {
  realista: "photorealistic photograph, natural lighting",
  desenho : "simple hand-drawn pencil sketch illustration, black and white line art",
  animacao: "colorful cartoon illustration, flat vector animation style",
};

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin",  "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  if (req.method !== "POST")   { res.status(405).json({ error: "Method not allowed" }); return; }

  try {
    const { prompt, style } = req.body;

    if (!prompt || typeof prompt !== "string") {
      res.status(400).json({ error: "Missing 'prompt'" });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: "GEMINI_API_KEY not configured" });
      return;
    }

    const styleDescription = STYLE_PROMPTS[style] || STYLE_PROMPTS.animacao;

    const fullPrompt =
      `${prompt}, ${styleDescription}. ` +
      `Simple, single clear subject centered in frame, plain solid-color background, ` +
      `no text or watermarks, kid-friendly educational illustration for children learning vocabulary.`;

    const apiRes = await fetch(`${GEMINI_ENDPOINT}?key=${process.env.GEMINI_API_KEY}`, {
      method : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: fullPrompt }] }],
        generationConfig: { responseModalities: ["IMAGE"] },
      }),
    });

    if (!apiRes.ok) {
      const errBody = await apiRes.text();
      console.error("[api/generate-image] Gemini error:", apiRes.status, errBody);
      res.status(502).json({ error: "Image generation failed", detail: errBody });
      return;
    }

    const data  = await apiRes.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const imagePart = parts.find(p => p.inlineData?.data);

    if (!imagePart) {
      res.status(502).json({ error: "No image returned", detail: data });
      return;
    }

    res.status(200).json({
      base64  : imagePart.inlineData.data,
      mimeType: imagePart.inlineData.mimeType || "image/png",
      style,
      prompt,
    });

  } catch (err) {
    console.error("[api/generate-image]", err);
    res.status(500).json({ error: err.message });
  }
}