"use strict";

/*
 * Fabrique les capes photo animees.
 *
 *     node tools/make-cape-photo.js
 *
 * Pour chaque entree de core/CapesPhoto.js :
 *   - lit l'image source (tools/capes-photo-src/<id>.png) ;
 *   - fabrique les images de la cape HD (core/cape-photo.js) ;
 *   - ecrit assets/cosmetics/capes-anim/<style>.png (images empilees) et
 *     <style>.json ({ frames, ms }), le format que les mods savent lire ;
 *   - range dans core/capes-photo-apercu.json la vignette (dos 80 x 128) et
 *     les images de l'apercu anime (dos 40 x 64), en PNG base64.
 *
 * Deterministe : relance deux fois, il ecrit les memes pixels.
 */

const fs = require("fs");
const path = require("path");
const { lire, ecrire, encoder } = require("./png-io");
const Photo = require("../core/cape-photo");
const { PHOTOS, styleDe, SOURCES, APERCU } = require("../core/CapesPhoto");

const RACINE = path.join(__dirname, "..");
const DEST = path.join(RACINE, "assets", "cosmetics", "capes-anim");

function fabriquer(seulement) {
  const sorties = [];
  const apercu = {};
  for (const c of PHOTOS) {
    if (seulement && c.id !== seulement) continue;
    const src = lire(path.join(SOURCES, c.id + ".png"));
    const style = styleDe(c.id);
    const p = Photo.planche(src, Object.assign({ style }, c));
    sorties.push({
      style,
      png: { largeur: p.width, hauteur: p.height, pixels: p.data },
      json: JSON.stringify({ frames: p.images, ms: p.ms }) + "\n",
    });
    apercu[style] = {
      images: p.images,
      ms: p.ms,
      icone: encoder(Photo.reduire(p.faces[0], 1), { filtrer: true }).toString("base64"),
      frames: p.faces.map((f) => encoder(Photo.reduire(f, 2), { filtrer: true }).toString("base64")),
    };
  }
  return { sorties, apercu };
}

if (require.main === module) {
  const { sorties, apercu } = fabriquer();
  fs.mkdirSync(DEST, { recursive: true });
  for (const s of sorties) {
    ecrire(path.join(DEST, s.style + ".png"), s.png, { filtrer: true });
    fs.writeFileSync(path.join(DEST, s.style + ".json"), s.json);
  }
  fs.writeFileSync(APERCU, JSON.stringify(apercu));
  console.log(sorties.length + " capes photo ecrites dans " + path.relative(RACINE, DEST));
}

module.exports = { fabriquer };
