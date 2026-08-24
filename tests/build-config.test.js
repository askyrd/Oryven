/* Validation de la configuration de build des mods.
   Gradle ne peut pas s'executer ici (tous les depots Maven renvoient 403),
   mais la plupart des erreurs qui font echouer un build Fabric sont
   verifiables dans les fichiers eux-memes : taches referencees mais jamais
   creees, dependances utilisees mais non declarees, incoherences entre le
   code et les metadonnees.

   Ce sont precisement les erreurs qui ne se manifestent qu'au moment ou
   l'utilisateur lance le build, sur sa machine, loin de moi. */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "mods-source");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const gradle = read("build.gradle");
const props = read("gradle.properties");
const settings = read("settings.gradle");
const modJson = JSON.parse(read("src/main/resources/fabric.mod.json")
  .replace("${version}", "1.0.0"));
const mixinJson = JSON.parse(read("src/main/resources/evergreen.mixins.json"));

console.log("\n=== Taches referencees mais jamais creees ===");
{
  // Le bloc publishing referencait sourcesJar et remapSourcesJar sans que
  // java { withSourcesJar() } ne les cree. Gradle echoue alors sur
  // "Task with name 'sourcesJar' not found" — build casse d'entree.
  const usesSourcesJar = /sourcesJar/.test(gradle);
  const declaresSourcesJar = /withSourcesJar\(\)/.test(gradle);
  ok(!usesSourcesJar || declaresSourcesJar,
     "sourcesJar est cree si reference (withSourcesJar)");

  const usesRemapSources = /remapSourcesJar/.test(gradle);
  ok(!usesRemapSources || declaresSourcesJar,
     "remapSourcesJar n'est pas reference sans withSourcesJar");
}

console.log("\n=== Syntaxe deprecise par Gradle 8 ===");
{
  ok(!/^\s*archivesBaseName\s*=/m.test(gradle),
     "archivesBaseName remplace par base { archivesName }");
  ok(!/^\s*sourceCompatibility\s*=/m.test(gradle),
     "sourceCompatibility remplace par la chaine d'outils");
  ok(/toolchain/.test(gradle),
     "chaine d'outils declaree (le JDK par defaut peut ne pas etre 21)");
  ok(/options\.encoding\s*=\s*'UTF-8'/.test(gradle),
     "encodage UTF-8 impose (les commentaires accentues cassent sinon sous Windows)");
}

console.log("\n=== Depots necessaires ===");
{
  ok(/maven\.fabricmc\.net/.test(settings),
     "depot Fabric declare dans settings.gradle (pour le plugin Loom)");
  ok(/maven\.fabricmc\.net/.test(gradle),
     "depot Fabric declare dans build.gradle (pour loader et API)");
  ok(/rootProject\.name/.test(settings), "rootProject.name defini");
}

console.log("\n=== Coherence des proprietes ===");
{
  const declared = {};
  for (const line of props.split("\n")) {
    const m = line.match(/^([\w.]+)\s*=\s*(.+)$/);
    if (m) declared[m[1]] = m[2].trim();
  }

  // Toute propriete utilisee dans build.gradle doit exister dans
  // gradle.properties, sinon Gradle echoue sur une propriete inconnue.
  const used = [...gradle.matchAll(/project\.(\w+)/g)].map((m) => m[1]);
  const missing = used.filter((u) => !(u in declared) && u !== "version" && u !== "base");
  ok(missing.length === 0,
     "toutes les proprietes utilisees sont declarees" +
     (missing.length ? " — manquantes : " + missing.join(", ") : ""));

  ok(declared.minecraft_version, "minecraft_version : " + declared.minecraft_version);
  ok(declared.loader_version, "loader_version : " + declared.loader_version);
  ok(declared.fabric_version, "fabric_version : " + declared.fabric_version);

  // La version de l'API Fabric porte la version de Minecraft en suffixe :
  // une API pour 1.20 sur un projet 1.21 echoue a la resolution.
  ok(declared.fabric_version.includes(declared.minecraft_version),
     "la version de fabric-api correspond a celle de Minecraft");
}

