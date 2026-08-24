/* Passage des cosmetiques du launcher au jeu.

   La boutique vit dans le launcher, le rendu dans Minecraft : deux processus
   distincts qui communiquent par des fichiers. Ces tests portent sur ce
   passage, seul maillon verifiable ici — le rendu lui-meme demande un jeu
   qui tourne. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const { SaveManager } = require(ROOT + "/core/SaveManager");
const { CosmeticManager } = require(ROOT + "/core/ShopManager");
const { CosmeticInstaller } = require(ROOT + "/core/CosmeticInstaller");

const ASSETS = ROOT + "/assets/cosmetics";

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const quiet = { info() {}, warn() {}, error() {} };

function fresh() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cosdata-"));
  const gameDir = fs.mkdtempSync(path.join(os.tmpdir(), "cosgame-"));
  const save = new SaveManager(dataDir, quiet);
  save.load();
  const cosmetics = new CosmeticManager(save, quiet);
  const inst = new CosmeticInstaller(gameDir, ASSETS, cosmetics, quiet);
  return { dataDir, gameDir, cosmetics, inst };
}

const cleanup = (...dirs) =>
  dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true }));

console.log("\n=== Textures de cape : le patron Minecraft ===");
{
  const dir = path.join(ASSETS, "capes");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".png"));
  ok(files.length === 16, "16 textures generees : " + files.length);

  // Verification du format sans dependance : l'en-tete PNG porte les
  // dimensions aux octets 16 a 23.
  for (const f of files.slice(0, 3)) {
    const buf = fs.readFileSync(path.join(dir, f));
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    ok(w === 64 && h === 32,
       `${f} au format cape 64x32 : ${w}x${h}`);
  }

  ok(files.every((f) => fs.statSync(path.join(dir, f)).size > 100),
     "aucune texture vide");
}

console.log("\n=== Ce qui est rendu, et ce qui ne l'est pas ===");
{
  // La distinction est le coeur du sujet : sur quatorze categories, six
  // seulement ont un rendu en jeu. Ecrire les autres ferait croire au mod
  // qu'il doit les afficher, et il resterait muet.
  const renderable = CosmeticInstaller.renderableSlots();
  ok(renderable.length === 6, "6 emplacements rendus : " + renderable.join(", "));

  ok(CosmeticInstaller.isRenderable("cape"), "cape : rendue");
  ok(CosmeticInstaller.isRenderable("aura"), "aura : rendue");
  ok(CosmeticInstaller.isRenderable("crosshair"), "viseur : rendu");
  ok(!CosmeticInstaller.isRenderable("pet"), "compagnon : non rendu");
  ok(!CosmeticInstaller.isRenderable("hat"), "chapeau : non rendu");
  ok(!CosmeticInstaller.isRenderable("emote"), "emote : non rendue");
}

console.log("\n=== Ecriture pour le jeu ===");
{
  const { dataDir, gameDir, cosmetics, inst } = fresh();

  for (const id of ["capes.fire", "particles.galaxy", "hats.ice"]) {
    cosmetics.grant(id);
    cosmetics.equip(id);
  }

  const r = inst.write();
  ok(r.ok, "ecriture reussie");
  ok(r.rendered.includes("cape") && r.rendered.includes("aura"),
     "cape et aura transmises : " + r.rendered.join(", "));
  ok(r.notRendered.length === 1 && r.notRendered[0].slot === "hat",
     "le chapeau est signale comme non rendu, pas ignore en silence");

  const file = path.join(gameDir, "evergreen", "equipped.json");
  ok(fs.existsSync(file), "equipped.json ecrit");

  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  ok(!("hat" in data.slots),
     "le chapeau n'est PAS dans slots (le mod ne doit pas croire devoir le rendre)");
  ok(data.notRendered.length === 1, "mais il figure dans notRendered");
  ok(data.slots.cape.style === "fire", "style transmis : " + data.slots.cape.style);
  ok(Array.isArray(data.slots.cape.colors) && data.slots.cape.colors.length === 2,
     "couleurs transmises");

  ok(fs.existsSync(path.join(gameDir, "evergreen", "capes", "active.png")),
     "texture de cape copiee sous un nom fixe");

  // Nom fixe : le mod n'a pas a connaitre la liste des styles, donc ajouter
  // une cape ne demande pas de reconstruire le mod.
  const src = fs.readFileSync(path.join(ASSETS, "capes", "fire.png"));
  const dst = fs.readFileSync(path.join(gameDir, "evergreen", "capes", "active.png"));
  ok(src.equals(dst), "la texture copiee est bien celle du style equipe");

  cleanup(dataDir, gameDir);
}

console.log("\n=== Changement d'equipement ===");
{
  const { dataDir, gameDir, cosmetics, inst } = fresh();

  cosmetics.grant("capes.fire"); cosmetics.equip("capes.fire");
  inst.write();
  const first = fs.readFileSync(path.join(gameDir, "evergreen", "capes", "active.png"));

  cosmetics.grant("capes.ice"); cosmetics.equip("capes.ice");
  inst.write();
  const second = fs.readFileSync(path.join(gameDir, "evergreen", "capes", "active.png"));

  ok(!first.equals(second), "changer de cape change la texture transmise");

  const expected = fs.readFileSync(path.join(ASSETS, "capes", "ice.png"));
  ok(second.equals(expected), "c'est bien la nouvelle cape");

  // Retirer doit nettoyer : sinon la cape resterait affichee en jeu alors
  // que le launcher la montre comme retiree.
  cosmetics.unequip("cape");
  inst.write();
  ok(!fs.existsSync(path.join(gameDir, "evergreen", "capes")),
     "retirer la cape supprime la texture");

  const data = JSON.parse(
    fs.readFileSync(path.join(gameDir, "evergreen", "equipped.json"), "utf8"));
  ok(!("cape" in data.slots), "et l'entree disparait du fichier");

  cleanup(dataDir, gameDir);
}

console.log("\n=== Robustesse ===");
{
  const { dataDir, gameDir, cosmetics, inst } = fresh();

  // Rien d'equipe : le fichier doit exister quand meme, sinon le mod ne
  // peut pas distinguer « rien equipe » de « launcher jamais lance ».
  const r = inst.write();
  ok(r.ok, "ecriture sans rien d'equipe");
  const data = JSON.parse(
    fs.readFileSync(path.join(gameDir, "evergreen", "equipped.json"), "utf8"));
  ok(Object.keys(data.slots).length === 0, "slots vide");

  // Dossier de jeu inexistant : doit etre cree.
  const missing = path.join(os.tmpdir(), "inexistant-" + Date.now());
  const inst2 = new CosmeticInstaller(missing, ASSETS, cosmetics, quiet);
  ok(inst2.write().ok, "dossier de jeu cree au besoin");
  cleanup(missing);

  // Textures absentes : ne doit pas faire echouer l'ecriture, sinon le
  // lancement du jeu serait bloque par une cape manquante.
  cosmetics.grant("capes.fire"); cosmetics.equip("capes.fire");
  const inst3 = new CosmeticInstaller(gameDir, "/chemin/inexistant", cosmetics, quiet);
  ok(inst3.write().ok, "assets absents : ecriture reussie malgre tout");

  cleanup(dataDir, gameDir);
}

console.log("\n=== Cote Java : la lecture correspond a l'ecriture ===");
{
  // Les deux moities sont ecrites dans des langages differents. On verifie
  // que le Java lit exactement les cles que le JavaScript ecrit.
  const java = fs.readFileSync(
    ROOT + "/mods-source/src/main/java/fr/evergreen/mods/CosmeticState.java",
    "utf8");

  for (const key of ["slots", "notRendered", "colors", "style", "id", "name"]) {
    ok(java.includes('"' + key + '"'),
       `le Java lit la cle '${key}' que le launcher ecrit`);
  }

  ok(java.includes("equipped.json"), "le Java lit le bon nom de fichier");
  ok(java.includes("capes") && java.includes("active.png"),
     "le Java lit le bon chemin de texture");
  ok(java.includes("runDirectory"),
     "le chemin vient du dossier d'execution, pas d'une supposition sur le systeme");
}

console.log("\n=== L'interface et le launcher s'accordent sur ce qui est rendu ===");
{
  /* L'interface affiche « Visible en jeu » d'apres sa propre liste, le
     launcher decide quoi ecrire d'apres la sienne. Si elles divergent,
     l'interface promet un rendu qui n'arrivera pas — ou l'inverse. Le
     symptome serait silencieux des deux cotes. */
  const app = fs.readFileSync(ROOT + "/renderer/app.js", "utf8");
  const m = app.match(/INGAME_SLOTS = new Set\(\[([^\]]+)\]\)/);
  ok(m !== null, "liste INGAME_SLOTS trouvee dans l'interface");

  if (m) {
    const uiSlots = [...m[1].matchAll(/"([a-z]+)"/g)].map((x) => x[1]).sort();
    const coreSlots = CosmeticInstaller.renderableSlots().sort();

    ok(uiSlots.length === coreSlots.length,
       `meme nombre : ${uiSlots.length} / ${coreSlots.length}`);
    ok(JSON.stringify(uiSlots) === JSON.stringify(coreSlots),
       "memes emplacements des deux cotes : " + uiSlots.join(", "));
  }
}

