"use strict";

/**
 * Le relais EverGreen : son adresse, et la facon de lui parler.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe
 * ------------------------------------------------------------------------
 *
 * Son origine etait ecrite NEUF fois, dans six fichiers : les trois clients
 * de `core/` (portefeuille, cosmetiques, amis), la verification de licence
 * dans `auth.js`, quatre routes dans `main.js`, et le script de fumee.
 *
 * Le jour ou le Worker passe derriere un nom de domaine — ce qui est deja
 * envisage, puisqu'il sert les versions — huit de ces neuf copies devraient
 * etre retrouvees a la main. Celle qu'on oublierait ne produirait ni erreur
 * ni message : la fonctionnelle concernee continuerait simplement a
 * interroger l'ancien hote, et paraitrait « ne plus marcher » sans raison.
 *
 * ------------------------------------------------------------------------
 * Et pourquoi `appel` y est aussi
 * ------------------------------------------------------------------------
 *
 * Les trois clients portaient la MEME fonction `call` de quatorze lignes,
 * recopiee — et elle avait DEJA divergé : deux des trois repandaient le corps
 * de la reponse apres avoir pose `ok: false`, donc un corps portant `ok: true`
 * remettait `ok: true` par-dessus. Un echec se presentait en reussite.
 *
 * L'intention du repandage etait bonne : le relais renvoie des champs utiles
 * a cote de l'erreur — un solde, un delai d'attente — et les perdre
 * appauvrit le message qu'on montre au joueur. C'est l'ORDRE qui etait faux.
 */

/** L'origine du relais. Une seule fois dans tout le depot.
 *
 * Depuis le 06/12/2026, le relais tourne sur le site, dans le plugin Azuriom
 * `site/plugins/oryven`, avec la base MySQL Oryven : Mojang refusait les
 * requetes venues de Cloudflare (403 HTML), pas celles de l'hebergeur du
 * site. Meme contrat de routes que l'ancien Worker
 * (tests/relais-php-catalogue.test.js). */
const ORIGINE = "https://oryven-client.com/api/oryven";

/** Une adresse du relais, sans double barre oblique possible. */
function url(chemin) {
  if (!chemin) return ORIGINE;
  return ORIGINE + (chemin.startsWith("/") ? chemin : "/" + chemin);
}

/**
 * Fabrique la fonction d'appel partagee par les clients du relais.
 *
 * @param {function} postJson  envoi authentifie, injecte par l'appelant
 * @param {string}   baseUrl   origine a joindre (celle du relais par defaut)
 * @returns {function(string, object): Promise<object>}
 */
function appel(postJson, baseUrl = ORIGINE) {
  return async function call(chemin, corps) {
    try {
      const res = await postJson(baseUrl + chemin, corps);

      /* Le jeton Minecraft a expire. Un cas a part, parce que l'interface en
         fait quelque chose de precis : elle propose de se reconnecter, au
         lieu d'annoncer une panne de service. */
      if (res.status === 401) return { ok: false, error: "session_expiree" };

      if (res.status < 200 || res.status >= 300
          || !res.body || res.body.ok !== true) {
        /* Le corps d'ABORD, le verdict ENSUITE.
         *
         * Dans l'autre sens — et c'etait le cas dans deux des trois copies —
         * un corps portant `ok: true` sous un statut d'echec remettait
         * `ok: true` par-dessus le `ok: false` qu'on venait de poser. Le
         * message d'erreur subissait le meme sort. Le code appelant lisait
         * alors une reussite dans une reponse en echec.
         *
         * Les champs utiles du relais — solde, delai — sont conserves, ce qui
         * etait tout l'interet du repandage. */
        return {
          ...res.body,
          ok: false,
          error: (res.body && res.body.error) || "service_indisponible",
        };
      }

      return res.body;
    } catch (e) {
      return { ok: false, error: "service_indisponible : " + e.message };
    }
  };
}

module.exports = { ORIGINE, url, appel };
