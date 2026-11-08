"use strict";

/* Ce que l'interface lit sur une reponse IPC, contre ce que le gestionnaire
 * rend vraiment.
 *
 * ------------------------------------------------------------------------
 * Le trou que ce fichier ferme
 * ------------------------------------------------------------------------
 *
 * `tests/chaines-ipc.test.js` verifie beaucoup : que chaque invocation du
 * pont a son gestionnaire, que chaque envoi a son ecoute, que chaque `eg.X`
 * appele est expose, qu'un canal faillible n'est pas invoque sans lire sa
 * reponse.
 *
 * Il ne verifie jamais la FORME de cette reponse. Le renderer ecrit
 * `const r = await eg.quelqueChose(); if (r.message) ...` et rien au monde
 * ne dit que le gestionnaire produit un `message`. Les deux cotes vivent
 * dans deux fichiers, deux processus, et la valeur traverse un pont qui ne
 * connait aucun type.
 *
 * C'est le defaut de `tests/champs-fantomes.test.js` — `r.coins` lu sur une
 * fonction qui rend `balance` — mais a l'endroit ou il se cache le mieux.
 * Dans un meme fichier, on finit par voir les deux lignes ensemble. De part
 * et d'autre d'un pont, jamais.
 *
 * ------------------------------------------------------------------------
 * Comment les deux lectures sont appariees
 * ------------------------------------------------------------------------
 *
 * Il faut deux choses de main.js qui ne viennent pas de la meme lecture :
 *
 *   le NOM du canal         — une chaine, que codeSeul() vide ;
 *   la STRUCTURE du corps   — des accolades a apparier, et codeSeul() est la
 *                             seule lecture dont elles s'equilibrent sur
 *                             tout le code livre.
 *
 * Comparer des index issus de deux lectures differentes ne marche pas : les
 * longueurs diffèrent. La premiere tentative l'a fait, est retombee sur le
 * corps d'un autre gestionnaire, et n'a vu que six canaux sur soixante-et-un
 * — sans rien signaler.
 *
 * On apparie donc par RANG, et la premiere section prouve que c'est
 * legitime : les deux lectures voient le meme NOMBRE de `ipcMain.handle(`,
 * aux memes NUMEROS DE LIGNE.
 */

const fs = require("fs");
const path = require("path");
const { codeSeul, sansCommentaires } = require("./helpers/code-seul");
const { bloc, parens, expression, analyser, indexer, desequilibres,
        champsLus } = require("./helpers/formes-de-retour");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const lire = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const { resoudre, sources } = indexer(ROOT);

const mainBrut = lire("main.js");
const mainCode = codeSeul(mainBrut);      // structure : accolades equilibrees
const mainNoms = sansCommentaires(mainBrut); // chaines : noms de canaux

const lignesDe = (s) => [...s.matchAll(/ipcMain\.handle\(/g)]
  .map((m) => s.slice(0, m.index).split("\n").length);

/* ====================================================================== */
console.log("\n=== Les deux lectures de main.js voient les memes gestionnaires ===");
{
  const la = lignesDe(mainCode), ln = lignesDe(mainNoms);

  ok(la.length >= 50, la.length + " gestionnaires IPC dans main.js");
  ok(la.length === ln.length,
     la.length === ln.length
       ? "les deux lectures en comptent autant"
       : "codeSeul en voit " + la.length + ", sansCommentaires " + ln.length
         + " — l'appariement par rang n'est plus legitime");
  ok(la.join() === ln.join(),
     la.join() === ln.join()
       ? "et aux memes numeros de ligne : l'appariement par rang est sain"
       : "les rangs ne tombent pas aux memes lignes — appariement invalide");

  /* L'equilibre des accolades, sans quoi tout decoupage de corps est faux
     et le releve se vide en silence. */
  const tordus = desequilibres(sources);
  ok(tordus.length === 0,
     tordus.length === 0
       ? "accolades equilibrees dans les " + sources.size + " fichiers lus"
       : "decoupage desynchronise sur : " + tordus.join(", "));
}

/* --- preload : methode du pont -> canal --- */
const canalDe = new Map();
for (const m of sansCommentaires(lire("preload.js")).matchAll(
    /([A-Za-z_$][\w$]*)\s*:\s*\([^)]*\)\s*=>\s*ipcRenderer\.invoke\(\s*"([^"]+)"/g)) {
  canalDe.set(m[1], m[2]);
}

