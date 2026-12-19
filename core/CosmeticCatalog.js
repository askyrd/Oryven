"use strict";

/**
 * CosmeticCatalog — la bibliotheque de cosmetiques.
 *
 * Le catalogue est construit par croisement de 13 categories et 16 styles,
 * soit 224 pieces. Ce choix n'est pas de la paresse : ecrire 224 entrees a la
 * main garantit des incoherences de prix, des descriptions oubliees et des
 * identifiants en double. Un croisement systematique donne une grille lisible
 * ou chaque piece a sa place, et ajouter un style cree instantanement 14
 * pieces coherentes avec le reste.
 *
 * Les icones sont des SVG construits a la volee. Elles sont donc nettes a
 * toute taille et ne pesent rien : 224 fichiers PNG auraient alourdi
 * l'installateur pour un resultat flou sur ecran haute densite.
 *
 * ------------------------------------------------------------------------
 * Note sur l'equilibre economique
 * ------------------------------------------------------------------------
 *
 * Le gain est de 30 Ory Coins par heure de jeu (40 avec le module Trader).
 *
 * Un premier calibrage placait le catalogue entier a 24 500 OC : un seul code
 * promotionnel l'achetait en totalite, et la boutique perdait tout interet
 * des la premiere minute. Le coefficient a ete releve jusqu'a ce qu'un code
 * represente environ un cinquieme du catalogue.
 *
 *   Commun       70 -  200 OC     14 a  40 heures
 *   Rare        210 -  550 OC     42 a 110 heures
 *   Epique      575 - 1200 OC    115 a 240 heures
 *   Legendaire 1250 - 1950 OC    250 a 390 heures
 *
 * Valeur totale : environ 115 700 OC, soit 23 000 heures pour tout debloquer
 * par le jeu seul. Un code (25 000 OC) en represente 22 %.
 */

/* ---------------------------------------------------------------------- */
/* Categories                                                              */
/* ---------------------------------------------------------------------- */

/* Categorie hors grille.
 *
 * Les 84 capes illustrees ne sont pas un croisement : chacune a son dessin,
 * son prix et sa rarete propres (voir core/cape-pack.js, genere depuis la
 * planche de reference). Les declarer dans CATEGORIES les croiserait avec
 * les seize styles et fabriquerait 84 x 16 pieces qui n'existent pas.
 *
 * Elles vivent donc a cote de la grille, et n'en partagent que l'emplacement :
 * `cape`. On ne porte toujours qu'une cape a la fois.
 */
const CATEGORIE_CAPES_ART = {
  id: "capesart",
  name: "Capes illustrées",
  slot: "cape",
  // Dossier de textures propre : les styles y portent des noms deja pris par
  // la grille (« forest », « ocean »...), et deux fichiers ne peuvent pas se
  // partager un nom dans un meme dossier.
  textureDir: "capes-art",
};

const { CAPES, ALPHABET } = require("./cape-pack");
/* Les capes « themes » : dessins originaux, meme forme, meme dossier. */
const { CAPES_THEMES } = require("./capes-themes");
const Animees = require("./CapesAnimees");
const Effets = require("./cape-effets");
const CapesPhoto = require("./CapesPhoto");
const { svgPhoto } = require("./cape-photo");

/* Les capes animees : meme emplacement que les autres capes (on n'en porte
   qu'une), dossier de textures propre — des planches, pas des images. */
const CATEGORIE_CAPES_ANIM = {
  id: "capesanim",
  name: "Capes animées",
  slot: "cape",
  textureDir: Animees.DOSSIER,
};
const { DESSINS } = require("./capes-classiques");

/* Il y avait une categorie « Capes » de plus, croisee avec les seize styles.
 *
 * Elle produisait seize rectangles unis — « Cape d'un bleu de glacier »,
 * « Cape traversee de braises vives » — dont l'icone etait un degrade a deux
 * couleurs et le rendu en jeu un aplat. A cote, les 84 capes illustrees
 * portent chacune un dessin reel, pixel par pixel (voir buildPixelIcon).
 *
 * Les deux occupaient le meme emplacement et la meme categorie a l'ecran.
 * Le joueur y voyait donc cent pieces dont seize etaient visiblement moins
 * abouties que les autres, sans qu'aucune etiquette ne l'explique. Le
 * proprietaire a tranche : on garde celles qui ont un dessin.
 *
 * Consequence a assumer : une cape unie deja possedee disparait du
 * catalogue. `CosmeticManager` desequipe ce qu'il ne retrouve plus (voir sa
 * methode `oublierPiecesDisparues`), et `CosmeticInstaller.write()` sautait
 * deja les pieces absentes. */