console.log("\n=== Dependances utilisees par le code mais non declarees ===");
{
  // On releve les paquets Fabric reellement importes dans les sources.
  const sources = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith(".java")) sources.push(fs.readFileSync(full, "utf8"));
    }
  })(path.join(ROOT, "src/main/java"));

  const all = sources.join("\n");

  const usesFabricApi = /net\.fabricmc\.fabric\.api/.test(all);
  ok(!usesFabricApi || /fabric-api/.test(gradle),
     "fabric-api declaree dans build.gradle si le code l'utilise");

  // Point important : la declarer dans build.gradle ne suffit pas. Sans
  // l'entree dans fabric.mod.json, Fabric charge le mod puis plante sur un
  // NoClassDefFoundError au lieu d'afficher « dependance manquante ».
  ok(!usesFabricApi || (modJson.depends && "fabric-api" in modJson.depends),
     "fabric-api declaree dans fabric.mod.json (message clair au lieu d'un plantage)");

  ok(modJson.depends && modJson.depends.fabricloader,
     "fabricloader declare : " + (modJson.depends || {}).fabricloader);
  ok(modJson.depends && modJson.depends.java,
     "java declare : " + (modJson.depends || {}).java);
}

console.log("\n=== Metadonnees du mod ===");
{
  ok(modJson.id && /^[a-z0-9_]+$/.test(modJson.id),
     "identifiant valide (minuscules, chiffres, tirets bas) : " + modJson.id);

  // Une contrainte figee sur une version exacte refuse les correctifs :
  // le mod ne se chargerait pas sur 1.21.3 alors qu'il y fonctionnerait.
  const mc = (modJson.depends || {}).minecraft || "";
  ok(!/^\d+\.\d+\.\d+$/.test(mc),
     "contrainte Minecraft non figee sur un correctif precis : " + mc);

  // Le point d'entree doit exister, sinon Fabric echoue au chargement.
  for (const ep of (modJson.entrypoints || {}).client || []) {
    const rel = ep.replace(/\./g, "/") + ".java";
    ok(fs.existsSync(path.join(ROOT, "src/main/java", rel)),
       "point d'entree present : " + ep);
  }

  // L'icone declaree doit exister, sinon avertissement au chargement.
  if (modJson.icon) {
    ok(fs.existsSync(path.join(ROOT, "src/main/resources", modJson.icon)),
       "icone presente : " + modJson.icon);
  }

  // Chaque fichier de mixins declare doit exister.
  for (const mx of modJson.mixins || []) {
    ok(fs.existsSync(path.join(ROOT, "src/main/resources", mx)),
       "fichier de mixins present : " + mx);
  }
}

console.log("\n=== Mixins ===");
{
  ok(mixinJson.compatibilityLevel === "JAVA_21",
     "niveau de compatibilite aligne sur Java 21 : " + mixinJson.compatibilityLevel);

  const pkg = mixinJson.package;
  ok(typeof pkg === "string" && pkg.length > 0, "paquet des mixins declare : " + pkg);

  const mixinDir = path.join(ROOT, "src/main/java", pkg.replace(/\./g, "/"));
  ok(fs.existsSync(mixinDir), "le dossier du paquet des mixins existe");

  const declared = [...(mixinJson.mixins || []), ...(mixinJson.client || []),
                    ...(mixinJson.server || [])];
  for (const name of declared) {
    ok(fs.existsSync(path.join(mixinDir, name + ".java")),
       "mixin declare et present : " + name);
  }

  const present = fs.readdirSync(mixinDir)
    .filter((f) => f.endsWith(".java"))
    .map((f) => f.slice(0, -5));
  const orphans = present.filter((p) => !declared.includes(p));
  ok(orphans.length === 0,
     "aucun mixin orphelin" + (orphans.length ? " — " + orphans.join(", ") : ""));
}

console.log("\n=== Wrapper Gradle ===");
{
  ok(fs.existsSync(path.join(ROOT, "gradlew")), "gradlew present");
  ok(fs.existsSync(path.join(ROOT, "gradlew.bat")), "gradlew.bat present");
  const jar = path.join(ROOT, "gradle/wrapper/gradle-wrapper.jar");
  ok(fs.existsSync(jar), "gradle-wrapper.jar present");
  ok(fs.statSync(jar).size > 40000,
     "wrapper de taille plausible : " + fs.statSync(jar).size + " octets");

  const wrapperProps = read("gradle/wrapper/gradle-wrapper.properties");
  const m = wrapperProps.match(/gradle-([\d.]+)-bin\.zip/);
  ok(m !== null, "version de Gradle lisible : " + (m ? m[1] : "?"));
  // Loom 1.7 exige Gradle 8.x.
  ok(m && parseInt(m[1], 10) >= 8, "Gradle 8 ou plus recent, exige par Loom");
}

