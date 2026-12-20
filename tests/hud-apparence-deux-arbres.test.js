"use strict";

/* L'apparence du HUD, sur LES DEUX ARBRES.
 *
 * ========================================================================
 * Pourquoi ce fichier, alors que tests/hud-style.test.js existe deja
 * ========================================================================
 *
 * Parce que hud-style.test.js lit UN seul arbre. Sa ligne 30 dit :
 *
 *     const SRC = ROOT + "/mods-source/src/main/java/fr/evergreen/mods";
 *
 * Il verifie donc l'apparence de la 1.8.9, et rien de la 1.21. Ce n'est pas
 * une negligence : quand il a ete ecrit, l'arbre 1.21 n'existait pas encore.
 * Mais il a continue de passer au vert pendant que cinq mods de la 1.21
 * dessinaient leur texte SANS AUCUN FOND :
 *
 *     BossBarMod, ItemPhysicsMod, NametagMod, PotionEffectsMod, TabEditorMod
 *
 * Leurs jumeaux 1.8.9 avaient tous recu la correction — fond commun,
 * libelle et valeur separes, interligne partage. Les cinq de la 1.21 sont
 * restes au `drawText` nu et a l'interligne « 13 » code en dur.
 *
 * ------------------------------------------------------------------------
 * Pourquoi personne ne l'a vu
 * ------------------------------------------------------------------------
 *
 * L'arbre 1.21 n'etait construit NULLE PART. Son gradle-wrapper.jar n'avait
 * jamais ete commite — un .gitignore imbrique l'ecartait — et aucune tache
 * de CI ne le compilait. Un arbre que personne ne construit et qu'aucun
 * test ne lit derive en silence, et c'est exactement ce qu'il a fait.
 *
 * Le defaut etait donc double : le code, et le garde-fou qui ne regardait
 * pas de ce cote. Corriger le premier sans le second garantit seulement que
 * la meme derive recommencera.
 *
 * ========================================================================
 * Ce que ce fichier garde
 * ========================================================================
 *
 *   1. Tout mod qui dessine du TEXTE passe par l'apparence commune. Un
 *      texte nu disparait sur la neige, le desert et le ciel, et vingt
 *      mods actifs donnent vingt lignes flottantes sans rapport entre
 *      elles.
 *
 *   2. Toute couleur de texte passe par Draw.opaque(). Toute la chaine de
 *      couleurs du HUD est ecrite SANS canal alpha — et pas par accident :
 *      HudMod part de 0xE9F0EB, les mods posent « Draw.LICHEN & 0xFFFFFF »
 *      en le retirant explicitement, et ModManager borne la couleur choisie
 *      par le joueur a 0xFFFFFF. Une telle valeur vaut « alpha = 0 ».
 *
 *      En 1.8.9 cela passe : le FontRenderer de cette version porte
 *      « if ((color & 0xFC000000) == 0) color |= 0xFF000000; » et rattrape
 *      le defaut tout seul. C'est pour cela que personne ne l'a jamais vu.
 *      Rien ne garantit ce rattrapage sur les versions recentes, et l'arbre
 *      1.21 n'a JAMAIS ete execute par qui que ce soit.
 *
 *   3. Les deux arbres, et le fichier le verifie : si l'un disparait ou
 *      change de nom, ce test le dit au lieu de passer a vide — c'est la
 *      panne qu'il existe pour empecher.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { codeSeul } = require("./helpers/code-seul");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/** Le corps d'une methode, par comptage d'accolades : l'indentation varie
    d'un mod a l'autre (tabulations pour la moitie du depot) et un motif
    ancre sur des espaces n'examinerait qu'une partie des fichiers. */
const corpsDe = (src, entete) => {
  const i = src.search(entete);
  if (i < 0) return null;
  const o = src.indexOf("{", i);
  if (o < 0) return null;
  let p = 1, j = o + 1;
  while (j < src.length && p > 0) {
    if (src[j] === "{") p++;
    else if (src[j] === "}") p--;
    j++;
  }
  return src.slice(o + 1, j - 1);
};