const CATEGORIES = [
  /* Les capes classiques, revenues au catalogue.
   *
   * Elles en etaient sorties — voir plus bas le recit de ce retrait — parce
   * que leur vignette etait un degrade a deux couleurs la ou les capes
   * illustrees montrent leur dessin. Le motif etait juste, et il portait sur
   * la VIGNETTE, pas sur la texture : les seize PNG de assets/cosmetics/capes
   * portent chacun un vrai motif, 372 pixels au patron exact d'une cape
   * Minecraft, de dix-sept a quarante couleurs.
   *
   * Leur vignette montre donc desormais ce dessin, par le meme chemin que les
   * capes illustrees (`buildPixelIcon`). Le defaut qui a justifie le retrait
   * est corrige ; la decision de les republier est celle du proprietaire. */
  { id: "capes",      name: "Capes classiques", slot: "cape",      base: 1.50, icon: "cape" },
  { id: "wings",      name: "Ailes",            slot: "back",      base: 1.85, icon: "wings" },
  { id: "halos",      name: "Auréoles",         slot: "head",      base: 1.40, icon: "halo" },
  { id: "hats",       name: "Chapeaux",         slot: "hat",       base: 0.90, icon: "hat" },
  { id: "particles",  name: "Particules",       slot: "aura",      base: 1.25, icon: "particles" },
  { id: "pets",       name: "Compagnons",       slot: "pet",       base: 2.10, icon: "pet" },
  { id: "emotes",     name: "Émotes",           slot: "emote",     base: 0.75, icon: "emote" },
  { id: "killeffects",name: "Effets d'élimination", slot: "kill",  base: 1.60, icon: "kill" },
  { id: "trails",     name: "Traînées",         slot: "trail",     base: 1.15, icon: "trail" },
  { id: "footsteps",  name: "Empreintes",       slot: "footstep",  base: 0.85, icon: "footstep" },
  { id: "nametags",   name: "Étiquettes",       slot: "nametag",   base: 0.70, icon: "nametag" },
  { id: "crosshairs", name: "Viseurs",          slot: "crosshair", base: 0.55, icon: "crosshair" },
  { id: "backgrounds",name: "Fonds de launcher",slot: "background",base: 1.05, icon: "background" },
  { id: "animations", name: "Animations",       slot: "animation", base: 1.35, icon: "animation" },
];

/* ---------------------------------------------------------------------- */
/* Styles                                                                  */
/* ---------------------------------------------------------------------- */

/**
 * mult  multiplicateur de prix — mesure la rarete du style
 * a / b couleurs principale et secondaire de l'icone
 * mood  fragment de description, accorde au feminin par le generateur
 */
const STYLES = [
  { id: "emerald",   name: "Émeraude",  mult: 1.00, a: "#3FBF7F", b: "#8FE9BE", mood: "d'un vert profond de pierre taillée" },
  { id: "forest",    name: "Forêt",     mult: 0.95, a: "#5C8A4A", b: "#A9C99A", mood: "aux teintes de sous-bois humide" },
  { id: "fire",      name: "Feu",       mult: 1.35, a: "#E8632A", b: "#FFC46B", mood: "traversée de braises vives" },
  { id: "ice",       name: "Glace",     mult: 1.30, a: "#4FA8D8", b: "#BFE6F7", mood: "d'un bleu de glacier" },
  { id: "dragon",    name: "Dragon",    mult: 2.20, a: "#7A2E8E", b: "#D96BEF", mood: "marquée d'écailles anciennes" },
  { id: "galaxy",    name: "Galaxie",   mult: 2.40, a: "#3B2E8C", b: "#9E7FE8", mood: "constellée de poussière d'étoiles" },
  { id: "crystal",   name: "Cristal",   mult: 1.75, a: "#59C7C2", b: "#C9F2F0", mood: "aux facettes translucides" },
  { id: "shadow",    name: "Ombre",     mult: 1.90, a: "#2B2B3A", b: "#6B6B85", mood: "qui absorbe la lumière" },
  { id: "rainbow",   name: "Arc-en-ciel",mult: 2.10, a: "#E8496B", b: "#4FC3E8", mood: "aux couleurs mouvantes" },
  { id: "lightning", name: "Foudre",    mult: 1.80, a: "#E8D14A", b: "#FFF5B0", mood: "parcourue d'arcs électriques" },
  { id: "neon",      name: "Néon",      mult: 1.55, a: "#FF2E88", b: "#2EF0FF", mood: "d'un éclat saturé de nuit urbaine" },
  { id: "nature",    name: "Nature",    mult: 0.90, a: "#6FA83C", b: "#C4E08A", mood: "où court la sève" },
  { id: "sakura",    name: "Sakura",    mult: 1.45, a: "#E87FA8", b: "#FBD6E4", mood: "semée de pétales" },
  { id: "mystic",    name: "Mystique",  mult: 1.95, a: "#6B4FA8", b: "#B9A0E8", mood: "chargée de signes anciens" },
  { id: "cyber",     name: "Cyber",     mult: 1.70, a: "#1FB6A8", b: "#7FF0E4", mood: "quadrillée de circuits" },
  { id: "ocean",     name: "Océan",     mult: 1.20, a: "#2E7FB8", b: "#8FD4EF", mood: "où roule la houle" },
];

