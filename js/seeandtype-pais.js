// Parent page of See and Type: treats to hand over, players and the shop's catalog. The server (api/game.js) checks who may use it.

const message   = document.getElementById("message");
const login     = document.getElementById("login");
const lists     = document.getElementById("lists");
const refresh   = document.getElementById("refresh");
const logout    = document.getElementById("logout");

const notParent = document.getElementById("not-parent");

const REFRESH_MS = 30_000;

let coinsPerReal = 100;
let latestLoad = 0;      // only the newest list request may draw
let confirming = null;   // id of the order whose cancel question is open
let editing = null;      // id of the treat being edited, or "new"
let data = null;         // the latest parent_orders reply
let autoError = false;   // the message on the screen came from an automatic refresh
const drawn = new Map(); // list id -> JSON of what it shows, so an unchanged list isn't rebuilt
const statements = new Map(); // player id -> its open statement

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

function iconSvg(icon) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(NS, "use");
    use.setAttribute("href", `imgs/shop-icons.svg#${icon || "presente"}`);
    svg.append(use);
    return svg;
}

const formatReais = (n) => (n / coinsPerReal).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const formatCoins = (n) => `${n.toLocaleString("pt-BR")} moedas (${formatReais(n)})`;

const formatDate = (iso) =>
    new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

// ── Loading ────────────────────────────────────────────────────

/** Show one part of the page: "login", "not-parent" or "lists". */
function showPart(part) {
    login.hidden = part !== "login";
    notParent.hidden = part !== "not-parent";
    lists.hidden = refresh.hidden = logout.hidden = part !== "lists";
    if (part === "lists") return;
    latestLoad++;
    confirming = editing = data = null;
    drawn.clear();
    statements.clear();
}

function showLogin(text = "", isError = false) {
    showPart("login");
    setMessage(text, isError);
}

/** Load and draw everything. note: a message to keep above the lists. auto: nobody asked for it. */
async function load({ note = "", isError = false, auto = false } = {}) {
    const id = ++latestLoad;
    try {
        const reply = await api("parent_orders");
        if (id !== latestLoad) return;
        coinsPerReal = reply.coinsPerReal;
        data = reply;
        showPart("lists");
        draw();
        if (!auto || autoError) setMessage(note, isError);
        autoError = false;
    } catch (err) {
        if (id !== latestLoad) return;
        if (err.code === "no_session") { showLogin(); return; }
        if (err.code === "not_parent") { showPart("not-parent"); setMessage(""); return; }
        setMessage(err.message, true);
        autoError = auto;
        refresh.hidden = false;
    }
}

function autoRefresh() {
    if (!document.hidden && !lists.hidden) load({ auto: true });
}

/** Rebuild a list only if its data changed, so a refresh doesn't take the focus away. */
function fill(id, rows, makeRow, empty) {
    const json = JSON.stringify(rows);
    if (drawn.get(id) === json) return false;
    drawn.set(id, json);
    document.getElementById(id).replaceChildren(...(rows.length ? rows.map(makeRow) : [make("li", "row", empty)]));
    return true;
}

function draw() {
    const { orders, players, items } = data;
    const pending = orders.filter((o) => o.status === "pending").reverse();

    // An open question or form stays as it is; the list catches up when it closes
    if (!pending.some((o) => o.id === confirming)) confirming = null;
    if (!confirming) fill("pending", pending, pendingRow, "Nada para entregar agora.");
    fill("past", orders.filter((o) => o.status !== "pending"), pastRow, "Nenhum pedido ainda.");
    fill("players", players, playerRow, "Nenhum perfil ainda.");
    if (!editing) drawItems();
}

/** Run a server action for a row: its buttons wait, then everything is loaded again. */
async function act(buttons, action, body, note) {
    for (const button of buttons) button.disabled = true;
    try {
        await api(action, body);
        await load({ note });
    } catch (err) {
        if (err.code === "no_session") { showLogin("Entre de novo para continuar."); return; }
        await load({ note: err.message, isError: true }); // the lists show what really happened
    } finally {
        for (const button of buttons) button.disabled = false; // rows that are still there
    }
}

