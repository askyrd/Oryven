"use strict";

/*
 * Fabrique les capes animees.
 *
 *     node tools/make-cape-anim.js
 *
 * Pour chaque entree de core/CapesAnimees.js :
 *   - lit la texture de la cape illustree de base (assets/cosmetics/capes-art) ;
 *   - applique l'effet image par image (core/cape-effets.js) ;
 *   - ecrit assets/cosmetics/capes-anim/<style>.png : les images EMPILEES de
 *     haut en bas, chacune de 64 x 32 ;
 *   - ecrit <style>.json a cote : { "frames": N, "ms": M }, ce que le mod lit
 *     pour savoir decouper la planche et a quelle cadence l'enchainer ;
 *   - range le dos de chaque image dans core/capes-animees-apercu.json, pour
 *     l'apercu anime de la boutique.
 *
 * Deterministe : relance deux fois, il ecrit les memes octets.
 */

const fs = require("fs");
const path = require("path");
const { lire, ecrire } = require("./png-io");
const Effets = require("../core/cape-effets");
const { ANIMEES, DOSSIER, styleDe, APERCU } = require("../core/CapesAnimees");

const RACINE = path.join(__dirname, "..");
const SRC = path.join(RACINE, "assets", "cosmetics", "capes-art");
const DEST = path.join(RACINE, "assets", "cosmetics", DOSSIER);

/** { style: { images, ms, frames: [chaine de 160 x 6 chiffres hexa] } } */
function fabriquer() {
  const sorties = [];
  const apercu = {};

  for (const c of ANIMEES) {
    const img = lire(path.join(SRC, c.base + ".png"));
    if (img.largeur !== 64 || img.hauteur !== 32) throw new Error(c.base + " : texture de cape attendue en 64 x 32");
    const src = { width: img.largeur, height: img.hauteur, data: img.pixels };

    const p = Effets.planche(c.effet, src);
    const style = styleDe(c.base);

    sorties.push({
      style,
      png: { largeur: p.width, hauteur: p.height, pixels: p.data },
      json: JSON.stringify({ frames: p.images, ms: p.ms }) + "\n",
    });

    const frames = [];
    for (let i = 0; i < p.images; i++) {
      const couleurs = Effets.dos(Effets.image(c.effet, src, i));
      frames.push(couleurs.map((x) => (x === null ? "------" : x.slice(1))).join(""));
    }
    apercu[style] = { images: p.images, ms: p.ms, frames };
  }
  return { sorties, apercu };
}

if (require.main === module) {
  const { sorties, apercu } = fabriquer();
  fs.mkdirSync(DEST, { recursive: true });
  for (const s of sorties) {
    ecrire(path.join(DEST, s.style + ".png"), s.png);
    fs.writeFileSync(path.join(DEST, s.style + ".json"), s.json);
  }
  fs.writeFileSync(APERCU, JSON.stringify(apercu));
  console.log(sorties.length + " capes animees ecrites dans " + path.relative(RACINE, DEST));
}

module.exports = { fabriquer };
