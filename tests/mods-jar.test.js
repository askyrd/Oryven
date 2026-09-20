"use strict";

/* Le jar des mods livre correspond-il encore a la source ?
 *
 * ------------------------------------------------------------------------
 * Le bug reel qui a motive ce fichier
 * ------------------------------------------------------------------------
 *
 * Le jar embarque dans assets/mods/ etait en retard de quatre commits sur
 * mods-source/. Seize classes de la source en etaient absentes, dont
 * EverGreenPresence — tout le systeme de badge et de presence en jeu — et
 * TabBadgeMod, que le launcher force pourtant en « toujours actif » et que
 * le joueur ne peut meme pas desactiver.
 *
 * Rien ne signalait quoi que ce soit. Le launcher trouvait bien un fichier
 * nomme evergreen-mods-1.0.0.jar, l'installait, Minecraft le chargeait, et
 * les mods presents fonctionnaient. Ceux qui manquaient n'existaient
 * simplement pas — sans erreur, sans avertissement, sans difference visible
 * entre « le mod est absent du jar » et « le mod ne marche pas ».
 *
 * La source, elle, etait juste : chaque fichier compilait, chaque nom d'API
 * etait bon. On pouvait donc relire le code aussi longtemps qu'on voulait
 * sans jamais trouver la cause, puisqu'elle n'y etait pas.
 *
 * ------------------------------------------------------------------------
 * Pourquoi le jar ne peut pas etre reconstruit ici
 * ------------------------------------------------------------------------
 *
 * Le construire demande Gradle avec Loom, donc un acces reseau a
 * maven.legacyfabric.net (mappings Yarn), maven.fabricmc.net (loader) et
 * aux serveurs Mojang (le jeu lui-meme). Ces hotes ne sont pas joignables
 * depuis l'environnement qui execute les tests.
 *
 * Ce fichier ne construit donc rien. Il compare, et c'est suffisant : il
 * transforme une panne muette en un test rouge qui nomme les classes
 * manquantes et rappelle la commande a lancer.
 */

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const JAR = path.join(ROOT, "assets/mods/evergreen-mods-1.0.0.jar");
const SRC = path.join(ROOT, "mods-source/src/main/java/fr/evergreen/mods");
const RES = path.join(ROOT, "mods-source/src/main/resources");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const RECONSTRUIRE =
  "        cd mods-source && ./gradlew build\n" +
  "        cp build/libs/evergreen-mods-1.0.0.jar ../assets/mods/";

/* Lecture du jar sans dependance : un fichier zip se lit a la main.
 *
 * On pourrait appeler `unzip -l`, mais unzip n'est pas garanti present, et
 * un test qui saute quand un outil manque est un test qui ment. Le
 * repertoire central d'un zip suffit ici, et il tient en une trentaine de
 * lignes. */
function listerZip(fichier) {
  const buf = fs.readFileSync(fichier);

  /* Fin du repertoire central : signature 0x06054b50, cherchee depuis la
     fin (le commentaire final, de longueur variable, la suit). */
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 22 - 65536; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("repertoire central introuvable : ce n'est pas un zip");

  const total = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);

  const noms = [];
  for (let i = 0; i < total; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;   // en-tete central
    const lenNom = buf.readUInt16LE(p + 28);
    const lenExtra = buf.readUInt16LE(p + 30);
    const lenComm = buf.readUInt16LE(p + 32);
    noms.push(buf.toString("utf8", p + 46, p + 46 + lenNom));
    p += 46 + lenNom + lenExtra + lenComm;
  }
  return noms;
}

function lireDansZip(fichier, entree) {
  // Pour les rares fichiers dont on veut le contenu, et seulement eux.
  return execFileSync("unzip", ["-p", fichier, entree], { encoding: "utf8" });
}

console.log("\n=== Le jar livre existe et se lit ===");
let entrees = [];
{
  ok(fs.existsSync(JAR), "assets/mods/evergreen-mods-1.0.0.jar est present");
  if (!fs.existsSync(JAR)) {
    console.log("\n  Le launcher ne peut pas installer de mods sans ce fichier.\n" + RECONSTRUIRE);
    process.exit(1);
  }
  entrees = listerZip(JAR);
  ok(entrees.length > 20, "le jar contient " + entrees.length + " entrees");
}

/* Classes de premier niveau presentes dans le jar. Les classes internes
   (Foo$1, Foo$Bar) sont ecartees : elles n'ont pas de fichier source propre
   et fausseraient la comparaison. */
