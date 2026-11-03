"use strict";

/* Portage des mods restants (tooltip, chat, tabbadge, cosmetiques,
   nametag, autotext) vers la 1.8.9. Comme pour ingame-menu.test.js, le
   rendu ne peut pas etre verifie ici — ni Minecraft ni fenetre. Ces tests
   portent sur ce qui l'est : l'absence de syntaxe Java 9+/14+/16+ que
   --release 8 rejette independamment de toute question d'API Minecraft,
   la garde require = 0 sur les mixins dont la cible n'a jamais ete
   confrontee a un vrai build, et l'alignement catalogue/enregistrement. */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const SRC = ROOT + "/mods-source/src/main/java/fr/evergreen/mods";
const read = (p) => fs.readFileSync(path.join(SRC, p), "utf8");

/* Retire les commentaires /* * / et // avant de chercher un nom de classe
   ou une API dans le CODE : plusieurs fichiers de ce portage expliquent en
   prose ce qu'ils n'utilisent plus (SkinTextures, NativeImage,
   KeyBindingHelper, java.net.http...), precisement pour documenter le choix
   inverse. Chercher ces noms sans retirer les commentaires ferait echouer
   le test sur sa propre documentation. */
const stripComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

console.log("\n=== Aucune syntaxe Java 9+/14+/16+ dans les mods portes ===");
{
  /* build.gradle compile en --release 8 : ces formes sont rejetees quel
     que soit le JDK utilise pour compiler, independamment de toute
     question d'API Minecraft. Le code source 1.21 d'origine les emploie
     largement (switch expressions, instanceof avec motif, record) — le
     portage doit toutes les avoir converties. */
  const files = [
    "mods/NametagMod.java", "mods/CosmeticCrosshairMod.java",
    "mods/CosmeticParticlesMod.java", "mods/CosmeticKillEffectMod.java",
    "mods/AutoTextMod.java", "mods/ItemTooltipMod.java", "mods/ChatMod.java",
    "mods/TabBadgeMod.java", "mods/CosmeticCapeMod.java",
    "mixin/ItemStackTooltipMixin.java", "mixin/ChatHudMixin.java",
    "mixin/PlayerListHudMixin.java", "mixin/PlayerCapeMixin.java",
    "EverGreenPresence.java", "CapeTexture.java", "CosmeticTexture.java",
  ];

  for (const f of files) {
    const src = read(f);

    // Switch expression : "-> " dans un bloc switch. Le motif cible le
    // symptome (une fleche suivie d'une valeur ou d'une accolade sur la
    // meme ligne qu'un "case"), pas juste la presence du mot "switch".
    ok(!/case\s+[^:]*->/.test(src), `${f} : pas de switch expression (case ... ->)`);

    // instanceof avec motif (Java 16+) : "instanceof Type nom".
    ok(!/instanceof\s+[A-Z]\w*\s+[a-z]\w*\b/.test(src),
       `${f} : pas d'instanceof avec motif de capture`);

    // record (Java 16+), en tant que declaration de type.
    ok(!/\brecord\s+\w+\s*\(/.test(src), `${f} : pas de declaration record`);

    // var (Java 10+) comme type de variable locale — a la difference des
    // identifiants qui commencent par "var" (variance, variable...), le
    // mot-cle est toujours suivi d'un espace puis d'un identifiant puis
    // d'un signe egal.
    ok(!/(?:^|[{;]\s*)var\s+[a-zA-Z_]\w*\s*=/.test(src),
       `${f} : pas de var (inference de type locale, Java 10+)`);
  }
}

console.log("\n=== java.net.http absent (Java 11+, incompatible avec --release 8) ===");
{
  const presence = read("EverGreenPresence.java");
  const presenceCode = stripComments(presence);
  ok(!/java\.net\.http/.test(presenceCode),
     "EverGreenPresence n'importe ni n'utilise java.net.http.HttpClient (Java 11+)");
  ok(/java\.net\.HttpURLConnection/.test(presence),
     "EverGreenPresence utilise HttpURLConnection (disponible depuis toujours)");
  ok(!/\.isBlank\(\)/.test(presence),
     "pas de String.isBlank() (Java 11+) — .trim().isEmpty() a la place");

  const autotext = read("mods/AutoTextMod.java");
  ok(!/\.isBlank\(\)/.test(autotext) && !/\.strip\(\)/.test(autotext),
     "AutoTextMod n'utilise pas isBlank()/strip() (Java 11+)");
}

console.log("\n=== require = 0 sur les mixins dont la cible n'est pas confirmee ===");
{
  /* Ces quatre-la visent une methode jamais confrontee a un vrai build
     1.8.9 depuis cet environnement. Sans require = 0, une cible manquee
     ferait echouer l'application de TOUS les mixins du mod au chargement —
     le risque que ce projet evite partout ailleurs. */
  const uncertain = [
    ["mixin/ItemStackTooltipMixin.java", "getTooltip"],
    ["mixin/ChatHudMixin.java", "addMessage"],
    ["mixin/PlayerListHudMixin.java", "getPlayerName"],
    ["mixin/PlayerCapeMixin.java", "getCapeId"],
  ];

  for (const [file, targetMethod] of uncertain) {
    const src = read(file);
    ok(src.includes(targetMethod), `${file} : vise bien ${targetMethod}`);
    ok(/require\s*=\s*0/.test(src), `${file} : injecteur avec require = 0`);
  }

  // Les mixins deja confirmes par un vrai build (menu-titre) ou dont la
  // cible est un point d'entree fondamental du jeu ne doivent PAS avoir
  // ce filet — le distinguer garde sa signification : require = 0 marque
  // une incertitude reelle, pas une habitude systematique.
  const confirmed = ["mixin/HudRenderMixin.java", "mixin/ClientTickMixin.java"];
  for (const file of confirmed) {
    const full = path.join(ROOT, "mods-source/src/main/java/fr/evergreen/mods", file);
    const src = fs.readFileSync(full, "utf8");
    ok(!/require\s*=\s*0/.test(src),
       `${file} : pas de require = 0 (cible deja stable/confirmee)`);
  }
}

console.log("\n=== cosmeticcape : objectif different, pas juste une correction de signature ===");
{
  const mixin = read("mixin/PlayerCapeMixin.java");
  const mixinCode = stripComments(mixin);
  ok(!/SkinTextures/.test(mixinCode),
     "PlayerCapeMixin n'utilise pas SkinTextures (unification tres probablement posterieure a 1.8.9)");
  /* Ce controle exigeait « getCapeId », presente comme « le nom reel de
     l'Identifier de cape en 1.8.9 ». C'etait FAUX, et ce test verrouillait
     l'erreur : dans le mapping yarn de LegacyFabric, getCapeId() rend le
     SKIN et c'est getSkinId() qui rend la cape. Le mixin s'appliquait donc
     proprement sur la mauvaise methode, et la cape restait invisible en jeu.
     Un test qui encode une croyance au lieu d'une propriete ne protege rien :
     il empeche de corriger.

     La propriete se mesure contre le bytecode du jeu, et c'est le travail de
     tests/mixin-cible-cape.test.js. Ici on verifie seulement que ce garde
     existe — sans quoi le nom le plus evident reviendrait tout seul. */
  ok(/getSkinId/.test(mixinCode),
     "vise getSkinId(), la methode que CapeFeatureRenderer appelle vraiment");
  ok(fs.existsSync(path.join(ROOT, "tests/mixin-cible-cape.test.js")),
     "et un garde desassemble le jeu pour verifier cette cible");

  /* Le chargement lui-meme vit dans CosmeticTexture : la cape et les ailes
     le font a l'identique, et l'ecrire deux fois garantissait qu'une
     correction n'en atteigne qu'une. C'est donc la qu'est l'invariant. */
  const capeTextureCode = stripComments(read("CosmeticTexture.java"));
  /* NativeImageBackedTexture existe DEJA en 1.8.9 et prend directement un
     BufferedImage — c'est DynamicTexture qui n'existe pas sous ce nom ici.
     L'hypothese inverse etait la supposition d'origine, invalidee par le
     premier vrai build Gradle. */
  ok(!/\bNativeImage\b/.test(capeTextureCode),
     "le chargeur n'utilise pas NativeImage seul (type distinct, bien posterieur)");
  ok(/NativeImageBackedTexture/.test(capeTextureCode) && /BufferedImage/.test(capeTextureCode),
     "la texture est chargee via NativeImageBackedTexture(BufferedImage)");
  ok(/CosmeticTexture/.test(stripComments(read("CapeTexture.java"))),
     "CapeTexture passe bien par ce chargeur commun");
}

console.log("\n=== autotext : touches lues directement, pas de KeyBindingHelper ===");
{
  const src = stripComments(read("mods/AutoTextMod.java"));
  ok(!/KeyBindingHelper/.test(src),
     "pas de KeyBindingHelper (fabric-key-binding-api-v1, documente inutilisable pour cette version)");
  ok(/org\.lwjgl\.input\.Keyboard/.test(src),
     "lecture directe du clavier LWJGL2, comme FreelookMod/ZoomMod");
}

console.log("\n=== Mods annonces indisponibles : la liste dit la verite ===");
{
  const mm = read("ModManager.java");
  const app = fs.readFileSync(ROOT + "/renderer/app.js", "utf8");

  /* La liste a grandi apres une revue mod par mod, puis elle a MAIGRI — ce
     que la phrase d'alors annoncait : « il faudra retirer un identifiant
     d'ici le jour ou le mod fonctionnera vraiment ». Ce jour est le 03/10,
     pour screenshot.

     Et il n'aurait jamais du y figurer pour la 1.21 : ScreenshotMixin y
     etait declare et actif, CaptureEverGreen portait copier / ouvrir /
     supprimer, les commandes client etaient enregistrees. Mais la premiere
     ligne du mixin est `if (!isModEnabled("screenshot")) return;` — et
     isModEnabled rend FAUX pour tout ce que cette liste contient. La
     fonction entiere etait eteinte par la liste censee decrire ce qui
     n'existe pas. La 1.8.9, elle, ne l'avait reellement pas ; elle l'a
     depuis, par une ligne de chat interceptee avant l'envoi.

     « hitdelay » a QUITTE cette liste, sans revenir pour autant a
     l'activation : il n'est pas sans effet, il est absent de l'arbre 1.8.9,
     la 1.8.9 n'ayant aucun delai d'attaque a montrer. Melanger les deux
     raisons faisait griser en 1.21 un mod qui y fonctionne. Voir
     core/ModsParVersion.js : `absents` d'un cote, `SANS_EFFET` de l'autre. */
  /* « hitcolor » a quitte cette liste a son tour, le 08/10 : il etait vide
     de bout en bout alors que son entree au catalogue promet « Couleur des
     degats ». Il decide desormais de la teinte du voile, que DamageTintMod
     peint et lit.

     Ces deux assertions ne FIGENT plus la liste.
     *
     * Elles comparaient le coeur et le Java a un litteral ecrit ici, si bien
     * qu'un mod qui graduait faisait rougir le test par sa seule existence —
     * et la correction consistait a recopier la nouvelle liste, ce qui ne
     * verifie rien. Ce qui compte est que les DEUX COTES s'accordent : un mod
     * grise dans le launcher mais activable en jeu laisserait croire que le
     * jeu sait faire ce que le launcher refuse, et l'inverse eteindrait une
     * fonction complete sans un mot — c'est arrive a « screenshot ». */
  const MPV = require(ROOT + "/core/ModsParVersion");

  ok(Array.isArray(MPV.SANS_EFFET) && MPV.SANS_EFFET.length > 0,
     "le coeur declare les mods inertes : " + MPV.SANS_EFFET.join(", "));
  ok(MPV.pourVersion("1.8.9").absents.includes("hitdelay")
     && !MPV.SANS_EFFET.includes("hitdelay"),
     "hitdelay est declare ABSENT de la 1.8.9, et non sans effet");
  ok(MPV.pourVersion("1.21.11").mods.includes("hitdelay"),
     "et il est bien present en 1.21.11, ou il fonctionne");

  /* Les deux cotes doivent s'accorder : un mod grise dans le launcher mais
     activable en jeu laisserait croire que le jeu sait faire ce que le
     launcher refuse. */
  const indispoM = mm.match(/INDISPONIBLES\s*=[\s\S]*?asList\(([\s\S]*?)\)\)\)/);
  ok(indispoM !== null, "liste INDISPONIBLES trouvee cote mod");
  if (indispoM) {
    const ids = [...indispoM[1].matchAll(/"([a-z]+)"/g)].map((x) => x[1]).sort();
    const coeur = MPV.SANS_EFFET.slice().sort();
    ok(JSON.stringify(ids) === JSON.stringify(coeur),
       "et le jeu refuse exactement les memes : [" + ids.join(", ")
         + "] === [" + coeur.join(", ") + "]");
  }

  /* Un mod sans effet ne doit jamais se declarer actif, meme si un
     config.json d'une version anterieure le porte a true. */
  ok(/INDISPONIBLES\.contains\(modId\)\)\s*return false;/.test(mm),
     "isModEnabled repond faux pour un mod sans effet");

  /* Le scoreboard, lui, a ete REPARE plutot que declare indisponible.
   *
   * Ce bloc exigeait qu'il LISE le tableau du serveur. C'etait juste tant
   * qu'il le redessinait lui-meme, et ca a cesse de l'etre : en redessinant,
   * on perdait les couleurs du serveur, ses icones, le fond et l'alignement.
   * Il ne lit donc plus rien — vanilla dessine, un mixin translate.
   *
   * Ce qui compte ici reste le meme : ce mod n'est pas une etiquette figee.
   * Le detail du deplacement est verifie par
   * tests/hud-un-seul-dessin.test.js, on ne le redit pas. */
  const sb = stripComments(read("mods/ScoreboardMod.java"));
  ok(!/drawString\(context, "Scoreboard"\)/.test(sb),
     "ScoreboardMod n'affiche plus l'etiquette figee « Scoreboard »");
  ok(/static int\[\] ecart\(\)/.test(sb),
     "et porte une position que le jeu applique a son propre tableau");

  // Le motif documente doit etre la 1.9, pas juste "pas encore porte" —
  // pour ne pas laisser croire qu'un futur portage le debloquera.
  ok(/1\.9/.test(mm), "ModManager explique l'absence par la 1.9, pas par un manque de temps");
}