/* ---------------------------------------------------------------------- */
/* Rareté et prix                                                          */
/* ---------------------------------------------------------------------- */

const RARITIES = [
  { id: "common",    name: "Commun",     max: 200,  tint: "#8FA099" },
  { id: "rare",      name: "Rare",       max: 550,  tint: "#4FA8D8" },
  { id: "epic",      name: "Épique",     max: 1200, tint: "#B48CD4" },
  { id: "legendary", name: "Légendaire", max: Infinity, tint: "#E8A54A" },
  /* Jamais deduite d un prix (rien ne la atteint : legendary prend tout) : une
     piece n y entre que par sa rarete ecrite. Une seule aujourd hui, la cape
     photo « Hamster exorciste ». */
  { id: "rarissime", name: "Rarissime", max: Infinity, tint: "#E5342F" },
];

const RARISSIME = RARITIES.find((r) => r.id === "rarissime");

function rarityFor(price) {
  return RARITIES.find((r) => price <= r.max);
}

/* Hausse des prix par rarete (decision du 15/12/2026) : les pieces communes
   +10 %, rares et epiques +13 %, legendaires +17 %. La rarete d'une piece est
   toujours calculee sur son prix D'AVANT la hausse : sinon une piece a 195
   passerait a 215, deviendrait « Rare » et prendrait +13 % de plus. La hausse
   change ce qu'on paie, jamais la categorie. Arrondie comme le reste du
   catalogue (voir priceFor), pour que les prix restent des valeurs rondes. */
const HAUSSE_PAR_RARETE = { common: 0.10, rare: 0.13, epic: 0.13, legendary: 0.17 };

function pasPrix(raw) {
  return raw < 100 ? 5 : raw < 500 ? 10 : raw < 1500 ? 25 : 50;
}

function majorer(prix, rarityId) {
  const raw = prix * (1 + (HAUSSE_PAR_RARETE[rarityId] || 0));
  const pas = pasPrix(raw);
  return Math.max(prix, Math.round(raw / pas) * pas);
}

/* ---------------------------------------------------------------------- */
/* Visibilité en boutique                                                  */
/* ---------------------------------------------------------------------- */

/**
 * Emplacements VISIBLES dans les vitrines (boutique et cosmétiques, launcher
 * comme en jeu). Décision du propriétaire (10/12/2026) : ne montrer que les
 * capes, le temps que le reste soit fini.
 *
 * C'est un masque d'AFFICHAGE, pas une amputation du catalogue : `buildCatalog`
 * reste complet, la possession n'est pas touchée, une pièce déjà équipée
 * continue de se porter. Seules les vitrines (ShopManager.list/meta/icons) s'y
 * réfèrent, et rien ne se perd le jour où on rouvre une catégorie : il suffit
 * d'ajouter son emplacement ici.
 */
const SLOTS_VISIBLES = new Set(["cape"]);

/** Cette pièce se montre-t-elle dans les vitrines ? */
function pieceVisible(item) {
  return !!item && SLOTS_VISIBLES.has(item.slot);
}

