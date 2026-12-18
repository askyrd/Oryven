"use strict";

/*
 * Les effets des capes animees.
 *
 * Une cape animee est une cape illustree DONT LES COULEURS BOUGENT : un reflet
 * qui la traverse, un battement de lumiere, des etoiles qui scintillent, un
 * drapeau qui ondule. Le dessin reste celui de la cape de base ; seul le
 * traitement par image change. C'est ce qui permet d'en offrir une douzaine
 * sans redessiner douze fois — et sans qu'une animation ne trahisse la cape
 * dont elle vient.
 *
 * Chaque effet est une fonction PURE et DETERMINISTE : memes entrees, memes
 * pixels. Les planches sont donc reproductibles (tools/make-cape-anim.js), et
 * l'apercu du launcher calcule les memes images que le jeu affichera.
 *
 * Geometrie. Une texture de cape fait 64 x 32. Le dos visible est la face
 * exterieure, 10 x 16 pixels posee en (1, 1). Les effets raisonnent en
 * coordonnees de CETTE face (u de gauche a droite, v de haut en bas, de 0 a
 * 1), pour que tous les morceaux de la texture (dos, interieur, tranches)
 * suivent le meme mouvement.
 */

const FACE = { x: 1, y: 1, l: 10, h: 16 };

const borne = (v, a, b) => (v < a ? a : v > b ? b : v);
const octet = (v) => borne(Math.round(v), 0, 255);

