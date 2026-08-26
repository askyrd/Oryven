"use strict";

/**
 * Fait entrer `npm run test:java` dans `npm test`, sans le rendre obligatoire
 * sur une machine qui n'a ni Python ni JDK.
 *
 * `npm test` est cense rester utilisable par quiconque touche au launcher —
 * Electron, JavaScript, rien d'autre. La voie Java verifie un code source
 * distinct (mods-source/, plugin/), avec sa propre toolchain. L'exiger dans
 * le meme geste que "installe les dependances npm et lance les tests"
 * bloquerait `npm test` pour tout le monde tant que ce JDK n'est pas la —
 * pire que de laisser le controle absent, comme c'etait le cas jusqu'ici.
 *
 * Ici, donc : le controle tourne et son echec fait echouer `npm test`
 * exactement comme les autres, MAIS seulement si l'outillage necessaire est
 * present. S'il manque, ce script le dit clairement et rend la main avec
 * succes — un silence total serait pire qu'un rappel explicite de ce qui
 * n'a pas pu tourner.
 */

const { spawnSync } = require("child_process");

function disponible(bin) {
  const cmd = process.platform === "win32" ? "where" : "which";
  return spawnSync(cmd, [bin], { stdio: "ignore" }).status === 0;
}

const manquants = ["python3", "javac", "java"].filter((b) => !disponible(b));

if (manquants.length) {
  console.log(
    "\n[test:java] ignore — outillage absent sur cette machine : " + manquants.join(", ") + ".\n" +
    "  Ce controle verifie le code source des mods (mods-source/) et du\n" +
    "  plugin (plugin/), sous Python 3 et un JDK. Installe-les puis relance\n" +
    "  `npm run test:java` pour l'executer reellement — `npm test` continue\n" +
    "  sans lui, il ne rend pas le reste de la suite indisponible.\n"
  );
  process.exit(0);
}

const r = spawnSync(
  process.platform === "win32" ? "npm.cmd" : "npm",
  ["run", "test:java"],
  { stdio: "inherit" }
);

process.exit(r.status === null ? 1 : r.status);
