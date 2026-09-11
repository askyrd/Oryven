"use strict";

/* Le durcissement Electron, fige par un test.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe
 * ------------------------------------------------------------------------
 *
 * Toute la separation entre l'interface (du HTML et du JavaScript ordinaire)
 * et le processus principal (qui a Node, le disque, les jetons Microsoft)
 * tient a une poignee de drapeaux. Aucun d'eux ne se voit a l'ecran. Les
 * retirer ne casse RIEN : l'application demarre, l'interface s'affiche, tous
 * les autres tests passent. La seule chose qui change est qu'une faille du
 * moteur de rendu — ou un bout de HTML injecte — atteint alors Node.
 *
 * C'est la definition d'une regression a rendre bruyante : invisible,
 * gratuite a introduire, et grave.
 *
 * Ces assertions lisent la SOURCE de main.js. On ne peut pas demarrer
 * Electron ici (il lui faut un affichage, et il refuse de tourner en root
 * sans desactiver le bac a sable — ce qui annulerait justement ce qu'on
 * mesure). Le pont, lui, a ete verifie separement en faisant tourner un
 * vrai Electron avec ce preload sous bac a sable : 49 fonctions exposees et
 * un aller-retour IPC reel.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const src = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
const preload = fs.readFileSync(path.join(ROOT, "preload.js"), "utf8");

console.log("\n=== La fenetre n'expose jamais Node a l'interface ===");
{
  /* Les options passees a BrowserWindow, isolees pour que les assertions
     portent sur ce bloc et pas sur un commentaire ailleurs dans le
     fichier. */
  const i = src.indexOf("webPreferences:");
  const bloc = src.slice(i, src.indexOf("};", i));
  ok(i > 0, "le bloc webPreferences est lisible");

  ok(/contextIsolation:\s*true/.test(bloc),
     "contextIsolation: true — l'interface et le preload ne partagent pas de contexte");
  ok(/nodeIntegration:\s*false/.test(bloc),
     "nodeIntegration: false — aucun require() depuis l'interface");
  ok(/webviewTag:\s*false/.test(bloc),
     "webviewTag: false — pas de <webview>, qui rouvrirait une fenetre non durcie");

  /* Celui-ci etait a false, avec pour justification « requis pour le
     preload avec require ». C'etait faux : un preload sous bac a sable a
     bien acces a require("electron"), et preload.js ne demande rien
     d'autre. La justification n'avait jamais ete verifiee. */
  ok(/sandbox:\s*true/.test(bloc),
     "sandbox: true — le moteur de rendu tourne dans le bac a sable du systeme");

  /* Et la condition qui rend ce dernier point tenable : le preload ne doit
     demander que « electron ». Le jour ou quelqu'un y ajoute fs ou path,
     le preload cesse de se charger — sans erreur visible a l'ecran. */
  const requires = [...preload.matchAll(/require\(["']([^"']+)["']\)/g)].map((m) => m[1]);
  ok(requires.length === 1 && requires[0] === "electron",
     "le preload ne demande que « electron » : " + JSON.stringify(requires));
}

console.log("\n=== L'interface ne peut ni naviguer ni ouvrir de fenetre ===");
{
  /* Sans cela, un lien — ou un window.open injecte — emmene l'interface sur
     une page distante, qui herite alors du preload et de son pont IPC. */
  ok(/contents\.on\("will-navigate",\s*\(e\)\s*=>\s*e\.preventDefault\(\)\)/.test(src),
     "toute navigation est annulee");
  ok(/setWindowOpenHandler\(\(\)\s*=>\s*\(\{\s*action:\s*"deny"\s*\}\)\)/.test(src),
     "toute ouverture de fenetre est refusee");

  /* L'ouverture externe passe par un handler qui filtre le protocole et le
     domaine — c'est la seule voie vers un navigateur, et elle est
     controlee. */
  ok(/u\.protocol !== "https:"/.test(src),
     "l'ouverture externe exige https");
  ok(/EXTERNAL_ALLOW/.test(src),
     "et une liste fermee de domaines");
}

console.log("\n=== Aucune permission navigateur n'est accordee ===");
{
  ok(/setPermissionRequestHandler\(\(_wc, _perm, cb\) => cb\(false\)\)/.test(src),
     "toute demande de permission est refusee (camera, micro, geoloc...)");
  ok(/setPermissionCheckHandler\(\(\) => false\)/.test(src),
     "et la verification de permission repond non elle aussi");
}

