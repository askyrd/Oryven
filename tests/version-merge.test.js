"use strict";

/* Fusion des profils de version, et choix du chargeur de mods.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ces deux-la meritent un fichier a eux
 * ------------------------------------------------------------------------
 *
 * Ce sont les deux endroits ou une erreur ne se voit qu'au tout dernier
 * moment, apres que tout le reste a paru marcher.
 *
 * La DEDUPLICATION des bibliotheques a coute le diagnostic le plus long de
 * ce projet. Sans elle, le profil LegacyFabric et celui de Mojang posaient
 * chacun leur LWJGL sur le classpath : le jeu demarrait, chargeait Fabric,
 * chargeait les mods EverGreen — puis mourait en ouvrant sa fenetre sur un
 * IncompatibleClassChangeError, une classe venant d'un jar et sa classe
 * interne de l'autre. Tout ce qui precede le crash a l'air sain, ce qui
 * envoie chercher la panne partout sauf la ou elle est.
 *
 * Le CHOIX DU CHARGEUR, lui, se trompait en silence : le tri par
 * localeCompare classe « 0.19.3 » avant « 0.9.0 » (au deuxieme segment, le
 * caractere « 1 » precede « 9 »), donc prendre la derniere entree revenait a
 * retenir le chargeur le plus ancien en croyant prendre le plus recent. Un
 * seul profil etant installe en pratique, le defaut restait invisible — il
 * se serait manifeste chez le premier joueur en ayant deux, sous la forme la
 * moins reconnaissable qui soit : des mods qui ne chargent pas.
 *
 * Aucun des deux n'avait de test.
 */

const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const { mergeVersion, coordonnee } = require(path.join(ROOT, "launcher.js"));
const { comparerVersionsLoader } = require(path.join(ROOT, "core/FabricInstaller"));

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* ------------------------------------------------------------------ */
/* Coordonnee : ce qui identifie une bibliotheque                      */
/* ------------------------------------------------------------------ */

console.log("\n=== Deux versions d'une meme bibliotheque se reconnaissent ===");
{
  ok(coordonnee("org.lwjgl.lwjgl:lwjgl:2.9.4")
     === coordonnee("org.lwjgl.lwjgl:lwjgl:2.9.4+legacyfabric.17"),
     "meme groupe, meme artefact, versions differentes : meme coordonnee");

  ok(coordonnee("org.lwjgl.lwjgl:lwjgl:2.9.4")
     !== coordonnee("org.lwjgl.lwjgl:lwjgl-platform:2.9.4"),
     "deux artefacts differents restent distincts");

  /* Le point qui evite de casser le jeu autrement : les natives sont
     declarees par un CLASSIFICATEUR, quatrieme segment. Les confondre avec
     l'artefact ordinaire ferait disparaitre les natives a la fusion — et un
     Minecraft sans natives n'ouvre pas de fenetre du tout. */
  ok(coordonnee("org.lwjgl.lwjgl:lwjgl-platform:2.9.4:natives-windows")
     !== coordonnee("org.lwjgl.lwjgl:lwjgl-platform:2.9.4"),
     "un classificateur natives ne se confond pas avec l'artefact nu");

  ok(coordonnee("org.lwjgl.lwjgl:lwjgl-platform:2.9.4:natives-windows")
     === coordonnee("org.lwjgl.lwjgl:lwjgl-platform:9.9.9:natives-windows"),
     "deux versions d'une meme native se reconnaissent entre elles");

  ok(coordonnee(null) === "" || typeof coordonnee(null) === "string",
     "une entree nulle ne fait pas lever");
  ok(typeof coordonnee("sans-deux-points") === "string",
     "une coordonnee malformee ne fait pas lever");
}

/* ------------------------------------------------------------------ */
/* Fusion : l'enfant remplace, il ne s'ajoute pas                      */
/* ------------------------------------------------------------------ */

console.log("\n=== Le crash LWJGL : une seule version survit ===");
{
  const mojang = {
    id: "1.8.9",
    libraries: [
      { name: "org.lwjgl.lwjgl:lwjgl:2.9.4" },
      { name: "org.lwjgl.lwjgl:lwjgl-platform:2.9.4:natives-windows" },
      { name: "com.google.guava:guava:17.0" },
    ],
  };
  const fabric = {
    id: "fabric-loader-0.19.3-1.8.9",
    inheritsFrom: "1.8.9",
    libraries: [
      { name: "org.lwjgl.lwjgl:lwjgl:2.9.4+legacyfabric.17" },
      { name: "net.fabricmc:fabric-loader:0.19.3" },
    ],
  };

  const out = mergeVersion(mojang, fabric);
  const noms = out.libraries.map((l) => l.name);

  const lwjgl = noms.filter((n) => n.startsWith("org.lwjgl.lwjgl:lwjgl:"));
  ok(lwjgl.length === 1,
     "un seul LWJGL sur le classpath : " + JSON.stringify(lwjgl));
  ok(lwjgl[0] === "org.lwjgl.lwjgl:lwjgl:2.9.4+legacyfabric.17",
     "et c'est celui de l'ENFANT, le profil le plus specifique : " + lwjgl[0]);

  /* Sans cette assertion, une deduplication trop large passerait tous les
     tests ci-dessus tout en rendant le jeu impossible a lancer. */
  ok(noms.includes("org.lwjgl.lwjgl:lwjgl-platform:2.9.4:natives-windows"),
     "les natives du parent survivent — sans elles, aucune fenetre ne s'ouvre");

  ok(noms.includes("com.google.guava:guava:17.0"),
     "une bibliotheque que l'enfant ne redeclare pas est conservee");
  ok(noms.includes("net.fabricmc:fabric-loader:0.19.3"),
     "une bibliotheque propre a l'enfant est ajoutee");

  ok(new Set(noms).size === noms.length,
     "aucun doublon dans la liste finale");
}

