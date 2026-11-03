"use strict";

/**
 * ModelesCompagnons — les modeles voxel des seize compagnons.
 *
 * ------------------------------------------------------------------------
 * Ce qui existait avant
 * ------------------------------------------------------------------------
 *
 * Un compagnon etait DEUX choses, et aucune des deux n'etait une creature :
 *
 *   - en jeu, une particule emise toutes les deux ticks sur une orbite
 *     (voir CosmeticParticlesMod.emitPet) ;
 *   - dans l'apercu de la boutique, l'icone SVG de l'article projetee sur un
 *     plan de sept pixels de cote (voir PLACEMENTS.pet).
 *
 * Le joueur achetait donc « Compagnon Émeraude » et recevait un point vert
 * qui tournait. Les seize styles ne differaient que par la couleur de ce
 * point.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il y a maintenant, et ce qu'il n'y a pas encore
 * ------------------------------------------------------------------------
 *
 * Quarante-huit modeles voxel reels vivent dans assets/cosmetics/pets/ :
 * seize styles x trois silhouettes (sprout, guardian, wisp), chacun decrit
 * comme une liste de boites avec son atlas 64x64.
 *
 * L'APERCU DE LA BOUTIQUE les affiche (voir attacherCompagnon dans
 * renderer/character-viewer.js). LE JEU, NON : il en reste a la particule.
 * Porter ces modeles dans le mod demande une passe Java — un ModelPart par
 * boite, une texture enregistree, un rendu accroche au joueur — et le jar
 * livre dans assets/mods/ doit etre reconstruit par Gradle pour que quoi que
 * ce soit arrive chez le joueur (voir tests/mods-jar-1-21.test.js, qui
 * attrape precisement le cas « source corrigee, jar d'avant »).
 *
 * Cette asymetrie est ecrite ici parce qu'elle est le genre de chose qu'on
 * oublie : l'apercu montre une creature, le jeu montre un point, et rien
 * dans le code ne le dit si personne ne l'ecrit.
 *
 * ------------------------------------------------------------------------
 * Pourquoi le choix de la silhouette vit ICI et pas dans le catalogue
 * ------------------------------------------------------------------------
 *
 * CosmeticCatalog croise 13 categories et 16 styles. Il ne connait pas la
 * notion de silhouette, et lui ajouter un champ par categorie reviendrait a
 * faire entrer dans la grille une donnee qui ne concerne qu'une case.
 *
 * Les deux autres silhouettes de chaque style ne sont pas perdues : elles
 * sont sur le disque, verifiees par la suite de tests, et prennent place au
 * catalogue le jour ou le proprietaire decide d'en faire des articles.
 */

const fs = require("fs");
const path = require("path");

/** Dossier des modeles, meme convention que l'assetsDir de CosmeticInstaller. */
const DOSSIER = path.join(__dirname, "..", "assets", "cosmetics", "pets");

/** Les trois silhouettes livrees, dans l'ordre de la livraison. */
/* Les especes disponibles, et celle que chaque style met en avant.
 *
 * Les trois silhouettes abstraites d'origine — « sprout », « guardian »,
 * « wisp » — ont ete remplacees par quatorze animaux. Le proprietaire les a
 * comparees aux compagnons d'un gros serveur, capture a l'appui : un carlin,
 * un panda, un pingouin se reconnaissent en une seconde, trois formes
 * geometriques recolorees non. Le mot « compagnon » promet un animal.
 *
 * Les identifiants d'ARTICLE ne bougent pas : la boutique vend toujours
 * `pets.<style>`. Seule la variante retenue change de nom. */
const SILHOUETTES = ["renard", "loup", "carlin", "chat", "panda", "ourson",
                     "manchot", "hibou", "lapin", "dragonnet", "tortue",
                     "axolotl", "singe", "esprit"];

/**
 * Plafond de boites par modele.
 *
 * Ce n'est pas une precaution de style : vingt joueurs a l'ecran avec leur
 * compagnon font vingt fois ce nombre de paves a dessiner. Le plafond est
 * annonce dans le contrat passe au fournisseur des modeles
 * (PROMPT-MODELES-3D.md) et verifie a la lecture, pas seulement en test —
 * un modele ajoute a la main echapperait au test.
 */
