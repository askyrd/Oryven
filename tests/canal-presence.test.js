"use strict";

/* Le canal de presence : un format de fil ecrit en trois exemplaires.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe
 * ------------------------------------------------------------------------
 *
 * Le plugin Paper diffuse la liste des joueurs EverGreen presents sur son
 * serveur ; le mod 1.21 la recoit. Entre les deux : un NOM DE CANAL et un
 * FORMAT, ecrits a la main de chaque cote, dans deux modules qui ne se
 * compilent pas ensemble.
 *
 * Le depot connait ce risque — `emote-partagee.test.js` existe pour
 * exactement cela, sur l'autre canal, et son en-tete l'explique : « rien ne
 * les relie : chacun compile parfaitement avec sa propre valeur, et le jour
 * ou l'une derive, [la fonction] cesse simplement d'etre partagee ». Ce
 * canal-ci n'avait pas son garde.
 *
 * Et le format vit meme en TROIS exemplaires :
 *
 *   1. `PresenceCodec.encodeBroadcast` cote plugin — ce qui part ;
 *   2. `PresenceCodec.decodeBroadcast` cote plugin — son inverse, dans le
 *      meme fichier, qu'aucun code n'appelle ;
 *   3. `EverGreenNetworking.decodeBroadcast` cote mod 1.21 — ce qui lit.
 *
 * Le deuxieme n'est pas du code mort a retirer : garder l'inverse a cote de
 * l'encodeur est la facon la plus sure d'empecher un format de deriver, et
 * c'est le choix que ce depot fait partout ailleurs. Mais il ne vaut que s'il
 * reste d'accord avec les deux autres — d'ou ce fichier.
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

const PLUGIN = "plugin/src/main/java/fr/evergreen/plugin/EverGreenPlugin.java";
const CODEC = "plugin/src/main/java/fr/evergreen/plugin/PresenceCodec.java";
const MOD = "mods-source-1.21/src/main/java/fr/evergreen/mods/EverGreenNetworking.java";

console.log("");
console.log("=== Les deux bouts nomment le MEME canal ===");
{
  /* Le plugin porte le nom entier ; le mod le compose de deux morceaux,
     Fabric exigeant un espace de noms et un chemin separes. On reconstruit,
     et on compare. */
  const plug = lire(PLUGIN).match(/CHANNEL\s*=\s*"([^"]+)"/);
  const espace = lire(MOD).match(/NAMESPACE\s*=\s*"([^"]+)"/);
  const chemin = lire(MOD).match(/PATH\s*=\s*"([^"]+)"/);

  ok(plug !== null, "le plugin declare un canal");
  ok(espace !== null && chemin !== null, "le mod declare un espace et un chemin");

  if (plug && espace && chemin) {
    const nomMod = espace[1] + ":" + chemin[1];
    ok(plug[1] === nomMod, "le plugin et le mod : " + plug[1] + " === " + nomMod);

    /* Forme moderne « espace:chemin ». Paper refuse depuis la 1.13
       d'enregistrer un canal qui n'a pas deux parties, et le plugin
       echouerait au demarrage. */
    ok(/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(plug[1]),
       "la forme est celle que Paper accepte : " + plug[1]);

    /* Et il ne se confond pas avec celui des emotes : deux canaux, deux
       formats, et les melanger ferait lire une liste d'UUID comme une
       emote. */
    const emote = lire(PLUGIN).match(/CANAL_EMOTE\s*=\s*"([^"]+)"/);
    ok(emote !== null && emote[1] !== plug[1],
       "il differe du canal des emotes (" + (emote ? emote[1] : "?") + ")");
  }
}

