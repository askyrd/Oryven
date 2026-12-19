"use strict";

/**
 * Lecture et ecriture de PNG 8 bits RGBA, sans dependance.
 *
 * ------------------------------------------------------------------------
 * Pourquoi un second decodeur dans ce depot
 * ------------------------------------------------------------------------
 *
 * `tests/helpers/png.js` sait deja lire un PNG. Il reste la, et il reste
 * INDEPENDANT de ce fichier — volontairement.
 *
 * Ce module-ci peint les atlas des compagnons. Si le test qui verifie le
 * resultat relisait les images avec le meme decodeur, il verifierait le
 * travail de l'outil avec l'outil : une erreur de lecture commune aux deux
 * passerait inapercue, et le controle le plus fort du depot — l'ensemble des
 * pixels opaques doit egaler le patron du modele — perdrait sa valeur.
 *
 * Deux lectures ecrites separement, comparees sur le meme fichier : c'est la
 * meme regle que pour le depliage Box UV, dont les quatre ecritures sont
 * confrontees a un temoin litteral.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il accepte, et ce qu'il refuse bruyamment
 * ------------------------------------------------------------------------
 *
 * 8 bits par canal, type couleur 6 (RGBA), non entrelace. C'est exactement ce
 * que portent les quarante-huit atlas. Tout le reste leve : un decodeur qui
 * devine sur un format qu'il ne connait pas rend des pixels faux sans le
 * dire, et c'est la pire chose qui puisse arriver a un outil qui REECRIT le
 * fichier qu'il vient de lire.
 */

const fs = require("fs");
const zlib = require("zlib");

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/* CRC32, table calculee une fois. */
const TABLE_CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = TABLE_CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/** Le predicteur de Paeth, tel que la specification le definit. */
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/**
 * @param {string} fichier
 * @returns {{largeur:number, hauteur:number, pixels:Buffer}}
 *   `pixels` fait largeur*hauteur*4 octets, en RGBA.
 */
function lire(fichier) {
  const buf = fs.readFileSync(fichier);
  if (!buf.subarray(0, 8).equals(SIGNATURE)) {
    throw new Error(fichier + " : ce n'est pas un PNG");
  }

  let largeur = 0, hauteur = 0, octetsParPixel = 4;
  const morceauxIdat = [];
  let o = 8;
  while (o + 8 <= buf.length) {
    const taille = buf.readUInt32BE(o);
    const type = buf.toString("ascii", o + 4, o + 8);
    const data = buf.subarray(o + 8, o + 8 + taille);

    if (type === "IHDR") {
      largeur = data.readUInt32BE(0);
      hauteur = data.readUInt32BE(4);
      const profondeur = data[8], couleur = data[9], entrelace = data[12];
      if (profondeur !== 8) throw new Error(fichier + " : " + profondeur + " bits par canal, 8 attendus");
      /* RGBA (6), ou RGB (2) : les photos des capes en photo arrivent sans transparence. */
      if (couleur !== 6 && couleur !== 2) throw new Error(fichier + " : type couleur " + couleur + ", 6 (RGBA) ou 2 (RGB) attendu");
      octetsParPixel = couleur === 6 ? 4 : 3;
      if (entrelace !== 0) throw new Error(fichier + " : entrelace, non pris en charge");
    } else if (type === "IDAT") {
      morceauxIdat.push(data);
    } else if (type === "IEND") {
      break;
    }
    o += 12 + taille;
  }
  if (!largeur || !hauteur) throw new Error(fichier + " : IHDR absent");

  const brut = zlib.inflateSync(Buffer.concat(morceauxIdat));
  const bpp = octetsParPixel;
  const parLigne = largeur * bpp;
  const pixels = Buffer.alloc(hauteur * parLigne);

  /* Defiltrage ligne par ligne. Chaque ligne est precedee d'un octet qui dit
     quel predicteur lui a ete applique. */
  for (let y = 0; y < hauteur; y++) {
    const depart = y * (parLigne + 1);
    const filtre = brut[depart];
    const ligne = brut.subarray(depart + 1, depart + 1 + parLigne);
    const sortie = pixels.subarray(y * parLigne, (y + 1) * parLigne);
    const dessus = y > 0 ? pixels.subarray((y - 1) * parLigne, y * parLigne) : null;

    for (let i = 0; i < parLigne; i++) {
      const gauche = i >= bpp ? sortie[i - bpp] : 0;
      const haut = dessus ? dessus[i] : 0;
      const diagonale = dessus && i >= bpp ? dessus[i - bpp] : 0;
      let v = ligne[i];
      switch (filtre) {
        case 0: break;
        case 1: v = (v + gauche) & 0xff; break;
        case 2: v = (v + haut) & 0xff; break;
        case 3: v = (v + ((gauche + haut) >> 1)) & 0xff; break;
        case 4: v = (v + paeth(gauche, haut, diagonale)) & 0xff; break;
        default: throw new Error(fichier + " : filtre " + filtre + " inconnu a la ligne " + y);
      }
      sortie[i] = v;
    }
  }

  if (bpp === 4) return { largeur, hauteur, pixels };
  const rgba = Buffer.alloc(largeur * hauteur * 4);
  for (let p = 0, q = 0; p < pixels.length; p += 3, q += 4) {
    rgba[q] = pixels[p]; rgba[q + 1] = pixels[p + 1]; rgba[q + 2] = pixels[p + 2]; rgba[q + 3] = 255;
  }
  return { largeur, hauteur, pixels: rgba };
}