/** Un nombre pseudo-aleatoire stable dans [0, 1[, tire de trois entiers. */
function hasard(a, b, c) {
  let h = (Math.imul(a + 1, 374761393) ^ Math.imul(b + 1, 668265263) ^ Math.imul(c + 1, 2147483647)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const melange = (c, vers, k) => octet(c + (vers - c) * k);

function enTSL(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h;
  if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function deTSL(h, s, l) {
  if (s === 0) { const v = octet(l * 255); return [v, v, v]; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [octet(f(h + 1 / 3) * 255), octet(f(h) * 255), octet(f(h - 1 / 3) * 255)];
}

/**
 * Les effets : chacun donne le nombre d'images, leur duree, et la couleur
 * d'un pixel a l'image `i` sur `n`.
 *
 * `px(r, g, b, u, v, t, x, y, i)` -> [r, g, b]. `t` est la phase, de 0 a 1,
 * et la boucle se referme : l'image `n` serait l'image 0.
 */
const EFFETS = {
  /* Un reflet en diagonale traverse la cape, puis une pause : le temps de la
     lire telle qu'elle est dessinee. */
  eclat: {
    images: 16, ms: 90,
    px(r, g, b, u, v, t) {
      const position = u * 0.6 + v * 0.4;
      const balayage = t * 2.0 - 0.5;
      const k = Math.max(0, 1 - Math.abs(position - balayage) / 0.17) * 0.6;
      return [melange(r, 255, k), melange(g, 255, k), melange(b, 255, k)];
    },
  },

  /* La cape respire : plus claire, puis plus sombre. */
  pulse: {
    images: 16, ms: 110,
    px(r, g, b, u, v, t) {
      const f = 1 + 0.22 * Math.sin(2 * Math.PI * t);
      return [octet(r * f), octet(g * f), octet(b * f)];
    },
  },

  /* Quelques pixels, toujours les memes, s'allument un instant. */
  scintillement: {
    images: 16, ms: 100,
    px(r, g, b, u, v, t, x, y, i, n) {
      if (hasard(x, y, 0) > 0.14) return [r, g, b];
      const phase = Math.floor(hasard(x, y, 1) * n);
      const ecart = ((i - phase) % n + n) % n;
      const k = ecart === 0 ? 0.85 : ecart === 1 ? 0.45 : ecart === n - 1 ? 0.25 : 0;
      return [melange(r, 255, k), melange(g, 255, k), melange(b, 245, k)];
    },
  },

  /* Des flammes : la lumiere monte le long de la cape, et chaque pixel
     tremble un peu autour de sa couleur. */
  feu: {
    images: 12, ms: 90,
    px(r, g, b, u, v, t, x, y, i) {
      const montee = Math.sin(2 * Math.PI * (t * 2 - v * 1.4));
      const tremble = (hasard(x, y, i) - 0.5) * 0.12;
      const f = 1 + 0.17 * montee + tremble;
      const chaud = 0.05 * montee;
      return [octet(r * f + 255 * Math.max(0, chaud)), octet(g * f), octet(b * f - 255 * Math.max(0, chaud))];
    },
  },

  /* Toutes les teintes defilent. */
  arc: {
    images: 16, ms: 110,
    px(r, g, b, u, v, t) {
      const [h, s, l] = enTSL(r, g, b);
      return deTSL((h + t) % 1, Math.min(1, s * 1.05), l);
    },
  },

  /* Un eclair : deux eclats brefs, puis le calme. */
  flash: {
    images: 16, ms: 80,
    px(r, g, b, u, v, t) {
      const k = (Math.exp(-(((t - 0.12) / 0.045) ** 2)) + 0.65 * Math.exp(-(((t - 0.3) / 0.035) ** 2))) * 0.7;
      return [melange(r, 255, k), melange(g, 255, k), melange(b, 225, k)];
    },
  },

  /* Un drapeau : les lignes glissent de cote, en vague. Voir aussi
     `decalage`, qui deplace les pixels et pas seulement leur couleur. */
  ondulation: {
    images: 16, ms: 100,
    decalage(u, v, t) { return Math.round(1.2 * Math.sin(2 * Math.PI * (t - v * 1.1))); },
    px(r, g, b, u, v, t) {
      const f = 1 + 0.08 * Math.sin(2 * Math.PI * (t - v * 1.1));
      return [octet(r * f), octet(g * f), octet(b * f)];
    },
  },
};

/**
 * L'image `i` d'une texture : { width, height, data } RGBA -> nouvelle copie.
 */
function image(effet, src, i) {
  const e = EFFETS[effet];
  if (!e) throw new Error("effet inconnu : " + effet);
  const n = e.images;
  const t = i / n;
  const sortie = Buffer.from(src.data);
  const w = src.width;

  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < w; x++) {
      const dans = x >= FACE.x && x < FACE.x + FACE.l && y >= FACE.y && y < FACE.y + FACE.h;
      const u = borne((x - FACE.x) / (FACE.l - 1), 0, 1);
      const v = borne((y - FACE.y) / (FACE.h - 1), 0, 1);

      /* Les effets de deplacement ne touchent que la face visible. */
      let sx = x;
      if (e.decalage && dans) {
        sx = borne(x - e.decalage(u, v, t), FACE.x, FACE.x + FACE.l - 1);
      }
      const o = (y * w + sx) * 4;
      const d = (y * w + x) * 4;
      const a = src.data[o + 3];
      if (a === 0) { sortie[d] = sortie[d + 1] = sortie[d + 2] = sortie[d + 3] = 0; continue; }

      const [r, g, b] = e.px(src.data[o], src.data[o + 1], src.data[o + 2], u, v, t, x, y, i, n);
      sortie[d] = r; sortie[d + 1] = g; sortie[d + 2] = b; sortie[d + 3] = a;
    }
  }
  return { width: src.width, height: src.height, data: sortie };
}

/** La planche : toutes les images empilees, de haut en bas. */
function planche(effet, src) {
  const n = EFFETS[effet].images;
  const data = Buffer.alloc(src.width * src.height * n * 4);
  for (let i = 0; i < n; i++) image(effet, src, i).data.copy(data, i * src.width * src.height * 4);
  return { width: src.width, height: src.height * n, data, images: n, ms: EFFETS[effet].ms };
}

/** Le dos visible d'une image, en liste de 160 couleurs « #rrggbb » (null = vide). */
function dos(img) {
  const out = [];
  for (let y = 0; y < FACE.h; y++) {
    for (let x = 0; x < FACE.l; x++) {
      const o = ((FACE.y + y) * img.width + FACE.x + x) * 4;
      out.push(img.data[o + 3] === 0 ? null
        : "#" + [img.data[o], img.data[o + 1], img.data[o + 2]].map((c) => c.toString(16).padStart(2, "0")).join(""));
    }
  }
  return out;
}

/** Une vignette SVG de 10 x 16 depuis `dos()`, rectangles fusionnes comme buildPixelIcon. */
function svgDuDos(couleurs) {
  const L = FACE.l, H = FACE.h;
  const vu = new Uint8Array(L * H);
  const rects = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < L; x++) {
      if (vu[y * L + x]) continue;
      const c = couleurs[y * L + x];
      if (c === null) { vu[y * L + x] = 1; continue; }
      let w = 1;
      while (x + w < L && !vu[y * L + x + w] && couleurs[y * L + x + w] === c) w++;
      let h = 1;
      while (y + h < H) {
        let entiere = true;
        for (let k = 0; k < w; k++) {
          if (vu[(y + h) * L + x + k] || couleurs[(y + h) * L + x + k] !== c) { entiere = false; break; }
        }
        if (!entiere) break;
        h++;
      }
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) vu[(y + j) * L + x + i] = 1;
      rects.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`);
    }
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 16" width="30" height="48" shape-rendering="crispEdges">'
    + rects.join("") + "</svg>";
}

module.exports = { EFFETS, FACE, image, planche, dos, svgDuDos };
