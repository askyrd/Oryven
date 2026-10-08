"use strict";

/* La quatrieme forme de reglage : une ligne de texte.
 *
 * ------------------------------------------------------------------------
 * Pourquoi elle n'existait pas, et pourquoi elle existe maintenant
 * ------------------------------------------------------------------------
 *
 * `Reglage` n'avait que trois formes, et son en-tete expliquait le refus de
 * la quatrieme : « une valeur libre doit etre validee quelque part, et ce
 * quelque part finit toujours par etre oublie dans un des trois chemins qui
 * l'ecrivent — ecran, API locale, fichier de configuration ».
 *
 * L'objection etait juste. Elle ne tient plus, parce que le « quelque part »
 * existe desormais et qu'il est UNIQUE : `normaliser()`, par lequel les trois
 * chemins passent tous les trois.
 *
 * Ce fichier tient cette promesse. Si un jour un chemin contourne
 * `normaliser`, ou si le nettoyage cesse d'ecarter ce qu'il doit ecarter,
 * c'est ici que ca doit rougir — et non en jeu, sur un serveur qui expulse.
 *
 * ------------------------------------------------------------------------
 * Ce que la forme a debloque
 * ------------------------------------------------------------------------
 *
 * Les huit macros d'AutoText. Leur texte etait ecrit EN DUR dans le mod,
 * avec une methode `setMacro()` que personne n'appelait : changer « je
 * prends a gauche » demandait de recompiler. C'est precisement le defaut que
 * tout le systeme de reglages existe pour corriger, et il restait dans le
 * seul mod dont le contenu EST la configuration.
 */

const fs = require("fs");
const path = require("path");
const { codeSeul } = require("./helpers/code-seul");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const ARBRES = [
  { nom: "1.8.9", dir: "mods-source" },
  { nom: "1.21", dir: "mods-source-1.21" },
];

console.log("");
console.log("=== Le nettoyage est au SEUL endroit que les trois chemins traversent ===");

