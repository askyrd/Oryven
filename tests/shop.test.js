"use strict";
const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { createFakeBase44 } = require("./helpers/fake-base44");
const { createFakeKv, createFakeMojang, createRelayFetch, relayReq } = require("./helpers/fake-relay");
const { buildCatalog, pieceVisible } = require("../core/CosmeticCatalog");
const fs = require("fs");
const { SaveManager } = require(ROOT + "/core/SaveManager");
const { CosmeticManager, ShopManager } = require(ROOT + "/core/ShopManager");
const { CurrencyManager } = require(ROOT + "/core/CurrencyManager");
const quiet = { info() {}, warn() {}, error() {} };

/* Meme methode que friends/wallet/presence : le vrai code du relais, contre
   un faux Base44 en memoire. Verifie en particulier que l'import du vrai
   catalogue (core/CosmeticCatalog.js, CommonJS) depuis un Worker ESM
   fonctionne, et que le prix utilise est bien celui du catalogue — jamais
   celui envoye par le client. */

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const T_ALICE = "jeton-alice";
const T_BOB   = "jeton-bob";

const mojang = createFakeMojang();
const req = (p, body, token = T_ALICE) => relayReq(p, body, token);

(async () => {
  const realFetch = global.fetch;
  const fake = createFakeBase44();
  global.fetch = createRelayFetch(mojang, fake);

  const worker = (await import(pathToFileURL(path.join(ROOT, "tests/helpers/relais-reference.mjs")).href)).default;
  const env = { BASE44_API_KEY: "test", PRESENCE_SECRET: "secret-de-presence-pour-les-tests", PRESENCE: createFakeKv() };
  const ctx = { waitUntil: (p) => p };

  const ALICE = "11111111-1111-4111-8111-111111111111";
  const BOB   = "22222222-2222-4222-8222-222222222222";

  mojang.joueur(T_ALICE, ALICE, "Alice");
  mojang.joueur(T_BOB, BOB, "Bob");

  /* Les routes a montant libre ont disparu : on approvisionne en ecrivant
     directement dans le faux backend, ce qui represente d'ailleurs mieux la
     realite (un solde vient du temps de jeu ou d'un code, jamais d'un appel
     du client). */
  async function approvisionner(uuid, pseudo, montant, token) {
    await worker.fetch(req("/wallet/get", {}, token), env, ctx);   // cree le portefeuille
    const w = [...fake.entities.PlayerWallet.values()].find((x) => x.user_id === uuid);
    w.coins = (w.coins || 0) + montant;
    return w;
  }

  const catalog = buildCatalog();
  const cheap = catalog.find((i) => i.id === "crosshairs.nature");
  ok(!!cheap, "piece de reference trouvee dans le vrai catalogue : " + (cheap && cheap.price + " OC"));

  console.log("\n=== Achat refuse faute de fonds ===");
  {
    const r = await worker.fetch(req("/shop/buy", { cosmetic_id: cheap.id }), env, ctx);
    const d = await r.json();
    ok(r.status === 409 && d.error === "solde_insuffisant", "refuse, solde a zero : " + d.error);
    ok(d.missing === cheap.price, "montant manquant = prix du catalogue : " + d.missing);
  }

  console.log("\n=== Le prix du client est ignore ===");
  {
    // Meme en creditant juste assez pour le FAUX prix envoye (1 OC), l'achat
    // doit se faire au vrai prix et donc encore echouer.
    await approvisionner(ALICE, "Alice", 1, T_ALICE);

    const r = await worker.fetch(req("/shop/buy", { cosmetic_id: cheap.id, price: 1 }), env, ctx);
    const d = await r.json();
    ok(r.status === 409 && d.error === "solde_insuffisant" && d.missing === cheap.price - 1,
       "le prix envoye par le client (1) est ignore, le vrai prix s'applique : manque " + d.missing);
  }

  console.log("\n=== Achat reussi ===");
  {
    await approvisionner(ALICE, "Alice", cheap.price, T_ALICE);

    const r = await worker.fetch(req("/shop/buy", { cosmetic_id: cheap.id }), env, ctx);
    const d = await r.json();
    ok(d.ok === true && d.coins === 1, "achat reussi, solde restant : " + d.coins);
    ok(d.item.id === cheap.id, "la piece renvoyee est la bonne");

    const owned = await (await worker.fetch(req("/shop/owned", {}), env, ctx)).json();
    ok(owned.owned.includes(cheap.id), "la piece figure dans la possession");
  }

  console.log("\n=== Double achat refuse ===");
  {
    await approvisionner(ALICE, "Alice", cheap.price, T_ALICE);

    const r = await worker.fetch(req("/shop/buy", { cosmetic_id: cheap.id }), env, ctx);
    const d = await r.json();
    ok(r.status === 409 && d.error === "deja_possede", "refuse, deja possedee : " + d.error);
  }

  console.log("\n=== Piece inconnue refusee ===");
  {
    const r = await worker.fetch(req("/shop/buy", { cosmetic_id: "inexistante.xyz" }), env, ctx);
    const d = await r.json();
    ok(r.status === 404 && d.error === "piece_inconnue", "refuse : " + d.error);
  }

  console.log("\n=== Remboursement si l'attribution echoue ===");
  {
    await approvisionner(BOB, "Bob", cheap.price, T_BOB);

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
    global.fetch = createRelayFetch(mojang, fake);

    const r = await worker.fetch(req("/shop/buy", { cosmetic_id: cheap.id }, T_BOB), env, ctx);
    const d = await r.json();
    ok(r.status === 502 && d.error === "achat_echoue_rembourse", "achat signale en echec : " + d.error);

    fake.fetch = realFetchInner;
    global.fetch = createRelayFetch(mojang, fake);
    const g = await (await worker.fetch(req("/wallet/get", {}, T_BOB), env, ctx)).json();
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
    const owned = await client.owned();
    ok(owned.ok === true && owned.owned.includes("crosshairs.nature"), "CosmeticRelay.owned() atteint le relais");

    const buy = await client.buy("crosshairs.nature");
    ok(buy.ok === false && buy.error === "deja_possede", "CosmeticRelay.buy() propage l'erreur du relais");

    server.close();
  }

  global.fetch = realFetch;

  console.log("\n=== Les icones voyagent une fois, pas a chaque frappe ===");
  {
    /* La boutique n'a pas de pagination : elle affiche les 292 pieces et se
       redessine a chaque frappe dans la recherche. Tant que l'icone
       accompagnait chaque liste, ce sont 805 Ko qui traversaient le pont a
       chaque caractere — dont 97 % d'icones identiques d'un appel a l'autre.

       La panne que ce controle attrape est muette : si la liste cesse de
       porter les icones SANS que l'interface aille les chercher ailleurs,
       toutes les cartes s'affichent VIDES. Rien ne leve d'erreur. */
    const os = require("os");
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "icones-"));
    const save = new SaveManager(dossier, quiet);
    save.load();
    const cosmetics = new CosmeticManager(save, quiet);
    const currency = new CurrencyManager(save, quiet);
    const shop = new ShopManager(cosmetics, currency, save, quiet);

    const liste = shop.list({});
    ok(liste.length > 0 && liste.every((i) => !("icon" in i)),
       "shop.list() ne transporte plus les icones");

    const poids = JSON.stringify(liste).length;
    ok(poids < 200 * 1024,
       "une liste complete reste sous 200 Ko : " + Math.round(poids / 1024) + " Ko");

    /* Chaque piece VISIBLE dans la vitrine DOIT avoir son icone dans le lot
       separe. Une seule manquante, et sa carte est un rectangle vide dans la
       grille. Le lot ne couvre que ce que la boutique montre (capes,
       CosmeticCatalog.SLOTS_VISIBLES) : inutile d'embarquer l'icone d'une
       piece qu'aucune grille n'affiche. */
    const icones = shop.icons();
    const visibles = cosmetics.items.filter(pieceVisible);
    const sans = visibles.filter((i) => !icones[i.id]);
    ok(sans.length === 0,
       sans.length ? "sans icone : " + sans.slice(0, 3).map((i) => i.id).join(", ")
                   : "les " + visibles.length + " pieces visibles ont leur icone");
    ok(Object.values(icones).every((v) => typeof v === "string" && v.startsWith("<svg")),
       "toutes sont du SVG — le Locker les rastérise telles quelles");

    fs.rmSync(dossier, { recursive: true, force: true });
  }

  console.log("\n=== Le canal est cable de bout en bout ===");
  {
    /* Trois maillons, trois fichiers. Il suffit qu'un seul manque pour que
       les cartes soient vides, sans message. */
    const ROOT2 = path.resolve(__dirname, "..");
    const principal = fs.readFileSync(ROOT2 + "/main.js", "utf8");
    const pont = fs.readFileSync(ROOT2 + "/preload.js", "utf8");
    const interface_ = fs.readFileSync(ROOT2 + "/renderer/app.js", "utf8");

    ok(/ipcMain\.handle\("shop-icons"/.test(principal), "le processus principal sert le canal");
    ok(/shopIcons/.test(pont) && /"shop-icons"/.test(pont), "le pont l'expose");
    ok(/eg\.shopIcons\(\)/.test(interface_), "l'interface le demande");
    ok(/ICONES\.set\(/.test(interface_) && /ICONES\.get\(/.test(interface_),
       "et garde le resultat au lieu de le redemander");
    ok(!/\bit\.icon\b/.test(interface_),
       "plus aucune lecture d'icone depuis la liste — sinon le cache serait inutile");
  }

  console.log("\n=== Le relais ne garde que ce qu'il utilise ===");
  {
    /* Le relais ne dessine rien. Garder le catalogue entier faisait vivre
       805 Ko par isolat et renvoyait six kilo-octets d'icone au client a
       chaque achat, pour une image qu'il possede deja. */
    const w = fs.readFileSync(path.resolve(__dirname, "..")
      + "/tests/helpers/relais-reference.mjs", "utf8");
    const i = w.indexOf("const CATALOG_BY_ID");
    const bloc = w.slice(i, i + 600);
    /* Formulation d'origine : « le bloc ne contient pas le mot icon ». Elle
       passait sur la version fautive, qui n'ecrit aucun champ — elle passe
       l'objet ENTIER. On mesure donc la forme du defaut : une reprise
       telle quelle du catalogue. */
    ok(!/\[item\.id,\s*item\]/.test(bloc),
       "le relais ne reprend pas la piece entiere, il choisit ses champs");
    ok(!/icon/.test(bloc), "et aucun de ces champs n'est une icone");
    ok(/price:/.test(bloc) && /name:/.test(bloc),
       "mais garde le prix (pour debiter) et le nom (pour l'affichage)");
  }

  console.log("\n--- Erreurs ---");
  console.log(fails === 0 ? "  aucune" : "  " + fails);
  if (fails > 0) process.exit(1);
})();
