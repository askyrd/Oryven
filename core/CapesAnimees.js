"use strict";

/*
 * Les capes animees : une cape illustree + un effet (core/cape-effets.js).
 *
 * Cette liste est la SEULE a dire quelles capes bougent et comment. Les
 * planches d'images (assets/cosmetics/capes-anim/<style>.png + .json) et les
 * images d'apercu (core/capes-animees-apercu.json) en sont derivees par
 * `node tools/make-cape-anim.js`, et tests/capes-animees.test.js echoue si
 * elles divergent.
 *
 * Chaque cape animee est une PIECE a part : on peut posseder la cape
 * illustree sans la version animee, et inversement. Les prix sont ceux de la
 * cape de base, majores du prix du mouvement.
 */

const path = require("path");
const fs = require("fs");

/* style de base -> effet. `prix` est avant majoration par la rarete. */
const ANIMEES = [
  { base: "evergreen", effet: "eclat",         prix: 1750, rarity: "legendary" },
  { base: "void",      effet: "scintillement", prix: 1800, rarity: "legendary" },
  { base: "nether",    effet: "feu",           prix: 1050, rarity: "epic" },
  { base: "galaxy",    effet: "scintillement", prix: 1950, rarity: "legendary" },
  { base: "rainbow",   effet: "arc",           prix: 900,  rarity: "epic" },
  { base: "thunder",   effet: "flash",         prix: 1100, rarity: "epic" },
  { base: "lava",      effet: "feu",           prix: 1075, rarity: "epic" },
  { base: "diamond",   effet: "eclat",         prix: 1150, rarity: "epic" },
  { base: "water",     effet: "ondulation",    prix: 925,  rarity: "epic" },
  { base: "ender",     effet: "pulse",         prix: 2000, rarity: "legendary" },
  { base: "phoenix",   effet: "feu",           prix: 2150, rarity: "legendary" },
  { base: "comet",     effet: "eclat",         prix: 2100, rarity: "legendary" },
];

const suffixe = "-anim";
const styleDe = (base) => base + suffixe;

const DOSSIER = "capes-anim";

const RACINE = path.join(__dirname, "..");
const APERCU = path.join(__dirname, "capes-animees-apercu.json");

let _apercu = null;

/**
 * Les images d'apercu d'une cape animee : { images, ms, svg: [..] }.
 *
 * Lu a la demande : le fichier pese une centaine de kilo-octets et ne sert
 * qu'a l'ecran de la boutique, quand on regarde une cape animee.
 */
function apercu(style, svgDuDos) {
  if (!_apercu) {
    try { _apercu = JSON.parse(fs.readFileSync(APERCU, "utf8")); } catch { _apercu = {}; }
  }
  const e = _apercu[style];
  if (!e) return null;
  const decoder = (s) => {
    const c = [];
    for (let i = 0; i < s.length; i += 6) {
      const h = s.slice(i, i + 6);
      c.push(h === "------" ? null : "#" + h);
    }
    return c;
  };
  return { images: e.images, ms: e.ms, svg: e.frames.map((f) => svgDuDos(decoder(f))) };
}

module.exports = { ANIMEES, DOSSIER, styleDe, apercu, RACINE, APERCU, suffixe };
