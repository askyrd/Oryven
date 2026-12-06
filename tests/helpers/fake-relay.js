"use strict";

/**
 * Outils pour tester le relais authentifie (tests/helpers/relais-reference.mjs).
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

  /* Compteurs d'acces.
   *
   * Cloudflare KV facture — et surtout plafonne — a l'operation, pas a la
   * taille : environ mille ecritures et cent mille lectures par jour sur
   * le plan gratuit. Le nombre d'appels EST donc une propriete a tester,
   * au meme titre qu'un resultat. Une route correcte qui lit cent fois
   * trop met le service a genoux aussi surement qu'une route fausse. */
  const compte = { lectures: 0, ecritures: 0, suppressions: 0 };

  return {
    async get(key) {
      compte.lectures++;
      const e = map.get(key);
      if (!e) return null;
      if (!vivant(e)) { map.delete(key); return null; }
      return e.value;
    },
    async put(key, value, opts = {}) {
      compte.ecritures++;
      map.set(key, {
        value: String(value),
        expiresAt: opts.expirationTtl ? now() + opts.expirationTtl * 1000 : null,
      });
    },
    async delete(key) { compte.suppressions++; map.delete(key); },

    /* Pour les assertions : ce que le relais a reellement pose. */
    _keys() { return [...map.keys()].filter((k) => vivant(map.get(k))); },
    _size() { return this._keys().length; },
    _compte() { return { ...compte }; },
    _remiseAZero() { compte.lectures = 0; compte.ecritures = 0; compte.suppressions = 0; },
  };
}

/**
 * Registre de jetons : associe un jeton a l'identite que Mojang renverra.
 *
 * C'est le pivot des tests d'usurpation. Un jeton inconnu fait repondre 401
 * a Mojang, donc 401 au relais — exactement ce qui doit arriver a quelqu'un
 * qui declare l'UUID d'autrui sans posseder son jeton.
 */
const MC_NAME_URL = "https://api.mojang.com/users/profiles/minecraft/";

function createFakeMojang() {
  const parJeton = new Map();
  const parNom = new Map();   // pseudo (minuscule) -> { id, name }

  return {
    /** Enregistre un joueur et rend son jeton. Le rend aussi resoluble par nom. */
    joueur(token, uuid, name) {
      const profil = { id: uuid.replace(/-/g, ""), name };
      parJeton.set(token, profil);
      if (name) parNom.set(String(name).toLowerCase(), profil);
      return token;
    },

    /** Enregistre une correspondance pseudo -> UUID SANS jeton (un joueur
        qu'on peut cibler par son nom sans etre connecte a sa place). */
    nom(name, uuid) {
      parNom.set(String(name).toLowerCase(), { id: uuid.replace(/-/g, ""), name });
    },

    /** Repond a la place de Mojang, sinon rend null. */
    async tryFetch(url, opts = {}) {
      const u = String(url);

      if (u === MC_PROFILE_URL) {
        const header = (opts.headers && opts.headers.Authorization) || "";
        const m = /^Bearer\s+(.+)$/.exec(String(header).trim());
        const profil = m ? parJeton.get(m[1]) : null;
        if (!profil) {
          return { ok: false, status: 401, json: async () => ({ error: "invalid_token" }) };
        }
        return { ok: true, status: 200, json: async () => profil };
      }

      if (u.startsWith(MC_NAME_URL)) {
        const nom = decodeURIComponent(u.slice(MC_NAME_URL.length)).toLowerCase();
        const profil = parNom.get(nom);
        if (!profil) return { ok: false, status: 404, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => ({ id: profil.id, name: profil.name }) };
      }

      return null;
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

  /* En-tetes libres : la presence et l'acces serveur ne s'authentifient pas
     par Authorization mais par un en-tete qui leur est propre. */
  for (const [k, v] of Object.entries(opts.headers || {})) {
    headers.set(String(k).toLowerCase(), v);
  }

  return {
    url: "https://relay.test" + pathname,
    method: opts.method || "POST",
    headers: { get: (k) => headers.get(String(k).toLowerCase()) || null },
    json: async () => body,
  };
}

/**
 * Frappe un jeton de presence pour un joueur deja connu de Mojang.
 *
 * L'annonce de presence n'est plus ouverte : elle exige un jeton delivre par
 * le relais a une identite deja prouvee. Les tests qui annoncent une
 * presence doivent donc en passer par la, exactement comme le launcher.
 */
async function jetonPresence(worker, env, ctx, tokenMojang) {
  const r = await worker.fetch(
    relayReq("/v1/presence-token", {}, tokenMojang, { ip: "203.0.113.200" }), env, ctx);
  const d = await r.json();
  if (!d.token) throw new Error("jeton de presence non delivre : " + JSON.stringify(d));
  return d.token;
}

module.exports = {
  jetonPresence,
  createFakeKv,
  createFakeMojang,
  createRelayFetch,
  relayReq,
  MC_PROFILE_URL,
};
