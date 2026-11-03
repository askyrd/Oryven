"use strict";

/**
 * Passe de detail sur les quarante-huit atlas de compagnons : des yeux, une
 * bouche, un rehaut sur la gemme.
 *
 * ------------------------------------------------------------------------
 * Ce qu'elle fait, et surtout ce qu'elle ne fait pas
 * ------------------------------------------------------------------------
 *
 * Les atlas livres portent un ombrage par face — un aplat, une arete claire,
 * une arete sombre, un pixel de rehaut. C'est propre et lisible a sept pixels
 * en orbite, et de pres c'est une bestiole sans visage.
 *
 * Cette passe ne change QUE des couleurs, a l'interieur de pixels deja
 * peints :
 *
 *  - aucune boite ajoutee, aucun `uv` touche — les quarante-huit JSON sont
 *    valides et en place ;
 *  - aucun pixel peint hors du patron. Le controle fort de
 *    `tests/modeles-compagnons.test.js` compare l'ensemble EXACT des pixels
 *    opaques a celui que le depliage reclame : un pixel a cote et il rougit.
 *    L'outil refuse d'ailleurs lui-meme de peindre un pixel transparent,
 *    plutot que de compter sur le test pour s'en apercevoir.
 *
 * ------------------------------------------------------------------------
 * Pourquoi la couleur ne se deduit pas du pixel qu'on recouvre
 * ------------------------------------------------------------------------
 *
 * Premiere ecriture : « l'oeil est la couleur locale fortement assombrie ».
 * Juste au premier passage, faux au second — le pixel local etant alors deja
 * l'oeil, la passe l'assombrissait encore, ou le faisait basculer en clair
 * selon sa luminance. Un outil d'assets qu'on ne peut pas relancer sans
 * degrader son propre travail est un outil qu'on finit par relancer.
 *
 * La couleur de reference est donc l'APLAT de la face : la couleur la plus
 * frequente parmi ses pixels, calculee en excluant les positions du visage.
 * Elle ne change pas quand on repasse, donc la passe est idempotente — ce que
 * `tests/visages-compagnons.test.js` verifie en la rejouant.
 *
 * ------------------------------------------------------------------------
 * Place dans la chaine de production
 * ------------------------------------------------------------------------
 *
 *   tools/pets-sources/<style>/<variante>/paint_atlas.py   atlas de base
 *   tools/visages-compagnons.js                            cette passe
 *   assets/cosmetics/pets/*_atlas.png                      ce qui est livre
 *
 * Les scripts Python ne connaissent pas les visages : relancer l'un d'eux
 * EFFACE le visage de l'atlas correspondant. Il faut alors relancer cette
 * passe. C'est ecrit aussi dans tools/pets-sources/LISEZ-MOI.txt.
 *
 * Usage :
 *   node tools/visages-compagnons.js            peint les 48 atlas
 *   node tools/visages-compagnons.js --apercu   n'ecrit rien, dessine les faces
 */

const fs = require("fs");
const path = require("path");
const io = require("./png-io");

const DOSSIER = path.join(__dirname, "..", "assets", "cosmetics", "pets");
const SOURCES = path.join(__dirname, "pets-sources");

/**
 * L'atlas SANS visage dont la passe repart, archive a cote de son script.
 *
 * ------------------------------------------------------------------------
 * Pourquoi la passe ne repart pas de l'atlas livre
 * ------------------------------------------------------------------------
 *
 * Elle l'a fait, et c'etait un piege. Peindre par-dessus le resultat
 * precedent est idempotent tant que les POSITIONS ne bougent pas : la couleur
 * de reference exclut les pixels du visage, donc elle ne derive pas.
 *
 * Mais le jour ou l'on deplace les yeux — ce qui est arrive des la premiere
 * relecture de la planche-contact — les anciens restent. `pets.sakura.sprout`
 * s'est retrouve avec quatre yeux : deux neufs sur les aretes, deux residus
 * presque noirs au centre, que plus rien ne venait effacer. Et aucun controle
 * ne le voyait : rejouer la passe ne changeait toujours rien, puisque les
 * residus ne sont pas aux positions du visage.
 *
 * La base est donc archivee une fois pour toutes sous
 * `tools/pets-sources/<style>/<variante>/base_atlas.png`, a cote du
 * `paint_atlas.py` qui l'a produite. La passe lit la base, peint, ecrit dans
 * `assets/` : le resultat ne depend que du code, jamais de ce qui s'y
 * trouvait avant. Deplacer un oeil redevient sans consequence.
 */
