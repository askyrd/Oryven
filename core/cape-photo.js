"use strict";

/*
 * Les capes photo : une image du joueur sur le dos d'une cape, qui bouge.
 *
 * ------------------------------------------------------------------------
 * Pourquoi une texture HD
 * ------------------------------------------------------------------------
 *
 * Une cape Minecraft est une texture de 64 x 32, dont le dos visible fait
 * 10 x 16 pixels : une photo y devient une bouillie de seize lignes. Le jeu
 * echantillonne pourtant la texture en coordonnees relatives : une texture
 * huit fois plus grande (512 x 256) se pose exactement au meme endroit, avec
 * un dos de 80 x 128. Les deux mods l'acceptent (AnimationTexture decoupe la
 * planche d'apres sa largeur reelle).
 *
 * ------------------------------------------------------------------------
 * Ce qui bouge
 * ------------------------------------------------------------------------
 *
 * Deux choses par cape, qui bouclent sur le meme cycle :
 *   - un MOUVEMENT de la photo dans son cadre (zoom, balancement,
 *     tremblement, respiration) ;
 *   - un EFFET par-dessus (reflet qui passe, paillettes, cadre arc-en-ciel,
 *     lueur, coeurs qui montent).
 *
 * Tout est deterministe : memes entrees, memes pixels. Le test des capes le
 * verifie en refabriquant les planches et en les comparant au disque.
 */

const K = 8;                      // echelle de la texture : 64 x 32 -> 512 x 256
const LARGEUR = 64 * K, HAUTEUR = 32 * K;
const FACE = { x: 1 * K, y: 1 * K, l: 10 * K, h: 16 * K };          // le dos, vu de derriere
const INTERIEUR = { x: 12 * K, y: 1 * K, l: 10 * K, h: 16 * K };    // la face contre le joueur
const IMAGES = 16;
const MS = 95;
const RATIO = FACE.l / FACE.h;    // 0,625 : un portrait

const borne = (v, a, b) => (v < a ? a : v > b ? b : v);
const octet = (v) => borne(Math.round(v), 0, 255);

/* --- Lecture de la source --------------------------------------------- */

