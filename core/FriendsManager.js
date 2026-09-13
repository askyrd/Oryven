"use strict";

/**
 * Client de la liste d'amis EverGreen.
 *
 * Meme relais que la licence (tools/license-worker/worker.js) : le launcher
 * ne parle jamais directement a Base44, seulement a ce relais. Amis
 * disponible uniquement pour un compte Microsoft.
 *
 * L'UUID n'est plus envoye : le relais le derive du jeton Minecraft porte
 * par l'en-tete Authorization. Auparavant, « je suis bien le destinataire
 * de cette demande » se verifiait contre un UUID que l'appelant fournissait
 * lui-meme — donc ne se verifiait pas du tout.
 */

const DEFAULT_BASE_URL = "https://evergreen-license-relay.asevergreenstudio.workers.dev";

/* Pseudos Minecraft : 3 a 16 caracteres alphanumeriques ou underscore. On
   filtre AVANT l'appel, ce qui evite d'envoyer n'importe quoi dans un chemin
   d'URL et ecarte les tentatives d'injection de chemin. */
const PSEUDO_RE = /^[A-Za-z0-9_]{3,16}$/;
const MOJANG_NOM_URL = "https://api.mojang.com/users/profiles/minecraft/";

/**
 * Resout un pseudo vers son UUID, depuis le launcher.
 *
 * Pourquoi ici et non dans le relais, qui le faisait. Depuis le 13/09/2026,
 * Mojang refuse les requetes venues de notre Worker Cloudflare : 403 et une
 * page HTML la ou l'API rend du JSON. Toute demande d'ami echouait donc en
 * « backend_unreachable » — un message qui laissait croire a un probleme de
 * licence ou a un joueur inexistant, alors que rien de tout cela n'etait en
 * cause.
 *
 * Le launcher, lui, joint Mojang sans difficulte. C'est donc lui qui
 * resout, et le relais recoit l'UUID.
 *
 * Cela n'affaiblit rien : designer quelqu'un n'est pas se faire passer pour
 * lui. L'identite de l'APPELANT reste prouvee par son certificat, et c'est
 * la seule qui ait besoin de l'etre.
 */
async function resoudrePseudo(getJson, pseudo) {
  const nom = String(pseudo || "").trim();
  if (!PSEUDO_RE.test(nom)) return null;
  try {
    const profil = await getJson(MOJANG_NOM_URL + encodeURIComponent(nom));
    const brut = String((profil && profil.id) || "").replace(/-/g, "").toLowerCase();
    if (brut.length !== 32) return null;
    return brut.slice(0, 8) + "-" + brut.slice(8, 12) + "-" + brut.slice(12, 16)
         + "-" + brut.slice(16, 20) + "-" + brut.slice(20);
  } catch {
    /* 204 ou 404 chez Mojang : pseudo libre. Toute autre panne aussi : dans
       les deux cas on laisse le relais trancher avec son propre repli. */
    return null;
  }
}

/**
 * @param {function} postJson  envoi authentifie vers le relais
 * @param {string}   baseUrl
 * @param {function} getJson   GET JSON quelconque, pour joindre Mojang.
 *                             Injecte plutot qu'importe : ce fichier reste
 *                             sans dependance, et le test peut le remplacer.
 */
function createFriendsClient(postJson, baseUrl = DEFAULT_BASE_URL, getJson = null) {
  async function call(path, body) {
    try {
      const res = await postJson(baseUrl + path, body);
      if (res.status === 401) {
        return { ok: false, error: "session_expiree" };
      }
      if (res.status < 200 || res.status >= 300 || !res.body || res.body.ok !== true) {
        return { ok: false, error: (res.body && res.body.error) || "service_indisponible" };
      }
      return res.body;
    } catch (e) {
      return { ok: false, error: "service_indisponible : " + e.message };
    }
  }

  return {
    list() {
      return call("/friends/list", {});
    },
    async request(targetPseudo) {
      /* L'UUID accompagne le pseudo quand on a pu le resoudre. Le pseudo
         reste envoye : il sert a l'affichage, et de repli si un jour le
         relais peut a nouveau interroger Mojang lui-meme. */
      const corps = { target_pseudo: targetPseudo };
      if (getJson) {
        const uuid = await resoudrePseudo(getJson, targetPseudo);
        if (uuid) corps.target_uuid = uuid;
      }
      return call("/friends/request", corps);
    },
    respond(friendshipId, action) {
      return call("/friends/respond", { friendship_id: friendshipId, action });
    },
    remove(friendshipId) {
      return call("/friends/remove", { friendship_id: friendshipId });
    },
  };
}

module.exports = { createFriendsClient, resoudrePseudo, DEFAULT_BASE_URL };