function cheminBase(id) {
  const [, style, variante] = id.split(".");
  return path.join(SOURCES, style, variante, "base_atlas.png");
}

/* Les boites qui portent une pierre ou un plastron, selon la silhouette.
   Elles recoivent un rehaut au centre pour lire comme une matiere et non
   comme un carre de couleur. */
const BOITES_GEMME = ["gemme_front", "coeur", "plastron"];

/** Les six zones du depliage Box UV. Meme convention que core/ModelesCompagnons. */
function faceDevant(u, v, w, h, d) {
  return { x: u + d, y: v + d, w, h };
}

const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function assombrir([r, g, b], f) {
  return [Math.round(r * f), Math.round(g * f), Math.round(b * f), 255];
}

function eclaircir([r, g, b], f) {
  return [Math.round(r + (255 - r) * f), Math.round(g + (255 - g) * f),
          Math.round(b + (255 - b) * f), 255];
}

/* Les forces, de la plus douce a la plus franche : 0 ne change rien, 1 donne
   le noir ou le blanc. L'ordre fait partie du resultat — c'est lui qui tranche
   les egalites — donc il doit etre fixe et croissant.
   Les yeux montent plus haut que la bouche : un oeil est un trait franc, une
   bouche qui le serait autant donnerait un second regard. */
const PALIERS_OEIL = [0.74, 0.82, 0.88, 0.93, 0.96];
const PALIERS_BOUCHE = [0.34, 0.44, 0.54, 0.64, 0.74];

/**
 * La couleur d'un pixel de visage, choisie contre ce qui l'entoure.
 *
 * ------------------------------------------------------------------------
 * Pourquoi pas simplement « la base, assombrie »
 * ------------------------------------------------------------------------
 *
 * C'etait la premiere version, et `tests/visages-compagnons.test.js` l'a
 * condamnee avec deux mesures :
 *
 *  - `pets.dragon.guardian` : l'oeil gauche sortait a une luminance de 44, et
 *    l'arete d'ombre qu'il touche vaut 44 elle aussi. Ecart ZERO — l'oeil
 *    fondait dans le bord de la tete ;
 *  - `pets.sakura.guardian` : la bouche a 126 contre une face a 130. Ecart de
 *    quatre points, autant dire rien.
 *
 * La cause est la meme dans les deux cas : la couleur etait derivee de la
 * DOMINANTE de la face, qui ne dit rien de ce qui touche le pixel. Les aretes
 * sont justement ce qui s'ecarte le plus de la dominante, et l'oeil, place a
 * un pixel du bord, est toujours collé a l'une d'elles.
 *
 * ------------------------------------------------------------------------
 * Ce qu'elle fait
 * ------------------------------------------------------------------------
 *
 * Elle essaie les deux directions — assombrir la base, l'eclaircir — a tous
 * les paliers, et garde celui qui maximise l'ECART MINIMAL avec les voisins.
 *
 * J'ai d'abord verrouille la direction sur la luminance de la base, par peur
 * qu'une optimisation libre ne produise un gris moyen : mathematiquement le
 * plus eloigne de tout, et qui ne ressemble a rien. La peur etait mal placee.
 * Les candidats ne sont pas une plage continue mais quelques paliers FRANCS :
 * aucun n'est un gris moyen, et il n'y avait donc rien a verrouiller.
 *
 * Le verrou coutait cher. Sur une face de quatre par quatre, l'arete d'ombre
 * et l'arete claire occupent exactement six pixels chacune : la dominante se
 * decide a l'egalite, mon depart la donnait a la plus sombre, et la direction
 * en decoulait. `pets.ocean.sprout` recevait ainsi un oeil presque blanc a
 * vingt-trois points de son voisin, quand un oeil sombre en obtenait
 * cinquante-trois.
 *
 * Les voisins ne font pas partie du visage, donc ils ne changent pas quand on
 * repasse : le choix est stable et la passe reste idempotente.
 *
 * @param {number[]} base     la dominante de la face
 * @param {number[][]} voisins les couleurs qui touchent le pixel, hors visage
 * @param {number[]} paliers  PALIERS_OEIL ou PALIERS_BOUCHE
 * @param {?boolean} imposee  true force le sombre, false le clair, null laisse
 *                            choisir — la bouche suit l'oeil, sauf a dispa­raitre
 * @returns {{couleur:number[], ecart:number, sombre:boolean}}
 */
