/**
 * lib/shop.js — rules of the Lojinha. The treats themselves live in the shop_items table and
 * are edited on seeandtype-pais.html; scripts/migrate-game.mjs inserts the first seven.
 */

export const COINS_PER_REAL = 100;

export const MIN_PRICE = 10;
export const MAX_PRICE = 10000;
export const MAX_NAME_LENGTH = 30;

/** Symbols of imgs/shop-icons.svg that a treat can use. */
export const ICONS = ["presente", "pirulito", "chiclete", "mentos", "pipoca", "fini", "treloso", "kitkat"];
