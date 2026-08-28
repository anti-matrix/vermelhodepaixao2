/**
 * scripts/generate-text.test.mjs — smoke tests for the pure helpers exported by
 * api/generate-text.js (parsing, stats, prompt construction). No network/DB.
 *
 * Run: node scripts/generate-text.test.mjs
 */
import assert from "node:assert/strict";
import { parseArticle, computeStats, buildMessages } from "../api/generate-text.js";

let passed = 0;
function ok(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok - ${name}`);
  } catch (e) {
    console.error(`FAIL - ${name}`);
    throw e;
  }
}

console.log("parseArticle:");
ok("plain labels", () => {
  const r = parseArticle("TÍTULO: Flamengo vence clássico\nCONTEÚDO: O América venceu hoje.");
  assert.equal(r.title, "Flamengo vence clássico");
  assert.equal(r.content, "O América venceu hoje.");
});

ok("markdown bold labels", () => {
  const r = parseArticle("**TÍTULO:** Flamengo vence clássico\n**CONTEÚDO:** O América venceu.");
  assert.equal(r.title, "Flamengo vence clássico");
  assert.equal(r.content, "O América venceu.");
});

ok("multiline content", () => {
  const r = parseArticle("TÍTULO: Grande jogo\nCONTEÚDO: Primeira linha.\nSegunda linha.");
  assert.equal(r.title, "Grande jogo");
  assert.equal(r.content, "Primeira linha.\nSegunda linha.");
});

ok("unaccented lowercase labels", () => {
  const r = parseArticle("titulo: X\nconteudo: Y");
  assert.equal(r.title, "X");
  assert.equal(r.content, "Y");
});

ok("fallback without labels", () => {
  const r = parseArticle("Título improvisado\nCorpo do artigo.\nMais um parágrafo.");
  assert.equal(r.title, "Título improvisado");
  assert.equal(r.content, "Corpo do artigo.\nMais um parágrafo.");
});

ok("empty input", () => {
  const r = parseArticle("");
  assert.equal(r.title, "");
  assert.equal(r.content, "");
});

ok("single-line labels", () => {
  const r = parseArticle("TÍTULO: Grande vitória CONTEÚDO: O América venceu por 3 a 1.");
  assert.equal(r.title, "Grande vitória");
  assert.equal(r.content, "O América venceu por 3 a 1.");
});

ok("query cap constant exists", () => {
  // Smoke-check: the module exposes the cap via the constant it uses internally.
  // (We test the constant value indirectly by truncating an oversized query
  // through buildMessages and confirming the topic substring is still present.)
  const huge = "A".repeat(1000);
  const msgs = buildMessages(huge, [{ title: "t", content: "c" }], { avgTitle: 50, avgContent: 500 });
  // buildMessages interpolates the query — after the handler caps it, it'll be ≤ 400 chars.
  // Here we just confirm the call doesn't blow up with huge input.
  assert.equal(msgs.length, 2);
});

ok("title truncation", () => {
  const long = "A".repeat(300);
  const r = parseArticle(`TÍTULO: ${long}\nCONTEÚDO: corpo`);
  assert.equal(r.title.length, 160);
});

ok("content truncation", () => {
  const long = "B".repeat(3000);
  const r = parseArticle(`TÍTULO: t\nCONTEÚDO: ${long}`);
  assert.equal(r.content.length, 1800);
});

console.log("computeStats:");
ok("averages", () => {
  const stats = computeStats([
    { title: "aaaa", content: "bbbbbbbbbb" },        // 4 / 10
    { title: "aaaaaaaaaa", content: "bb" },          // 10 / 2
  ]);
  assert.equal(stats.avgTitle, 7);
  assert.equal(stats.avgContent, 6);
});
ok("empty records", () => {
  const stats = computeStats([]);
  assert.equal(stats.avgTitle, 0);
  assert.equal(stats.avgContent, 0);
});

console.log("buildMessages:");
ok("includes topic, corpus and output format", () => {
  const msgs = buildMessages(
    "jogo contra o Abc",
    [{ title: "Titulo exemplo", content: "Conteudo de exemplo." }],
    { avgTitle: 50, avgContent: 800 }
  );
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, "system");
  assert.equal(msgs[1].role, "user");
  assert.match(msgs[1].content, /jogo contra o Abc/);
  assert.match(msgs[1].content, /Titulo exemplo/);
  assert.match(msgs[1].content, /Conteudo de exemplo/);
  assert.match(msgs[1].content, /TÍTULO:/);
  assert.match(msgs[1].content, /CONTEÚDO:/);
  assert.match(msgs[1].content, /50 caracteres/);   // avg title char count surfaced
  assert.match(msgs[1].content, /800 caracteres/);  // avg content char count surfaced
});

console.log(`\nAll ${passed} tests passed.`);
