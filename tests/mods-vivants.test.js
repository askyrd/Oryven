"use strict";

/* Chaque mod fait-il REELLEMENT quelque chose, sur chaque version ?
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier attrape, et que rien d'autre ne pouvait voir
 * ------------------------------------------------------------------------
 *
 * Le depot savait deja nommer trois mods inertes — hitcolor, replay,
 * screenshot — dans une liste ecrite a la main, INDISPONIBLES. Une liste
 * ecrite a la main ne decouvre rien : elle enregistre ce qu'on a deja
 * trouve, et reste muette sur le suivant.
 *
 * Le suivant existait. `ScoreboardMod`, cote 1.21, etait ceci :
 *
 *     public void render(DrawContext context, RenderTickCounter t) {
 *         drawString(context, "Scoreboard");
 *     }
 *
 * Le mot « Scoreboard » ecrit sur le HUD. Le catalogue le decrivait
 * « Tableau de scores », il etait cochable, il n'etait dans aucune liste
 * d'indisponibles — et l'arbre 1.8.9 lisait le vrai tableau du serveur
 * depuis toujours. Un mod qui affiche son propre nom est PIRE qu'un mod
 * inerte : celui qui ne fait rien se remarque, celui-la a l'air de marcher.
 *
 * ------------------------------------------------------------------------
 * Comment on le detecte sans liste
 * ------------------------------------------------------------------------
 *
 * Deux formes de vide, et une seule exemption.
 *
 *   EBAUCHE  le rendu se resume a ecrire une chaine LITTERALE — aucune
 *            valeur calculee, aucun etat du jeu consulte.
 *
 *   MUET     render() et tick() sont vides tous les deux.
 *
 * Un mod muet est parfaitement legitime quand son effet passe par ailleurs :
 * ChatMod est une coquille, et c'est ChatHudMixin qui appelle sa methode
 * `decorate`. On cherche donc, dans le RESTE de l'arbre, un appel a une
 * methode statique de la classe, ou une mention de son identifiant. Le
 * `Cls::new` de l'enregistrement ne compte pas : il existe pour tous et ne
 * prouverait rien.
 *
 * Reste l'exemption honnete : un mod declare INDISPONIBLE. Celui-la a le
 * droit d'etre vide, puisque ni le launcher ni l'ecran en jeu ne le
 * proposent.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const ARBRES = {
  "1.8.9": ROOT + "/mods-source/src/main/java/fr/evergreen/mods",
  "1.21.11": ROOT + "/mods-source-1.21/src/main/java/fr/evergreen/mods",
};

function fichiers(d, acc = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) fichiers(p, acc);
    else if (e.name.endsWith(".java")) acc.push(p);
  }
  return acc;
}

/* Le corps d'une methode, delimite par ses accolades. Une fenetre de taille
   fixe finirait par mentir des que le fichier change de longueur. */
function corps(src, re) {
  const i = src.search(re);
  if (i < 0) return null;
  let p = src.indexOf("{", i);
  if (p < 0) return null;
  let n = 0, j = p;
  do {
    if (src[j] === "{") n++;
    else if (src[j] === "}") n--;
    j++;
  } while (n > 0 && j < src.length);
  return src.slice(p + 1, j - 1);
}

const nu = (s) => (s || "")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\/\/.*$/gm, "")
  .trim();

const SANS_EFFET = new Set(require(ROOT + "/core/ModsParVersion").SANS_EFFET);

