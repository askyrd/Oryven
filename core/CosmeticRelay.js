"use strict";

/**
 * Client d'achat de cosmetiques cote serveur, meme relais que licence/amis/
 * portefeuille. Ni le prix ni l'UUID ne sont envoyes : le relais prend le
 * premier dans son propre exemplaire du catalogue, et derive le second du
 * jeton Minecraft (voir tools/license-worker/worker.js).
 */

const DEFAULT_BASE_URL = "https://evergreen-license-relay.asevergreenstudio.workers.dev";

function createCosmeticClient(postJson, baseUrl = DEFAULT_BASE_URL) {
  async function call(path, body) {
    try {
      const res = await postJson(baseUrl + path, body);
      if (res.status === 401) {
        return { ok: false, error: "session_expiree" };
      }
      if (res.status < 200 || res.status >= 300 || !res.body || res.body.ok !== true) {
        return { ok: false, error: (res.body && res.body.error) || "service_indisponible", ...res.body };
      }
      return res.body;
    } catch (e) {
      return { ok: false, error: "service_indisponible : " + e.message };
    }
  }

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