function contraste(base, voisins, paliers, imposee = null) {
  const luminances = voisins.map(luminance);
  const ecart = (c) => luminances.length
    ? Math.min(...luminances.map((l) => Math.abs(luminance(c) - l)))
    : Math.abs(luminance(c) - luminance(base));

  /* L'ordre d'essai EST le depart des egalites : la direction naturelle
     d'abord — sombre sur une creature claire — puis le palier le plus doux.
     Sans cet ordre fixe, deux candidats equivalents laisseraient le choix au
     hasard de l'iteration et la passe cesserait d'etre reproductible. */
  const naturelle = luminance(base) > 72;
  const directions = imposee === null
    ? [naturelle, !naturelle]
    : [imposee];

  let meilleur = null;
  for (const sombre of directions) {
    for (const f of paliers) {
      const couleur = sombre ? assombrir(base, 1 - f) : eclaircir(base, f);
      const e = ecart(couleur);
      if (!meilleur || e > meilleur.ecart) meilleur = { couleur, ecart: e, sombre };
    }
  }
  return meilleur;
}

/** Les couleurs qui touchent un pixel a l'interieur de la face, hors visage. */
function voisinsDe(image, face, x, y, visage) {
  const out = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx, ny = y + dy;
    if (nx < face.x || ny < face.y) continue;
    if (nx >= face.x + face.w || ny >= face.y + face.h) continue;
    if (visage.has(nx + "," + ny)) continue;
    const p = image.lire(nx, ny);
    if (p[3] === 0) continue;
    out.push(p);
  }
  return out;
}

/**
 * Les positions du visage sur une face, en coordonnees absolues d'atlas.
 *
 * Separe du dessin pour une raison precise : la couleur de reference est la
 * dominante de la face calculee EN EXCLUANT ces positions, donc il faut les
 * connaitre avant de peindre.
 */
function positionsVisage(face) {
  const { x, y, w, h } = face;
  if (w < 3 || h < 3) return { yeux: [], bouche: [] };

  /* Les yeux au tiers superieur, a la marge de Minecraft : un quart de la
     largeur, jamais moins d'un pixel — donc toujours a l'INTERIEUR des aretes.
   *
   * Deux autres placements ont ete essayes et juges sur une planche-contact
   * des quarante-huit faces agrandies, parce qu'un visage se juge a l'oeil et
   * pas au tableau de mesures :
   *
   *  - marge nulle, les yeux ecartes au maximum : ils recouvrent alors les
   *    aretes laterales. Le contraste mesure est meilleur, et le rendu est
   *    pire — l'oeil au bord se confond avec le contour de la tete et se lit
   *    comme une encoche, comme un coin arrache. Le chiffre disait oui,
   *    l'image disait non, et c'est l'image qui tranche ;
   *  - marge d'un pixel AVEC la bouche, sur une tete de quatre : l'interieur
   *    ne fait que deux par deux, les deux yeux et les deux pixels de bouche
   *    l'occupent entierement et forment un carre uniforme. Un bandeau, pas
   *    un visage.
   *
   * D'ou la regle ci-dessous : les yeux restent dedans, et la bouche cede la
   * place quand il n'y en a pas pour elle. */
  const marge = Math.max(1, Math.floor(w / 4));
  const ligneYeux = y + Math.max(1, Math.round(h / 4));
  const yeux = [[x + marge, ligneYeux], [x + w - 1 - marge, ligneYeux]];

  /* La bouche plus bas et centree, mais JAMAIS sur la derniere ligne — les
     scripts de base y peignent l'arete d'ombre, elle s'y confondrait.
   *
   * Et pas de bouche du tout sous cinq pixels de large : l'interieur d'une
   * face de quatre ne fait que deux par deux, et y mettre quatre pixels de
   * visage donne un carre plein. Deux yeux seuls se lisent tres bien a cette
   * taille — c'est ce que portent les petits mobs du jeu. Mieux vaut un
   * visage qui tient en deux pixels qu'un museau qui mange la tete.
   *
   * Deux pixels de large ailleurs : un seul se lit comme une poussiere. */
  const bouche = [];
  if (w >= 5) {
    const largeurBouche = 2;
    const bx = x + Math.floor((w - largeurBouche) / 2);
    const by = y + h - 2;
    for (let i = 0; i < largeurBouche; i++) bouche.push([bx + i, by]);
  }

  return { yeux, bouche };
}

