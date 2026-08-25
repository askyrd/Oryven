"use strict";

/**
 * Client de la liste d'amis EverGreen.
 *
 * Meme relais que la licence (tools/license-worker/worker.js) : le launcher
 * ne parle jamais directement a Base44, seulement a ce relais. Amis
 * disponible uniquement pour un compte Microsoft (le seul identifiant fiable
 * est l'UUID Minecraft du joueur, obtenu apres son authentification).
 */

const DEFAULT_BASE_URL = "https://evergreen-license-relay.asevergreenstudio.workers.dev";

function createFriendsClient(postJson, baseUrl = DEFAULT_BASE_URL) {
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
    list(uuid) {
      return call("/friends/list", { uuid });
    },
    request(uuid, pseudo, targetPseudo) {
      return call("/friends/request", { uuid, pseudo, target_pseudo: targetPseudo });
    },
    respond(uuid, friendshipId, action) {
      return call("/friends/respond", { uuid, friendship_id: friendshipId, action });
    },
    remove(uuid, friendshipId) {
      return call("/friends/remove", { uuid, friendship_id: friendshipId });
    },
  };
}

module.exports = { createFriendsClient, DEFAULT_BASE_URL };
