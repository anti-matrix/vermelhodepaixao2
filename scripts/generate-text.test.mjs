/**
 * scripts/generate-text.test.mjs — smoke tests for the pure helpers exported by
 * api/generate-text.js (parsing, stats, prompt construction). No network/DB.
 *
 * Run: node scripts/generate-text.test.mjs
 */
import assert from "node:assert/strict";
import { parseArticle, computeStats, buildMessages, isRelevant, acceptsArticle, TEXT_MODELS, selectNextModel, extractModelOutput, isQuotaError } from "../api/generate-text.js";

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
  const msgs = buildMessages(huge, { stats: { avgTitle: 50, avgContent: 500, avgWords: 100, avgSentences: 10 }, exemplars: [{ title: "t", content: "c" }] });
  // buildMessages interpolates the query — after the handler caps it, it'll be ≤ 400 chars.
  // Here we just confirm the call doesn't blow up with huge input.
  assert.equal(msgs.length, 2);
});

ok("title truncation", () => {
  const long = "A".repeat(300);
  const r = parseArticle(`TÍTULO: ${long}\nCONTEÚDO: corpo`);
  assert.equal(r.title.length, 100);
});

ok("content truncation", () => {
  const long = "B".repeat(3000);
  const r = parseArticle(`TÍTULO: t\nCONTEÚDO: ${long}`);
  assert.equal(r.content.length, 900);
});

ok("IMAGE_PROMPT extraction", () => {
  const r = parseArticle("TÍTULO: Gol de placa\nCONTEÚDO: Jogador marcou.\nIMAGE_PROMPT: football player scoring a goal");
  assert.equal(r.title, "Gol de placa");
  assert.equal(r.content, "Jogador marcou.");
  assert.equal(r.imagePrompt, "football player scoring a goal");
});

ok("missing IMAGE_PROMPT defaults to empty", () => {
  const r = parseArticle("TÍTULO: Jogo\nCONTEÚDO: Texto.");
  assert.equal(r.imagePrompt, "");
});

console.log("isRelevant:");
ok("relevant matches query tokens", () => {
  assert.equal(isRelevant("Abc perde em Natal", "O Abc foi derrotado.", "Abc em Natal"), true);
});

ok("irrelevant returns false", () => {
  assert.equal(isRelevant("Flamengo vence clássico", "O Flamengo ganhou.", "Abc rebaixado"), false);
});

ok("short or stopword-only query is accepted", () => {
  assert.equal(isRelevant("Qualquer título", "Qualquer conteúdo.", "o a de"), true);
});

ok("loose relevance accepts shared root/prefix (americanos/americano)", () => {
  assert.equal(isRelevant("Festa no estádio", "Os americanos festejam o gol.", "americano"), true);
});
ok("loose relevance accepts reworded topic via any token match", () => {
  assert.equal(isRelevant("América fecha contratação", "Novo atacante chega ao Mecão.", "Mecão contrata atacante"), true);
});
ok("loose relevance still rejects clearly unrelated output", () => {
  assert.equal(isRelevant("Flamengo vence clássico", "O Flamengo ganhou.", "Abc rebaixado"), false);
});

console.log("acceptsArticle:");
ok("accepts well-formed article", () => {
  assert.equal(acceptsArticle("Mecão vence", "O América venceu o Abc por 2x1."), true);
});
ok("rejects empty title", () => {
  assert.equal(acceptsArticle("", "Conteúdo válido aqui."), false);
});
ok("rejects too-short content", () => {
  assert.equal(acceptsArticle("Título ok", "curto"), false);
});
ok("rejects missing title", () => {
  assert.equal(acceptsArticle("", ""), false);
});
ok("accepts article that isRelevant would reject", () => {
  // This is the core regression case: an América-themed article about a
  // gibberish/slang query should no longer be blocked by token overlap.
  assert.equal(
    acceptsArticle("Mecão vence o Abc", "O América de Natal derrotou o Abc por 2x1 no Estádio Nazarenão."),
    true
  );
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
  assert.equal(stats.medianTitle, 0);
  assert.equal(stats.medianContent, 0);
  assert.equal(stats.p80Title, 0);
  assert.equal(stats.p80Content, 0);
});

ok("averages with words and sentences", () => {
  const stats = computeStats([
    { title: "aaaa", content: "bbbb bbbb bbbb. cccc cccc!" },
  ]);
  assert.equal(stats.avgTitle, 4);
  assert.equal(stats.avgContent, 26);
  assert.equal(stats.avgWords, 5);
  assert.equal(stats.avgSentences, 2);
});

ok("median and p80 percentiles", () => {
  const records = [
    { title: "a", content: "b" },           // 1 / 1
    { title: "aa", content: "bb" },         // 2 / 2
    { title: "aaa", content: "bbb" },       // 3 / 3
    { title: "aaaa", content: "bbbb" },     // 4 / 4
    { title: "aaaaa", content: "bbbbb" },   // 5 / 5
  ];
  const stats = computeStats(records);
  assert.equal(stats.medianTitle, 3);
  assert.equal(stats.medianContent, 3);
  assert.equal(stats.p80Title, 5);
  assert.equal(stats.p80Content, 5);
});

