"use strict";

/* Le quatrieme pont : un fichier qu'un seul cote ecrit et que quatre cotes
 * lisent.
 *
 * ========================================================================
 * Pourquoi ce fichier existe
 * ========================================================================
 *
 * Les trois passes precedentes ont pose la meme question a trois endroits :
 * un champ lu que personne n'ecrit, dans un fichier (46e), de part et
 * d'autre du pont Electron (48e), puis de part et d'autre du pont Java /
 * JavaScript (49e). Il restait un quatrieme pont, et c'est le plus large de
 * tous parce qu'il n'est pas un appel : c'est un FICHIER.
 *
 *     main.js  --ecrit-->  config.json  --lu par-->  main.js
 *                                                    les modules du launcher
 *                                                    l'interface (via publicCfg)
 *                                                    mods-source      (1.8.9)
 *                                                    mods-source-1.21
 *
 * Le code le dit lui-meme, a quatre endroits : « le launcher reste seul
 * ecrivain de config.json », « config.json est le seul canal qui existe
 * entre eux ». Un canal unique est une bonne chose ; un canal unique que
 * personne ne mesure aux deux bouts est un endroit ou une clef peut vivre
 * des mois sans lecteur.
 *
 * ========================================================================
 * Les trois defauts trouves a la naissance de ce garde
 * ========================================================================
 *
 * 1. `bgMode` traversait tout le pont sans consommateur. Elle figurait dans
 *    ALLOWED_KEYS — donc le renderer pouvait l'ecrire —, `publicCfg` la
 *    renvoyait a l'interface avec « photo » par defaut, et RIEN, dans tout
 *    le depot, ne la lisait : ni main.js, ni les modules, ni l'interface, ni
 *    aucun des deux arbres de mods. Un seul fond existe (#bgChamp) ; il n'y
 *    avait pas de second mode. Une fixture de test la portait, ce qui lui
 *    donnait l'apparence d'un reglage reel.
 *
 * 2. `clientVersion` etait ecrite pour les DEUX arbres et lue par UN seul.
 *    La 1.8.9 en tire la marque annoncee aux serveurs — « EverGreen Client
 *    1.24.0 » plutot que « fabric ». L'arbre 1.21 n'avait ni la lecture, ni
 *    MarqueEverGreen, ni ClientBrandMixin : un joueur en 1.21 s'annoncait
 *    « fabric ». Deux clients du meme launcher, deux identites aux yeux du
 *    meme serveur, et la clef presente dans le fichier comme une preuve que
 *    la chaine etait complete.
 *
 * 3. `assets/background_1080p.jpg` etait produite a chaque build par
 *    tools/prepare-background.py, livree dans l'application, et reclamee par
 *    personne : la feuille de style ne nommait que le 4K. Deux megaoctets
 *    sans lecteur. Meme forme exactement — quelque chose est prepare d'un
 *    cote, personne ne le prend de l'autre, et les deux moities fonctionnent
 *    separement, donc rien ne le signale.
 *
 * ========================================================================
 * Les deux pieges de ce controle, et comment il les evite
 * ========================================================================
 *
 * UN RELAIS N'EST PAS UN LECTEUR. La premiere version de ce releve comptait
 *
 *     bgMode: cfg.bgMode || "photo",        // dans publicCfg
 *
 * comme une lecture de `bgMode` par main.js, et concluait « aucune clef sans
 * lecteur ». Faux, et faux dans le sens le plus dangereux : un vert. publicCfg
 * ne consomme rien, il recopie vers l'interface ; une clef n'a de lecteur que
 * si quelqu'un, EN AVAL, en fait quelque chose. Les trois tranches de
 * plomberie — le litteral ALLOWED_KEYS, le corps de publicCfg, le corps de
 * cfg-set — sont donc retirees du corpus. Et comme un decoupage qui echoue
 * rendrait tout « consomme » en silence, leur reperage est verifie.
 *
 * UNE CLEF PEUT SE CONSOMMER PAR UN AUTRE CANAL. `winSize` ne se lit nulle
 * part comme `cfg.winSize` hors de la plomberie : l'ecran Options la passe a
 * `eg.winSize(...)`, un canal IPC distinct, et main.js la recoit comme
 * ARGUMENT. Un controle qui n'aurait cherche que `cfg.<clef>` l'aurait
 * accusee a tort. D'ou la regle, volontairement large : une clef est
 * consommee si son NOM parait quelque part dans le code de production hors
 * plomberie. C'est conservateur — une clef pourrait etre nommee sans etre
 * employee — et c'est voulu : ce garde s'abstient plutot que d'accuser, comme
 * tests/reglages-sans-lecteur.test.js. `bgMode` echouait sans aucune
 * ambiguite, avec zero mention dans tout le depot.
 *
 * ========================================================================
 * Ce qu'il ne voit pas, et il faut le dire
 * ========================================================================
 *
 * Cote Java, il mesure un ACCES PAR NOM — `root.has("x")`, `root.get("x")`.
 * Un bloc de lecture conserve mais rendu inatteignable y passerait donc pour
 * une lecture. Ce n'est pas une regression qu'on produit en pratique — la
 * forme reelle, celle dans laquelle l'arbre 1.21 se trouvait, est le bloc
 * ABSENT, et celle-la est attrapee — mais la limite est reelle et vaut
 * mieux ecrite ici qu'un controle de flot bricole qui donnerait l'illusion
 * de la couvrir. La branche morte est le defaut d'un autre garde : c'est
 * celui que la 49e passe a retire d'AmisEverGreen.
 *
 * L'epreuve qui a revele cette limite etait elle-meme fausse : elle
 * remplacait la condition par `if (false)` en laissant le `root.get` deux
 * lignes plus bas. Un garde ne vaut que par des alterations qui ressemblent
 * a de vraies regressions.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

/* sansCommentaires, et non codeSeul : les clefs SONT des chaines
   litterales ("bgMode", "clientVersion"), et codeSeul() les vide. La prose,
   elle, doit disparaitre — un nom de clef cite dans un commentaire ne doit
   pas compter comme un consommateur. C'est la distinction documentee en tete
   de tests/helpers/code-seul.js, et la 49e passe a prouve ce lexeur sur du
   Java : 215 fichiers, 860 comparaisons, zero ecart. */
