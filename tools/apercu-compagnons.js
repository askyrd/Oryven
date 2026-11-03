"use strict";

/**
 * Dessine les compagnons en PNG, pour les JUGER avant de les livrer.
 *
 * ------------------------------------------------------------------------
 * Pourquoi un rendu, et pas une liste de mesures
 * ------------------------------------------------------------------------
 *
 * La passe de visages a tranche la question : un tableau de contrastes
 * disait que les yeux allaient bien, et la planche-contact a montre qu'ils
 * se lisaient comme une encoche. Un chiffre ne dit pas si un renard
 * ressemble a un renard.
 *
 * Ce rendu est volontairement sommaire — projection orthographique, pas de
 * perspective, pas de lumiere — mais il suffit pour ce qu'on lui demande :
 * reconnait-on l'animal ? Le vrai rendu est celui de three.js dans la
 * boutique, et du mod en jeu.
 *
 * ------------------------------------------------------------------------
 * Comment il dessine
 * ------------------------------------------------------------------------
 *
 * Chaque boite est projetee sur le plan voulu, et les boites sont peintes de
 * la plus LOINTAINE a la plus proche — un tri par profondeur, le plus simple
 * des algorithmes de visibilite. Il suffit ici parce que les boites d'un
 * animal ne s'interpenetrent pas.
 *
 * La couleur vient de la face reellement tournee vers l'observateur, lue
 * dans l'atlas : ce qu'on voit est donc ce que l'atlas contient, pas une
 * approximation. Une erreur de depliage se verrait.
 *
 * Usage :
 *   node tools/apercu-compagnons.js                 une planche des 48
 *   node tools/apercu-compagnons.js pets.fire.renard   un seul, en grand
 */

const fs = require("fs");
const path = require("path");
const io = require("./png-io");

const ROOT = path.join(__dirname, "..");
/* `PETS_DIR` permet de regarder un lot d'essai sans toucher aux modeles
   livres — c'est ainsi qu'on juge une refonte avant de l'ecrire. */
const DOSSIER = process.env.PETS_DIR || path.join(ROOT, "assets", "cosmetics", "pets");
const FOND = [26, 28, 32, 255];

/** Les six zones du depliage, comme partout ailleurs dans ce depot. */
function zones(u, v, w, h, d) {
  return {
    dessus:   [u + d, v, w, d],
    dessous:  [u + d + w, v, w, d],
    droite:   [u, v + d, d, h],
    devant:   [u + d, v + d, w, h],
    gauche:   [u + d + w, v + d, d, h],
    derriere: [u + 2 * d + w, v + d, w, h],
  };
}

/**
 * Projette un modele sur une vue, en pixels d'image.
 *
 * `vue` vaut "face" (on regarde le museau, qui est en z negatif) ou "profil"
 * (on regarde le flanc gauche).
 */
function projeter(modele, atlas, vue, zoom) {
  /* Les bornes du modele, pour le cadrer sans le couper. */
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const b of modele.boites) {
    const [ox, oy, oz] = b.origine;
    const [w, h, d] = b.taille;
    const [hx, hy] = vue === "face" ? [ox, oy] : [oz, oy];
    const [hw, hh] = vue === "face" ? [w, h] : [d, h];
    minX = Math.min(minX, hx); maxX = Math.max(maxX, hx + hw);
    minY = Math.min(minY, hy); maxY = Math.max(maxY, hy + hh);
  }

  const largeur = (maxX - minX) * zoom;
  const hauteur = (maxY - minY) * zoom;
  const image = { largeur, hauteur, pixels: Buffer.alloc(largeur * hauteur * 4) };
  const v = io.vue(image);
  for (let y = 0; y < hauteur; y++) for (let x = 0; x < largeur; x++) v.poser(x, y, [0, 0, 0, 0]);

  /* De la boite la plus lointaine a la plus proche. En vue de face
     l'observateur est en z negatif, donc « loin » veut dire z grand. */
  const ordre = [...modele.boites].sort((a, b) => {
    const pa = vue === "face" ? a.origine[2] + a.taille[2] : -a.origine[0];
    const pb = vue === "face" ? b.origine[2] + b.taille[2] : -b.origine[0];
    return pb - pa;
  });

  for (const b of ordre) {
    const [ox, oy, oz] = b.origine;
    const [w, h, d] = b.taille;
    const z = zones(b.uv[0], b.uv[1], w, h, d);
    /* La face tournee vers nous : « devant » en vue de face, « droite » de
       profil — c'est le flanc que le depliage range a gauche du patron. */
    const [zx, zy, zw, zh] = vue === "face" ? z.devant : z.droite;

    const [hx, hy] = vue === "face" ? [ox, oy] : [oz, oy];
    const [hw, hh] = vue === "face" ? [w, h] : [d, h];

    for (let py = 0; py < hh; py++) {
      for (let px = 0; px < hw; px++) {
        /* La texture se lit du haut vers le bas ; le modele a son y vers le
           haut. D'ou l'inversion verticale. */
        const tx = zx + Math.min(px, zw - 1);
        const ty = zy + Math.min(hh - 1 - py, zh - 1);
        const c = atlas.lire(tx, ty);
        if (c[3] === 0) continue;

        const ix = Math.round((hx + px - minX) * zoom);
        const iy = Math.round((maxY - (hy + py) - 1) * zoom);
        for (let dy = 0; dy < zoom; dy++) {
          for (let dx = 0; dx < zoom; dx++) {
            if (v.dedans(ix + dx, iy + dy)) v.poser(ix + dx, iy + dy, c);
          }
        }
      }
    }
  }
  return image;
}