/** Pixel bilineaire, bords recopies. src : { largeur, hauteur, pixels RGBA }. */
function echantillon(src, x, y, sortie) {
  const L = src.largeur, H = src.hauteur, p = src.pixels;
  x = borne(x - 0.5, 0, L - 1); y = borne(y - 0.5, 0, H - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, L - 1), y1 = Math.min(y0 + 1, H - 1);
  const fx = x - x0, fy = y - y0;
  for (let c = 0; c < 3; c++) {
    const a = p[(y0 * L + x0) * 4 + c], b = p[(y0 * L + x1) * 4 + c];
    const d = p[(y1 * L + x0) * 4 + c], e = p[(y1 * L + x1) * 4 + c];
    sortie[c] = (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
  }
}

/** Le cadre de depart dans la source : centre et hauteur, en pixels source. */
function cadre(src, c) {
  const hMax = Math.min(src.hauteur, src.largeur / RATIO);
  const h = hMax * borne(c.cadrage || 1, 0.2, 1);
  const l = h * RATIO;
  const cx = borne((c.fx == null ? 0.5 : c.fx) * src.largeur, l / 2, src.largeur - l / 2);
  const cy = borne((c.fy == null ? 0.5 : c.fy) * src.hauteur, h / 2, src.hauteur - h / 2);
  return { cx, cy, l, h };
}

/* --- Mouvements --------------------------------------------------------- */

const TAU = Math.PI * 2;

/** { echelle, angle, dx, dy } a l'instant t (0..1), dx/dy en fraction du cadre. */
const MOUVEMENTS = {
  zoom:       (t) => ({ echelle: 1 + 0.12 * (1 - Math.cos(TAU * t)) / 2, angle: 0, dx: 0, dy: 0 }),
  respire:    (t) => ({ echelle: 1.03 + 0.03 * Math.sin(TAU * t), angle: 0, dx: 0, dy: 0.01 * Math.sin(TAU * t) }),
  balance:    (t) => ({ echelle: 1.1, angle: 0.06 * Math.sin(TAU * t), dx: 0.02 * Math.sin(TAU * t), dy: 0 }),
  tremble:    (t) => ({ echelle: 1.08, angle: 0.012 * Math.sin(TAU * 4 * t), dx: 0.018 * Math.sin(TAU * 3 * t), dy: 0.014 * Math.cos(TAU * 5 * t) }),
};

/* --- Effets ------------------------------------------------------------ */

/* Un generateur pseudo-aleatoire a graine : les paillettes tombent toujours
   au meme endroit pour une cape donnee. */
function alea(graine) {
  let s = 0;
  for (const ch of String(graine)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function teinte(h, s, v) {
  const i = Math.floor(h * 6) % 6, f = h * 6 - Math.floor(h * 6);
  const p = v * (1 - s), q = v * (1 - f * s), r = v * (1 - (1 - f) * s);
  const [R, G, B] = [[v, r, p], [q, v, p], [p, v, r], [p, q, v], [r, p, v], [v, p, q]][i];
  return [R * 255, G * 255, B * 255];
}

function melanger(face, x, y, couleur, force) {
  if (x < 0 || y < 0 || x >= FACE.l || y >= FACE.h || force <= 0) return;
  const o = (y * FACE.l + x) * 3;
  const f = Math.min(1, force);
  for (let c = 0; c < 3; c++) face[o + c] = face[o + c] * (1 - f) + couleur[c] * f;
}

/** Le pourtour du dos, epaisseur e : appelle f(x, y, position 0..1 le long du bord). */
function pourtour(e, f) {
  const per = 2 * (FACE.l + FACE.h);
  for (let y = 0; y < FACE.h; y++) {
    for (let x = 0; x < FACE.l; x++) {
      const d = Math.min(x, y, FACE.l - 1 - x, FACE.h - 1 - y);
      if (d >= e) continue;
      let pos;
      if (y <= d) pos = x;
      else if (x >= FACE.l - 1 - d) pos = FACE.l + y;
      else if (y >= FACE.h - 1 - d) pos = FACE.l + FACE.h + (FACE.l - 1 - x);
      else pos = 2 * FACE.l + FACE.h + (FACE.h - 1 - y);
      f(x, y, pos / per, d);
    }
  }
}

const COEUR = [
  ".##.##.",
  "#######",
  "#######",
  ".#####.",
  "..###..",
  "...#...",
];

const EFFETS = {
  /* Un reflet passe en diagonale, puis la cape se repose. */
  reflet(face, t, c) {
    const pos = -0.45 + 1.9 * t;
    for (let y = 0; y < FACE.h; y++) {
      for (let x = 0; x < FACE.l; x++) {
        const d = (x / FACE.l) * 0.6 + (y / FACE.h) * 0.4;
        const k = 1 - Math.abs(d - pos) / 0.09;
        if (k > 0) melanger(face, x, y, [255, 255, 255], 0.55 * k);
      }
    }
    cadreUni(face, c.couleur, 3);
  },

  /* Des etoiles a quatre branches s'allument tour a tour. */
  paillettes(face, t, c) {
    const r = alea(c.style);
    for (let n = 0; n < 9; n++) {
      const x = Math.floor(8 + r() * (FACE.l - 16)), y = Math.floor(8 + r() * (FACE.h - 16));
      const phase = r();
      const b = Math.pow(Math.max(0, Math.sin(TAU * (t + phase))), 3);
      if (b <= 0.02) continue;
      const coul = c.paillettes || [255, 196, 40];
      const bras = 2 + Math.round(3 * b);
      melanger(face, x, y, coul, b);
      for (let k = 1; k <= bras; k++) {
        const f = b * (1 - k / (bras + 1));
        melanger(face, x + k, y, coul, f); melanger(face, x - k, y, coul, f);
        melanger(face, x, y + k, coul, f); melanger(face, x, y - k, coul, f);
      }
    }
    cadreUni(face, c.couleur, 3);
  },

  /* Un cadre arc-en-ciel qui tourne autour de la photo. */
  arc(face, t) {
    pourtour(5, (x, y, pos) => melanger(face, x, y, teinte((pos * 2 + t) % 1, 0.85, 1), 0.95));
  },

  /* Un cadre colore qui respire, et la photo avec lui. */
  lueur(face, t, c) {
    const k = 0.5 + 0.5 * Math.sin(TAU * t);
    const coul = c.couleur;
    for (let i = 0; i < face.length; i++) face[i] = face[i] * (0.94 + 0.1 * k);
    pourtour(7, (x, y, _pos, d) => melanger(face, x, y, coul, (1 - d / 7) * (0.45 + 0.55 * k)));
  },

  /* Des coeurs qui montent du bas de la cape. */
  coeurs(face, t, c) {
    const coul = c.paillettes || [255, 105, 160];
    for (let n = 0; n < 4; n++) {
      const u = (t + n / 4) % 1;
      const x0 = Math.round([14, 50, 30, 62][n] - 7);
      const y0 = Math.round(FACE.h - 10 - u * (FACE.h + 4));
      const f = u < 0.15 ? u / 0.15 : u > 0.8 ? (1 - u) / 0.2 : 1;
      for (let yy = 0; yy < COEUR.length; yy++) {
        for (let xx = 0; xx < COEUR[yy].length; xx++) {
          if (COEUR[yy][xx] !== "#") continue;
          for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) melanger(face, x0 + xx * 2 + a, y0 + yy * 2 + b, coul, 0.9 * f);
        }
      }
    }
    cadreUni(face, c.couleur, 3);
  },
};

function cadreUni(face, couleur, e) {
  pourtour(e, (x, y) => melanger(face, x, y, couleur, 1));
}

/* --- La texture --------------------------------------------------------- */

/** Le dos a l'instant `i` : Float32Array RGB de FACE.l x FACE.h. */
function face(src, c, i) {
  const t = i / IMAGES;
  const m = (MOUVEMENTS[c.mouvement] || MOUVEMENTS.respire)(t);
  const cd = cadre(src, c);
  const out = new Float32Array(FACE.l * FACE.h * 3);
  const px = [0, 0, 0];
  const cos = Math.cos(m.angle), sin = Math.sin(m.angle);
  /* Sur-echantillonnage 3 x 3 : une source de 736 pixels reduite a 80 sans
     moyenne scintillerait d'une image a l'autre. */
  const pas = Math.max(1, Math.min(3, Math.round(cd.l / FACE.l)));
  for (let v = 0; v < FACE.h; v++) {
    for (let u = 0; u < FACE.l; u++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < pas; sy++) {
        for (let sx = 0; sx < pas; sx++) {
          const nx = (u + (sx + 0.5) / pas) / FACE.l - 0.5;
          const ny = (v + (sy + 0.5) / pas) / FACE.h - 0.5;
          /* Rotation exprimee en pixels du dos, pour qu'elle ne deforme pas. */
          const ax = nx * FACE.l, ay = ny * FACE.h;
          const rx = (ax * cos + ay * sin) / FACE.l, ry = (-ax * sin + ay * cos) / FACE.h;
          echantillon(src, cd.cx + (rx / m.echelle + m.dx) * cd.l, cd.cy + (ry / m.echelle + m.dy) * cd.h, px);
          r += px[0]; g += px[1]; b += px[2];
        }
      }
      const o = (v * FACE.l + u) * 3, n = pas * pas;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
    }
  }
  const e = EFFETS[c.effet];
  if (e) e(out, t, c);
  return out;
}

/** Une image de la texture 512 x 256 (RGBA), a l'instant `i`. */
function image(src, c, i) {
  const data = Buffer.alloc(LARGEUR * HAUTEUR * 4);
  const f = face(src, c, i);
  const bord = c.couleur;
  const poser = (x, y, rgb, a = 255) => {
    const o = (y * LARGEUR + x) * 4;
    data[o] = octet(rgb[0]); data[o + 1] = octet(rgb[1]); data[o + 2] = octet(rgb[2]); data[o + 3] = a;
  };
  /* Le dos. */
  for (let y = 0; y < FACE.h; y++) {
    for (let x = 0; x < FACE.l; x++) {
      const o = (y * FACE.l + x) * 3;
      poser(FACE.x + x, FACE.y + y, [f[o], f[o + 1], f[o + 2]]);
    }
  }
  /* L'interieur : la photo en miroir, assombrie (c'est l'envers du tissu). */
  for (let y = 0; y < INTERIEUR.h; y++) {
    for (let x = 0; x < INTERIEUR.l; x++) {
      const o = (y * FACE.l + (FACE.l - 1 - x)) * 3;
      poser(INTERIEUR.x + x, INTERIEUR.y + y, [f[o] * 0.45, f[o + 1] * 0.45, f[o + 2] * 0.45]);
    }
  }
  /* Les tranches et le dessus, de la couleur du cadre. */
  const remplir = (x0, y0, l, h) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + l; x++) poser(x, y, bord); };
  remplir(1 * K, 0, 10 * K, 1 * K);        // dessus
  remplir(11 * K, 0, 10 * K, 1 * K);       // dessous
  remplir(0, 1 * K, 1 * K, 16 * K);        // tranche gauche
  remplir(11 * K, 1 * K, 1 * K, 16 * K);   // tranche droite
  return { width: LARGEUR, height: HAUTEUR, data, face: f };
}

