/* IrisInstaller : choix de version, compatibilite, garde des hotes. */
const fs = require("fs");
const path = require("path");
const { IrisInstaller, choisir } = require("../core/IrisInstaller");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

console.log("\n=== Compatibilite ===");
ok(IrisInstaller.compatible("1.21.11"), "1.21.11 : Iris existe");
ok(!IrisInstaller.compatible("1.8.9"), "1.8.9 : Iris n'existe pas, on le dit");
ok(!IrisInstaller.compatible(null), "version inconnue : refusee");

console.log("\n=== Choix de la version ===");
const f = [{ primary: true, filename: "x.jar", url: "https://cdn.modrinth.com/x.jar", hashes: { sha512: "0".repeat(128) } }];
const v = choisir([
  { version_type: "beta", date_published: "2026-12-01", game_versions: ["1.21.11"], loaders: ["fabric"], files: f },
  { version_type: "release", date_published: "2026-11-01", game_versions: ["1.21.11"], loaders: ["fabric"], files: f },
  { version_type: "release", date_published: "2026-12-05", game_versions: ["1.21.10"], loaders: ["fabric"], files: f },
  { version_type: "release", date_published: "2026-12-06", game_versions: ["1.21.11"], loaders: ["neoforge"], files: f },
], "1.21.11");
ok(v && v.date_published === "2026-11-01", "une sortie stable, pour cette version et pour Fabric");
ok(choisir([], "1.21.11") === null, "rien de compatible : rien d'installe");

console.log("\n=== Garde-fous dans le code ===");
const src = fs.readFileSync(path.join(__dirname, "..", "core", "IrisInstaller.js"), "utf8");
ok(/HOTES = new Set\(\["api\.modrinth\.com", "cdn\.modrinth\.com"\]\)/.test(src), "hotes fermes : Modrinth seulement");
ok(/sha512/.test(src) && /Empreinte de/.test(src), "le SHA-512 publie est verifie avant d'entrer dans mods/");
ok(/renameSync\(tmp, cible\)/.test(src), "ecriture par fichier temporaire puis renommage");
const main = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
ok(/cfg\.modsAllowlist = liste;/.test(main), "les jars installes entrent dans la liste blanche des mods");

console.log(fails ? "\n" + fails + " echec(s)" : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
