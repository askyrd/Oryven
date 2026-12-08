"use strict";

/* Le decor du menu : un seul fichier, un cout borne, et du mouvement.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier
 * ------------------------------------------------------------------------
 *
 * Le fond du menu etait un degrade de deux couleurs, et le commentaire qui
 * l'accompagnait disait d'attendre « le jour ou le dessin de texture sera
 * confirme en 1.8.9 ». Ce jour etait passe depuis longtemps :
 * `Draw.pastilleCompte`, appele par ce menu meme, dessine le visage du
 * joueur avec `DrawableHelper.drawTexture` et compile depuis des mois.
 *
 * Une limitation perimee coute plus cher qu'une limitation reelle, parce que
 * personne ne la reverifie. Celle-ci a tenu le fond en l'etat pendant tout
 * ce temps.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il mesure
 * ------------------------------------------------------------------------
 *
 * 1. Que le decor n'existe qu'en UN exemplaire. Les neuf viseurs ont diverge
 *    pendant des mois parce que le meme dessin vivait dans deux arbres ; ici
 *    le fichier est le meme octet pour octet, et ce test le refuse autrement.
 *
 * 2. Qu'il ne nomme aucune classe du jeu — c'est la propriete qui REND le
 *    partage possible, et sans elle le point 1 ne tiendrait pas une semaine.
 *
 * 3. Ce qu'il coute. Chaque rectangle est un appel de dessin, et le decor est
 *    recalcule a chaque image. Quatre mods de la 1.21 parcouraient le monde a
 *    chaque image sans que personne ne compte ; on compte, ici, en executant
 *    vraiment le code.
 *
 * 4. Qu'il bouge, et qu'il bouge SEUL — meme instant, meme image. Un decor
 *    qui se recompose a chaque image se ferait remarquer pour la mauvaise
 *    raison.
 *
 * 5. Que `delta` ne traverse plus les deux menus sans etre lu.
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const ARBRES = {
  "1.8.9": "mods-source",
  "1.21.11": "mods-source-1.21",
};
const SCREEN = "src/main/java/fr/evergreen/mods/screen";

const lire = (arbre, fichier) =>
  fs.readFileSync(path.join(ROOT, ARBRES[arbre], SCREEN, fichier), "utf8");

/* ====================================================================== */
console.log("\n=== Le decor n'existe qu'en un exemplaire ===");
{
  for (const fichier of ["FondEverGreen.java", "Peintre.java"]) {
    const a = fs.readFileSync(path.join(ROOT, ARBRES["1.8.9"], SCREEN, fichier));
    const b = fs.readFileSync(path.join(ROOT, ARBRES["1.21.11"], SCREEN, fichier));

    /* Une egalite ne vaut que si les deux cotes existent vraiment : deux
       fichiers vides seraient parfaitement identiques. */
    ok(a.length > 400 && b.length > 400,
       fichier + " : les deux copies ont ete lues (" + a.length + " et "
       + b.length + " octets)");
    ok(a.equals(b),
       a.equals(b) ? fichier + " : identique dans les deux arbres"
                   : fichier + " : LES DEUX ARBRES ONT DIVERGE — recopie-le, "
                     + "ou explique ici pourquoi ils different");
  }
}

/* ====================================================================== */
console.log("\n=== Et il ne peut pas se lier a une version du jeu ===");
{
  /* C'est cette propriete qui rend le partage tenable. Qu'un seul import du
     jeu entre ici, et le fichier cesse de compiler dans l'autre arbre — on
     en ferait deux copies, et la divergence recommencerait. */
  const src = lire("1.8.9", "FondEverGreen.java");
  ok(src.length > 2000, "FondEverGreen a bien ete lu (" + src.length + " caracteres)");

  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  ok(code.length > 1500, "et son code hors commentaires n'est pas vide ("
     + code.length + " caracteres)");

  const fautifs = (code.match(/net\.minecraft|com\.mojang|DrawContext|MinecraftClient/g) || []);
  ok(fautifs.length === 0,
     fautifs.length ? "FondEverGreen nomme le jeu : " + fautifs.join(", ")
                    : "aucune classe du jeu n'y est nommee");

  const peintre = lire("1.8.9", "Peintre.java")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  ok(/interface Peintre/.test(peintre) && !/net\.minecraft|com\.mojang/.test(peintre),
     "Peintre non plus");
}