for (const a of ARBRES) {
  const brut = lire(a.dir + "/src/main/java/fr/evergreen/mods/Reglage.java");
  const src = codeSeul(brut);

  ok(/TEXTE\s*=\s*3/.test(src), a.nom + " : la forme TEXTE existe");

  /* Le nettoyage doit etre appele depuis `normaliser`, et de nulle part
     ailleurs : c'est ce qui garantit qu'aucun chemin d'ecriture ne peut
     l'eviter. Un second appelant serait un second endroit a tenir a jour. */
  const appels = (src.match(/nettoyer\(/g) || []).length;
  ok(/public String normaliser/.test(src) && /nettoyer\(v, maxLongueur\)/.test(src),
     a.nom + " : normaliser() nettoie les TEXTE");
  ok(appels <= 3,
     a.nom + " : nettoyer n'est appele que de normaliser et de la fabrique ("
       + appels + ")");

  /* Les trois rejets, chacun pour une raison qu'on ne veut pas redecouvrir
     en jeu :
       - un retour a la ligne casse la relecture de config.json et envoie
         deux messages la ou le joueur en attend un ;
       - le signe de section compose des couleurs dans le chat, ce que les
         serveurs sanctionnent ;
       - la longueur doit etre celle que l'API locale accepte, sans quoi la
         saisie est retenue a l'ecran puis refusee a l'enregistrement. */
  ok(/c < 0x20 \|\| c == 0x7F/.test(src),
     a.nom + " : les caracteres de controle sont ecartes");
  ok(brut.includes("\\u00a7"),
     a.nom + " : le signe de section est ecarte");
  ok(/TEXTE_MAX\s*=\s*64/.test(src),
     a.nom + " : la longueur est bornee a celle de l'API locale");

  /* Et la valeur par DEFAUT passe par le meme nettoyage. Sans cela elle
     serait la seule valeur du systeme a n'avoir jamais ete verifiee. */
  const fab = src.slice(src.indexOf("public static Reglage texte"));
  ok(/nettoyer\(/.test(fab.slice(0, 400)),
     a.nom + " : le defaut est nettoye comme une saisie");

  /* TEXTE ne doit jamais rendre null : `ModManager.option` remplacerait
     alors la valeur par le defaut, et l'on ne pourrait plus VIDER une
     macro — la ligne effacee reviendrait a chaque lancement. */
  const norm = src.slice(src.indexOf("public String normaliser"),
                         src.indexOf("private static String nettoyer"));
  const apresTexte = norm.slice(norm.indexOf("type == TEXTE"));
  ok(!/return null/.test(apresTexte.slice(0, 120)),
     a.nom + " : un TEXTE n'est jamais refuse, seulement nettoye");
}

console.log("");
console.log("=== La borne du reglage et celle de l'API locale sont la MEME ===");
{
  /* Deux bornes differentes donneraient une saisie acceptee a l'ecran puis
     refusee a l'enregistrement : le joueur verrait sa ligne disparaitre au
     redemarrage, sans un mot. */
  /* TROIS endroits portent ce nombre, et aucun ne peut importer les autres :
     l'API locale tourne aussi seule, et les deux arbres de mods sont du Java.
     C'est donc ce test, et lui seul, qui les tient ensemble. L'un des trois
     etait meme un litteral nu avant cette passe. */
  const api = lire("api/server.js").match(/VALEUR_MAX\s*=\s*(\d+)/);
  const princ = lire("main.js").match(/OPTIONS_VALEUR_MAX\s*=\s*(\d+)/);

  ok(api !== null, "l'API locale nomme sa borne");
  ok(princ !== null, "le processus principal nomme la sienne");
  ok(api && princ && api[1] === princ[1],
     "API locale et processus principal : "
       + (api ? api[1] : "?") + " === " + (princ ? princ[1] : "?"));

  if (api) {
    for (const a of ARBRES) {
      const r = lire(a.dir + "/src/main/java/fr/evergreen/mods/Reglage.java")
        .match(/TEXTE_MAX\s*=\s*(\d+)/);
      ok(r !== null && r[1] === api[1],
         a.nom + " : " + (r ? r[1] : "?") + " === " + api[1] + " (API locale)");
    }
  }

  /* Et plus aucun litteral nu a cet endroit : c'est ainsi qu'une borne se
     met a diverger sans qu'on la voie. */
  ok(!/valeur\.length > \d+/.test(lire("api/server.js")),
     "la borne n'est plus un nombre ecrit a la main");
}

console.log("");
console.log("=== L'ecran sait saisir, et la saisie ne fuit pas ailleurs ===");

for (const a of ARBRES) {
  const src = codeSeul(lire(
    a.dir + "/src/main/java/fr/evergreen/mods/screen/EverGreenModsScreen.java"));

  ok(/Reglage\.TEXTE/.test(src), a.nom + " : l'ecran dessine la forme TEXTE");

  /* Un BROUILLON, pas la valeur : retenir chaque frappe enverrait une
     requete HTTP par caractere a l'API locale du launcher. */
  ok(/texteBrouillon/.test(src), a.nom + " : la frappe compose un brouillon");
  ok(/poserOption\(id, r, v\)/.test(src),
     a.nom + " : et c'est la validation qui enregistre, une fois");

  /* Pendant la saisie, Echap doit ANNULER la saisie — pas fermer le detail,
     ce qui ferait perdre la ligne en cours ET la page. */
  const avantEchap = src.slice(0, src.indexOf("256") >= 0
    ? src.indexOf("256") : src.indexOf("touche == 1"));
  ok(/texteSaisi != null/.test(avantEchap),
     a.nom + " : la saisie est examinee avant Echap");

  /* Un clic au-dehors VALIDE. Perdre une ligne qu'on vient d'ecrire est le
     pire des deux comportements possibles. */
  ok(/validerSaisie\(\);/.test(src) && /texteX, texteY, texteW, texteH/.test(src),
     a.nom + " : un clic au-dehors valide");

  /* La borne vient du reglage, jamais d'une constante de l'ecran : deux
     bornes se desynchronisent. */
  ok(/texteReglage\.maxLongueur/.test(src),
     a.nom + " : la longueur permise vient du reglage");

  /* Et la frappe ne doit pas alimenter la recherche de la grille depuis le
     detail : un filtre invisible qu'on retrouve en revenant. L'arbre 1.8.9
     s'en gardait, l'autre non. */
  ok(/ouvert == null/.test(src),
     a.nom + " : la frappe ne filtre la grille que depuis la grille");
}

console.log("");
console.log("=== Les macros d'AutoText sont des reglages, plus du code ===");

for (const a of ARBRES) {
  const f = a.dir + "/src/main/java/fr/evergreen/mods/mods/AutoTextMod.java";
  const brut = lire(f);
  const src = codeSeul(brut);

  /* Huit emplacements declares, chacun en TEXTE. */
  const n = (src.match(/Reglage\.texte\(/g) || []).length;
  ok(n === 1, a.nom + " : les macros sont declarees en boucle, pas une a une");
  ok(/macro_/.test(brut), a.nom + " : sous des cles macro_1..n");

  /* Le texte est LU au declenchement, et non garde en memoire a cote : deux
     sources dont une perimee des la premiere modification. */
  ok(/texteDe\(/.test(src), a.nom + " : le texte vient du reglage");
  ok(!/String text;/.test(src) && !/setMacro/.test(src),
     a.nom + " : le mod ne garde plus son propre texte");

  /* Les defauts restent, comme DEFAUTS — un emplacement neuf doit proposer
     quelque chose, sinon les huit touches arrivent vides. */
  ok(/DEFAUTS/.test(src), a.nom + " : les textes de depart subsistent");

  /* L'aide doit dire COMMENT declencher. Les touches sont fixes en 1.8.9 et
     a assigner en 1.21 : une fonction qu'on ne peut pas decouvrir n'existe
     qu'a moitie. */
  ok(/pave numerique|Options > Commandes/.test(brut),
     a.nom + " : l'aide dit quelle touche l'envoie");
}

console.log("");
console.log("--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