/* `mondeApis` : les appels qui PARCOURENT le monde, et dont le nom change
   d'une version a l'autre. C'est la raison pour laquelle la regle
   « render() dessine, tick() calcule » ne pouvait pas etre simplement
   recopiee : le controle de tests/hud-style.test.js cherche
   « playerEntities » et « getLoadedEntities », qui sont les noms de la
   1.8.9. Applique tel quel a la 1.21, il ne trouve rien et passe au vert
   sur du code fautif. */
const ARBRES = [
  { nom: "1.8.9",   dir: "mods-source",
    mondeApis: "playerEntities|getLoadedEntities|getEntitiesWithinAABB" },
  { nom: "1.21.11", dir: "mods-source-1.21",
    mondeApis: "getPlayers\\(\\)|getEntitiesByClass|BossBars\\.get" },
];

/* Passe par l'apparence commune. drawString / drawPair / drawLines sont les
   helpers de HudMod qui appellent StyleHud ; StyleHud. couvre les appels
   directs (barre, pastille, ligne, paire). */
const STYLE = /drawString\(|drawPair\(|drawLines\(|StyleHud\./;

/* Dessine du texte SANS fond. drawText est le helper « texte nu » de
   HudMod, et un appel direct au moteur de texte contourne tout. */
const TEXTE_NU = /drawText\(|drawTextWithShadow\(|drawCenteredText/;

for (const arbre of ARBRES) {
  const base = path.join(ROOT, arbre.dir, "src/main/java/fr/evergreen/mods");

  /* Un arbre introuvable fait ECHOUER le test, il ne le fait pas sauter.
     C'est tout l'objet du fichier : un garde-fou qui se tait quand il ne
     trouve pas son sujet ne garde rien. */
  if (!fs.existsSync(base)) { ok(false, "arbre introuvable : " + arbre.dir); continue; }

  const modsDir = path.join(base, "mods");
  const fichiers = fs.readdirSync(modsDir).filter((f) => f.endsWith(".java"));

  console.log("\n=== " + arbre.nom + " : tout texte de HUD a un fond ===");

  /* Le nombre de mods est verifie : si la lecture du dossier rendait une
     liste vide ou tronquee, les boucles ci-dessous passeraient au vert sans
     rien examiner. C'est la panne silencieuse classique d'un test
     structurel. */
  ok(fichiers.length >= 40,
     fichiers.length + " mods lus dans " + arbre.dir + " (au moins 40 attendus)");

  const nus = [];
  let dessinent = 0;
  for (const f of fichiers) {
    const src = codeSeul(fs.readFileSync(path.join(modsDir, f), "utf8"));

    /* La regle porte sur le FICHIER ENTIER, pas sur le corps de render.
     *
     * Premiere version de ce test : « texte nu ET pas de style » dans le
     * corps de render. Elle a laisse passer sa propre mutation. TabEditorMod
     * remis au drawText gardait sa SECONDE ligne stylee pour la latence —
     * donc « style » restait vrai, et le mod echappait a la regle. Un mod
     * qui MELANGE une ligne avec fond et une ligne nue est precisement le
     * cas a attraper, et c'etait celui qui passait.
     *
     * Et le corps de render ne suffit pas non plus : un appel place dans
     * une methode auxiliaire que render appelle serait invisible.
     *
     * La regle est donc absolue : aucun mod n'appelle drawText, nulle part.
     * Elle est tenable parce que HudMod.drawText n'existe plus — ce qui
     * rend la faute impossible a compiler, et non seulement visible ici. */
    const nu = (src.match(/\bdrawText\s*\(/g) || []).length
             + (src.match(/textRenderer/g) || []).length;
    if (nu > 0) nus.push(f.replace(/\.java$/, "") + " (" + nu + ")");

    const corps = corpsDe(src, /public void render\s*\(/);
    if (corps === null || corps.trim() === "") continue;   // agit par mixin
    if (STYLE.test(corps) || TEXTE_NU.test(corps)) dessinent++;
  }

  ok(dessinent >= 25,
     dessinent + " mods dessinent du texte et sont donc examines");
  ok(nus.length === 0,
     nus.length === 0
       ? "aucun mod ne dessine de texte nu : tous passent par l'apparence commune"
       : "dessinent du texte NU, sans fond : " + nus.join(", "));

  console.log("\n=== " + arbre.nom + " : aucune couleur de texte a alpha nul ===");

  /* --- Draw.opaque existe et fait ce que son nom dit --- */
  const drawSrc = fs.readFileSync(path.join(base, "screen/Draw.java"), "utf8");
  const draw = codeSeul(drawSrc);
  const opaque = corpsDe(draw, /public static int opaque\s*\(/);

  ok(opaque !== null, "Draw.opaque existe");
  if (opaque !== null) {
    /* Le seuil de Mojang — alpha < 4 — et non « alpha == 0 » : une couleur
       a alpha 1 ou 2 ne se voit pas davantage. */
    ok(/0xFC000000/.test(opaque),
       "elle teste le canal alpha au seuil de Mojang (0xFC000000)");
    ok(/0xFF000000/.test(opaque),
       "et force l'opacite quand il est nul");
    /* Sans la condition, elle ecraserait un fondu volontaire. */
    ok(/\?|if\s*\(/.test(opaque),
       "elle ne touche QUE les couleurs a alpha nul — un fondu reel passe intact");
  }

  /* --- tout dessin de texte y passe --- */
  const PORTEES = [
    ["screen/Draw.java", draw],
    ["StyleHud.java", codeSeul(fs.readFileSync(path.join(base, "StyleHud.java"), "utf8"))],
  ];
  for (const [nom, code] of PORTEES) {
    /* StyleHud passe desormais par Draw.text / Draw.textNoShadow (police lisse), eux-memes gardes par opaque(). */
    if (nom === "StyleHud.java") {
      ok(/Draw\.text\(ctx,[^;]*opaque\(/.test(code) && /Draw\.textNoShadow\(ctx,[^;]*opaque\(/.test(code),
         nom + " : le texte passe par Draw.text avec opaque()");
      continue;
    }
    const appels = code.match(/drawText\s*\([^;]*textRenderer[^;]*;/g) || [];
    ok(appels.length > 0, nom + " : " + appels.length + " dessin(s) de texte trouve(s)");
    const sansGarde = appels.filter((a) => !/opaque\s*\(/.test(a));
    ok(sansGarde.length === 0,
       sansGarde.length === 0
         ? nom + " : tous passent par opaque()"
         : nom + " : " + sansGarde.length + " dessin(s) de texte sans opaque()");
  }

  console.log("\n=== " + arbre.nom + " : render() dessine, tick() calcule ===");

  /* La regle, et pourquoi elle compte dans CE projet plus qu'ailleurs.
   *
   * render() tourne au rythme de l'AFFICHAGE — cent fois par seconde,
   * parfois plus — et tick() a vingt, le rythme du jeu. Un mod qui collecte,
   * trie ou parcourt le monde dans render() refait donc quatre a cinq fois
   * le meme travail entre deux changements possibles du resultat.
   *
   * Le cout ne se voit nulle part dans le code. Il se voit dans le compteur
   * d'images, qui est le mod phare de ce client : on lui faisait afficher un
   * chiffre que les autres mods faisaient baisser.
   *
   * tests/hud-style.test.js portait deja cette regle — pour la 1.8.9
   * seulement, et avec les noms d'API de cette version. Quatre mods de la
   * 1.21 la violaient sans que rien ne le dise : NametagMod parcourait tous
   * les joueurs du monde, allouait une liste et la triait A CHAQUE IMAGE.
   *
   * CE QUE LA REGLE VISE : collecter, trier, parcourir. Pas « toucher a une
   * collection ». La premiere version de ce controle nommait aussi
   * getStatusEffects, et accusait PotionHudMod — qui se contente d'en lire
   * la TAILLE : ni copie, ni tri, ni parcours, et son jumeau 1.8.9 fait
   * exactement la meme chose. Le vrai cout de ce genre de collecte est deja
   * attrape par « new ArrayList » et « .sort( » ; nommer l'API en plus
   * n'ajoutait qu'un faux positif — et un faux positif pousse a « corriger »
   * du code juste, ce qui est pire que de ne rien verifier. */
  const lourd = new RegExp(
    "\\bnew (ArrayList|HashMap|HashSet|LinkedList)|\\.sort\\(|Collections\\.sort|"
    + arbre.mondeApis);

  const coupables = [];
  const deplaces = [];
  for (const f of fichiers) {
    const src = fs.readFileSync(path.join(modsDir, f), "utf8");
    const corps = corpsDe(codeSeul(src), /public void render\s*\(/);
    if (corps === null) continue;
    if (lourd.test(corps)) coupables.push(f.replace(/\.java$/, ""));

    /* Un mod qui PUBLIE un resultat prepare doit avoir un tick() qui le
       remplit. Sans ce second controle, supprimer purement et simplement la
       collecte satisferait le premier — le travail aurait disparu, pas
       bouge. On ne reconnait ces mods ni par une liste ecrite a cote, qui
       deriverait au premier mod ajoute, ni par le nom : un champ lu dans
       render() et jamais ecrit ailleurs suffit a les designer. */
    if (/\b(prets|totalPret|typesPrets|soonestPret|vieBoss|vieMaxBoss)\b/.test(corps)) {
      const tick = corpsDe(codeSeul(src), /public void tick\(\)\s*\{/);
      deplaces.push([f.replace(/\.java$/, ""), tick]);
    }
  }

  ok(coupables.length === 0,
     coupables.length === 0
       ? "aucun render() ne collecte, ne trie ni ne parcourt le monde"
       : "collectent ou trient dans render() : " + coupables.join(", "));

  ok(deplaces.length >= 3,
     deplaces.length + " mods lisent un resultat prepare par tick()");

  for (const [nom, tick] of deplaces) {
    ok(tick !== null && tick.trim().length > 40,
       nom + " : son tick() fait le travail, il n'est pas vide");
  }

  /* --- HudMod n'offre plus de voie vers du texte nu --- */
  const hud = codeSeul(fs.readFileSync(path.join(base, "HudMod.java"), "utf8"));

  /* L'assertion est une ABSENCE, et c'est voulu.
   *
   * HudMod.drawText dessinait du texte sans fond, sans garde sur l'alpha et
   * avec une ombre forcee. Une fois les cinq mods de la 1.21 corriges, il
   * n'avait plus un seul appelant dans aucun des deux arbres : un helper
   * mort sur la classe de base, dont le seul effet possible etait que le
   * prochain mod ecrit reproduise le defaut sans le savoir.
   *
   * Le supprimer vaut mieux que l'interdire par test : la faute ne compile
   * plus, au lieu d'etre seulement signalee apres coup. */
  ok(!/protected\s+void\s+drawText\s*\(/.test(hud),
     "HudMod n'offre plus de drawText : un texte nu ne compile plus par cette voie");

  ok(/protected void drawString\s*\(/.test(hud)
     && /protected void drawPair\s*\(/.test(hud),
     "les voies avec fond restent offertes (drawString, drawPair)");

  /* La voie legitime pour du texte SANS fond — un mod qui compose sa propre
     boite, comme Keystrokes ou l'inventaire. Elle porte le garde sur
     l'alpha, ce que drawText ne faisait pas. */
  const style = codeSeul(fs.readFileSync(path.join(base, "StyleHud.java"), "utf8"));
  ok(/public static void texte\s*\(/.test(style),
     "et StyleHud.texte reste la voie unique pour du texte sans fond");
}

console.log(fails === 0 ? "\nTous les tests passent" : `\n${fails} test(s) en echec`);
process.exit(fails === 0 ? 0 : 1);
