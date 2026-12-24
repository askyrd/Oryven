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

console.log("\n=== OptiFine en 1.8.9 (Legacy OptiFabric) ===");
{
  const os = require("os");
  const { ShaderManager } = require("../core/ShaderManager");
  ok(IrisInstaller.optifinePossible("1.8.9"), "1.8.9 : OptiFine par OptiFabric");
  ok(!IrisInstaller.optifinePossible("1.21.11"), "1.21 : pas d'OptiFine, c'est Iris");
  const lf = [{ primary: true, filename: "optifabric-2.3.6.jar", url: "https://cdn.modrinth.com/x.jar", hashes: { sha512: "0".repeat(128) } }];
  const v = choisir([
    { version_type: "release", date_published: "2025-08-31", game_versions: ["1.8.9"], loaders: ["ornithe"], files: lf },
    { version_type: "release", date_published: "2025-08-30", game_versions: ["1.8.9"], loaders: ["legacy-fabric"], files: lf },
  ], "1.8.9", "legacy-fabric");
  ok(v && v.loaders[0] === "legacy-fabric", "la version Legacy Fabric, pas celle d'Ornithe");

  const jeu = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-of-"));
  const src = path.join(jeu, "src");
  fs.mkdirSync(src);
  const vrai = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(2000), Buffer.from("optifine/Installer.class", "latin1")]);
  fs.writeFileSync(path.join(src, "OptiFine_1.8.9_HD_U_M5.jar"), vrai);
  fs.writeFileSync(path.join(src, "OptiFine_1.12.2_HD_U_G5.jar"), vrai);
  fs.writeFileSync(path.join(src, "virus.jar"), vrai);
  fs.writeFileSync(path.join(src, "OptiFine_1.8.9_HD_U_M6.jar"), Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(2000)]));
  const inst = new IrisInstaller(jeu, { log() {} });
  ok(!inst.importerOptiFine(path.join(src, "virus.jar"), "1.8.9").ok, "un jar au nom quelconque est refuse");
  ok(!inst.importerOptiFine(path.join(src, "OptiFine_1.12.2_HD_U_G5.jar"), "1.8.9").ok, "un OptiFine d'une autre version est refuse");
  ok(!inst.importerOptiFine(path.join(src, "OptiFine_1.8.9_HD_U_M6.jar"), "1.8.9").ok, "un jar sans l'installeur d'OptiFine est refuse");
  const r = inst.importerOptiFine(path.join(src, "OptiFine_1.8.9_HD_U_M5.jar"), "1.8.9");
  ok(r.ok && fs.existsSync(path.join(jeu, "mods", "OptiFine_1.8.9_HD_U_M5.jar")), "le bon OptiFine est range dans mods/");
  fs.writeFileSync(path.join(src, "OptiFine_1.8.9_HD_U_M5 (1).jar"), fs.readFileSync(path.join(src, "OptiFine_1.8.9_HD_U_M5.jar")));
  const r2 = inst.importerOptiFine(path.join(src, "OptiFine_1.8.9_HD_U_M5 (1).jar"), "1.8.9");
  ok(r2.ok && r2.fichiers[0] === "OptiFine_1.8.9_HD_U_M5.jar", "un second telechargement « (1) » est accepte sous le vrai nom");
  ok(/OptiFine_1\.8\.9_HD_U_M5\.jar$/.test(IrisInstaller.pageOptifine("1.8.9")), "le bouton ouvre la page du fichier 1.8.9, pas la liste generale");
  ok(IrisInstaller.pageOptifine("1.12.2") === "https://optifine.net/downloads", "les autres versions gardent la page generale");

  fs.writeFileSync(path.join(jeu, "mods", "optifabric-2.3.6+1.3.1-1.13.2.jar"), "x");
  const sm = new ShaderManager(jeu, { error() {}, info() {} });
  const d = sm.detect();
  ok(d.optifineFound && d.optifabricFound && !d.irisFound, "OptiFine et OptiFabric detectes separement");
  ok(sm.moteur === "optifine", "le moteur est OptiFine");
  fs.mkdirSync(path.join(jeu, "shaderpacks"));
  fs.writeFileSync(path.join(jeu, "shaderpacks", "Vantage.zip"), "x");
  ok(sm.select("Vantage.zip").ok && /shaderPack=Vantage\.zip/.test(fs.readFileSync(path.join(jeu, "optionsshaders.txt"), "latin1")),
     "choisir un pack ecrit optionsshaders.txt, le fichier d'OptiFine");
  ok(sm.current().pack === "Vantage.zip", "et le pack actif se relit");
  sm.select(null);
  ok(/shaderPack=OFF/.test(fs.readFileSync(path.join(jeu, "optionsshaders.txt"), "latin1")) && !sm.current().enabled,
     "eteindre ecrit shaderPack=OFF");
  fs.rmSync(jeu, { recursive: true, force: true });
}

console.log(fails ? "\n" + fails + " echec(s)" : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
