/**
 * Profils de performance : options.txt est partage par la 1.8.9 et la 1.21, chacune le
 * reecrit dans son dialecte. Le profil doit reposer ce que l'autre version a perdu, sans
 * toucher aux choix du joueur.
 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const P = require("../core/ProfilsPerf.js");

let echecs = 0;
function ok(cond, nom) {
  if (cond) console.log("  \u2713 " + nom);
  else { echecs++; console.error("  \u2717 " + nom); }
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-profils-"));
const opt = path.join(dir, "options.txt");
const lire = () => Object.fromEntries(fs.readFileSync(opt, "utf8").split(/\r?\n/).filter(Boolean)
  .map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1)]));

try {
  const f121 = Object.keys(P).find((k) => /121/.test(k) && typeof P[k] === "function");
  ok(!!f121, "le profil 1.21 est exporte");
  fs.writeFileSync(opt, "ao:2\nrenderClouds:true\nparticles:0\n");
  P[f121](dir, "pvp");
  let v = lire();
  ok(v.renderClouds === '"false"', "1.21 : les nuages sont coupes sous leur vraie cle");
  ok(!("cloudRenderMode" in v), "1.21 : plus de cle inconnue du jeu");
  ok(v.cutoutLeaves === "false", "1.21 : feuilles simples en PvP");

  /* Partie en 1.8.9 : dialecte de la 1.8, cles 1.21 perdues ; le joueur a remis les particules. */
  fs.writeFileSync(opt, "ao:0\nrenderClouds:true\nparticles:0\n");
  P[f121](dir, "pvp");
  v = lire();
  ok(v.ao === "false" && v.renderClouds === '"false"' && v.cutoutLeaves === "false", "1.21 : reglages perdus reposes");
  ok(v.graphicsMode === "0", "1.21 : graphicsMode repose, sinon le jeu remet le mode detaille");
  ok(v.biomeBlendRadius === "0", "1.21 : fondu des biomes repose");
  ok(v.particles === "0", "1.21 : le choix du joueur est garde");
  ok(P[f121](dir, "pvp").change === false, "1.21 : rien a reposer la fois suivante");

  /* Le joueur rallume les nuages dans le dialecte 1.21 : son choix tient. */
  fs.writeFileSync(opt, fs.readFileSync(opt, "utf8").replace('renderClouds:"false"', 'renderClouds:"true"'));
  P[f121](dir, "pvp");
  ok(lire().renderClouds === '"true"', "1.21 : nuages rallumes par le joueur, laisses");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
if (echecs) { console.error(echecs + " echec(s)"); process.exit(1); }
console.log("Tous les tests passent");
