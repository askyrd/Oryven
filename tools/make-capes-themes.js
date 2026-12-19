"use strict";

/**
 * Genere les capes « themes » depuis tools/capes-themes-src.js :
 *
 *   assets/cosmetics/capes-art/<style>.png   texture Minecraft 64 x 32
 *   core/capes-themes.js                     catalogue (meme forme que
 *                                            core/cape-pack.js)
 *
 * Le patron est celui de tools/make-cape-pack.py, a l'identique : dos
 * dessine, interieur et tranches en degrade tire du haut et du bas du
 * dessin, zone d'elytre transparente. Elles rejoignent donc la famille des
 * capes illustrees (meme dossier de textures, meme categorie) sans rien
 * changer cote mods ni installeur.
 *
 * Usage : node tools/make-capes-themes.js
 */

const fs = require("fs");
const path = require("path");
const io = require("./png-io");
const { THEMES, dessin } = require("./capes-themes-src");

const ROOT = path.join(__dirname, "..");
const TEX = path.join(ROOT, "assets", "cosmetics", "capes-art");
const SORTIE = path.join(ROOT, "core", "capes-themes.js");
const { ALPHABET, CAPES } = require(path.join(ROOT, "core", "cape-pack"));

const W = 64, H = 32;
const BACK = [1, 1, 10, 16], INSIDE = [12, 1, 10, 16], TOP = [1, 0, 10, 1];
const BOTTOM = [11, 0, 10, 1], EDGE_R = [0, 1, 1, 16], EDGE_L = [11, 1, 1, 16];

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hexa = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0").toUpperCase()).join("");
const darken = (c, f) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

function texture(art) {
  const px = Buffer.alloc(W * H * 4);
  const put = (x, y, c) => { const o = (y * W + x) * 4; px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255; };
  const degrade = ([x, y, w, h], haut, bas) => {
    for (let j = 0; j < h; j++) {
      const c = mix(haut, bas, j / Math.max(1, h - 1));
      for (let i = 0; i < w; i++) put(x + i, y + j, c);
    }
  };
  for (let j = 0; j < 16; j++) for (let i = 0; i < 10; i++) put(BACK[0] + i, BACK[1] + j, art[j][i]);
  const moyenne = (ligne) => [0, 1, 2].map((k) => Math.floor(ligne.reduce((s, c) => s + c[k], 0) / ligne.length));
  const haut = moyenne(art[0]), bas = moyenne(art[15]);
  degrade(INSIDE, darken(haut, 0.45), darken(bas, 0.45));
  degrade(EDGE_R, darken(haut, 0.6), darken(bas, 0.6));
  degrade(EDGE_L, darken(haut, 0.6), darken(bas, 0.6));
  degrade(TOP, darken(haut, 0.75), darken(haut, 0.75));
  degrade(BOTTOM, darken(bas, 0.5), darken(bas, 0.5));
  return { largeur: W, hauteur: H, pixels: px };
}

function fabriquer() {
  const pris = new Set(CAPES.map((c) => c.style));
  const entrees = [];
  for (const t of THEMES) {
    if (!/^[a-z0-9]+$/.test(t.style)) throw new Error(t.style + " : identifiant invalide");
    if (pris.has(t.style)) throw new Error(t.style + " : deja pris");
    pris.add(t.style);
    const lignes = dessin(t);
    if (lignes.length !== 16 || lignes.some((l) => l.length !== 10)) {
      throw new Error(t.style + " : le dessin doit faire 16 lignes de 10 ("
        + lignes.map((l) => l.length).join(",") + ")");
    }
    const art = lignes.map((l) => l.split("").map((k) => {
      if (!t.pal[k]) throw new Error(t.style + " : cle « " + k + " » absente de la palette");
      return rgb(t.pal[k]);
    }));

    /* Palette par frequence decroissante puis valeur : ordre total, sortie stable. */
    const comptes = new Map();
    for (const l of art) for (const c of l) { const h = hexa(c); comptes.set(h, (comptes.get(h) || 0) + 1); }
    const palette = [...comptes.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([h]) => h);
    if (palette.length > ALPHABET.length) throw new Error(t.style + " : trop de couleurs");
    const index = new Map(palette.map((h, i) => [h, i]));
    const pixels = art.flat().map((c) => ALPHABET[index.get(hexa(c))]).join("");

    const plat = art.flat();
    const moyen = [0, 1, 2].map((k) => Math.floor(plat.reduce((s, c) => s + c[k], 0) / plat.length));
    const tri = palette.map(rgb).sort((a, b) => lum(a) - lum(b));

    io.ecrire(path.join(TEX, t.style + ".png"), texture(art));
    entrees.push({
      style: t.style, name: t.name, rarity: t.rarity, price: t.price,
      colors: [hexa(tri[0]), hexa(tri[tri.length - 1])],
      average: hexa(moyen), palette, pixels,
    });
  }

  const js = [
    "\"use strict\";",
    "",
    "/* GENERE PAR tools/make-capes-themes.js — NE PAS EDITER A LA MAIN.",
    " *",
    " * Les capes « themes » : dessins originaux, dans tools/capes-themes-src.js.",
    " * Meme forme que core/cape-pack.js (palette + 160 pixels du dos), meme",
    " * dossier de textures (assets/cosmetics/capes-art). */",
    "",
    "const CAPES_THEMES = " + JSON.stringify(entrees, null, 1) + ";",
    "",
    "module.exports = { CAPES_THEMES };",
    "",
  ].join("\n");
  fs.writeFileSync(SORTIE, js);
  return entrees;
}

if (require.main === module) {
  const e = fabriquer();
  console.log(e.length + " capes themes generees");
}

module.exports = { fabriquer, texture };
