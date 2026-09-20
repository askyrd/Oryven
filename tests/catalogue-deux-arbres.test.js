"use strict";

/* Le catalogue du launcher, confronte aux DEUX arbres de mods.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ce fichier existe pour attraper
 * ------------------------------------------------------------------------
 *
 * core/mod-catalog.json est unique. Le launcher l'affiche tel quel, quelle
 * que soit la version lancee — il n'a aucune notion de version. Les mods,
 * eux, sont ecrits DEUX FOIS : mods-source pour la 1.8.9, mods-source-1.21
 * pour la 1.21.11.
 *
 * Un mod ajoute d'un seul cote produit donc une carte qu'on peut cocher et
 * qui ne fait rien sur l'autre version. Aucune erreur, aucun journal : le
 * joueur active « Emotes », appuie sur la touche, et rien ne se passe.
 *
 * C'est arrive. `cosmeticemote` a vecu trois jours au catalogue et dans le
 * seul arbre 1.8.9 ; en 1.21 la case existait, cochable, sans rien derriere.
 * Le controle qui existait — tests/mods-screen.test.js — n'allait que dans
 * un sens (tout mod enregistre a un nom au catalogue) et ne lisait que
 * l'arbre 1.8.9. Les deux angles morts se recouvraient exactement.
 *
 * ------------------------------------------------------------------------
 * L'echappatoire, et pourquoi elle est legitime
 * ------------------------------------------------------------------------
 *
 * UNAVAILABLE, dans renderer/app.js, declare les mods du catalogue qu'on ne
 * propose PAS a l'activation. Un mod absent d'un arbre y est acceptable :
 * le joueur ne peut pas le cocher, donc rien ne lui ment. `hitdelay` est
 * dans ce cas — il affiche le delai d'attaque, que la 1.8.9 n'a tout
 * simplement pas.
 *
 * Ce qui est refuse ici, c'est la combinaison : offert a l'activation ET
 * absent d'un arbre.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const ARBRES = {
  "1.8.9": "mods-source/src/main/java/fr/evergreen/mods/ModManager.java",
  "1.21.11": "mods-source-1.21/src/main/java/fr/evergreen/mods/ModManager.java",
};

/* Les identifiants reellement enregistres, lus dans registerAll(). C'est la
   seule liste qui compte : une classe presente mais jamais `reg(...)` ne
   tourne pas, et un `reg(...)` sans classe ne compilerait pas. */
function enregistres(chemin) {
  return new Set([...lire(chemin).matchAll(/^\s*reg\("([a-z0-9_]+)"/gm)].map((m) => m[1]));
}

/* Un ensemble declare dans app.js, lu par son nom. */
function ensembleDuLauncher(nom) {
  const app = lire("renderer/app.js");
  const m = new RegExp("const " + nom + " = new Set\\(\\[([\\s\\S]*?)\\]\\)").exec(app);
  if (!m) return null;
  return new Set([...m[1].matchAll(/"([a-z0-9_]+)"/g)].map((x) => x[1]));
}

const CATALOGUE = require(ROOT + "/core/mod-catalog.json")
  .flatMap((g) => g.items.map((m) => m.id));

const INDISPONIBLES = ensembleDuLauncher("UNAVAILABLE");
const PERMANENTS = ensembleDuLauncher("ALWAYS_ON");

console.log("\n=== Les deux listes se lisent ===");
{
  ok(CATALOGUE.length > 40, "le catalogue porte " + CATALOGUE.length + " mods");
  ok(INDISPONIBLES !== null && INDISPONIBLES.size > 0,
     "UNAVAILABLE est lisible dans app.js : "
     + (INDISPONIBLES ? [...INDISPONIBLES].join(", ") : "introuvable"));
  ok(PERMANENTS !== null, "ALWAYS_ON aussi");
  ok(new Set(CATALOGUE).size === CATALOGUE.length,
     "aucun identifiant en double au catalogue");
}

console.log("\n=== Rien n'est enregistre sans nom au catalogue ===");
{
  /* Sens deja couvert pour la 1.8.9 par tests/mods-screen.test.js ; il
     manquait pour la 1.21. Un mod sans entree au catalogue s'affiche en jeu
     sous son identifiant brut — « cosmeticemote » au lieu de « Emotes ». */
  const noms = new Set(CATALOGUE);
  for (const [version, chemin] of Object.entries(ARBRES)) {
    const absents = [...enregistres(chemin)].filter((id) => !noms.has(id));
    ok(absents.length === 0,
       version + " : chaque mod enregistre a un nom au catalogue"
       + (absents.length ? " — manquants : " + absents.join(", ") : ""));
  }
}

console.log("\n=== Rien n'est proposable sans exister des deux cotes ===");
{
  const a = enregistres(ARBRES["1.8.9"]);
  const b = enregistres(ARBRES["1.21.11"]);

  const fautifs = CATALOGUE.filter(
    (id) => (!a.has(id) || !b.has(id)) && !INDISPONIBLES.has(id));

  for (const id of fautifs) {
    console.log("      " + id + " — absent de "
      + (!a.has(id) ? "1.8.9" : "") + (!a.has(id) && !b.has(id) ? " et " : "")
      + (!b.has(id) ? "1.21.11" : ""));
  }
  ok(fautifs.length === 0,
     fautifs.length
       ? fautifs.length + " mod(s) cochables dans le launcher sans rien derriere sur une version"
       : "tout mod proposable est implemente en 1.8.9 ET en 1.21.11");

  /* L'ecart RESTANT est connu et assume, mais il doit rester celui-la : un
     nouveau mod absent d'un arbre doit faire rougir le test ci-dessus, pas
     s'ajouter discretement a une liste d'exceptions. */
  const ecart = CATALOGUE.filter((id) => !a.has(id) || !b.has(id));
  ok(ecart.length === 1 && ecart[0] === "hitdelay",
     "le seul mod absent d'un arbre est hitdelay, declare indisponible : "
     + (ecart.join(", ") || "aucun"));
}

console.log("\n=== UNAVAILABLE ne porte rien de mort ===");
{
  const noms = new Set(CATALOGUE);
  const fantomes = [...INDISPONIBLES].filter((id) => !noms.has(id));
  ok(fantomes.length === 0,
     "chaque mod declare indisponible existe au catalogue"
     + (fantomes.length ? " — inconnus : " + fantomes.join(", ") : ""));

  /* Un mod a la fois permanent et indisponible serait force actif tout en
     etant declare sans effet : les deux ne peuvent pas etre vrais. */
  const contradictoires = [...INDISPONIBLES].filter((id) => PERMANENTS.has(id));
  ok(contradictoires.length === 0,
     "aucun mod n'est a la fois permanent et indisponible"
     + (contradictoires.length ? " — " + contradictoires.join(", ") : ""));
}

console.log("\n=== L'emote, des deux cotes ===");
{
  const a = enregistres(ARBRES["1.8.9"]);
  const b = enregistres(ARBRES["1.21.11"]);

  ok(a.has("cosmeticemote") && b.has("cosmeticemote"),
     "cosmeticemote est enregistre dans les deux arbres");
  ok(!PERMANENTS.has("cosmeticemote"),
     "et reste optionnel : une emote se declenche, elle ne s'impose pas");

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
