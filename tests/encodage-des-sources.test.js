"use strict";

/* Les sources sont en UTF-8, et rien ne le verifiait.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ce fichier garde
 * ------------------------------------------------------------------------
 *
 * Les scripts de bascule de la palette Oryven lisaient et reecrivaient les
 * fichiers en « latin1 ». Pour le texte DEJA present c'est sans effet : un
 * octet lu en latin1 et reecrit en latin1 ne bouge pas. Mais le texte
 * INJECTE venait d'une chaine JS, et l'encodage latin1 de Node ne garde que
 * l'octet BAS de chaque caractere :
 *
 *     U+2014  « — »   ->  0x14, un caractere de CONTROLE
 *     U+00AB  « « »   ->  0xAB, octet isole, invalide en UTF-8
 *
 * Vingt-six octets ainsi abimes dans style.css et les deux Draw.java, cinq
 * de plus dans main.js — et ces cinq-la etaient DEJA COMMITES depuis la
 * passe 50. Rien ne s'en est plaint : les trente et un octets sont tous
 * dans des COMMENTAIRES. Le CSS se charge, le Java compile, les 4 520
 * assertions restaient vertes.
 *
 * C'est la forme habituelle de ce depot — un outil dont le silence passe
 * pour un resultat propre. Mes deux scripts verifiaient les fins de ligne
 * et les noms de jetons ; l'encodage, personne.
 *
 * ------------------------------------------------------------------------
 * Ce qu'on exige, et ce qu'on n'exige pas
 * ------------------------------------------------------------------------
 *
 * On N'EXIGE PAS une fin de ligne unique. Ce depot melange CRLF et LF
 * fichier par fichier, `core.autocrlf` est a `true` et il n'y a pas de
 * `.gitattributes` : l'index est en LF et `git diff` masque donc toute
 * conversion. Exiger l'uniformite ici reecrirait des centaines de fichiers
 * pour un benefice nul.
 *
 * On exige trois choses, chacune impossible a vouloir :
 *   1. tout se decode en UTF-8 STRICT ;
 *   2. aucun octet de controle hors TAB, LF, CR ;
 *   3. aucun CR SOLITAIRE — un CR non suivi d'un LF est une fin de ligne
 *      Mac d'avant 2001, que plus aucun outil n'ecrit volontairement.
 *
 * ------------------------------------------------------------------------
 * Pourquoi l'arbre de travail et non `git ls-files`
 * ------------------------------------------------------------------------
 *
 * La moitie des gardes de ce depot lisent `git ls-files`, et un fichier non
 * encore ajoute leur est donc INVISIBLE. Pour un controle d'encodage c'est
 * le pire moment pour ne rien voir : le fichier vient d'etre ecrit, c'est
 * precisement la qu'il est abime. On parcourt donc le disque, en ecartant ce
 * qui n'est pas source (node_modules, dist, build, .gradle), et on verifie
 * que le corpus reste GROS — un parcours casse rendrait zero fichier, et
 * zero fichier passe tous les controles.
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

/* Ni dependances, ni livraison, ni caches de build : on garde les SOURCES.
   dist/ est une copie de renderer/ et main.js — le signaler deux fois ne
   dirait rien de plus, et `npm run dist` le refait a l'identique. */
const HORS = new Set([
  ".git", "node_modules", "dist", "build", "out", ".gradle", ".idea",
  "releases", "run", ".vscode", "bin", "obj",
]);

const EXT = new Set([
  ".js", ".cjs", ".mjs", ".ts", ".java", ".css", ".html", ".json", ".md",
  ".py", ".yml", ".yaml", ".properties", ".gradle", ".toml", ".txt",
  ".mcmeta", ".sh", ".bat", ".ps1",
]);

function sources(dir, acc) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (HORS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) sources(p, acc);
    else if (EXT.has(path.extname(e.name).toLowerCase())) acc.push(p);
  }
  return acc;
}

const fichiers = sources(ROOT, []);
const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");

console.log("");
console.log("=== Le corpus est bien parcouru ===");
{
  /* Un parcours casse rend zero fichier, et zero fichier est parfaitement
     encode. Le seuil n'a pas a etre juste, seulement a rendre le silence
     impossible. */
  ok(fichiers.length > 300, fichiers.length + " fichiers source lus");

  /* Et les quatre endroits ou la faute s'est reellement produite sont
     dedans : un corpus de trois cents fichiers qui raterait justement
     ceux-la serait vert pour rien. */
  for (const f of ["main.js", "renderer/style.css",
                   "mods-source/src/main/java/fr/evergreen/mods/screen/Draw.java",
                   "mods-source-1.21/src/main/java/fr/evergreen/mods/screen/Draw.java"]) {
    ok(fichiers.some((p) => rel(p) === f), f + " est dans le corpus");
  }
}

console.log("");
console.log("=== Tout se decode en UTF-8 STRICT ===");
{
  const strict = new TextDecoder("utf-8", { fatal: true });
  const mauvais = [];
  for (const f of fichiers) {
    try { strict.decode(fs.readFileSync(f)); }
    catch { mauvais.push(rel(f)); }
  }
  ok(mauvais.length === 0,
     mauvais.length === 0
       ? "aucune sequence invalide"
       : mauvais.length + " fichier(s) non decodable(s) : " + mauvais.join(", ")
         + " — typiquement un « ou un » ecrit en latin1 (0xAB / 0xBB isole)");
}

console.log("");
console.log("=== Aucun octet de controle ===");
{
  /* TAB, LF et CR sont du texte ; tout le reste est un accident. 0x14 est
     celui qui s'est produit : le cadratin reduit a son octet bas. */
  const LICITES = new Set([0x09, 0x0a, 0x0d]);
  const mauvais = [];
  for (const f of fichiers) {
    const b = fs.readFileSync(f);
    const trouves = new Set();
    for (const x of b) if (x < 0x20 && !LICITES.has(x)) trouves.add(x);
    if (trouves.size) {
      mauvais.push(rel(f) + " (" + [...trouves].map((x) => "0x" + x.toString(16)).join(" ") + ")");
    }
  }
  ok(mauvais.length === 0,
     mauvais.length === 0
       ? "aucun octet de controle hors TAB/LF/CR"
       : mauvais.join(", ") + " — 0x14 est un cadratin ecrit en latin1");
}

console.log("");
console.log("=== Aucun CR solitaire ===");
{
  const mauvais = [];
  for (const f of fichiers) {
    const b = fs.readFileSync(f);
    for (let i = 0; i < b.length; i++) {
      if (b[i] === 0x0d && b[i + 1] !== 0x0a) { mauvais.push(rel(f)); break; }
    }
  }
  ok(mauvais.length === 0,
     mauvais.length === 0
       ? "tout CR est suivi d'un LF"
       : mauvais.join(", ") + " — fin de ligne Mac d'avant 2001");
}

console.log("");
console.log("--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
