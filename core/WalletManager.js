"use strict";

/**
 * Client du portefeuille EverGreen (Ory Coins), via le meme relais que la
 * licence et les amis. Voir site/plugins/oryven/src/Noyau/Relais.php pour le detail.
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

const { ORIGINE, appel } = require("./Relais");

/* Garde son nom d'origine : trois modules et leurs tests l'utilisent. */
const DEFAULT_BASE_URL = ORIGINE;

function createWalletClient(postJson, baseUrl = DEFAULT_BASE_URL) {
  const call = appel(postJson, baseUrl);

  return {
    /** @param {string[]} [avisLus] avis administratifs deja montres au joueur */
    get(avisLus) {
      return call("/wallet/get", Array.isArray(avisLus) && avisLus.length ? { avis_lu: avisLus.slice(0, 10) } : {});
    },

    /**
     * Reclame les Ory Coins gagnes en jouant.
     * @param {number} playedMs duree jouee depuis le dernier versement
     */
    claimPlaytime(playedMs) {
      /* Borne par les DEUX bouts.
       *
       * `Math.max(0, Math.floor(x) || 0)` ecartait bien NaN et les negatifs,
       * mais laissait passer Infinity — que `JSON.stringify` ecrit `null`.
       * Le relais plafonne par sa propre horloge, donc rien n'etait a gagner
       * la ; simplement, la reclamation partait avec un champ illisible et
       * echouait sans que le joueur sache pourquoi son temps de jeu n'a rien
       * rapporte. */
      const ms = Math.floor(playedMs);
      return call("/wallet/claim-playtime", {
        played_ms: Number.isFinite(ms) && ms > 0 ? ms : 0,
      });
    },

    /** Le code part en clair vers le relais, qui seul sait le valider. */
    redeemPromo(code) {
      return call("/promo/redeem", { code: String(code || "") });
    },
  };
}

module.exports = { createWalletClient, DEFAULT_BASE_URL };
