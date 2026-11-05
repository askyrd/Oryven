"use strict";

/* Les types que Minecraft attend reellement, lus dans le jar mappe.
 *
 * ------------------------------------------------------------------------
 * Ce qui s'est passe
 * ------------------------------------------------------------------------
 *
 * `ItemTooltipMod` ajoutait ses lignes d'infobulle sous forme de
 * `LiteralText`, comme en 1.21. En 1.8.9, `ItemStack.getTooltip` rend un
 * `List<String>` et `Screen.renderTooltip` CASTE chaque element en String.
 *
 * L'effacement des generiques a laisse passer l'erreur partout : le mixin
 * declarait `CallbackInfoReturnable<List<Text>>`, le compilateur n'a rien a
 * verifier la, et l'injecteur de mixin non plus. Des `LiteralText` sont
 * entres dans une liste de chaines sans un mot.
 *
 * Le jeu plantait au premier survol d'un objet dans un menu ouvert par le
 * serveur — donc a chaque connexion sur un serveur qui demande /login :
 *
 *     java.lang.ClassCastException:
 *       net.minecraft.class_1989 cannot be cast to java.lang.String
 *
 * Trois couches de typage, et aucune n'a rien dit. Il faut donc aller lire
 * la seule chose qui fasse foi : la signature generique du jar mappe.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier verifie
 * ------------------------------------------------------------------------
 *
 * Pour chaque methode de Minecraft dans laquelle le mod INSERE quelque
 * chose, le type d'element attendu, lu par `javap` sur le jar que Loom a
 * effectivement produit — pas sur une supposition, pas sur la documentation
 * d'une autre version.
 *
 * Le jar n'existe que si l'on a deja construit les mods. Sans lui, le
 * controle s'annonce saute plutot que de rendre un faux vert.
 */

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawnSync } = require("child_process");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/** La version que les mods ciblent — lue dans le coeur, pas figee ici.
 *
 * `MODS_VERSION` a ete remplacee par `MODS_VERSIONS`, une LISTE deduite des
 * jars : les mods couvrent deux versions depuis l'arrivee de la 1.21.11.
 * Ce test-ci ne sait inspecter qu'un jar Minecraft a la fois ; il prend donc
 * la plus ancienne, qui est celle du jar 1.8.9 qu'il va ouvrir. */
function versionDesMods() {
  try {
    const { MODS_VERSIONS } = require(path.join(ROOT, "core/FabricInstaller"));
    if (Array.isArray(MODS_VERSIONS) && MODS_VERSIONS.length) return MODS_VERSIONS[0];
  } catch { /* on retombe sur la lecture du source */ }
  const src = fs.readFileSync(path.join(ROOT, "core/FabricInstaller.js"), "utf8");
  const m = /const MODS_VERSIONS? = "([^"]+)"/.exec(src);
  return m ? m[1] : null;
}

/**
 * Le jar Minecraft mappe, tel que Loom l'a range dans le cache Gradle.
 *
 * Le cache en contient PLUSIEURS — un par version jamais construite sur
 * cette machine. Prendre le premier venu donnait ici le jar de la 1.21.1,
 * laisse par un ancien essai : `javap` ne trouvait alors aucune des classes
 * cherchees, et le test echouait en accusant le code plutot que son propre
 * choix de fichier.
 */
function jarMappe() {
  const version = versionDesMods();
  const base = path.join(os.homedir(), ".gradle", "caches", "fabric-loom",
                         "minecraftMaven", "net", "minecraft", "minecraft-merged");
  if (!version || !fs.existsSync(base)) return null;

  for (const dossier of fs.readdirSync(base)) {
    if (!dossier.startsWith(version + "-")) continue;
    const d = path.join(base, dossier);
    if (!fs.statSync(d).isDirectory()) continue;
    const jar = fs.readdirSync(d).find((f) => f.endsWith(".jar"));
    if (jar) return path.join(d, jar);
  }
  return null;
}

function javap() {
  const candidats = [
    process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, "bin", "javap.exe"),
    "C:/Program Files/Eclipse Adoptium/jdk-21.0.11.10-hotspot/bin/javap.exe",
    "javap",
  ].filter(Boolean);

  for (const c of candidats) {
    const r = spawnSync(c, ["-version"], { stdio: "ignore" });
    if (r.status === 0 || r.status === 1) return c;
  }
  return null;
}