// ── Orders ─────────────────────────────────────────────────────

function orderInfo(order, ...lines) {
    return make("div", "info",
        make("strong", "", `${order.name} para ${order.player}`),
        ...lines.map((line) => make("small", "", line)));
}

function pendingRow(order) {
    const actions = make("div", "actions");

    const resolve = (action, note) => {
        confirming = null;
        act(actions.querySelectorAll("button"), action, { orderId: order.id }, note).then(() => {
            if (actions.isConnected) showActions(); // it didn't work and the order is still pending
        });
    };

    const askFirst = () => {
        confirming = order.id;
        const no = makeButton("Não", "", () => {
            confirming = null;
            showActions();
            draw(); // what arrived while the question was open
        });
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
    return make("li", "row", iconSvg(order.icon),
        orderInfo(order, formatCoins(order.price), `Pedido em ${formatDate(order.createdAt)}`), actions);
}

function pastRow(order) {
    const row = make("li", "row past", iconSvg(order.icon),
        orderInfo(order, `${formatCoins(order.price)}, ${formatDate(order.resolvedAt)}`),
        make("span", `status ${order.status}`, order.status === "delivered" ? "Entregue" : "Cancelado"));
    if (order.canUndo) {
        const undo = makeButton("Desfazer", "", () =>
            act([undo], "parent_undo", { orderId: order.id }, `${order.name} voltou para a lista de entrega.`));
        undo.setAttribute("aria-label", `Desfazer a entrega de ${order.name}`);
        row.append(undo);
    }
    return row;
}

// ── Players ────────────────────────────────────────────────────

const REASONS = {
    correct : () => "Palavra certa",
    miss    : () => "Palavra errada",
    purchase: (item) => `Compra: ${item}`,
    refund  : (item) => `Devolução: ${item}`,
    import  : () => "Moedas do jogo antigo",
};

async function loadStatement(playerId, box) {
    try {
        const { movements } = await api("parent_statement", { playerId });
        box.replaceChildren(movements.length
            ? make("ul", "", ...movements.map((m) => make("li", "",
                make("small", "", formatDate(m.at)),
                make("span", "", REASONS[m.reason]?.(m.item) ?? m.reason),
                make("b", m.delta > 0 ? "plus" : "", m.delta > 0 ? `+${m.delta}` : String(m.delta).replace("-", "−")))))
            : "Nenhum movimento ainda.");
    } catch (err) {
        box.replaceChildren(err.message);
    }
}

function playerRow(player) {
    const toggle = makeButton("", "", () => {
        const open = statements.get(player.id);
        if (open) {
            open.remove();
            statements.delete(player.id);
        } else {
            const box = make("div", "statement", "Carregando...");
            statements.set(player.id, box);
            row.append(box);
            loadStatement(player.id, box);
        }
        label();
    });
    const label = () => {
        const isOpen = statements.has(player.id);
        toggle.textContent = isOpen ? "Fechar extrato" : "Ver extrato";
        toggle.setAttribute("aria-expanded", String(isOpen));
    };
    label();

    const row = make("li", "row", make("div", "info",
        make("strong", "", player.name),
        make("small", "", `Saldo: ${formatCoins(player.coins)}`),
        make("small", "", `Entregue neste mês: ${formatReais(player.deliveredMonth)}`),
        make("small", "", `Entregue no total: ${formatReais(player.delivered)}`)), toggle);

    // The coins changed while the statement was open: keep it open and refresh it
    const box = statements.get(player.id);
    if (box) { row.append(box); loadStatement(player.id, box); }
    return row;
}

// ── Catalog ────────────────────────────────────────────────────

function drawItems() {
    if (!fill("items", data.items, itemRow, "Nenhum mimo ainda.")) return;
    document.getElementById("new-item").replaceChildren(makeButton("Novo mimo", "main", () => {
        const form = itemForm();
        startEditing("new");
        document.getElementById("new-item").replaceChildren(make("div", "row", form));
        form.elements.name.focus();
    }));
}

/** One form at a time: the other rows wait, and closeForm() draws them again. */
function startEditing(id) {
    editing = id;
    for (const button of document.querySelectorAll("#items button, #new-item button")) button.disabled = true;
}

function closeForm() {
    editing = null;
    drawn.delete("items"); // the form replaced part of the list
    draw();
}

function itemRow(item, index) {
    const move = (step) => {
        const ids = data.items.map((i) => i.id);
        [ids[index], ids[index + step]] = [ids[index + step], ids[index]];
        act(row.querySelectorAll("button"), "parent_items_order", { itemIds: ids }, "Ordem salva.");
    };
    const up = makeButton("↑", "arrow", () => move(-1));
    const down = makeButton("↓", "arrow", () => move(1));
    up.setAttribute("aria-label", `Subir ${item.name}`);
    down.setAttribute("aria-label", `Descer ${item.name}`);
    up.hidden = index === 0;
    down.hidden = index === data.items.length - 1;

    const row = make("li", item.active ? "row" : "row off", iconSvg(item.icon),
        make("div", "info",
            make("strong", "", item.name),
            make("small", "", formatCoins(item.price) + (item.active ? "" : ", escondido"))),
        make("div", "actions", up, down,
            makeButton("Editar", "", () => {
                const form = itemForm(item);
                startEditing(item.id);
                row.replaceChildren(form);
                form.elements.name.focus();
            }),
            makeButton(item.active ? "Esconder" : "Mostrar", "", () =>
                act(row.querySelectorAll("button"), "parent_item_edit", { itemId: item.id, active: !item.active },
                    item.active ? `${item.name} saiu da Lojinha.` : `${item.name} voltou para a Lojinha.`))));
    return row;
}

/** Form to edit a treat, or to add one (no item given). */
function itemForm(item) {
    const requestId = crypto.randomUUID(); // retries can't add the same treat twice
    const name = Object.assign(document.createElement("input"),
        { type: "text", name: "name", required: true, maxLength: 30, autocomplete: "off", value: item?.name ?? "" });
    const price = Object.assign(document.createElement("input"),
        { type: "number", name: "price", required: true, min: 10, max: 10000, step: 1, inputMode: "numeric", value: item?.price ?? "" });
    const reais = make("small", "");
    const showReais = () => { reais.textContent = price.value ? `= ${formatReais(Number(price.value))}` : "De 10 a 10000 moedas"; };
    price.addEventListener("input", showReais);
    showReais();

    const form = make("form", "item-form",
        make("label", "", "Nome", name),
        make("label", "", "Preço em moedas", price, reais));

    if (!item) {
        form.append(make("fieldset", "icons", make("legend", "", "Desenho"), ...data.icons.map((icon, i) => {
            const radio = Object.assign(document.createElement("input"), { type: "radio", name: "icon", value: icon, checked: i === 0 });
            radio.setAttribute("aria-label", icon);
            return make("label", "", radio, iconSvg(icon));
        })));
    }

    const error = make("p", "form-error");
    error.setAttribute("role", "alert");
    const save = make("button", "main", "Salvar");
    form.append(error, make("div", "actions", save, makeButton("Cancelar", "", closeForm)));

    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fields = { name: name.value, price: Number(price.value) };
        save.disabled = true;
        error.textContent = "";
        try {
            if (item) await api("parent_item_edit", { itemId: item.id, ...fields });
            else await api("parent_item_add", { requestId, icon: form.elements.icon.value, ...fields });
            closeForm();
            await load({ note: `${fields.name.trim()} salvo.` });
        } catch (err) {
            if (err.code === "no_session") { showLogin("Entre de novo para continuar."); return; }
            error.textContent = err.message; // what was typed stays there
            save.disabled = false;
        }
    });
    return form;
}

// ── Sign in and out ────────────────────────────────────────────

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

async function signOut() {
    try {
        await api("logout");
        showLogin();
    } catch (err) {
        setMessage(err.message, true);
    }
}

logout.addEventListener("click", signOut);
document.getElementById("switch-profile").addEventListener("click", signOut);
refresh.addEventListener("click", () => load());
document.addEventListener("visibilitychange", autoRefresh);
setInterval(autoRefresh, REFRESH_MS);
load();