function morceau(type, data) {
  const entete = Buffer.alloc(4);
  entete.writeUInt32BE(data.length, 0);
  const corps = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(corps), 0);
  return Buffer.concat([entete, corps, crc]);
}

/**
 * Ecrit un PNG 8 bits RGBA.
 *
 * Toutes les lignes sortent avec le filtre 0 : les atlas font 64x64 et le
 * gain d'un filtrage adaptatif se compte en dizaines d'octets, pour du code
 * qu'il faudrait relire. `level: 9` suffit a rester sous le kilo-octet.
 */
function ecrire(fichier, image, options) {
  fs.writeFileSync(fichier, encoder(image, options));
}

/**
 * Les octets d'un PNG RGBA. `options.filtrer` choisit pour chaque ligne le
 * predicteur qui la compresse le mieux : indispensable pour une photo, inutile
 * (et donc absent par defaut, les fichiers existants ne bougent pas) pour un
 * dessin en aplats.
 */
function encoder({ largeur, hauteur, pixels }, options) {
  const filtrer = !!(options && options.filtrer);
  if (pixels.length !== largeur * hauteur * 4) {
    throw new Error("pixels : " + pixels.length + " octets pour "
                    + largeur + "x" + hauteur + " (" + largeur * hauteur * 4 + " attendus)");
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largeur, 0);
  ihdr.writeUInt32BE(hauteur, 4);
  ihdr[8] = 8;   // bits par canal
  ihdr[9] = 6;   // RGBA
  ihdr[10] = 0;  // compression deflate
  ihdr[11] = 0;  // filtrage standard
  ihdr[12] = 0;  // non entrelace

  const parLigne = largeur * 4;
  const brut = Buffer.alloc(hauteur * (parLigne + 1));
  const essai = Buffer.alloc(parLigne);
  for (let y = 0; y < hauteur; y++) {
    const o = y * (parLigne + 1);
    if (!filtrer) {
      brut[o] = 0;
      pixels.copy(brut, o + 1, y * parLigne, (y + 1) * parLigne);
      continue;
    }
    let meilleur = -1, score = Infinity;
    for (let t = 0; t <= 4; t++) {
      let somme = 0;
      for (let i = 0; i < parLigne; i++) {
        const k = y * parLigne + i;
        const a = i >= 4 ? pixels[k - 4] : 0;
        const b = y > 0 ? pixels[k - parLigne] : 0;
        const c = y > 0 && i >= 4 ? pixels[k - parLigne - 4] : 0;
        const pred = t === 0 ? 0 : t === 1 ? a : t === 2 ? b : t === 3 ? (a + b) >> 1 : paeth(a, b, c);
        const v = (pixels[k] - pred) & 0xff;
        essai[i] = v;
        somme += v < 128 ? v : 256 - v;
      }
      if (somme < score) { score = somme; meilleur = t; essai.copy(brut, o + 1); }
    }
    brut[o] = meilleur;
  }

  return Buffer.concat([
    SIGNATURE,
    morceau("IHDR", ihdr),
    morceau("IDAT", zlib.deflateSync(brut, { level: 9 })),
    morceau("IEND", Buffer.alloc(0)),
  ]);
}

/** Petit acces par coordonnees, pour ne pas calculer l'indice a la main. */
function vue(image) {
  const { largeur, hauteur, pixels } = image;
  const i = (x, y) => (y * largeur + x) * 4;
  return {
    largeur, hauteur, pixels,
    dedans: (x, y) => x >= 0 && y >= 0 && x < largeur && y < hauteur,
    lire: (x, y) => {
      const k = i(x, y);
      return [pixels[k], pixels[k + 1], pixels[k + 2], pixels[k + 3]];
    },
    poser: (x, y, [r, g, b, a = 255]) => {
      const k = i(x, y);
      pixels[k] = r; pixels[k + 1] = g; pixels[k + 2] = b; pixels[k + 3] = a;
    },
  };
}

module.exports = { lire, ecrire, encoder, vue, crc32 };