/**
 * Les positions du visage POUR UN MODELE donne.
 *
 * `positionsVisage` ne connait qu'un rectangle ; cette fonction-ci connait
 * l'animal, et retire la bouche quand il a un MUSEAU.
 *
 * Le museau est une boite posee devant la tete : il masque le bas de sa face
 * avant, exactement la ou la bouche se dessine. Elle serait peinte pour rien,
 * a un endroit qu'on ne voit jamais. Le museau tient ce role a lui seul —
 * c'est ainsi que les mobs du jeu sont faits.
 *
 * Cette regle vivait dans `peindre()`, et le test la recalculait de son cote.
 * Deux ecritures d'une meme regle, dont l'une mesurait le contraste d'une
 * bouche qui n'existait pas et trouvait zero. Elle n'est plus ecrite qu'ici.
 */
function positionsVisageDuModele(modele, face) {
  const v = positionsVisage(face);
  const aUnMuseau = modele.boites.some((b) => b.nom === "museau");
  return { yeux: v.yeux, bouche: aUnMuseau ? [] : v.bouche };
}

/** Les positions du rehaut d'une gemme, au centre de sa face avant. */
function positionsRehaut(face) {
  const { x, y, w, h } = face;
  if (w < 1 || h < 1) return [];
  if (w * h <= 4) return [[x, y]];          // 2x2 : pas de centre, on prend le haut-gauche
  const cy = y + Math.floor(h / 2) - (h % 2 === 0 ? 1 : 0);
  const cx = x + Math.floor(w / 2) - 1;
  return w >= 4 ? [[cx, cy], [cx + 1, cy]] : [[cx + 1, cy]];
}

/**
 * La couleur la plus frequente d'une face, hors positions exclues.
 *
 * Ce n'est pas tout a fait l'aplat central : sur une face de six par cinq,
 * l'arete claire fait le tour en haut et a droite et se trouve donc plus
 * nombreuse que le centre. Mesure faite sur les seize styles : l'oeil qui en
 * derive garde un ecart de luminance de 97 a 197 avec sa face, et garde la
 * teinte du style — un oeil rouge sombre pour « feu », violet sombre pour
 * « galaxie ». Le resultat convient, et la fonction s'appelle donc par ce
 * qu'elle calcule plutot que par ce qu'on esperait d'elle.
 */
function dominante(image, face, exclues) {
  const vu = new Set(exclues.map(([x, y]) => x + "," + y));
  const comptes = new Map();
  for (let y = face.y; y < face.y + face.h; y++) {
    for (let x = face.x; x < face.x + face.w; x++) {
      if (vu.has(x + "," + y)) continue;
      const p = image.lire(x, y);
      if (p[3] === 0) continue;
      const clef = p.slice(0, 3).join(",");
      comptes.set(clef, (comptes.get(clef) || 0) + 1);
    }
  }
  if (!comptes.size) return null;
  /* A egalite, la plus sombre. Le depart n'est pas le point : c'est que le
     tri soit TOTAL. Un comparateur qui rend zero sur deux couleurs aussi
     frequentes laisserait l'ordre a l'algorithme, et la passe cesserait
     d'etre reproductible. */
  const classees = [...comptes.entries()].sort((a, b) =>
    b[1] - a[1] || luminance(a[0].split(",").map(Number)) - luminance(b[0].split(",").map(Number)));
  return classees[0][0].split(",").map(Number);
}