const dansJar = new Set(
  entrees
    .filter((e) => e.endsWith(".class") && e.startsWith("fr/evergreen/mods/"))
    .map((e) => e.slice("fr/evergreen/mods/".length, -".class".length))
    .filter((n) => !n.includes("$"))
);

/* Fichiers source, sous la meme forme. */
function sources(dir, prefixe) {
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) out = out.concat(sources(path.join(dir, e.name), prefixe + e.name + "/"));
    else if (e.name.endsWith(".java")) out.push(prefixe + e.name.slice(0, -".java".length));
  }
  return out;
}
const dansSource = sources(SRC, "");

console.log("\n=== Chaque classe de la source est dans le jar ===");
{
  const manquantes = dansSource.filter((n) => !dansJar.has(n)).sort();

  ok(manquantes.length === 0,
     manquantes.length === 0
       ? "les " + dansSource.length + " classes de la source sont livrees"
       : manquantes.length + " classe(s) de la source ABSENTE(S) du jar : " + manquantes.join(", "));

  if (manquantes.length) {
    console.log("\n  Le jar livre est en retard sur mods-source/. Les fonctions");
    console.log("  ci-dessus n'existent tout simplement pas en jeu — sans erreur,");
    console.log("  sans avertissement. Reconstruire :\n");
    console.log(RECONSTRUIRE + "\n");
  }
}

console.log("\n=== Les mixins declares sont ceux qui sont livres ===");
{
  /* Un mixin present dans la source mais absent du jar ne s'applique pas :
     la fonction qu'il porte est muette, et la seule facon de s'en rendre
     compte serait de remarquer son absence en jeu. */
  const srcCfg = JSON.parse(fs.readFileSync(path.join(RES, "evergreen.mixins.json"), "utf8"));
  const jarCfg = JSON.parse(lireDansZip(JAR, "evergreen.mixins.json"));

  const attendus = (srcCfg.client || []).concat(srcCfg.mixins || []).sort();
  const livres = (jarCfg.client || []).concat(jarCfg.mixins || []).sort();

  const absents = attendus.filter((m) => !livres.includes(m));
  ok(absents.length === 0,
     absents.length === 0
       ? "les " + attendus.length + " mixins declares sont dans le jar"
       : "mixins declares mais non livres : " + absents.join(", "));

  /* Et le fichier de configuration doit citer le refmap, sinon les cibles
     restent en noms Yarn et aucune injection ne trouve sa methode. */
  ok(typeof jarCfg.refmap === "string" && jarCfg.refmap.length > 0,
     "la configuration du jar cite un refmap : " + jarCfg.refmap);
}