/** Toutes les images empilees, comme le mod les attend. */
function planche(src, c) {
  const data = Buffer.alloc(LARGEUR * HAUTEUR * IMAGES * 4);
  const faces = [];
  for (let i = 0; i < IMAGES; i++) {
    const im = image(src, c, i);
    im.data.copy(data, i * LARGEUR * HAUTEUR * 4);
    faces.push(im.face);
  }
  return { width: LARGEUR, height: HAUTEUR * IMAGES, data, images: IMAGES, ms: MS, faces };
}

/** Un dos (Float32 RGB) reduit d'un facteur entier, en RGBA opaque. */
function reduire(f, facteur) {
  const l = FACE.l / facteur, h = FACE.h / facteur;
  const out = Buffer.alloc(l * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < l; x++) {
      const s = [0, 0, 0];
      for (let j = 0; j < facteur; j++) for (let i = 0; i < facteur; i++) {
        const o = ((y * facteur + j) * FACE.l + x * facteur + i) * 3;
        s[0] += f[o]; s[1] += f[o + 1]; s[2] += f[o + 2];
      }
      const n = facteur * facteur, o = (y * l + x) * 4;
      out[o] = octet(s[0] / n); out[o + 1] = octet(s[1] / n); out[o + 2] = octet(s[2] / n); out[o + 3] = 255;
    }
  }
  return { largeur: l, hauteur: h, pixels: out };
}

/** La vignette de la boutique : le dos, en image dans un SVG 10 x 16 (comme les autres capes). */
function svgPhoto(pngBase64, largeur = 80, hauteur = 128) {
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 16" width="' + largeur + '" height="' + hauteur + '">'
    + '<image width="10" height="16" preserveAspectRatio="none" href="data:image/png;base64,' + pngBase64 + '"/></svg>';
}

module.exports = {
  K, LARGEUR, HAUTEUR, FACE, INTERIEUR, IMAGES, MS,
  MOUVEMENTS, EFFETS, cadre, face, image, planche, reduire, svgPhoto,
};