console.log("\n=== La politique de securite du contenu interdit le script distant ===");
{
  const i = src.indexOf('"Content-Security-Policy"');
  const bloc = src.slice(i, i + 900);
  ok(i > 0, "la CSP est posee sur les reponses");

  ok(/default-src 'none';/.test(bloc), "tout est interdit par defaut");
  ok(/script-src 'self';/.test(bloc), "aucun script distant, aucune eval");
  ok(/connect-src 'none';/.test(bloc),
     "l'interface ne peut joindre aucun serveur elle-meme : tout passe par l'IPC");
  ok(/base-uri 'none';/.test(bloc),
     "aucune balise <base> ne peut detourner les chemins relatifs");
  ok(/form-action 'none';/.test(bloc), "aucun formulaire ne peut poster ailleurs");

  /* Le point qui compte : pas de 'unsafe-inline' ni de 'unsafe-eval'.
     L'un des deux suffirait a rendre la CSP decorative. */
  ok(!/unsafe-inline|unsafe-eval/.test(bloc),
     "ni 'unsafe-inline' ni 'unsafe-eval'");
}

console.log("\n=== Les fusibles du binaire ferment les portes de Node ===");
{
  /* Un binaire Electron accepte, par defaut, de se comporter en Node
     ordinaire (ELECTRON_RUN_AS_NODE) et de lire NODE_OPTIONS. Les deux
     donnent l'execution de code arbitraire DANS le launcher signe, avec
     ses droits et son acces au trousseau. */
  const build = fs.readFileSync(path.join(ROOT, "tools/build-exe.js"), "utf8");

  for (const [fusible, attendu] of [
    ["RunAsNode", "false"],
    ["EnableNodeCliInspectArguments", "false"],
    ["EnableNodeOptionsEnvironmentVariable", "false"],
    ["EnableEmbeddedAsarIntegrityValidation", "true"],
    ["OnlyLoadAppFromAsar", "true"],
    ["EnableCookieEncryption", "true"],
  ]) {
    const re = new RegExp("FuseV1Options\\." + fusible + "\\]:\\s*" + attendu);
    ok(re.test(build), "FuseV1Options." + fusible + " = " + attendu);
  }
}

/* ------------------------------------------------------------------ *
 * Seizième passe — la surface qu'une page compromise atteint vraiment.
 *
 * Une page du launcher n'est pas censee etre hostile, mais la supposer
 * hostile est le seul niveau d'analyse serieux : un pseudo, un MOTD de
 * serveur, une reponse reseau peuvent porter du balisage. Ces controles
 * figent ce qui a ete attaque a la seizieme passe et a tenu, pour qu'aucun
 * refactor ne le rouvre par megarde.
 * ------------------------------------------------------------------ */
console.log("\n=== open-external : l'hote vient du parseur d'URL, jamais d'un prefixe ===");
{
  const src = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
  const i = src.indexOf('ipcMain.handle("open-external"');
  ok(i > 0, "le gestionnaire open-external existe");
  const bloc = src.slice(i, i + 700);

  /* Le vrai piege, trouve dans les mods a la quatorzieme passe :
     « https://microsoft.com@evil.com » commence par un domaine permis mais
     resout, pour tout parseur d'URL, vers evil.com. Un controle par prefixe
     de chaine l'ouvrirait. On exige donc new URL(...).hostname. */
  ok(/new URL\(/.test(bloc),
     "open-external analyse l'URL au lieu de la comparer comme une chaine");
  ok(/u\.hostname\s*===|u\.hostname\.endsWith/.test(bloc),
     "la liste blanche porte sur le hostname analyse");
  ok(!/url\.startsWith\(|startsWith\("https:\/\//.test(bloc),
     "aucun controle par prefixe de chaine — ce serait le contournement par @");
  ok(/u\.protocol !== "https:"/.test(bloc),
     "seul https est ouvert : ni file:, ni javascript:, ni http:");
}

console.log("\n=== Renderer : un seul point d'insertion de balisage ===");
{
  const app = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8");

  /* innerHTML est le sink XSS le plus courant. Il y en a UN dans ce fichier,
     alimente par le SVG du catalogue embarque (donnee de confiance). Ce
     compte fige l'invariant : tout nouveau sink devra passer cette
     assertion, donc etre vu en revue et justifie. */
  const sinks = (app.match(/\.innerHTML\s*=/g) || []).length;
  ok(sinks === 1,
     "exactement un `.innerHTML =` dans renderer/app.js (vu : " + sinks + ")");

  ok(!/\beval\s*\(|new Function\s*\(/.test(app),
     "ni eval ni new Function dans le renderer");
  ok(!/insertAdjacentHTML|outerHTML\s*=|document\.write/.test(app),
     "aucun autre sink de balisage brut");
}

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
