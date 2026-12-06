"use strict";

/**
 * Client d'achat de cosmetiques cote serveur, meme relais que licence/amis/
 * portefeuille. Ni le prix ni l'UUID ne sont envoyes : le relais prend le
 * premier dans son propre exemplaire du catalogue, et derive le second du
 * jeton Minecraft (voir site/plugins/oryven/src/Noyau/Relais.php).
 */

const { ORIGINE, appel } = require("./Relais");

/* Garde son nom d'origine : trois modules et leurs tests l'utilisent. */
const DEFAULT_BASE_URL = ORIGINE;

function createCosmeticClient(postJson, baseUrl = DEFAULT_BASE_URL) {
  const call = appel(postJson, baseUrl);

  return {
    buy(cosmeticId) {
      return call("/shop/buy", { cosmetic_id: cosmeticId });
    },
    owned() {
      return call("/shop/owned", {});
    },
  };
}

module.exports = { createCosmeticClient, DEFAULT_BASE_URL };
