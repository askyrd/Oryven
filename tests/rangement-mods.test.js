"use strict";

/* Un seul dossier mods/ pour toutes les versions : au lancement, les mods de
   shaders d'une autre version sont mis de cote, puis rendus. Cas reel du
   19/12/2026 : OptiFabric (1.8.9) empechait la 1.21.11 de demarrer. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const R = require("../core/RangementMods");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const muet = { log() {}, warn() {} };

console.log("\n=== Qui va avec quelle version ===");
const OF = "optifabric-2.3.6+1.3.1-1.13.2.jar";
ok(R.convient(OF, "1.8.9") === true, "OptiFabric va avec la 1.8.9");
ok(R.convient(OF, "1.21.11") === false, "OptiFabric ne va pas avec la 1.21.11");
ok(R.convient(OF, "1.20.6") === false, "…ni avec la 1.20.6");
ok(R.convient("OptiFine_1.8.9_HD_U_M5.jar", "1.8.9") === true, "OptiFine 1.8.9 avec la 1.8.9");
ok(R.convient("OptiFine_1.8.9_HD_U_M5.jar", "1.9.4") === false, "OptiFine 1.8.9 pas avec la 1.9.4");
ok(R.convient("sodium-fabric-0.6.13+mc1.21.11.jar", "1.21.11") === true, "Sodium 1.21.11 avec la 1.21.11");
ok(R.convient("sodium-fabric-0.6.13+mc1.21.11.jar", "1.21.1") === false, "…mais pas avec la 1.21.1 (version exacte)");
ok(R.convient("iris-mc1.20.1-1.6.4.jar", "1.20.1") === true, "ancien nommage d'Iris compris");
ok(R.convient("sodium-fabric-sans-version.jar", "1.21.11") === null, "Sodium sans version lisible : on n'y touche pas");
ok(R.convient("evergreen-mods-1.0.0.jar", "1.21.11") === null, "notre jar n'est pas notre affaire ici (FabricInstaller s'en charge)");
ok(R.convient("fabric-api-0.141.6+1.21.11.jar", "1.8.9") === null, "Fabric API non plus");
ok(R.convient("mon-mod.jar", "1.21.11") === null, "un mod inconnu du joueur reste en place");

console.log("\n=== Sur le disque ===");
const jeu = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-rangement-"));
const mods = path.join(jeu, "mods");
fs.mkdirSync(mods);
const poser = (n, txt) => fs.writeFileSync(path.join(mods, n), txt || n);
poser(OF, "contenu-optifabric");
poser("evergreen-mods-mc1.21.11-1.0.0.jar");
poser("mon-mod.jar");

let r = R.ranger(jeu, "1.21.11", muet);
ok(r.ranges.length === 1 && r.ranges[0] === OF, "lancement 1.21.11 : OptiFabric mis de cote");
ok(!fs.existsSync(path.join(mods, OF)), "…il n'est plus dans mods/");
ok(fs.readFileSync(path.join(jeu, R.DOSSIER, OF), "utf8") === "contenu-optifabric", "…il est intact dans " + R.DOSSIER + "/");
ok(fs.existsSync(path.join(mods, "mon-mod.jar")) && fs.existsSync(path.join(mods, "evergreen-mods-mc1.21.11-1.0.0.jar")),
   "les autres jars n'ont pas bouge");

r = R.ranger(jeu, "1.21.11", muet);
ok(r.ranges.length === 0 && r.rendus.length === 0, "relancer la meme version ne deplace rien");

r = R.ranger(jeu, "1.8.9", muet);
ok(r.rendus.length === 1 && fs.readFileSync(path.join(mods, OF), "utf8") === "contenu-optifabric",
   "lancement 1.8.9 : OptiFabric revient, intact");
ok(!fs.existsSync(path.join(jeu, R.DOSSIER, OF)), "…et quitte " + R.DOSSIER + "/");

/* Reinstalle entre-temps : la copie de cote est en trop, celle de mods/ gagne. */
R.ranger(jeu, "1.21.11", muet);
poser(OF, "reinstalle");
fs.renameSync(path.join(mods, OF), path.join(mods, OF + ".tmp"));
R.ranger(jeu, "1.21.11", muet);
fs.renameSync(path.join(mods, OF + ".tmp"), path.join(mods, OF));
r = R.ranger(jeu, "1.8.9", muet);
ok(fs.readFileSync(path.join(mods, OF), "utf8") === "reinstalle" && !fs.existsSync(path.join(jeu, R.DOSSIER, OF)),
   "un jar deja revenu dans mods/ n'est pas ecrase par sa copie de cote");

ok(R.ranger(path.join(jeu, "absent"), "1.21.11", muet).ranges.length === 0, "dossier de jeu absent : rien, et pas d'erreur");
ok(R.ranger(jeu, "", muet).ranges.length === 0, "sans version : rien");
fs.rmSync(jeu, { recursive: true, force: true });

console.log("\n=== Branche au lancement ===");
const main = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
const iRange = main.indexOf("RangementMods.ranger(gameDir, versionId, console)");
const iLance = main.indexOf("gameDir, versionId: versionLancee");
ok(iRange > 0 && iLance > iRange, "main.js range les mods AVANT de lancer le jeu, dans son dossier de jeu");

console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
