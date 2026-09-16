"use strict";

/* Le plein ecran, et le fichier qu'on ne doit pas abimer pour l'obtenir.
 *
 * ------------------------------------------------------------------------
 * Le defaut
 * ------------------------------------------------------------------------
 *
 * La case « Lancer en plein ecran » existait. La valeur etait validee,
 * rangee dans le profil, affichee — et elle n'allait NULLE PART. La 1.8.9
 * n'a pas d'argument de ligne de commande pour cela : le seul canal est
 * `options.txt`, et personne ne l'ecrivait.
 *
 * Un reglage qu'on peut poser et que personne ne lit est pire qu'un reglage
 * absent : il donne l'illusion d'avoir agi.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier protege
 * ------------------------------------------------------------------------
 *
 * `options.txt` porte les touches, le volume, la distance d'affichage, la
 * langue — des centaines de reglages que le joueur a mis du temps a poser.
 * On y remplace UNE ligne. Tout le reste doit ressortir octet pour octet.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const O = require(ROOT + "/core/OptionsJeu");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const dossier = (contenu) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "eg-opt-"));
  if (contenu !== undefined) fs.writeFileSync(path.join(d, "options.txt"), contenu);
  return d;
};
const lire = (d) => fs.readFileSync(path.join(d, "options.txt"), "utf8");

console.log("\n=== La ligne est posee, et elle seule ===");
{
  const avant = "version:184\nfullscreen:false\ngamma:1.0\nlang:fr_FR\n";
  const d = dossier(avant);

  const r = O.poserPleinEcran(d, true);
  ok(r.ok && r.change === true, "le fichier est modifie");
  ok(lire(d) === "version:184\nfullscreen:true\ngamma:1.0\nlang:fr_FR\n",
     "une seule ligne a change : " + JSON.stringify(lire(d)));
}

console.log("\n=== Trois lancements ne laissent pas trois lignes blanches ===");
{
  /* Le decoupage d'un fichier terminé par un saut de ligne rend un dernier
     element vide. Le garder ajoutait une ligne blanche A CHAQUE passage —
     defaut trouve en essayant, pas en relisant. */
  const d = dossier("version:184\r\nfullscreen:false\r\ngamma:1.0\r\n");

  for (let i = 0; i < 3; i++) O.poserPleinEcran(d, i % 2 === 0);

  ok(lire(d) === "version:184\r\nfullscreen:true\r\ngamma:1.0\r\n",
     "le fichier est identique a lui-meme : " + JSON.stringify(lire(d)));
}

console.log("\n=== Les fins de ligne d'origine sont gardees ===");
{
  /* Un fichier en CRLF reecrit en LF se voit dans n'importe quel outil de
     comparaison, et donne l'impression qu'on a touche a tout. */
  const d = dossier("version:184\r\ngamma:1.0\r\n");
  O.poserPleinEcran(d, true);

  ok(!/[^\r]\n/.test(lire(d)),
     "aucun saut de ligne solitaire : " + JSON.stringify(lire(d)));

  const d2 = dossier("version:184\ngamma:1.0\n");
  O.poserPleinEcran(d2, true);
  ok(!lire(d2).includes("\r"), "et un fichier en LF le reste");
}

console.log("\n=== Ligne absente : ajoutee a la fin ===");
{
  const d = dossier("version:184\ngamma:1.0");   // sans saut final
  const r = O.poserPleinEcran(d, true);

  ok(r.ok && r.change === true, "le fichier est complete");
  ok(lire(d) === "version:184\ngamma:1.0\nfullscreen:true\n",
     "la ligne est ajoutee proprement : " + JSON.stringify(lire(d)));
}

console.log("\n=== Fichier absent : on ne devine pas le reste ===");
{
  /* Premier lancement. On ecrit CETTE ligne et rien d'autre : le jeu
     completera avec ses valeurs par defaut, ce qu'il fait de toute facon. */
  const d = dossier();
  const r = O.poserPleinEcran(d, true);

  ok(r.ok && r.cree === true, "le fichier est cree");
  ok(lire(d) === "fullscreen:true\n",
     "avec la seule ligne qu'on connait : " + JSON.stringify(lire(d)));
}

console.log("\n=== Rien ne se fait sans raison ===");
{
  const d = dossier("fullscreen:true\ngamma:1.0\n");
  const avant = fs.statSync(path.join(d, "options.txt")).mtimeMs;

  const r = O.poserPleinEcran(d, true);
  ok(r.ok && r.change === false,
     "une valeur deja bonne ne declenche pas d'ecriture");
  ok(fs.statSync(path.join(d, "options.txt")).mtimeMs === avant,
     "et le fichier n'est pas touche du tout");
}

console.log("\n=== Ce qui n'est pas un options.txt n'est pas modifie ===");
{
  const d = dossier("x".repeat(O.TAILLE_MAX + 10));
  const avant = lire(d);

  const r = O.poserPleinEcran(d, true);
  ok(r.ok === false && /volumineux/.test(r.error || ""),
     "un fichier demesure est refuse : " + (r.error || ""));
  ok(lire(d) === avant, "et laisse intact");

  ok(O.poserPleinEcran("", true).ok === false,
     "un dossier vide est refuse plutot que d'ecrire a la racine");
}

console.log("\n=== Le lancement l'appelle vraiment ===");
{
  /* Le cablage : c'est precisement ce qui manquait. Le module peut etre
     parfait, s'il n'est appele de nulle part le reglage reste decoratif. */
  const main = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
  const bloc = main.slice(main.indexOf("async function lancerPartie"));

  ok(/OptionsJeu\.poserPleinEcran\(gameDir, reglages\.pleinEcran === true\)/
     .test(bloc.slice(0, 20000)),
     "lancerPartie pose le plein ecran depuis le profil");
  ok(/Plein ecran non applique/.test(bloc.slice(0, 20000)),
     "et un echec est journalise — un options.txt en lecture seule est une "
     + "cause qu'on ne devine pas");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
