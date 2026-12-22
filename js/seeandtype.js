// The server (api/game.js) picks the words, checks the answers and keeps the coins.
// This file only shows them.

// ── Configuration ──────────────────────────────────────────────
const CORRECT_SOUND_PATH = "sounds/correct.mp3";
const WRONG_SOUND_PATH   = "sounds/wrong.mp3";
const RETRY_DELAYS_MS    = [4000, 8000, 15000]; // the last one repeats

// ── State ──────────────────────────────────────────────────────
let currentRoundId = null;
let upcoming = null;     // the next round, requested while the current one is played
let checking = false;    // an answer is on its way to the server
let playId = 0;          // changes on login/logout, so older timers and requests are ignored
let signupMode = false;

// ── DOM elements ───────────────────────────────────────────────
const imageWrapper = document.getElementById("image-wrapper");
const input        = document.getElementById("answer-input");
const feedback     = document.getElementById("feedback");
const scoreValue   = document.getElementById("score-value");
const coinIcon     = document.getElementById("coin-icon");
const hint         = document.getElementById("hint");
const bubble       = document.getElementById("bubble");
const girl         = document.querySelector("#girl-row svg.girl");
const greeting     = document.getElementById("greeting");
const logoutButton = document.getElementById("logout");
const authForm     = document.getElementById("auth");
const authError    = document.getElementById("auth-error");
const authSubmit   = document.getElementById("auth-submit");
const tabLogin     = document.getElementById("tab-login");
const tabSignup    = document.getElementById("tab-signup");
const importRow    = document.getElementById("import-row");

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

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/** POST to the game server. Throws an Error with .code; code "offline" means no usable reply. */
async function api(action, data) {
    let res, body;
    try {
        res = await fetch("/api/game", {
            method : "POST",
            headers: { "Content-Type": "application/json" },
            body   : JSON.stringify({ ...data, action }),
        });
        body = await res.json();
    } catch {
        throw Object.assign(new Error("Ops, a internet falhou. Tente de novo!"), { code: "offline" });
    }
    if (!res.ok) throw Object.assign(new Error(body.error), { code: body.code });
    return body;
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

// ── Profile ────────────────────────────────────────────────────

function showAuth(oldCoins = 0) {
    playId++;
    upcoming = null;
    currentRoundId = null;
    document.body.classList.add("signed-out");
    greeting.textContent = "";
    imageWrapper.innerHTML = "";
    input.value = "";
    input.disabled = true;
    setGirlPose("idle");
    setFeedback("Oi! Quem vai jogar?", "");

    authForm.reset();
    importRow.dataset.coins = oldCoins;
    document.getElementById("import-coins").textContent = oldCoins;
    setAuthMode(false);
}

function setAuthMode(signup) {
    signupMode = signup;
    authError.textContent = "";
    authSubmit.textContent = signup ? "Criar perfil" : "Entrar";
    tabLogin.setAttribute("aria-pressed", String(!signup));
    tabSignup.setAttribute("aria-pressed", String(signup));
    document.getElementById("name-row").hidden = !signup;
    importRow.hidden = !signup || !(Number(importRow.dataset.coins) > 0);
    authForm.elements.password.autocomplete = signup ? "new-password" : "current-password";
}

function startGame(player) {
    playId++;
    upcoming = null;
    document.body.classList.remove("signed-out");
    greeting.textContent = `Oi, ${player.name}!`;
    scoreValue.textContent = player.coins;
    imageWrapper.innerHTML = LOADING_HTML;
    nextRound();
}

async function submitAuth(e) {
    e.preventDefault();
    const { displayName, username, password, importCoins } = authForm.elements;
    authError.textContent = "";
    authSubmit.disabled = true;
    try {
        const credentials = { username: username.value, password: password.value };
        const { player } = signupMode
            ? await api("signup", {
                ...credentials,
                displayName: displayName.value,
                importCoins: !importRow.hidden && importCoins.checked,
            })
            : await api("login", credentials);
        authForm.reset();
        startGame(player);
    } catch (err) {
        authError.textContent = err.message;
    } finally {
        authSubmit.disabled = false;
    }
}

/** Show the login screen, offering the old game's coins if this browser has any. */
async function openAuth() {
    const { oldCoins } = await api("me").catch(() => ({}));
    showAuth(oldCoins);
}

async function logout() {
    logoutButton.disabled = true;
    try {
        await api("logout");
        await openAuth();
    } catch (err) {
        setFeedback(err.message, "wrong");
    } finally {
        logoutButton.disabled = false;
    }
}

// ── Round flow ─────────────────────────────────────────────────

/** Ask the server for a round until one arrives. Only a missing session or the daily limit stop it. */
function requestRound() {
    const id = playId;
    const request = { ready: false, waiting: false, failed: false };

    request.showFailure = () => setFeedback("Ops! O desenho não ficou pronto. Vou tentar de novo...", "");

    request.promise = (async () => {
        for (let attempt = 0; id === playId; attempt++) {
            try {
                const { roundId, image } = await api("round");
                const img = document.createElement("img");
                img.src = `data:${image.mimeType};base64,${image.base64}`;
                img.alt = "Imagem para adivinhar";
                img.className = "reveal";
                await img.decode().catch(() => {}); // ready to paint at once
                request.ready = true;
                return { roundId, img };
            } catch (err) {
                if (err.code === "no_session" || err.code === "daily_limit") throw err;
                console.warn("[seeandtype] round failed:", err.code);
                request.failed = true;
                if (request.waiting && id === playId) request.showFailure();
                await sleep(RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]);
            }
        }
        return null; // logged out meanwhile
    })();
    request.promise.catch(() => {}); // handled by nextRound, when the round is needed
    return request;
}

