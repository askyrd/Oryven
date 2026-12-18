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
const worker = lire("tests/helpers/relais-reference.mjs");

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

console.log("\n=== Les routes relais appelees depuis main.js existent ===");
{
  /* main.js parle a l'API locale ET au relais : on ne peut pas prendre tout
   * `/v1/*` de main.js pour un appel relais. Il faut donc un marqueur qui
   * distingue les deux sans ambiguite.
   *
   * C'ETAIT `workers.dev/...`, l'origine ecrite en clair. Elle l'etait neuf
   * fois dans six fichiers, et vit maintenant dans `core/Relais.js` seul : le
   * marqueur est devenu `relais.url("/…")`, qui dit la meme chose en mieux —
   * il nomme une intention au lieu de reconnaitre un hote.
   *
   * Cette assertion portait donc une ORTHOGRAPHE, pas la propriete. En
   * disparaissant, l'orthographe l'a fait rougir sur un depot plus sain
   * qu'avant : c'est le troisieme garde de ce genre repris cette semaine. */
  const main = lire("main.js");
  const chemins = [...main.matchAll(/relais\.url\(\s*["'`](\/[a-z0-9/_-]+)["'`]/gi)]
    .map((m) => m[1]);

  ok(chemins.length > 0,
     chemins.length + " appel(s) relais nommes dans main.js : "
     + [...new Set(chemins)].join(", "));

  const orphelines = [...new Set(chemins)].filter((c) => !routeSet.has(c));
  ok(orphelines.length === 0,
     orphelines.length ? "chemins relais sans route : " + orphelines.join(", ")
                       : "les " + new Set(chemins).size
                         + " chemins ont une route au relais");

  /* Et l'origine ne se recopie plus : c'est ce qui rend le marqueur fiable.
     Une dixieme copie reintroduite rendrait ce bloc aveugle a ses appels. */
  const ORIG = /evergreen-license-relay\.[a-z0-9.-]*workers\.dev|oryven-client\.com\/api\/oryven/i;
  const copies = [];
  for (const f of ["main.js", "auth.js", "launcher.js", "preload.js",
                   "core/WalletManager.js", "core/FriendsManager.js",
                   "core/CosmeticRelay.js", "core/ShopManager.js",
                   "tools/smoke-relay.js"]) {
    let s;
    try { s = lire(f); } catch { continue; }
    if (ORIG.test(s)) copies.push(f);
  }
  ok(copies.length === 0,
     copies.length === 0
       ? "l'origine du relais n'est ecrite que dans core/Relais.js"
       : "origine recopiee dans : " + copies.join(", "));
  ok(ORIG.test(lire("core/Relais.js")), "et elle y est bien");
}

/* ------------------------------------------------------------------ */
/* Ce que chaque route exige de l'appelant                             */
/* ------------------------------------------------------------------ */

console.log("\n=== Chaque route declare sa protection, et on l'a ecrite ici ===");
{
  /* Le relais declare la protection dans la TABLE, pas dans les handlers :
     `auth: true` fait verifier l'identite par le repartiteur avant meme
     d'appeler le code de la route. C'est le bon endroit — mais rien
     n'empechait d'ajouter une route en oubliant le drapeau, auquel cas elle
     serait servie a n'importe qui sans qu'une seule ligne ne change ailleurs.
     Une route ouverte par omission ne se voit pas : elle repond.

     Cette table-ci est la DECISION, ecrite a la main. Ajouter une route au
     relais fait echouer ce test tant qu'on n'a pas dit, ici, ce qu'elle est.
     C'est le seul moment ou la question se pose vraiment. */
  const ATTENDU = {
    /* Elle porte sa PROPRE authentification, par cle de serveur partagee
       avec le plugin (voir handleServerAccess) : un inconnu s'y fait
       refuser en 401 sans jamais toucher Base44. Le drapeau `lecture` ne
       concerne que son plafond de debit. */
    "/v1/access": "lecture",

    /* Identite Minecraft exigee : elles lisent ou ecrivent le compte. */
    "/v1/presence-token": "auth",
    "/v1/ma-presence": "auth",
    "/check-license": "auth",
    "/friends/request": "auth",
    "/friends/respond": "auth",
    "/friends/remove": "auth",
    "/friends/list": "auth",
    "/wallet/get": "auth",
    "/wallet/claim-playtime": "auth",
    "/promo/redeem": "auth",
    "/shop/buy": "auth",
    "/shop/owned": "auth",
    "/v1/diagnostic": "auth",
    "/v1/maj/lien": "auth",

    /* Ouvertes, et c'est un choix. `/v1/presence` exige un jeton de presence
       signe verifie dans son handler ; les autres ne rendent qu'un compte,
       un etat ou un numero de version, et le launcher doit pouvoir les
       interroger avant meme qu'une session existe. */
    "/v1/presence": "lecture",
    "/v1/check": "lecture",
    "/v1/health": "lecture",
    "/v1/joignable": "lecture",
    "/v1/en-ligne": "lecture",
    "/v1/version": "lecture",

    /* Elles SONT l'authentification : les proteger par une authentification
       n'aurait pas de sens. Plafond propre et serre. */
    "/v1/defi": "preuve",
    "/v1/session": "preuve",
  };

  const trouve = {};
  const re = /"(\/[a-z0-9/_-]+)":\s*\{([^}]*)\}/gi;
  let m;
  while ((m = re.exec(blocRoutes)) !== null) {
    const drapeaux = [];
    if (/auth:\s*true/.test(m[2])) drapeaux.push("auth");
    if (/lecture:\s*true/.test(m[2])) drapeaux.push("lecture");
    if (/preuve:\s*true/.test(m[2])) drapeaux.push("preuve");
    trouve[m[1]] = drapeaux.join("+") || "aucune";
  }

  ok(Object.keys(trouve).length === routes.length,
     "les " + routes.length + " routes ont ete relues avec leurs drapeaux");

  const sansDrapeau = Object.entries(trouve).filter(([, d]) => d === "aucune");
  ok(sansDrapeau.length === 0,
     sansDrapeau.length
       ? "route(s) sans aucune protection declaree : " + sansDrapeau.map((e) => e[0]).join(", ")
       : "aucune route n'est servie sans protection declaree");

  const nouvelles = Object.keys(trouve).filter((r) => !(r in ATTENDU));
  ok(nouvelles.length === 0,
     nouvelles.length
       ? "route(s) ajoutee(s) sans decision ecrite ici : " + nouvelles.join(", ")
       : "aucune route inattendue");

  const disparues = Object.keys(ATTENDU).filter((r) => !(r in trouve));
  ok(disparues.length === 0,
     disparues.length ? "route(s) disparue(s) du relais : " + disparues.join(", ")
                      : "aucune route attendue ne manque");

  const changees = Object.keys(ATTENDU)
    .filter((r) => r in trouve && trouve[r] !== ATTENDU[r])
    .map((r) => r + " : " + ATTENDU[r] + " -> " + trouve[r]);
  ok(changees.length === 0,
     changees.length ? "protection changee sans decision : " + changees.join(", ")
                     : "les 21 protections sont celles attendues");

  /* Et la declaration doit etre APPLIQUEE. Une table qui dit « auth » sans
     repartiteur qui la lise serait une etiquette sur une porte ouverte. */
  ok(/if \(route\.auth\) \{[\s\S]{0,400}identify\(request, env\)/.test(worker),
     "le repartiteur exige l'identite quand la route la declare");
  ok(worker.indexOf("if (route.auth)") < worker.indexOf("return await handler("),
     "et il le fait AVANT d'appeler le handler");

  /* L'ecretage passe avant l'authentification : valider un jeton coute un
     appel chez Mojang, qu'une rafale ne doit pas declencher en boucle. */
  ok(worker.indexOf("rateLimitedMemoire(ip") < worker.indexOf("if (route.auth)"),
     "et l'ecretage precede la validation, pour qu'une rafale ne la declenche pas");
}

console.log("\n=== Un echec du relais ne se presente jamais en reussite ===");
{
  /* Les trois clients portaient la MEME fonction `call` de quatorze lignes,
   * recopiee — et elle avait deja DIVERGE. Deux des trois repandaient le corps
   * de la reponse APRES avoir pose `ok: false` :
   *
   *     { ok: false, error: ..., ...res.body }
   *
   * Un corps portant `ok: true` sous un statut d'echec remettait donc
   * `ok: true` par-dessus, et le message d'erreur subissait le meme sort. Le
   * code appelant lisait une reussite dans une reponse en echec — et il
   * s'agit du portefeuille et de la boutique.
   *
   * Le repandage lui-meme etait voulu : le relais renvoie des champs utiles a
   * cote de l'erreur, un solde, un delai d'attente, et les perdre appauvrit
   * ce qu'on montre au joueur. C'est l'ORDRE qui etait faux. */
  const { appel, ORIGINE, url } = require(ROOT + "/core/Relais");

  const faux = (status, body) => async () => ({ status, body });

  const cas = [
    ["500 avec un corps qui se dit ok", 500, { ok: true, balance: 999 }],
    ["404 avec ok:1", 404, { ok: 1, error: "introuvable" }],
    ["200 sans ok du tout", 200, { balance: 7 }],
    ["503 sans corps", 503, null],
    ["200 avec ok:false", 200, { ok: false, error: "solde_insuffisant", coins: 3 }],
  ];

  const attentes = cas.map(async ([quoi, status, body]) => {
    const r = await appel(faux(status, body))("/wallet/get", {});
    ok(r.ok === false, quoi + " : ok vaut false (" + JSON.stringify(r.ok) + ")");
    ok(typeof r.error === "string" && r.error.length > 0,
       "  et une erreur est nommee : " + JSON.stringify(r.error));
  });

  /* Les champs utiles survivent : c'est ce que le repandage apportait. */
  attentes.push(appel(faux(402, { ok: false, error: "solde_insuffisant", coins: 12 }))(
    "/shop/buy", {}).then((r) => {
      ok(r.coins === 12,
         "le solde renvoye avec l'erreur est conserve : " + JSON.stringify(r.coins));
      ok(r.error === "solde_insuffisant",
         "et c'est bien l'erreur du relais, pas la generique : " + r.error);
    }));

  /* 401 est un cas a part, et l'interface en fait quelque chose de precis. */
  attentes.push(appel(faux(401, { ok: false, error: "autre_chose" }))(
    "/wallet/get", {}).then((r) => {
      ok(r.error === "session_expiree",
         "un 401 devient « session_expiree », quoi que dise le corps : " + r.error);
    }));

  /* Une reussite reste une reussite, sinon le remede serait pire. */
  attentes.push(appel(faux(200, { ok: true, coins: 40 }))("/wallet/get", {})
    .then((r) => {
      ok(r.ok === true && r.coins === 40,
         "une vraie reussite passe intacte : " + JSON.stringify(r));
    }));

  /* Et une panne de transport ne leve pas : les trois clients comptent sur
     une reponse, jamais sur une exception. */
  attentes.push(appel(async () => { throw new Error("socket morte"); })(
    "/wallet/get", {}).then((r) => {
      ok(r.ok === false && /socket morte/.test(r.error),
         "une exception du transport devient une reponse : " + r.error);
    }, () => ok(false, "l'appel a leve au lieu de rendre une reponse")));

  console.log("\n=== Les trois clients partagent cette fonction ===");

  /* Trois copies d'une meme verite finissent par differer — celles-ci
     l'avaient deja fait. Le garde verifie qu'il n'en reste qu'une. */
  for (const f of ["core/WalletManager.js", "core/CosmeticRelay.js",
                   "core/FriendsManager.js"]) {
    const src = lire(f);
    ok(/require\("\.\/Relais"\)/.test(src), f + " prend sa fonction d'appel au relais");
    ok(!/res\.status === 401/.test(src),
       "  et n'en garde pas de copie");
  }

  ok(url("/v1/version") === ORIGINE + "/v1/version", "url() colle le chemin");
  ok(url("v1/version") === ORIGINE + "/v1/version",
     "et ne depend pas de la barre de tete");
  ok(url("") === ORIGINE && url() === ORIGINE, "un chemin vide rend l'origine");

  Promise.all(attentes).then(() => {
    console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
    process.exitCode = fails ? 1 : 0;
  });
}
