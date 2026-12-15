"use strict";

/* Chaque cible de mixin 1.21.11 existe vraiment dans le jeu.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce test doit exister
 * ------------------------------------------------------------------------
 *
 * La cible d'un @Inject est une CHAINE DE CARACTERES, resolue au chargement
 * du jeu et pas a la compilation. Le portage a compile sans une erreur avec
 * `method = "getSkinTextures"` — alors que cette methode s'appelle
 * `getSkin()` en 1.21.11 sur la classe visee.
 *
 * Le piege etait double : le nom `getSkinTextures` EXISTE toujours ailleurs,
 * sur PlayerListEntry. On le cherche, on le trouve, et on conclut a tort.
 *
 * Et `evergreen.mixins.json` declare `defaultRequire: 1`. Une cible
 * introuvable ne degrade donc pas le mod : elle fait PLANTER Minecraft au
 * demarrage. C'est le bon choix — un mixin silencieusement inerte serait
 * pire — mais il rend ce controle indispensable.
 *
 * ------------------------------------------------------------------------
 * Ce que ce test lit
 * ------------------------------------------------------------------------
 *
 * Le jar Minecraft MAPPE que Loom a produit, via javap. C'est la seule
 * source qui fasse foi : ni la documentation, ni la memoire d'une version
 * precedente, ni la reussite de la compilation.
 *
 * S'il n'est pas la — machine sans JDK, sans build 1.21 — le test le DIT et
 * rend la main sans echouer. Un controle qui bloque tout le monde pour une
 * dependance absente finit par etre retire.
 */

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "mods-source-1.21/src/main/java/fr/evergreen/mods/mixin");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* ------------------------------------------------------------------ */
/* Trouver le jar mappe et un javap                                    */
/* ------------------------------------------------------------------ */

/* La version VISEE, lue dans gradle.properties.
 *
 * Prendre le premier dossier « 1.21* » du cache paraissait suffisant. Ce
 * n'est pas le cas : le cache garde les versions precedentes, et le premier
 * essai de ce test a lu le jar de la 1.21.1 — celui d'avant le portage. Il
 * a alors declare introuvables six classes qui existent parfaitement.
 *
 * Ce depot a deja paye cette erreur une fois, du cote 1.8.9. On lit donc la
 * version cible a sa source, plutot que de la deviner dans un cache. */
function versionVisee() {
  const p = path.join(ROOT, "mods-source-1.21/gradle.properties");
  const s = fs.readFileSync(p, "utf8");
  const mc = /^minecraft_version\s*=\s*(.+)$/m.exec(s);
  const yarn = /^yarn_mappings\s*=\s*(.+)$/m.exec(s);
  if (!mc || !yarn) throw new Error("gradle.properties illisible");
  return { mc: mc[1].trim(), yarn: yarn[1].trim() };
}

function trouverJar() {
  const { mc, yarn } = versionVisee();
  const dossier = path.join(process.env.USERPROFILE || process.env.HOME || "",
    ".gradle/caches/fabric-loom/minecraftMaven/net/minecraft/minecraft-merged");
  if (!fs.existsSync(dossier)) return null;

  /* Le dossier porte la version ET les mappings : « 1.21.11-net.fabricmc.
     yarn.1_21_11.1.21.11+build.6-v2 ». On exige les deux, sinon un jar
     construit avec d'autres mappings passerait pour le bon. */
  const attendu = mc + "-";
  for (const v of fs.readdirSync(dossier)) {
    if (!v.startsWith(attendu)) continue;
    if (!v.includes(yarn)) continue;
    const d = path.join(dossier, v);
    for (const f of fs.readdirSync(d)) {
      if (f.endsWith(".jar") && !f.includes("sources")) return path.join(d, f);
    }
  }
  return null;
}

function trouverJavap() {
  const candidats = [
    path.join(process.env.LOCALAPPDATA || "",
              "Programs/Eclipse Adoptium/jdk-25.0.2.10-hotspot/bin/javap.exe"),
    "javap",
  ];
  for (const c of candidats) {
    try {
      execFileSync(c, ["-version"], { stdio: "ignore" });
      return c;
    } catch { /* suivant */ }
  }
  return null;
}