const { sansCommentaires } = require("./helpers/code-seul");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const nu = (p) => sansCommentaires(lire(p));

const MAIN = nu("main.js");

/* ------------------------------------------------------------------ */
/* Decoupage des trois tranches de plomberie                           */
/* ------------------------------------------------------------------ */

/** Corps a accolades equilibrees ouvert apres `marque`. Rend [debut, fin[. */
function corpsApres(src, marque) {
  const i = src.indexOf(marque);
  if (i < 0) return null;
  const d = src.indexOf("{", i);
  if (d < 0) return null;
  let prof = 0;
  for (let j = d; j < src.length; j++) {
    if (src[j] === "{") prof++;
    else if (src[j] === "}") { prof--; if (prof === 0) return [i, j + 1]; }
  }
  return null;
}

/** Le litteral `new Set([...])` qui suit `marque`. */
function litteralApres(src, marque) {
  const i = src.indexOf(marque);
  if (i < 0) return null;
  const d = src.indexOf("[", i);
  const f = src.indexOf("]", d);
  if (d < 0 || f < 0) return null;
  return [i, f + 1];
}

const T_BLANCHE = litteralApres(MAIN, "const ALLOWED_KEYS = new Set(");
const T_PUBLIC = corpsApres(MAIN, "function publicCfg()");
const T_SET = corpsApres(MAIN, 'ipcMain.handle("cfg-set"');

/* Avant toute autre chose : si l'une des trois tranches n'est pas trouvee,
   ce fichier ne peut RIEN affirmer. Un decoupage rate laisserait la
   plomberie dans le corpus, et chaque clef y parait — donc « tout est
   consomme », en vert, pour la seule raison que le decoupage a echoue. */
