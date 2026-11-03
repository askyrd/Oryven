"use strict";

/**
 * Lecteur PNG minimal, pour les tests.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ne pas se contenter de l'en-tete
 * ------------------------------------------------------------------------
 *
 * Le depot lisait deja la largeur et la hauteur dans les octets 16 a 23
 * (voir tests/capes-illustrees). C'est suffisant pour verifier qu'une
 * texture a le bon format, et totalement insuffisant pour verifier qu'elle
 * porte le bon DESSIN.
 *
 * Les atlas des compagnons posent exactement cette question. Le depliage
 * « Box UV » du modele reclame un ensemble de pixels precis : si l'atlas est
 * peint ailleurs, ne serait-ce que d'un pixel, le modele s'affiche quand
 * meme — avec du transparent sur une face, ou une bande de la boite voisine.
 * Rien ne plante, rien ne se mesure, et ca se voit a l'ecran.
 *
 * Compter les pixels opaques ne suffit pas non plus : un compte juste par
 * coincidence passe. C'est l'ENSEMBLE des pixels qu'il faut comparer, d'ou
 * ce decodeur.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il ne fait pas
 * ------------------------------------------------------------------------
 *
 * Ni entrelacement Adam7, ni profondeur autre que 8 bits. Les deux sortent
 * en exception plutot qu'en silence : un atlas qu'on ne sait pas lire doit
 * faire echouer le test, pas le laisser passer faute de mesure.
 */

const fs = require("fs");
const zlib = require("zlib");

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/**
 * @param {string} fichier
 * @returns {{largeur, hauteur, alpha(x,y):number, couleur(x,y):number[]}}
 */
function lirePng(fichier) {
  const buf = fs.readFileSync(fichier);
  for (let i = 0; i < SIGNATURE.length; i++) {
    if (buf[i] !== SIGNATURE[i]) throw new Error("signature PNG absente : " + fichier);
  }

  let p = SIGNATURE.length;
  let ihdr = null, plte = null, trns = null;
  const idat = [];

  while (p + 8 <= buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString("ascii", p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") {
      ihdr = {
        largeur: data.readUInt32BE(0),
        hauteur: data.readUInt32BE(4),
        profondeur: data[8],
        couleur: data[9],
        entrelace: data[12],
      };
    } else if (type === "IDAT") idat.push(Buffer.from(data));
    else if (type === "PLTE") plte = Buffer.from(data);
    else if (type === "tRNS") trns = Buffer.from(data);
    else if (type === "IEND") break;
    p += 12 + len;
  }

  if (!ihdr) throw new Error("IHDR absent : " + fichier);
  if (ihdr.entrelace !== 0) throw new Error("PNG entrelace non gere : " + fichier);
  if (ihdr.profondeur !== 8) {
    throw new Error("profondeur " + ihdr.profondeur + " non geree : " + fichier);
  }

  const canaux = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ihdr.couleur];
  if (!canaux) throw new Error("type de couleur " + ihdr.couleur + " non gere");

  const brut = zlib.inflateSync(Buffer.concat(idat));
  const parLigne = ihdr.largeur * canaux;
  const px = Buffer.alloc(ihdr.hauteur * parLigne);

  /* Defiltrage. Chaque ligne annonce son filtre, et les predicteurs lisent
     la ligne PRECEDENTE deja defiltree — d'ou le fait qu'on ecrive dans `px`
     au fur et a mesure plutot que de tout defiltrer a la fin. */
  let src = 0;
  for (let y = 0; y < ihdr.hauteur; y++) {
    const filtre = brut[src++];
    const ligne = brut.subarray(src, src + parLigne);
    src += parLigne;
    const dst = y * parLigne;
    const prec = y === 0 ? null : px.subarray(dst - parLigne, dst);

    for (let x = 0; x < parLigne; x++) {
      const a = x >= canaux ? px[dst + x - canaux] : 0;
      const b = prec ? prec[x] : 0;
      const c = (prec && x >= canaux) ? prec[x - canaux] : 0;
      let v = ligne[x];
      switch (filtre) {
        case 0: break;
        case 1: v = (v + a) & 255; break;
        case 2: v = (v + b) & 255; break;
        case 3: v = (v + ((a + b) >> 1)) & 255; break;
        case 4: {
          const pp = a + b - c;
          const pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
          v = (v + (pa <= pb && pa <= pc ? a : (pb <= pc ? b : c))) & 255;
          break;
        }
        default: throw new Error("filtre de ligne " + filtre + " inconnu");
      }
      px[dst + x] = v;
    }
  }

  function alpha(x, y) {
    const i = (y * ihdr.largeur + x) * canaux;
    if (ihdr.couleur === 6) return px[i + 3];
    if (ihdr.couleur === 4) return px[i + 1];
    if (ihdr.couleur === 3) {
      const idx = px[i];
      return trns ? (idx < trns.length ? trns[idx] : 255) : 255;
    }
    return 255;
  }

  function couleur(x, y) {
    const i = (y * ihdr.largeur + x) * canaux;
    if (ihdr.couleur === 6) return [px[i], px[i + 1], px[i + 2], px[i + 3]];
    if (ihdr.couleur === 2) return [px[i], px[i + 1], px[i + 2], 255];
    if (ihdr.couleur === 3) {
      const idx = px[i] * 3;
      return [plte[idx], plte[idx + 1], plte[idx + 2], alpha(x, y)];
    }
    return [px[i], px[i], px[i], alpha(x, y)];
  }

  return { largeur: ihdr.largeur, hauteur: ihdr.hauteur, alpha, couleur };
}

module.exports = { lirePng };
