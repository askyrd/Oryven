"use strict";

/* Le jar 1.21.11 livre est-il celui de la source ?
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe
 * ------------------------------------------------------------------------
 *
 * La 1.8.9 a ce controle depuis longtemps (tests/mods-jar). La 1.21 ne
 * l'avait pas, et le defaut qu'il attrape s'est produit DEUX fois pendant le
 * portage : du Java corrige, un jar livre reste celui d'avant. Les deux
 * fichiers portent le meme nom, le launcher installe consciencieusement
 * l'ancien, et le joueur subit exactement le plantage que la correction
 * venait de supprimer.
 *
 * Rien ne le signale. C'est le meme genre de silence que le reste de ce
 * depot produit : deux chemins qui existent, deux operations qui
 * reussissent, et un ecart entre les deux que personne ne mesure.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il ne fait pas
 * ------------------------------------------------------------------------
 *
 * Il ne compile rien. Le jar est construit par Gradle contre les vrais
 * mappings, et c'est cette construction qui fait autorite — la dupliquer ici
 * contre des declarations reconstituees creerait une SECONDE verite, qui
 * deriverait. Ce fichier compare la source livree a la source ecrite, ce que
 * personne d'autre ne fait.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const SRC = path.join(ROOT, "mods-source-1.21/src/main/java/fr/evergreen/mods");
const RES = path.join(ROOT, "mods-source-1.21/src/main/resources");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* Le nom de la SOURCE portait celui du jar 1.8.9 (`evergreen-mods-1.0.0.jar`),
   qui est bien le nom de l'autre arbre. Gradle produit ici un jar deja nomme
   avec sa version de Minecraft : la commande imprimee par ce garde echouait
   donc sur « No such file ». Bruyant, donc inoffensif — mais faux, et c'est
   la seule phrase que lira quelqu'un qui voit ce test rouge. */
const RECONSTRUIRE =
  "        cd mods-source-1.21 && ./gradlew build\n" +
  "        cp build/libs/evergreen-mods-mc1.21.11-1.0.0.jar \\\n" +
  "           ../assets/mods/";

/* Lecture du jar sans dependance : le repertoire central d'un zip suffit.
   `unzip` n'est pas garanti present, et un test qui saute quand un outil
   manque est un test qui ment. */
function listerZip(fichier) {
  const buf = fs.readFileSync(fichier);

  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 22 - 65536; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("repertoire central introuvable : ce n'est pas un zip");

  const total = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);

  const noms = [];
  for (let i = 0; i < total; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const lenNom = buf.readUInt16LE(p + 28);
    const lenExtra = buf.readUInt16LE(p + 30);
    const lenComm = buf.readUInt16LE(p + 32);
    noms.push(buf.toString("utf8", p + 46, p + 46 + lenNom));
    p += 46 + lenNom + lenExtra + lenComm;
  }
  return noms;
}

/* Le nom du jar vient de la TABLE, jamais d'une constante recopiee : c'est
   elle que le launcher consulte, et une copie ici se perimerait au premier
   renommage sans que rien ne le dise. */
const { FabricInstaller } = require(ROOT + "/core/FabricInstaller");
const NOM_JAR = FabricInstaller.jarPour("1.21.11");
const JAR = NOM_JAR ? path.join(ROOT, "assets", "mods", NOM_JAR) : null;

console.log("\n=== Le jar livre existe et se lit ===");
{
  ok(NOM_JAR !== null, "la table de FabricInstaller nomme un jar pour la 1.21.11");
  ok(JAR !== null && fs.existsSync(JAR),
     JAR ? path.basename(JAR) + " est present" : "aucun jar a verifier");

  if (!JAR || !fs.existsSync(JAR)) {
    console.log("\n  Le launcher ne peut pas installer de mods sans ce fichier.\n"
                + RECONSTRUIRE + "\n");
    console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
    process.exitCode = 1;
    return;
  }
}

const entrees = listerZip(JAR);
ok(entrees.length > 50, entrees.length + " entrees dans le jar");

/* ------------------------------------------------------------------ */

function sources(dir, base, acc) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { sources(p, base, acc); continue; }
    if (!e.name.endsWith(".java")) continue;
    acc.push(path.relative(base, p).split(path.sep).join("/").replace(/\.java$/, ""));
  }
  return acc;
}

console.log("\n=== Chaque classe de la source est dans le jar ===");
{
  /* LE controle de ce fichier. Une classe ecrite mais absente du jar veut
     dire que le jar est en retard : la fonction n'existe tout simplement pas
     en jeu, sans erreur et sans avertissement. */
  const classes = new Set(entrees
    .filter((f) => f.startsWith("fr/evergreen/mods/") && f.endsWith(".class"))
    .map((f) => f.slice("fr/evergreen/mods/".length, -".class".length).split("$")[0]));

  const attendues = sources(SRC, SRC, []);
  const manquantes = attendues.filter((c) => !classes.has(c));

  for (const m of manquantes.slice(0, 12)) console.log("      absente : " + m);
  ok(manquantes.length === 0,
     manquantes.length ? manquantes.length + " classe(s) de la source absente(s) du jar"
                       : "les " + attendues.length + " classes de la source sont livrees");

  if (manquantes.length) {
    console.log("\n  Le jar livre est en retard sur mods-source-1.21/. Les fonctions");
    console.log("  ci-dessus n'existent tout simplement pas en jeu — sans erreur,");
    console.log("  sans avertissement. Reconstruire :\n");
    console.log(RECONSTRUIRE + "\n");
  }
}