/* ====================================================================== */
console.log("\n=== Les deux menus s'en servent ===");
{
  for (const arbre of Object.keys(ARBRES)) {
    const src = lire(arbre, "EverGreenScreen.java");
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    ok(code.length > 3000, arbre + " : le menu a bien ete lu (" + code.length + " car.)");
    /* Depuis le 08/12/2026, le menu pose la video de fond (FondMenu), qui
       retombe sur ce decor quand la video manque. */
    ok(/FondMenu\.dessiner\(/.test(code)
       && /FondEverGreen\.peindre\(/.test(lire(arbre, "FondMenu.java")),
       arbre + " : le menu peint le decor partage (via FondMenu)");
  }
}

/* ====================================================================== */
console.log("\n=== delta ne traverse plus les menus sans etre lu ===");
{
  /* Le defaut : `render(.., float delta)` le passait a `dessiner(.., float
     delta)`, qui ne le lisait jamais. Un parametre qu'on fait suivre sans
     l'employer laisse croire que quelque chose s'anime la.

     La signature de `render` est imposee par le jeu et ne bouge pas ; c'est
     `dessiner` — la methode du projet — qui ne doit plus le recevoir. */
  for (const arbre of Object.keys(ARBRES)) {
    const code = lire(arbre, "EverGreenScreen.java")
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

    const sig = /private void dessiner\(([^)]*)\)/.exec(code);
    ok(sig !== null, arbre + " : la methode dessiner a ete trouvee");
    if (sig) {
      ok(!/float/.test(sig[1]),
         !/float/.test(sig[1])
           ? arbre + " : dessiner(" + sig[1].replace(/\s+/g, " ").trim() + ")"
           : arbre + " : dessiner recoit encore un float que personne ne lit");
    }
  }
}

/* ====================================================================== */
console.log("\n=== Ce qu'il coute, et ce qu'il fait — mesure en executant ===");
{
  const apercu = require(path.join(ROOT, "tools/apercu-fond.js"));

  if (!apercu.estDisponible()) {
    /* Pas de silence : on dit ce qui n'a PAS ete mesure. Les assertions
       ci-dessus ont tourne, celles-ci non, et confondre les deux serait
       exactement le faux vert qu'on traque ailleurs. */
    console.log("  -----  javac/java absents : le cout et l'animation n'ont PAS ete");
    console.log("         mesures. Installe un JDK et relance ce test pour de vrai.");
  } else {
    const TAILLES = [[320, 240], [854, 480], [1280, 720], [1920, 1080], [2560, 1440]];
    let maxi = 0, plafond = 0;

    for (const [largeur, hauteur] of TAILLES) {
      const r = apercu.rendre({ largeur, hauteur, temps: 0 });
      plafond = r.plafond;
      if (r.rects > maxi) maxi = r.rects;
      ok(r.rects <= r.plafond,
         largeur + "x" + hauteur + " : " + r.rects + " rectangles (plafond "
         + r.plafond + ")");
    }

    /* Un plafond trop large ne garde rien. Celui-ci doit rester proche de ce
       que le decor coute reellement, sinon il pourrait doubler sans que le
       test bronche — un garde qui ne peut pas rougir n'est pas un garde. */
    ok(maxi >= plafond * 0.6,
       "le plafond colle a la mesure : " + maxi + " / " + plafond
       + " (" + Math.round(maxi / plafond * 100) + " %)");

    /* Le cout ne doit pas suivre la resolution : c'est pour cela que les pas
       du decor sont proportionnels a la largeur. Avant, 854x480 coutait 398
       rectangles et 2560x1440 en coutait 942, pour montrer la meme chose. */
    const petit = apercu.rendre({ largeur: 854, hauteur: 480, temps: 0 }).rects;
    const grand = apercu.rendre({ largeur: 2560, hauteur: 1440, temps: 0 }).rects;
    ok(grand < petit * 1.6,
       "huit fois plus de pixels ne coutent pas huit fois plus cher : "
       + petit + " puis " + grand);

    /* Deterministe : deux fois le meme instant, la meme image. */
    const a = apercu.rendre({ largeur: 1280, hauteur: 720, temps: 3000 });
    const b = apercu.rendre({ largeur: 1280, hauteur: 720, temps: 3000 });
    ok(a.empreinte === b.empreinte,
       a.empreinte === b.empreinte
         ? "au meme instant, le decor est exactement le meme"
         : "le decor se recompose d'une image a l'autre : " + a.empreinte
           + " puis " + b.empreinte);

    /* Et il bouge : nuages et etoiles suivent l'horloge murale. Sans cette
       mesure, « le decor s'anime » ne serait qu'une phrase de commentaire. */
    const t0 = apercu.rendre({ largeur: 1280, hauteur: 720, temps: 0 });
    const t1 = apercu.rendre({ largeur: 1280, hauteur: 720, temps: 5200 });
    ok(t0.empreinte !== t1.empreinte,
       t0.empreinte !== t1.empreinte
         ? "et il bouge entre deux instants (" + t0.empreinte.slice(0, 8)
           + " puis " + t1.empreinte.slice(0, 8) + ")"
         : "le decor est fige : rien ne distingue t=0 de t=5200");
  }
}

console.log(fails === 0 ? "\nfond-menu : tout est vert." : "\n" + fails + " echec(s)");
process.exit(fails ? 1 : 0);