const JAR = trouverJar();
const JAVAP = trouverJavap();

if (!JAR || !JAVAP) {
  console.log("\n[mixins-1.21] ignore — " + (!JAR ? "jar Minecraft mappe absent" : "javap absent") + ".");
  console.log("  Ce controle verifie que chaque cible de mixin 1.21.11 existe");
  console.log("  reellement dans le jeu. Construis mods-source-1.21 une fois");
  console.log("  (gradlew build) pour qu'il ait de quoi lire.\n");
  process.exit(0);
}

/* ------------------------------------------------------------------ */
/* Ce que les mixins declarent viser                                   */
/* ------------------------------------------------------------------ */

/* Les classes visees par @Mixin sont importees en tete du fichier : on
   resout donc le nom court par son import, plutot que de tenir une table. */
function cibles() {
  const out = [];
  for (const f of fs.readdirSync(SRC)) {
    if (!f.endsWith(".java")) continue;
    const src = fs.readFileSync(path.join(SRC, f), "utf8");

    const mx = /@Mixin\(\s*([A-Za-z_$][\w$]*)\.class\s*\)/.exec(src);
    if (!mx) continue;
    const court = mx[1];

    const imp = new RegExp("^import\\s+([\\w.]*\\." + court + ");", "m").exec(src);
    if (!imp) { out.push({ f, classe: null, court, methodes: [] }); continue; }

    const methodes = [...src.matchAll(/method\s*=\s*"([^"(]+)/g)].map((m) => m[1]);
    out.push({ f, classe: imp[1], court, methodes: [...new Set(methodes)] });
  }
  return out;
}

