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
  /* La distinction est le coeur du sujet : ecrire un emplacement non rendu
     ferait croire au mod qu'il doit l'afficher, et il resterait muet.

     Le NOMBRE n'est pas fige : il a valu six, puis neuf, puis dix, et chaque
     fois le test tombait pour une raison qui n'etait pas une regression. Ce
     qui compte est que chaque emplacement declare rendu ait bien un rendu
     derriere lui — verifie un par un ci-dessous. */
  const renderable = CosmeticInstaller.renderableSlots();
  ok(renderable.length >= 6 && renderable.length <= 14,
     renderable.length + " emplacements rendus : " + renderable.join(", "));

  ok(CosmeticInstaller.isRenderable("cape"), "cape : rendue");
  ok(CosmeticInstaller.isRenderable("aura"), "aura : rendue");
  ok(CosmeticInstaller.isRenderable("crosshair"), "viseur : rendu");

  // Ajoutes avec les formations de particules orientees par le joueur.
  ok(CosmeticInstaller.isRenderable("back"), "ailes : rendues");
  ok(CosmeticInstaller.isRenderable("head"), "aureole : rendue");
  ok(CosmeticInstaller.isRenderable("pet"), "compagnon : rendu");

  /* Trois emplacements ont rejoint les rendus :
       chapeau     deux boites posees sur la tete (HatRenderer)
       etiquette   la couleur du nom au-dessus du joueur (EtiquetteRenderer)
       animation   une spirale qui monte le long du corps
     Aucun n'etait absent par oubli : chacun attendait son rendu. */
  ok(CosmeticInstaller.isRenderable("hat"), "chapeau : rendu");
  ok(CosmeticInstaller.isRenderable("nametag"), "etiquette : rendue");
  ok(CosmeticInstaller.isRenderable("animation"), "animation : rendue");

  /* L'emote a rejoint les rendus a son tour, et c'est le CATALOGUE qui a
     tranche : ses seize emotes ne decrivent aucun geste — ce sont seize
     STYLES, « Feu », « Glace », exactement comme les seize auras. Leur
     donner une animation du squelette aurait donc produit seize saluts
     identiques, distingues par un nom seul.

     Elle emprunte donc la grammaire de l'aura — le style choisit la
     particule — et s'en distingue par sa FORME, une spirale montante, et
     par le fait qu'elle se DECLENCHE. Permanente, elle se confondrait avec
     l'aura que le joueur porte peut-etre deja. */
  ok(CosmeticInstaller.isRenderable("emote"),
     "emote : rendue, declenchee a la touche");
}

console.log("\n=== « Visible en jeu » vaut pour LES DEUX versions ===");
{
  /* RENDERABLE_SLOTS est unique, et la boutique s'en sert pour annoncer
     « Visible en jeu » — quelle que soit la version lancee. Les mods, eux,
     sont ecrits deux fois.

     Quatre emplacements etaient donc annonces rendus et ne l'etaient qu'en
     1.8.9 : l'etiquette, l'aureole, le compagnon et l'animation. Un joueur
     qui en achetait un sur la 1.21 lisait « Visible en jeu » dans la
     boutique, payait, puis ne voyait rien. Aucune erreur nulle part — rien
     ne lisait ces emplacements, tout simplement.

     On cherche l'emplacement cite dans le code de CHAQUE arbre, hors du
     paquet `screen` : les ecrans se contentent de les lister pour les
     nommer a l'utilisateur, ce qui ne dessine rien sur le personnage. */
  const ARBRES = {
    "1.8.9": ROOT + "/mods-source/src/main/java/fr/evergreen/mods",
    "1.21.11": ROOT + "/mods-source-1.21/src/main/java/fr/evergreen/mods",
  };

  function sources(dir, acc) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === "screen") continue;
        sources(p, acc);
      } else if (e.name.endsWith(".java")) {
        acc.push(p);
      }
    }
    return acc;
  }

  for (const [version, dir] of Object.entries(ARBRES)) {
    const texte = sources(dir, []).map((f) => fs.readFileSync(f, "utf8")).join("\n");
    const absents = [...CosmeticInstaller.renderableSlots()]
      .filter((s) => !new RegExp('"' + s + '"').test(texte));

    ok(absents.length === 0,
       version + " : chaque emplacement annonce rendu est lu par le mod"
       + (absents.length ? " — jamais lu : " + absents.join(", ") : ""));
  }
}