/**
 * Prix d'une piece.
 *
 * Produit du poids de la categorie et de celui du style, arrondi a une
 * valeur ronde. Un prix comme 347 donne l'impression d'un tirage au sort ;
 * 350 se retient et se compare.
 */
function priceFor(cat, style) {
  const raw = 160 * cat.base * style.mult * style.mult;

  const step = raw < 100 ? 5 : raw < 500 ? 10 : raw < 1500 ? 25 : 50;
  return Math.max(25, Math.round(raw / step) * step);
}

/* ---------------------------------------------------------------------- */
/* Icônes                                                                  */
/* ---------------------------------------------------------------------- */

/** Silhouettes par catégorie, dessinées dans une boîte 24×24. */
const SHAPES = {
  cape:       'M7 3h10l-1.5 15L12 21l-3.5-3z',
  wings:      'M12 7v11M12 9C9 5 5 4 2 5c1 5 4 8 10 9M12 9c3-4 7-5 10-4-1 5-4 8-10 9z',
  halo:       'M12 5c4.4 0 8 1.6 8 3.5S16.4 12 12 12s-8-1.6-8-3.5S7.6 5 12 5z',
  hat:        'M12 3l6 5-1 2H7L6 8zM4 12h16v2H4z',
  particles:  'M12 4l1.4 3.6L17 9l-3.6 1.4L12 14l-1.4-3.6L7 9l3.6-1.4zM18 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8zM6 15l.6 1.5 1.5.6-1.5.6L6 19.8l-.6-1.5L3.9 17.7l1.5-.6z',
  pet:        'M8 8a2 2 0 110 4 2 2 0 010-4zm8 0a2 2 0 110 4 2 2 0 010-4zM6 14h12v3a3 3 0 01-3 3H9a3 3 0 01-3-3z',
  emote:      'M12 3a9 9 0 100 18 9 9 0 000-18zM9 10h1.5v1.5H9zm4.5 0H15v1.5h-1.5zM8 14h8a4 4 0 01-8 0z',
  kill:       'M4 4l7 7-7 7 2 2 7-7 7 7 2-2-7-7 7-7-2-2-7 7-7-7z',
  trail:      'M3 17c4 0 5-3 8-3s4 3 8 3M3 12c4 0 5-3 8-3s4 3 8 3',
  footstep:   'M8 4c1.7 0 2.5 1.6 2.5 3.5S9.7 12 8 12s-2.5-1.6-2.5-4.5S6.3 4 8 4zm8 6c1.7 0 2.5 1.6 2.5 3.5S17.7 18 16 18s-2.5-1.6-2.5-4.5S14.3 10 16 10z',
  nametag:    'M3 7h13l5 5-5 5H3zM17 11h2v2h-2z',
  crosshair:  'M12 2v6M12 16v6M2 12h6M16 12h6M12 10.5a1.5 1.5 0 110 3 1.5 1.5 0 010-3z',
  background: 'M3 5h18v14H3zM3 15l5-5 4 4 3-3 6 6z',
  animation:  'M5 4h14v3H5zM5 17h14v3H5zM9 9l7 3-7 3z',
};

/**
 * Construit l'icone SVG d'une piece.
 *
 * Les traits ouverts (ailes, traînée, viseur) doivent etre traces et non
 * remplis, sinon la forme se referme en tache. La liste ci-dessous distingue
 * les deux familles.
 */
const STROKED = new Set(["wings", "trail", "crosshair", "particles"]);

function buildIcon(cat, style) {
  const shape = SHAPES[cat.icon] || SHAPES.cape;
  const gid = `g_${cat.id}_${style.id}`;
  const stroked = STROKED.has(cat.icon);

  const paint = stroked
    ? `fill="none" stroke="url(#${gid})" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"`
    : `fill="url(#${gid})"`;

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="48" height="48">',
    "<defs>",
    `<linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1">`,
    `<stop offset="0" stop-color="${style.a}"/>`,
    `<stop offset="1" stop-color="${style.b}"/>`,
    "</linearGradient>",
    "</defs>",
    `<path d="${shape}" ${paint}/>`,
    "</svg>",
  ].join("");
}

/* ---------------------------------------------------------------------- */
/* Construction                                                            */
/* ---------------------------------------------------------------------- */

