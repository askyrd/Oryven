"use strict";

/* La piece d'un autre joueur doit etre LA SIENNE.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ce fichier garde
 * ------------------------------------------------------------------------
 *
 * Le canal de presence ne transmet que des IDENTIFIANTS — jamais un chemin,
 * jamais un style. C'est voulu : un client modifie ne doit pas pouvoir faire
 * afficher une piece qu'il n'a pas achetee. Il faut donc traduire
 * l'identifiant en texture, et c'est le catalogue qui tranche.
 *
 * Cette traduction manquait dans l'arbre 1.21. `HatFeature` et
 * `WingsFeature` faisaient a la place :
 *
 *     String id = EverGreenPresence.wornBy(lui, "hat");
 *     return id == null ? null : TEXTURE.get();
 *
 * `TEXTURE.get()` est « hats/active.png » — la piece du joueur LOCAL. Tout
 * autre joueur portant un chapeau portait donc le NOTRE. Ce n'est pas
 * « rien », c'est FAUX, et c'est pire : deux joueurs aux pieces differentes
 * paraissaient habilles pareil, et l'on ne pouvait pas s'en apercevoir en
 * jouant seul.
 *
 * Le mixin de cape, lui, refusait carrement de rendre celle des autres. Son
 * commentaire disait pourquoi — « sans ce test, tous les joueurs visibles
 * porteraient la meme cape, ce qui serait a la fois faux et deroutant ». Le
 * constat etait juste. La conclusion a tenu trop longtemps : il manquait
 * seulement la traduction.
 *
 * L'arbre 1.8.9 fait cette traduction depuis toujours, par
 * `CosmeticLibrary.texture(id)`. Les deux arbres doivent donc se tenir, et
 * c'est ce que ce fichier verifie.
 */

const fs = require("fs");
const path = require("path");
const { codeSeul, sansCommentaires } = require("./helpers/code-seul");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const code = (p) => codeSeul(lire(p));

/* Avec les chaines, sans la prose.
 *
 * Le nom d'un emplacement — « hat », « back », « cape » — est un LITTERAL,
 * que codeSeul efface a dessein. L'affirmer sur la lecture nettoyee echouait
 * donc sur du code parfaitement correct : l'en-tete de code-seul.js dit
 * exactement cela, et je m'y suis pris les pieds en l'ecrivant. */
const avecChaines = (p) => sansCommentaires(lire(p));

