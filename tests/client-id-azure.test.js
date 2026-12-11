/*
 * L'identifiant d'application Azure integre au launcher.
 *
 * Il a ete livre avec une coquille (« ebcd » au lieu de « ebc4 ») : sur
 * toute installation neuve, Microsoft repondait « application introuvable »
 * et aucun joueur ne pouvait se connecter. Seul le PC du developpeur, dont
 * config.json portait le bon identifiant, ne le voyait pas. Verifie au
 * point d'entree devicecode le 11/12/2026 : ebc4 rend un code, ebcd non.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const BON = "4f39d714-ebc4-4a9d-a021-5440c76d5c5e";
const src = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
const m = src.match(/const CLIENT_ID_EVERGREEN = "([^"]+)"/);

let echecs = 0;
function verifie(ok, nom) { console.log((ok ? "  ok    " : "  ECHEC ") + nom); if (!ok) echecs++; }

verifie(!!m, "main.js declare CLIENT_ID_EVERGREEN");
verifie(m && m[1] === BON, "l'identifiant integre est celui de l'application Azure reelle (ebc4)");
verifie(!/4f39d714-ebcd-/.test(src), "la coquille ebcd n'apparait plus dans main.js");

if (echecs) { console.log("\n" + echecs + " echec(s)"); process.exit(1); }
console.log("\nTout est vert");