/** Formes du nom de catégorie au singulier, pour des libellés corrects. */
const SINGULAR = {
  capes: "Cape", wings: "Ailes", halos: "Auréole", hats: "Chapeau",
  particles: "Particules", pets: "Compagnon", emotes: "Émote",
  killeffects: "Élimination", trails: "Traînée", footsteps: "Empreintes",
  nametags: "Étiquette", crosshairs: "Viseur", backgrounds: "Fond",
  animations: "Animation",
};

/**
 * Icone d'une cape illustree : son dessin reel, en SVG.
 *
 * Les icones de la grille sont des silhouettes teintees — suffisant pour une
 * cape « Feu » qui n'est qu'un degrade. Ici le dessin EST la piece : montrer
 * une silhouette generique reviendrait a vendre quatre-vingt-quatre fois la
 * meme vignette.
 *
 * Les pixels voisins de meme couleur sont fusionnes en rectangles — en
 * DEUX dimensions, pas seulement par ligne.
 *
 * Ce n'est pas une coquetterie. La boutique n'a pas de pagination : elle
 * affiche les 396 pieces, et se redessine a chaque frappe dans la recherche.
 * Avec une fusion ligne par ligne, les 84 capes illustrees apportaient a
 * elles seules plus de dix mille rectangles a reconstruire a chaque fois.
 * La fusion en deux dimensions les divise par trois, sans rien changer au
 * rendu : un rectangle plein reste un rectangle plein.
 */
function buildPixelIcon(cape) {
  const L = 10, H = 16;
  const vu = new Uint8Array(L * H);
  const rects = [];

  const couleurAt = (x, y) => cape.pixels[y * L + x];

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < L; x++) {
      if (vu[y * L + x]) continue;
      const c = couleurAt(x, y);

      // Largeur : on etend vers la droite tant que la couleur tient.
      let w = 1;
      while (x + w < L && !vu[y * L + x + w] && couleurAt(x + w, y) === c) w++;

      // Hauteur : on n'etend vers le bas que si la bande ENTIERE correspond.
      // Une bande partielle laisserait des trous a recouvrir ensuite.
      let h = 1;
      while (y + h < H) {
        let entiere = true;
        for (let k = 0; k < w; k++) {
          if (vu[(y + h) * L + x + k] || couleurAt(x + k, y + h) !== c) { entiere = false; break; }
        }
        if (!entiere) break;
        h++;
      }

      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) vu[(y + j) * L + x + i] = 1;
      }

      const couleur = cape.palette[ALPHABET.indexOf(c)];
      rects.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${couleur}"/>`);
    }
  }

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 16" width="30" height="48"',
    ' shape-rendering="crispEdges">',
    rects.join(""),
    "</svg>",
  ].join("");
}

/** Les capes illustrees (planche + themes), sous la forme attendue par la boutique. */
function buildCapePack() {
  return CAPES.concat(CAPES_THEMES).map((cape) => {
    const rarity = RARITIES.find((r) => r.id === cape.rarity) || RARITIES[0];
    return {
      id: `${CATEGORIE_CAPES_ART.id}.${cape.style}`,
      name: cape.name,
      category: CATEGORIE_CAPES_ART.id,
      categoryName: CATEGORIE_CAPES_ART.name,
      slot: CATEGORIE_CAPES_ART.slot,
      textureDir: CATEGORIE_CAPES_ART.textureDir,
      style: cape.style,
      styleName: cape.name.replace(/^Cape /, ""),
      description: `Cape illustrée : ${cape.name.replace(/^Cape /, "").toLowerCase()}.`,
      price: majorer(cape.price, rarity.id),
      rarity: rarity.id,
      rarityName: rarity.name,
      rarityTint: rarity.tint,
      colors: cape.colors,
      icon: buildPixelIcon(cape),
    };
  });
}

