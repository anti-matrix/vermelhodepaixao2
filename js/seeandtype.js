// ── Configuration ──────────────────────────────────────────────
const STYLES = ["realista", "desenho", "animacao"];
const CORRECT_SOUND_PATH = "sounds/correct.mp3";
const WRONG_SOUND_PATH   = "sounds/wrong.mp3";

// ── State ──────────────────────────────────────────────────────
let words = [];
let currentWord = null;
let userId = null;
let attempts = 0;
const MAX_ATTEMPTS = 5;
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
const bubble       = document.getElementById("bubble");
const girl         = document.querySelector("#girl-row svg.girl");

const LOADING_HTML =
    '<div id="loading"><div class="loading-dots"><span></span><span></span><span></span></div>Carregando imagem...</div>';
const CONFETTI_COLORS = ["#c8a2c8", "#ffd54f", "#66bb6a", "#f8a5b5"];
const reducedMotion   = window.matchMedia("(prefers-reduced-motion: reduce)");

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
        .replace(/-/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/** True if the answer matches pt or any alt, allowing a simple singular/plural "s" difference. */
function isCorrectAnswer(answer, word) {
    const a = normalize(answer);
    if (!a) return false;
    return [word.pt, ...(word.alt || [])].some(target => {
        const t = normalize(target);
        return a === t || a === t + "s" || t === a + "s";
    });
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
        const started = performance.now();
        console.info(`[seeandtype] POST /api/generate-image (try ${attempt}/${MAX_RETRIES})`, { prompt, style });

        const res = await fetch("/api/generate-image", {
            method : "POST",
            headers: { "Content-Type": "application/json" },
            body   : JSON.stringify({ prompt, style }),
        });
        const ms = Math.round(performance.now() - started);

        if (res.ok) {
            console.info(`[seeandtype] image OK in ${ms} ms`);
            return res.json();
        }

        const errBody = await res.text().catch(() => "");
        console.warn(`[seeandtype] image FAILED: HTTP ${res.status} in ${ms} ms`, { prompt, style, response: errBody });

        if (res.status === 502 && attempt < MAX_RETRIES) {
            await new Promise(r => setTimeout(r, 500));
            continue;
        }
        throw new Error("Falha ao gerar imagem");
    }
}

/** Remove a class, force a reflow, and add it back so its CSS animation replays. */
function replayClass(el, cls) {
    el.classList.remove(cls);
    void el.getBoundingClientRect();
    el.classList.add(cls);
}

function setFeedback(text, type) {
    feedback.textContent = text;
    feedback.className = type || "";
    if (text) replayClass(bubble, "pop");
}

/** "A resposta era: " + the word, one letter at a time. */
function showAnswerReveal(word) {
    feedback.textContent = "A resposta era: ";
    feedback.className = "wrong";
    const wordEl = document.createElement("span");
    wordEl.className = "reveal-word"; // keeps the word on one line
    feedback.appendChild(wordEl);
    [...word].forEach((ch, i) => {
        const span = document.createElement("span");
        span.className = "reveal-letter";
        span.textContent = ch;
        span.style.animationDelay = `${i * 80}ms`;
        wordEl.appendChild(span);
    });
    replayClass(bubble, "pop");
}

// ── Girl character ─────────────────────────────────────────────

let girlTimer = null;

/** pose: "idle" | "happy" | "sad". Restarts the animation even if the pose repeats. */
function setGirlPose(pose) {
    clearTimeout(girlTimer);
    girlTimer = null;
    if (!girl) return;
    girl.classList.remove("happy", "sad");
    void girl.getBoundingClientRect(); // force reflow so the same pose replays
    if (pose === "happy" || pose === "sad") girl.classList.add(pose);
}

// ── Celebration effects ────────────────────────────────────────

