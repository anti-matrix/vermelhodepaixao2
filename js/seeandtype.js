// ── Configuration ──────────────────────────────────────────────
const STYLES = ["realista", "desenho", "animacao"];
const CORRECT_SOUND_PATH = "sounds/correct.mp3";
const WRONG_SOUND_PATH   = "sounds/wrong.mp3";

// ── State ──────────────────────────────────────────────────────
let words = [];
let currentWord = null;
let userId = null;
let attempts = 0;
const MAX_ATTEMPTS = 3;
let streakCategory = null;
let streakCount = 0;
const MAX_CONSECUTIVE_CATEGORY = 3;

// ── DOM elements ───────────────────────────────────────────────
const imageWrapper = document.getElementById("image-wrapper");
const input        = document.getElementById("answer-input");
const feedback     = document.getElementById("feedback");
const scoreValue   = document.getElementById("score-value");
const coinIcon     = document.getElementById("coin-icon");
const hint         = document.getElementById("hint");

// ── Sounds ─────────────────────────────────────────────────────
// Missing files fail silently — drop your mp3s in /sounds/ and they'll just work.
const correctSound = new Audio(CORRECT_SOUND_PATH);
const wrongSound    = new Audio(WRONG_SOUND_PATH);
correctSound.volume = 0.6;
wrongSound.volume   = 0.4;

function playSound(audio) {
    audio.currentTime = 0;
    audio.play().catch(() => {}); // ignore autoplay-policy / missing-file errors
}

// ── Helpers ────────────────────────────────────────────────────

function normalize(str) {
    return str
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim();
}

function randomItem(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

/** Pick a word, never showing more than MAX_CONSECUTIVE_CATEGORY of the same category in a row. */
function pickWord() {
    let pool = words;
    if (streakCount >= MAX_CONSECUTIVE_CATEGORY) {
        const other = words.filter(w => w.category !== streakCategory);
        if (other.length > 0) pool = other;
    }

    const word = randomItem(pool);

    if (word.category === streakCategory) {
        streakCount++;
    } else {
        streakCategory = word.category;
        streakCount = 1;
    }
    return word;
}

/** Fetch a generated image, retrying on 502 after a 0.5s delay. */
async function fetchImage(prompt, style) {
    const MAX_RETRIES = 5;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        const res = await fetch("/api/generate-image", {
            method : "POST",
            headers: { "Content-Type": "application/json" },
            body   : JSON.stringify({ prompt, style }),
        });

        if (res.ok) return res.json();

        if (res.status === 502 && attempt < MAX_RETRIES) {
            await new Promise(r => setTimeout(r, 500));
            continue;
        }
        throw new Error("Falha ao gerar imagem");
    }
}

function setFeedback(text, type) {
    feedback.textContent = text;
    feedback.className = type || "";
}

/** Read the user ID cookie (falls back to the legacy trackerId cookie) — same logic the identity script uses. */
function getUserCookie() {
    const match = document.cookie.match(/(?:^|; )userId=([^;]+)/);
    if (match) return match[1];

    const legacy = document.cookie.match(/(?:^|; )trackerId=([^;]+)/);
    return legacy ? legacy[1] : null;
}

/** Resolve a userId to tie scores to. **/
async function resolveUserId() {
    const immediate = getUserCookie();
    if (immediate) return immediate;

    const maxAttempts = 8;      // ~2.4s total
    const delayMs     = 300;

    for (let i = 0; i < maxAttempts; i++) {
        await new Promise(r => setTimeout(r, delayMs));
        const cookie = getUserCookie();
        if (cookie) return cookie;
    }

    // Fallback: session-only id (not synced across devices/tabs, but game still works)
    let fallback = sessionStorage.getItem("aprender_fallback_id");
    if (!fallback) {
        fallback = "local-" + Math.random().toString(36).slice(2, 10);
        sessionStorage.setItem("aprender_fallback_id", fallback);
    }
    console.warn("[aprender] User cookie not found — using local fallback ID:", fallback);
    return fallback;
}

// ── Score persistence ──────────────────────────────────────────

async function fetchScore() {
    try {
        const res = await fetch(`/api/score?userId=${encodeURIComponent(userId)}`);
        const data = await res.json();
        scoreValue.textContent = data.score || 0;
    } catch (err) {
        console.error("[aprender] Erro ao buscar pontuação:", err);
        scoreValue.textContent = "0";
    }
}

async function incrementScore() {
    try {
        const res = await fetch("/api/score", {
            method : "POST",
            headers: { "Content-Type": "application/json" },
            body   : JSON.stringify({ userId }),
        });
        const data = await res.json();
        scoreValue.textContent = data.score;

        // Little coin-pop animation on update
        coinIcon.classList.remove("pop");
        void coinIcon.offsetWidth; // force reflow so the animation can re-trigger
        coinIcon.classList.add("pop");

    } catch (err) {
        console.error("[aprender] Erro ao salvar pontuação:", err);
    }
}

// ── Load word bank ─────────────────────────────────────────────

async function loadWords() {
    const res = await fetch("data/words.json");
    const json = await res.json();
    words = json.words;
}

// ── Round flow ─────────────────────────────────────────────────

async function nextRound() {
    attempts = 0;
    input.value = "";
    input.className = "";
    input.disabled = true;
    setFeedback("", "");
    imageWrapper.innerHTML = '<span id="loading">Carregando imagem...</span>';

    currentWord = pickWord();
    const style = randomItem(STYLES);

    try {
        const data = await fetchImage(currentWord.prompt, style);

        const img = document.createElement("img");
        img.src = `data:${data.mimeType || "image/png"};base64,${data.base64}`;
        img.alt = "Imagem para adivinhar";

        imageWrapper.innerHTML = "";
        imageWrapper.appendChild(img);

    } catch (err) {
        console.error("[aprender] Erro ao carregar imagem:", err);
        location.reload();
    }

    input.disabled = false;
}

function checkAnswer() {
    const userAnswer = normalize(input.value);
    const correct    = normalize(currentWord.pt);

    if (!userAnswer) return;

    if (userAnswer === correct) {
        // ── Correct! ──
        input.className = "correct";
        setFeedback("Muito bem! 🎉", "correct");
        input.disabled = true;
        playSound(correctSound);
        incrementScore();

        setTimeout(nextRound, 1500);

    } else {
        // ── Wrong ──
        attempts++;
        input.className = "wrong";
        playSound(wrongSound);

        if (attempts >= MAX_ATTEMPTS) {
            setFeedback(`A resposta era: ${currentWord.pt}`, "wrong");
            input.disabled = true;
            setTimeout(nextRound, 2500);
        } else {
            setFeedback("Tente de novo!", "wrong");
            input.value = "";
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
    userId = await resolveUserId();
    await Promise.all([loadWords(), fetchScore()]);
    await nextRound();
});