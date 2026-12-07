/* Tests de l'installation de Fabric.
   Le telechargement lui-meme n'est pas testable ici (meta.fabricmc.net
   renvoie 403 depuis cet environnement) : ces tests portent sur le routage
   de version, l'ecriture sur disque et la resolution de profil local —
   c'est-a-dire tout ce qui entoure la seule requete reseau. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const { FabricInstaller, MODS_VERSIONS, MIN_LEGACY } =
  require(ROOT + "/core/FabricInstaller");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const quiet = { info() {}, warn() {}, error() {} };

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "egfabric-"));

(async () => {

  console.log("\n=== Comparaison de versions ===");
  {
    // Le piege classique : en comparaison de chaines, "1.9" > "1.14".
    ok(FabricInstaller.compare("1.9", "1.14") < 0,
       "1.9 < 1.14 (comparaison numerique, pas lexicographique)");
    ok(FabricInstaller.compare("1.21.1", "1.21") > 0, "1.21.1 > 1.21");
    ok(FabricInstaller.compare("1.20", "1.20") === 0, "1.20 == 1.20");
    ok(FabricInstaller.compare("1.8.9", "1.8") > 0, "1.8.9 > 1.8");
  }

  console.log("\n=== Routage du chargeur ===");
  {
    const cases = {
      "1.7.10": null, "1.8": "legacy", "1.8.9": "legacy", "1.9.4": "legacy",
      "1.12.2": "legacy", "1.13.2": "legacy",
      "1.14": "fabric", "1.16.5": "fabric", "1.20": "fabric", "1.21.1": "fabric",
    };
    for (const [v, expected] of Object.entries(cases)) {
      ok(FabricInstaller.loaderFor(v) === expected,
         `${v} -> ${expected === null ? "aucun" : expected}`);
    }
    ok(FabricInstaller.loaderFor("24w14a") === null,
       "snapshot : aucun chargeur devine plutot qu'une supposition");
  }

  console.log("\n=== Les mods EverGreen sont une question distincte ===");
  {
    // Installer un chargeur ne rend pas les mods fonctionnels pour autant.
    ok(FabricInstaller.loaderFor("1.8") === "legacy",
       "1.8 recoit bien un chargeur");
    ok(FabricInstaller.modsWorkOn("1.8") === false,
       "mais les mods EverGreen n'y fonctionnent PAS (jar remappe pour 1.8.9 precisement)");
    ok(FabricInstaller.modsWorkOn("1.19.4") === false,
       "1.19.4 : chargeur oui, mods non");
    ok(FabricInstaller.modsWorkOn("1.8.9") === true, "1.8.9 : mods fonctionnels");
    ok(FabricInstaller.modsWorkOn("1.21.1") === false,
       "1.21.1 : hors de la version ciblee par ce jar");
    /* Ce controle exigeait `MODS_VERSION === "1.8.9"` — « version des mods
       explicite ». Il gelait une limitation : la constante datait du temps
       ou il n'y avait qu'un arbre de mods, et elle a continue d'annoncer la
       1.8.9 toute seule apres l'arrivee de la 1.21.11. L'interface le
       repetait au joueur.

       On verifie donc la propriete, pas la valeur : la liste annoncee doit
       etre exactement celle des jars que l'installeur sait poser. */
    const { MODS_PAR_VERSION } = require(ROOT + "/core/FabricInstaller");
    ok(Array.isArray(MODS_VERSIONS) && MODS_VERSIONS.length >= 1,
       "les versions couvertes par les mods : " + MODS_VERSIONS.join(", "));
    ok(JSON.stringify([...MODS_VERSIONS].sort())
         === JSON.stringify(Object.keys(MODS_PAR_VERSION).sort()),
       "et elles correspondent exactement aux jars livres");
    ok(MODS_VERSIONS.every((v) => FabricInstaller.modsWorkOn(v)),
       "chacune est reconnue par modsWorkOn()");
    ok(MIN_LEGACY === "1.8", "plancher du chargeur : " + MIN_LEGACY);
  }

  console.log("\n=== Refus explicite plutot que silence ===");
  {
    const dir = tmp();
    const inst = new FabricInstaller(dir, quiet);

    let msg = null;
    try { await inst.install("1.7.10"); } catch (e) { msg = e.message; }
    ok(msg && msg.includes("1.8"),
       "1.7.10 refuse avec la raison : " + (msg || "").slice(0, 60));

    msg = null;
    try { await inst.install("24w14a"); } catch (e) { msg = e.message; }
    ok(msg && msg.includes("developpement"),
       "snapshot refuse avec la raison : " + (msg || "").slice(0, 60));

    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log("\n=== Detection des profils installes ===");
  {
    const dir = tmp();
    const vdir = path.join(dir, "versions");
    fs.mkdirSync(path.join(vdir, "fabric-loader-0.19.3-1.8.9"), { recursive: true });
    fs.writeFileSync(
      path.join(vdir, "fabric-loader-0.19.3-1.8.9", "fabric-loader-0.19.3-1.8.9.json"),
      JSON.stringify({ id: "fabric-loader-0.19.3-1.8.9" }));
    fs.mkdirSync(path.join(vdir, "1.8.9"), { recursive: true });

    const inst = new FabricInstaller(dir, quiet);

    ok(inst.isInstalled("1.8.9", "0.19.3"), "profil existant detecte");
    ok(!inst.isInstalled("1.20.1", "0.19.3"), "autre version non confondue");

    /* Un dossier de profil SANS son .json (installation interrompue) n'est
       pas un profil installe. */
    fs.mkdirSync(path.join(vdir, "fabric-loader-0.18.0-1.21.11"), { recursive: true });

    const list = inst.listInstalled();
    ok(list.length === 1, "un seul profil liste (le dossier sans .json est ignore) : " + list.length);
    ok(list[0].mcVersion === "1.8.9" && list[0].loaderVersion === "0.19.3",
       "nom decompose : mc=" + list[0].mcVersion + " loader=" + list[0].loaderVersion);

    const st = inst.status("1.8.9");
    ok(st.readyForThisVersion, "pret pour 1.8.9");
    ok(st.modsWork === true, "mods annonces fonctionnels");

    const st2 = inst.status("1.9.4");
    ok(!st2.readyForThisVersion, "pas pret pour 1.9.4");
    ok(st2.modsWork === false, "mods annonces non fonctionnels en 1.9.4");
    ok(st2.loaderFlavour === "legacy", "chargeur legacy annonce pour 1.9.4");

    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log("\n=== Installation du jar des mods ===");
  {
    const dir = tmp();
    const inst = new FabricInstaller(dir, quiet);

    const r0 = inst.installMods("/chemin/inexistant.jar");
    ok(!r0.ok && r0.error === "jar introuvable", "jar absent refuse proprement");

    const fakeJar = path.join(dir, "evergreen-mods-1.21.1.jar");
    fs.writeFileSync(fakeJar, "contenu");

    const r1 = inst.installMods(fakeJar);
    ok(r1.ok, "jar copie");
    ok(fs.existsSync(path.join(dir, "mods", "evergreen-mods-1.21.1.jar")),
       "present dans mods/");

    // Une ancienne version doit disparaitre : deux jars EverGreen cote a
    // cote feraient echouer Fabric sur un conflit d'identifiant.
    fs.writeFileSync(path.join(dir, "mods", "evergreen-mods-1.20.1.jar"), "vieux");
    const newJar = path.join(dir, "evergreen-mods-1.21.4.jar");
    fs.writeFileSync(newJar, "neuf");
    inst.installMods(newJar);

    const jars = fs.readdirSync(path.join(dir, "mods"))
      .filter((f) => f.startsWith("evergreen-mods"));
    ok(jars.length === 1, "une seule version conservee : " + jars.join(", "));
    ok(jars[0] === "evergreen-mods-1.21.4.jar", "c'est bien la nouvelle");

    // Les mods d'autres auteurs ne doivent pas etre touches.
    fs.writeFileSync(path.join(dir, "mods", "sodium.jar"), "autre");
    inst.installMods(newJar);
    ok(fs.existsSync(path.join(dir, "mods", "sodium.jar")),
       "les mods tiers sont preserves");

    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log("\n=== Hotes autorises pour le telechargement ===");
  {
    const dir = tmp();
    const inst = new FabricInstaller(dir, quiet);

    let msg = null;
    try { await inst._getJson("https://exemple-malveillant.test/profil.json"); }
    catch (e) { msg = e.message; }
    ok(msg && msg.includes("non autorise"),
       "hote inconnu refuse : " + (msg || "").slice(0, 50));

    msg = null;
    try { await inst._getJson("pas une adresse"); } catch (e) { msg = e.message; }
    ok(msg && msg.includes("invalide"), "adresse malformee refusee");

    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log("\n=== launcher.js : profil local prioritaire ===");
  {
    // Le bug corrige : resolveVersionJson interrogeait Mojang AVANT de
    // regarder le disque, et echouait sur « Version inconnue » pour tout
    // profil de modding, qui par nature n'est pas au manifeste officiel.
    const src = fs.readFileSync(ROOT + "/launcher.js", "utf8");

    const localFirst = src.indexOf("if (fs.existsSync(localFile))");
    const manifestCall = src.indexOf("const manifest = await getJson(MANIFEST)");
    ok(localFirst > 0 && manifestCall > localFirst,
       "le disque est consulte avant le manifeste Mojang");

    ok(src.includes("maven.fabricmc.net"),
       "maven.fabricmc.net autorise (sinon les bibliotheques Fabric sont refusees)");
    ok(src.includes("maven.legacyfabric.net"),
       "maven.legacyfabric.net autorise");
    ok(src.includes("repo1.maven.org"),
       "Maven Central autorise (Fabric y puise ASM)");
    ok(src.includes("inheritsFrom"),
       "l'heritage de profil est traite (Fabric herite du profil vanilla)");
  }

  console.log("\n=== modsAJour compare le CONTENU, pas la taille ===");
  {
    const dir = tmp();
    const src = path.join(dir, "evergreen-mods-1.0.0.jar");
    fs.writeFileSync(src, "contenu-A");
    const inst = new FabricInstaller(dir, quiet);
    fs.mkdirSync(path.join(dir, "mods"), { recursive: true });
    fs.writeFileSync(path.join(dir, "mods", "evergreen-mods-1.0.0.jar"), "contenu-B");
    ok(inst.modsAJour(src) === false, "meme taille, contenu different : perime");
    fs.writeFileSync(path.join(dir, "mods", "evergreen-mods-1.0.0.jar"), "contenu-A");
    ok(inst.modsAJour(src) === true, "contenu identique : a jour");
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