console.log("\n=== 1.13-1.18 : l'entree natives de meme nom survit ===");
{
  /* Mojang y declare chaque LWJGL deux fois sous le MEME nom : l'artefact
     nu, puis l'entree a bloc `natives`. Un enfant qui ne touche pas a LWJGL
     ne doit en retirer aucune. */
  const mojang = {
    id: "1.16.5",
    libraries: [
      { name: "org.lwjgl:lwjgl:3.2.2" },
      { name: "org.lwjgl:lwjgl:3.2.2", natives: { windows: "natives-windows" } },
      { name: "org.lwjgl:lwjgl:3.2.1", rules: [{ action: "allow", os: { name: "osx" } }] },
    ],
  };
  const fabric = { id: "fabric-loader-x-1.16.5", libraries: [{ name: "net.fabricmc:fabric-loader:0.19.3" }] };
  const out = mergeVersion(mojang, fabric);
  ok(out.libraries.filter((l) => l.natives).length === 1,
     "l'entree natives du parent est conservee");
  ok(out.libraries.filter((l) => /^org\.lwjgl:lwjgl:/.test(l.name)).length === 3,
     "les variantes internes au parent (par systeme) restent toutes");

  const remplace = mergeVersion(mojang, { libraries: [{ name: "org.lwjgl:lwjgl:3.3.0" }] });
  ok(remplace.libraries.some((l) => l.natives),
     "remplacer l'artefact nu ne retire pas les natives");
}

console.log("\n=== La fusion preserve le reste du profil ===");
{
  const parent = {
    id: "1.8.9",
    mainClass: "net.minecraft.client.main.Main",
    assets: "1.8",
    libraries: [{ name: "a:b:1" }],
  };
  const enfant = {
    id: "fabric-loader-0.19.3-1.8.9",
    mainClass: "net.fabricmc.loader.impl.launch.knot.KnotClient",
    libraries: [{ name: "c:d:1" }],
  };

  const out = mergeVersion(parent, enfant);

  /* Le point d'entree DOIT venir de l'enfant : c'est lui qui lance le
     chargeur de mods. Le reprendre du parent relancerait Minecraft vanilla
     — exactement la panne que le passage au profil Fabric corrigeait. */
  ok(out.mainClass === "net.fabricmc.loader.impl.launch.knot.KnotClient",
     "le point d'entree est celui du chargeur : " + out.mainClass);
  ok(out.assets === "1.8",
     "un champ absent de l'enfant est herite du parent");
  ok(out.id === "fabric-loader-0.19.3-1.8.9",
     "l'identifiant est celui de l'enfant");
}

console.log("\n=== Formes degenerees ===");
{
  ok(Array.isArray(mergeVersion({}, {}).libraries),
     "deux profils vides donnent une liste vide, pas une exception");
  ok(mergeVersion({ libraries: [{ name: "a:b:1" }] }, {}).libraries.length === 1,
     "un enfant sans bibliotheques garde celles du parent");
  ok(mergeVersion({}, { libraries: [{ name: "a:b:1" }] }).libraries.length === 1,
     "un parent sans bibliotheques garde celles de l'enfant");

  const nulles = mergeVersion({ libraries: [null] }, { libraries: [{}] });
  ok(Array.isArray(nulles.libraries), "des entrees nulles ne font pas lever");
}

/* ------------------------------------------------------------------ */
/* Choix du chargeur : ordre numerique, jamais lexical                 */
/* ------------------------------------------------------------------ */

console.log("\n=== Le chargeur le plus recent est bien le plus recent ===");
{
  /* Le cas exact qui se trompait. */
  ok(comparerVersionsLoader("0.19.3", "0.9.0") > 0,
     "0.19.3 est posterieur a 0.9.0 (19 > 9), la ou localeCompare disait l'inverse");

  const trie = ["0.9.0", "0.19.3", "0.10.1"]
    .sort(comparerVersionsLoader);
  ok(trie[trie.length - 1] === "0.19.3",
     "un tri complet retient bien le plus recent : " + JSON.stringify(trie));

  ok(comparerVersionsLoader("0.19.3", "0.19.3") === 0, "deux versions egales");
  ok(comparerVersionsLoader("1.0.0", "0.99.99") > 0, "le segment de tete prime");
  ok(comparerVersionsLoader("0.19", "0.19.1") < 0,
     "un segment absent vaut moins qu'un segment present");

  /* Suffixes : ils ne departagent que des versions numeriquement egales. */
  ok(comparerVersionsLoader("0.19.3+build.2", "0.19.3+build.10") < 0,
     "les suffixes numeriques se comparent aussi numeriquement");
  ok(comparerVersionsLoader("1.0", "1.0-rc") > 0,
     "une version finale passe apres sa pre-version");

  ok(comparerVersionsLoader(null, "0.1.0") < 0, "null se classe avant tout");
  ok(comparerVersionsLoader(undefined, undefined) === 0, "deux absences sont egales");
}

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
