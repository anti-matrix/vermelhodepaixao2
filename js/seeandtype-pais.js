// Parent page of See and Type: treats to hand over. The server (api/game.js) checks who may use it.

const message   = document.getElementById("message");
const login     = document.getElementById("login");
const lists     = document.getElementById("lists");
const refresh   = document.getElementById("refresh");
const logout    = document.getElementById("logout");

let coinsPerReal = 100;
let latestLoad = 0; // only the newest list request may draw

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
        throw Object.assign(new Error("A internet falhou. Tente de novo."), { code: "offline" });
    }
    if (!res.ok) throw Object.assign(new Error(body.error), { code: body.code });
    return body;
}

function setMessage(text, isError = false) {
    message.textContent = text;
    message.className = isError ? "error" : "";
}

function make(tag, className, ...children) {
    const el = document.createElement(tag);
    el.className = className;
    el.append(...children);
    return el;
}

function makeButton(text, className, onClick) {
    const button = make("button", className, text);
    button.type = "button";
    button.addEventListener("click", onClick);
    return button;
}

function iconSvg(itemId) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(NS, "use");
    use.setAttribute("href", `imgs/shop-icons.svg#${itemId}`);
    svg.append(use);
    return svg;
}

const formatCoins = (n) =>
    `${n.toLocaleString("pt-BR")} moedas (${(n / coinsPerReal).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })})`;

const formatDate = (iso) =>
    new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

function showLogin(text = "", isError = false) {
    latestLoad++;
    setMessage(text, isError);
    login.hidden = false;
    lists.hidden = refresh.hidden = logout.hidden = true;
}

/** Load and draw everything. note: a message to keep above the lists. */
async function load(note = "", noteIsError = false) {
    const id = ++latestLoad;
    try {
        const reply = await api("parent_orders");
        if (id !== latestLoad) return;
        coinsPerReal = reply.coinsPerReal;
        draw(reply);
        setMessage(note, noteIsError);
        login.hidden = true;
        lists.hidden = refresh.hidden = logout.hidden = false;
    } catch (err) {
        if (id !== latestLoad) return;
        if (err.code === "no_session") { showLogin(); return; }
        setMessage(err.message, true);
        if (err.code === "not_parent") lists.hidden = true;
        refresh.hidden = logout.hidden = false;
    }
}

function draw({ orders, players }) {
    const fill = (id, rows, empty) =>
        document.getElementById(id).replaceChildren(...(rows.length ? rows : [make("li", "row", empty)]));

    fill("pending", orders.filter((o) => o.status === "pending").reverse().map(pendingRow), "Nada para entregar agora.");
    fill("past", orders.filter((o) => o.status !== "pending").map(pastRow), "Nenhum pedido ainda.");
    fill("players", players.map((p) => make("li", "row", make("div", "info",
        make("strong", "", p.name),
        make("small", "", `Saldo: ${formatCoins(p.coins)}`),
        make("small", "", `Total entregue: ${formatCoins(p.delivered)}`)))), "Nenhum perfil ainda.");
}

function orderInfo(order, ...lines) {
    return make("div", "info",
        make("strong", "", `${order.name} para ${order.player}`),
        ...lines.map((line) => make("small", "", line)));
}

function pendingRow(order) {
    const actions = make("div", "actions");

    const resolve = async (action, done) => {
        for (const button of actions.querySelectorAll("button")) button.disabled = true;
        try {
            await api(action, { orderId: order.id });
            await load(done);
        } catch (err) {
            if (err.code === "no_session") { showLogin("Entre de novo para continuar."); return; }
            await load(err.message, true); // the list shows what really happened
            for (const button of actions.querySelectorAll("button")) button.disabled = false; // if it couldn't load
        }
    };

    const askFirst = () => {
        const no = makeButton("Não", "", showActions);
        actions.replaceChildren(
            make("span", "", `Cancelar e devolver ${order.price} moedas?`),
            makeButton("Sim, cancelar", "main", () => resolve("parent_cancel", "Pedido cancelado. As moedas voltaram.")),
            no);
        no.focus();
    };

    const showActions = () => actions.replaceChildren(
        makeButton("Entreguei", "main", () => resolve("parent_deliver", `${order.name} entregue!`)),
        makeButton("Cancelar e devolver moedas", "", askFirst));

    showActions();
    return make("li", "row", iconSvg(order.itemId),
        orderInfo(order, formatCoins(order.price), `Pedido em ${formatDate(order.createdAt)}`), actions);
}

function pastRow(order) {
    return make("li", "row past", iconSvg(order.itemId),
        orderInfo(order, `${formatCoins(order.price)}, ${formatDate(order.resolvedAt)}`),
        make("span", `status ${order.status}`, order.status === "delivered" ? "Entregue" : "Cancelado"));
}

login.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submit = login.querySelector("button");
    submit.disabled = true;
    try {
        await api("login", { username: login.elements.username.value, password: login.elements.password.value });
        login.reset();
        login.hidden = true;
        setMessage("Carregando...");
        await load();
    } catch (err) {
        setMessage(err.message, true);
    } finally {
        submit.disabled = false;
    }
});

logout.addEventListener("click", async () => {
    try {
        await api("logout");
        showLogin();
    } catch (err) {
        setMessage(err.message, true);
    }
});

refresh.addEventListener("click", () => load());
load();