/**
 * Peint le visage d'un atlas, en memoire.
 *
 * @returns {{peints:number, refuses:number, zones:object}}
 */
function peindre(image, modele) {
  const tete = modele.boites.find((b) => b.nom === "tete");
  const gemme = modele.boites.find((b) => BOITES_GEMME.includes(b.nom));

  let peints = 0, refuses = 0;
  const zones = {};

  const poserSiOpaque = (x, y, couleur) => {
    if (!image.dedans(x, y)) { refuses++; return; }
    /* Refus volontaire : peindre un pixel transparent ajouterait un pixel
       hors patron, ce que le controle des atlas interdit. On prefere un
       visage incomplet et signale a un atlas invalide. */
    if (image.lire(x, y)[3] === 0) { refuses++; return; }
    image.poser(x, y, couleur);
    peints++;
  };

  if (tete) {
    const face = faceDevant(tete.uv[0], tete.uv[1], ...tete.taille);
    const { yeux, bouche } = positionsVisageDuModele(modele, face);
    const base = dominante(image, face, [...yeux, ...bouche]);
    if (base) {
      const visage = new Set([...yeux, ...bouche].map(([x, y]) => x + "," + y));
      /* Les voisins des DEUX yeux, pris ensemble, et non ceux de chacun.
       *
       * Calculee par pixel, la couleur differerait d'un oeil a l'autre : le
       * gauche touche l'arete d'ombre, le droit l'arete claire. Une creature
       * avec deux yeux de couleurs differentes est un defaut plus visible
       * que celui qu'on corrige. La couleur contraste donc avec tout ce qui
       * touche l'un OU l'autre. */
      const voisinsYeux = yeux.flatMap(([x, y]) => voisinsDe(image, face, x, y, visage));
      const voisinsBouche = bouche.flatMap(([x, y]) => voisinsDe(image, face, x, y, visage));

      const oeil = contraste(base, voisinsYeux, PALIERS_OEIL);

      /* La bouche suit la direction de l'oeil : un oeil sombre au-dessus
         d'une bouche claire se lit comme deux accidents, pas comme un visage.
         Sauf quand elle y disparait — `pets.nature.guardian` n'obtenait que
         quinze points d'ecart dans la direction de son oeil — et elle reprend
         alors sa liberte. Mieux vaut une bouche claire qu'une bouche absente. */
      let bouche_ = contraste(base, voisinsBouche, PALIERS_BOUCHE, oeil.sombre);
      if (bouche_.ecart < 25) {
        const libre = contraste(base, voisinsBouche, PALIERS_BOUCHE, !oeil.sombre);
        if (libre.ecart > bouche_.ecart) bouche_ = libre;
      }

      for (const [x, y] of yeux) poserSiOpaque(x, y, oeil.couleur);
      for (const [x, y] of bouche) poserSiOpaque(x, y, bouche_.couleur);
      zones.tete = {
        face, yeux, bouche, base,
        couleurYeux: oeil.couleur, couleurBouche: bouche_.couleur,
        ecartYeux: Math.round(oeil.ecart), ecartBouche: Math.round(bouche_.ecart),
      };
    }
  }

  if (gemme) {
    const face = faceDevant(gemme.uv[0], gemme.uv[1], ...gemme.taille);
    const rehaut = positionsRehaut(face);
    const base = dominante(image, face, rehaut);
    if (base) {
      const couleur = eclaircir(base, 0.62);
      for (const [x, y] of rehaut) poserSiOpaque(x, y, couleur);
      zones.gemme = { nom: gemme.nom, face, rehaut, base, couleur };
    }
  }

  return { peints, refuses, zones };
}

/* ---------------------------------------------------------------------- */
/* Ligne de commande                                                       */
/* ---------------------------------------------------------------------- */

function modeles() {
  return fs.readdirSync(DOSSIER)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(/\.json$/, ""))
    .sort();
}