function coller(dest, src, ox, oy) {
  const d = io.vue(dest), s = io.vue(src);
  for (let y = 0; y < src.hauteur; y++) {
    for (let x = 0; x < src.largeur; x++) {
      const c = s.lire(x, y);
      if (c[3] === 0) continue;
      if (d.dedans(ox + x, oy + y)) d.poser(ox + x, oy + y, c);
    }
  }
}

function lire(id) {
  const modele = JSON.parse(fs.readFileSync(path.join(DOSSIER, id + ".json"), "utf8"));
  const atlas = io.vue(io.lire(path.join(DOSSIER, id + "_atlas.png")));
  return { modele, atlas };
}

function principal() {
  const seul = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : null;
  const sortie = process.env.APERCU_SORTIE
    || path.join(require("os").tmpdir(), "apercu-compagnons.png");

  if (seul) {
    const { modele, atlas } = lire(seul);
    const face = projeter(modele, atlas, "face", 12);
    const profil = projeter(modele, atlas, "profil", 12);
    const M = 10;
    const L = face.largeur + profil.largeur + 3 * M;
    const H = Math.max(face.hauteur, profil.hauteur) + 2 * M;
    const planche = { largeur: L, hauteur: H, pixels: Buffer.alloc(L * H * 4) };
    const v = io.vue(planche);
    for (let y = 0; y < H; y++) for (let x = 0; x < L; x++) v.poser(x, y, FOND);
    coller(planche, face, M, H - M - face.hauteur);
    coller(planche, profil, face.largeur + 2 * M, H - M - profil.hauteur);
    io.ecrire(sortie, planche);
    console.log(seul + " — face et profil — " + sortie);
    return;
  }

  const ids = fs.readdirSync(DOSSIER).filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(/\.json$/, "")).sort();

  const ZOOM = 4, COLS = 8, CASE = 20 * ZOOM, M = 4;
  const lignes = Math.ceil(ids.length / COLS);
  const L = COLS * (CASE + M) + M, H = lignes * (CASE + M) + M;
  const planche = { largeur: L, hauteur: H, pixels: Buffer.alloc(L * H * 4) };
  const v = io.vue(planche);
  for (let y = 0; y < H; y++) for (let x = 0; x < L; x++) v.poser(x, y, FOND);

  ids.forEach((id, i) => {
    const { modele, atlas } = lire(id);
    const img = projeter(modele, atlas, "profil", ZOOM);
    const ox = M + (i % COLS) * (CASE + M) + Math.floor((CASE - img.largeur) / 2);
    const oy = M + Math.floor(i / COLS) * (CASE + M) + (CASE - img.hauteur);
    coller(planche, img, ox, oy);
  });

  io.ecrire(sortie, planche);
  console.log(ids.length + " compagnons — " + sortie);
}

if (require.main === module) principal();

module.exports = { projeter, zones };