if (!T_BLANCHE || !T_PUBLIC || !T_SET) {
  console.log("\n  ECHEC  les tranches de plomberie de main.js sont introuvables");
  console.log("\n  ALLOWED_KEYS / publicCfg() / cfg-set ont change de forme.");
  console.log("  Ce garde ne peut rien conclure tant qu'il ne sait pas les");
  console.log("  retirer du corpus : sans elles, toute clef parait consommee.\n");
  console.log("\n1 test(s) en echec");
  process.exitCode = 1;
  return;
}

const corps = (t) => MAIN.slice(t[0], t[1]);

/* ------------------------------------------------------------------ */
/* Les deux cotes du pont                                             */
/* ------------------------------------------------------------------ */

const clefsDe = (src, re) => {
  const s = new Set();
  for (const m of src.matchAll(re)) s.add(m[1]);
  return s;
};

/** Ce que le renderer a le droit d'ecrire. */
const BLANCHE = clefsDe(corps(T_BLANCHE), /"([A-Za-z0-9_]+)"/g);

/** Ce que main.js pose lui-meme dans le fichier, hors liste blanche. */
const DIRECTES = new Set([
  ...clefsDe(MAIN, /\bcfg\.([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)/g),
  ...clefsDe(MAIN, /\bdelete\s+cfg\.([A-Za-z_][A-Za-z0-9_]*)/g),
]);

/** Tout ce qui peut se retrouver dans config.json. */
const ECRIVABLES = new Set([...BLANCHE, ...DIRECTES]);

/** Ce que publicCfg expose a l'interface (clefs de premier niveau). */
const EXPOSEES = (() => {
  const c = corps(T_PUBLIC);
  const s = new Set();
  let prof = 0;
  for (let k = 0; k < c.length; k++) {
    const ch = c[k];
    if (ch === "{" || ch === "(" || ch === "[") prof++;
    else if (ch === "}" || ch === ")" || ch === "]") prof--;
    else if (prof === 2) {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(c.slice(k));
      if (m && /[\s,{]/.test(c[k - 1] || "")) { s.add(m[1]); k += m[0].length - 1; }
    }
  }
  return s;
})();

/** Ce que chaque arbre de mods lit de la RACINE de config.json. */
const ARBRES = {
  "1.8.9": "mods-source/src/main/java/fr/evergreen/mods/ModManager.java",
  "1.21": "mods-source-1.21/src/main/java/fr/evergreen/mods/ModManager.java",
};
const LU_PAR = {};
for (const [nom, f] of Object.entries(ARBRES)) {
  LU_PAR[nom] = clefsDe(nu(f),
    /\broot\.(?:has|get|getAsJsonObject|getAsJsonArray)\("([^"]+)"\)/g);
}

/* Le corpus des consommateurs : tout le code de production, main.js prive de
   ses trois tranches de plomberie. */
const CORPUS = (() => {
  const t = [T_BLANCHE, T_PUBLIC, T_SET].sort((a, b) => a[0] - b[0]);
  let reste = "", pos = 0;
  for (const [d, f] of t) { reste += MAIN.slice(pos, d); pos = f; }
  reste += MAIN.slice(pos);

  const fichiers = ["preload.js", "launcher.js", "auth.js"]
    .concat(fs.readdirSync(path.join(ROOT, "core"))
              .filter((f) => f.endsWith(".js")).map((f) => "core/" + f))
    .concat(fs.readdirSync(path.join(ROOT, "api"))
              .filter((f) => f.endsWith(".js")).map((f) => "api/" + f))
    .concat(fs.readdirSync(path.join(ROOT, "renderer"))
              .filter((f) => f.endsWith(".js")).map((f) => "renderer/" + f));

  return { reste, texte: reste + "\n" + fichiers.map(nu).join("\n")
                          + "\n" + lire("renderer/index.html")
                          + "\n" + Object.values(ARBRES).map(nu).join("\n") };
})();

console.log("\n=== Les deux cotes du pont sont lus ===");
{
  /* Chaque compteur existe pour une raison : une tranche qui se vide rend
     toutes les assertions d'absence triviales, et un vert sur rien se lit
     exactement comme un vert sur tout. */
  ok(BLANCHE.size >= 20, BLANCHE.size + " clefs dans la liste blanche de cfg-set");
  ok(DIRECTES.size >= 20, DIRECTES.size + " clefs posees directement par main.js");
  ok(ECRIVABLES.size >= 25, ECRIVABLES.size + " clefs peuvent exister dans config.json");
  ok(EXPOSEES.size >= 20, EXPOSEES.size + " clefs exposees a l'interface par publicCfg");

  for (const [nom, lues] of Object.entries(LU_PAR)) {
    ok(lues.size >= 12, "l'arbre " + nom + " lit " + lues.size + " clefs de la racine");
  }

  /* La plomberie retiree doit peser quelque chose. Trois tranches reperees
     mais vides seraient le meme silence qu'un decoupage rate. */
  const retire = MAIN.length - CORPUS.reste.length;
  ok(retire > 3000, retire + " caracteres de plomberie retires du corpus de main.js");
  ok(CORPUS.reste.length > 50000,
     "et il reste " + CORPUS.reste.length + " caracteres de main.js a interroger");

  /* Preuve que le retrait a bien eu lieu : la liste blanche ne doit plus
     etre dans le corpus. Sans cela, chaque clef y paraitrait. */
  ok(!CORPUS.reste.includes("ALLOWED_KEYS = new Set"),
     "le litteral de la liste blanche n'est plus dans le corpus");
  ok(!CORPUS.reste.includes("function publicCfg()"),
     "le relais publicCfg n'est plus dans le corpus");
}

console.log("\n=== Toute clef ecrivable a un consommateur ===");
{
  /* LE controle de ce fichier. Une clef qui peut etre ecrite, validee,
     relue et renvoyee a l'interface sans que personne n'en fasse rien est
     une promesse que le launcher ne tient pas. */
  const orphelines = [...ECRIVABLES].sort().filter(
    (k) => !new RegExp("\\b" + k + "\\b").test(CORPUS.texte));

  for (const k of orphelines) {
    console.log("      sans consommateur : " + k);
  }
  ok(orphelines.length === 0,
     orphelines.length
       ? orphelines.length + " clef(s) ecrivable(s) que rien ne consomme"
       : "les " + ECRIVABLES.size + " clefs ecrivables ont toutes un consommateur");

  if (orphelines.length) {
    console.log("\n  Deux issues, et une seule est une correction :");
    console.log("  — la cabler, si le reglage doit exister ;");
    console.log("  — la RETIRER de ALLOWED_KEYS et de publicCfg, sinon.");
    console.log("  La laisser en place, c'est offrir un reglage qui ne fait rien.\n");
  }

  /* Et l'autre sens du meme defaut : exposer a l'interface une clef que
     rien ne peut ecrire. Elle vaudrait son defaut pour toujours. */
  const fantomes = [...EXPOSEES].sort().filter(
    (k) => !ECRIVABLES.has(k) && !/^(hasSecret|encryptionAvailable|ramPhysiqueGo)$/.test(k));
  ok(fantomes.length === 0,
     fantomes.length ? "exposees sans pouvoir etre ecrites : " + fantomes.join(", ")
                     : "et aucune clef exposee n'est impossible a ecrire");
}

console.log("\n=== Aucune clef lue en jeu n'est absente de ce que le launcher ecrit ===");
{
  /* La forme exacte de la 49e passe, sur ce pont-ci : un arbre qui lit une
     clef que le launcher n'ecrit jamais prend silencieusement son defaut.
     Aucune exception, aucun journal, aucun moyen de s'en apercevoir. */
  let total = 0;
  for (const [nom, lues] of Object.entries(LU_PAR)) {
    const absentes = [...lues].sort().filter((k) => !ECRIVABLES.has(k));
    for (const k of absentes) console.log("      " + nom + " lit « " + k + " », jamais ecrite");
    total += absentes.length;
    ok(absentes.length === 0,
       absentes.length ? nom + " lit " + absentes.length + " clef(s) que rien n'ecrit"
                       : "l'arbre " + nom + " ne lit que des clefs que le launcher ecrit");
  }
  ok(total === 0, total === 0 ? "soit zero clef fantome sur ce pont" : total + " au total");
}

console.log("\n=== Les deux arbres lisent le meme fichier de la meme facon ===");
{
  /* Il n'y a pas de liste d'exceptions ici, et c'est deliberе : config.json
     est UN fichier, ecrit par UN launcher, pour deux arbres qui offrent les
     memes fonctions. Une divergence legitime peut exister un jour — une
     fonction qu'une version de Minecraft ne porte pas — et celui qui la
     creera devra modifier ce test et ecrire sa raison ici. C'est exactement
     ce qu'on veut : la divergence de `clientVersion` a vecu parce que rien
     n'obligeait personne a l'ecrire quelque part. */
  const a = LU_PAR["1.8.9"], b = LU_PAR["1.21"];
  const seul189 = [...a].sort().filter((k) => !b.has(k));
  const seul121 = [...b].sort().filter((k) => !a.has(k));

  for (const k of seul189) console.log("      « " + k + " » : lue en 1.8.9, pas en 1.21");
  for (const k of seul121) console.log("      « " + k + " » : lue en 1.21, pas en 1.8.9");

  ok(seul189.length === 0 && seul121.length === 0,
     (seul189.length + seul121.length)
       ? "les deux arbres divergent sur " + (seul189.length + seul121.length) + " clef(s)"
       : "les deux arbres lisent les memes " + a.size + " clefs");

  if (seul189.length || seul121.length) {
    console.log("\n  Une clef ecrite pour les deux arbres et lue par un seul est");
    console.log("  invisible : l'arbre qui ne la lit pas ne produit aucune erreur,");
    console.log("  et sa presence dans le fichier passe pour une preuve que la");
    console.log("  chaine est complete. C'etait le cas de `clientVersion`.\n");
  }
}

console.log("\n=== Les trois defauts d'origine, nommes ===");
{
  /* Nommes un par un : les assertions de forme ci-dessus survivraient a un
     retour en arriere qui change la forme en meme temps que le fond. */

  /* 1. bgMode */
  ok(!BLANCHE.has("bgMode"), "« bgMode » n'est plus ecrivable");
  ok(!EXPOSEES.has("bgMode"), "ni exposee a l'interface");
  ok(!/bgMode/.test(nu("tests/run.js")),
     "et la fixture de tests/run.js ne la porte plus");

  /* 2. la marque en 1.21 */
  ok(LU_PAR["1.21"].has("clientVersion"), "l'arbre 1.21 lit « clientVersion »");
  const mm121 = nu(ARBRES["1.21"]);
  ok(/public static String versionLauncher\(\)/.test(mm121),
     "et l'expose par versionLauncher()");

  const marque121 = "mods-source-1.21/src/main/java/fr/evergreen/mods/MarqueEverGreen.java";
  const mixin121 = "mods-source-1.21/src/main/java/fr/evergreen/mods/mixin/ClientBrandMixin.java";
  ok(fs.existsSync(path.join(ROOT, marque121)), "MarqueEverGreen existe dans l'arbre 1.21");
  ok(fs.existsSync(path.join(ROOT, mixin121)), "ClientBrandMixin aussi");
  ok(/ModManager\.versionLauncher\(\)/.test(nu(marque121)),
     "la marque 1.21 prend la version du launcher, pas une chaine ecrite ici");

  /* La cible du mixin 1.21 n'est PAS celle de la 1.8.9 : depuis la 1.20.2 la
     marque part pendant la phase de configuration, depuis une autre classe.
     Recopier la cible de l'autre arbre produirait un mixin qui ne s'applique
     jamais — et `require = 0`, qui rend l'echec inoffensif, le rend aussi
     muet. Releve dans le jar mappe 1.21.11+build.6 :
     ClientLoginNetworkHandler.onSuccess, offset 137. */
  const src121 = nu(mixin121);
  ok(/ClientLoginNetworkHandler/.test(src121),
     "et vise ClientLoginNetworkHandler (phase de configuration), pas onGameJoin");
  ok(/method = "onSuccess"/.test(src121), "dans onSuccess");
  ok(/require = 0/.test(src121), "avec require = 0 : une cible manquee ne casse pas le jeu");
  ok(/onGameJoin/.test(nu("mods-source/src/main/java/fr/evergreen/mods/mixin/ClientBrandMixin.java")),
     "tandis que la 1.8.9 vise toujours onGameJoin, qui est sa bonne cible");

  const cfgMixins = JSON.parse(lire("mods-source-1.21/src/main/resources/evergreen.mixins.json"));
  ok((cfgMixins.client || []).includes("ClientBrandMixin"),
     "le mixin est declare dans evergreen.mixins.json — sans quoi il est livre et inerte");

  /* 3. le fond — et ce controle a change d'objet avec lui.
   *
   * Il exigeait que la feuille reclame assets/background_1080p.jpg en plus
   * du 4K, et dans le bon ordre : c'etait la correction de la passe 50, un
   * fichier livre que personne ne demandait.
   *
   * La bascule Oryven a retire la photographie : le fond est desormais
   * CALCULE — trois degrades et un aplat. Garder l'ancienne exigence aurait
   * reclame une image que plus rien ne doit charger, et l'aurait fait au nom
   * d'un defaut deja corrige. On garde donc la MEME question — « ce que le
   * fond demande, le depot le fournit-il ? » — avec la bonne reponse : il ne
   * demande plus rien.
   *
   * Les deux JPEG restent dans assets/ et ce controle ne s'en plaint pas :
   * revenir a une photo est une decision du proprietaire, pas un oubli. Ce
   * qu'on refuse, c'est qu'une image soit CHARGEE sans etre livree, ou
   * qu'une photo revienne en douce dans le champ.
   *
   * Et la decision est venue (direction « Mesa », 06/12/2026) : la photo
   * revient, mais sur la CARTE D'ACCUEIL, pas derriere toute l'interface. Le
   * champ reste calcule. La carte reclame les deux JPEG par image-set — la
   * 1080p en 1x, la 4K en 2x — ce qui rend sa question a la passe 50 : un
   * fichier livre doit etre demande, et dans le bon ordre. */
  const css = lire("renderer/style.css");

  const hero = css.slice(css.indexOf(".hero {"), css.indexOf("}", css.indexOf(".hero {")));
  ok(hero.length > 100, "le bloc .hero est bien localise");
  ok(/image-set\(\s*url\("\.\.\/assets\/background_1080p\.jpg"\)\s*1x,\s*url\("\.\.\/assets\/background\.jpg"\)\s*2x\s*\)/.test(hero),
     "la carte d'accueil demande la 1080p en 1x et la 4K en 2x");

  const champ = css.slice(css.indexOf("#bgChamp {"),
                          css.indexOf("}", css.indexOf("#bgChamp {")));
  ok(champ.length > 100, "le bloc #bgChamp est bien localise");

  ok(!/url\(/.test(champ),
     "le champ ne charge aucune image : il est calcule");
  ok(/radial-gradient/.test(champ) && /var\(--bg\)/.test(champ),
     "il est fait de degrades poses sur --bg");

  /* Toute image que la feuille reclame ENCORE doit exister sur le disque :
     c'est la question d'origine, posee sur l'etat d'aujourd'hui. */
  const reclamees = [...css.matchAll(/url\("\.\.\/(assets\/[^"]+)"\)/g)]
    .map((m) => m[1]);
  const manquantes = reclamees.filter((f) => !fs.existsSync(path.join(ROOT, f)));
  ok(manquantes.length === 0,
     reclamees.length === 0
       ? "la feuille ne reclame aucune image"
       : manquantes.length === 0
         ? reclamees.length + " image(s) reclamee(s), toutes presentes"
         : "reclamees mais absentes : " + manquantes.join(", "));
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