for (const [version, dir] of Object.entries(ARBRES)) {
  console.log("\n=== " + version + " : aucun mod ne fait semblant ===");

  const liste = fichiers(dir);
  const tout = liste.map((f) => fs.readFileSync(f, "utf8")).join("\n");

  const ebauches = [];
  const muets = [];
  let examines = 0;

  for (const f of liste) {
    const src = fs.readFileSync(f, "utf8");
    const g = /getModId\(\)\s*\{\s*return\s+"([^"]+)"/.exec(src);
    if (!g) continue;

    const id = g[1];
    const cls = path.basename(f, ".java");
    examines++;

    if (SANS_EFFET.has(id)) continue;   // declare inerte, et le launcher le dit

    const r = nu(corps(src, /public void render\s*\(/));
    const t = nu(corps(src, /public void tick\s*\(/));

    /* Une seule instruction, et c'est un litteral qu'on ecrit a l'ecran. */
    const plat = (r || "").replace(/\s+/g, " ").trim();
    if (/^draw(String|Text)\(\s*(context|ctx)\s*,\s*"[^"]*"\s*\);$/.test(plat)) {
      ebauches.push(id + " (" + cls + ") — rend « " + plat + " »");
      continue;
    }

    if ((r === "" || r === null) && (t === "" || t === null)) {
      /* Un effet qui passe par ailleurs : un mixin, un evenement Fabric, un
         ecran. On cherche un appel a la classe — jamais `::new`, qui est
         l'enregistrement — ou une mention de l'identifiant. */
      const autres = tout.split(src).join("");
      const appels = [...autres.matchAll(
        new RegExp(cls.replace(/[^A-Za-z0-9]/g, "") + "(?:::|\\.)([A-Za-z_][A-Za-z0-9_]*)", "g"))]
        .map((m) => m[1]).filter((n) => n !== "new");

      /* On retire la DECLARATION d'INDISPONIBLES, et rien d'autre.
       *
       * Ce qu'il fallait exclure : un mod cite dans cette liste y est nomme
       * parce qu'il ne fait RIEN — l'y trouver ne prouve donc aucun crochet.
       *
       * Le decoupage d'avant faisait bien plus que cela. « INDISPONIBLES »
       * apparait quatre fois dans ModManager — la declaration et trois
       * usages — donc split() rendait cinq morceaux, dont seuls les deux
       * premiers etaient relus. Les trois autres, soit la majeure partie du
       * corpus, etaient jetes. Qu'un mod passe ou non dependait de l'endroit
       * ou le mot tombait : retirer « screenshot » de la liste a suffi a
       * faire basculer EtiquetteSoiMod du cote des muets, alors que
       * EtiquetteSoiMixin l'appelle par son identifiant depuis toujours. */
      const sansListe = autres
        .replace(/INDISPONIBLES\s*=[\s\S]*?;/, "INDISPONIBLES = ;")
        /* L'ENREGISTREMENT ne prouve rien non plus. `reg("hitcolor",
           HitColorMod::new)` nomme l'identifiant, mais c'est la ligne qui
           CREE le mod, pas une qui s'en sert. Sans cette seconde exclusion,
           tout mod enregistre paraissait avoir un crochet — et le controle
           rouge l'a montre : retirer hitcolor d'INDISPONIBLES, alors qu'il
           est vide de bout en bout, ne le faisait pas sortir. */
        .replace(/reg\("[a-z0-9_]+",/g, "reg(");
      const parId = new RegExp('"' + id + '"').test(sansListe);

      if (appels.length === 0 && !parId) {
        muets.push(id + " (" + cls + ")");
      }
    }
  }

  ok(examines > 40, examines + " mods examines dans cet arbre");

  for (const e of ebauches) console.log("      " + e);
  ok(ebauches.length === 0,
     ebauches.length
       ? ebauches.length + " mod(s) n'affichent que leur propre nom — pire qu'inertes, ils ont l'air de marcher"
       : "aucun mod ne se contente d'ecrire une chaine litterale");

  for (const m of muets) console.log("      " + m);
  ok(muets.length === 0,
     muets.length
       ? muets.length + " mod(s) vides sans aucun crochet ailleurs"
       : "tout mod vide a bien un effet ailleurs (mixin, evenement, ecran)");
}

console.log("\n=== Le tableau de scores arrive bien a l'ecran, des deux cotes ===");
{
  /* Le cas qui a motive ce fichier — et qui a depuis change de reponse.
   *
   * Ce bloc exigeait que ScoreboardMod LISE le tableau du serveur. C'etait
   * juste tant qu'il le redessinait lui-meme, et ca a cesse de l'etre : en
   * redessinant, on perdait les couleurs du serveur (`Text.getString()` rend
   * le texte nu), ses icones, le fond sombre et l'alignement a droite. Le
   * mod ne lit donc plus rien ; c'est le JEU qui dessine, et un mixin qui
   * deplace.
   *
   * Ce qui compte ici n'est plus « lit-il le tableau » mais « quelque chose
   * le porte-t-il jusqu'a l'ecran ». Le detail du deplacement est verifie
   * par tests/hud-un-seul-dessin.test.js ; on ne le redit pas ici.
   *
   * Commentaires RETIRES avant d'affirmer quoi que ce soit : ces fichiers
   * citent les versions precedentes pour expliquer ce qui a ete corrige, et
   * un test qui lit la prose finit toujours par juger la prose. */
  for (const [version, arbre] of Object.entries({
    "1.8.9": "/mods-source",
    "1.21.11": "/mods-source-1.21",
  })) {
    const src = nu(fs.readFileSync(
      ROOT + arbre + "/src/main/java/fr/evergreen/mods/mods/ScoreboardMod.java", "utf8"));

    ok(!/drawString\(context, "Scoreboard"\)/.test(src),
       version + " : il n'ecrit plus son propre nom");
    ok(/static int\[\] ecart\(\)/.test(src),
       version + " : il porte la position, en ecart");

    /* Qu'un mixin s'en serve reellement est verifie par
       tests/hud-un-seul-dessin.test.js, qui controle en plus la forme du
       deplacement — empiler, translater, depiler, ne pas annuler. Le
       repeter ici ferait deux gardes du meme invariant, ecrites
       differemment : celle qu'on oublierait de mettre a jour serait celle
       qui continuerait de passer.

       Le controle generique de ce fichier — « tout mod vide a bien un effet
       ailleurs » — couvre deja ScoreboardMod par TableauScoresMixin. */
  }
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