/**
 * Dessine une face en texte, un caractere par pixel.
 *
 * Une premiere version rendait des bandes de luminance sur deux caracteres,
 * et les pixels tres clairs sortaient en espaces : la face etait tronquee a
 * droite et on ne distinguait rien. Ici chaque couleur distincte recoit sa
 * lettre, et les positions du visage leur propre symbole — un apercu doit
 * laisser JUGER, sinon il sert seulement a se rassurer.
 */
function dessinerFace(image, face, legende, marques = {}) {
  const symbole = new Map();
  for (const [sym, liste] of Object.entries(marques)) {
    for (const [x, y] of liste) symbole.set(x + "," + y, sym);
  }

  const lettres = new Map();
  const abc = "abcdefghijklmnopqrstuvwxyz";
  const lignes = [];
  for (let y = face.y; y < face.y + face.h; y++) {
    let l = "    ";
    for (let x = face.x; x < face.x + face.w; x++) {
      const p = image.lire(x, y);
      if (p[3] === 0) { l += "."; continue; }
      if (symbole.has(x + "," + y)) { l += symbole.get(x + "," + y); continue; }
      const clef = p.slice(0, 3).join(",");
      if (!lettres.has(clef)) lettres.set(clef, abc[lettres.size % abc.length]);
      l += lettres.get(clef);
    }
    lignes.push(l);
  }

  const legendeCouleurs = [...lettres.entries()]
    .map(([c, s]) => s + "=rgb(" + c + ")").join("  ");
  return legende + "  (" + face.w + "x" + face.h + " en " + face.x + "," + face.y + ")\n"
    + lignes.join("\n") + "\n    " + legendeCouleurs;
}

function principal() {
  const apercu = process.argv.includes("--apercu");
  const ids = modeles();
  let totalPeints = 0, totalRefuses = 0, sansTete = 0, sansGemme = 0;

  for (const id of ids) {
    const modele = JSON.parse(fs.readFileSync(path.join(DOSSIER, id + ".json"), "utf8"));
    const fichier = path.join(DOSSIER, id + "_atlas.png");
    /* Toujours depuis la base, jamais depuis le resultat precedent. */
    const image = io.vue(io.lire(cheminBase(id)));

    const tete = modele.boites.find((b) => b.nom === "tete");
    const faceTete = tete ? faceDevant(tete.uv[0], tete.uv[1], ...tete.taille) : null;
    const avant = apercu && faceTete ? dessinerFace(image, faceTete, "avant") : null;

    const r = peindre(image, modele);
    totalPeints += r.peints;
    totalRefuses += r.refuses;
    if (!r.zones.tete) sansTete++;
    if (!r.zones.gemme) sansGemme++;

    if (apercu) {
      console.log("\n=== " + id + " ===");
      if (avant) console.log(avant);
      if (r.zones.tete) {
        console.log(dessinerFace(image, r.zones.tete.face, "apres",
          { O: r.zones.tete.yeux, m: r.zones.tete.bouche }));
      }
      if (r.zones.gemme) {
        console.log("  gemme « " + r.zones.gemme.nom + " » rehaut "
          + JSON.stringify(r.zones.gemme.rehaut) + " : rgb("
          + r.zones.gemme.base.join(",") + ") -> rgb("
          + r.zones.gemme.couleur.slice(0, 3).join(",") + ")");
      }
    } else {
      io.ecrire(fichier, image);
    }
  }

  console.log("\n" + ids.length + " atlas " + (apercu ? "examines" : "repeints")
    + " — " + totalPeints + " pixels de visage, " + totalRefuses + " refuses"
    + (sansTete ? ", " + sansTete + " sans boite « tete »" : "")
    + (sansGemme ? ", " + sansGemme + " sans gemme" : ""));
  if (totalRefuses) {
    console.log("ATTENTION : des positions de visage tombaient hors du patron ou hors de"
      + " l'atlas. Elles n'ont pas ete peintes — voir positionsVisage().");
  }
}

if (require.main === module) principal();

module.exports = {
  DOSSIER, SOURCES, cheminBase, BOITES_GEMME, faceDevant, positionsVisage, positionsRehaut,
  dominante, contraste, peindre, modeles, luminance, positionsVisageDuModele,
};