console.log("\n=== Les autres joueurs aussi portent leurs effets ===");
{
  /* La 1.21 ne decorait que SOI : la boucle sur les joueurs proches
     n'existait pas, et un joueur qui achetait une aura etait le seul a la
     voir. Le canal de presence portait pourtant deja ce qu'ils equipent.

     Et le canal doit savoir TRADUIRE l'emplacement : `wornBy` recoit un
     identifiant annonce par un autre joueur et doit en deduire l'emplacement.
     S'il n'y arrive pas il rend null, et l'effet ne s'affiche que sur soi —
     en silence, sans la moindre trace.

     Les deux arbres s'y prennent differemment, et c'est assume. La 1.8.9 lit
     le catalogue JSON pose par le launcher, qui porte le champ `slot` : elle
     traduit donc n'importe quel emplacement sans rien coder en dur. La 1.21
     n'a pas cette bibliotheque et se sert d'une table de prefixes — fermee,
     parce que ces identifiants viennent du reseau. Une table fermee se
     perime : c'est elle qui ne connaissait ni halo, ni compagnon, ni
     animation. */
  for (const [version, chemin] of Object.entries({
    "1.8.9": "/mods-source/src/main/java/fr/evergreen/mods/",
    "1.21.11": "/mods-source-1.21/src/main/java/fr/evergreen/mods/",
  })) {
    const fx = fs.readFileSync(ROOT + chemin + "mods/CosmeticParticlesMod.java", "utf8");
    const presence = fs.readFileSync(ROOT + chemin + "EverGreenPresence.java", "utf8");

    ok(/EverGreenPresence\.wornBy\(/.test(fx),
       version + " : les effets des autres joueurs sont lus sur le canal de presence");
    ok(/MAX_AUTRES/.test(fx) && /PORTEE/.test(fx),
       version + " : et bornes en nombre comme en distance");

    /* Traduction generique : la bibliotheque lit `slot` dans le catalogue du
       launcher, donc aucun emplacement ne peut lui manquer. */
    const generique = /CosmeticLibrary\.piece\(/.test(presence);

    if (generique) {
      ok(true, version + " : la traduction passe par le catalogue du launcher, "
                       + "aucun emplacement ne peut y manquer");
    } else {
      for (const slot of ["aura", "trail", "footstep", "head", "pet", "animation"]) {
        ok(new RegExp('"' + slot + '"').test(presence),
           version + " : la table de prefixes traduit « " + slot + " »");
      }
    }
  }
}

console.log("\n=== Le chapeau : texture et geometrie s'accordent ===");
{
  /* Deux fichiers doivent dire la meme chose, et rien ne les relie :
   *
   *   tools/make-hat-textures.py  peint le patron des deux boites
   *   HatRenderer.java            declare leurs dimensions au rendu
   *
   * Un desaccord d'un seul pixel ne leve rien : la texture d'une face se
   * retrouve sur une autre, ou le chapeau devient un damier. C'est
   * exactement le genre de panne muette que ce projet passe son temps a
   * fermer — alors on confronte les deux sources. */
  const gen = fs.readFileSync(path.join(ROOT, "tools/make-hat-textures.py"), "utf8");
  const rnd = fs.readFileSync(path.join(ROOT,
    "mods-source/src/main/java/fr/evergreen/mods/HatRenderer.java"), "utf8");

  const boitePython = (nom) => {
    const m = new RegExp(nom + ' = \\{"l": (\\d+), "h": (\\d+), "p": (\\d+), '
                       + '"ox": (\\d+), "oy": (\\d+)\\}').exec(gen);
    return m ? { l: +m[1], h: +m[2], p: +m[3], ox: +m[4], oy: +m[5] } : null;
  };

  const calotte = boitePython("CALOTTE");
  const bord = boitePython("BORD");
  ok(!!calotte && !!bord, "les deux patrons sont declares dans le generateur");

  /* `new ModelPart(porteur, ox, oy)` puis `addCuboid(x, y, z, l, h, p)`. */
  const boiteJava = (apres) => {
    const part = rnd.slice(rnd.indexOf(apres));
    const o = /new ModelPart\(porteur, (\d+), (\d+)\)/.exec(part);
    const c = /addCuboid\(-?[\d.]+f, -?[\d.]+f, -?[\d.]+f, (\d+), (\d+), (\d+)\)/.exec(part);
    return (o && c) ? { ox: +o[1], oy: +o[2], l: +c[1], h: +c[2], p: +c[3] } : null;
  };

  const jCalotte = boiteJava("calotte = new ModelPart");
  const jBord = boiteJava("bord = new ModelPart");
  ok(!!jCalotte && !!jBord, "les deux boites sont declarees dans le rendu");

  for (const [nom, py, ja] of [["calotte", calotte, jCalotte], ["bord", bord, jBord]]) {
    ok(py.l === ja.l && py.h === ja.h && py.p === ja.p,
       nom + " : memes dimensions des deux cotes ("
       + [py.l, py.h, py.p].join("x") + " contre " + [ja.l, ja.h, ja.p].join("x") + ")");
    ok(py.ox === ja.ox && py.oy === ja.oy,
       nom + " : meme origine de patron (" + py.ox + "," + py.oy + ")");
  }

  /* Une texture par style du catalogue. Une seule manquante et ce style-la
     n'a pas de chapeau, sans que rien ne le dise. */
  const { buildCatalog } = require(ROOT + "/core/CosmeticCatalog");
  const chapeaux = buildCatalog().filter((i) => i.category === "hats");
  const dossier = path.join(ROOT, "assets/cosmetics/hats");

  ok(chapeaux.length > 0, chapeaux.length + " chapeaux au catalogue");
  const absents = chapeaux
    .map((i) => i.style + ".png")
    .filter((f) => !fs.existsSync(path.join(dossier, f)));
  ok(absents.length === 0,
     absents.length ? "textures manquantes : " + absents.join(", ")
                    : "chaque style a sa texture");

  /* Et elles font la taille que le rendu suppose : `textureWidth = 64` et
     `textureHeight = 64` dans HatRenderer. */
  ok(/textureWidth = 64/.test(rnd) && /textureHeight = 64/.test(rnd),
     "le rendu declare une planche de 64 x 64");

  const entete = fs.readFileSync(path.join(dossier, chapeaux[0].style + ".png"));
  ok(entete.readUInt32BE(16) === 64 && entete.readUInt32BE(20) === 64,
     "et les images en font autant : " + entete.readUInt32BE(16)
     + "x" + entete.readUInt32BE(20));
}

console.log("\n=== Ecriture pour le jeu ===");
{
  const { dataDir, gameDir, cosmetics, inst } = fresh();

  /* Une piece rendue, une autre rendue, et une qui ne l'est pas : c'est la
     coexistence des deux cas qui interesse ici.

     Le role de la piece non rendue a change deux fois : le chapeau, puis
     l'emote, tous deux dessines depuis. Il revient au FOND, et il y reste :
     un fond de launcher ne se dessinera JAMAIS en jeu, par nature. C'est le
     seul exemple que l'avancement du rendu ne perimera pas. */
  for (const id of ["capesart.nether", "particles.galaxy", "backgrounds.emerald"]) {
    cosmetics.grant(id);
    cosmetics.equip(id);
  }

  const r = inst.write();
  ok(r.ok, "ecriture reussie");
  ok(r.rendered.includes("cape") && r.rendered.includes("aura"),
     "cape et aura transmises : " + r.rendered.join(", "));
  ok(r.notRendered.length === 1 && r.notRendered[0].slot === "background",
     "le fond est signale comme non rendu en jeu, pas ignore en silence");

  const file = path.join(gameDir, "evergreen", "equipped.json");
  ok(fs.existsSync(file), "equipped.json ecrit");

  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  ok(!("background" in data.slots),
     "le fond n'est PAS dans slots (le mod ne doit pas croire devoir le rendre)");
  ok(data.notRendered.length === 1, "mais il figure dans notRendered");
  ok(data.slots.cape.style === "nether", "style transmis : " + data.slots.cape.style);
  ok(Array.isArray(data.slots.cape.colors) && data.slots.cape.colors.length === 2,
     "couleurs transmises");

  ok(fs.existsSync(path.join(gameDir, "evergreen", "capes", "active.png")),
     "texture de cape copiee sous un nom fixe");

  // Nom fixe : le mod n'a pas a connaitre la liste des styles, donc ajouter
  // une cape ne demande pas de reconstruire le mod.
  /* capes-art/, et non capes/ : la grille de capes unies a quitte le
     catalogue, l'emplacement n'est plus servi que par les capes
     illustrees. */
  const src = fs.readFileSync(path.join(ASSETS, "capes-art", "nether.png"));
  const dst = fs.readFileSync(path.join(gameDir, "evergreen", "capes", "active.png"));
  ok(src.equals(dst), "la texture copiee est bien celle du style equipe");

  cleanup(dataDir, gameDir);
}

console.log("\n=== Changement d'equipement ===");
{
  const { dataDir, gameDir, cosmetics, inst } = fresh();

  cosmetics.grant("capesart.nether"); cosmetics.equip("capesart.nether");
  inst.write();
  const first = fs.readFileSync(path.join(gameDir, "evergreen", "capes", "active.png"));

  cosmetics.grant("capesart.void"); cosmetics.equip("capesart.void");
  inst.write();
  const second = fs.readFileSync(path.join(gameDir, "evergreen", "capes", "active.png"));

  ok(!first.equals(second), "changer de cape change la texture transmise");

  const expected = fs.readFileSync(path.join(ASSETS, "capes-art", "void.png"));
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
  cosmetics.grant("capesart.nether"); cosmetics.equip("capesart.nether");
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

  /* Le CHEMIN de texture n'est plus dans CosmeticState.
   *
   * Il y figurait par un `capeTexturePath()` que personne n'appelait : le
   * chargement passe par CosmeticTexture depuis longtemps, et cette methode
   * etait le dernier vestige d'un etat anterieur. La retirer a fait rougir
   * cette assertion — qui lisait donc, depuis, une connaissance que le code
   * reel n'employait plus.
   *
   * On interroge maintenant les deux proprietaires veritables : le DOSSIER
   * est nomme par chaque cosmetique (capes, wings, hats) et le NOM DE
   * FICHIER est commun a tous, dans la classe qui charge. */
  const capeTex = fs.readFileSync(
    ROOT + "/mods-source/src/main/java/fr/evergreen/mods/CapeTexture.java",
    "utf8");
  const cosmTex = fs.readFileSync(
    ROOT + "/mods-source/src/main/java/fr/evergreen/mods/CosmeticTexture.java",
    "utf8");

  ok(capeTex.includes('"capes"'),
     "le dossier de la cape est nomme la ou la cape est declaree");
  ok(cosmTex.includes("active.png"),
     "et le nom de fichier la ou le chargement a lieu");
  ok(java.includes("runDirectory"),
     "le chemin vient du dossier d'execution, pas d'une supposition sur le systeme");
}

console.log("\n=== L'interface ne tient plus sa propre liste ===");
{
  /* Le probleme d'origine, et il etait reel : l'interface affichait « Visible
     en jeu » d'apres SA liste, le launcher decidait quoi ecrire d'apres la
     SIENNE. Deux listes qui doivent rester d'accord divergent toujours, et le
     symptome — une promesse de rendu qui n'arrive pas, ou l'inverse — est
     silencieux des deux cotes.

     Ce test comparait les deux copies. Il vaut mieux qu'il n'y en ait qu'une :
     le coeur dit maintenant, piece par piece, ce qu'elle fait (champ `effet`),
     et l'interface se contente de l'afficher. Ce qui doit rester vrai, c'est
     donc qu'aucune copie ne reapparaisse. */
  const app = fs.readFileSync(ROOT + "/renderer/app.js", "utf8");

  ok(!/INGAME_SLOTS\s*=\s*new Set/.test(app),
     "aucune liste d'emplacements recopiee dans l'interface");
  ok(/it\.effet/.test(app),
     "l'interface lit l'effet fourni par le coeur");

  /* Et le coeur doit reellement le fournir. Sans cela l'interface afficherait
     « Pas encore actif » sur tout le catalogue — l'effet etant absent, la
     valeur de repli s'appliquerait partout.

     Ce test exigeait les TROIS etats, puis deux. Depuis le masque capes
     (CosmeticCatalog.SLOTS_VISIBLES, 10/12/2026), la vitrine ne montre que des
     capes, toutes rendues en jeu : il n'en reste qu'UN occupe, « jeu ». Ce qui
     doit rester vrai ne change pas : aucune piece visible n'est inerte, et
     l'etat « jeu » est bien peuple. « inactif » et « launcher » existent
     toujours dans le code, mais aucune piece de la vitrine n'y tombe. */
  const { CosmeticManager, ShopManager } = require(ROOT + "/core/ShopManager.js");
  const save = { get: () => ({}), set: () => {} };
  const muet = { info() {}, warn() {}, error() {} };
  const shop = new ShopManager(new CosmeticManager(save, muet),
    { balance: 0, onChange() {} }, save, muet);

  const effets = {};
  for (const i of shop.list({})) effets[i.effet] = (effets[i.effet] || 0) + 1;

  ok(!effets.inactif && effets.jeu > 0,
     "aucune piece inerte dans la vitrine, et l'etat « jeu » est peuple : "
     + JSON.stringify(effets));
  const rendus = new Set(CosmeticInstaller.renderableSlots());
  const liste = shop.list({});
  ok(liste.filter((i) => i.effet === "jeu").every((i) => rendus.has(i.slot)),
     "tout ce qui est dit « jeu » porte un emplacement rendu");
  ok(liste.filter((i) => rendus.has(i.slot)).every((i) => i.effet === "jeu"),
     "et tout emplacement rendu est dit « jeu » : aucune piece rendue cachee");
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

  /* Le motif ne cherchait que CosmeticState.get/has. C'etait le seul moyen de
     lire un emplacement tant que les cosmetiques etaient locaux ; depuis qu'ils
     passent aussi par le canal de presence, un emplacement peut etre lu par
     styleDe() ou wornBy() sans que CosmeticState soit nomme. Le controle
     accusait alors un code parfaitement correct.

     L'intention, elle, n'a pas bouge : declarer un emplacement rendu est une
     promesse, et du code Java doit la tenir. On exige donc que l'emplacement
     apparaisse comme ARGUMENT d'une vraie lecture — pas seulement quelque part
     dans un fichier, ce qui passerait sur une simple mention en commentaire. */
  for (const slot of CosmeticInstaller.renderableSlots()) {
    const lecture = new RegExp(
      '(CosmeticState\\.(get|has)|styleDe|wornBy)\\([^;]*"' + slot + '"');
    ok(lecture.test(allJava), `l'emplacement '${slot}' est lu par du code Java`);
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

console.log("\n=== Formations de particules : aureole et compagnon ===");
{
  /* L'aureole et le compagnon sont places en coordonnees locales au joueur
     puis tournes selon son `yaw`. La panne caracteristique est d'oublier
     cette rotation : la formation reste alors alignee sur les axes du monde
     et pivote autour du joueur quand il se tourne. Rien ne la signale — le
     jeu affiche bien des particules. */
  const src = fs.readFileSync(
    ROOT + "/mods-source/src/main/java/fr/evergreen/mods/mods/CosmeticParticlesMod.java",
    "utf8");

  ok(/double rad = Math\.toRadians\(p\.yaw\)/.test(src),
     "la formation est orientee par le `yaw` du joueur");
  ok(/dx = u \* cos - f \* sin/.test(src) && /dz = u \* sin \+ f \* cos/.test(src),
     "rotation appliquee aux deux axes horizontaux");

  const haut = src.match(/HALO_HEIGHT = ([\d.]+)/);
  ok(haut !== null && parseFloat(haut[1]) > 1.85,
     "l'aureole est au-dessus de la tete : " + (haut && haut[1]));

  /* Le fichier documente qu'une emission a chaque battement saturerait le
     rendu. Chaque formation doit donc espacer ses emissions. */
  for (const nom of ["HALO_EVERY", "PET_EVERY", "AURA_EVERY"]) {
    const m = src.match(new RegExp(nom + " = (\\d+)"));
    ok(m !== null && parseInt(m[1], 10) >= 2,
       nom + " espace les emissions d'au moins deux battements : " + (m && m[1]));
  }

  /* Les ailes sont modelees depuis, pas emises en particules. Les deux a la
     fois se superposeraient : une aile en relief doublee d'un contour
     scintillant. */
  ok(!/CosmeticState\.get\("back"\)/.test(src),
     "le mod a particules ne dessine plus les ailes");
}

console.log("\n=== Ailes modelees ===");
{
  const dir = path.join(ASSETS, "wings");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".png"));
  ok(files.length === 16, "16 textures d'ailes : " + files.length);

  for (const f of files.slice(0, 3)) {
    const buf = fs.readFileSync(path.join(dir, f));
    ok(buf.readUInt32BE(16) === 64 && buf.readUInt32BE(20) === 32,
       `${f} au format 64x32 : ${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`);
  }

  /* La texture porte les deux ailes, l'une en miroir de l'autre. Le rendu
     decoupe la moitie gauche et la moitie droite : une texture non
     symetrique donnerait deux ailes differentes. */
  const gen = fs.readFileSync(ROOT + "/tools/make-wing-textures.py", "utf8");
  ok(/les deux ailes ne sont pas en miroir/.test(gen),
     "le generateur verifie lui-meme la symetrie");

  const rend = fs.readFileSync(
    ROOT + "/mods-source/src/main/java/fr/evergreen/mods/WingsRenderer.java", "utf8");

  ok(/new ModelPart\(porteur, TAILLE, 0\)/.test(rend)
     && /new ModelPart\(porteur, 0, 0\)/.test(rend),
     "chaque aile prend sa moitie de texture (decalages 32 et 0)");
  ok(/aileGauche\.mirror = true/.test(rend),
     "l'aile gauche est le miroir de la droite");
  ok(/addCuboid\([^)]*, 0\)/.test(rend),
     "profondeur nulle : un quadrilatere plat, pas une boite");

  /* Sans fusion, les zones transparentes de la texture se dessinent en
     noir — l'aile devient un rectangle. */
  ok(/enableBlend\(\)/.test(rend) && /blendFunc\(SRC_ALPHA, ONE_MINUS_SRC_ALPHA\)/.test(rend),
     "la transparence de la silhouette est prise en compte");
  ok(/disableCull\(\)/.test(rend),
     "faces visibles des deux cotes : une aile plate n'a pas d'envers");
  ok(/enableCull\(\)/.test(rend) && /disableBlend\(\)/.test(rend),
     "l'etat OpenGL est rendu comme il a ete trouve");
  ok((rend.match(/pushMatrix\(\)/g) || []).length
     === (rend.match(/popMatrix\(\)/g) || []).length,
     "autant d'empilements que de depilements de matrice");

  /* Ce controle exigeait « entity != client.player » — autrement dit il
     figeait comme invariant la LIMITATION que les ailes ne se voyaient que
     sur soi. C'etait vrai quand il a ete ecrit, et c'est devenu exactement
     l'inverse de ce qu'on veut : un test qui echoue quand on repare le
     defaut qu'il decrivait.

     Ce qui doit rester vrai, c'est le partage des sources — soi depuis le
     fichier local, les autres depuis le canal de presence — et le fait qu'une
     entite qui n'est pas un joueur n'ait jamais d'ailes. */
  ok(/entity == client\.player/.test(rend) && /WingTexture\.get\(\)/.test(rend),
     "sur soi, les ailes viennent du fichier ecrit par le launcher");
  ok(/EverGreenPresence\.wornBy\([^;]*"back"\)/.test(rend)
     && /CosmeticLibrary\.texture\(/.test(rend),
     "sur les autres, elles viennent du canal de presence");
  ok(/instanceof PlayerEntity/.test(rend),
     "un zombie ou un cheval n'a jamais d'ailes");
  ok(/catch \(Throwable/.test(rend),
     "une API absente ne doit pas interrompre le rendu du personnage");
}

console.log("\n=== Le mixin des ailes est declare et sans risque au demarrage ===");
{
  const cfg = JSON.parse(fs.readFileSync(
    ROOT + "/mods-source/src/main/resources/evergreen.mixins.json", "utf8"));
  ok((cfg.client || []).includes("LivingEntityRendererWingsMixin"),
     "le mixin est declare, sinon il ne s'applique jamais");

  const mx = fs.readFileSync(ROOT
    + "/mods-source/src/main/java/fr/evergreen/mods/mixin/LivingEntityRendererWingsMixin.java",
    "utf8");

  /* renderFeatures est appele DANS le repere du joueur : c'est ce qui evite
     de recalculer position et rotation a la main. */
  ok(/method = "renderFeatures"/.test(mx), "il s'accroche a renderFeatures");
  ok(/require = 0/.test(mx),
     "require = 0 : une cible manquee n'empeche pas Minecraft de demarrer");
}

console.log("\n=== Le launcher transmet bien la texture des ailes ===");
{
  const { dataDir, gameDir, cosmetics, inst } = fresh();

  cosmetics.grant("wings.dragon");
  cosmetics.equip("wings.dragon");
  inst.write();

  const dest = path.join(gameDir, "evergreen", "wings", "active.png");
  ok(fs.existsSync(dest), "wings/active.png ecrit dans le dossier de jeu");
  ok(fs.readFileSync(dest).equals(fs.readFileSync(path.join(ASSETS, "wings", "dragon.png"))),
     "c'est bien la texture du style equipe");

  // Retirer doit nettoyer, comme pour la cape.
  cosmetics.unequip("back");
  inst.write();
  ok(!fs.existsSync(path.join(gameDir, "evergreen", "wings")),
     "retirer les ailes supprime la texture");

  cleanup(dataDir, gameDir);
}

console.log("\n=== Bibliotheque : une texture de meme taille mais retouchee est recopiee ===");
{
  const { dataDir, gameDir, inst } = fresh();
  inst.write();
  const racine = path.join(gameDir, "evergreen", "textures", "capes");
  const nom = fs.readdirSync(racine).find((f) => f.endsWith(".png"));
  const copie = path.join(racine, nom);
  const bon = fs.readFileSync(copie);
  const abime = Buffer.from(bon);
  abime[abime.length - 1] ^= 0xff;   // meme taille, contenu different
  fs.writeFileSync(copie, abime);
  inst.write();
  ok(fs.readFileSync(copie).equals(bon), "la copie perimee de meme taille est remplacee");
  cleanup(dataDir, gameDir);
}

console.log("\n=== equipped.json est ecrit APRES les textures ===");
{
  /* Le mod 1.8.9 lit equipped.json puis la texture qu'il designe : poser le
     fichier d'abord laissait une fenetre ou il designait une texture pas
     encore en place. */
  const src = fs.readFileSync(ROOT + "/core/CosmeticInstaller.js", "utf8");
  const corps = src.slice(src.indexOf("  write(solde"), src.indexOf("  _copyTextures(slots)"));
  ok(corps.indexOf("this._copyTextures(") >= 0
     && corps.indexOf("this._copyTextures(") < corps.indexOf("\"equipped.json\""),
     "les textures sont copiees avant l'ecriture d'equipped.json");
}

console.log(fails ? "\n" + fails + " echec(s)" : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