console.log("\n=== Mappings coherents avec les noms employes dans le code ===");
{
  /* La panne v1.21.0 : build.gradle demandait loom.officialMojangMappings()
     alors que tout le code Java est ecrit en noms Yarn. Minecraft etait bien
     telecharge, mais sous d'autres noms — 100 "cannot find symbol" et six
     "Mixin has no targets", qui ressemblent a une panne reseau ou a des
     signatures obsoletes sans en etre.

     On lit les noms reellement importes plutot que de faire confiance a un
     commentaire : les deux jeux de mappings sont mutuellement exclusifs. */

  const YARN_ONLY = ["MinecraftClient", "DrawContext", "RenderTickCounter",
                     "net.minecraft.text.Text", "net.minecraft.util.Identifier"];
  const MOJANG_ONLY = ["GuiGraphics", "DeltaTracker", "ResourceLocation",
                       "net.minecraft.network.chat.Component"];

  const srcDir = path.join(ROOT, "src/main/java");
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(d, e.name))
                    : e.name.endsWith(".java") ? [path.join(d, e.name)] : []);
  const source = walk(srcDir).map((f) => fs.readFileSync(f, "utf8")).join("\n");

  const usesYarn = YARN_ONLY.filter((n) => source.includes(n)).length;
  const usesMojang = MOJANG_ONLY.filter((n) => source.includes(n)).length;

  ok(usesYarn > 0 && usesMojang === 0,
     "le code emploie un seul jeu de noms (Yarn: " + usesYarn +
     ", Mojang: " + usesMojang + ")");

  // Les commentaires nomment les deux jeux (celui a utiliser et celui a
  // eviter) : les lire ferait detecter les deux a la fois.
  const code = gradle.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

  const mojangMappings = /loom\.officialMojangMappings\(\)/.test(code);
  const yarnMappings = /mappings\s+["'`]net\.fabricmc:yarn:/.test(code);

  ok(yarnMappings !== mojangMappings,
     "build.gradle declare exactement un jeu de mappings");

  if (usesYarn > 0) {
    ok(yarnMappings,
       "code en Yarn -> build.gradle doit utiliser les mappings Yarn");
    ok(!mojangMappings,
       "code en Yarn -> officialMojangMappings() absent de build.gradle");
  }

  // Une ligne mappings qui interpole une propriete inexistante echoue a la
  // configuration, avant meme compileJava.
  const ref = gradle.match(/\$\{project\.(\w+)\}/g) || [];
  const missing = [...new Set(ref.map((r) => r.slice(10, -1)))]
    .filter((k) => !new RegExp("^" + k + "\\s*=", "m").test(props));
  ok(missing.length === 0,
     "toute propriete interpolee existe dans gradle.properties" +
     (missing.length ? " (manquantes : " + missing.join(", ") + ")" : ""));

  ok(/^yarn_mappings\s*=\s*\S+/m.test(props), "yarn_mappings renseigne");

  const mcv = (props.match(/^minecraft_version\s*=\s*(\S+)/m) || [])[1];
  const ymv = (props.match(/^yarn_mappings\s*=\s*(\S+)/m) || [])[1];
  ok(mcv && ymv && ymv.startsWith(mcv + "+"),
     "yarn_mappings vise la meme version de Minecraft (" + mcv + " / " + ymv + ")");
}

console.log("\n=== Mixins declares comme interfaces ===");
{
  /* Un mixin declare `interface` ne peut cibler une CLASSE que s'il ne
     contient rien d'autre que des @Accessor / @Invoker (methodes abstraites).
     Une seule methode avec un corps — meme static, meme utilitaire — en fait
     une interface ordinaire, et le processeur d'annotations rejette la cible :
     "Targetted type ... is not an interface".

     Erreur commise dans BossBarHudAccessor : un helper static y avait ete
     ajoute pour eviter un transtypage au point d'appel. Le code semblait
     parfaitement raisonnable et ne pouvait pas fonctionner. */

  const mixinDir = path.join(ROOT, "src/main/java/fr/evergreen/mods/mixin");
  for (const f of fs.readdirSync(mixinDir).filter((n) => n.endsWith(".java"))) {
    const src = fs.readFileSync(path.join(mixinDir, f), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

    if (!/^\s*public\s+interface\s/m.test(src)) continue;

    // Cible une classe (pas une interface) : on ne peut pas le savoir sans
    // Minecraft, donc on applique la regle stricte a tous les mixins-interfaces.
    const hasBody = /\)\s*\{/.test(src.replace(/@Mixin\([^)]*\)/g, ""));
    ok(!hasBody, f + " : mixin-interface sans methode a corps");
  }
}

