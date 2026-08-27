"use strict";
const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { relayReq } = require("./helpers/fake-relay");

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

/* La presence reste ouverte (le badge est decoratif, et c'est le mod Java en
   jeu qui l'annonce), mais elle passe par le meme repartiteur : il lui faut
   donc de vrais en-tetes, ne serait-ce que pour le compteur de debit. */
function req(pathname, body, method = "POST") {
  return relayReq(pathname, body, null, { method });
}

(async () => {
  const worker = (await import(pathToFileURL(path.join(ROOT, "tools/license-worker/worker.js")).href)).default;
  const env = { BASE44_API_KEY: "test", PRESENCE: createFakeKV() };
  const ctx = { waitUntil: (p) => p };

  const ALICE = "11111111-1111-4111-8111-111111111111";
  const BOB   = "22222222-2222-4222-8222-222222222222";

  console.log("\n=== Annonce ===");
  {
    const r = await worker.fetch(req("/v1/presence", { uuid: ALICE, name: "Alice", version: "1.21.1", server: "mc.exemple.net:25565" }), env, ctx);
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
    let r = await worker.fetch(req("/v1/presence", { uuid: "pas-un-uuid", name: "Alice" }), env, ctx);
    let d = await r.json();
    ok(r.status === 400 && d.error === "invalid_uuid", "uuid invalide refuse : " + d.error);

    r = await worker.fetch(req("/v1/presence", { uuid: BOB, name: "a" }), env, ctx);
    d = await r.json();
    ok(r.status === 400 && d.error === "invalid_name", "pseudo trop court refuse : " + d.error);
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
    const r = await worker.fetch(req("/v1/presence?uuid=" + ALICE, null, "DELETE"), env, ctx);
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
