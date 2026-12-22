/**
 * lib/words.js — See and Type word bank: answer rules and word selection (server only).
 */

import { readFileSync } from "node:fs";

const STYLES = ["realista", "desenho", "animacao"];
const MAX_CONSECUTIVE_CATEGORY = 3;

/** A word can come back only after this many others have appeared. */
export const REPEAT_GAP = 40;

const { words } = JSON.parse(readFileSync(new URL("../data/words.json", import.meta.url), "utf8"));
const byId = new Map(words.map((w) => [w.id, w]));

export function getWord(id) {
  return byId.get(id);
}

export function normalize(str) {
  return str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** True if the answer matches pt or any alt, allowing a simple singular/plural "s" difference. */
export function isCorrectAnswer(answer, word) {
  const a = normalize(answer);
  if (!a) return false;
  return [word.pt, ...(word.alt || [])].some((target) => {
    const t = normalize(target);
    return a === t || a === t + "s" || t === a + "s";
  });
}

function randomItem(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Pick { word, style }. recentIds: the player's latest word ids, newest first. */
export function pickWord(recentIds) {
  const recent = new Set(recentIds.slice(0, REPEAT_GAP));
  const lastCategories = recentIds.slice(0, MAX_CONSECUTIVE_CATEGORY).map((id) => byId.get(id)?.category);
  const blocked =
    lastCategories.length === MAX_CONSECUTIVE_CATEGORY && new Set(lastCategories).size === 1
      ? lastCategories[0]
      : null;

  const fresh = words.filter((w) => !recent.has(w.id));
  const allowed = fresh.filter((w) => w.category !== blocked);
  const word = randomItem(allowed.length ? allowed : fresh.length ? fresh : words);
  return { word, style: randomItem(word.styles || STYLES) };
}