/* Quatorze : le dragonnet en compte treize — corps, ventre, tete, museau,
   deux cornes, deux ailes, quatre pattes, queue. Le plafond de douze datait
   des silhouettes abstraites, qui n'avaient ni museau ni oreilles. Un animal
   reconnaissable coute quelques boites de plus, et c'est le prix demande. */
const BOITES_MAX = 16;

/** Cote de l'atlas attendu. Les ModelPart de Minecraft lisent cette taille. */
const ATLAS = 64;

/**
 * Silhouette retenue pour chaque style.
 *
 * Le choix est esthetique, pas economique : les trois silhouettes coutent le
 * meme prix, puisque le prix vient du croisement categorie x style. On prend
 * donc celle que l'humeur du style appelle.
 */
const SILHOUETTE_PAR_STYLE = {
  emerald:   "renard",      // vif, et le vert lui va
  forest:    "loup",        // le sous-bois a son predateur
  fire:      "renard",      // roux de naissance
  ice:       "manchot",     // le seul qui vit vraiment dans la glace
  dragon:    "dragonnet",   // il n'y avait pas a chercher
  galaxy:    "esprit",      // rien de terrestre
  crystal:   "axolotl",     // branchies et transparence
  shadow:    "loup",        // l'ombre a une silhouette connue
  rainbow:   "axolotl",     // le plus bariole des amphibiens
  lightning: "renard",      // rapide
  neon:      "chat",        // enseigne de nuit, demarche de chat
  nature:    "lapin",       // la seve, les herbes, les oreilles
  sakura:    "chat",        // petales et pattes de velours
  mystic:    "hibou",       // le regard qui sait
  cyber:     "dragonnet",   // chassis a ailes
  ocean:     "axolotl",     // il n'en sort jamais
};

/**
 * Identifiant du modele retenu pour un article du catalogue.
 *
 * @param {string} idArticle  « pets.emerald », tel que le catalogue le nomme
 * @returns {string|null}     « pets.emerald.guardian », ou null si l'article
 *                            n'est pas un compagnon ou n'a pas de silhouette
 */
function idModele(idArticle) {
  if (typeof idArticle !== "string") return null;
  const parts = idArticle.split(".");
  if (parts.length !== 2 || parts[0] !== "pets") return null;
  const silhouette = SILHOUETTE_PAR_STYLE[parts[1]];
  if (!silhouette) return null;
  return "pets." + parts[1] + "." + silhouette;
}

/** Chemin du fichier de modele sur le disque. */
function chemin(idModele_) {
  return path.join(DOSSIER, idModele_ + ".json");
}

/** Chemin de l'atlas sur le disque. */
function cheminAtlas(idModele_) {
  return path.join(DOSSIER, idModele_ + "_atlas.png");
}

/**
 * Les six zones du depliage « Box UV » d'une boite, dans l'atlas.
 *
 * Une boite (w, h, d) posee a (u, v) occupe 2(d+w) de large et (d+h) de
 * haut. C'est la convention de Minecraft — celle que `limbUV` applique dans
 * renderer/character-viewer.js pour les parties du corps depuis toujours, et
 * celle qui a ete imposee au fournisseur des modeles. Trois endroits disent
 * donc la meme chose ; tests/modeles-compagnons.test.js verifie qu'ils ne
 * divergent pas, parce que deux moities justes qui ne se rejoignent pas est
 * le defaut favori de ce depot.
 *
 * @returns {Array<[string, number, number, number, number]>} nom, x, y, w, h
 */