const membres = (classe) => {
  try {
    return execFileSync(JAVAP, ["-p", "-cp", JAR, classe],
                        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch { return null; }
};

console.log("\n=== Le jar mappe est lisible ===");
{
  ok(true, "jar : " + path.basename(JAR).slice(0, 60));
  const t = membres("net.minecraft.client.MinecraftClient");
  ok(t !== null && t.length > 500,
     "javap le lit (un jar illisible ferait tout passer en silence)");
}

console.log("\n=== Chaque classe visee par un @Mixin existe ===");
{
  const liste = cibles();
  ok(liste.length >= 5, liste.length + " mixins trouves dans la source");

  for (const c of liste) {
    if (!c.classe) { ok(false, c.f + " : @Mixin(" + c.court + ") sans import resolu"); continue; }
    ok(membres(c.classe) !== null, c.f.replace(".java", "") + " -> " + c.classe);
  }
}

console.log("\n=== Chaque methode ciblee existe sur SA classe ===");
{
  /* Le point entier de ce fichier. `getSkinTextures` existait toujours dans
     le jeu — mais sur PlayerListEntry, pas sur la classe visee. */
  for (const c of cibles()) {
    if (!c.classe) continue;
    const txt = membres(c.classe);
    if (txt === null) continue;

    for (const m of c.methodes) {
      /* Un CONSTRUCTEUR ne s'ecrit pas « <init> » dans la sortie de javap :
         il y porte le nom PLEINEMENT QUALIFIE de sa classe, et il est donc
         precede d'un point et non d'une espace. Chercher le nom litteral
         declarait introuvable toute cible <init> — alors que le remappage,
         lui, la resout parfaitement. Le test aurait refuse un mixin
         correct, ce qui est le pire defaut possible pour un garde : on finit
         par le contourner, et il cesse de proteger quoi que ce soit. */
      const motif = m === "<init>"
        ? c.classe.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*\\("
        : "[ (]" + m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*\\(";
      const present = new RegExp(motif).test(txt);
      ok(present, c.f.replace(".java", "") + " : " + c.classe.split(".").pop()
                   + "." + m + (present ? "" : " — INTROUVABLE, le jeu planterait au demarrage"));
    }
  }
}

console.log("\n=== Les TYPES concordent, pas seulement les noms ===");
{
  /* Ce bloc existe parce que le controle par nom ne suffit pas, et qu'on l'a
     appris par un plantage.

     `onMouseButton` existait bien sur Mouse — mais sa signature etait passee
     de (long, int bouton, int action, int modificateurs) a
     (long, MouseInput, int action). Rien ne l'a signale : la compilation ne
     compare aucun type entre un @Inject et sa cible. Mixin l'a refuse au
     CHARGEMENT, et Minecraft s'est arrete au demarrage.

     Le meme controle a ensuite trouve, AVANT execution, que getFov rend un
     float depuis la 1.21.4 alors que le gestionnaire declarait
     CallbackInfoReturnable<Double>. */

  /* Les types que prend la cible, tels que javap les ecrit. */
  function parametresCible(classe, methode) {
    const txt = membres(classe);
    if (!txt) return null;
    const l = new RegExp("[ (]" + methode + "\\(([^)]*)\\)").exec(txt);
    if (!l) return null;
    return l[1].split(",").map((s) => s.trim()).filter(Boolean)
      .map((t) => t.split(".").pop());          // le nom court suffit a comparer
  }

  /* Quelle annotation porte cette cible.

     @Inject et @Redirect n'ont pas le meme contrat, et confondre les deux
     produit une accusation sure et fausse. Pour un @Inject, le
     gestionnaire porte les parametres de la METHODE CIBLE. Pour un
     @Redirect sur un INVOKE, il porte ceux de l'APPEL REDIRIGE — ce qui
     n'a aucun rapport.

     Ce bloc a accuse ClientBrandMixin a tort : son gestionnaire ne prend
     rien, parce que `ClientBrandRetriever.getClientModName()` ne prend
     rien, et le controle exigeait les parametres d'`onSuccess`. Le seul
     @Redirect de l'arbre y echappait par accident — il vise `<init>`, que
     javap n'ecrit pas sous ce nom, donc la cible restait introuvable et le
     controle passait son tour. */
  function annotationDe(src, methode) {
    const i = src.indexOf('method = "' + methode + '"');
    if (i < 0) return null;
    const avant = src.slice(0, i);
    const m = /@(\w+)\s*\([^@]*$/.exec(avant);
    return m ? m[1] : null;
  }

  /* Un descripteur JVM — « (Lnet/minecraft/Foo;IF)V » — en noms courts. */
  function typesDuDescripteur(d) {
    const prim = { B: "byte", C: "char", D: "double", F: "float",
                   I: "int", J: "long", S: "short", Z: "boolean" };
    const out = [];
    let i = 0;
    while (i < d.length) {
      let tab = "";
      while (d[i] === "[") { tab += "[]"; i++; }
      const c = d[i];
      if (c === "L") {
        const fin = d.indexOf(";", i);
        if (fin < 0) return null;
        out.push(d.slice(i + 1, fin).split("/").pop() + tab);
        i = fin + 1;
      } else if (prim[c]) { out.push(prim[c] + tab); i++; }
      else return null;            // forme inattendue : on s'abstient
    }
    return out;
  }

  /* L'appel que redirige ce @Redirect : son proprietaire et ses types. */
  function appelRedirige(src, methode) {
    const i = src.indexOf('method = "' + methode + '"');
    if (i < 0) return null;
    /* La cible peut etre coupee sur plusieurs lignes et recollee par `+`. */
    const bloc = src.slice(i, i + 900).replace(/"\s*\+\s*"/g, "");
    const t = /target\s*=\s*"L([^;]+);([^(]+)\(([^)]*)\)/.exec(bloc);
    if (!t) return null;
    const types = typesDuDescripteur(t[3]);
    if (!types) return null;
    return { proprietaire: t[1].split("/").pop(), nom: t[2].trim(), types };
  }

  /* Les types que declare notre gestionnaire, moins le CallbackInfo final. */
  function parametresGestionnaire(src, methode) {
    const i = src.indexOf('method = "' + methode + '"');
    if (i < 0) return null;
    const sig = /private\s+\w+\s+[\w$]+\s*\(([\s\S]*?)\)\s*\{/.exec(src.slice(i));
    if (!sig) return null;
    return sig[1].split(",").map((s) => s.trim()).filter(Boolean)
      .map((p) => p.replace(/<[^>]*>/g, "").split(/\s+/)[0].split(".").pop())
      .filter((t) => !/^CallbackInfo/.test(t));
  }

  for (const c of cibles()) {
    if (!c.classe) continue;
    const src = fs.readFileSync(path.join(SRC, c.f), "utf8");

    for (const m of c.methodes) {
      const declares = parametresGestionnaire(src, m);
      if (!declares) continue;

      const kind = annotationDe(src, m);

      if (kind === "Redirect") {
        /* Le contrat d'un @Redirect : le gestionnaire porte les types de
           l'appel redirige, precedes du receveur si cet appel est une
           methode d'instance. Le descripteur ne dit PAS si elle est
           statique, et le proprietaire n'est pas toujours dans le jar du
           jeu — ClientBrandRetriever appartient au chargeur Fabric. Les
           deux formes sont donc acceptees : on verifie l'arite et les
           types de l'appel, et on s'abstient sur ce qu'on ne peut pas
           savoir, plutot que de trancher au hasard. */
        const appel = appelRedirige(src, m);
        if (!appel) continue;

        const sans = appel.types;
        const avec = [appel.proprietaire, ...appel.types];
        const egal = (a) => a.length === declares.length
                            && a.every((t, k) => t === declares[k]);
        const accord = egal(sans) || egal(avec);
        ok(accord,
           c.f.replace(".java", "") + " : redirige " + appel.proprietaire
           + "." + appel.nom + "(" + sans.join(", ") + ")"
           + (accord ? " — gestionnaire (" + declares.join(", ") + ")"
                     : " — gestionnaire (" + declares.join(", ")
                       + ") ne porte ni (" + sans.join(", ")
                       + ") ni (" + avec.join(", ") + ")"));
        continue;
      }

      /* Un @ModifyConstant recoit la CONSTANTE (un float, un double...) et
         la rend modifiee : son gestionnaire ne porte pas les parametres de
         la methode visee, et les comparer accuserait a tort (HurtCamMixin).
         La presence de la constante dans la cible se verifie au javap, pas
         ici. */
      if (kind === "ModifyConstant") continue;

      const attendus = parametresCible(c.classe, m);
      /* Les cibles avec descripteur explicite dans le @Inject, ou celles
         d'un @Accessor, n'ont pas de gestionnaire de cette forme. */
      if (!attendus) continue;

      const accord = attendus.length === declares.length
        && attendus.every((t, k) => t === declares[k]);
      ok(accord,
         c.f.replace(".java", "") + " : " + m
         + (accord ? " (" + declares.join(", ") + ")"
                   : " — attendu (" + attendus.join(", ")
                     + "), declare (" + declares.join(", ") + ")"));
    }
  }
}

console.log("\n=== Une cible inventee serait bien refusee ===");
{
  /* Un test qui ne sait pas echouer ne prouve rien. */
  const txt = membres("net.minecraft.client.gui.hud.ChatHud");
  ok(txt !== null, "ChatHud est lisible");
  ok(!/[ (]cetteMethodeNExistePas\s*\(/.test(txt || ""),
     "et une methode inventee n'y figure pas");
}

console.log("\n=== Les mixins declares sont ceux qui existent ===");
{
  /* Un mixin nomme dans la configuration mais absent du dossier empeche le
     mod de charger ; l'inverse le rend inerte sans un mot. */
  const cfg = JSON.parse(fs.readFileSync(
    path.join(ROOT, "mods-source-1.21/src/main/resources/evergreen.mixins.json"), "utf8"));
  const declares = [...(cfg.mixins || []), ...(cfg.client || []), ...(cfg.server || [])];
  const presents = fs.readdirSync(SRC).filter((f) => f.endsWith(".java"))
                     .map((f) => f.replace(".java", ""));

  const absents = declares.filter((d) => !presents.includes(d));
  const muets = presents.filter((p) => !declares.includes(p));

  ok(absents.length === 0,
     absents.length ? "declares sans fichier : " + absents.join(", ")
                    : declares.length + " mixins declares, tous presents");
  ok(muets.length === 0,
     muets.length ? "fichiers jamais declares (donc inertes) : " + muets.join(", ")
                  : "et aucun fichier de mixin oublie dans la configuration");

  ok(cfg.injectors && cfg.injectors.defaultRequire === 1,
     "defaultRequire vaut 1 : une cible perdue plante au lieu de se taire");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
