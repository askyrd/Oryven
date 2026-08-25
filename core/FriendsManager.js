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

function createFriendsClient(postJson, baseUrl = DEFAULT_BASE_URL) {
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
    request(targetPseudo) {
      return call("/friends/request", { target_pseudo: targetPseudo });
    },
    respond(friendshipId, action) {
      return call("/friends/respond", { friendship_id: friendshipId, action });
    },
    remove(friendshipId) {
      return call("/friends/remove", { friendship_id: friendshipId });
    },
  };
}

module.exports = { createFriendsClient, DEFAULT_BASE_URL };
