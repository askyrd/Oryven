"use strict";
const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { relayReq, createFakeMojang, createRelayFetch, jetonPresence } = require("./helpers/fake-relay");

/* Meme methode que friends/wallet, mais la presence n'est pas stockee dans
   Base44 (voir le commentaire dans worker.js) : elle vit dans Cloudflare KV,
   double ici par une Map en memoire qui imite get/put/delete avec
   expirationTtl. On teste le vrai code du relais (import direct). */

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

function createFakeKV() {
  const store = new Map();
  let lastPutOpts = null;
  return {
    async get(key) {
      const e = store.get(key);
      if (!e) return null;
      if (e.expiresAt && Date.now() > e.expiresAt) { store.delete(key); return null; }
      return e.value;
    },
    async put(key, value, opts = {}) {
      lastPutOpts = opts;
      const expiresAt = opts.expirationTtl ? Date.now() + opts.expirationTtl * 1000 : null;
      store.set(key, { value, expiresAt });
    },
    async delete(key) { store.delete(key); },
    get lastPutOpts() { return lastPutOpts; },
    get size() { return store.size; },
  };
}

/* La presence n'est plus ouverte.
 *
 * Elle l'etait, au motif que le badge est decoratif et que le mod Java, qui
 * l'annonce en jeu, n'a pas le jeton du launcher sous la main. Le raisonnement
 * tenait sur le CONTENU mais pas sur le COUT : chaque annonce est une ecriture
 * KV, et le plan gratuit en plafonne un millier par jour. Une route d'ecriture
 * ouverte, meme decorative, est un robinet que n'importe qui peut ouvrir sur le
 * quota de tout le monde.
 *
 * Le launcher, lui, est authentifie : il demande un jeton de presence lie a son
 * identite Mojang et le transmet au mod. Ces tests font la meme chose. */
function req(pathname, body, method = "POST", headers = {}) {
  return relayReq(pathname, body, null, { method, headers });
}