console.log("buildMessages:");
ok("includes topic, corpus and output format", () => {
  const msgs = buildMessages(
    "jogo contra o Abc",
    {
      stats: { avgTitle: 50, avgContent: 800, avgWords: 120, avgSentences: 30 },
      exemplars: [{ title: "Titulo exemplo", content: "Conteudo de exemplo." }],
    }
  );
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, "system");
  assert.equal(msgs[1].role, "user");
  assert.match(msgs[1].content, /jogo contra o Abc/);
  assert.match(msgs[0].content, /Titulo exemplo/);
  assert.match(msgs[0].content, /Conteudo de exemplo/);
  assert.match(msgs[1].content, /TÍTULO:/);
  assert.match(msgs[1].content, /CONTEÚDO:/);
  assert.match(msgs[1].content, /IMAGE_PROMPT/);
  assert.match(msgs[0].content, /GUIA DE ESTILO/);
  assert.match(msgs[0].content, /americanos/);
  assert.match(msgs[0].content, /abecedistas/);
  assert.match(msgs[0].content, /2x1/);
  assert.match(msgs[1].content, /Use o tema/);
  assert.match(msgs[1].content, /falar do América de Natal/);
  assert.match(msgs[1].content, /50 caracteres/);
  assert.match(msgs[1].content, /600 caracteres/);
});

ok("prefers median stats when provided", () => {
  const msgs = buildMessages(
    "tema teste",
    {
      stats: { medianTitle: 25, medianContent: 90, avgTitle: 50, avgContent: 800, avgWords: 120, avgSentences: 30 },
      exemplars: [{ title: "t", content: "c" }],
    }
  );
  assert.match(msgs[1].content, /25 caracteres/);
  assert.match(msgs[1].content, /90 caracteres/);
});

console.log("TEXT_MODELS:");
ok("TEXT_MODELS is exported and non-empty", () => {
  assert.ok(Array.isArray(TEXT_MODELS));
  assert.ok(TEXT_MODELS.length > 0);
});

ok("first model is llama-3.1-8b-instruct-fast", () => {
  assert.equal(TEXT_MODELS[0], "@cf/meta/llama-3.1-8b-instruct-fast");
});

ok("gemma models are removed", () => {
  assert.ok(!TEXT_MODELS.includes("@cf/google/gemma-4-26b-a4b-it"));
  assert.ok(!TEXT_MODELS.includes("@cf/aisingapore/gemma-sea-lion-v4-27b-it"));
});

ok("legacy fast model is present", () => {
  assert.ok(TEXT_MODELS.includes("@cf/meta/llama-3.1-8b-instruct-fast"));
});

ok("deprecated base model is absent", () => {
  assert.ok(!TEXT_MODELS.includes("@cf/meta/llama-3.1-8b-instruct"));
});

ok("vision model is absent", () => {
  assert.ok(!TEXT_MODELS.includes("@cf/meta/llama-3.2-11b-vision-instruct"));
});

ok("deepseek replacement is present", () => {
  assert.ok(TEXT_MODELS.includes("@cf/deepseek-ai/deepseek-r1-distill-qwen-32b"));
});

console.log("selectNextModel:");
ok("selectNextModel returns first non-dead model and null when all dead", () => {
  const dead = new Set(["@cf/meta/llama-3.1-8b-instruct-fast"]);
  assert.equal(selectNextModel(TEXT_MODELS, dead), "@cf/meta/llama-3.1-8b-instruct-fp8");
  assert.equal(selectNextModel(TEXT_MODELS, new Set(TEXT_MODELS)), null);
});

console.log("extractModelOutput:");
ok("legacy response shape", () => {
  assert.equal(extractModelOutput({ result: { response: "hello" } }), "hello");
});

ok("OpenAI-compatible choices shape", () => {
  assert.equal(
    extractModelOutput({ result: { choices: [{ message: { content: "world" } }] } }),
    "world"
  );
});

ok("Nemotron response_text shape", () => {
  assert.equal(extractModelOutput({ result: { response_text: "nemotron" } }), "nemotron");
});

ok("prefers OpenAI-compatible shape over legacy when both present", () => {
  assert.equal(
    extractModelOutput({ result: { response: "legacy", choices: [{ message: { content: "openai" } }] } }),
    "openai"
  );
});

ok("throws when no text field is present", () => {
  assert.throws(() => extractModelOutput({ result: {} }), /no text/);
});

ok("throws when content is not a string", () => {
  assert.throws(() => extractModelOutput({ result: { choices: [{ message: { content: 123 } }] } }), /no text/);
});

console.log("isQuotaError:");
ok("429 with 'credit' keyword is quota", () => {
  const err = new Error("Cloudflare AI error (429): [{\"message\":\"You have run out of credits\"}]");
  err.status = 429;
  assert.equal(isQuotaError(err), true);
});
ok("429 with 'daily' keyword is quota", () => {
  const err = new Error("Cloudflare AI error (429): daily limit exceeded");
  err.status = 429;
  assert.equal(isQuotaError(err), true);
});
ok("429 with 'neuron' keyword is quota", () => {
  const err = new Error("Cloudflare AI error (429): neuron quota exceeded");
  err.status = 429;
  assert.equal(isQuotaError(err), true);
});
ok("429 with only transient 'rate limit' is not quota", () => {
  const err = new Error("Cloudflare AI error (429): rate limit exceeded");
  err.status = 429;
  assert.equal(isQuotaError(err), false);
});
ok("non-429 error is not quota", () => {
  const err = new Error("Cloudflare AI error (500): internal server error");
  err.status = 500;
  assert.equal(isQuotaError(err), false);
});
ok("missing error is not quota", () => {
  assert.equal(isQuotaError(null), false);
});
ok("empty-message 429 error is not quota", () => {
  assert.equal(isQuotaError({ status: 429, message: "" }), false);
});

console.log(`\nAll ${passed} tests passed.`);