console.log("\n=== bossbar : version reduite, sans nouveau nom de classe devine ===");
{
  const src = stripComments(read("mods/BossBarMod.java"));

  /* Le point central de ce portage : il n'introduit AUCUN nom de classe
     Minecraft que les mods deja en service n'utilisent pas. Une structure
     de barre de boss 1.8.9 devinee ferait echouer la compilation du jar
     entier — donc des quarante-deux autres mods qui, eux, marchent. */
  ok(!/BossBarHud|ClientBossBar|BossStatus|BossBars/.test(src),
     "ne reference aucune structure de barre de boss (nom non verifiable ici)");
  ok(!/@Mixin|@Accessor/.test(src), "aucun mixin ni accesseur");

  // La reflexion serait pire qu'une erreur de compilation : Fabric remappe
  // les references de classes a l'execution, jamais les chaines. Un
  // Class.forName() sur un nom Yarn marcherait en dev et echouerait sur le
  // jar remappe — un echec silencieux, en production seulement.
  ok(!/Class\.forName|getDeclaredField|getDeclaredMethod/.test(src),
     "aucune reflexion (les chaines ne sont pas remappees par Fabric)");

  /* Il lit l'entite, exactement comme CosmeticKillEffectMod/NametagMod.
     getLoadedEntities() et non getEntities() : c'est le nom reel en 1.8.9,
     etabli par le premier vrai build (ItemPhysicsMod l'utilisait deja). */
  ok(/getLoadedEntities\(\)/.test(src) && /getMaxHealth\(\)/.test(src) && /getHealth\(\)/.test(src),
     "lit l'entite via getLoadedEntities/getHealth/getMaxHealth, deja prouves ailleurs");

  // Le travail par image doit rester borne : la liste peut etre longue.
  ok(/MAX_SCANNED/.test(src), "parcours borne par image");

  ok(/reg\("bossbar"/.test(read("ModManager.java")), "bossbar est enregistre");
}

console.log("\n=== Enregistrement : chaque mod porte l'est bien dans ModManager ===");
{
  const mm = read("ModManager.java");
  const app = fs.readFileSync(ROOT + "/renderer/app.js", "utf8");

  const ported = [
    "tooltip", "chat", "tabbadge", "nametag",
    "cosmeticcape", "cosmeticfx", "cosmeticcrosshair", "cosmetickill",
    "autotext",
  ];

  const MPV2 = require(ROOT + "/core/ModsParVersion");
  for (const id of ported) {
    ok(new RegExp(`reg\\("${id}"`).test(mm), `${id} enregistre dans ModManager`);
    ok(!MPV2.SANS_EFFET.includes(id) && !MPV2.pourVersion("1.8.9").absents.includes(id),
       `${id} est bien propose en 1.8.9`);
  }
}

console.log("\n=== EverGreenPresence : demarree depuis le point d'entree ===");
{
  const entry = read("EverGreenModsEntrypoint.java");
  ok(/EverGreenPresence\.start\(/.test(entry),
     "EverGreenPresence.start() est appele au demarrage du client");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
