"use strict";

/**
 * Client d'achat de cosmetiques cote serveur, meme relais que licence/amis/
 * portefeuille. Le prix n'est jamais envoye : le relais le prend dans son
 * propre exemplaire du catalogue (voir tools/license-worker/worker.js).
 */

const DEFAULT_BASE_URL = "https://evergreen-license-relay.asevergreenstudio.workers.dev";

function createCosmeticClient(postJson, baseUrl = DEFAULT_BASE_URL) {
  async function call(path, body) {
    try {
      const res = await postJson(baseUrl + path, body);
      if (res.status < 200 || res.status >= 300 || !res.body || res.body.ok !== true) {
        return { ok: false, error: (res.body && res.body.error) || "service_indisponible", ...res.body };
      }
      return res.body;
    } catch (e) {
      return { ok: false, error: "service_indisponible : " + e.message };
    }
  }

  return {
    buy(uuid, pseudo, cosmeticId) {
      return call("/shop/buy", { uuid, pseudo, cosmetic_id: cosmeticId });
    },
    owned(uuid) {
      return call("/shop/owned", { uuid });
    },
  };
}

module.exports = { createCosmeticClient, DEFAULT_BASE_URL };
