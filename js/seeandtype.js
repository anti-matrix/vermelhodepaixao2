// The server (api/game.js) picks the words, checks the answers, keeps the coins and runs the shop.
// This file only shows them.

// ── Configuration ──────────────────────────────────────────────
const CORRECT_SOUND_PATH = "sounds/correct.mp3";
const WRONG_SOUND_PATH   = "sounds/wrong.mp3";
const RETRY_DELAYS_MS    = [4000, 8000, 15000]; // the last one repeats
const SHOP_MIN_HEIGHT    = 240;                  // px; with less room the panel becomes a button
const SHOP_MARGIN        = 32;                   // px; same as #shop-panel left/top and #girl-row bottom
const SHOP_GAP           = 16;                   // px between the panel and the girl
const BOUGHT_MESSAGE_MS  = 2500;
const ORDER_MESSAGE_MS   = 3500;                 // "Seu Kit Kat chegou!", between rounds
const SHOP_WAIT_MS       = 1500;                 // longest wait for the orders before a round

// ── State ──────────────────────────────────────────────────────
let currentRoundId = null;
let upcoming = null;     // the next round, requested while the current one is played
let checking = false;    // an answer is on its way to the server
let playId = 0;          // changes on login/logout, so older timers and requests are ignored
let signupMode = false;
let coins = 0;
let coinsVersion = -1;   // grows with every coin change on the server; older replies are ignored
let wantInputFocus = false; // the shop closed while the input was disabled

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
const girlRow      = document.getElementById("girl-row");
const shop         = document.getElementById("shop");
const shopPanel    = document.getElementById("shop-panel");
const shopDialog   = document.getElementById("shop-dialog");
const shopStatus   = document.getElementById("shop-status");
const shopCards    = document.getElementById("shop-cards");
const shopAsk      = document.getElementById("shop-ask");
const shopError    = document.getElementById("shop-error");
const shopYes      = document.getElementById("shop-yes");
const shopNo       = document.getElementById("shop-no");
const myTreats     = document.getElementById("my-treats");
const openOrders   = document.getElementById("open-orders");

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

