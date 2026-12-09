"use strict";

/* Revue en equipe rouge : on attaque, on ne relit pas.
 *
 * Le contournement trouve a la treizieme passe tenait en une ligne de code :
 *
 *     const BUILTIN_MOD_RE = /^evergreen-mods.*\.jar$/i;
 *
 * Tout jar dont le NOM commencait par « evergreen-mods » etait approuve
 * d'office, sans la moindre empreinte. Renommer killaura.jar en
 * evergreen-mods-killaura.jar suffisait donc a franchir le controle
 * d'avant-lancement — sans toucher a la configuration, sans droit
 * particulier, sans rien inscrire dans la liste blanche.
 *
 * Et la surveillance en jeu ne rattrapait rien : elle prend sa reference AU
 * LANCEMENT, donc l'intrus etait deja dans la base de confiance.
 *
 * Ce fichier rejoue les attaques. Il doit rester vert : chacune doit etre
 * bloquee, et l'etat sain doit continuer de passer — un anti-triche qui
 * refuse les mods legitimes ne sert a rien non plus.
 */

const os = require("os");
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const L = require(ROOT + "/launcher.js");
const { SaveManager } = require(ROOT + "/core/SaveManager");
const { CosmeticManager } = require(ROOT + "/core/ShopManager");
const { codeSeul } = require("./helpers/code-seul");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const quiet = { info() {}, warn() {}, error() {} };

const VRAI_JAR = path.join(ROOT, "assets", "mods", "evergreen-mods-1.0.0.jar");

/* Le barrage reel, tel que main.js le pose : un usurpateur bloque TOUJOURS,
   un jar inconnu bloque si le joueur n'a pas desactive le controle. */
function bloque(scan, blocageActif = true) {
  if (scan.usurpateurs && scan.usurpateurs.length) return true;
  return blocageActif && scan.unknown.length > 0;
}

function terrain() {
  const gameDir = fs.mkdtempSync(path.join(os.tmpdir(), "rouge-"));
  const modsDir = path.join(gameDir, "mods");
  fs.mkdirSync(modsDir, { recursive: true });
  fs.copyFileSync(VRAI_JAR, path.join(modsDir, "evergreen-mods-1.0.0.jar"));
  return { gameDir, modsDir };
}
const scan = (gameDir, allow) => L.scanModsFolder(gameDir, allow || [], ROOT);

console.log("\n=== Le jar authentique passe (sinon l'anti-triche est inutile) ===");
{
  const { gameDir } = terrain();
  const s = scan(gameDir);
  ok(!bloque(s), "un dossier mods sain n'est pas bloque");
  ok((s.usurpateurs || []).length === 0, "le vrai jar n'est pas pris pour un usurpateur");
}

console.log("\n=== Un jar EverGreen perime se REPARE, il ne bloque pas ===");
{
  /* Le controle refusait de lancer et renvoyait vers l'onglet Mods,
     « reinstalle-le ». C'etait demander a la main un geste que le launcher
     sait faire seul : il EMBARQUE ce jar et possede deja le code qui
     l'installe.

     Le cas normal est le plus benin des deux : le launcher vient d'etre mis
     a jour, le jar du dossier de jeu date de la version precedente. Bloquer
     la partie pour cela revient a punir le joueur d'avoir accepte une mise
     a jour — et c'est exactement ce qui lui est arrive. */
  const { gameDir, modsDir } = terrain();

  /* Un jar d'une version anterieure : meme nom, contenu different. */
  fs.writeFileSync(path.join(modsDir, "evergreen-mods-1.0.0.jar"),
                   "PK ancienne version du mod");

  const avant = scan(gameDir);
  ok((avant.usurpateurs || []).includes("evergreen-mods-1.0.0.jar"),
     "un jar perime est bien detecte");

  /* La reparation, telle que main.js la fait : on installe le NOTRE. */
  const { FabricInstaller } = require(ROOT + "/core/FabricInstaller");
  const r = new FabricInstaller(gameDir, quiet).installMods(VRAI_JAR);
  ok(r.ok, "le launcher reinstalle son propre jar");

  const apres = scan(gameDir);
  ok((apres.usurpateurs || []).length === 0 && !bloque(apres),
     "et le dossier est redevenu sain : plus rien ne bloque");
}

console.log("\n=== Reparer, c'est ECRASER — la garantie ne faiblit pas ===");
{
  /* Dans le cas malveillant, remplacer est aussi la bonne reaction : on ne
     fait pas confiance au fichier, on le SUPPRIME et on met le notre. Le
     refus devient inutile, la protection reste entiere. */
  const { gameDir, modsDir } = terrain();
  const faux = path.join(modsDir, "evergreen-mods-killaura.jar");
  fs.writeFileSync(faux, "PK contenu de triche");

  ok((scan(gameDir).usurpateurs || []).includes("evergreen-mods-killaura.jar"),
     "l'usurpateur est detecte");

  const { FabricInstaller } = require(ROOT + "/core/FabricInstaller");
  new FabricInstaller(gameDir, quiet).installMods(VRAI_JAR);

  ok(!fs.existsSync(faux),
     "le fichier de triche est SUPPRIME, pas seulement ignore");

  const restants = fs.readdirSync(modsDir).filter((f) => /\.jar$/i.test(f));
  ok(restants.length === 1 && restants[0] === "evergreen-mods-1.0.0.jar",
     "il ne reste que le jar authentique : " + restants.join(", "));

  const apres = scan(gameDir);
  ok((apres.usurpateurs || []).length === 0, "et le controle est satisfait");
}

