// lib/corpus.js — shared corpus sampling and schema discovery helpers.

import { query } from "./db.js";

const TABLE = "materias";
const TITLE_COLUMNS   = ["_titulo", "titulo", "_title", "title"];
const CONTENT_COLUMNS = ["_conteudo", "conteudo", "_content", "content"];

export { TABLE, TITLE_COLUMNS, CONTENT_COLUMNS };

export async function discoverColumns() {
  const { rows } = await query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_name = $1 AND table_schema = ANY(current_schemas(false))`,
    [TABLE]
  );
  return new Set(rows.map((r) => r.column_name));
}

/**
 * Draw up to `targetCount` valid records (non-empty title AND content) using
 * probability-based sampling. Returns everything actually found.
 */
export async function sampleCorpus(titleCol, contentCol, targetCount = 20) {
  const maxAttempts = 5;

  const { rows: countRows } = await query(
    `SELECT count(*)::int AS n FROM ${TABLE}
     WHERE ${titleCol} IS NOT NULL AND ${titleCol} <> ''
       AND ${contentCol} IS NOT NULL AND ${contentCol} <> ''`,
    []
  );
  const validCount = countRows[0].n;
  if (validCount === 0) return { records: [], validCount: 0 };

  const seen = new Set();
  const records = [];
  const p = Math.min(1, (targetCount * 2) / validCount);

  for (
    let attempt = 0;
    attempt < maxAttempts && records.length < targetCount;
    attempt++
  ) {
    const { rows } = await query(
      `SELECT ${titleCol} AS title, ${contentCol} AS content
       FROM ${TABLE}
       WHERE ${titleCol} IS NOT NULL AND ${titleCol} <> ''
         AND ${contentCol} IS NOT NULL AND ${contentCol} <> ''
         AND random() < $1
       LIMIT $2`,
      [p, targetCount]
    );

    for (const r of rows) {
      const title   = String(r.title ?? "").replace(/\s+/g, " ").trim();
      const content = String(r.content ?? "").trim();
      if (!title || !content) continue;
      const key = title.toLowerCase().slice(0, 100);
      if (seen.has(key)) continue;
      seen.add(key);
      records.push({ title, content });
      if (records.length >= targetCount) break;
    }
  }

  return { records: records.slice(0, targetCount), validCount };
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  return sorted[Math.max(0, Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length)))];
}

/**
 * Compute average character/word/sentence counts from a set of records.
 */
export function computeStats(records) {
  if (!records || !records.length) {
    return { avgTitle: 0, avgContent: 0, avgWords: 0, avgSentences: 0, medianTitle: 0, medianContent: 0, p80Title: 0, p80Content: 0 };
  }
  const n = records.length;
  const titleLens = records.map(r => String(r.title).length).sort((a, b) => a - b);
  const contentLens = records.map(r => String(r.content).length).sort((a, b) => a - b);
  const sumTitle = records.reduce((s, r) => s + String(r.title).length, 0);
  const sumContent = records.reduce((s, r) => s + String(r.content).length, 0);
  const sumWords = records.reduce(
    (s, r) => s + String(r.content).split(/\s+/).filter(Boolean).length, 0
  );
  const sumSentences = records.reduce(
    (s, r) => s + (String(r.content).match(/[.!?]+/g) || []).length, 0
  );
  return {
    avgTitle:     Math.round(sumTitle / n),
    avgContent:   Math.round(sumContent / n),
    avgWords:     Math.round(sumWords / n),
    avgSentences: Math.round(sumSentences / n),
    medianTitle:  percentile(titleLens, 50),
    medianContent: percentile(contentLens, 50),
    p80Title:     percentile(titleLens, 80),
    p80Content:   percentile(contentLens, 80),
  };
}
