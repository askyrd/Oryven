"use strict";

/**
 * Fabrique les quarante-huit compagnons : JSON de modele et atlas PNG.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il remplace
 * ------------------------------------------------------------------------
 *
 * Les quarante-huit premiers modeles venaient d'un fournisseur exterieur :
 * trois silhouettes abstraites declinees en seize couleurs, livrees avec un
 * script Python par variante. Le proprietaire les a juges, capture a l'appui,
 * contre les compagnons d'un gros serveur — un carlin, un panda, un
 * pingouin. Il avait raison : « compagnon » promet un animal.
 *
 * Ce generateur part donc d'ANATOMIES (tools/animaux/especes.js) et non de
 * couleurs. Un renard est un renard dans les seize styles ; c'est sa
 * silhouette qui le dit, pas sa teinte.
 *
 * ------------------------------------------------------------------------
 * Les trois choses qu'il calcule
 * ------------------------------------------------------------------------
 *
 *  1. le PLACEMENT des faces dans l'atlas. Chaque boite occupe un rectangle
 *     de 2(d+w) par (d+h) — la convention Box UV de Minecraft, celle que
 *     `limbUV` applique deja aux membres du joueur. Les ecrire a la main
 *     serait quarante-huit occasions de se tromper d'un pixel ;
 *
 *  2. la COULEUR de chaque face, depuis le role de la boite et la palette du
 *     style. Un meme squelette donne seize animaux sans etre decrit seize
 *     fois ;
 *
 *  3. l'OMBRAGE : arete claire en haut, arete sombre en bas et a gauche.
 *     Sans lui, un animal monochrome est une tache a la taille ou on le voit.
 *
 * Le visage — yeux, bouche — n'est pas pose ici : c'est la passe
 * `tools/visages-compagnons.js`, qui travaille sur la face avant de la boite
 * nommee « tete ». Les atlas produits ici sont donc les atlas de BASE, et
 * c'est a ce titre qu'ils sont archives sous tools/pets-sources.
 *
 * Usage :
 *   node tools/generer-compagnons.js            ecrit tout
 *   node tools/generer-compagnons.js --verifier n'ecrit rien, controle
 */

const fs = require("fs");
const path = require("path");
const io = require("./png-io");
const { ESPECES } = require("./animaux/especes");

const ROOT = path.join(__dirname, "..");
const SORTIE = path.join(ROOT, "assets", "cosmetics", "pets");
const BASES = path.join(ROOT, "tools", "pets-sources");
const ATLAS = 64;

const { STYLES } = require(path.join(ROOT, "core", "CosmeticCatalog"));

/**
 * Trois especes par style, choisies pour leur silhouette autant que pour
 * l'humeur du style.
 *
 * La regle que s'impose cette table : les trois d'un meme style doivent etre
 * reconnaissables l'une de l'autre DE LOIN. Un renard et un loup se
 * ressemblent trop pour cohabiter ; un renard, une tortue et un dragonnet,
 * non.
 */
const ESPECES_PAR_STYLE = {
  emerald:   ["renard", "tortue", "dragonnet"],
  forest:    ["loup", "hibou", "ourson"],
  fire:      ["renard", "dragonnet", "singe"],
  ice:       ["manchot", "lapin", "ourson"],
  dragon:    ["dragonnet", "loup", "esprit"],
  galaxy:    ["esprit", "chat", "axolotl"],
  crystal:   ["axolotl", "tortue", "esprit"],
  shadow:    ["loup", "chat", "esprit"],
  rainbow:   ["axolotl", "hibou", "lapin"],
  lightning: ["renard", "dragonnet", "hibou"],
  neon:      ["chat", "carlin", "singe"],
  nature:    ["lapin", "tortue", "ourson"],
  sakura:    ["chat", "lapin", "panda"],
  mystic:    ["hibou", "esprit", "chat"],
  cyber:     ["dragonnet", "manchot", "singe"],
  ocean:     ["axolotl", "manchot", "tortue"],
};

/* ---------------------------------------------------------------------- */
/* Couleurs                                                                */
/* ---------------------------------------------------------------------- */

const rgb = (hex) => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

const melange = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const NOIR = [8, 8, 12];
const BLANC = [255, 255, 255];