/** Show the coins of a server reply, unless a newer reply is already on the screen. */
function setCoins(reply) {
    if (reply.coinsVersion < coinsVersion) return;
    coins = reply.coins;
    coinsVersion = reply.coinsVersion;
    scoreValue.textContent = coins;
    updateCards();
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
    resetShop();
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
    resetShop();
    document.body.classList.remove("signed-out");
    greeting.textContent = `Oi, ${player.name}!`;
    setCoins(player);
    document.body.classList.toggle("is-parent", player.isParent); // shows Pedidos; the server checks every parent action anyway
    openOrders.textContent = "Pedidos";
    placeShop();
    loadShop();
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
                const started = performance.now();
                const { roundId, image, debug } = await api("round");
                if (debug) debug.ms = Math.round(performance.now() - started);
                const img = document.createElement("img");
                img.src = `data:${image.mimeType};base64,${image.base64}`;
                img.alt = "Imagem para adivinhar";
                img.className = "reveal";
                await img.decode().catch(() => {}); // ready to paint at once
                request.ready = true;
                return { roundId, img, debug };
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

/** Temporary, for testing. debug: the word object with its answers, and the image prompt. */
function logRound({ roundId, debug }) {
    if (!debug) return;
    const { word, style } = debug;
    const answers = [word.pt, ...(word.alt || [])].join(" / ");
    console.info(`[seeandtype] new round: "${answers}" (id ${word.id}, ${word.category}, style ${style})`, { roundId, ...debug });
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

    if (!request.ready) imageWrapper.innerHTML = LOADING_HTML;
    const toldNews = await showOrderNews();
    if (id !== playId) return;

    if (!request.ready) {
        if (toldNews) setFeedback("Hmm, deixa eu pensar...", "");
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
    logRound(round);
    imageWrapper.innerHTML = "";
    imageWrapper.appendChild(round.img);
    setFeedback("Que palavra é essa?", "");
    input.disabled = false;
    if (wantInputFocus) focusInput();

    upcoming = requestRound();
}

/** Run nextRound after a delay, unless the player logged out meanwhile. */
function scheduleNextRound(ms) {
    const id = playId;
    loadShop(); // treats may have been delivered or cancelled: nextRound tells her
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

function showResult({ result, attemptsLeft, word, ...wallet }) {
    setCoins(wallet);
    if (result === "correct") {
        // ── Correct! ──
        input.className = "correct glow";
        setFeedback("Muito bem! 🎉", "correct");
        setGirlPose("happy");
        input.disabled = true;
        playSound(correctSound);
        burstConfetti();
        flyCoin(); // the coin pop plays when it lands

        scheduleNextRound(1800);

    } else {
        // ── Wrong ──
        input.className = "wrong";
        playSound(wrongSound);

        if (result === "lost") {
            showAnswerReveal(word);
            setGirlPose("sad");
            input.disabled = true;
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

// ── Lojinha ────────────────────────────────────────────────────

let shopItems = [];
let coinsPerReal = 100;
let orders = [];
let ordersVersion = -1; // coinsVersion of the reply the orders came from
let shopRequests = 0;   // loadShop calls so far, and the newest one whose orders were used
let ordersRequest = 0;
let shopLoading = Promise.resolve();
const toldOrders = new Set(); // messages already shown here, in case saving that failed
let asking = null;      // { item, requestId } while the question is open
let buying = false;
let bought = null;      // the "Oba!" message on the bubble, and what it replaced

function iconSvg(icon) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "shop-icon");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(NS, "use");
    use.setAttribute("href", `imgs/shop-icons.svg#${icon || "presente"}`);
    svg.append(use);
    return svg;
}

function coinSvg() {
    const svg = coinIcon.cloneNode(true);
    svg.removeAttribute("id");
    svg.setAttribute("class", "coin");
    svg.setAttribute("aria-hidden", "true");
    return svg;
}

function make(tag, className, ...children) {
    const el = document.createElement(tag);
    el.className = className;
    el.append(...children);
    return el;
}

const formatReais = (n) => (n / coinsPerReal).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function resetShop() {
    if (shopDialog.open) shopDialog.close();
    coins = 0;
    coinsVersion = -1;
    ordersVersion = -1;
    orders = [];
    shopItems = [];
    bought = null;
    buying = false;
    wantInputFocus = false;
    shopCards.replaceChildren();
    closeQuestion();
    renderOrders();
    shopStatus.textContent = "Abrindo a Lojinha...";
    shopStatus.hidden = false;
}

function loadShop() {
    return shopLoading = fetchShop();
}

async function fetchShop() {
    const id = playId;
    const request = ++shopRequests;
    let reply;
    try {
        reply = await api("shop");
    } catch (err) {
        if (id === playId && !shopItems.length) shopStatus.textContent = err.message; // tried again next round
        return;
    }
    if (id !== playId) return;

    if (JSON.stringify(reply.items) !== JSON.stringify(shopItems)) {
        shopItems = reply.items;
        coinsPerReal = reply.coinsPerReal;
        renderCards();
        placeShop(); // longer names need a taller bubble
    }
    shopStatus.hidden = true;
    setCoins(reply);
    // Delivering doesn't change the coins, so replies with the same version are told apart by request
    if (reply.coinsVersion > ordersVersion || (reply.coinsVersion === ordersVersion && request > ordersRequest)) {
        ordersVersion = reply.coinsVersion;
        ordersRequest = request;
        orders = reply.orders;
        renderOrders();
        if (reply.pendingOrders !== undefined) openOrders.textContent = `Pedidos (${reply.pendingOrders})`;
    }
}

/**
 * Between rounds: tell her about each order delivered or cancelled since the last time.
 * Resolves to true if it said anything. What she couldn't see now waits for the next round.
 */
async function showOrderNews() {
    const id = playId;
    let told = false;
    await Promise.race([shopLoading, sleep(SHOP_WAIT_MS)]);

    const key = (o) => `${o.id} ${o.resolvedAt}`;
    while (id === playId && !shopDialog.open && !document.hidden) {
        const order = orders.findLast((o) => o.unseen && !toldOrders.has(key(o))); // oldest first
        if (!order) break;
        toldOrders.add(key(order));
        told = true;
        if (order.status === "delivered") {
            setFeedback(`Seu ${order.name} chegou! 🎉`, "correct");
            setGirlPose("happy");
        } else {
            setFeedback(`O pedido de ${order.name} foi cancelado. Suas ${order.price} moedas voltaram!`, "");
            setGirlPose("idle");
        }
        api("orders_seen", { orders: [{ id: order.id, status: order.status }] })
            .catch((err) => console.warn("[seeandtype] message not marked as seen:", err.code));
        await sleep(ORDER_MESSAGE_MS);
    }
    if (told && id === playId) setGirlPose("idle");
    return told;
}

function renderCards() {
    shopCards.replaceChildren(...shopItems.map((item) => {
        const button = make("button", "shop-button", "Trocar");
        button.type = "button";
        button.setAttribute("aria-label", `Trocar por ${item.name}`);
        button.addEventListener("click", () => openQuestion(item));

        const missing = make("div", "shop-missing", make("div", "shop-bar", make("span", "")), make("span", "shop-missing-text"));
        const card = make("li", "shop-card",
            iconSvg(item.icon),
            make("div", "shop-name", item.name),
            make("div", "shop-price", coinSvg(), String(item.price)),
            make("div", "shop-reais", formatReais(item.price)),
            button,
            missing);
        card.dataset.price = item.price;
        return card;
    }));
    updateCards();
}

/** Coins changed: each card shows its button or how much is missing. */
function updateCards() {
    document.getElementById("shop-coins").replaceChildren(coinSvg(), String(coins));
    for (const card of shopCards.children) {
        const price = Number(card.dataset.price);
        const enough = coins >= price;
        card.querySelector(".shop-button").hidden = !enough;
        card.querySelector(".shop-missing").hidden = enough;
        card.querySelector(".shop-bar span").style.width = `${Math.min(100, coins / price * 100)}%`;
        card.querySelector(".shop-missing-text").textContent = `Faltam ${price - coins}`;
    }
}

function renderOrders() {
    const visible = orders.filter((o) => o.status !== "cancelled");
    myTreats.hidden = !visible.length;
    myTreats.querySelector("ul").replaceChildren(...visible.map((o) => make("li", "",
        iconSvg(o.icon),
        make("span", "", o.name),
        make("span", `treat-status ${o.status}`, o.status === "delivered" ? "Entregue" : "Esperando"))));
}

function openQuestion(item) {
    asking = { item, requestId: crypto.randomUUID(), failed: false }; // retries reuse the same id
    shopAsk.querySelector("use").setAttribute("href", `imgs/shop-icons.svg#${item.icon}`);
    document.getElementById("shop-question").textContent = `Trocar ${item.price} moedas por ${item.name}?`;
    shopError.textContent = "";
    shopAsk.hidden = false;
    shopCards.hidden = true;
    shop.parentElement.scrollTop = 0;
    shopYes.focus();
}

function closeQuestion() {
    asking = null;
    shopYes.disabled = shopNo.disabled = false;
    shopAsk.hidden = true;
    shopCards.hidden = false;
}

function refuseQuestion() {
    const { item, failed } = asking;
    closeQuestion();
    if (failed) loadShop(); // the reply was lost, so the purchase may have happened
    shopCards.children[shopItems.indexOf(item)]?.querySelector(".shop-button").focus();
}

async function confirmBuy() {
    if (buying || !asking) return;
    const id = playId;
    const { item, requestId } = asking;
    buying = true;
    shopYes.disabled = shopNo.disabled = true;
    shopError.textContent = "";
    try {
        const reply = await api("buy", { itemId: item.id, price: item.price, requestId });
        if (id !== playId) return;
        setCoins(reply);
        if (reply.coinsVersion >= ordersVersion) {
            ordersVersion = reply.coinsVersion;
            orders = [reply.order, ...orders.filter((o) => o.id !== reply.order.id)];
            renderOrders();
        }
        closeQuestion();
        if (shopDialog.open) shopDialog.close(); else focusInput(); // closing also focuses the input
        celebratePurchase(reply.order.name);
    } catch (err) {
        if (id !== playId) return;
        if (err.code === "no_session") { openAuth(); return; }
        if (err.code === "price_changed" || err.code === "no_item") {
            closeQuestion();
            await loadShop();
            if (id !== playId) return;
            shopStatus.textContent = err.message; // above the updated cards, until the next refresh
            shopStatus.hidden = false;
            shop.parentElement.scrollTop = 0;
            return;
        }
        asking.failed = true;
        shopError.textContent = err.message;
        shopYes.disabled = shopNo.disabled = false;
        if (err.code === "not_enough_coins") loadShop();
    } finally {
        if (id === playId) buying = false;
    }
}

/** Happy girl and "Oba!" for a moment; then the bubble gets its text back, unless the round changed it. */
function celebratePurchase(name) {
    const stillShowing = bought && feedback.firstChild === bought.node;
    const before = stillShowing ? bought.before : { nodes: [...feedback.childNodes], type: feedback.className };
    clearTimeout(bought?.timer);

    setFeedback(`Oba! ${name} guardado para você!`, "correct");
    setGirlPose("happy");
    girlTimer = setTimeout(() => setGirlPose("idle"), BOUGHT_MESSAGE_MS); // any other pose cancels it
    burstConfetti();
    replayClass(scoreValue, "bump");

    const mine = { node: feedback.firstChild, before };
    mine.timer = setTimeout(() => {
        if (feedback.firstChild === mine.node) {
            feedback.replaceChildren(...before.nodes);
            feedback.className = before.type;
        }
        if (bought === mine) bought = null;
    }, BOUGHT_MESSAGE_MS);
    bought = mine;
}

/** Focus the answer input now, or as soon as the next image enables it. */
function focusInput() {
    wantInputFocus = input.disabled;
    if (!input.disabled && !shopDialog.open) input.focus();
}

/** Height of the girl's row with the longest text its bubble can show. */
function tallestGirlRow() {
    const probe = girlRow.cloneNode(true);
    probe.removeAttribute("id");
    probe.style.cssText =
        `position: fixed; left: 0; top: 0; visibility: hidden; animation: none; display: flex; align-items: flex-end; gap: 10px; width: ${girlRow.offsetWidth}px`;
    // The styles that matter hang on ids, so copy the computed ones
    const [svg, box] = [probe.querySelector("svg"), probe.querySelector("#bubble")];
    svg.style.cssText = `width: ${getComputedStyle(girl).width}; height: auto; flex-shrink: 0`;
    document.body.append(probe);
    const text = probe.querySelector("#feedback");
    let tallest = girlRow.offsetHeight;
    const longest = [...shopItems, ...orders].reduce((a, { name }) => (name.length > a.length ? name : a), "Bolinho Treloso");
    for (const message of [
        "Ops! O desenho não ficou pronto. Vou tentar de novo...",
        `O pedido de ${longest} foi cancelado. Suas 1000 moedas voltaram!`,
    ]) {
        text.textContent = message;
        tallest = Math.max(tallest, probe.offsetHeight, box.offsetHeight);
    }
    probe.remove();
    return tallest;
}

/** Put the shop in the panel if there is room above the girl; otherwise in the dialog. */
function placeShop() {
    if (document.body.classList.contains("signed-out")) return;
    const room = wideWindow.matches ? window.innerHeight - tallestGirlRow() - 2 * SHOP_MARGIN - SHOP_GAP : 0;
    const inPanel = room >= SHOP_MIN_HEIGHT;
    if (inPanel && shopDialog.open) shopDialog.close();

    const place = inPanel ? shopPanel : shopDialog;
    if (shop.parentElement !== place) place.append(shop);
    shopPanel.hidden = !inPanel;
    shopPanel.style.maxHeight = `${room}px`;
    document.body.classList.toggle("shop-in-panel", inPanel);
}

const wideWindow = window.matchMedia("(min-width: 1200px)");
window.addEventListener("resize", placeShop);
new ResizeObserver(placeShop).observe(girlRow);

document.getElementById("open-shop").addEventListener("click", () => {
    shopDialog.showModal();
    loadShop();
});
document.getElementById("close-shop").addEventListener("click", () => shopDialog.close());
shopDialog.addEventListener("click", (e) => { if (e.target === shopDialog) shopDialog.close(); }); // the backdrop
shopDialog.addEventListener("close", () => {
    if (asking && !buying) closeQuestion();
    if (!document.body.classList.contains("signed-out")) focusInput();
});
shopYes.addEventListener("click", confirmBuy);
shopNo.addEventListener("click", refuseQuestion);
document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !document.body.classList.contains("signed-out")) loadShop();
});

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