function centerOf(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function popCoin() {
    replayClass(coinIcon, "pop");
}

function burstConfetti() {
    const { x, y } = centerOf(input);
    for (let i = 0; i < 28; i++) {
        const piece    = document.createElement("div");
        const angle    = Math.random() * Math.PI * 2;
        const distance = 60 + Math.random() * 110;
        piece.className = "confetti";
        piece.style.left = `${x}px`;
        piece.style.top  = `${y}px`;
        piece.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
        piece.style.setProperty("--dx",  `${Math.cos(angle) * distance}px`);
        piece.style.setProperty("--dy",  `${Math.sin(angle) * distance - 30}px`);
        piece.style.setProperty("--rot", `${Math.round(Math.random() * 1440 - 720)}deg`);
        piece.addEventListener("animationend", () => piece.remove(), { once: true });
        document.body.appendChild(piece);
    }
}

/** A copy of the coin flies from the input to the score coin, then the score pops. */
function flyCoin() {
    const from = centerOf(input);
    const to   = centerOf(coinIcon);
    const half = 12; // flyer is 24px
    const midX = (from.x + to.x) / 2 + 40;
    const midY = Math.min(from.y, to.y) + (Math.abs(from.y - to.y) / 2) - 60;

    const flyer = coinIcon.cloneNode(true);
    flyer.removeAttribute("id");
    flyer.classList.remove("pop");
    flyer.classList.add("coin-flyer");
    document.body.appendChild(flyer);

    const land = () => {
        flyer.remove();
        popCoin();
        replayClass(scoreValue, "bump");
    };

    if (!flyer.animate) { land(); return; }

    const anim = flyer.animate([
        { transform: `translate(${from.x - half}px, ${from.y - half}px) scale(1)`   },
        { transform: `translate(${midX - half}px, ${midY - half}px) scale(1.3)`     },
        { transform: `translate(${to.x - half}px, ${to.y - half}px) scale(0.8)`     },
    ], { duration: reducedMotion.matches ? 1 : 700, easing: "ease-in-out", fill: "forwards" });
    anim.onfinish = land;
    anim.oncancel = land;
}

/** Fade the current image out (if any) and resolve when it's gone. */
function fadeOutImage() {
    const old = imageWrapper.querySelector("img");
    if (!old) return Promise.resolve();
    return new Promise(resolve => {
        const done = () => { clearTimeout(fallback); resolve(); };
        const fallback = setTimeout(done, 400); // in case animationend never fires
        old.addEventListener("animationend", done, { once: true });
        old.classList.remove("reveal");
        old.classList.add("fade-out");
    });
}

/** Read the user ID cookie. */
function getUserCookie() {
    const match = document.cookie.match(/(?:^|; )userId=([^;]+)/);
    return match ? match[1] : null;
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
        // The coin pop now plays when the flying coin lands (see flyCoin).

    } catch (err) {
        console.error("[aprender] Erro ao salvar pontuação:", err);
    }
}

/** Word missed after all attempts: the server deducts PENALTY_POINTS (never below 0). */
async function deductScore() {
    try {
        const res = await fetch("/api/score", {
            method : "POST",
            headers: { "Content-Type": "application/json" },
            body   : JSON.stringify({ userId, action: "penalty" }),
        });
        const data = await res.json();
        scoreValue.textContent = data.score;
        replayClass(scoreValue, "penalty");

    } catch (err) {
        console.error("[aprender] Erro ao descontar pontuação:", err);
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
    setGirlPose("idle");
    attempts = 0;
    input.value = "";
    input.className = "";
    input.disabled = true;
    setFeedback("Hmm, deixa eu pensar...", "");

    await fadeOutImage();
    imageWrapper.innerHTML = LOADING_HTML;

    currentWord = pickWord();
    const style = randomItem(currentWord.styles || STYLES);
    console.info(
        `[seeandtype] new round: "${currentWord.pt}" (id ${currentWord.id}, ${currentWord.category}, style ${style})`,
        { word: currentWord, style }
    );

    try {
        const data = await fetchImage(currentWord.prompt, style);

        const img = document.createElement("img");
        img.src = `data:${data.mimeType || "image/png"};base64,${data.base64}`;
        img.alt = "Imagem para adivinhar";
        img.className = "reveal";

        imageWrapper.innerHTML = "";
        imageWrapper.appendChild(img);
        setFeedback("Que palavra é essa?", "");

    } catch (err) {
        console.error("[aprender] Erro ao carregar imagem:", err);
        location.reload();
    }

    input.disabled = false;
}

function checkAnswer() {
    if (!normalize(input.value)) return;

    if (isCorrectAnswer(input.value, currentWord)) {
        // ── Correct! ──
        input.className = "correct glow";
        setFeedback("Muito bem! 🎉", "correct");
        setGirlPose("happy");
        input.disabled = true;
        playSound(correctSound);
        burstConfetti();
        flyCoin();
        incrementScore();

        setTimeout(nextRound, 1800);

    } else {
        // ── Wrong ──
        attempts++;
        input.className = "wrong";
        playSound(wrongSound);

        if (attempts >= MAX_ATTEMPTS) {
            showAnswerReveal(currentWord.pt);
            setGirlPose("sad");
            input.disabled = true;
            deductScore();
            setTimeout(nextRound, 2500);
        } else {
            const left = MAX_ATTEMPTS - attempts;
            setFeedback(left === 1 ? "Tente de novo! Última chance!" : `Tente de novo! Restam ${left} chances`, "wrong");
            setGirlPose("sad");
            girlTimer = setTimeout(() => setGirlPose("idle"), 1200);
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