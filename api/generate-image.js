const CF_MODEL = "@cf/black-forest-labs/flux-1-schnell";

const STYLE_PROMPTS = {
  realista: "photorealistic photograph, natural lighting, high detail",
  desenho : "simple hand-drawn pencil sketch illustration, black and white line art",
  animacao: "colorful cartoon illustration, flat vector animation style",
};

const CONTEXT_SUFFIX = {
  seeandtype: "Simple, single clear subject centered in frame depicted with absolute precision, plain solid-color background, no text or watermarks, kid-friendly educational illustration for children learning vocabulary.",
  article: "dynamic sports photography, clear subject in action, Brazilian football soccer, stadium atmosphere, no text or watermarks, editorial sports photograph",
};

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin",  "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  if (req.method !== "POST")   { res.status(405).json({ error: "Method not allowed" }); return; }

  try {
    const { prompt, style, context } = req.body;

    if (!prompt || typeof prompt !== "string") {
      res.status(400).json({ error: "Missing 'prompt'" });
      return;
    }

    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const apiToken  = process.env.CLOUDFLARE_API_TOKEN;

    if (!accountId || !apiToken) {
      res.status(500).json({ error: "CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN not configured" });
      return;
    }

    const styleDescription = STYLE_PROMPTS[style] || STYLE_PROMPTS.animacao;
    const suffix = CONTEXT_SUFFIX[context] || CONTEXT_SUFFIX.seeandtype;

    const fullPrompt = `${prompt}, ${styleDescription}. ${suffix}`;

    // One line per request in Vercel runtime logs (vercel logs -q 'requestPath:*generate-image*')
    console.log("[api/generate-image] request", JSON.stringify({ prompt, style, context: context || "seeandtype", fullPrompt }));

    const cfUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${CF_MODEL}`;

    const apiRes = await fetch(cfUrl, {
      method : "POST",
      headers: {
        "Authorization": `Bearer ${apiToken}`,
        "Content-Type" : "application/json",
        "Accept"       : "application/json", // force JSON response with base64, not raw bytes
      },
      body: JSON.stringify({ prompt: fullPrompt }),
    });

    if (!apiRes.ok) {
      const errBody = await apiRes.text();
      console.error("[api/generate-image] Cloudflare error:", apiRes.status, errBody, "| prompt:", JSON.stringify(fullPrompt));
      res.status(502).json({ error: "Image generation failed", detail: errBody });
      return;
    }

    const contentType = apiRes.headers.get("content-type") || "";
    let base64;

    if (contentType.includes("application/json")) {
      const data = await apiRes.json();

      if (!data.success) {
        res.status(502).json({ error: "Cloudflare returned failure", detail: data.errors });
        return;
      }

      base64 = data.result?.image;
    } else {
      // Fallback: raw binary image bytes
      const buffer = await apiRes.arrayBuffer();
      base64 = Buffer.from(buffer).toString("base64");
    }

    if (!base64) {
      res.status(502).json({ error: "No image returned" });
      return;
    }

    res.status(200).json({
      base64,
      mimeType: "image/jpeg",
      style,
      prompt,
    });

  } catch (err) {
    console.error("[api/generate-image]", err);
    res.status(500).json({ error: err.message });
  }
}     