console.log("\n=== Attaque : un jar de triche sous son vrai nom ===");
{
  const { gameDir, modsDir } = terrain();
  fs.writeFileSync(path.join(modsDir, "killaura.jar"), "PK contenu de triche");
  const s = scan(gameDir);
  ok(s.unknown.includes("killaura.jar"), "il est vu comme inconnu");
  ok(bloque(s), "et le lancement est bloque");
}

console.log("\n=== Attaque : le meme jar, renomme en evergreen-mods-* ===");
{
  const { gameDir, modsDir } = terrain();
  fs.writeFileSync(path.join(modsDir, "evergreen-mods-killaura.jar"), "PK contenu de triche");
  const s = scan(gameDir);
  ok((s.usurpateurs || []).includes("evergreen-mods-killaura.jar"),
    "le renommage ne trompe plus : il est signale comme usurpateur");
  ok(bloque(s), "et le lancement est bloque");
  ok(!s.unknown.includes("evergreen-mods-killaura.jar"),
    "il est classe a part des mods inconnus — les deux appellent des gestes differents");
}

console.log("\n=== Attaque : le vrai jar dont on modifie un seul octet ===");
{
  const { gameDir, modsDir } = terrain();
  const buf = fs.readFileSync(VRAI_JAR);
  buf[Math.floor(buf.length / 2)] ^= 0xff;
  fs.writeFileSync(path.join(modsDir, "evergreen-mods-1.0.0-patche.jar"), buf);
  const s = scan(gameDir);
  ok((s.usurpateurs || []).includes("evergreen-mods-1.0.0-patche.jar"),
    "un octet modifie suffit a le demasquer");
  ok(bloque(s), "et le lancement est bloque");
}

console.log("\n=== Attaque : desactiver le blocage des mods inconnus ===");
{
  /* Ce reglage existe et se respecte : il dit « je choisis moi-meme mes
     mods ». Il ne dit PAS « accepte qu'un fichier se fasse passer pour le
     tien » — confondre les deux etait le contournement. */
  const { gameDir, modsDir } = terrain();
  fs.writeFileSync(path.join(modsDir, "sodium.jar"), "PK mod tiers legitime");
  fs.writeFileSync(path.join(modsDir, "evergreen-mods-killaura.jar"), "PK contenu de triche");
  const s = scan(gameDir);

  ok(!bloque({ unknown: s.unknown, usurpateurs: [] }, false),
    "blocage desactive : un mod tiers passe, comme le joueur l'a demande");
  ok(bloque(s, false),
    "mais l'usurpateur reste bloque MEME blocage desactive");
}

console.log("\n=== Attaque : inscrire l'usurpateur dans la liste blanche ===");
{
  /* 09/12 : la liste blanche porte des EMPREINTES, scellees par le
     launcher. Un NOM inscrit a la main ne vaut plus rien ; seule
     l'empreinte exacte du fichier passe (cas d'un jar pose par le launcher). */
  const { gameDir, modsDir } = terrain();
  const p = path.join(modsDir, "evergreen-mods-killaura.jar");
  fs.writeFileSync(p, "PK contenu de triche");
  ok(bloque(scan(gameDir, ["evergreen-mods-killaura.jar"])),
    "un nom inscrit a la main dans la liste blanche ne passe plus");
  const h = require("crypto").createHash("sha256").update(fs.readFileSync(p)).digest("hex");
  ok(!bloque(scan(gameDir, { "evergreen-mods-killaura.jar": h })),
    "seule l'empreinte exacte, posee par le launcher, passe");
}

console.log("\n=== La regle vit bien dans le code, pas dans un commentaire ===");
{
  const src = codeSeul(fs.readFileSync(path.join(ROOT, "launcher.js"), "utf8"));
  ok(/empreintesEmbarquees/.test(src),
    "scanModsFolder consulte les empreintes des jars embarques");
  ok(/usurpateurs/.test(src), "et rend une liste d'usurpateurs");
  ok(/createHash/.test(src), "la comparaison porte sur une empreinte, pas sur un nom");

  const m = codeSeul(fs.readFileSync(path.join(ROOT, "main.js"), "utf8"));
  ok(/scan\.usurpateurs/.test(m), "main.js bloque sur les usurpateurs");
}

console.log("\n=== Forger le profil local ne franchit pas la frontiere en ligne ===");
{
  /* La forge du profil est possible et le fichier le dit lui-meme : la cle
     figure dans le code source, donc le programme et l'utilisateur la
     detiennent tous deux. Ce qui compte est qu'elle n'achete rien qui
     survive a une connexion : le serveur fait foi. */
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rougeforge-"));
  const save = new SaveManager(dir, quiet);
  save.load();
  save.get().coins = 999999999;            // comme si le fichier avait ete forge
  const cos = new CosmeticManager(save, quiet);
  const piece = cos.items[0].id;
  cos.grant(piece);
  ok(cos.owns(piece), "hors-ligne, la piece est bien obtenue");

  /* Ce que fait main.js en mode Microsoft : le serveur ne la connait pas. */
  const duServeur = new Set([]);
  for (const id of cos.ownedIds()) if (!duServeur.has(id)) cos.revoke(id);

  ok(!cos.owns(piece),
    "des la synchronisation avec le serveur, elle est retiree");
  ok(Object.keys(cos.equippedAll()).length === 0,
    "et elle n'est plus equipee");
}

console.log(fails ? "\n" + fails + " echec(s)" : "\nTout est vert");
process.exit(fails ? 1 : 0);
