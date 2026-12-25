"use strict";

/* Le catalogue du launcher, confronte aux DEUX arbres de mods.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ce fichier existe pour attraper
 * ------------------------------------------------------------------------
 *
 * core/mod-catalog.json est unique : il donne les noms et les descriptions.
 * Les mods, eux, sont ecrits DEUX FOIS — mods-source pour la 1.8.9,
 * mods-source-1.21 pour la 1.21.11 — et les deux arbres ne disent pas la
 * meme chose.
 *
 * Un mod ajoute d'un seul cote produit donc une carte qu'on peut cocher et
 * qui ne fait rien sur l'autre version. Aucune erreur, aucun journal : le
 * joueur active « Emotes », appuie sur la touche, et rien ne se passe.
 *
 * C'est arrive. `cosmeticemote` a vecu trois jours au catalogue et dans le
 * seul arbre 1.8.9. Le controle qui existait — tests/mods-screen — n'allait
 * que dans un sens (tout mod enregistre a un nom au catalogue) et ne lisait
 * que l'arbre 1.8.9. Les deux angles morts se recouvraient exactement.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier garde, maintenant qu'il y a une table
 * ------------------------------------------------------------------------
 *
 * core/ModsParVersion.js dit ce que chaque version porte : les mods
 * absents, ceux qui sont forces, ceux qui n'ont aucun effet. C'est de la
 * DONNEE, et une donnee recopiee d'un fichier Java derive toujours.
 *
 * Ce test est le seul lien entre les deux. Il confronte la table a ce que
 * les ModManager.java font REELLEMENT — eux tournent dans le jeu, ils ont
 * toujours raison — et refuse toute difference.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const trie = (a) => a.slice().sort().join(", ");

const ARBRES = {
  "1.8.9": "mods-source/src/main/java/fr/evergreen/mods/ModManager.java",
  "1.21.11": "mods-source-1.21/src/main/java/fr/evergreen/mods/ModManager.java",
};

/* Les identifiants reellement enregistres, lus dans registerAll(). C'est la
   seule liste qui compte : une classe presente mais jamais `reg(...)` ne
   tourne pas, et un `reg(...)` sans classe ne compilerait pas. */
function enregistres(chemin) {
  return [...lire(chemin).matchAll(/^\s*reg\("([a-z0-9_]+)"/gm)].map((m) => m[1]);
}

/* Un ensemble Java, quelle que soit sa construction — Set.of, HashSet,
   unmodifiableSet(Arrays.asList(...)). Set.of() n'existe qu'a partir de
   Java 9, indisponible sous --release 8 : la forme change d'un arbre a
   l'autre, et figer une syntaxe ici serait perime au prochain ajout. */
function ensembleJava(chemin, nom) {
  const m = new RegExp(nom + "\\s*=([\\s\\S]*?);").exec(lire(chemin));
  if (!m) return null;
  return [...m[1].matchAll(/"([a-z0-9_]+)"/g)].map((x) => x[1]);
}

const MPV = require(ROOT + "/core/ModsParVersion");
const CATALOGUE = MPV.tousLesMods();

console.log("\n=== La table et le catalogue se lisent ===");
{
  ok(CATALOGUE.length > 40, "le catalogue porte " + CATALOGUE.length + " mods");
  ok(new Set(CATALOGUE).size === CATALOGUE.length,
     "aucun identifiant en double au catalogue");
  ok(trie(MPV.versions()) === trie(Object.keys(ARBRES)),
     "la table couvre exactement les arbres presents : " + MPV.versions().join(", "));
}

console.log("\n=== La table dit ce que le Java fait ===");
{
  for (const [version, chemin] of Object.entries(ARBRES)) {
    const t = MPV.pourVersion(version);
    const regs = enregistres(chemin);

    /* Les mods que la table annonce pour cette version doivent etre
       exactement ceux que son ModManager enregistre. Un ecart dans un sens
       donne une case sans rien derriere ; dans l'autre, un mod qui tourne
       sans jamais apparaitre. */
    ok(trie(t.mods) === trie(regs),
       version + " : les mods annonces sont ceux enregistres ("
       + t.mods.length + " / " + regs.length + ")");

    const enTrop = t.mods.filter((m) => !regs.includes(m));
    const oublies = regs.filter((m) => !t.mods.includes(m));
    if (enTrop.length) console.log("      annonces mais absents du Java : " + enTrop.join(", "));
    if (oublies.length) console.log("      enregistres mais absents de la table : " + oublies.join(", "));

    /* Les permanents : le launcher ne dessine aucune case pour eux, le Java
       ignore la configuration a leur sujet. Une divergence donne soit une
       carte verrouillee sans raison, soit un mod qu'on croit pouvoir
       eteindre et qui reste actif. */
    const alwaysOn = ensembleJava(chemin, "ALWAYS_ON");
    ok(alwaysOn !== null, version + " : ALWAYS_ON se lit dans le Java");
    ok(alwaysOn && trie(t.permanents) === trie(alwaysOn),
       version + " : memes mods permanents que le Java — "
       + (alwaysOn ? trie(alwaysOn) : "?"));

    /* Les inertes : declares des deux cotes, sinon l'ecran en jeu propose
       d'activer ce que le launcher refuse — ou l'inverse. */
    const indispo = ensembleJava(chemin, "INDISPONIBLES");
    ok(indispo !== null,
       version + " : INDISPONIBLES se lit dans le Java"
       + (indispo === null ? " — absent, l'ecran en jeu proposerait des mods inertes" : ""));
    ok(indispo && trie(t.sansEffet) === trie(indispo),
       version + " : memes mods sans effet que le Java — "
       + (indispo ? trie(indispo) : "?"));

    /* Et le Java doit s'en servir, pas seulement le declarer. */
    const src = lire(chemin);
    ok(/INDISPONIBLES\.contains\(modId\)\)\s*return false;/.test(src),
       version + " : isModEnabled repond faux pour un mod sans effet");
  }
}

