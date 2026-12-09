"use strict";

/* Un cosmetique change doit se VOIR, sans relancer la partie.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ce fichier garde
 * ------------------------------------------------------------------------
 *
 * La boutique en jeu existe pour une raison que son propre commentaire
 * enonce : « Acheter et equiper sans quitter la partie. C'etait la demande. »
 * Elle marchait a moitie, et les deux moities manquantes etaient muettes.
 *
 *   1. Cote LAUNCHER : `equipped.json`, les trois `active.png` et
 *      `catalogue.json` n'etaient ecrits qu'UNE fois, juste avant le
 *      lancement. Ensuite le launcher tenait sa sauvegarde a jour et
 *      laissait ces fichiers tels quels. Le jeu lisait donc des fichiers que
 *      plus personne ne mettait a jour.
 *
 *   2. Cote JEU : meme changes, ils n'auraient rien produit. L'etat equipe
 *      est lu une fois au demarrage, et chaque texture se memorise au
 *      premier acces. Cinq `invalidate()` existaient pour cela — et aucun
 *      n'etait appele de nulle part. En 1.21 c'etait pire : les textures du
 *      chapeau et des ailes etaient dans des champs prives, sans aucun moyen
 *      de les oublier.
 *
 * Resultat : l'ecran affichait « Cape equipee », le launcher avait
 * correctement enregistre, et le personnage portait l'ancienne jusqu'au
 * prochain lancement. Une confirmation exacte pour un resultat invisible.
 *
 * Ce fichier verifie les DEUX moities, parce que corriger une seule ne
 * change rien a ce que le joueur voit.
 */

const fs = require("fs");
const path = require("path");
const { codeSeul, sansCommentaires } = require("./helpers/code-seul");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

/**
 * Les caches de l'arbre, deduits du code plutot que recopies.
 *
 * Un cache que le launcher peut perimer se reconnait a sa methode d'oubli :
 * une `invalidate()` ou une `load()` statique publique, sans argument. Le
 * `synchronized` de CosmeticLibrary fait partie du motif — l'oublier aurait
 * rendu la derivation incomplete, c'est-a-dire pire qu'absente, puisqu'elle
 * aurait eu l'air de tout couvrir.
 */
function cachesDeLArbre(dir) {
  const base = path.join(ROOT, dir, "src/main/java/fr/evergreen/mods");
  const out = [];

  /* Un dossier deplace rendrait la derivation muette, et une liste vide
     passe toutes les assertions de reprise. On rend [] plutot que de lever :
     l assertion de taille rougit alors proprement, avec le chemin. */
  if (!fs.existsSync(base)) return out;

  const parcourir = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { parcourir(p); continue; }
      if (!e.name.endsWith(".java")) continue;

      const src = fs.readFileSync(p, "utf8");
      const classe = e.name.replace(/\.java$/, "");
      for (const m of ["invalidate", "load"]) {
        const motif = new RegExp(
          "public\\s+static\\s+(?:synchronized\\s+)?void\\s+" + m + "\\s*\\(\\s*\\)");
        if (motif.test(src)) out.push(classe + "." + m);
      }
    }
  };

  parcourir(base);
  return out.sort();
}

const ARBRES = [
  {
    nom: "1.8.9",
    dir: "mods-source",
    base: "cosmeticDir()",
  },
  {
    nom: "1.21",
    dir: "mods-source-1.21",
    base: "baseDir()",
  },
];

console.log("");
console.log("=== Cote JEU : un seul endroit connait la liste des caches ===");