console.log("\n=== Les mods forces en « toujours actif » existent vraiment ===");
{
  /* Le launcher ne dessine aucune case pour eux : le joueur ne peut ni les
     voir ni les eteindre. Si l'un manque au jar, il est force ET inexistant
     — la pire combinaison, parce qu'elle ne laisse aucune prise pour s'en
     apercevoir. C'est ce qui etait arrive a tabbadge en 1.8.9.
     La 1.21 en force SEPT, contre deux en 1.8.9 : le controle y compte
     d'autant plus. */
  const permanents = require(ROOT + "/core/ModsParVersion").pourVersion("1.21.11").permanents;
  ok(permanents.length > 0, "mods forces en 1.21.11 : " + permanents.join(", "));

  const classes = new Set(entrees
    .filter((f) => f.startsWith("fr/evergreen/mods/") && f.endsWith(".class"))
    .map((f) => f.slice("fr/evergreen/mods/".length, -".class".length).split("$")[0]));

  /* Correspondance id -> classe : on lit getModId() dans chaque source,
     plutot que de deviner le nom de classe depuis l'identifiant. */
  const parId = new Map();
  for (const nom of sources(SRC, SRC, [])) {
    const g = /getModId\(\)\s*\{\s*return\s+"([^"]+)"/
      .exec(fs.readFileSync(path.join(SRC, nom + ".java"), "utf8"));
    if (g) parId.set(g[1], nom);
  }

  for (const id of permanents) {
    const cls = parId.get(id);
    ok(cls !== undefined, "« " + id + " » correspond a une classe source : " + cls);
    if (cls) ok(classes.has(cls), "« " + id + " » est bien livre dans le jar (" + cls + ")");
  }
}

console.log("\n=== Les mixins declares sont ceux qui sont livres ===");
{
  const cfg = JSON.parse(fs.readFileSync(path.join(RES, "evergreen.mixins.json"), "utf8"));
  const declares = [...(cfg.mixins || []), ...(cfg.client || []), ...(cfg.server || [])];
  const pkg = (cfg.package || "").replace(/\./g, "/");

  const absents = declares.filter(
    (m) => !entrees.includes(pkg + "/" + m + ".class"));

  ok(absents.length === 0,
     absents.length ? "declares mais absents du jar : " + absents.join(", ")
                    : "les " + declares.length + " mixins declares sont dans le jar");

  /* Un mixin dans le jar mais absent de la configuration ne s'applique
     jamais : il est livre, inerte, et rien ne le dit. */
  const dansJar = entrees
    .filter((f) => f.startsWith(pkg + "/") && f.endsWith(".class") && !f.includes("$"))
    .map((f) => f.slice(pkg.length + 1, -".class".length));
  const muets = dansJar.filter((m) => !declares.includes(m));
  ok(muets.length === 0,
     muets.length ? "livres mais jamais declares (donc inertes) : " + muets.join(", ")
                  : "et aucun mixin livre n'est absent de la configuration");
}

console.log("\n=== Le manifeste Fabric designe ce qui existe ===");
{
  const brut = fs.readFileSync(path.join(RES, "fabric.mod.json"), "utf8");
  const mod = JSON.parse(brut);

  const pointsEntree = (mod.entrypoints && mod.entrypoints.client) || [];
  ok(pointsEntree.length > 0, "un point d'entree client est declare");

  for (const e of pointsEntree) {
    const chemin = String(e).replace(/\./g, "/") + ".class";
    ok(entrees.includes(chemin),
       "le point d'entree " + e + " est livre");
  }

  ok((mod.mixins || []).every((m) => entrees.includes(m)),
     "le fichier de configuration des mixins est dans le jar");

  /* La dependance declaree doit etre livree a cote, sinon le chargeur refuse
     le mod et affiche un ecran qui ne parle pas de nous. */
  const deps = Object.keys(mod.depends || {});
  if (deps.includes("fabric-api")) {
    const livrees = FabricInstaller.dependancesPour("1.21.11");
    ok(livrees.length > 0,
       "fabric-api est declaree en dependance et la table en livre une : "
       + livrees.join(", "));
    for (const d of livrees) {
      ok(fs.existsSync(path.join(ROOT, "assets", "mods", d)),
         d + " est presente dans assets/mods");
    }
  }
}

console.log("\n=== La version visee est celle du manifeste ===");
{
  /* Le jar porte le nom d'une version ; gradle.properties en vise une. Les
     laisser diverger installerait un jar de 1.21.1 sur une 1.21.11 en
     croyant bien faire. */
  const props = fs.readFileSync(
    path.join(ROOT, "mods-source-1.21/gradle.properties"), "utf8");
  const mc = /^minecraft_version\s*=\s*(.+)$/m.exec(props);

  ok(mc !== null, "gradle.properties declare une version de Minecraft");
  ok(mc && NOM_JAR.includes(mc[1].trim()),
     mc ? "le nom du jar (" + NOM_JAR + ") porte cette version : " + mc[1].trim()
        : "version illisible");

  ok(FabricInstaller.modsWorkOn(mc[1].trim()) === true,
     "et FabricInstaller reconnait cette version comme portant nos mods");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
