"use strict";

/**
 * Outils pour tester le relais authentifie (tools/license-worker/worker.js).
 *
 * Depuis que le relais derive l'identite du jeton Minecraft, trois choses
 * lui sont necessaires et n'existaient pas dans les tests :
 *
 *   - un en-tete Authorization sur chaque requete ;
 *   - un espace KV (env.PRESENCE), qu'il utilise pour le cache d'identite,
 *     le verrou d'achat et le compteur de debit ;
 *   - une reponse de Mojang a la validation du jeton.
 *
 * Ce module fournit les trois, sans jamais sortir de la memoire.
 */

const MC_PROFILE_URL = "https://api.minecraftservices.com/minecraft/profile";

/**
 * KV en memoire.
 *
 * `expirationTtl` est honore par rapport a une horloge que le test pilote :
 * sans cela, impossible de verifier qu'un cache d'identite expire ou qu'un
 * verrou d'achat se libere.
 */
function createFakeKv(now = () => Date.now()) {
  const map = new Map();

  function vivant(entry) {
    return !entry.expiresAt || entry.expiresAt > now();
  }

  return {
    async get(key) {
      const e = map.get(key);
      if (!e) return null;
      if (!vivant(e)) { map.delete(key); return null; }
      return e.value;
    },
    async put(key, value, opts = {}) {
      map.set(key, {
        value: String(value),
        expiresAt: opts.expirationTtl ? now() + opts.expirationTtl * 1000 : null,
      });
    },
    async delete(key) { map.delete(key); },

    /* Pour les assertions : ce que le relais a reellement pose. */
    _keys() { return [...map.keys()].filter((k) => vivant(map.get(k))); },
    _size() { return this._keys().length; },
  };
}

/**
 * Registre de jetons : associe un jeton a l'identite que Mojang renverra.
 *
 * C'est le pivot des tests d'usurpation. Un jeton inconnu fait repondre 401
 * a Mojang, donc 401 au relais — exactement ce qui doit arriver a quelqu'un
 * qui declare l'UUID d'autrui sans posseder son jeton.
 */
function createFakeMojang() {
  const parJeton = new Map();

  return {
    /** Enregistre un joueur et rend son jeton. */
    joueur(token, uuid, name) {
      parJeton.set(token, { id: uuid.replace(/-/g, ""), name });
      return token;
    },

    /** Repond a la place de api.minecraftservices.com, sinon rend null. */
    async tryFetch(url, opts = {}) {
      if (String(url) !== MC_PROFILE_URL) return null;

      const header = (opts.headers && opts.headers.Authorization) || "";
      const m = /^Bearer\s+(.+)$/.exec(String(header).trim());
      const profil = m ? parJeton.get(m[1]) : null;

      if (!profil) {
        return { ok: false, status: 401, json: async () => ({ error: "invalid_token" }) };
      }
      return { ok: true, status: 200, json: async () => profil };
    },
  };
}

/**
 * Assemble un `global.fetch` qui sert Mojang puis Base44.
 * @param {object} mojang createFakeMojang()
 * @param {object} base44 createFakeBase44()
 */
function createRelayFetch(mojang, base44) {
  return async function fetch(url, opts = {}) {
    const deMojang = await mojang.tryFetch(url, opts);
    if (deMojang) return deMojang;
    return base44.fetch(url, opts);
  };
}

/**
 * Requete telle que le Worker la recoit.
 *
 * @param {string} pathname   ex. "/shop/buy"
 * @param {object} body       corps JSON
 * @param {string|null} token jeton porteur, ou null pour une requete anonyme
 * @param {object} opts       { method, ip }
 */
function relayReq(pathname, body, token, opts = {}) {
  const headers = new Map();
  if (token) headers.set("authorization", "Bearer " + token);
  /* Le compteur de debit indexe par adresse : sans adresse distincte, tous
     les tests partageraient le meme seau et finiraient par se limiter les
     uns les autres. */
  headers.set("cf-connecting-ip", opts.ip || "203.0.113.1");

  return {
    url: "https://relay.test" + pathname,
    method: opts.method || "POST",
    headers: { get: (k) => headers.get(String(k).toLowerCase()) || null },
    json: async () => body,
  };
}

module.exports = {
  createFakeKv,
  createFakeMojang,
  createRelayFetch,
  relayReq,
  MC_PROFILE_URL,
};
