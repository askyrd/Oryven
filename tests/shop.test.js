"use strict";
const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { createFakeBase44 } = require("./helpers/fake-base44");
const { buildCatalog } = require("../core/CosmeticCatalog");

/* Meme methode que friends/wallet/presence : le vrai code du relais, contre
   un faux Base44 en memoire. Verifie en particulier que l'import du vrai
   catalogue (core/CosmeticCatalog.js, CommonJS) depuis un Worker ESM
   fonctionne, et que le prix utilise est bien celui du catalogue — jamais
   celui envoye par le client. */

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

  const catalog = buildCatalog();
  const cheap = catalog.find((i) => i.id === "crosshairs.nature");
  ok(!!cheap, "piece de reference trouvee dans le vrai catalogue : " + (cheap && cheap.price + " EC"));

  console.log("\n=== Achat refuse faute de fonds ===");
  {
    const r = await worker.fetch(req("/shop/buy", { uuid: ALICE, pseudo: "Alice", cosmetic_id: cheap.id }), env, ctx);
    const d = await r.json();
    ok(r.status === 409 && d.error === "solde_insuffisant", "refuse, solde a zero : " + d.error);
    ok(d.missing === cheap.price, "montant manquant = prix du catalogue : " + d.missing);
  }

  console.log("\n=== Le prix du client est ignore ===");
  {
    // Meme en creditant juste assez pour le FAUX prix envoye (1 EC), l'achat
    // doit se faire au vrai prix et donc encore echouer.
    await worker.fetch(req("/wallet/credit", {
      uuid: ALICE, pseudo: "Alice", amount: 1, currency: "coins", type: "admin_adjustment",
    }), env, ctx);

    const r = await worker.fetch(req("/shop/buy", { uuid: ALICE, pseudo: "Alice", cosmetic_id: cheap.id, price: 1 }), env, ctx);
    const d = await r.json();
    ok(r.status === 409 && d.error === "solde_insuffisant" && d.missing === cheap.price - 1,
       "le prix envoye par le client (1) est ignore, le vrai prix s'applique : manque " + d.missing);
  }

  console.log("\n=== Achat reussi ===");
  {
    await worker.fetch(req("/wallet/credit", {
      uuid: ALICE, pseudo: "Alice", amount: cheap.price, currency: "coins", type: "admin_adjustment",
    }), env, ctx);

    const r = await worker.fetch(req("/shop/buy", { uuid: ALICE, pseudo: "Alice", cosmetic_id: cheap.id }), env, ctx);
    const d = await r.json();
    ok(d.ok === true && d.coins === 1, "achat reussi, solde restant : " + d.coins);
    ok(d.item.id === cheap.id, "la piece renvoyee est la bonne");

    const owned = await (await worker.fetch(req("/shop/owned", { uuid: ALICE }), env, ctx)).json();
    ok(owned.owned.includes(cheap.id), "la piece figure dans la possession");
  }

  console.log("\n=== Double achat refuse ===");
  {
    await worker.fetch(req("/wallet/credit", {
      uuid: ALICE, pseudo: "Alice", amount: cheap.price, currency: "coins", type: "admin_adjustment",
    }), env, ctx);

    const r = await worker.fetch(req("/shop/buy", { uuid: ALICE, pseudo: "Alice", cosmetic_id: cheap.id }), env, ctx);
    const d = await r.json();
    ok(r.status === 409 && d.error === "deja_possede", "refuse, deja possedee : " + d.error);
  }

  console.log("\n=== Piece inconnue refusee ===");
  {
    const r = await worker.fetch(req("/shop/buy", { uuid: ALICE, pseudo: "Alice", cosmetic_id: "inexistante.xyz" }), env, ctx);
    const d = await r.json();
    ok(r.status === 404 && d.error === "piece_inconnue", "refuse : " + d.error);
  }

  console.log("\n=== Remboursement si l'attribution echoue ===");
  {
    const BOB = "22222222-2222-4222-8222-222222222222";
    await worker.fetch(req("/wallet/credit", {
      uuid: BOB, pseudo: "Bob", amount: cheap.price, currency: "coins", type: "admin_adjustment",
    }), env, ctx);

    // Fait echouer uniquement la creation de PlayerCosmetic, en supprimant
    // l'entite du faux backend juste avant l'achat.
    delete fake.entities.PlayerCosmetic;
    const realFetchInner = fake.fetch;
    fake.fetch = async (url, opts) => {
      if (opts && opts.method === "POST" && String(url).includes("/entities/PlayerCosmetic")) {
        return { ok: false, status: 500, json: async () => ({ error: "panne simulee" }) };
      }
      return realFetchInner(url, opts);
    };
    global.fetch = fake.fetch;

    const r = await worker.fetch(req("/shop/buy", { uuid: BOB, pseudo: "Bob", cosmetic_id: cheap.id }), env, ctx);
    const d = await r.json();
    ok(r.status === 502 && d.error === "achat_echoue_rembourse", "achat signale en echec : " + d.error);

    global.fetch = fake.fetch = realFetchInner;
    const g = await (await worker.fetch(req("/wallet/get", { uuid: BOB, pseudo: "Bob" }), env, ctx)).json();
    ok(g.coins === cheap.price, "les coins ont ete rendus : " + g.coins);
  }

  console.log("\n=== CosmeticRelay (client) contre un faux relais HTTP reel ===");
  {
    const http = require("http");
    const { createCosmeticClient } = require(ROOT + "/core/CosmeticRelay");

    const server = http.createServer((request, response) => {
      let body = "";
      request.on("data", (c) => (body += c));
      request.on("end", () => {
        response.writeHead(200, { "content-type": "application/json" });
        if (request.url === "/shop/owned") {
          response.end(JSON.stringify({ ok: true, owned: ["crosshairs.nature"] }));
        } else {
          response.end(JSON.stringify({ ok: false, error: "deja_possede" }));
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

    const client = createCosmeticClient(postJson, "http://127.0.0.1:" + port);
    const owned = await client.owned(ALICE);
    ok(owned.ok === true && owned.owned.includes("crosshairs.nature"), "CosmeticRelay.owned() atteint le relais");

    const buy = await client.buy(ALICE, "Alice", "crosshairs.nature");
    ok(buy.ok === false && buy.error === "deja_possede", "CosmeticRelay.buy() propage l'erreur du relais");

    server.close();
  }

  global.fetch = realFetch;

  console.log("\n--- Erreurs ---");
  console.log(fails === 0 ? "  aucune" : "  " + fails);
  if (fails > 0) process.exit(1);
})();
