"use strict";

/*
 * Les capes photo animees (demande du 19/12/2026) : une image choisie par le
 * proprietaire, sur le dos d'une cape HD, avec un mouvement et un effet.
 * Voir core/cape-photo.js pour le rendu.
 *
 * Cette liste est la SEULE a dire quelles capes photo existent. Les planches
 * (assets/cosmetics/capes-anim/<style>.png + .json) et les apercus
 * (core/capes-photo-apercu.json) en sont derives par
 * `node tools/make-cape-photo.js`, depuis les images de tools/capes-photo-src/
 * (hors de la livraison). tests/capes-photo.test.js echoue s'ils divergent.
 *
 * Prix fixes, de 3500 a 4785 Ory Coins (decision du proprietaire), et 10000
 * pour les trois « Prime » (demande du 19/12/2026) : ils ne
 * passent PAS par la majoration par rarete du catalogue.
 *
 * Cadrage : fx, fy = point a garder au centre (0..1 dans l'image),
 * cadrage = part de la plus grande hauteur possible (1 = tout ce qui tient
 * en portrait 10:16).
 */

const fs = require("fs");
const path = require("path");

const PHOTOS = [
  { id: "hamsterexorciste", nom: "Hamster exorciste",  mouvement: "tremble", effet: "lueur",      couleur: [232, 165, 74],  prix: 4785, rarity: "legendary", fx: 0.5,  fy: 0.5,  cadrage: 1 },
  { id: "chihuahuacagoule", nom: "Chihuahua cagoulé",  mouvement: "tremble", effet: "lueur",      couleur: [200, 40, 40],   prix: 4650, rarity: "legendary", fx: 0.42, fy: 0.45, cadrage: 0.92 },
  { id: "oiseauhumain",     nom: "Oiseau humain",      mouvement: "respire", effet: "lueur",      couleur: [225, 215, 120], prix: 4450, rarity: "legendary", fx: 0.69, fy: 0.36, cadrage: 0.92 },
  { id: "chatbisou",        nom: "Chat bisou",         mouvement: "zoom",    effet: "coeurs",     couleur: [240, 120, 170], prix: 4200, rarity: "legendary", fx: 0.46, fy: 0.5,  cadrage: 1, paillettes: [255, 95, 150] },
  { id: "sucette",          nom: "Sucette",            mouvement: "balance", effet: "arc",        couleur: [255, 90, 160],  prix: 3900, rarity: "epic",      fx: 0.5,  fy: 0.5,  cadrage: 1 },
  { id: "huskychut",        nom: "Husky chut",         mouvement: "zoom",    effet: "reflet",     couleur: [60, 70, 90],    prix: 3800, rarity: "epic",      fx: 0.5,  fy: 0.5,  cadrage: 0.88 },
  { id: "chihuahuaserveur", nom: "Chihuahua serveur",  mouvement: "balance", effet: "reflet",     couleur: [240, 140, 170], prix: 3750, rarity: "epic",      fx: 0.38, fy: 0.55, cadrage: 1 },
  { id: "hamstercamera",    nom: "Hamster caméra",     mouvement: "zoom",    effet: "paillettes", couleur: [180, 120, 70],  prix: 3650, rarity: "epic",      fx: 0.5,  fy: 0.5,  cadrage: 1 },
  { id: "canardtimide",     nom: "Canard timide",      mouvement: "balance", effet: "paillettes", couleur: [245, 160, 60],  prix: 3600, rarity: "epic",      fx: 0.5,  fy: 0.5,  cadrage: 1 },
  { id: "hamstercoucou",    nom: "Hamster coucou",     mouvement: "balance", effet: "reflet",     couleur: [210, 150, 90],  prix: 3550, rarity: "epic",      fx: 0.5,  fy: 0.5,  cadrage: 1 },
  { id: "biscuit",          nom: "Biscuit",            mouvement: "respire", effet: "paillettes", couleur: [140, 90, 50],   prix: 3500, rarity: "epic",      fx: 0.45, fy: 0.5,  cadrage: 1 },
  { id: "abraprime",       nom: "Abra Prime",         mouvement: "respire", effet: "lueur",      couleur: [214, 120, 60],  prix: 10000, rarity: "legendary", fx: 0.5,  fy: 0.4,  cadrage: 1 },
  { id: "lokiprime",       nom: "Loki Prime",         mouvement: "zoom",    effet: "reflet",     couleur: [70, 80, 110],   prix: 10000, rarity: "legendary", fx: 0.5,  fy: 0.45, cadrage: 1 },
  { id: "meothicprime",    nom: "Meothic Prime",      mouvement: "balance", effet: "coeurs",     couleur: [240, 120, 170], prix: 10000, rarity: "legendary", fx: 0.5,  fy: 0.45, cadrage: 1, paillettes: [255, 95, 150] },
];

const suffixe = "-anim";
const styleDe = (id) => id + suffixe;

const SOURCES = path.join(__dirname, "..", "tools", "capes-photo-src");
const APERCU = path.join(__dirname, "capes-photo-apercu.json");

let _apercu = null;
function lireApercu() {
  if (!_apercu) {
    try { _apercu = JSON.parse(fs.readFileSync(APERCU, "utf8")); } catch { _apercu = {}; }
  }
  return _apercu;
}

/** { images, ms, icone (base64), frames: [base64...] } pour un style, ou null. */
function apercu(style) {
  return lireApercu()[style] || null;
}

module.exports = { PHOTOS, styleDe, suffixe, SOURCES, APERCU, apercu };
