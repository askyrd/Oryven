"use strict";

/* Les API du navigateur qu'Electron n'a pas.
 *
 * ------------------------------------------------------------------------
 * Le defaut
 * ------------------------------------------------------------------------
 *
 * `window.prompt()` n'existe pas dans Electron. Ce n'est pas un oubli de
 * cette application : Electron a choisi de ne jamais l'implementer, et
 * l'appel leve « prompt() is and will not be supported ».
 *
 * La consequence etait totale et invisible. Le gestionnaire de clic mourait
 * sur l'exception, donc le bouton ne faisait RIEN — aucun message, aucune
 * erreur a l'ecran. « Nouveau » et « Renommer », dans les reglages de
 * version, etaient inertes. Et « Supprimer » l'etait aussi, par ricochet :
 * il ne s'active qu'a partir de deux profils, et le seul chemin vers un
 * second profil passait par le bouton casse. Un seul defaut, trois boutons
 * morts, sur toutes les versions.
 *
 * ------------------------------------------------------------------------
 * Pourquoi aucun test ne pouvait le voir
 * ------------------------------------------------------------------------
 *
 * Sous JSDOM comme dans un navigateur, `prompt` EXISTE. Les tests d'interface
 * de ce depot montent le vrai index.html et le vrai app.js — et passaient,
 * parce que l'environnement de test n'est pas l'environnement de production.
 * C'est le RUNTIME qui differe, pas le code.
 *
 * Un test de comportement ne peut donc rien ici. Celui-ci lit le source et
 * refuse l'appel, ce qui est la seule chose qui marche quand le defaut est
 * « cette fonction n'existe pas la ou le code tourne vraiment ».
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

/* Fichiers qui tournent DANS Electron : le renderer et le preload. main.js
   est exclu — il est dans Node, ou `prompt` n'existe pas davantage mais ou
   personne ne songerait a l'appeler. */
const SOUS_ELECTRON = ["renderer/app.js", "renderer/locker-bridge.js", "preload.js"];

/* Retire commentaires et chaines : un « prompt( » cite dans une explication
   ne doit pas faire echouer le test, et c'est exactement le genre de faux
   positif qui fait desactiver une garde. */
function codeSeul(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*\/\/.*$/gm, " ")
    .replace(/"(?:[^"\\\n]|\\.)*"/g, '""')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, "''")
    .replace(/`(?:[^`\\]|\\.)*`/g, "``");
}

console.log("\n=== prompt() n'est appele nulle part ===");
{
  const coupables = [];
  for (const f of SOUS_ELECTRON) {
    let src;
    try { src = codeSeul(lire(f)); } catch { continue; }
    const lignes = src.split(/\r?\n/);
    for (let i = 0; i < lignes.length; i++) {
      /* `window.prompt(` comme `prompt(` tout court. On exclut ce qui est
         precede d'un point autre que `window.` — `demanderTexte.prompt(`
         serait une methode a nous, pas l'API du navigateur. */
      if (/(?:^|[^.\w])(?:window\s*\.\s*)?prompt\s*\(/.test(lignes[i])) {
        coupables.push(f + ":" + (i + 1) + "  " + lignes[i].trim().slice(0, 70));
      }
    }
  }
  for (const c of coupables) console.log("      " + c);
  ok(coupables.length === 0,
     coupables.length ? coupables.length + " appel(s) a prompt() — Electron ne "
                        + "l'implemente pas, le bouton sera inerte sans aucun message"
                      : "aucun appel a prompt() dans ce qui tourne sous Electron");
}

console.log("\n=== Le remplacement existe et est cable ===");
{
  const app = lire("renderer/app.js");
  const html = lire("renderer/index.html");

  ok(/function demanderTexte\s*\(/.test(app), "demanderTexte() est definie");
  ok(/function demanderConfirmation\s*\(/.test(app), "demanderConfirmation() est definie");

  /* Une fonction definie mais jamais appelee laisserait les boutons morts
     tout pareil : c'est le cablage qui compte, pas la definition. */
  for (const bouton of ["vsProfNouveau", "vsProfRenommer", "vsProfSuppr"]) {
    ok(new RegExp("\\$\\(\"" + bouton + "\"\\)\\s*\\.addEventListener").test(app),
       bouton + " a bien un ecouteur");
  }

  /* Le corps de chaque ecouteur, delimite par ses accolades.
   *
   * La version precedente decoupait une fenetre de taille FIXE autour des
   * trois boutons. Elle a passe tant que le fichier avait la bonne longueur,
   * puis a echoue en signalant un appel parfaitement present : le code
   * ajoute au-dessus avait decale la fenetre de quelques caracteres, et
   * l'appel recherche tombait a cheval sur sa fin — coupe en deux.
   *
   * Un test qui depend de la longueur du fichier qu'il examine finit
   * toujours par mentir. On suit donc les accolades. */
  function corpsEcouteur(id) {
    const i = app.indexOf('$("' + id + '").addEventListener');
    if (i < 0) return "";
    let p = app.indexOf("{", i);
    if (p < 0) return "";
    let n = 0, j = p;
    do {
      if (app[j] === "{") n++;
      else if (app[j] === "}") n--;
      j++;
    } while (n > 0 && j < app.length);
    return app.slice(p, j);
  }

  ok(/await demanderTexte\(/.test(corpsEcouteur("vsProfNouveau")),
     "« Nouveau » passe par demanderTexte()");
  ok(/await demanderTexte\(/.test(corpsEcouteur("vsProfRenommer")),
     "« Renommer » aussi");
  ok(/await demanderConfirmation\(/.test(corpsEcouteur("vsProfSuppr")),
     "et « Supprimer » par demanderConfirmation()");

  /* Le balisage que ces fonctions adressent doit exister, sinon $() rend
     null et la premiere methode appelee dessus tue tout le script. */
  for (const id of ["askModal", "askTitre", "askLead", "askInput", "askOui", "askNon"]) {
    ok(new RegExp('id="' + id + '"').test(html), "#" + id + " existe dans le balisage");
  }
}

console.log("\n=== confirm() et alert() ne figent plus le rendu ===");
{
  /* Ils FONCTIONNENT dans Electron, contrairement a prompt — mais la boite
     native fige le processus de rendu tant qu'elle est ouverte. Ce n'est pas
     une panne, c'est une raideur ; on la refuse quand meme puisque le
     remplacement existe desormais. */
  const app = codeSeul(lire("renderer/app.js"));
  const restants = [];
  const lignes = app.split(/\r?\n/);
  for (let i = 0; i < lignes.length; i++) {
    if (/(?:^|[^.\w])(?:window\s*\.\s*)?(?:confirm|alert)\s*\(/.test(lignes[i])) {
      restants.push("app.js:" + (i + 1) + "  " + lignes[i].trim().slice(0, 60));
    }
  }
  for (const r of restants) console.log("      " + r);
  ok(restants.length === 0,
     restants.length ? restants.length + " appel(s) natif(s) bloquant(s) restant(s)"
                     : "aucune boite native bloquante dans le renderer");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