console.log("");
console.log("=== Et le MEME format ===");
{
  const enc = codeSeul(lire(CODEC));
  const mod = codeSeul(lire(MOD));
  const encBrut = sansCommentaires(lire(CODEC));
  const modBrut = sansCommentaires(lire(MOD));

  /* Le separateur. Une virgule des deux cotes, sans quoi la liste recue
     compte un seul element illisible au lieu de vingt valides. */
  /* Sur le BRUT : `','` est un litteral de caractere, que codeSeul vide a
     dessein. L'affirmer sur la lecture nettoyee echoue sur du code juste —
     l'en-tete de code-seul.js le dit, et c'est la troisieme fois que je m'y
     prends les pieds dans cette passe. */
  ok(/append\(','\)/.test(encBrut), "le plugin separe par une virgule");
  ok(/split\(","\)/.test(encBrut), "son propre decodeur attend la virgule");
  ok(/split\(","\)/.test(modBrut), "et le mod aussi");

  /* L'encodage de caracteres, nomme des deux cotes. Laisser la plateforme
     choisir donnerait deux encodages selon le systeme d'exploitation — et un
     UUID n'etant qu'ASCII, le defaut ne se verrait qu'avec une locale
     exotique, donc chez une seule personne. */
  ok(/StandardCharsets\.UTF_8/.test(enc), "le plugin nomme UTF-8");
  ok(/StandardCharsets\.UTF_8|UTF_8/.test(mod), "le mod nomme UTF-8");

  /* Un UUID par element, analyse par la bibliotheque et non a la main. */
  ok(/UUID\.fromString/.test(enc), "le plugin analyse des UUID");
  ok(/UUID\.fromString/.test(mod), "le mod aussi");
}

console.log("");
console.log("=== Ce qui arrive du RESEAU est traite comme suspect ===");
{
  /* Le point de securite. Le mod lit un tampon venu d'un serveur tiers : une
     valeur illisible doit etre ECARTEE, pas levee. Une exception ici
     remonterait sur le fil de Netty. */
  const mod = codeSeul(lire(MOD));
  ok(/catch \(IllegalArgumentException|catch \(Exception|catch \(Throwable/.test(mod),
     "le mod ecarte une valeur illisible au lieu de lever");

  /* Et un tampon vide est un cas NORMAL : un serveur ou personne n'utilise
     EverGreen diffuse une liste vide. */
  ok(/length == 0|isEmpty\(\)/.test(mod),
     "un tampon vide ne produit pas d'erreur");

  const codec = codeSeul(lire(CODEC));
  ok(/payload == null \|\| payload\.length == 0/.test(codec),
     "le decodeur du plugin se garde aussi du tampon vide");
  ok(/catch \(IllegalArgumentException/.test(codec),
     "et d'une valeur illisible");
}

console.log("");
console.log("=== L'inverse du codeur vit a cote de lui ===");
{
  /* `decodeBroadcast` cote plugin n'a aucun appelant, et c'est VOULU : il
     est la pour que l'inverse du format soit lisible dans le meme fichier
     que le format. Ce qu'on verifie, c'est qu'il n'a pas derive — un inverse
     faux serait pire qu'absent, puisqu'on le lirait comme une specification.
     *
     * Le test ne peut pas executer du Java. Il compare donc ce qui peut
     * l'etre : les deux moities emploient le meme separateur, le meme
     * encodage, et le meme analyseur — verifie au bloc precedent — et elles
     * sont dans le MEME fichier, ce qui est la vraie garantie. */
  const codec = lire(CODEC);
  ok(/public static byte\[\] encodeBroadcast/.test(codec),
     "encodeBroadcast est dans PresenceCodec");
  ok(/public static Set<UUID> decodeBroadcast/.test(codec),
     "et decodeBroadcast juste a cote");

  /* Le mod 1.21 est le seul a decoder cote client : l'arbre 1.8.9 n'a pas ce
     chemin — il tient sa presence du relais. On le DIT, parce que l'absence
     ressemble a un oubli. */
  ok(!fs.existsSync(path.join(ROOT,
       "mods-source/src/main/java/fr/evergreen/mods/EverGreenNetworking.java")),
     "l'arbre 1.8.9 n'a pas ce canal, et sa presence vient du relais");
}

console.log("");
console.log("--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
