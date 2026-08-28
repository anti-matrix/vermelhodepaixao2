// api/corpus.js — style-corpus endpoint.
//
//   GET /api/corpus
//     -> { stats: { avgTitle, avgContent, avgWords, avgSentences, sampleSize },
//          exemplars: [{ titulo, conteudo }],
//          generatedAt, sampleSize, availableCount }
//
// Samples 500 random articles from the Neon `materias` table and returns a
// compact style profile (stats + 10 random exemplars) for the frontend to
// cache and pass to /api/generate-text on each generation call.

import { end } from "../lib/db.js";
import {
  discoverColumns,
  sampleCorpus,
  computeStats,
  TITLE_COLUMNS,
  CONTENT_COLUMNS,
} from "../lib/corpus.js";

const CORPUS_SIZE       = 500;  // total articles sampled for style analysis
const EXEMPLAR_COUNT    = 10;   // random exemplars returned for the LLM prompt
const MAX_EXEMPLAR_CHARS = 500; // truncate each exemplar's content

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin",  "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  if (req.method !== "GET")    { res.status(405).json({ error: "Method not allowed" }); return; }

  try {
    // 1. Discover schema.
    const columns    = await discoverColumns();
    const titleCol   = TITLE_COLUMNS.find((c) => columns.has(c));
    const contentCol = CONTENT_COLUMNS.find((c) => columns.has(c));

    if (!titleCol || !contentCol) {
      res.status(500).json({ error: "Corpus schema not recognized" });
      return;
    }

    // 2. Sample up to 500 valid records.
    const { records, validCount } = await sampleCorpus(titleCol, contentCol, CORPUS_SIZE);
    if (records.length < 10) {
      res.status(500).json({
        error: `Dados de corpus insuficientes (${records.length} registros). Mínimo 10.`,
      });
      return;
    }

    // 3. Compute stats over the full sample.
    const stats = computeStats(records);

    // 4. Select random exemplars (truncated for prompt size).
    const shuffled = [...records].sort(() => Math.random() - 0.5);
    const exemplars = shuffled.slice(0, EXEMPLAR_COUNT).map((r) => {
      let content = r.content;
      if (content.length > MAX_EXEMPLAR_CHARS) {
        content = content.slice(0, MAX_EXEMPLAR_CHARS) + "…";
      }
      return { titulo: r.title, conteudo: content };
    });

    res.status(200).json({
      stats: { ...stats, sampleSize: records.length },
      exemplars,
      generatedAt: new Date().toISOString(),
      sampleSize: records.length,
      availableCount: validCount,
    });
  } catch (err) {
    console.error("[api/corpus]", err && err.message ? err.message : err);
    res.status(502).json({ error: "Falha ao carregar corpus de estilo." });
  } finally {
    try { await end(); } catch (e) { /* already logged */ }
  }
}