console.log("\n=== Le refmap a bien resolu les cibles vers l'intermediary ===");
{
  /* C'est la preuve que Loom a tourne contre les vrais mappings, et non
     qu'on a empaquete des classes compilees contre nos bouchons d'API.
     Une cible non resolue n'apparait pas ici — et l'injection correspondante
     ne trouvera rien en jeu. */
  const refmap = JSON.parse(lireDansZip(JAR, "evergreen-mods-refmap.json"));
  const parClasse = refmap.mappings || {};

  /* Ce qui n'appartient PAS a Minecraft ne se remappe pas, et c'est normal.
   *
   * `ClientBrandRetriever` est fournie par Fabric Loader a la place de celle
   * du jeu : elle n'est dans aucun mapping Minecraft, donc son nom est deja
   * le nom d'execution. Exiger un `class_NNN` la-dessus ferait echouer le
   * controle sur une cible parfaitement valide — et c'est arrive.
   *
   * La liste est fermee et courte a dessein : y ajouter une entree est un
   * choix explicite, pas un moyen commode de faire taire le controle. */
  const HORS_MAPPINGS = [
    "net/minecraft/client/ClientBrandRetriever",
  ];

  const resolues = [];
  for (const cls of Object.keys(parClasse)) {
    for (const [nom, cible] of Object.entries(parClasse[cls])) {
      resolues.push({ cls: cls.split("/").pop(), nom, cible });

      if (HORS_MAPPINGS.some((h) => cible.includes(h))) {
        ok(true, cls.split("/").pop() + "." + nom
           + " vise une classe hors mappings (chargeur) : normal qu'elle ne "
           + "soit pas remappee");
        continue;
      }

      /* Une cible resolue pointe vers un nom intermediaire (class_NNN /
         method_NNN). Si elle est restee en nom Yarn lisible, le remapping
         n'a pas eu lieu et l'injection echouera silencieusement en jeu. */
      ok(/class_\d+/.test(cible),
         cls.split("/").pop() + "." + nom + " -> " + cible);
    }
  }
  ok(resolues.length > 0, "des cibles ont bien ete resolues : " + resolues.length);

  /* Et surtout : CHAQUE mixin qui vise une methode par son nom doit
     apparaitre ici.

     C'est le controle qui rattrape la panne la plus sournoise du projet.
     Quatre mixins portent require = 0 — ChatHudMixin, ItemStackTooltipMixin,
     PlayerListHudMixin, PlayerCapeMixin — parce que leur cible n'a pas pu
     etre confirmee contre les vrais mappings 1.8.9. C'est le bon choix :
     require = 1 ferait planter Minecraft au demarrage, ce qui est bien pire
     qu'une fonction absente.

     Mais require = 0 a un prix. Si le nom de la methode visee est faux,
     Loom ne resout rien, l'injection ne s'applique a rien, et le jeu se
     lance normalement — avec un chat sans couleurs, un TAB sans badge, des
     capes invisibles, et pas la moindre ligne dans le journal. On chercherait
     le bug dans le code du mod, ou il n'est pas.

     Le refmap tranche : une cible resolue y figure, une cible fausse non.
     La verification devient donc automatique et arrive au bon moment — a la
     construction, avant que le jar parte. */
  const srcCfg2 = JSON.parse(fs.readFileSync(path.join(RES, "evergreen.mixins.json"), "utf8"));
  const declares = (srcCfg2.client || []).concat(srcCfg2.mixins || []);
  const avecRefmap = new Set(Object.keys(parClasse).map((c) => c.split("/").pop()));

  for (const nom of declares) {
    const src = path.join(SRC, "mixin", nom + ".java");
    if (!fs.existsSync(src)) continue;

    /* Seuls les mixins qui nomment une methode cible produisent une entree.
       Un mixin purement @Shadow/@Accessor n'en a pas besoin. */
    const code = fs.readFileSync(src, "utf8");
    if (!/method\s*=\s*"/.test(code)) continue;

    /* Un mixin absent du jar est deja signale plus haut : ne pas le compter
       deux fois avec un motif qui induirait en erreur. */
    if (!dansJar.has("mixin/" + nom)) continue;

    ok(avecRefmap.has(nom),
       avecRefmap.has(nom)
         ? nom + " a resolu sa cible"
         : nom + " ne resout AUCUNE cible — le nom de methode vise est faux, "
           + "et la fonction sera muette en jeu");
  }
}

console.log("\n=== Les mods forces en « toujours actif » existent vraiment ===");
{
  /* Le launcher retire ces mods de la liste : le joueur ne peut ni les voir
     ni les eteindre. Si l'un d'eux n'est pas dans le jar, il est force ET
     inexistant — la pire combinaison, parce qu'elle ne laisse aucune prise
     pour s'en apercevoir. C'est exactement ce qui est arrive a tabbadge. */
  /* La liste vivait en dur dans app.js, valable pour toutes les versions.
     Elle vient desormais du coeur, PAR VERSION — et c'est celle de la
     1.8.9 qui compte ici : ce fichier examine le jar 1.8.9. */
  const ids = require(path.join(ROOT, "core/ModsParVersion")).pourVersion("1.8.9").permanents;
  ok(ids.length > 0, "mods obligatoires en 1.8.9 : " + ids.join(", "));

  /* Correspondance id -> classe : on lit getModId() dans chaque source. */
  const parId = new Map();
  for (const nom of dansSource) {
    const f = path.join(SRC, nom + ".java");
    const src = fs.readFileSync(f, "utf8");
    const g = /getModId\(\)\s*\{\s*return\s+"([^"]+)"/.exec(src);
    if (g) parId.set(g[1], nom);
  }

  for (const id of ids) {
    const cls = parId.get(id);
    ok(cls !== undefined, "« " + id + " » correspond a une classe source : " + cls);
    if (cls) {
      ok(dansJar.has(cls),
         "« " + id + " » est bien livre dans le jar (" + cls + ")");
    }
  }
}

console.log("\n=== La version du jar est celle que le launcher attend ===");
{
  /* Le launcher cherche evergreen-mods*.jar puis lit la version dans le
     nom du fichier. Si mod_version change dans gradle.properties sans que
     le fichier soit renomme, le launcher installe un jar dont le nom ment
     sur son contenu. */
  const props = fs.readFileSync(path.join(ROOT, "mods-source/gradle.properties"), "utf8");
  const v = /mod_version=([^\s]+)/.exec(props);
  ok(v !== null, "mod_version est lisible dans gradle.properties");
  if (v) {
    ok(path.basename(JAR) === "evergreen-mods-" + v[1] + ".jar",
       "le nom du jar porte la version declaree : " + path.basename(JAR));
  }
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