/** Les capes animees : la cape de base + un effet. Voir core/CapesAnimees.js. */
function buildAnimatedPack() {
  return Animees.ANIMEES.map((a) => {
    const base = CAPES.find((c) => c.style === a.base);
    if (!base) throw new Error("cape animee : cape de base inconnue « " + a.base + " »");
    const effet = Effets.EFFETS[a.effet];
    if (!effet) throw new Error("cape animee : effet inconnu « " + a.effet + " »");
    const rarity = RARITIES.find((r) => r.id === a.rarity) || RARITIES[0];
    const style = Animees.styleDe(a.base);
    const nom = base.name.replace(/^Cape /, "");
    return {
      id: `${CATEGORIE_CAPES_ANIM.id}.${style}`,
      name: `Cape ${nom} animée`,
      category: CATEGORIE_CAPES_ANIM.id,
      categoryName: CATEGORIE_CAPES_ANIM.name,
      slot: CATEGORIE_CAPES_ANIM.slot,
      textureDir: CATEGORIE_CAPES_ANIM.textureDir,
      style,
      styleName: nom,
      description: `Cape animée : ${nom.toLowerCase()}.`,
      /* Le prix suit l ancienne rarete (la hausse ne change pas) ; l affichage
         est « Rarissime » pour TOUTES les capes animees (demande du 19/12/2026). */
      price: majorer(a.prix, rarity.id),
      rarity: RARISSIME.id,
      rarityName: RARISSIME.name,
      rarityTint: RARISSIME.tint,
      colors: base.colors,
      /* La vignette est la cape de base : l'image 0 de chaque effet est celle
         d'une cape au repos, a peu de chose pres. Les images suivantes ne
         partent qu'a la demande (voir CapesAnimees.apercu). */
      icon: buildPixelIcon(base),
      animation: { images: effet.images, ms: effet.ms },
    };
  });
}

/** Les capes photo animees : voir core/CapesPhoto.js. Prix fixes, sans majoration. */
function buildPhotoPack() {
  return CapesPhoto.PHOTOS.map((p) => {
    /* Toutes les capes animees sont « Rarissime » (demande du 19/12/2026). */
    const rarity = RARISSIME;
    const style = CapesPhoto.styleDe(p.id);
    const ap = CapesPhoto.apercu(style);
    return {
      id: `${CATEGORIE_CAPES_ANIM.id}.${style}`,
      name: `Cape ${p.nom}`,
      category: CATEGORIE_CAPES_ANIM.id,
      categoryName: CATEGORIE_CAPES_ANIM.name,
      slot: CATEGORIE_CAPES_ANIM.slot,
      textureDir: CATEGORIE_CAPES_ANIM.textureDir,
      style,
      styleName: p.nom,
      description: `Cape animée : ${p.nom.toLowerCase()}.`,
      price: p.prix,
      rarity: rarity.id,
      rarityName: rarity.name,
      rarityTint: rarity.tint,
      colors: ["#" + p.couleur.map((c) => c.toString(16).padStart(2, "0")).join("")],
      photo: true,
      /* La vignette est la photo du dos, en image dans un SVG 10 x 16 : la
         boutique et l'apercu 3D la traitent comme les autres capes. */
      icon: ap ? svgPhoto(ap.icone) : "",
      animation: ap ? { images: ap.images, ms: ap.ms } : undefined,
    };
  });
}

function buildCatalog() {
  const items = [];

  for (const cat of CATEGORIES) {
    for (const style of STYLES) {
      const prixDeBase = priceFor(cat, style);
      const rarity = rarityFor(prixDeBase);
      const price = majorer(prixDeBase, rarity.id);

      items.push({
        id: `${cat.id}.${style.id}`,
        name: `${SINGULAR[cat.id]} ${style.name}`,
        category: cat.id,
        categoryName: cat.name,
        slot: cat.slot,
        style: style.id,
        styleName: style.name,
        description: `${SINGULAR[cat.id]} ${style.mood}.`,
        price,
        rarity: rarity.id,
        rarityName: rarity.name,
        rarityTint: rarity.tint,
        colors: [style.a, style.b],
        /* Les capes classiques portent leur dessin, comme les illustrees :
           une silhouette teintee suffit pour des ailes ou un chapeau, dont
           l'icone EST une silhouette, mais pas pour une cape dont le motif
           est tout ce qu'on achete. C'est ce manque qui les avait fait
           sortir du catalogue. */
        icon: DESSINS[style.id] && cat.id === "capes"
          ? buildPixelIcon(DESSINS[style.id])
          : buildIcon(cat, style),
      });
    }
  }

  return items.concat(buildCapePack(), buildAnimatedPack(), buildPhotoPack());
}

module.exports = {
  CATEGORIES,
  CATEGORIE_CAPES_ART,
  CATEGORIE_CAPES_ANIM,
  STYLES,
  RARITIES,
  SLOTS_VISIBLES,
  pieceVisible,
  buildCatalog,
  buildIcon,
  priceFor,
  rarityFor,
  majorer,
  HAUSSE_PAR_RARETE,
};