/**
 * La palette d'un style, par role.
 *
 * `a` est la couleur principale du style, `b` sa secondaire — les deux memes
 * que la boutique emploie pour ses vignettes et ses degrades. Tout le reste
 * en derive, pour qu'un style reste reconnaissable sur n'importe quelle
 * espece.
 */
function palette(style) {
  let a = rgb(style.a);
  const b = rgb(style.b);

  /* Un plancher de luminosite sur la couleur principale.
   *
   * « shadow » vaut #2B2B3A : sur le fond sombre de la boutique, la creature
   * disparaissait — on ne distinguait qu'un contour. Mesure faite sur la
   * planche des quarante-huit, pas supposee. On remonte donc la base vers le
   * gris juste assez pour qu'elle se detache, en gardant sa TEINTE : un
   * compagnon d'ombre doit rester sombre, pas devenir gris. */
  const L = 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  if (L < 64) a = melange(a, [150, 150, 165], (64 - L) / 64);

  return {
    corps:   a,
    tete:    a,
    queue:   a,
    ventre:  melange(a, BLANC, 0.45),
    museau:  melange(a, BLANC, 0.6),
    clair:   melange(a, BLANC, 0.72),
    patte:   melange(a, NOIR, 0.35),
    oreille: melange(a, NOIR, 0.2),
    sombre:  melange(a, NOIR, 0.62),
    accent:  b,
  };
}

/* ---------------------------------------------------------------------- */
/* Depliage et placement                                                   */
/* ---------------------------------------------------------------------- */

/**
 * Les six zones d'une boite, aux coordonnees du patron.
 *
 * Identique a `core/ModelesCompagnons.zonesDepliage`, et c'est voulu : le
 * generateur et le lecteur doivent plier de la meme facon.
 * `tests/compagnons-animaux.test.js` compare les deux ecritures.
 */
function zones(u, v, w, h, d) {
  return [
    ["dessus",   u + d,         v,     w, d],
    ["dessous",  u + d + w,     v,     w, d],
    ["droite",   u,             v + d, d, h],
    ["devant",   u + d,         v + d, w, h],
    ["gauche",   u + d + w,     v + d, d, h],
    ["derriere", u + 2 * d + w, v + d, w, h],
  ];
}

/**
 * Range les boites dans l'atlas, en etageres.
 *
 * Les plus hautes d'abord : une petite boite glissee sous une grande laisse
 * un trou qu'on ne rattrape plus. L'ordre de tri est TOTAL — hauteur, puis
 * largeur, puis nom — pour que deux executions donnent le meme atlas. Sans
 * cela, le generateur produirait un diff a chaque passage et plus personne
 * ne saurait ce qui a change.
 */
function placer(boites) {
  const items = boites.map((b, i) => {
    const [w, h, d] = b.taille;
    return { i, b, largeur: 2 * (d + w), hauteur: d + h };
  });
  items.sort((x, y) => y.hauteur - x.hauteur
    || y.largeur - x.largeur
    || x.b.nom.localeCompare(y.b.nom));

  const place = new Array(boites.length);
  let x = 0, y = 0, hauteurLigne = 0;

  for (const it of items) {
    if (x + it.largeur > ATLAS) { x = 0; y += hauteurLigne + 1; hauteurLigne = 0; }
    if (y + it.hauteur > ATLAS) {
      throw new Error("l'atlas deborde : " + it.b.nom
        + " (" + it.largeur + "x" + it.hauteur + ") ne rentre plus");
    }
    place[it.i] = [x, y];
    x += it.largeur + 1;
    hauteurLigne = Math.max(hauteurLigne, it.hauteur);
  }
  return place;
}

/* ---------------------------------------------------------------------- */
/* Peinture                                                                */
/* ---------------------------------------------------------------------- */

/**
 * Peint les six faces d'une boite.
 *
 * Un aplat, une arete claire en haut, une arete sombre en bas et a gauche.
 * C'est la convention des atlas d'origine, et elle a une raison : a la
 * taille ou le compagnon est vu — sept pixels en orbite — c'est cet ombrage
 * qui donne le volume, pas le detail.
 */
