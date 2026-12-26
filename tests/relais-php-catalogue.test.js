"use strict";

/* Le relais PHP (plugin Oryven du site) parle le meme contrat que le Worker.
 *
 * Deux choses peuvent diverger sans bruit :
 *
 *   1. Le catalogue. Le relais PHP lit site/plugins/oryven/data/*.json, copie
 *      DERIVEE de core/CosmeticCatalog.js et core/promo-hashes.json. Un prix
 *      change dans le launcher sans relancer l'export, et le relais debite
 *      l'ancien prix ; une piece ajoutee, et son achat repond « inconnu ».
 *   2. Les routes. Un chemin present cote Worker et absent cote PHP devient
 *      un 404 le jour de la bascule, sur une fonction que plus personne ne
 *      pense a tester a la main.
 *
 * Correctif dans les deux cas : `node tools/exporter-catalogue-relais.js`,
 * ou ajouter la route dans Relais.php.
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { catalogueRelais, promos, DATA } = require("../tools/exporter-catalogue-relais.js");

const RACINE = path.join(__dirname, "..");
let n = 0;
function verifier(nom, fn) {
  fn();
  n++;
  console.log("  ok " + nom);
}

const lire = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"));

verifier("catalogue.json correspond au catalogue du launcher", () => {
  assert.deepStrictEqual(lire("catalogue.json"), catalogueRelais(),
    "catalogue.json perime : relancer node tools/exporter-catalogue-relais.js");
});

verifier("promo-hashes.json correspond aux codes du launcher", () => {
  assert.deepStrictEqual(lire("promo-hashes.json"), promos(),
    "promo-hashes.json perime : relancer node tools/exporter-catalogue-relais.js");
});

verifier("aucun code promo n'est copie en clair", () => {
  const brut = fs.readFileSync(path.join(DATA, "promo-hashes.json"), "utf8");
  for (const e of lire("promo-hashes.json").entries) {
    assert.match(e.hash, /^[0-9a-f]{64}$/, "empreinte attendue pour " + e.label);
  }
  assert.ok(!/"code"\s*:/.test(brut), "un champ code en clair ne doit jamais partir sur le site");
});

verifier("le relais PHP sert toutes les routes du Worker, avec les memes methodes", () => {
  const worker = fs.readFileSync(path.join(RACINE, "tests", "helpers", "relais-reference.mjs"), "utf8");
  const bloc = worker.slice(worker.indexOf("const ROUTES = {"));
  const fin = bloc.indexOf("\n};");
  const routesW = {};
  for (const m of bloc.slice(0, fin).matchAll(/^\s*"([^"]+)":\s*\{([^}]*)\}/gm)) {
    routesW[m[1]] = [...m[2].matchAll(/\b(GET|POST|DELETE|PUT)\b/g)].map((x) => x[1]).sort();
  }

  const php = fs.readFileSync(path.join(RACINE, "site", "plugins", "oryven", "src", "Noyau", "Relais.php"), "utf8");
  const blocP = php.slice(php.indexOf("private const ROUTES = ["));
  const routesP = {};
  for (const m of blocP.slice(0, blocP.indexOf("\n    ];")).matchAll(/^\s*'([^']+)' => \[[^\[]*\[([^\]]*)\]\]/gm)) {
    routesP[m[1]] = [...m[2].matchAll(/'(GET|POST|DELETE|PUT)'/g)].map((x) => x[1]).sort();
  }

  assert.ok(Object.keys(routesW).length >= 20, "lecture des routes du Worker suspecte");

  /* La Banque est nee APRES le Worker (09/12/2026) : elle n'existe que sur
     le relais PHP. Ses routes sont listees ici, exactement, et le reste
     doit toujours egaler le Worker. */
  const BANQUE = ["/bank/gift", "/bank/module", "/bank/module-cancel", "/bank/plus", "/bank/plus-cancel", "/bank/savings", "/bank/settings", "/bank/state", "/bank/tier", "/bank/transfer"];
  const banque = Object.keys(routesP).filter((k) => k.startsWith("/bank/")).sort();
  assert.deepStrictEqual(banque, BANQUE, "routes de la Banque");
  for (const k of banque) {
    assert.deepStrictEqual(routesP[k], ["POST"], k + " en POST seulement");
    delete routesP[k];
  }

  /* Invest (la bourse virtuelle) est nee le 11/12/2026, apres le Worker
     elle aussi : ses routes sont listees exactement, en POST seulement. */
  const INVEST = ["/invest/asset", "/invest/buy", "/invest/create", "/invest/manage", "/invest/sell", "/invest/state"];
  const invest = Object.keys(routesP).filter((k) => k.startsWith("/invest/")).sort();
  assert.deepStrictEqual(invest, INVEST, "routes d'Invest");
  for (const k of invest) {
    assert.deepStrictEqual(routesP[k], ["POST"], k + " en POST seulement");
    delete routesP[k];
  }
  /* DGFO (26/12/2026) : toutes en POST, authentifiees (voir Dgfo.php). */
  const DGFO = ["/dgfo/abonnements", "/dgfo/achats", "/dgfo/compte", "/dgfo/cosmetique-retirer", "/dgfo/cosmetiques", "/dgfo/degeler", "/dgfo/etat",
    "/dgfo/geler", "/dgfo/historique", "/dgfo/investissements", "/dgfo/joueur", "/dgfo/journal", "/dgfo/recherche", "/dgfo/retirer", "/dgfo/virements"];
  const dgfo = Object.keys(routesP).filter((k) => k.startsWith("/dgfo/")).sort();
  assert.deepStrictEqual(dgfo, DGFO, "routes de la DGFO");
  for (const k of dgfo) {
    assert.deepStrictEqual(routesP[k], ["POST"], k + " en POST seulement");
    delete routesP[k];
  }
  /* Chat prive et groupes d'amis (15/12/2026), apres le Worker aussi. */
  const SOCIAL = ["/chat/send", "/chat/thread", "/chat/unread", "/groups/create", "/groups/invite", "/groups/leave",
    "/groups/list", "/groups/manage", "/groups/respond"];
  const social = Object.keys(routesP).filter((k) => k.startsWith("/chat/") || k.startsWith("/groups/")).sort();
  assert.deepStrictEqual(social, SOCIAL, "routes du chat et des groupes");
  for (const k of social) {
    assert.deepStrictEqual(routesP[k], ["POST"], k + " en POST seulement");
    delete routesP[k];
  }
  assert.deepStrictEqual(routesP, routesW);
});

console.log("relais-php-catalogue : " + n + " verifications");
