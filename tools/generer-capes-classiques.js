"use strict";

/**
 * Genere core/capes-classiques.js depuis les seize PNG de
 * assets/cosmetics/capes/.
 *
 * ------------------------------------------------------------------------
 * Pourquoi un module de donnees plutot qu'une lecture a l'execution
 * ------------------------------------------------------------------------
 *
 * La boutique a besoin du DESSIN de chaque cape pour en faire une vignette.
 * Elle pourrait decoder les PNG au demarrage ; cela obligerait a livrer un
 * decodeur PNG dans `core/`, pour seize images qui ne changent jamais.
 *
 * `core/cape-pack.js` a deja repondu a cette question pour les
 * quatre-vingt-quatre capes illustrees : un module de donnees, genere, avec
 * la mention « NE PAS EDITER A LA MAIN ». On suit la meme voie — regle 4 du
 * cahier des charges, respecter l'architecture existante.
 *
 * Le prix a payer est connu : deux ecritures de la meme image, le PNG et le
 * module. `tests/capes-classiques.test.js` les compare pixel par pixel, et
 * rougit avec la commande a taper si l'une des deux bouge sans l'autre.
 *
 * ------------------------------------------------------------------------
 * Ce qui est extrait
 * ------------------------------------------------------------------------
 *
 * La face EXTERIEURE de la cape, celle que les autres joueurs voient. Dans le
 * patron Minecraft d'une boite 10x16x1 posee en (0,0), elle occupe le
 * rectangle (1, 1, 10, 16) — le meme depliage Box UV que partout ailleurs
 * dans ce depot. Les 372 pixels opaques de chaque PNG correspondent
 * exactement a ce patron, ce qui a ete verifie avant d'ecrire ce generateur.
 *
 * Usage : node tools/generer-capes-classiques.js
 */

const fs = require("fs");
const path = require("path");
const io = require("./png-io");

const ROOT = path.join(__dirname, "..");
const SOURCE = path.join(ROOT, "assets", "cosmetics", "capes");
const SORTIE = path.join(ROOT, "core", "capes-classiques.js");

const { ALPHABET } = require(path.join(ROOT, "core", "cape-pack"));
const { STYLES } = require(path.join(ROOT, "core", "CosmeticCatalog"));

/* La face exterieure dans le patron 64x32 d'une cape 10x16x1. */
const FACE = { x: 1, y: 1, w: 10, h: 16 };

const hex = ([r, g, b]) =>
  "#" + [r, g, b].map((n) => n.toString(16).padStart(2, "0").toUpperCase()).join("");

function extraire(style) {
  const fichier = path.join(SOURCE, style + ".png");
  const image = io.vue(io.lire(fichier));

  /* La palette est ordonnee par frequence decroissante, puis par valeur :
     un ordre total, pour que deux executions donnent le meme fichier. Sans
     cela le generateur produirait un diff a chaque passage. */
  const comptes = new Map();
  for (let y = FACE.y; y < FACE.y + FACE.h; y++) {
    for (let x = FACE.x; x < FACE.x + FACE.w; x++) {
      const p = image.lire(x, y);
      if (p[3] === 0) throw new Error(fichier + " : pixel transparent en " + x + "," + y
        + " — la face exterieure doit etre pleine");
      const c = hex(p);
      comptes.set(c, (comptes.get(c) || 0) + 1);
    }
  }

  const palette = [...comptes.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([c]) => c);

  if (palette.length > ALPHABET.length) {
    throw new Error(fichier + " : " + palette.length + " couleurs, l'alphabet en indexe "
      + ALPHABET.length);
  }

  let pixels = "";
  for (let y = FACE.y; y < FACE.y + FACE.h; y++) {
    for (let x = FACE.x; x < FACE.x + FACE.w; x++) {
      pixels += ALPHABET[palette.indexOf(hex(image.lire(x, y)))];
    }
  }

  return { palette, pixels };
}

function principal() {
  const lignes = [];
  let couleursMax = 0;

  for (const style of STYLES) {
    const { palette, pixels } = extraire(style.id);
    couleursMax = Math.max(couleursMax, palette.length);
    lignes.push("  " + JSON.stringify(style.id) + ": {\n"
      + "    palette: " + JSON.stringify(palette) + ",\n"
      + "    pixels: " + JSON.stringify(pixels) + ",\n"
      + "  },");
  }

  const contenu = `"use strict";

/* GENERE PAR tools/generer-capes-classiques.js — NE PAS EDITER A LA MAIN.
 *
 * Les pixels viennent de assets/cosmetics/capes/<style>.png, face exterieure
 * de la cape : le rectangle (1, 1, 10, 16) du patron Minecraft. Pour changer
 * une cape, change le PNG et relance le generateur.
 *
 * \`pixels\` : 160 caracteres, un par pixel (10 x 16, de gauche a droite puis
 * de haut en bas), chacun indexant \`palette\` via l'alphabet de cape-pack.
 * Cette forme permet a la boutique d'afficher le VRAI dessin plutot qu'un
 * degrade generique — c'est precisement ce qui manquait a ces seize capes
 * quand elles ont ete retirees du catalogue.
 *
 * tests/capes-classiques.test.js compare ce fichier aux PNG, pixel par pixel.
 */

const DESSINS = {
${lignes.join("\n")}
};

module.exports = { DESSINS };
`;

  fs.writeFileSync(SORTIE, contenu);
  console.log(STYLES.length + " capes extraites vers core/capes-classiques.js"
    + " — " + couleursMax + " couleurs au plus, "
    + (fs.statSync(SORTIE).size / 1024).toFixed(1) + " Ko");
}

if (require.main === module) principal();

module.exports = { FACE, extraire, hex };