console.log("\n=== Signatures d'evenements Fabric 1.21 ===");
{
  /* ItemTooltipCallback a change deux fois : le contexte est passe de
     net.minecraft.client.item.TooltipContext a Item.TooltipContext en 1.20.5,
     et un parametre TooltipType s'est ajoute. Une reference de methode qui ne
     correspond plus ne compile pas. */

  const tooltip = fs.readFileSync(
    path.join(ROOT, "src/main/java/fr/evergreen/mods/mods/ItemTooltipMod.java"),
    "utf8");
  const code = tooltip.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

  ok(!/import\s+net\.minecraft\.client\.item\.TooltipContext/.test(code),
     "TooltipContext : l'ancien paquet client.item n'est plus importe");
  ok(/Item\.TooltipContext/.test(code),
     "TooltipContext : forme 1.20.5+ (imbriquee dans Item)");
  ok(/TooltipType/.test(code),
     "le parametre TooltipType de 1.21 est present");

  // Les stubs servent a l'etape 2 de setup.js. S'ils decrivent une API
  // perimee, l'etape 2 annonce "aucune erreur" sur du code qui ne compile
  // pas — exactement ce qui s'est produit.
  const stubs = fs.readFileSync(path.join(ROOT, "tools/make-api-stubs.py"), "utf8");
  ok(!/net\.minecraft\.client\.item\.TooltipContext/.test(stubs),
     "les stubs ne decrivent plus l'API tooltip perimee");
  ok(/TooltipType/.test(stubs), "les stubs connaissent TooltipType");
}

console.log("\n=== API inventees dans les declarations reconstituees ===");
{
  /* Les declarations de tools/make-api-stubs.py sont ecrites de memoire.
     Quand elles inventent une methode, l'etape 2 de setup.js compile au vert
     et le vrai build echoue — l'utilisateur voit "aucune erreur" puis un
     echec, sans lien apparent entre les deux.

     Cas rencontre : ClientConnection.getAverageLatency(), qui n'existe pas.
     La latence cote client vient de PlayerListEntry.getLatency(), alimentee
     par le paquet de liste des joueurs. */

  const stubs = fs.readFileSync(path.join(ROOT, "tools/make-api-stubs.py"), "utf8");
  const srcDir = path.join(ROOT, "src/main/java");
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(d, e.name))
                    : e.name.endsWith(".java") ? [path.join(d, e.name)] : []);
  const java = walk(srcDir).map((f) => fs.readFileSync(f, "utf8")).join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

  // Methodes confirmees inexistantes en 1.21.1, verifiees sur le javadoc Yarn.
  const INEXISTANTES = ["getAverageLatency"];
  for (const m of INEXISTANTES) {
    ok(!java.includes(m + "("), "le code n'appelle pas " + m + "()");
    ok(!stubs.includes(m + "("), "les declarations n'inventent pas " + m + "()");
  }

  // La latence doit venir de PlayerListEntry.
  const ping = fs.readFileSync(
    path.join(srcDir, "fr/evergreen/mods/mods/PingDisplayMod.java"), "utf8");
  ok(/getPlayerListEntry\(/.test(ping) && /getLatency\(\)/.test(ping),
     "le ping est lu sur PlayerListEntry, seule source cote client");

  // Toute methode appelee sur un type Minecraft doit exister dans les
  // declarations, sinon l'etape 2 ne peut pas la verifier.
  for (const m of ["getPlayerListEntry", "getLatency", "getUuid"]) {
    ok(stubs.includes(m), "declaration presente pour " + m + "()");
  }
}

console.log("\n=== Types de retour des injections de mixin ===");
{
  /* Un @Inject sur RETURN doit declarer un CallbackInfoReturnable du type
     exact renvoye par la methode ciblee. javac ne verifie rien : la cible
     est une chaine de caracteres. L'erreur ne sort qu'au chargement du jeu.

     Cas rencontre : getFov renvoie un double en 1.21.1 (il passe a float en
     1.21.4), le mixin declarait CallbackInfoReturnable<Float>. */

  const RETOURS_ATTENDUS = {
    "GameRendererMixin.java": { methode: "getFov", type: "Double" },
    "PlayerListHudMixin.java": { methode: "getPlayerName", type: "Text" },
  };

  const mixinDir = path.join(ROOT, "src/main/java/fr/evergreen/mods/mixin");
  for (const [fichier, attendu] of Object.entries(RETOURS_ATTENDUS)) {
    const src = fs.readFileSync(path.join(mixinDir, fichier), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

    ok(src.includes('method = "' + attendu.methode + '"'),
       fichier + " cible bien " + attendu.methode);
    ok(src.includes("CallbackInfoReturnable<" + attendu.type + ">"),
       fichier + " : retour " + attendu.type + " (type de la cible en 1.21.1)");
  }

  // Le tableau de BUILD.md doit rester en face du code.
  const build = fs.readFileSync(path.join(ROOT, "BUILD.md"), "utf8");
  ok(/getFov.*double/i.test(build),
     "BUILD.md documente le type de retour de getFov");
  ok(/1\.21\.4/.test(build),
     "BUILD.md signale la version ou getFov change de type");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
