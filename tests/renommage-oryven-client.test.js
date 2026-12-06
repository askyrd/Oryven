"use strict";

/* « EverGreen Client » devient « Oryven Client », les Ever Coins deviennent
 * des Ory Coins — sans perdre un seul joueur en route.
 *
 * Un renommage a deux moities. Celle qu'on voit : le nom de l'exe, de la
 * fenetre, de la monnaie. Et celle qu'il ne faut PAS bouger, parce que des
 * donnees y sont rangees sous l'ancien nom :
 *
 *   - appData/EverGreenClient : config, profils, session de chaque joueur ;
 *   - appData/EverGreen Client : le dossier d'Electron. Il contient
 *     « Local State », ou vit la cle avec laquelle safeStorage chiffre le
 *     jeton Microsoft. Electron le nomme d'apres le PRODUIT : changer le
 *     productName sans le fixer change la cle, et chaque joueur se retrouve
 *     deconnecte sans un message.
 *
 * Ce test tient les deux moities a la fois. */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

const pkg = JSON.parse(lire("package.json"));
const main = lire("main.js");
const build = lire("tools/build-exe.js");
const wf = lire(".github/workflows/build.yml");

console.log("\n=== Le nom AFFICHE est Oryven Client ===");
{
  ok(pkg.productName === "Oryven Client", "package.json : productName = " + pkg.productName);
  ok(/name:\s*"Oryven Client"/.test(build), "l'empaqueteur nomme le dossier et l'exe « Oryven Client »");
  ok(/path\.join\(p,\s*"Oryven Client\.exe"\)/.test(build),
     "et cherche l'exe sous ce meme nom (sinon il annonce « executable introuvable »)");
  ok(/zip -rq "Oryven-Client-win32-x64\.zip" "Oryven Client-win32-x64"/.test(wf),
     "la CI zippe le dossier que l'empaqueteur produit vraiment");
  ok(/EverGreen-Client-Releases/.test(wf),
     "le depot public des releases garde son nom : le renommer casserait chaque lien publie");

  const html = lire("renderer/index.html");
  ok(/<title>Oryven Client<\/title>/.test(html), "le titre de la fenetre");
  ok(/class="wordmark">Oryven Client</.test(html), "le nom dans la barre laterale");
}

console.log("\n=== Les donnees restent ou elles sont ===");
{
  ok(/DATA_DIR = path\.join\(app\.getPath\("appData"\), "EverGreenClient"\)/.test(main),
     "DATA_DIR reste appData/EverGreenClient");

  const fixe = main.indexOf('app.setPath("userData", path.join(app.getPath("appData"), "EverGreen Client"))');
  ok(fixe > 0, "le dossier d'Electron est FIXE a « EverGreen Client » (cle de safeStorage)");

  /* Avant tout ce qui l'ouvre : le verrou d'instance unique et la session
     lisent ce dossier, et une fois ouvert ailleurs il est trop tard. */
  const premiers = ["requestSingleInstanceLock", "whenReady", "safeStorage."]
    .map((m) => ({ m, i: main.indexOf(m, main.indexOf("const DATA_DIR")) }))
    .filter((x) => x.i > 0);
  const avant = premiers.filter((x) => x.i < fixe).map((x) => x.m);
  ok(fixe > 0 && avant.length === 0,
     avant.length ? "utilise AVANT d'etre fixe : " + avant.join(", ") : "et fixe avant tout usage");
}

console.log("\n=== La monnaie s'appelle Ory Coins partout ou on la lit ===");
{
  const LUS = ["renderer/app.js", "renderer/index.html", "main.js",
    "core/CurrencyManager.js", "core/Notifications.js", "core/PromoCodeManager.js",
    "core/ShopManager.js"];
  for (const arbre of ["mods-source", "mods-source-1.21"]) {
    const dir = path.join(ROOT, arbre, "src/main/java");
    const pile = [dir];
    while (pile.length) {
      const d = pile.pop();
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) pile.push(p);
        else if (e.name.endsWith(".java")) LUS.push(path.relative(ROOT, p).replace(/\\/g, "/"));
      }
    }
  }
  const restes = [];
  for (const f of LUS) {
    const t = lire(f);
    for (const m of t.matchAll(/\bEver ?Coins?\b|\bEC\b/g)) restes.push(f + " : " + m[0]);
  }
  ok(restes.length === 0,
     restes.length ? "ancien nom encore lu : " + restes.slice(0, 6).join(" ; ") : LUS.length + " fichiers, aucun « Ever Coins » ni « EC »");
}

console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
process.exitCode = fails ? 1 : 0;
