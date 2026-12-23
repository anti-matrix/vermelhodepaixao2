/**
 * lib/notify.js — tells the parents' phone about a new order, through ntfy.sh.
 * Anyone who knows the topic can read the alerts, so it is secret and no names are sent.
 */

const PARENT_PAGE = "https://vermelhodepaixaox.vercel.app/seeandtype-pais.html";
const TIMEOUT_MS = 3000;

/** Never throws: the purchase is already saved and must count even if the alert fails. */
export async function notifyNewOrder(itemName) {
  const topic = process.env.NTFY_TOPIC;
  if (!topic) return;
  try {
    const res = await fetch("https://ntfy.sh/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic, title: "Lojinha", message: `Novo pedido: ${itemName}`, click: PARENT_PAGE }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) console.error("[notify] ntfy answered", res.status);
  } catch (err) {
    console.error("[notify] alert not sent:", err.name);
  }
}