/* --- main : canal -> forme de la reponse --- */
const noms = [...mainNoms.matchAll(/ipcMain\.handle\(\s*"([^"]+)"/g)].map((m) => m[1]);
const corpsDe = [...mainCode.matchAll(/ipcMain\.handle\(/g)].map((m) => {
  const arg = parens(mainCode, m.index + m[0].length - 1);
  if (arg === null) return null;

  const fleche = arg.indexOf("=>");
  if (fleche < 0) {
    /* `ipcMain.handle("x", maFonction)` : un relais vers une fonction
       nommee, que l'index sait resoudre. */
    const ref = /,\s*([A-Za-z_$][\w$]*)\s*$/.exec(arg);
    return ref ? { champs: new Set(), relais: [{ nom: ref[1] }], inconnu: false } : null;
  }

  const apres = arg.slice(fleche + 2).replace(/^\s*/, "");
  if (apres.startsWith("{")) {
    const corps = bloc(apres, 0);
    return corps ? analyser(corps) : null;
  }
  /* Corps d'expression — `() => shop.meta()` : la valeur rendue EST
     l'expression. Chercher une accolade apres la virgule tombait ici sur
     celle d'un AUTRE gestionnaire. */
  return expression(apres);
});

const formeDuCanal = new Map();
const opaques = [];
for (let i = 0; i < noms.length; i++) {
  const champs = resoudre(corpsDe[i]);
  if (champs) formeDuCanal.set(noms[i], champs);
  else opaques.push(noms[i]);
}

/* --- renderer : const r = await eg.methode(...) puis r.champ --- */
const app = codeSeul(lire("renderer/app.js"));
const lignesApp = app.split("\n");
const lectures = [];
const fantomes = [];
for (const m of app.matchAll(
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*await\s+eg\.([A-Za-z_$][\w$]*)\s*\(/g)) {
  const [, v, methode] = m;
  const canal = canalDe.get(methode);
  const champs = canal ? formeDuCanal.get(canal) : null;
  if (!champs) continue;

  const { ligne, champs: lus } = champsLus(app, lignesApp, m.index, v, 30);
  for (const champ of lus) {
    lectures.push({ methode, canal, champ });
    if (!champs.has(champ)) {
      fantomes.push({ ligne, lu: v + "." + champ, methode, canal,
                      rend: [...champs].sort().join(", ") });
    }
  }
}

/* ====================================================================== */
console.log("\n=== Le pont est lu de bout en bout ===");
{
  ok(canalDe.size >= 50, canalDe.size + " methodes du pont associees a un canal");
  ok(formeDuCanal.size >= 20,
     formeDuCanal.size + " canaux de forme entierement connue, "
     + opaques.length + " ecartes faute de forme sure");

  /* Sans cette ligne, « aucun champ fantome » pourrait vouloir dire
     « aucune lecture examinee » — et c'est precisement ce qu'a dit la
     premiere tentative de ce releve. */
  ok(lectures.length >= 40,
     lectures.length + " lectures de champ sur une reponse IPC examinees");
}

/* ====================================================================== */
console.log("\n=== Aucun champ lu sur une reponse IPC n'est absent de ce que le gestionnaire rend ===");
{
  const vus = new Set();
  const uniques = fantomes.filter((t) => {
    const k = t.ligne + t.lu;
    if (vus.has(k)) return false;
    vus.add(k); return true;
  });

  ok(uniques.length === 0,
     uniques.length === 0
       ? "les " + lectures.length + " lectures portent toutes sur un champ rendu"
       : uniques.map((t) => "renderer/app.js:~" + t.ligne + " lit " + t.lu
           + " (eg." + t.methode + " -> « " + t.canal + " »), or le gestionnaire"
           + " ne rend que : " + t.rend).join(" | "));
}

console.log(fails === 0 ? "\nformes-ipc : tout est vert."
                        : "\n" + fails + " echec(s)");
process.exit(fails ? 1 : 0);
