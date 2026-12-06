"use strict";

/* Le canal de mise a jour : construit de bout en bout, et vide.
 *
 * ------------------------------------------------------------------------
 * Ce que l'interrogation du relais DEPLOYE a montre
 * ------------------------------------------------------------------------
 *
 *     GET /v1/version  ->  {"ok":true,"version":null}
 *
 * La table `LauncherVersion` ne contient aucun enregistrement. Le launcher
 * a donc sa route, son comparateur de versions, ses messages de journal —
 * et rien a comparer. Chaque exemplaire installe reste fige pour toujours,
 * ce qui est exactement ce que ce canal avait ete ajoute pour eviter.
 *
 * Remplir la table n'est pas du code : c'est une ligne a publier, et elle
 * revient au proprietaire. Ce que le code peut garantir, lui, c'est que le
 * jour ou cette ligne existera, elle sera LUE.
 *
 * ------------------------------------------------------------------------
 * Le piege qui attendait
 * ------------------------------------------------------------------------
 *
 * Le relais lisait `url_telechargement`, `version_minimale` et
 * `date_publication`. L'entite Base44, elle, porte `file_url` — releve dans
 * l'audit du depot. Les deux vocabulaires n'ont jamais eu l'occasion de se
 * contredire parce que la table est vide.
 *
 * A la premiere version publiee, la contradiction se serait payee au pire
 * endroit : une version annoncee sans adresse de telechargement, et un
 * levier d'urgence — la version minimale — incapable de se lever.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const worker = fs.readFileSync(ROOT + "/tests/helpers/relais-reference.mjs", "utf8");
const main = fs.readFileSync(ROOT + "/main.js", "utf8");

/* Le corps du handler, delimite par ses accolades : une fenetre de taille
   fixe mentirait des que le fichier change de longueur. */
function corps(src, signature) {
  const i = src.indexOf(signature);
  if (i < 0) return "";
  let p = src.indexOf("{", i);
  let n = 0, j = p;
  do {
    if (src[j] === "{") n++;
    else if (src[j] === "}") n--;
    j++;
  } while (n > 0 && j < src.length);
  return src.slice(p, j);
}

const handler = corps(worker, "async function handleLauncherVersion(");

console.log("\n=== Le relais accepte les deux ecritures de chaque champ ===");
{
  ok(handler.length > 200, "le handler a ete retrouve (" + handler.length + " caracteres)");

  for (const [quoi, ...noms] of [
    ["l'adresse de telechargement", "url_telechargement", "file_url"],
    ["la version minimale", "version_minimale", "min_version"],
  ]) {
    for (const n of noms) {
      ok(handler.includes('"' + n + '"'),
         quoi + " se lit aussi sous « " + n + " »");
    }
  }

  /* Base44 pose `created_date` sur CHAQUE enregistrement ; `date_publication`
     est un champ qu'on suppose. Sans ce repli, deux versions publiees sans
     cette date auraient toutes deux une chaine vide, et le tri rendrait
     celle que le hasard place en tete. */
  ok(/champ\(y, "date_publication", "created_date"\)/.test(handler),
     "le tri retombe sur created_date, que Base44 garantit");
}

console.log("\n=== Et il ne rend jamais un champ absent comme une valeur ===");
{
  /* On rejoue la lecture du handler sur des enregistrements des deux
     vocabulaires. La fonction est recopiee ici parce que le worker est un
     module Cloudflare : l'importer demanderait son environnement entier.
     Ce qui est teste, c'est la REGLE — et le test ci-dessus verifie que le
     worker l'applique bien aux memes champs. */
  const champ = (r, ...noms) => {
    for (const n of noms) {
      if (r && r[n] !== undefined && r[n] !== null && String(r[n]) !== "") return String(r[n]);
    }
    return "";
  };

  const ancienneEcriture = {
    version: "1.25.0",
    url_telechargement: "https://exemple.fr/a.zip",
    version_minimale: "1.20.0",
  };
  const autreEcriture = {
    version: "1.25.0",
    file_url: "https://exemple.fr/b.zip",
    min_version: "1.20.0",
  };

  for (const [quoi, r, attendue] of [
    ["ancienne ecriture", ancienneEcriture, "https://exemple.fr/a.zip"],
    ["autre ecriture", autreEcriture, "https://exemple.fr/b.zip"],
  ]) {
    ok(champ(r, "url_telechargement", "file_url") === attendue,
       quoi + " : l'adresse est lue (" + champ(r, "url_telechargement", "file_url") + ")");
    ok(champ(r, "version_minimale", "min_version") === "1.20.0",
       quoi + " : la version minimale aussi");
  }

  /* Une chaine vide n'est pas une valeur : sans ce test, un champ present
     mais vide masquerait l'autre ecriture. */
  ok(champ({ url_telechargement: "", file_url: "https://ok" }, "url_telechargement", "file_url")
       === "https://ok",
     "un champ present mais vide laisse la place a l'autre");

  ok(champ({}, "url_telechargement", "file_url") === "",
     "et deux champs absents rendent une chaine vide, jamais « undefined »");
}

console.log("\n=== Le launcher survit a un canal vide, sans mentir ===");
{
  const bloc = corps(main, 'ipcMain.handle("version-check"');

  /* C'est l'etat REEL aujourd'hui : la table est vide, le relais rend
     version: null. Le launcher ne doit ni annoncer une mise a jour, ni
     declarer le joueur en retard. */
  ok(/!r\.version/.test(bloc) && /indisponible: true/.test(bloc),
     "une version absente est traitee comme « indisponible »");
  ok(/aJour: true/.test(bloc),
     "et le joueur n'est pas declare en retard faute d'information");

  /* Une verification qui echoue ne doit jamais empecher de jouer. */
  ok(/catch \(e\)[\s\S]{0,300}indisponible: true/.test(bloc),
     "un relais injoignable ne bloque pas le demarrage");

  const app = fs.readFileSync(ROOT + "/renderer/app.js", "utf8");
  ok(/if \(!v \|\| v\.indisponible\) return;/.test(app),
     "et l'interface ne dit rien quand il n'y a rien a dire");
}

console.log("\n=== On n'a toujours pas de mise a jour automatique, et c'est voulu ===");
{
  /* Suivre une adresse dictee par une reponse reseau donnerait la machine de
     tous les joueurs a quiconque prendrait le controle de cette reponse. Une
     empreinte ne prouve que l'integrite du transfert, jamais l'origine du
     fichier. Tant que l'executable n'est pas signe, on informe. */
  const bloc = corps(main, 'ipcMain.handle("version-check"');
  ok(!/download|telecharg\w*\(|autoUpdater|spawn\(/i.test(bloc),
     "la verification ne telecharge rien");
  ok(/\^https:\\\/\\\//.test(bloc) || /\/\^https:/.test(bloc),
     "et l'adresse transmise a l'interface doit etre en https");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