/** Les signatures d'une classe, avec leurs generiques. */
function signatures(bin, jar, classe) {
  const r = spawnSync(bin, ["-cp", jar, classe], { encoding: "utf8" });
  return r.status === 0 ? r.stdout : null;
}

const jar = jarMappe();
const bin = javap();

if (!jar || !bin) {
  console.log("\n=== Types attendus par Minecraft ===");
  console.log("  (jar mappe ou javap absent — controle saute. Construis les "
            + "mods une fois : cd mods-source && ./gradlew build)");
  process.exitCode = 0;
} else {
  console.log("\n=== L'infobulle est une liste de CHAINES ===");
  {
    const s = signatures(bin, jar, "net.minecraft.item.ItemStack");
    ok(!!s, "ItemStack lue dans le jar mappe");

    const ligne = (s || "").split("\n").find((l) => /\bgetTooltip\(/.test(l)) || "";
    ok(/List<java\.lang\.String>/.test(ligne),
       "getTooltip rend bien une List<String> : " + ligne.trim());

    /* La ou le cast a explose. Si un jour cette methode prend des Text, ce
       test le dira AVANT que quelqu'un n'y insere une chaine. */
    const ecran = signatures(bin, jar, "net.minecraft.client.gui.screen.Screen") || "";
    ok(/renderTooltip\(java\.util\.List<java\.lang\.String>/.test(ecran),
       "et renderTooltip attend la meme chose");
  }

  console.log("\n=== Le mod insere le bon type ===");
  {
    const src = (f) => fs.readFileSync(
      path.join(ROOT, "mods-source/src/main/java/fr/evergreen/mods", f), "utf8");

    const mod = src("mods/ItemTooltipMod.java");
    const mixin = src("mixin/ItemStackTooltipMixin.java");

    ok(/appendLines\(ItemStack stack, List<String> lines\)/.test(mod),
       "appendLines prend une List<String>");
    /* Dans le CODE, pas dans les commentaires : ceux-ci nomment
       « LiteralText » pour expliquer la panne, et c'est tres bien. */
    const sansCommentaires = mod
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    ok(!/LiteralText/.test(sansCommentaires),
       "plus aucun LiteralText dans le code — c'est lui que le cast refusait");
    ok(/CallbackInfoReturnable<List<String>>/.test(mixin),
       "le mixin declare le meme type que la methode qu'il intercepte");

    /* Le garde-fou d'execution : l'effacement des generiques rend le type
       invisible a l'execution, donc on regarde ce que la liste contient
       DEJA avant d'y ajouter. Trois lignes qui transforment « plante a un
       moment imprevisible » en « ne fait rien, et le dit une fois ». */
    ok(/instanceof String/.test(mod),
       "et le mod verifie le type reel avant d'ajouter quoi que ce soit");
  }

  console.log("\n=== La marque annoncee aux serveurs ===");
  {
    /* A la connexion, le client envoie une charge utile sur « MC|Brand ».
       Beaucoup de serveurs l'affichent — « Askyrd a rejoint avec fabric ».

       Le point delicat : `ClientBrandRetriever` est fournie par Fabric
       Loader a la place de celle du jeu, et les classes du chargeur ne sont
       pas transformables. On redirige donc le SITE D'APPEL, qui lui est du
       code de Minecraft. Ce test verifie que les deux moities tiennent. */
    const brand = fs.readFileSync(path.join(ROOT,
      "mods-source/src/main/java/fr/evergreen/mods/mixin/ClientBrandMixin.java"), "utf8");

    ok(/@Mixin\(ClientPlayNetworkHandler\.class\)/.test(brand),
       "le mixin vise la classe du jeu, pas celle du chargeur");
    ok(/method = "onGameJoin"/.test(brand),
       "sur la methode qui envoie la charge utile");
    ok(/@Redirect/.test(brand) && !/@Inject/.test(brand),
       "par redirection de l'appel : un second paquet parierait sur le "
       + "comportement du serveur");

    /* La methode existe, et la classe du chargeur porte bien ce nom. */
    const h = signatures(bin, jar,
      "net.minecraft.client.network.ClientPlayNetworkHandler") || "";
    ok(/void onGameJoin\(/.test(h), "onGameJoin existe dans le jar mappe");

    const r = signatures(bin, jar, "net.minecraft.client.ClientBrandRetriever") || "";
    ok(/static java\.lang\.String getClientModName\(\)/.test(r),
       "et getClientModName() a la signature redirigee");

    /* La marque doit venir du launcher : la version du jar (1.0.0) n'est pas
       celle du client, et les deux avancent separement. */
    const marque = fs.readFileSync(path.join(ROOT,
      "mods-source/src/main/java/fr/evergreen/mods/MarqueEverGreen.java"), "utf8");
    ok(/ModManager\.versionLauncher\(\)/.test(marque),
       "la version vient du launcher, pas du jar");

    const main = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
    ok(/cfg\.clientVersion = version/.test(main),
       "et le launcher l'ecrit dans config.json — le seul canal entre eux");
  }

  console.log("\n=== L'etiquette modifie un ARGUMENT, elle ne redessine rien ===");
  {
    /* `renderLabelIfPresent` recoit le texte en argument : le remplacer a
       l'entree laisse au jeu le cadre sombre, la distance d'affichage et
       l'orientation face a la camera. Annuler l'appel pour redessiner
       demanderait de refaire tout cela. */
    const etq = fs.readFileSync(path.join(ROOT,
      "mods-source/src/main/java/fr/evergreen/mods/mixin/EtiquetteMixin.java"), "utf8");

    ok(/@ModifyVariable/.test(etq), "c'est bien un argument qu'on modifie");
    ok(/argsOnly = true/.test(etq),
       "et seulement un ARGUMENT — sans cela, une locale de meme type "
       + "pourrait etre visee a la place");
    ok(/method = "renderLabelIfPresent"/.test(etq), "sur la bonne methode");

    const e = signatures(bin, jar,
      "net.minecraft.client.render.entity.EntityRenderer") || "";
    ok(/renderLabelIfPresent\([^)]*java\.lang\.String/.test(e),
       "qui prend bien une chaine en argument : "
       + ((e.split("\n").find((l) => /renderLabelIfPresent/.test(l)) || "").trim()));

    /* La couleur plutot que des symboles : la police de la 1.8.9 ne rend pas
       tous les glyphes, et un glyphe absent s'affiche en carre blanc. */
    const rnd = fs.readFileSync(path.join(ROOT,
      "mods-source/src/main/java/fr/evergreen/mods/EtiquetteRenderer.java"), "utf8");
    /* Le caractere § lui-meme, pas son echappement : le fichier est en UTF-8
       et `build.gradle` le declare (`options.encoding = 'UTF-8'`), donc le
       caractere s'y trouve tel quel. */
    ok(/§r"/.test(rnd),
       "le texte se termine par une remise a zero — sinon la couleur "
       + "deborderait sur ce qui suit");
    ok(/instanceof PlayerEntity/.test(rnd),
       "et seuls les joueurs sont decores : un zombie nomme n'a pas "
       + "d'etiquette EverGreen");
  }

  console.log("\n=== Le garde-fou du tableau des scores ===");
  {
    /* Un serveur qui retire un objectif jamais recu faisait lever une NPE
       DANS le client : c'est un defaut de la 1.8.9, pas du serveur — aucun
       paquet ne devrait pouvoir faire planter une tache cliente. */
    const garde = fs.readFileSync(
      path.join(ROOT, "mods-source/src/main/java/fr/evergreen/mods/mixin",
                "ScoreboardGuardMixin.java"), "utf8");

    ok(/@Mixin\(Scoreboard\.class\)/.test(garde), "il vise bien le tableau des scores");
    ok(/method = "removeObjective"/.test(garde), "sur la methode qui levait");
    ok(/objectif == null/.test(garde) && /ci\.cancel\(\)/.test(garde),
       "et il sort sans rien faire quand l'objectif est inconnu");

    const s = signatures(bin, jar, "net.minecraft.scoreboard.Scoreboard") || "";
    ok(/removeObjective\(net\.minecraft\.scoreboard\.ScoreboardObjective\)/.test(s),
       "la cible existe avec cette signature dans le jar mappe");

    const cfg = JSON.parse(fs.readFileSync(
      path.join(ROOT, "mods-source/src/main/resources/evergreen.mixins.json"), "utf8"));
    ok((cfg.client || []).includes("ScoreboardGuardMixin"),
       "et il est declare — un mixin absent du manifeste ne s'applique pas");
  }

  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
}
