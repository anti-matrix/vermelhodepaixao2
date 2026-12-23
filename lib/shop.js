/**
 * lib/shop.js — the Lojinha catalog: the only source of treat names and prices.
 * Icons: imgs/shop-icons.svg#<id>. Orders keep their own copy of name and price,
 * so changing this list never alters an old order.
 */

export const COINS_PER_REAL = 100;

/** Cheapest first: the shop shows them in this order. */
export const ITEMS = [
  { id: "pirulito", name: "Pirulito",        price: 50 },
  { id: "chiclete", name: "Chiclete",        price: 50 },
  { id: "mentos",   name: "Mentos",          price: 150 },
  { id: "pipoca",   name: "Pipoca",          price: 150 },
  { id: "fini",     name: "Fini pequena",    price: 200 },
  { id: "treloso",  name: "Bolinho Treloso", price: 250 },
  { id: "kitkat",   name: "Kit Kat",         price: 400 },
];

export function getItem(id) {
  return ITEMS.find((item) => item.id === id) || null;
}