console.log("\n=== Rien n'est enregistre sans nom au catalogue ===");
{
  const noms = new Set(CATALOGUE);
  for (const [version, chemin] of Object.entries(ARBRES)) {
    const absents = enregistres(chemin).filter((id) => !noms.has(id));
    ok(absents.length === 0,
       version + " : chaque mod enregistre a un nom au catalogue"
       + (absents.length ? " — manquants : " + absents.join(", ") : ""));
  }
}

console.log("\n=== Rien n'est proposable sans exister sur cette version ===");
{
  /* L'invariant final, celui qui compte pour le joueur : une carte cochable
     doit correspondre a du code qui tourne SUR LA VERSION CHOISIE. */
  for (const version of MPV.versions()) {
    const t = MPV.pourVersion(version);
    const regs = new Set(enregistres(ARBRES[version]));
    const menteuses = t.reglables.filter((id) => !regs.has(id));
    ok(menteuses.length === 0,
       version + " : toute case cochable a du code derriere"
       + (menteuses.length ? " — " + menteuses.join(", ") : "")
       + " (" + t.reglables.length + " reglables)");
  }

  /* L'ecart entre les deux arbres est connu ; il doit rester celui-la. Un
     mod ajoute d'un seul cote sans etre declare `absent` fera rougir le
     bloc « la table dit ce que le Java fait » juste au-dessus. */
  const a = MPV.pourVersion("1.8.9");
  ok(trie(a.absents) === "hitdelay",
     "le seul mod absent d'un arbre reste hitdelay : " + (trie(a.absents) || "aucun"));
  /* Animations 1.7 (Block Hit) n'a pas d'objet en 1.21 : l'epee n'y bloque
     plus. Il est declare absent plutot que propose sans effet. */
  ok(trie(MPV.pourVersion("1.21.11").absents) === "animations17, nohitdelay, perfengine, souris",
     "et la 1.21.11 ne s'ecarte que d'animations17, nohitdelay, perfengine et souris : "
     + (trie(MPV.pourVersion("1.21.11").absents) || "aucun"));
}

console.log("\n=== L'interface ne tient plus sa propre copie ===");
{
  /* Les deux listes vivaient en dur dans app.js, valables pour toutes les
     versions. Les y remettre annulerait tout ce que ce fichier garde. */
  const app = lire("renderer/app.js");
  ok(!/const ALWAYS_ON = new Set\(\[/.test(app),
     "aucune liste de mods permanents recopiee dans l'interface");
  ok(!/const UNAVAILABLE = new Set\(\[/.test(app),
     "aucune liste de mods inertes non plus");
  ok(/eg\.modsVersions\(\)/.test(app),
     "l'interface demande la table au coeur");
  ok(/estPermanent\(|estSansEffet\(|estAbsent\(/.test(app),
     "et decide carte par carte a partir d'elle");

  /* Le pont doit exister de bout en bout : sans le canal ou sans le
     gestionnaire, l'appel echoue et tout redevient neutre — en silence. */
  ok(/modsVersions:\s*\(\)\s*=>\s*ipcRenderer\.invoke\("mods-versions"\)/
     .test(lire("preload.js")), "le preload expose modsVersions");
  ok(/ipcMain\.handle\("mods-versions"/.test(lire("main.js")),
     "et le processus principal y repond");
}

console.log("\n=== L'emote, des deux cotes ===");
{
  for (const version of MPV.versions()) {
    ok(MPV.pourVersion(version).mods.includes("cosmeticemote"),
       version + " : cosmeticemote est porte");
    ok(!MPV.pourVersion(version).permanents.includes("cosmeticemote"),
       version + " : et reste optionnel — une emote se declenche, elle ne s'impose pas");
  }

  /* Le rendu tient a une seule table de styles. La recopier dans l'emote
     aurait garanti la divergence au premier style ajoute. */
  for (const [version, racine] of [
    ["1.8.9", "mods-source/src/main/java/fr/evergreen/mods/mods/"],
    ["1.21.11", "mods-source-1.21/src/main/java/fr/evergreen/mods/mods/"],
  ]) {
    const emote = lire(racine + "CosmeticEmoteMod.java");
    const particules = lire(racine + "CosmeticParticlesMod.java");

    ok(/CosmeticParticlesMod\.particleFor\(/.test(emote),
       version + " : l'emote emprunte la table de styles des particules");
    ok(/public static ParticleType|public static ParticleEffect/.test(particules),
       version + " : cette table est bien exposee, sinon rien ne compile");
    ok(!/case "fire"/.test(emote),
       version + " : et l'emote n'en tient pas une seconde copie");
  }
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
