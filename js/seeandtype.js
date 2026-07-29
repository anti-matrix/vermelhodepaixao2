// ── Configuration ──────────────────────────────────────────────
const STYLES = ["realista", "desenho", "animacao"];

// ── State ──────────────────────────────────────────────────────
let words = [];
let currentWord = null;
let score = 0;
let attempts = 0;
const MAX_ATTEMPTS = 3;

// ── DOM elements ───────────────────────────────────────────────
const imageWrapper = document.getElementById("image-wrapper");
const input        = document.getElementById("answer-input");
const feedback     = document.getElementById("feedback");
const scoreValue   = document.getElementById("score-value");
const hint         = document.getElementById("hint");

// ── Helpers ────────────────────────────────────────────────────

/**
 * Normalize a string for comparison:
 * - lowercase
 * - strip accents (á→a, ã→a, é→e, ê→e, etc.)
 * - trim whitespace
 * This lets a kid type "passaro" and still match "pássaro".
 */
function normalize(str) {
    return str
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "") // strip diacritics
        .trim();
}

function randomItem(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

function setFeedback(text, type) {
    feedback.textContent = text;
    feedback.className = type || "";
}

// ── Load word bank ─────────────────────────────────────────────

async function loadWords() {
    const res = await fetch("data/words.json");
    const json = await res.json();
    words = json.words;
}

// ── Round flow ─────────────────────────────────────────────────

async function nextRound() {
    // Reset state
    attempts = 0;
    input.value = "";
    input.className = "";
    input.disabled = true;
    setFeedback("", "");
    imageWrapper.innerHTML = '<span id="loading">Carregando imagem...</span>';

    // Pick a random word and style
    currentWord = randomItem(words);
    const style = randomItem(STYLES);

    try {
        const res = await fetch("/api/generate-image", {
            method : "POST",
            headers: { "Content-Type": "application/json" },
            body   : JSON.stringify({ prompt: currentWord.prompt, style }),
        });

        if (!res.ok) throw new Error("Falha ao gerar imagem");

        const data = await res.json();

        const img = document.createElement("img");
        img.src = `data:${data.mimeType || "image/png"};base64,${data.base64}`;
        img.alt = "Imagem para adivinhar";

        imageWrapper.innerHTML = "";
        imageWrapper.appendChild(img);

    } catch (err) {
        console.error("[aprender] Erro ao carregar imagem:", err);
        imageWrapper.innerHTML = '<span id="loading">Erro ao carregar. Tente de novo!</span>';
    }

    input.disabled = false;
}

function checkAnswer() {
    const userAnswer = normalize(input.value);
    const correct    = normalize(currentWord.pt);

    if (!userAnswer) return; // ignore empty submits

    if (userAnswer === correct) {
        // ── Correct! ──
        score++;
        scoreValue.textContent = score;
        input.className = "correct";
        setFeedback("Muito bem! 🎉", "correct");
        input.disabled = true;

        setTimeout(nextRound, 1500);

    } else {
        // ── Wrong ──
        attempts++;
        input.className = "wrong";

        if (attempts >= MAX_ATTEMPTS) {
            setFeedback(`A resposta era: ${currentWord.pt}`, "wrong");
            input.disabled = true;
            setTimeout(nextRound, 2500);
        } else {
            setFeedback("Tente de novo!", "wrong");
            input.value = "";
            // Remove shake class after animation so it can re-trigger
            setTimeout(() => { input.className = ""; }, 300);
        }
    }
}

// ── Event listeners ────────────────────────────────────────────

input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
        checkAnswer();
    }
});

// ── Init ───────────────────────────────────────────────────────

document.addEventListener("DOMContentLoaded", async () => {
    await loadWords();
    await nextRound();
});