"use strict";

/**
 * Le cote launcher de la Banque, sur le VRAI code (core/Banque.js, main.js,
 * preload.js, renderer). La logique d'argent est testee cote serveur par
 * site/plugins/oryven/tests/banque.test.php ; ici on verifie que le launcher
 * n'envoie que des demandes bien formees, sans identite, et que les comptes
 * hors-ligne suivent la Licence Oryven+.
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { createBankClient, verifier, nettoyer, message, droitHorsLigne } = require("../core/Banque");

const RACINE = path.join(__dirname, "..");
let n = 0;
let echecs = 0;
async function test(nom, f) {
  try {
    await f();
    n++;
    console.log("  ok     " + nom);
  } catch (e) {
    echecs++;
    console.log("  ECHEC  " + nom + "\n         " + e.message);
  }
}

const CLE = "a".repeat(32);

(async () => {
  console.log("=== Formes des demandes ===");
  await test("un transfert bien forme passe", () => {
    assert.strictEqual(verifier("transfer", { to: "Bob_2", amount: 10, idempotency_key: CLE }), null);
  });
  for (const m of [0, -1, 1.5, "10", NaN, Infinity, 1000001, null]) {
    await test("montant refuse avant envoi : " + String(m), () => {
      assert.ok(verifier("transfer", { to: "Bob_2", amount: m, idempotency_key: CLE }));
      assert.ok(verifier("savings", { action: "deposit", amount: m, idempotency_key: CLE }));
    });
  }
  await test("pseudo invalide refuse", () => {
    for (const p of ["", "ab", "x".repeat(17), "a b", "é1234", "<img>"]) {
      assert.ok(verifier("transfer", { to: p, amount: 1, idempotency_key: CLE }), p);
    }
  });
  await test("cle d'idempotence exigee partout ou l'argent bouge", () => {
    for (const op of ["transfer", "gift", "savings", "tier", "plus"]) {
      assert.ok(verifier(op, { to: "Bob_2", amount: 1, cosmetic_id: "capes.fire", action: "deposit", tier: "gold" }), op);
    }
  });
  await test("niveau : seulement gold ou black (basic ne s'achete pas)", () => {
    assert.ok(verifier("tier", { tier: "basic", idempotency_key: CLE }));
    assert.ok(verifier("tier", { tier: "diamond", idempotency_key: CLE }));
    assert.strictEqual(verifier("tier", { tier: "black", idempotency_key: CLE }), null);
  });
  await test("engagement : 1, 3, 6 ou 12 mois ; rien d'autre", () => {
    for (const m of [1, 3, 6, 12]) {
      assert.strictEqual(verifier("tier", { tier: "gold", mois: m, idempotency_key: CLE }), null, "tier " + m);
      assert.strictEqual(verifier("plus", { mois: m, idempotency_key: CLE }), null, "plus " + m);
    }
    /* mois absent => un mois, compatible avec un ancien client. */
    assert.strictEqual(verifier("tier", { tier: "gold", idempotency_key: CLE }), null);
    for (const m of [0, 2, 24, 1.5, "3", -1, null]) {
      assert.ok(verifier("tier", { tier: "gold", mois: m, idempotency_key: CLE }), "tier " + String(m));
      assert.ok(verifier("plus", { mois: m, idempotency_key: CLE }), "plus " + String(m));
    }
  });
  await test("nettoyer garde mois pour tier et plus, et rien d'autre", () => {
    const t = nettoyer("tier", { tier: "gold", mois: 3, idempotency_key: CLE, uuid: "x", prix: 999 });
    assert.deepStrictEqual(Object.keys(t).sort(), ["idempotency_key", "mois", "tier"]);
    const p = nettoyer("plus", { mois: 6, idempotency_key: CLE, name: "z" });
    assert.deepStrictEqual(Object.keys(p).sort(), ["idempotency_key", "mois"]);
  });
  await test("reglages : booleens seulement", () => {
    assert.ok(verifier("settings", { auto_renew: "true" }));
    assert.ok(verifier("settings", {}));
    assert.strictEqual(verifier("settings", { plus_auto_renew: false }), null);
  });

  console.log("\n=== Aucune identite ne part du launcher ===");
  await test("nettoyer retire uuid, from, pseudo et tout champ inconnu", () => {
    const r = nettoyer("transfer", { to: "Bob_2", amount: 5, idempotency_key: CLE, uuid: "x", from: "y", from_uuid: "z", name: "w" });
    assert.deepStrictEqual(Object.keys(r).sort(), ["amount", "idempotency_key", "to"]);
  });
  await test("le client n'envoie que le corps nettoye, et rien pour l'etat", async () => {
    const envois = [];
    const c = createBankClient(async (url, corps) => { envois.push({ url, corps }); return { status: 200, body: { ok: true } }; }, "https://x");
    await c.operation("transfer", { to: "Bob_2", amount: 5, idempotency_key: CLE, uuid: "usurpe" });
    await c.etat();
    assert.strictEqual(envois[0].url, "https://x/bank/transfer");
    assert.ok(!("uuid" in envois[0].corps));
    assert.deepStrictEqual(envois[1], { url: "https://x/bank/state", corps: {} });
  });
  await test("une demande mal formee ne part pas du tout", async () => {
    let parti = false;
    const c = createBankClient(async () => { parti = true; return { status: 200, body: { ok: true } }; }, "https://x");
    const r = await c.operation("transfer", { to: "Bob_2", amount: -3, idempotency_key: CLE });
    assert.strictEqual(r.ok, false);
    assert.ok(r.message);
    assert.strictEqual(parti, false);
  });
  await test("operation inconnue refusee", async () => {
    const c = createBankClient(async () => ({ status: 200, body: { ok: true } }), "https://x");
    assert.strictEqual((await c.operation("mint", {})).ok, false);
    assert.strictEqual((await c.operation("state", {})).ok, false);
  });

  console.log("\n=== Messages precis ===");
  await test("chaque refus du serveur a sa phrase", () => {
    const php = fs.readFileSync(path.join(RACINE, "site/plugins/oryven/src/Noyau/Banque.php"), "utf8");
    const codes = new Set([...php.matchAll(/refus\(\d+, '([a-z_]+)'/g)].map((m) => m[1]));
    assert.ok(codes.size >= 15, "lecture des codes : " + codes.size);
    for (const c of codes) assert.ok(!message(c).startsWith("Operation refusee par la Banque ("), "sans phrase : " + c);
  });
  await test("destinataire plein : la phrase le dit", () => {
    assert.match(message("destinataire_plein"), /solde maximum/);
  });
  await test("le refus garde les champs utiles du serveur", async () => {
    const c = createBankClient(async () => ({ status: 409, body: { ok: false, error: "solde_insuffisant", current: 12 } }), "https://x");
    const r = await c.operation("plus", { idempotency_key: CLE });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.current, 12);
    assert.match(r.message, /insuffisant/);
  });

  console.log("\n=== 11. Comptes hors-ligne reserves aux administrateurs ===");
  const T = 1_800_000_000_000;
  await test("administrateur : lancement hors-ligne permis", () => {
    assert.strictEqual(droitHorsLigne({ admin: true }), true);
  });
  await test("porte de developpement : permis", () => {
    assert.strictEqual(droitHorsLigne({ dev: true }), true);
  });
  await test("ni admin ni dev : refuse", () => {
    assert.strictEqual(droitHorsLigne({}), false);
    assert.strictEqual(droitHorsLigne({ admin: false, dev: false }), false);
  });
  await test("Oryven+ n'ouvre plus le hors-ligne (le parametre est ignore)", () => {
    // Regression : avant le 10/12/2026, une echeance Oryven+ suffisait.
    assert.strictEqual(droitHorsLigne({ plusJusqua: T + 7 * 86400000, maintenant: T }), false);
  });
  const main = fs.readFileSync(path.join(RACINE, "main.js"), "utf8");
  await test("le lancement hors-ligne passe par droitHorsLigne (admin/dev seulement)", () => {
    assert.ok(/if \(!droitHorsLigne\(\{ admin: adminVerifie, dev: devHorsLigne \}\)\)/.test(main));
  });
  await test("un refus ne supprime pas le compte hors-ligne (cfg.account n'est pas touche)", () => {
    const i = main.indexOf("if (!droitHorsLigne(");
    const bloc = main.slice(i, main.indexOf("sess = { name: cfg.account.name", i));
    assert.ok(bloc.length > 0 && !/delete cfg\.account|cfg\.account\s*=|writeCfg/.test(bloc));
    assert.match(bloc, /reste enregistre/);
  });
  await test("le refus parle d'administrateurs, pas de Licence Oryven+", () => {
    const i = main.indexOf("if (!droitHorsLigne(");
    const bloc = main.slice(i, i + 400);
    assert.ok(/reserves aux administrateurs/.test(bloc));
    assert.ok(!/Licence Oryven\+/.test(bloc));
  });
  await test("plus aucun suivi plusJusqua dans main.js (droit admin seulement)", () => {
    assert.ok(!/plusJusqua/.test(main));
  });

  console.log("\n=== Canaux IPC ===");
  await test("bank-op : liste blanche des operations et objet obligatoire", () => {
    assert.match(main, /const OPERATIONS_BANQUE = new Set\(\["transfer", "gift", "savings", "tier", "plus", "plus_cancel", "module", "module_cancel", "settings"\]\)/);
    assert.match(main, /!donnees \|\| typeof donnees !== "object" \|\| Array\.isArray\(donnees\)/);
  });
  await test("compte hors-ligne : la Banque est fermee avant tout appel", () => {
    const i = main.indexOf('ipcMain.handle("bank-state"');
    assert.ok(i > 0);
    assert.match(main.slice(i, i + 200), /banqueFermee\(\)/);
    assert.match(main, /La Banque est reservee aux comptes Microsoft avec une licence Minecraft valide\./);
  });
  await test("le pont expose bankState, bankOp et onBankChanged", () => {
    const pre = fs.readFileSync(path.join(RACINE, "preload.js"), "utf8");
    for (const k of ["bankState", "bankOp", "onBankChanged"]) assert.ok(pre.includes(k + ":"), k);
  });

  console.log("\n=== Page Banque ===");
  const app = fs.readFileSync(path.join(RACINE, "renderer/app.js"), "utf8");
  const debut = app.indexOf("let bankEtat = null;");
  const page = app.slice(debut, app.indexOf("if (eg.onCoinsChanged)", debut));
  await test("aucun innerHTML dans la page Banque", () => {
    assert.ok(page.length > 1000);
    assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(page));
  });
  await test("aucun catch muet", () => {
    assert.ok(!/catch\s*(\(\w*\))?\s*\{\s*\}/.test(page));
    assert.ok(!/\.catch\(\s*\(\)\s*=>\s*\{\s*\}\s*\)/.test(page));
  });
  await test("une cle d'idempotence par confirmation", () => {
    assert.ok((page.match(/idempotency_key: bankCle\(\)/g) || []).length >= 5);
  });
  await test("confirmation avant un envoi de coins : destinataire, montant, solde apres", () => {
    assert.match(page, /demanderConfirmation\("Envoyer " \+ fmtCoins\(amount\)/);
    assert.match(page, /"Destinataire : " \+ to/);
    assert.match(page, /fmtCoins\(apres\)/);
  });
  await test("l'entree Banque existe dans la navigation", () => {
    const html = fs.readFileSync(path.join(RACINE, "renderer/index.html"), "utf8");
    assert.match(html, /data-go="bank"/);
    assert.match(html, /<section id="bank" class="view">/);
  });

  console.log("\nbanque-launcher : " + n + " verifications, " + echecs + " echec(s)");
  if (echecs) process.exit(1);
})();