async function nextRound() {
    const id = playId;
    const request = upcoming || requestRound();
    upcoming = null;
    currentRoundId = null;

    setGirlPose("idle");
    input.value = "";
    input.className = "";
    input.disabled = true;
    if (!request.ready) setFeedback("Hmm, deixa eu pensar...", "");

    await fadeOutImage();
    if (id !== playId) return;

    if (!request.ready) {
        imageWrapper.innerHTML = LOADING_HTML;
        request.waiting = true;
        if (request.failed) request.showFailure();
    }

    let round;
    try {
        round = await request.promise;
    } catch (err) {
        if (id !== playId) return;
        if (err.code === "no_session") { openAuth(); return; }
        imageWrapper.innerHTML = "";
        setFeedback(err.message, ""); // daily limit
        return;
    }
    if (!round || id !== playId) return;

    currentRoundId = round.roundId;
    imageWrapper.innerHTML = "";
    imageWrapper.appendChild(round.img);
    setFeedback("Que palavra é essa?", "");
    input.disabled = false;

    upcoming = requestRound();
}

/** Run nextRound after a delay, unless the player logged out meanwhile. */
function scheduleNextRound(ms) {
    const id = playId;
    setTimeout(() => { if (id === playId) nextRound(); }, ms);
}

async function checkAnswer() {
    if (checking || !currentRoundId || !input.value.trim()) return;

    const id = playId;
    checking = true;
    input.readOnly = true; // not disabled: that would take the focus away after a wrong answer
    try {
        const reply = await api("answer", { roundId: currentRoundId, answer: input.value });
        if (id === playId) showResult(reply);
    } catch (err) {
        if (id !== playId) return;
        if (err.code === "no_session") { openAuth(); return; }
        if (err.code === "round_expired" || err.code === "no_round") {
            input.disabled = true;
            setFeedback("Essa imagem já passou. Vamos para outra!", "");
            scheduleNextRound(1800);
            return;
        }
        setFeedback(err.message, ""); // her text stays there: Enter tries again
    } finally {
        checking = false;
        input.readOnly = false;
    }
}

function showResult({ result, attemptsLeft, coins, word }) {
    if (result === "correct") {
        // ── Correct! ──
        input.className = "correct glow";
        setFeedback("Muito bem! 🎉", "correct");
        setGirlPose("happy");
        input.disabled = true;
        playSound(correctSound);
        burstConfetti();
        flyCoin(); // the coin pop plays when it lands
        scoreValue.textContent = coins;

        scheduleNextRound(1800);

    } else {
        // ── Wrong ──
        input.className = "wrong";
        playSound(wrongSound);

        if (result === "lost") {
            showAnswerReveal(word);
            setGirlPose("sad");
            input.disabled = true;
            scoreValue.textContent = coins;
            replayClass(scoreValue, "penalty");
            scheduleNextRound(2500);
        } else {
            setFeedback(attemptsLeft === 1 ? "Tente de novo! Última chance!" : `Tente de novo! Restam ${attemptsLeft} chances`, "wrong");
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
authForm.addEventListener("submit", submitAuth);
tabLogin.addEventListener("click", () => setAuthMode(false));
tabSignup.addEventListener("click", () => setAuthMode(true));
logoutButton.addEventListener("click", logout);

// ── Init ───────────────────────────────────────────────────────

document.addEventListener("DOMContentLoaded", async () => {
    input.disabled = true;
    for (let attempt = 0; ; attempt++) {
        try {
            const { player, oldCoins } = await api("me");
            if (player) startGame(player); else showAuth(oldCoins);
            return;
        } catch {
            setFeedback("Ops! A internet falhou. Vou tentar de novo...", "");
            await sleep(RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]);
        }
    }
});