console.log("\n=== Chaque emplacement promis est reellement rendu ===");
{
  /* Defaut reel attrape par ce controle : « kill » et « crosshair » etaient
     declares rendus, la boutique affichait « Visible en jeu », et aucun
     code Java ne les lisait. Le joueur aurait achete un effet qui ne se
     produit jamais.
     
     Declarer un emplacement rendu est une promesse ; ce test verifie
     qu'elle est tenue par du code. */
  const javaDir = ROOT + "/mods-source/src/main/java";

  const sources = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith(".java")) sources.push(fs.readFileSync(full, "utf8"));
    }
  })(javaDir);

  const allJava = sources.join("\n");

  for (const slot of CosmeticInstaller.renderableSlots()) {
    const read = allJava.includes(`CosmeticState.get("${slot}")`)
              || allJava.includes(`CosmeticState.has("${slot}")`);
    ok(read, `l'emplacement '${slot}' est lu par du code Java`);
  }

  // L'inverse : du Java qui lit un emplacement non declare ne recevrait
  // jamais rien, le launcher ne l'ecrivant pas.
  const readSlots = [...allJava.matchAll(/CosmeticState\.(?:get|has)\("([a-z]+)"\)/g)]
    .map((m) => m[1]);
  const declared = new Set(CosmeticInstaller.renderableSlots());
  const orphans = [...new Set(readSlots)].filter((s) => !declared.has(s));
  ok(orphans.length === 0,
     "aucun emplacement lu en Java mais jamais ecrit par le launcher" +
     (orphans.length ? " — " + orphans.join(", ") : ""));
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