console.log("");
console.log("=== Chaque rendu par joueur passe par le CATALOGUE ===");
{
  /* Les trois endroits de la 1.21 qui dessinent une piece d'autrui. Chacun
     doit traduire l'identifiant, et aucun ne doit retomber sur la texture
     locale — qui est precisement ce qu'ils faisaient. */
  const sources = [
    ["chapeau", "mods-source-1.21/src/main/java/fr/evergreen/mods/HatFeature.java", "hat"],
    ["ailes", "mods-source-1.21/src/main/java/fr/evergreen/mods/WingsFeature.java", "back"],
    ["cape", "mods-source-1.21/src/main/java/fr/evergreen/mods/mixin/PlayerCapeMixin.java", "cape"],
  ];

  for (const [nom, f, slot] of sources) {
    const src = code(f);

    /* Les arguments peuvent contenir un appel — `autre.getUuid()` — donc une
       parenthese fermante : un motif qui s'arretait au premier « ) » ratait
       justement le cas de la cape. On tolere soixante caracteres. */
    ok(new RegExp('wornBy\\([\\s\\S]{0,60}?"' + slot + '"').test(avecChaines(f)),
       nom + " : l'identifiant vient du canal de presence");

    ok(/CosmeticTexture\.dePiece\(/.test(src),
       nom + " : et il est traduit par le catalogue");

    /* Le point du fichier. Rendre `TEXTURE.get()` ou `CapeTexture.get()`
       APRES avoir consulte le canal, c'est habiller autrui de sa propre
       piece. On verifie donc qu'aucune des deux ne suit un wornBy. */
    const apres = src.slice(src.indexOf("wornBy"));
    ok(!/TEXTURE\.get\(\)/.test(apres) && !/CapeTexture\.get\(\)/.test(apres),
       nom + " : la texture LOCALE n'est pas servie aux autres");
  }
}

console.log("");
console.log("=== Rien n'est construit a partir du reseau ===");
{
  /* `dePiece` est la seule porte, et elle passe par `duCatalogue`, qui
     valide le chemin. Un identifiant inconnu doit rendre null — pas un
     chemin devine a partir de l'identifiant. */
  const src = code("mods-source-1.21/src/main/java/fr/evergreen/mods/CosmeticTexture.java");

  ok(/public static Identifier dePiece\(/.test(src), "dePiece existe");
  ok(/CoffreEverGreen\.piece\(id\)/.test(src),
     "elle interroge le catalogue, pas le systeme de fichiers");
  ok(/duCatalogue\(p\.tex\(\)\)/.test(src),
     "et le chemin vient de la piece trouvee");

  const corps = src.slice(src.indexOf("public static Identifier dePiece"),
                          src.indexOf("public static synchronized Identifier duCatalogue"));
  ok(/if \(p == null\) return null;/.test(corps),
     "un identifiant inconnu ne donne rien");
  ok(!/resolve\(id\)/.test(corps) && !/\+ id/.test(corps),
     "l'identifiant recu n'entre jamais dans un chemin");

  /* Et la validation du chemin reste en place sous `duCatalogue` : c'est
     elle qui refuse un « .. » venu du catalogue lui-meme. */
  ok(/cheminSur\(tex\)/.test(src),
     "le chemin du catalogue est valide avant d'etre ouvert");
}

console.log("");
console.log("=== Les deux arbres font la meme chose ===");
{
  /* L'arbre 1.8.9 a toujours traduit. On verifie qu'il le fait encore, pour
     que la correction de l'autre ne soit pas la seule a tenir. */
  const paires = [
    ["chapeau", "mods-source/src/main/java/fr/evergreen/mods/HatRenderer.java"],
    ["ailes", "mods-source/src/main/java/fr/evergreen/mods/WingsRenderer.java"],
    ["cape", "mods-source/src/main/java/fr/evergreen/mods/mixin/PlayerCapeMixin.java"],
  ];
  for (const [nom, f] of paires) {
    ok(/CosmeticLibrary\.texture\(/.test(code(f)),
       "1.8.9 " + nom + " : traduit par CosmeticLibrary");
  }
}

console.log("");
console.log("=== Le reglage « voir celle des autres » existe des deux cotes ===");
{
  /* Il avait ete ecarte en 1.21 parce qu'il n'aurait rien commande — le
     mixin n'appliquait la cape qu'a soi. Maintenant qu'il commande, il doit
     exister, et SURTOUT etre LU : un reglage declare et jamais relu est
     exactement le defaut qu'on vient de corriger trois fois ailleurs. */
  for (const [nom, mod, mixin] of [
    ["1.8.9", "mods-source/src/main/java/fr/evergreen/mods/mods/CosmeticCapeMod.java",
     "mods-source/src/main/java/fr/evergreen/mods/mixin/PlayerCapeMixin.java"],
    ["1.21", "mods-source-1.21/src/main/java/fr/evergreen/mods/mods/CosmeticCapeMod.java",
     "mods-source-1.21/src/main/java/fr/evergreen/mods/mixin/PlayerCapeMixin.java"],
  ]) {
    ok(lire(mod).includes('"autres"'), nom + " : le mod declare le reglage");
    ok(lire(mixin).includes('option("cosmeticcape", "autres"'),
       nom + " : et le mixin le LIT");
  }

  /* La sienne reste visible quoi qu'il arrive : le reglage ne doit pas etre
     consulte avant d'avoir distingue soi des autres. */
  for (const [nom, f] of [
    ["1.8.9", "mods-source/src/main/java/fr/evergreen/mods/mixin/PlayerCapeMixin.java"],
    ["1.21", "mods-source-1.21/src/main/java/fr/evergreen/mods/mixin/PlayerCapeMixin.java"],
  ]) {
    const src = code(f);
    const iSoi = src.search(/client\.player/);
    const iOpt = src.indexOf('option(');
    ok(iSoi >= 0 && iOpt > iSoi,
       nom + " : sa propre cape n'est jamais soumise au reglage");
  }
}

console.log("");
console.log("--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
