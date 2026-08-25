"use strict";

/**
 * Client du portefeuille EverGreen (Ever Coins), via le meme relais que la
 * licence et les amis. Voir tools/license-worker/worker.js pour le detail.
 *
 * Rien n'appelle encore ce client depuis main.js : le portefeuille local
 * (core/CurrencyManager.js) reste la seule source utilisee pour l'instant,
 * le temps que l'achat en boutique (spend) migre en meme temps que la
 * possession des cosmetiques.
 */

const DEFAULT_BASE_URL = "https://evergreen-license-relay.asevergreenstudio.workers.dev";

function createWalletClient(postJson, baseUrl = DEFAULT_BASE_URL) {
  async function call(path, body) {
    try {
      const res = await postJson(baseUrl + path, body);
      if (res.status < 200 || res.status >= 300 || !res.body || res.body.ok !== true) {
        return { ok: false, error: (res.body && res.body.error) || "service_indisponible" };
      }
      return res.body;
    } catch (e) {
      return { ok: false, error: "service_indisponible : " + e.message };
    }
  }

  return {
    get(uuid, pseudo) {
      return call("/wallet/get", { uuid, pseudo });
    },
    credit(uuid, pseudo, amount, currency, type, description) {
      return call("/wallet/credit", { uuid, pseudo, amount, currency, type, description });
    },
    debit(uuid, pseudo, amount, currency, type, description) {
      return call("/wallet/debit", { uuid, pseudo, amount, currency, type, description });
    },
  };
}

module.exports = { createWalletClient, DEFAULT_BASE_URL };
