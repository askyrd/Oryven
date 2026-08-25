"use strict";
const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { createFakeBase44 } = require("./helpers/fake-base44");

/* Meme methode que tests/friends.test.js : le vrai code du relais, contre un
   faux Base44 en memoire. Rien dans le launcher n'appelle encore ces routes
   (voir core/WalletManager.js) — ce test verifie que l'infrastructure est
   correcte avant qu'elle soit branchee a un vrai flux de jeu. */

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

function req(pathname, body) {
  return { url: "https://relay.test" + pathname, method: "POST", json: async () => body };
}

(async () => {
  const realFetch = global.fetch;
  const fake = createFakeBase44();
  global.fetch = fake.fetch;

  const worker = (await import(pathToFileURL(path.join(ROOT, "tools/license-worker/worker.js")).href)).default;
  const env = { BASE44_API_KEY: "test" };
  const ctx = { waitUntil: (p) => p };

  const ALICE = "11111111-1111-4111-8111-111111111111";

  console.log("\n=== Premier acces : portefeuille cree a zero ===");
  {
    const r = await worker.fetch(req("/wallet/get", { uuid: ALICE, pseudo: "Alice" }), env, ctx);
    const d = await r.json();
    ok(d.ok === true, "reponse ok");
    ok(d.coins === 0 && d.money === 0, "solde initial a zero : " + d.coins + " / " + d.money);
  }

  console.log("\n=== Credit ===");
  {
    const r = await worker.fetch(req("/wallet/credit", {
      uuid: ALICE, pseudo: "Alice", amount: 100, currency: "coins", type: "reward", description: "test",
    }), env, ctx);
    const d = await r.json();
    ok(d.ok === true && d.coins === 100, "credite : " + d.coins);

    const g = await (await worker.fetch(req("/wallet/get", { uuid: ALICE, pseudo: "Alice" }), env, ctx)).json();
    ok(g.coins === 100, "relu depuis /wallet/get : " + g.coins);
  }

  console.log("\n=== Rejets sur le credit ===");
  {
    let r = await worker.fetch(req("/wallet/credit", {
      uuid: ALICE, pseudo: "Alice", amount: -5, currency: "coins", type: "reward",
    }), env, ctx);
    let d = await r.json();
    ok(r.status === 400 && d.error === "requete_invalide", "montant negatif refuse : " + d.error);

    r = await worker.fetch(req("/wallet/credit", {
      uuid: ALICE, pseudo: "Alice", amount: 10, currency: "coins", type: "type_bidon",
    }), env, ctx);
    d = await r.json();
    ok(r.status === 400 && d.error === "requete_invalide", "type de transaction inconnu refuse : " + d.error);

    r = await worker.fetch(req("/wallet/credit", {
      uuid: ALICE, pseudo: "Alice", amount: 1e13, currency: "coins", type: "reward",
    }), env, ctx);
    d = await r.json();
    ok(r.status === 400 && d.error === "plafond_atteint", "depassement du plafond refuse : " + d.error);

    const g = await (await worker.fetch(req("/wallet/get", { uuid: ALICE, pseudo: "Alice" }), env, ctx)).json();
    ok(g.coins === 100, "aucun des rejets n'a modifie le solde : " + g.coins);
  }

  console.log("\n=== Debit ===");
  {
    const r = await worker.fetch(req("/wallet/debit", {
      uuid: ALICE, pseudo: "Alice", amount: 30, currency: "coins", type: "purchase", description: "achat test",
    }), env, ctx);
    const d = await r.json();
    ok(d.ok === true && d.coins === 70, "debite : " + d.coins);
  }

  console.log("\n=== Solde insuffisant ===");
  {
    const r = await worker.fetch(req("/wallet/debit", {
      uuid: ALICE, pseudo: "Alice", amount: 1000, currency: "coins", type: "purchase",
    }), env, ctx);
    const d = await r.json();
    ok(r.status === 409 && d.error === "solde_insuffisant", "refuse : " + d.error);
    ok(d.missing === 930, "montant manquant correct : " + d.missing);

    const g = await (await worker.fetch(req("/wallet/get", { uuid: ALICE, pseudo: "Alice" }), env, ctx)).json();
    ok(g.coins === 70, "le solde n'a pas bouge apres le refus : " + g.coins);
  }

  console.log("\n=== Journal des transactions (CoinTransaction) ===");
  {
    const txs = [...fake.entities.CoinTransaction.values()].filter((t) => t.user_id === ALICE);
    ok(txs.length === 2, "deux transactions journalisees (credit + debit) : " + txs.length);
    ok(txs.some((t) => t.amount === 100), "le credit est journalise en positif");
    ok(txs.some((t) => t.amount === -30), "le debit est journalise en negatif");
  }

  console.log("\n=== WalletManager (client) contre un faux relais HTTP reel ===");
  {
    const http = require("http");
    const { createWalletClient } = require(ROOT + "/core/WalletManager");

    const server = http.createServer((request, response) => {
      let body = "";
      request.on("data", (c) => (body += c));
      request.on("end", () => {
        response.writeHead(200, { "content-type": "application/json" });
        if (request.url === "/wallet/get") {
          response.end(JSON.stringify({ ok: true, coins: 42, money: 0 }));
        } else if (request.url === "/wallet/debit") {
          response.end(JSON.stringify({ ok: false, error: "solde_insuffisant", missing: 5, coins: 10 }));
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
    const g = await client.get(ALICE, "Alice");
    ok(g.ok === true && g.coins === 42, "WalletManager.get() atteint le relais");

    const dbt = await client.debit(ALICE, "Alice", 15, "coins", "purchase", "x");
    ok(dbt.ok === false && dbt.error === "solde_insuffisant", "WalletManager propage l'erreur du relais");

    server.close();
  }

  global.fetch = realFetch;

  console.log("\n--- Erreurs ---");
  console.log(fails === 0 ? "  aucune" : "  " + fails);
  if (fails > 0) process.exit(1);
})();
