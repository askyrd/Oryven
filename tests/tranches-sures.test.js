"use strict";

/* Les tests qui se taisent : une tranche vide, et une absence qui y passe.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ce fichier garde
 * ------------------------------------------------------------------------
 *
 * Les tests de ce depot lisent beaucoup de code source et en decoupent des
 * morceaux pour affirmer quelque chose sur un seul :
 *
 *     const bloc = src.slice(src.indexOf("function publicCfg()"),
 *                            src.indexOf('ipcMain.handle("cfg-get"'));
 *     ok(!bloc.includes("presenceToken"), "...");
 *
 * Ces deux ancres sont des assertions DEGUISEES. Le jour ou l'une est
 * renommee, `indexOf` rend -1 et la tranche devient vide ou longue d'un
 * caractere. Et la suite depend entierement de la FORME de l'assertion :
 *
 *   - une assertion de PRESENCE — `ok(/x/.test(bloc))` — echoue bruyamment.
 *     Tant mieux : on va voir, et on corrige l'ancre.
 *
 *   - une assertion d'ABSENCE — `ok(!/x/.test(bloc))` — PASSE. Le garde
 *     declare alors en place quelque chose qu'il ne lit plus. Il ne tombe
 *     pas : il se tait, et c'est pire.
 *
 * Vingt-trois sites combinaient les deux. Quinze etaient deja proteges sans
 * le savoir — une assertion de presence sur la MEME tranche prouve qu'elle
 * n'est pas vide. Les huit autres ne l'etaient pas, dont celui qui verifie
 * qu'aucun court-circuit de developpement ne precede la verification de
 * licence Microsoft : le garde le plus important de son fichier, et celui
 * qui se taisait le plus facilement.
 *
 * ------------------------------------------------------------------------
 * Ce qu'on exige, et pourquoi pas davantage
 * ------------------------------------------------------------------------
 *
 * Une tranche a DEUX bornes suivie d'une assertion d'absence doit porter,
 * sur la meme variable, soit une assertion de longueur, soit une assertion
 * de presence. L'une ou l'autre suffit : les deux prouvent que la tranche
 * contient quelque chose.
 *
 * On ne touche PAS aux deux cent dix-huit autres tranches a deux bornes du
 * dossier. Celles qui ne portent que des presences se signalent toutes
 * seules, et les reecrire serait du bruit pour rien — c'est la combinaison
 * qui est dangereuse, pas le decoupage.
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DIR = path.join(ROOT, "tests");

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

/** Les virgules de PREMIER niveau : deux bornes ou une seule ? */
function bornes(args) {
  let niveau = 0, virgules = 0;
  for (const c of args) {
    if (c === "(") niveau++;
    else if (c === ")") niveau--;
    else if (c === "," && niveau === 0) virgules++;
  }
  return virgules + 1;
}

const fichiers = fs.readdirSync(DIR)
  .filter((f) => f.endsWith(".test.js"))
  .sort();

console.log("");
console.log("=== Toute tranche suivie d'une ABSENCE prouve qu'elle n'est pas vide ===");

const nus = [];
let examinees = 0;
let gardees = 0;

for (const f of fichiers) {
  const lignes = fs.readFileSync(path.join(DIR, f), "utf8").split("\n");

  for (let i = 0; i < lignes.length; i++) {
    /* La declaration peut s'etaler sur deux lignes — c'est la mise en page
       habituelle quand les deux ancres sont longues. */
    const bloc = (lignes[i] + " " + (lignes[i + 1] || "")).replace(/\s+/g, " ");
    const m = bloc.match(/(?:const|let)\s+(\w+)\s*=\s*[\w.]+\s*\.slice\(([^;]*?)\);/);
    if (!m) continue;

    const nom = m[1];
    if (bornes(m[2]) !== 2) continue;

    /* Une assertion d'absence sur cette tranche, dans ce qui suit ? La
       fenetre est large : un commentaire d'explication s'intercale souvent
       entre la tranche et son assertion, et c'est tant mieux. */
    const suite = lignes.slice(i, i + 16).join("\n");
    const absence = new RegExp(
      "ok\\(\\s*!\\s*(?:/[^/]*/[a-z]*\\.test\\(\\s*" + nom
      + "|" + nom + "\\.includes\\()");
    if (!absence.test(suite)) continue;

    examinees++;

    /* Une longueur, ou une presence sur la MEME tranche. */
    const garde = new RegExp(
      "ok\\([^)]*" + nom + "\\.length\\s*[>!]"
      + "|ok\\(\\s*/[^/]*/[a-z]*\\.test\\(\\s*" + nom
      + "|ok\\(\\s*" + nom + "\\.includes\\(");

    if (garde.test(suite)) gardees++;
    else nus.push(f + ":" + (i + 1) + " (" + nom + ")");
  }
}

ok(examinees > 15,
   examinees + " tranche(s) suivie(s) d'une assertion d'absence");

ok(nus.length === 0,
   nus.length === 0
     ? "les " + gardees + " prouvent toutes qu'elles ne sont pas vides"
     : nus.length + " sans preuve : " + nus.join(", "));

console.log("");
console.log("=== Aucune assertion n'est litteralement vraie sans le dire ===");
{
  /* `ok(true, ...)` est parfois legitime : il consigne un cas ou il n'y a
     RIEN a verifier — aucun build empaquete, une traduction generique qui
     rend la liste d'emplacements sans objet. Ce qui ne va pas, c'est un
     `ok(true)` muet, qui ressemble a une verification.
     *
     * On exige donc que chacun porte un libelle qui EXPLIQUE, c'est-a-dire
     * une phrase et non un mot. */
  const courts = [];
  for (const f of fichiers) {
    fs.readFileSync(path.join(DIR, f), "utf8").split("\n").forEach((l, i) => {
      const m = l.match(/\bok\(\s*(?:true|1)\s*,\s*(.+)$/);
      if (!m) return;
      /* Un libelle qui se prolonge sur la ligne suivante compte comme long :
         on ne mesure que les cas tenant sur une seule ligne. */
      const etiquette = m[1].trim();
      if (etiquette.endsWith("+") || etiquette.length > 28) return;
      courts.push(f + ":" + (i + 1) + "  " + etiquette.slice(0, 40));
    });
  }
  ok(courts.length === 0,
     courts.length === 0
       ? "chaque ok(true) explique pourquoi il n'y a rien a verifier"
       : courts.join(" | "));
}

console.log("");
console.log("--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