(async () => {
  const worker = (await import(pathToFileURL(path.join(ROOT, "tools/license-worker/worker.js")).href)).default;
  const env = { BASE44_API_KEY: "test", PRESENCE: createFakeKV() };
  const ctx = { waitUntil: (p) => p };

  const ALICE = "11111111-1111-4111-8111-111111111111";
  const BOB   = "22222222-2222-4222-8222-222222222222";

  const realFetch = global.fetch;
  const mojang = createFakeMojang();
  mojang.joueur("mj-alice", ALICE, "Alice");
  global.fetch = createRelayFetch(mojang, { fetch: async () => { throw new Error("Base44 non attendu ici"); } });

  const hAlice = { "x-evergreen-presence": await jetonPresence(worker, env, ctx, "mj-alice") };

  console.log("\n=== Annonce ===");
  {
    const r = await worker.fetch(req("/v1/presence", { version: "1.21.1", server: "mc.exemple.net:25565" }, "POST", hAlice), env, ctx);
    const d = await r.json();
    ok(d.ok === true, "annonce acceptee");

    /* Le TTL annonce doit etre celui reellement pose dans KV : c'est sur
       cette valeur que les deux annonceurs reglent leur cadence, et une
       reponse qui mentirait les ferait renouveler trop tard. */
    ok(d.ttl === env.PRESENCE.lastPutOpts.expirationTtl,
       "le TTL annonce est celui pose dans KV : " + d.ttl);

    /* Ce test comparait autrefois a 90 en dur. La valeur a change, et
       c'est le nombre en dur qui a echoue — pas le comportement. On
       verifie donc la propriete qui compte vraiment : le TTL doit laisser
       passer au moins deux renouvellements manques.

       Sans cette marge, une seule requete perdue fait disparaitre le
       joueur de la liste jusqu'a l'annonce suivante — il clignote. Avec
       elle, il faut deux echecs consecutifs. */
    const { RENEW_MS } = require("../core/ApiManager");
    ok(d.ttl * 1000 >= RENEW_MS * 2,
       "le TTL tolere deux annonces perdues : " + d.ttl + " s pour un renouvellement toutes les "
       + (RENEW_MS / 1000) + " s");
  }

  console.log("\n=== Rejets ===");
  {
    /* Sans jeton, plus rien ne passe : c'etait la faille. L'UUID et le
       pseudo ne sont plus lus dans le corps du tout — les declarer n'a
       aucun effet, ce que les deux premiers cas verifient. */
    let r = await worker.fetch(req("/v1/presence", { uuid: BOB, name: "Bob" }), env, ctx);
    let d = await r.json();
    ok(r.status === 401 && d.error === "non_authentifie",
       "annonce sans jeton refusee : " + r.status + " " + d.error);

    r = await worker.fetch(req("/v1/presence", { uuid: BOB, name: "Bob" }, "POST",
                               { "x-evergreen-presence": "ff".repeat(32) }), env, ctx);
    ok(r.status === 401, "annonce avec un jeton inconnu refusee : " + r.status);

    r = await worker.fetch(req("/v1/presence?uuid=" + BOB, null, "DELETE"), env, ctx);
    ok(r.status === 401, "depart sans jeton refuse : " + r.status);

    /* Le point qui compte vraiment.
     *
     * Avant, le DELETE lisait l'UUID dans ?uuid= : effacer le badge de
     * n'importe qui ne demandait qu'une requete. On rejoue exactement cette
     * attaque — Alice, munie de son propre jeton, demande la suppression de
     * BOB — et on verifie que Bob survit. Le parametre est ignore ; ce que
     * le relais efface, c'est la presence du porteur du jeton, donc Alice.
     */
    mojang.joueur("mj-bob", BOB, "Bob");
    const hBob = { "x-evergreen-presence": await jetonPresence(worker, env, ctx, "mj-bob") };
    await worker.fetch(req("/v1/presence", {}, "POST", hBob), env, ctx);

    await worker.fetch(req("/v1/presence?uuid=" + BOB, null, "DELETE", hAlice), env, ctx);

    const vu = await (await worker.fetch(req("/v1/check", { uuids: [ALICE, BOB] }), env, ctx)).json();
    ok(vu.users.includes(BOB),
       "Bob survit a une suppression demandee avec le jeton d'Alice");
    ok(!vu.users.includes(ALICE),
       "et c'est bien Alice, porteuse du jeton, qui a ete effacee");

    // On remet les deux en place pour les sections suivantes.
    await worker.fetch(req("/v1/presence", { version: "1.21.1", server: "mc.exemple.net:25565" }, "POST", hAlice), env, ctx);
    await worker.fetch(req("/v1/presence?uuid=" + BOB, null, "DELETE", hBob), env, ctx);
  }

  console.log("\n=== Verification groupee ===");
  {
    const r = await worker.fetch(req("/v1/check", { uuids: [ALICE, BOB, "pas-un-uuid"] }), env, ctx);
    const d = await r.json();
    ok(d.count === 1 && d.users.includes(ALICE), "seule Alice, annoncee, est reconnue : " + JSON.stringify(d.users));
    ok(!d.users.includes(BOB), "Bob, jamais annonce, absent");
    ok(d.ok === undefined, "forme identique a l'API locale (pas de champ ok) : " + JSON.stringify(d));
  }

  console.log("\n=== Depart ===");
  {
    const r = await worker.fetch(req("/v1/presence?uuid=" + ALICE, null, "DELETE", hAlice), env, ctx);
    const d = await r.json();
    ok(d.ok === true && d.removed === true, "depart accepte");

    const c = await (await worker.fetch(req("/v1/check", { uuids: [ALICE] }), env, ctx)).json();
    ok(c.count === 0, "Alice n'est plus reconnue apres son depart");
  }

  console.log("\n=== Sante ===");
  {
    const r = await worker.fetch(req("/v1/health", null, "GET"), env, ctx);
    const d = await r.json();
    ok(r.status === 200 && d.ok === true, "endpoint de sante repond");
  }

  console.log("\n=== Methode non geree ===");
  {
    const r = await worker.fetch(req("/v1/check", null, "GET"), env, ctx);
    ok(r.status === 405, "GET sur /v1/check refuse (POST seulement)");
  }

  console.log("\n--- Erreurs ---");
  console.log(fails === 0 ? "  aucune" : "  " + fails);
  if (fails > 0) process.exit(1);
})();