function zonesDepliage(u, v, w, h, d) {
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
 * Verifie qu'un modele est utilisable, et dit pourquoi il ne l'est pas.
 *
 * Un modele casse ne doit pas faire tomber l'apercu : le joueur perdrait la
 * boutique entiere pour un fichier. L'appelant retombe sur le plan plat,
 * qui n'est pas beau mais qui existe.
 *
 * @returns {string|null} le motif du refus, ou null si le modele est bon
 */
function motifDeRefus(m) {
  if (!m || typeof m !== "object") return "ce n'est pas un objet";
  if (typeof m.id !== "string" || !m.id) return "id absent";
  if (!m.atlas || m.atlas.largeur !== ATLAS || m.atlas.hauteur !== ATLAS) {
    return "atlas attendu " + ATLAS + "x" + ATLAS;
  }
  if (!Array.isArray(m.boites) || m.boites.length === 0) return "aucune boite";
  if (m.boites.length > BOITES_MAX) {
    return m.boites.length + " boites pour un plafond de " + BOITES_MAX;
  }

  const occupe = new Set();
  for (const b of m.boites) {
    const entier3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isInteger);
    if (!entier3(b.origine)) return "origine non entiere sur « " + b.nom + " »";
    if (!entier3(b.taille)) return "taille non entiere sur « " + b.nom + " »";
    if (!Array.isArray(b.uv) || b.uv.length !== 2 || !b.uv.every(Number.isInteger)) {
      return "uv non entier sur « " + b.nom + " »";
    }
    if (!b.taille.every((t) => t >= 1)) return "taille nulle sur « " + b.nom + " »";

    const [w, h, d] = b.taille;
    const [u, v] = b.uv;
    for (const [face, x0, y0, zw, zh] of zonesDepliage(u, v, w, h, d)) {
      if (x0 < 0 || y0 < 0 || x0 + zw > ATLAS || y0 + zh > ATLAS) {
        return "la face " + face + " de « " + b.nom + " » sort de l'atlas";
      }
      /* Deux faces sur les memes pixels : l'une des deux porte le dessin de
         l'autre. Ca ne plante pas, ca ne se voit qu'a l'ecran, et c'est
         exactement ce qu'il faut refuser avant d'y arriver. */
      for (let y = y0; y < y0 + zh; y++) {
        for (let x = x0; x < x0 + zw; x++) {
          const clef = x + "," + y;
          if (occupe.has(clef)) {
            return "« " + b.nom + " »/" + face + " recouvre une autre face en ("
                 + x + "," + y + ")";
          }
          occupe.add(clef);
        }
      }
    }
  }
  return null;
}

/**
 * Lit le modele d'un article de la boutique.
 *
 * @param {string} idArticle  « pets.emerald »
 * @param {object} [io]       crochet de lecture, pour les tests
 * @returns {{ok: true, id: string, modele: object, atlas: string}
 *          |{ok: false, error: string}}
 *
 * `atlas` est un chemin RELATIF A renderer/, pas un chemin disque : c'est le
 * renderer qui charge l'image, et il la charge par URL. Lui renvoyer un
 * chemin Windows absolu donnait une texture introuvable et un compagnon noir.
 */
function lire(idArticle, io = fs) {
  const id = idModele(idArticle);
  if (!id) return { ok: false, error: "aucun modele pour « " + idArticle + " »" };

  let brut;
  try {
    brut = io.readFileSync(chemin(id), "utf8");
  } catch (e) {
    return { ok: false, error: "modele illisible : " + e.message };
  }

  let m;
  try {
    m = JSON.parse(brut);
  } catch (e) {
    return { ok: false, error: "modele mal forme : " + e.message };
  }

  const motif = motifDeRefus(m);
  if (motif) return { ok: false, error: "modele refuse (" + motif + ")" };

  if (!io.existsSync(cheminAtlas(id))) {
    return { ok: false, error: "atlas absent pour « " + id + " »" };
  }

  return { ok: true, id, modele: m, atlas: "../assets/cosmetics/pets/" + id + "_atlas.png" };
}

/** Tous les modeles presents sur le disque, par identifiant. */
function inventaire(io = fs) {
  let fichiers;
  try {
    fichiers = io.readdirSync(DOSSIER);
  } catch {
    return [];
  }
  return fichiers
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5))
    .sort();
}

module.exports = {
  ATLAS,
  BOITES_MAX,
  DOSSIER,
  SILHOUETTES,
  SILHOUETTE_PAR_STYLE,
  chemin,
  cheminAtlas,
  idModele,
  inventaire,
  lire,
  motifDeRefus,
  zonesDepliage,
};
