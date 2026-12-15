"use strict";
const path = require("path");
const crypto = require("crypto");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { createFakeBase44 } = require("./helpers/fake-base44");
const { createFakeKv, createFakeMojang, createRelayFetch, relayReq } = require("./helpers/fake-relay");

/* Meme methode que tests/friends.test.js : le vrai code du relais, contre un
   faux Base44 en memoire.

   Ce fichier portait sur /wallet/credit et /wallet/debit, qui prenaient un
   montant dans le corps de la requete. Ces routes ont ete retirees : non
   authentifiees, elles laissaient n'importe qui frapper de la monnaie pour
   n'importe qui ; authentifiees, elles auraient laisse chacun le faire pour
   soi. Ce qui les remplace ne prend jamais de montant — c'est le sujet des
   tests ci-dessous. */

const T_ALICE = "jeton-alice";
const T_BOB   = "jeton-bob";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB   = "22222222-2222-4222-8222-222222222222";

const MS_PER_COIN = 3600000 / 30;   // 30 coins par heure, soit un coin / 2 min

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const mojang = createFakeMojang();
const req = (p, body, token = T_ALICE) => relayReq(p, body, token);

(async () => {
  const realFetch = global.fetch;
  const fake = createFakeBase44();
  global.fetch = createRelayFetch(mojang, fake);

  const worker = (await import(pathToFileURL(path.join(ROOT, "tests/helpers/relais-reference.mjs")).href)).default;
  const env = { BASE44_API_KEY: "test", PRESENCE_SECRET: "secret-de-presence-pour-les-tests", PRESENCE: createFakeKv() };
  const ctx = { waitUntil: (p) => p };

  mojang.joueur(T_ALICE, ALICE, "Alice");
  mojang.joueur(T_BOB, BOB, "Bob");

  console.log("\n=== Sans jeton valide, rien n'est accessible ===");
  {
    let r = await worker.fetch(req("/wallet/get", {}, null), env, ctx);
    let d = await r.json();
    ok(r.status === 401 && d.error === "non_authentifie", "anonyme refuse : " + d.error);

    r = await worker.fetch(req("/wallet/get", {}, "jeton-invente"), env, ctx);
    d = await r.json();
    ok(r.status === 401 && d.error === "non_authentifie", "jeton inconnu de Mojang refuse : " + d.error);
  }

  console.log("\n=== L'UUID du corps de la requete est ignore ===");
  {
    /* Le coeur de la faille corrigee : Bob presente son jeton mais declare
       l'UUID d'Alice. Le relais doit servir le portefeuille de BOB. */
    const r = await worker.fetch(req("/wallet/get", { uuid: ALICE, pseudo: "Alice" }, T_BOB), env, ctx);
    const d = await r.json();
    ok(d.ok === true, "la requete aboutit");

    const wallets = [...fake.entities.PlayerWallet.values()];
    const deBob = wallets.find((w) => w.user_id === BOB);
    const dAlice = wallets.find((w) => w.user_id === ALICE);
    ok(!!deBob, "un portefeuille a bien ete cree pour Bob, le porteur du jeton");
    ok(!dAlice, "aucun portefeuille n'a ete touche au nom d'Alice");
  }

  console.log("\n=== Les routes a montant libre ont disparu ===");
  {
    for (const route of ["/wallet/credit", "/wallet/debit"]) {
      const r = await worker.fetch(req(route, { amount: 1e9, currency: "coins", type: "reward" }), env, ctx);
      const d = await r.json();
      ok(r.status === 404 && d.error === "not_found", route + " n'existe plus : " + r.status);
    }
  }

  console.log("\n=== Premier acces : portefeuille cree a zero ===");
  {
    const r = await worker.fetch(req("/wallet/get", {}), env, ctx);
    const d = await r.json();
    ok(d.ok === true, "reponse ok");
    ok(d.coins === 0, "solde initial a zero : " + d.coins);
  }

  console.log("\n=== Temps de jeu : le versement est borne par l'horloge du serveur ===");
  {
    const wallet = [...fake.entities.PlayerWallet.values()].find((w) => w.user_id === ALICE);

    // Deux heures se sont ecoulees selon le serveur.
    wallet.last_claim_at = new Date(Date.now() - 2 * 3600000).toISOString();
    wallet.coins = 0;

    /* Le client en annonce dix. Il ne doit obtenir que les deux que
       l'horloge autorise : 2 h a 30 coins/h = 60 coins. */
    const r = await worker.fetch(req("/wallet/claim-playtime", { played_ms: 10 * 3600000 }), env, ctx);
    const d = await r.json();
    ok(d.ok === true, "versement accepte");
    ok(d.credited === 60, "dix heures annoncees, deux heures versees (60 coins) : " + d.credited);

    /* Immediatement apres, le repere a avance d'exactement ce qui a ete
       paye : reclamer a nouveau ne rapporte plus rien. C'est l'invariant qui
       compte — appeler mille fois ne rapporte pas plus qu'appeler une fois. */
    const r2 = await worker.fetch(req("/wallet/claim-playtime", { played_ms: 10 * 3600000 }), env, ctx);
    const d2 = await r2.json();
    ok(d2.credited === 0, "reclamer aussitot ne rapporte rien de plus : " + d2.credited);

    const g = await (await worker.fetch(req("/wallet/get", {}), env, ctx)).json();
    ok(g.coins === 60, "solde final coherent : " + g.coins);
  }

  console.log("\n=== Temps de jeu : une duree annoncee plus courte reduit le versement ===");
  {
    const wallet = [...fake.entities.PlayerWallet.values()].find((w) => w.user_id === ALICE);
    wallet.last_claim_at = new Date(Date.now() - 2 * 3600000).toISOString();
    const avant = wallet.coins;

    // Deux heures se sont ecoulees, mais le joueur n'a joue que 18 minutes.
    const r = await worker.fetch(req("/wallet/claim-playtime", { played_ms: 3 * MS_PER_COIN }), env, ctx);
    const d = await r.json();
    ok(d.credited === 3, "la duree annoncee plafonne aussi, vers le bas : " + d.credited);
    ok(d.coins === avant + 3, "solde mis a jour : " + d.coins);
  }

  console.log("\n=== Temps de jeu : entrees aberrantes ===");
  {
    let r = await worker.fetch(req("/wallet/claim-playtime", { played_ms: -1000 }), env, ctx);
    let d = await r.json();
    ok(r.status === 400 && d.error === "requete_invalide", "duree negative refusee : " + d.error);

    r = await worker.fetch(req("/wallet/claim-playtime", { played_ms: "beaucoup" }), env, ctx);
    d = await r.json();
    ok(r.status === 400 && d.error === "requete_invalide", "duree non numerique refusee : " + d.error);
  }

  console.log("\n=== Codes promotionnels ===");
  {
    let r = await worker.fetch(req("/promo/redeem", { code: "trop-court" }), env, ctx);
    let d = await r.json();
    ok(r.status === 400 && d.error === "code_invalide", "code trop court refuse : " + d.error);

    r = await worker.fetch(req("/promo/redeem", { code: "A".repeat(250) }), env, ctx);
    d = await r.json();
    ok(r.status === 404 && d.error === "code_invalide", "code inconnu refuse : " + d.error);

    r = await worker.fetch(req("/promo/redeem", { code: "A".repeat(250) }, null), env, ctx);
    d = await r.json();
    ok(r.status === 401 && d.error === "non_authentifie", "sans jeton, aucun code n'est examine : " + d.error);
  }

  console.log("\n=== L'empreinte d'un code est calculee a l'identique des deux cotes ===");
  {
    /* Si les deux normalisations divergeaient, un code parfaitement valide
       serait refuse en mode Microsoft et accepte en hors-ligne — le genre
       d'ecart qu'on ne decouvre qu'en production. */
    const { hashCode } = require(ROOT + "/core/PromoCodeManager");
    const brut = "  ABCD EFGH\u200BIJKL\uFEFF  ";
    const coteLauncher = hashCode(brut);

    // Meme regle que handlePromoRedeem dans le worker.
    const normalise = brut.replace(/[\s\u00A0\u200B-\u200D\uFEFF]/g, "");
    const coteRelais = crypto.createHash("sha256").update(normalise, "utf8").digest("hex");

    ok(coteLauncher === coteRelais,
       "launcher et relais aboutissent a la meme empreinte");
    ok(normalise === "ABCDEFGHIJKL",
       "espaces insecables et caracteres de largeur nulle retires : " + normalise);
  }

  console.log("\n=== Journal des transactions ===");
  {
    const txs = [...fake.entities.CoinTransaction.values()].filter((t) => t.user_id === ALICE);
    ok(txs.length === 2, "un mouvement journalise par versement : " + txs.length);
    ok(txs.every((t) => t.amount > 0 && t.type === "reward"), "verses en positif, de type reward");
    ok(txs.every((t) => t.user_pseudo === "Alice"),
       "le pseudo journalise vient du jeton, pas du corps de la requete");
  }

  console.log("\n=== WalletManager (client) contre un faux relais HTTP reel ===");
  {
    const http = require("http");
    const { createWalletClient } = require(ROOT + "/core/WalletManager");

    let recu = null;
    const server = http.createServer((request, response) => {
      let body = "";
      request.on("data", (c) => (body += c));
      request.on("end", () => {
        recu = { url: request.url, body: JSON.parse(body || "{}") };
        response.writeHead(200, { "content-type": "application/json" });
        if (request.url === "/wallet/get") {
          response.end(JSON.stringify({ ok: true, coins: 42, redeemed_codes: 1 }));
        } else if (request.url === "/wallet/claim-playtime") {
          response.end(JSON.stringify({ ok: true, credited: 3, coins: 45 }));
        } else {
          response.end(JSON.stringify({ ok: false, error: "route_inconnue" }));
        }
      });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;

    const postJson = (url, obj) => new Promise((resolve, reject) => {
      const data = JSON.stringify(obj);
      const r = http.request(url, { method: "POST", headers: { "content-type": "application/json" } }, (res) => {
        let out = "";
        res.on("data", (c) => (out += c));
        res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(out) }));
      });
      r.on("error", reject);
      r.write(data);
      r.end();
    });

    const client = createWalletClient(postJson, "http://127.0.0.1:" + port);

    const g = await client.get();
    ok(g.ok === true && g.coins === 42, "WalletManager.get() atteint le relais");
    ok(Object.keys(recu.body).length === 0, "aucun UUID n'est envoye par le client");

    const c = await client.claimPlaytime(1234.7);
    ok(c.ok === true && c.credited === 3, "claimPlaytime() propage le versement");
    ok(recu.body.played_ms === 1234, "la duree part en entier : " + recu.body.played_ms);

    const neg = await client.claimPlaytime(-500);
    ok(neg.ok === true && recu.body.played_ms === 0, "une duree negative part a zero");

    server.close();
  }

  global.fetch = realFetch;

  console.log("\n--- Erreurs ---");
  console.log(fails === 0 ? "  aucune" : "  " + fails);
  if (fails > 0) process.exit(1);
})();
