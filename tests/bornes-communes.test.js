"use strict";

/* Les bornes recopiees de part et d'autre de la frontiere JS / Java.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe
 * ------------------------------------------------------------------------
 *
 * Le launcher valide ce que le jeu lui envoie ; le jeu borne ce qu'il
 * affiche. Les deux portent donc les MEMES limites, ecrites deux fois — trois
 * avec l'API locale, cinq en comptant les deux arbres de mods — dans des
 * langages qui ne peuvent pas se lire l'un l'autre.
 *
 * Une divergence ne produit ni erreur ni message : le joueur regle une valeur
 * que le jeu accepte, le launcher la refuse a l'enregistrement, et le reglage
 * revient tout seul au lancement suivant. Il conclut que « ca ne marche
 * pas ».
 *
 * Un test existait deja sur l'echelle des menus. Il verifiait que des bornes
 * EXISTENT des deux cotes — « et bornee cote launcher », « l'API la borne de
 * son cote aussi » — sans jamais comparer les valeurs. La forme, pas le
 * nombre. C'est precisement la moitie du travail qui ne se voit pas.
 *
 * ------------------------------------------------------------------------
 * Ce que la passe a trouve
 * ------------------------------------------------------------------------
 *
 * Les quatre paires concordaient. Mais la borne des positions de HUD,
 * nommee HUD_MAX dans main.js, n'etait qu'un LITTERAL NU repete trois fois
 * dans chaque ModManager.java — six endroits a changer ensemble, et rien
 * pour le dire. Elle porte un nom des deux cotes desormais.
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

/** La valeur d'une constante entiere, en JS ou en Java, ou null. */
function valeur(texte, nom) {
  const m = texte.match(
    new RegExp("\\b" + nom + "\\s*=\\s*(0x[0-9A-Fa-f]+|\\d+)\\s*;"));
  if (!m) return null;
  return m[1].startsWith("0x") ? parseInt(m[1], 16) : parseInt(m[1], 10);
}

const SOURCES = {
  launcher: lire("main.js"),
  api: lire("api/server.js"),
  "java 1.8.9": null,
  "java 1.21": null,
};

const MODMANAGER = {
  "java 1.8.9": lire("mods-source/src/main/java/fr/evergreen/mods/ModManager.java"),
  "java 1.21": lire("mods-source-1.21/src/main/java/fr/evergreen/mods/ModManager.java"),
};

const ECHELLE_JAVA = {
  "java 1.8.9": lire("mods-source/src/main/java/fr/evergreen/mods/screen/Echelle.java"),
  "java 1.21": lire("mods-source-1.21/src/main/java/fr/evergreen/mods/screen/Echelle.java"),
};

const REGLAGE_JAVA = {
  "java 1.8.9": lire("mods-source/src/main/java/fr/evergreen/mods/Reglage.java"),
  "java 1.21": lire("mods-source-1.21/src/main/java/fr/evergreen/mods/Reglage.java"),
};

/**
 * Une borne, et tous les endroits qui doivent la porter.
 *
 * Chacun est un couple (ou on lit, quel nom). Le test ne suppose pas une
 * valeur : il exige qu'ils soient tous EGAUX, quel qu'elle soit. Une borne
 * qu'on decide de changer se change donc partout, ou le test le dit.
 */
const BORNES = [
  {
    quoi: "echelle du HUD, plancher",
    ou: [
      ["main.js", () => valeur(SOURCES.launcher, "ECHELLE_MIN")],
      ["ModManager 1.8.9", () => valeur(MODMANAGER["java 1.8.9"], "ECHELLE_MIN")],
      ["ModManager 1.21", () => valeur(MODMANAGER["java 1.21"], "ECHELLE_MIN")],
    ],
  },
  {
    quoi: "echelle du HUD, plafond",
    ou: [
      ["main.js", () => valeur(SOURCES.launcher, "ECHELLE_MAX")],
      ["ModManager 1.8.9", () => valeur(MODMANAGER["java 1.8.9"], "ECHELLE_MAX")],
      ["ModManager 1.21", () => valeur(MODMANAGER["java 1.21"], "ECHELLE_MAX")],
    ],
  },
  {
    quoi: "echelle des menus, plancher",
    ou: [
      ["main.js", () => valeur(SOURCES.launcher, "MENUS_MIN")],
      ["Echelle 1.8.9", () => valeur(ECHELLE_JAVA["java 1.8.9"], "MIN")],
      ["Echelle 1.21", () => valeur(ECHELLE_JAVA["java 1.21"], "MIN")],
    ],
  },
  {
    quoi: "echelle des menus, plafond",
    ou: [
      ["main.js", () => valeur(SOURCES.launcher, "MENUS_MAX")],
      ["Echelle 1.8.9", () => valeur(ECHELLE_JAVA["java 1.8.9"], "MAX")],
      ["Echelle 1.21", () => valeur(ECHELLE_JAVA["java 1.21"], "MAX")],
    ],
  },
  {
    quoi: "position d'un bloc de HUD, plafond",
    ou: [
      ["main.js", () => valeur(SOURCES.launcher, "HUD_MAX")],
      ["ModManager 1.8.9", () => valeur(MODMANAGER["java 1.8.9"], "HUD_MAX")],
      ["ModManager 1.21", () => valeur(MODMANAGER["java 1.21"], "HUD_MAX")],
    ],
  },
  {
    quoi: "longueur d'une valeur de reglage",
    ou: [
      ["main.js", () => valeur(SOURCES.launcher, "OPTIONS_VALEUR_MAX")],
      ["api/server.js", () => valeur(SOURCES.api, "VALEUR_MAX")],
      ["Reglage 1.8.9", () => valeur(REGLAGE_JAVA["java 1.8.9"], "TEXTE_MAX")],
      ["Reglage 1.21", () => valeur(REGLAGE_JAVA["java 1.21"], "TEXTE_MAX")],
    ],
  },
];

console.log("");
console.log("=== Chaque borne vaut la meme chose partout ===");

for (const b of BORNES) {
  const lues = b.ou.map(([nom, f]) => ({ nom, v: f() }));

  const absentes = lues.filter((l) => l.v === null).map((l) => l.nom);
  ok(absentes.length === 0,
     absentes.length === 0
       ? b.quoi + " : lue aux " + lues.length + " endroits"
       : b.quoi + " : introuvable dans " + absentes.join(", "));

  if (absentes.length > 0) continue;

  const distinctes = [...new Set(lues.map((l) => l.v))];
  ok(distinctes.length === 1,
     distinctes.length === 1
       ? b.quoi + " = " + distinctes[0]
       : b.quoi + " DIVERGE : "
         + lues.map((l) => l.nom + "=" + l.v).join(", "));
}

console.log("");
console.log("=== Et aucune n'est restee un nombre ecrit a la main ===");
{
  /* La borne des positions etait un litteral nu, trois fois par arbre. Un
     nombre sans nom ne se cherche pas : on le change a un endroit, on oublie
     les deux autres, et la moitie des chemins borne autrement. */
  for (const [nom, src] of Object.entries(MODMANAGER)) {
    const nus = (src.match(/[^_\w]8192\b/g) || []).length;
    /* Un seul emploi est admis : la declaration elle-meme. */
    ok(nus <= 1,
       nom + " : " + nus + " mention(s) litterale(s) de 8192"
         + (nus <= 1 ? " (la declaration)" : ""));
  }

  const api = SOURCES.api;
  ok(!/valeur\.length > \d+/.test(api),
     "api/server.js borne par un nom, pas par un nombre");
}

console.log("");
console.log("--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
