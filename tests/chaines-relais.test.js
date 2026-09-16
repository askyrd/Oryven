"use strict";

/* La surface de routes du relais, cablee des deux cotes.
 *
 * ------------------------------------------------------------------------
 * Le meme defaut, un cran plus loin
 * ------------------------------------------------------------------------
 *
 * `chaines-ipc` verifie le pont entre main.js et le renderer. Mais le
 * launcher parle a un SECOND interlocuteur qu'aucun test ne reliait : le
 * relais Cloudflare. Un client (`core/WalletManager`, `FriendsManager`,
 * `ShopManager`, `CosmeticRelay`, `auth.js`) appelle un chemin ; le relais
 * declare ce chemin dans sa table ROUTES et le confie a un handler. Trois
 * fichiers, aucun lien verifie.
 *
 * Une rupture est invisible a l'ecriture et se paie en production :
 *
 *   - un chemin client renomme sans toucher au relais -> 404 « not_found »,
 *     que le launcher traduit en « relais injoignable ». On cherche la panne
 *     du cote du reseau, elle est dans une chaine de caracteres.
 *   - une route qui pointe vers un handler mal orthographie -> le worker
 *     leve une ReferenceError au chargement du module et NE DEMARRE PAS.
 *     Toutes les fonctions en ligne tombent d'un coup.
 *
 * Ce test relie les trois fichiers, sans rien deployer : il lit le source du
 * worker et celui des clients, et compare.
 *
 * ------------------------------------------------------------------------
 * Relais et API locale ne se confondent pas
 * ------------------------------------------------------------------------
 *
 * `/v1/launcher`, `/v1/server`, `/v1/open`... vivent dans api/server.js —
 * l'API LOCALE, appelee par le mod en jeu — et n'ont rien a faire dans le
 * relais. main.js parle aux DEUX : on ne peut donc pas prendre tout `/v1/*`
 * de main.js pour un appel relais. Ce test ne scanne donc, pour les chemins
 * relatifs, que les modules qui ne parlent QU'au relais.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const worker = lire("tools/license-worker/worker.js");

/* ------------------------------------------------------------------ */
/* La table ROUTES du relais                                           */
/* ------------------------------------------------------------------ */

const debutRoutes = worker.indexOf("const ROUTES = {");
const finRoutes = worker.indexOf("};", debutRoutes) + 2;
const blocRoutes = worker.slice(debutRoutes, finRoutes);

const routes = [...blocRoutes.matchAll(/"(\/[a-z0-9/_-]+)":/gi)].map((m) => m[1]);
const routeSet = new Set(routes);

console.log("\n=== La table ROUTES a bien ete trouvee ===");
ok(routes.length >= 10,
   routes.length + " routes declarees (une table vide ferait tout passer)");

console.log("\n=== Chaque handler reference dans ROUTES existe ===");
{
  /* Un handler mal orthographie ici n'est pas une erreur qu'on decouvre a
     l'appel : le worker leve une ReferenceError des le chargement du module
     et ne demarre pas du tout. */
  const references = [...blocRoutes.matchAll(/(?:GET|POST|DELETE|PUT):\s*([A-Za-z_$][\w$]*)/g)]
    .map((m) => m[1]);
  const definis = new Set(
    [...worker.matchAll(/(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]));

  const manquants = [...new Set(references)].filter((h) => !definis.has(h));
  ok(manquants.length === 0,
     manquants.length ? "handlers references mais non definis : " + manquants.join(", ")
                      : "les " + references.length + " handlers references sont tous definis");
}

console.log("\n=== Chaque route declaree porte au moins une methode ===");
{
  /* Une entree sans GET/POST/DELETE/PUT rendrait 405 a tout le monde : une
     route morte, joignable et muette. */
  const entrees = [...blocRoutes.matchAll(/"(\/[a-z0-9/_-]+)":\s*\{([^}]*)\}/gi)];
  const muettes = entrees
    .filter(([, , corps]) => !/\b(GET|POST|DELETE|PUT)\s*:/.test(corps))
    .map(([, chemin]) => chemin);
  ok(muettes.length === 0,
     muettes.length ? "routes sans methode : " + muettes.join(", ")
                    : "les " + entrees.length + " routes ont une methode");
}

console.log("\n=== Chaque chemin appele par un client a une route ===");
{
  /* Modules qui ne parlent QU'au relais : leurs chemins relatifs sont donc
     tous des routes relais, sans ambiguite avec l'API locale. */
  const clientsPurs = [
    "core/WalletManager.js",
    "core/FriendsManager.js",
    "core/ShopManager.js",
    "core/CosmeticRelay.js",
    "auth.js",
  ];

  const CHEMIN = /["'`](\/(?:v1\/[a-z0-9/_-]+|check-license|friends\/[a-z]+|wallet\/[a-z-]+|shop\/[a-z]+|promo\/[a-z]+))["'`]/gi;

  const appeles = new Map(); // chemin -> fichier qui l'appelle
  for (const f of clientsPurs) {
    let s;
    try { s = lire(f); } catch { continue; }
    for (const m of s.matchAll(CHEMIN)) {
      if (!appeles.has(m[1])) appeles.set(m[1], f);
    }
  }

  const orphelins = [...appeles].filter(([c]) => !routeSet.has(c));
  for (const [c, f] of orphelins) console.log("      " + f + " -> " + c);
  ok(orphelins.length === 0,
     orphelins.length ? orphelins.length + " chemin(s) appele(s) sans route au relais"
                      : appeles.size + " chemins appeles, tous servis par une route");
}

console.log("\n=== Les deux routes relais appelees en URL absolue existent ===");
{
  /* main.js parle a l'API locale ET au relais ; on ne peut pas prendre tout
     `/v1/*` de main.js pour un appel relais. Mais deux appels y sont des URL
     absolues vers le relais (workers.dev) : ceux-la sont sans ambiguite. */
  const main = lire("main.js");
  const absolues = [...main.matchAll(/workers\.dev(\/[a-z0-9/_-]+)/gi)].map((m) => m[1]);

  ok(absolues.length > 0, "au moins une URL absolue de relais trouvee dans main.js");
  const orphelines = [...new Set(absolues)].filter((c) => !routeSet.has(c));
  ok(orphelines.length === 0,
     orphelines.length ? "URL absolues de relais sans route : " + orphelines.join(", ")
                       : "les " + new Set(absolues).size + " URL absolues de relais ont une route : "
                         + [...new Set(absolues)].join(", "));
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