for (const a of ARBRES) {
  const f = a.dir + "/src/main/java/fr/evergreen/mods/Cosmetiques.java";

  if (!fs.existsSync(path.join(ROOT, f))) {
    ok(false, a.nom + " : la classe Cosmetiques manque");
    continue;
  }
  const src = codeSeul(lire(f));

  /* Chaque cache que le launcher peut perimer DOIT etre repris ici.
   *
   * C'est le point de ce fichier. La liste etait implicite, eparpillee dans
   * cinq classes, et c'est ainsi qu'un cosmetique se retrouve a moitie
   * rafraichi — la cape change, le chapeau reste.
   *
   * ----------------------------------------------------------------
   * Pourquoi la liste est DERIVEE, et plus ecrite ici
   * ----------------------------------------------------------------
   *
   * Ce test portait la liste a la main. Une liste tenue a la main ne peut
   * reclamer que ce qu'on y a deja mis : elle ne signale jamais un oubli,
   * elle le recopie.
   *
   * C'est exactement ce qui est arrive. Le compagnon est arrive dans le
   * jeu, `CompagnonRenderer.invalidate()` a ete ecrite — et ni
   * `Cosmetiques.rafraichir()` ni cette liste n'ont recu leur ligne. Le
   * joueur qui changeait de compagnon depuis le launcher en cours de
   * partie voyait la cape, le chapeau et les ailes suivre, et le
   * compagnon garder son ancienne forme. Un compagnon tout neuf restait
   * meme invisible, parce que la liste des styles ABSENTS survivait elle
   * aussi.
   *
   * La liste vient donc de l'arbre : toute classe qui expose une
   * `invalidate()` ou une `load()` statique publique est un cache que le
   * launcher peut perimer, et doit etre reprise. Celui qui ajoutera le
   * prochain cosmetique n'a plus rien a penser — le test rougira. */
  const caches = cachesDeLArbre(a.dir);

  /* Une derivation qui ne trouve rien passerait toutes les assertions
     suivantes en silence : c'est le faux vert qu'on traque. */
  ok(caches.length >= 5,
     caches.length >= 5
       ? a.nom + " : " + caches.length + " cache(s) trouve(s) dans l'arbre — "
         + caches.join(", ")
       : a.nom + " : la derivation n a trouve que " + caches.length
         + " cache(s) — le dossier a-t-il bouge ? " + a.dir);

  for (const nom of caches) {
    const [classe, methode] = nom.split(".");
    const motif = new RegExp(classe + "\\s*(::|\\.)\\s*" + methode);
    ok(motif.test(src), a.nom + " : " + nom + "() est reprise");
  }

  /* La date du fichier, pas un signal : le joueur peut equiper DANS LE
     LAUNCHER pendant que la partie tourne, et aucun signal cote jeu ne
     saurait l'annoncer. C'est meme le chemin normal, puisque l'ecran en jeu
     renvoie a la boutique du launcher pour voir les dessins. */
  ok(/getLastModifiedTime/.test(src) && /equipped\.json/.test(lire(f)),
     a.nom + " : le changement est vu a la date de equipped.json");
  ok(new RegExp(a.base.replace("()", "\\(\\)")).test(src),
     a.nom + " : le dossier vient de CosmeticState, pas d'un chemin recopie");

  /* Au plus un examen par seconde. Un `stat` par image serait soixante
     lectures de fichier par seconde pour un fichier qui change une fois par
     partie. */
  ok(/PERIODE_MS/.test(src) && /prochainExamen/.test(src),
     a.nom + " : l'examen est espace dans le temps");

  /* Le PREMIER passage ne doit rien rafraichir : le mod vient de charger son
     etat, et tout refaire detruirait des textures qu'on va relire aussitot. */
  ok(/premiere/.test(src),
     a.nom + " : le premier passage ne rafraichit rien");

  /* Chaque cache sous sa propre protection : une texture qui refuse de se
     detruire ne doit pas empecher les quatre autres d'etre relues. */
  ok(/catch \(Throwable/.test(src),
     a.nom + " : un cache recalcitrant n'empeche pas les autres");

  /* Et c'est le BATTEMENT qui appelle, pas le rendu : detruire une texture
     pendant que le rendu la parcourt est un plantage differe. */
  const hud = codeSeul(lire(a.dir + "/src/main/java/fr/evergreen/mods/HudRenderer.java"));
  const tick = hud.slice(hud.indexOf("tickHud"));
  const rendu = hud.slice(hud.indexOf("renderHud"), hud.indexOf("tickHud"));

  /* La tranche n'est pas vide, et il faut le dire AVANT de s'en servir.
   *
   * `renderHud` precede `tickHud` dans ce fichier aujourd'hui. Le jour ou
   * l'ordre s'inverse — ou l'un des deux est renomme — la tranche devient
   * vide, et l'assertion d'ABSENCE ci-dessous passe sans rien lire : elle
   * declarerait le rendu propre en ne regardant plus rien. Une assertion de
   * presence echouerait bruyamment ; une absence, non. */
  ok(rendu.length > 0, a.nom + " : la zone de rendu est bien delimitee");

  ok(/Cosmetiques\.verifier\(\)/.test(tick),
     a.nom + " : appele depuis tickHud");
  ok(!/Cosmetiques\.verifier\(\)/.test(rendu),
     a.nom + " : et jamais depuis le rendu");
}

console.log("");
console.log("=== Cote LAUNCHER : tout chemin qui change l'equipement reecrit ===");
{
  /* `sansCommentaires` et non `codeSeul` : les assertions ci-dessous citent
     le MOTIF passe en second argument — « equipement en jeu » — qui est un
     litteral de chaine, et que codeSeul efface. La prose est tout de meme
     coupee, pour qu'un commentaire ne puisse pas satisfaire le test. */
  const brut = lire("main.js");
  const src = sansCommentaires(brut);

  /* Les quatre chemins. On les cherche par leur APPEL, et on exige que
     chacun soit enveloppe : c'est la forme qu'un cinquieme chemin devra
     prendre, et ce test le lui reclamera. */
  const chemins = [
    /* noterAchat() rend son argument tel quel : elle ajoute la
       notification d'achat, sans changer ce qui est reecrit. */
    ["boutique du launcher", /apresChangementCosmetique\(\s*(?:noterAchat\(\s*)?r\s*\)?\s*,/],
    ["equipement (interface)", /apresChangementCosmetique\(cosmetics\.equip\(/],
    ["retrait (interface)", /apresChangementCosmetique\(cosmetics\.unequip\(/],
    ["equipement (en jeu)", /apresChangementCosmetique\(cosmetics\.equip\([^)]*\),\s*"equipement en jeu"/],
    ["achat (en jeu)", /apresChangementCosmetique\((?:noterAchat\()?await acheterPiece\(/],
  ];
  for (const [nom, motif] of chemins) {
    ok(motif.test(src), nom + " : reecrit apres coup");
  }

  /* Aucun appel NU a equip/unequip ne doit subsister : un chemin non
     enveloppe est exactement le defaut d'origine. */
  const nus = (src.match(/(?<!apresChangementCosmetique\()cosmetics\.(equip|unequip)\(/g) || []);
  ok(nus.length === 0,
     nus.length === 0
       ? "aucun changement d'equipement n'echappe a l'enveloppe"
       : nus.length + " appel(s) nu(s) : " + nus.join(", "));

  /* Hors partie, on n'ecrit RIEN : le lancement ecrira ces fichiers de toute
     facon, et les dater d'avance tromperait qui les lit. */
  ok(/if \(!dossiersCosmetiquesEnJeu\.size\) return;/.test(src),
     "hors partie, rien n'est reecrit");

  /* Le dossier retenu est celui de CETTE partie — le reglage global peut
     viser un autre dossier que celui de la version lancee. Le meme defaut,
     dans sa version spatiale, est deja documente au lancement. Depuis les
     instances multiples, c'est un ENSEMBLE : un dossier par partie lancee. */
  ok(/dossiersCosmetiquesEnJeu\.add\(gameDir\);/.test(src),
     "le dossier retenu est celui de la partie lancee");
  ok(/dossiersCosmetiquesEnJeu\.delete\(gameDir\);/.test(src),
     "et il est relache quand la partie s'arrete");

  /* Le solde : `write()` sans argument retombe sur le portefeuille LOCAL.
     Reecrire ainsi aurait remplace le solde du relais par le local — un
     achat en jeu aurait fait BAISSER le nombre affiche. */
  /* On decoupe depuis la DEFINITION, pas depuis la premiere mention : les
     appels viennent plus haut dans le fichier que la fonction elle-meme, si
     bien qu'un indexOf naif rendait une tranche vide — et un test qui lit
     une tranche vide ne verifie rien en annoncant le contraire. */
  const debutRafraichir = src.indexOf("async function rafraichirCosmetiquesEnJeu");
  const corpsRafraichir = debutRafraichir === -1 ? ""
    : src.slice(debutRafraichir,
                src.indexOf("function apresChangementCosmetique", debutRafraichir));
  ok(corpsRafraichir.length > 0, "le corps de la reecriture est bien lu");
  ok(/await portefeuille\(\)\)\.balance/.test(corpsRafraichir),
     "le solde reecrit est celui du relais, comme au lancement");

  /* Et l'attente ne retarde PAS la reponse au joueur. */
  ok(/rafraichirCosmetiquesEnJeu\(quoi\)\.catch\(/.test(src),
     "la reecriture ne fait pas attendre le clic");
}

console.log("");
console.log("--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
