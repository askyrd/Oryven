"use strict";

/**
 * Client du portefeuille EverGreen (Ever Coins), via le meme relais que la
 * licence et les amis. Voir tools/license-worker/worker.js pour le detail.
 *
 * ------------------------------------------------------------------------
 * L'UUID ne circule plus
 * ------------------------------------------------------------------------
 *
 * Ces appels n'envoient plus d'UUID : le relais le derive du jeton Minecraft
 * porte par l'en-tete Authorization, en le faisant valider par Mojang. Un
 * UUID ecrit dans le corps de la requete ne prouvait rien — les UUID
 * Minecraft sont publics, et n'importe qui pouvait donc agir sur le
 * portefeuille de n'importe qui.
 *
 * ------------------------------------------------------------------------
 * Aucun montant n'est envoye
 * ------------------------------------------------------------------------
 *
 * credit() et debit() ont disparu avec les routes correspondantes. Un montant
 * choisi par le client n'a de sens dans aucune version : non authentifie,
 * c'etait la frappe monetaire ouverte a tous ; authentifie, c'etait la frappe
 * monetaire ouverte a chacun pour lui-meme.
 *
 * Ce qui reste ne transporte jamais de montant. claimPlaytime() annonce une
 * duree, que le relais ne fait que PLAFONNER par sa propre horloge : elle ne
 * peut que reduire le versement, jamais l'augmenter.
 */

const DEFAULT_BASE_URL = "https://evergreen-license-relay.asevergreenstudio.workers.dev";

function createWalletClient(postJson, baseUrl = DEFAULT_BASE_URL) {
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
    get() {
      return call("/wallet/get", {});
    },

    /**
     * Reclame les Ever Coins gagnes en jouant.
     * @param {number} playedMs duree jouee depuis le dernier versement
     */
    claimPlaytime(playedMs) {
      return call("/wallet/claim-playtime", { played_ms: Math.max(0, Math.floor(playedMs) || 0) });
    },

    /** Le code part en clair vers le relais, qui seul sait le valider. */
    redeemPromo(code) {
      return call("/promo/redeem", { code: String(code || "") });
    },
  };
}

module.exports = { createWalletClient, DEFAULT_BASE_URL };