function peindreBoite(image, b, u, v) {
  const [w, h, d] = b.taille;
  const base = b.couleur;
  const claire = melange(base, BLANC, 0.3);
  const ombre = melange(base, NOIR, 0.3);

  for (const [nom, x0, y0, zw, zh] of zones(u, v, w, h, d)) {
    for (let y = 0; y < zh; y++) {
      for (let x = 0; x < zw; x++) {
        let c = base;
        /* Les faces du dessus recoivent la lumiere, celles du dessous
           l'ombre : c'est ce qui distingue le dos du ventre quand la
           creature tourne. */
        if (nom === "dessus") c = claire;
        else if (nom === "dessous") c = ombre;
        else {
          if (y === 0) c = claire;
          else if (y === zh - 1) c = ombre;
          else if (x === 0) c = melange(base, NOIR, 0.18);
        }
        image.poser(x0 + x, y0 + y, [...c, 255]);
      }
    }
  }
}

/* ---------------------------------------------------------------------- */
/* Generation                                                              */
/* ---------------------------------------------------------------------- */

function construire(styleId, especeId) {
  const style = STYLES.find((s) => s.id === styleId);
  if (!style) throw new Error("style inconnu : " + styleId);
  const espece = ESPECES[especeId];
  if (!espece) throw new Error("espece inconnue : " + especeId);

  const pal = palette(style);
  const positions = placer(espece.boites);

  const boites = espece.boites.map((b, i) => ({
    nom: b.nom,
    origine: b.origine,
    taille: b.taille,
    uv: positions[i],
    couleur: pal[b.role] || pal.corps,
  }));

  const image = io.vue({
    largeur: ATLAS, hauteur: ATLAS,
    pixels: Buffer.alloc(ATLAS * ATLAS * 4),
  });
  for (const b of boites) peindreBoite(image, b, b.uv[0], b.uv[1]);

  const modele = {
    id: "pets." + styleId + "." + especeId,
    nom: "Compagnon " + style.name + " — " + espece.nom,
    espece: especeId,
    echelle_pixel: 0.0625,
    atlas: { largeur: ATLAS, hauteur: ATLAS },
    boites: boites.map(({ nom, origine, taille, uv }) => ({ nom, origine, taille, uv })),
    /* Les memes valeurs d'orbite que les modeles precedents : le mod et
       l'apercu les lisent, et les changer ici deplacerait toutes les
       creatures sans que personne l'ait demande. */
    animation: { type: "orbite", rayon: 0.85, vitesse: 0.16, oscillation: 0.12 },
  };

  return { modele, image };
}

function principal() {
  const verifier = process.argv.includes("--verifier");
  let ecrits = 0, especesVues = new Set(), erreurs = [];

  for (const style of STYLES) {
    const liste = ESPECES_PAR_STYLE[style.id];
    if (!liste || liste.length !== 3) {
      erreurs.push(style.id + " : " + (liste ? liste.length : 0) + " espece(s), 3 attendues");
      continue;
    }
    if (new Set(liste).size !== 3) {
      erreurs.push(style.id + " : especes en double — " + liste.join(", "));
      continue;
    }

    for (const especeId of liste) {
      especesVues.add(especeId);
      let r;
      try {
        r = construire(style.id, especeId);
      } catch (e) {
        erreurs.push(style.id + "." + especeId + " : " + e.message);
        continue;
      }

      if (!verifier) {
        fs.writeFileSync(path.join(SORTIE, r.modele.id + ".json"),
                         JSON.stringify(r.modele, null, 2) + "\n");
        io.ecrire(path.join(SORTIE, r.modele.id + "_atlas.png"), r.image);

        /* L'atlas de base, archive a cote des anciens : c'est de lui que la
           passe de visages repart, et c'est ce qui la rend rejouable. */
        const dossier = path.join(BASES, style.id, especeId);
        fs.mkdirSync(dossier, { recursive: true });
        io.ecrire(path.join(dossier, "base_atlas.png"), r.image);
      }
      ecrits++;
    }
  }

  console.log((verifier ? "verifies : " : "ecrits : ") + ecrits + " compagnons, "
    + especesVues.size + " especes distinctes sur " + Object.keys(ESPECES).length);
  if (erreurs.length) {
    console.log("\n" + erreurs.length + " probleme(s) :");
    for (const e of erreurs) console.log("  " + e);
    process.exitCode = 1;
  }
}

if (require.main === module) principal();

module.exports = {
  ESPECES_PAR_STYLE, ATLAS, SORTIE, BASES,
  palette, zones, placer, construire,
};
