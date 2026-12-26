"use strict";

/* Deux versions en meme temps (26/12/2026). Lancer la 1.21.11 pendant une
 * partie en 1.8.9 deplacait des jars de `mods/` : la partie se fermait, et la
 * 1.21.11 refusait de demarrer. Chaque version a maintenant son dossier. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { nomDossier, assurer } = require("../core/DossierMods");
const { empreinteDossier } = require("../core/SurveillanceMods");
const { FabricInstaller } = require("../core/FabricInstaller");
const { ShaderManager } = require("../core/ShaderManager");
const L = require("../launcher");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const muet = { log() {}, info() {}, warn() {}, error() {} };

for (const [v, d] of [["1.8.9", "mods"], ["1.12.2", "mods"], ["1.21.11", "mods-1.21.11"], ["1.16", "mods-1.16"],
  ["26.1", "mods-26.1"], ["", "mods"], [null, "mods"], ["1.21/../..", "mods"], ["../x", "mods"]]) {
  ok(nomDossier(v) === d, JSON.stringify(v) + " -> " + d);
}

const jeu = fs.mkdtempSync(path.join(os.tmpdir(), "deux-versions-"));
const p = (...s) => path.join(jeu, ...s);
const jar = (n) => path.join(ROOT, "assets", "mods", n);
fs.mkdirSync(p("mods"));
fs.copyFileSync(jar("evergreen-mods-1.0.0.jar"), p("mods", "evergreen-mods-1.0.0.jar"));
for (const f of ["optifabric-2.3.6+1.3.1-1.13.2.jar", "OptiFine_1.8.9_HD_U_M5.jar", "sodium-fabric-0.8+mc1.21.11.jar", "mod-du-joueur.jar"]) {
  fs.writeFileSync(p("mods", f), f);
}
const empreinte = () => JSON.stringify([...empreinteDossier(p("mods"))]);
const avant = empreinte();

const r = new FabricInstaller(jeu, muet).installMods(jar("evergreen-mods-mc1.21.11-1.0.0.jar"), "1.21.11");
ok(r.ok && empreinte() === avant && avant.length > 100, "installer la 1.21.11 ne touche pas au dossier de la 1.8.9");
const la = fs.readdirSync(p("mods-1.21.11")).sort();
ok(la.includes("evergreen-mods-mc1.21.11-1.0.0.jar") && la.some((f) => f.startsWith("fabric-api-")), "son jar et la Fabric API sont dans son dossier");
ok(la.includes("sodium-fabric-0.8+mc1.21.11.jar") && la.includes("mod-du-joueur.jar"), "les mods que le joueur y avait suivent");
ok(!la.some((f) => /optif|evergreen-mods-1\.0\.0/i.test(f)), "aucun jar de la 1.8.9 n'y entre");

fs.rmSync(p("mods-1.21.11", "sodium-fabric-0.8+mc1.21.11.jar"));
assurer(jeu, "1.21.11");
ok(!fs.existsSync(p("mods-1.21.11", "sodium-fabric-0.8+mc1.21.11.jar")), "un mod retire ensuite ne revient pas");
ok(L.scanModsFolder(jeu, [], ROOT, "1.21.11").jars.length === 3, "le controle lit le dossier de la version");
fs.writeFileSync(p("mods-1.21.11", "evergreen-mods-triche.jar"), "PK");
ok(L.scanModsFolder(jeu, [], ROOT, "1.21.11").usurpateurs.length === 1 && L.scanModsFolder(jeu, [], ROOT, "1.8.9").usurpateurs.length === 0,
  "un faux jar est vu dans le dossier ou il est");
ok(new ShaderManager(jeu, muet, "1.8.9").detect().optifineFound && !new ShaderManager(jeu, muet, "1.21.11").detect().optifineFound,
  "Graphismes decrit les mods de la version choisie");
fs.rmSync(jeu, { recursive: true, force: true });

const main = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
ok(!/path\.join\(gameDir, "mods"\)/.test(main), "main.js ne construit plus le chemin commun a la main");
ok(/if \(!occupe && [^\n]*\) \{\s*RangementMods\.ranger/.test(main), "rien n'est range pendant qu'une partie utilise le dossier");
ok(/"-Dfabric\.modsFolder=" \+ dossierMods/.test(fs.readFileSync(path.join(ROOT, "launcher.js"), "utf8")), "Fabric recoit le dossier de la version");

console.log(fails ? "\n" + fails + " echec(s)" : "\nDeux versions : tout passe");
process.exit(fails ? 1 : 0);
