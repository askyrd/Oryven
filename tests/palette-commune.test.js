"use strict";

/* Une seule palette, ecrite dans trois fichiers et deux langages.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe
 * ------------------------------------------------------------------------
 *
 * Les couleurs du client vivent dans renderer/style.css pour le launcher et
 * dans Draw.java pour chacun des deux arbres de mods. Rien ne lisait les
 * trois. L'en-tete du Java affirmait pourtant : « Identique a celle du
 * launcher : les deux surfaces doivent se lire comme un seul produit. »
 *
 * Elle ne l'etait pas. `LICHEN_D` valait 0xFF7A9670 en Java et #7EA372 en
 * CSS — meme nom, meme role, deux verts. Et cette teinte porte du TEXTE en
 * jeu (l'etat « en ligne » de l'ecran Amis), ou la mesure tranchait :
 * 5,04:1 contre 5,78:1 sur panneau.
 *
 * ------------------------------------------------------------------------
 * Le second defaut, que seule la mesure pouvait montrer
 * ------------------------------------------------------------------------
 *
 * VERT, AMBRE et ROUGE forment un trio de seuils : la teinte dit l'etat, et
 * les trois doivent se voir autant. Mesure sur la surface du HUD :
 *
 *     VERT   9,26:1      AMBRE  8,72:1      ROUGE  5,29:1
 *
 * L'etat qu'il faut remarquer le plus etait le moins visible des trois. Le
 * hasard n'y est pour rien : un rouge sature est intrinsequement sombre, le
 * canal rouge ne comptant que pour un cinquieme de la luminance. Personne
 * n'avait mesure, et rien ne pouvait le dire — d'ou ce fichier.
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

/* ------------------------------------------------------------------ */
/* Mesure                                                             */
/* ------------------------------------------------------------------ */

/** Luminance relative, formule WCAG. */
function luminance(hex) {
  const c = [0, 2, 4]
    .map((i) => parseInt(hex.substr(i, 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** Rapport de contraste entre deux couleurs. */
function contraste(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/* ------------------------------------------------------------------ */
/* Lecture des trois sources                                          */
/* ------------------------------------------------------------------ */

const css = lire("renderer/style.css");

/* Le bloc `:root` seulement : plus loin dans la feuille, des couleurs
   litterales servent des cas locaux et n'ont pas a figurer dans la palette. */
const racine = css.slice(css.indexOf(":root"), css.indexOf("}", css.indexOf(":root")));

const jetonsCss = new Map();
for (const m of racine.matchAll(/--([a-z0-9-]+)\s*:\s*#([0-9A-Fa-f]{6})\s*;/g)) {
  jetonsCss.set(m[1], m[2].toUpperCase());
}

const ARBRES = [
  { nom: "1.8.9", dir: "mods-source" },
  { nom: "1.21", dir: "mods-source-1.21" },
];

const jetonsJava = {};
for (const a of ARBRES) {
  const src = lire(a.dir + "/src/main/java/fr/evergreen/mods/screen/Draw.java");
  const m = new Map();
  /* [A-Z_0-9] et non [A-Z_] : un nom de constante peut porter un CHIFFRE.
     Aucun ne le faisait quand cette ligne a ete ecrite — la palette foret
     s'appelait BARK / NEEDLE / MOSS / LICHEN — et la bascule Oryven en a
     amene deux, BG2 et TEXT2. La garde ne les voyait pas, et les declarait
     ABSENTES de Draw.java (« = #? ») alors qu'elles y sont : elle ne lisait
     pas ce qu'elle croyait lire, et son echec accusait le Java. */
  for (const t of src.matchAll(
      /public static final int ([A-Z_0-9]+)\s*=\s*0x([0-9A-Fa-f]{2})([0-9A-Fa-f]{6})\s*;/g)) {
    m.set(t[1], { alpha: t[2].toUpperCase(), rgb: t[3].toUpperCase() });
  }
  jetonsJava[a.nom] = m;
}

console.log("");
console.log("=== Les trois sources sont bien lues ===");
{
  ok(jetonsCss.size >= 12, jetonsCss.size + " jetons dans :root");
  for (const a of ARBRES) {
    ok(jetonsJava[a.nom].size >= 12,
       a.nom + " : " + jetonsJava[a.nom].size + " constantes dans Draw");
  }
}

console.log("");
console.log("=== Les deux arbres de mods portent la MEME palette ===");
{
  /* Draw.java est « identique a un import pres » d'un arbre a l'autre, son
     en-tete le dit. Une couleur qui differerait ferait lire la 1.8.9 et la
     1.21 comme deux produits. */
  const a = jetonsJava["1.8.9"];
  const b = jetonsJava["1.21"];

  const seulement189 = [...a.keys()].filter((k) => !b.has(k));
  const seulement121 = [...b.keys()].filter((k) => !a.has(k));
  ok(seulement189.length === 0 && seulement121.length === 0,
     seulement189.length || seulement121.length
       ? "noms differents : 1.8.9 seul [" + seulement189.join(", ")
         + "], 1.21 seul [" + seulement121.join(", ") + "]"
       : "les deux arbres declarent les memes noms");

  const differentes = [...a.keys()]
    .filter((k) => b.has(k) && a.get(k).rgb !== b.get(k).rgb)
    .map((k) => k + " " + a.get(k).rgb + " vs " + b.get(k).rgb);
  ok(differentes.length === 0,
     differentes.length ? differentes.join(", ") : "et les memes valeurs");
}

console.log("");
console.log("=== Un nom partage veut dire une seule couleur ===");
{
  /* La correspondance entre les deux nomenclatures. Ecrite ici parce que les
     deux langages ne peuvent pas se lire l'un l'autre, et que c'est donc le
     SEUL endroit qui puisse les tenir.
     *
     * Les couleurs sans pendant ne figurent pas : CIEL et VIOLET n'existent
     * qu'en jeu, --surface2 / --line2 / --dim qu'au launcher, et ROUGE /
     * --danger sont deux roles distincts dont la difference est documentee
     * de part et d'autre.
     *
     * Les deux nomenclatures portent desormais le MEME nom, ce qui n'etait
     * pas le cas : « LICHEN » et « lichen » se ressemblaient sans qu'aucun
     * des deux fichiers ne dise que l'autre existait. Un nom commun est ce
     * qui rend cette table lisible — et la table reste necessaire, Java et
     * CSS ne sachant pas se lire l'un l'autre.
     *
     * Le croisement des suffixes — LICHEN etait le clair, LICHEN_D le sourd,
     * donc ACCENT_T et ACCENT respectivement — est explique dans Draw.java. */
  const PAIRES = [
    ["BG", "bg"],
    ["BG2", "bg2"],
    ["SURFACE", "surface"],
    ["LINE", "line"],
    ["ACCENT_T", "accent-t"],
    ["ACCENT", "accent"],
    ["CYAN", "cyan"],
    ["WARN", "warn"],
    ["GOLD", "gold"],
    ["TEXT", "text"],
    ["TEXT2", "text2"],
    ["MUTED", "muted"],
  ];

  for (const [java, jeton] of PAIRES) {
    const attendu = jetonsCss.get(jeton);
    ok(attendu !== undefined, "--" + jeton + " existe dans :root");
    if (attendu === undefined) continue;

    for (const a of ARBRES) {
      const v = jetonsJava[a.nom].get(java);
      ok(v !== undefined && v.rgb === attendu,
         a.nom + " " + java.padEnd(9) + " = #" + (v ? v.rgb : "?")
           + "  ===  --" + jeton + " #" + attendu);
    }
  }
}

console.log("");
console.log("=== Les couleurs du HUD sont toutes OPAQUES ===");
{
  /* En ARGB, un alpha oublie donne 0x00 : la couleur est alors parfaitement
     transparente et le dessin disparait, sans erreur et sans trace. */
  for (const a of ARBRES) {
    const transparentes = [...jetonsJava[a.nom].entries()]
      .filter(([, v]) => v.alpha !== "FF")
      .map(([k, v]) => k + " (alpha " + v.alpha + ")");
    ok(transparentes.length === 0,
       transparentes.length
         ? a.nom + " : " + transparentes.join(", ")
         : a.nom + " : toutes en 0xFF");
  }
}

console.log("");
console.log("=== Le trio des seuils est ACCORDE ===");
{
  /* Le point que seule la mesure peut tenir.
   *
   * La teinte dit l'etat ; la luminance ne doit donc RIEN dire. Si l'un des
   * trois se voit nettement moins que les autres, il porte une information
   * qu'on n'a pas voulu lui donner — et c'etait le cas de l'alarme, la seule
   * des trois qu'on ne peut pas se permettre de manquer. */
  const TOLERANCE = 1.35;            // ecart maximal accepte entre les trois

  for (const a of ARBRES) {
    /* Le fond des panneaux du HUD, LU dans Draw.java. Il etait ecrit ici en
       dur (0B0C11) : la bascule Mesa a change BG2, et ce test aurait continue
       de mesurer sur une surface que plus rien ne peint. */
    const fond = jetonsJava[a.nom].get("BG2");
    ok(fond !== undefined, a.nom + " : BG2 est declare, on mesure dessus");
    if (!fond) continue;
    const SURFACE = fond.rgb;
    const trio = ["VERT", "AMBRE", "ROUGE"].map((n) => {
      const v = jetonsJava[a.nom].get(n);
      return { n, rgb: v && v.rgb };
    });

    ok(trio.every((t) => t.rgb), a.nom + " : les trois seuils sont declares");
    if (!trio.every((t) => t.rgb)) continue;

    const mesures = trio.map((t) => ({ ...t, c: contraste(t.rgb, SURFACE) }));
    for (const m of mesures) {
      console.log("         " + m.n.padEnd(6) + "#" + m.rgb
        + "   " + m.c.toFixed(2) + ":1 sur panneau");
    }

    const bas = Math.min(...mesures.map((m) => m.c));
    const haut = Math.max(...mesures.map((m) => m.c));
    ok(haut / bas <= TOLERANCE,
       a.nom + " : ecart de visibilite " + (haut / bas).toFixed(2)
         + "x, tolere " + TOLERANCE + "x");

    /* Et chacun reste lisible dans l'absolu : un trio accorde mais
       uniformement trop sombre serait accorde pour rien. */
    ok(bas >= 4.5,
       a.nom + " : le moins visible des trois tient " + bas.toFixed(2) + ":1");
  }
}

console.log("");
console.log("=== Les trois niveaux de texte restent distincts ===");
{
  /* L'en-tete de :root raconte le defaut qui a motive ces valeurs : --haze
     et --mute — aujourd'hui --text2 et --muted — etaient a douze unites par
     canal, « deux noms pour un seul gris, qui ne pouvaient donc pas porter
     deux niveaux ». On mesure, pour que le rapprochement ne puisse pas
     revenir. */
  /* --surface, LU dans :root : c'est la que le texte se pose (cartes,
     panneaux), et c'est la surface que cite le commentaire des niveaux. */
  const SURFACE = jetonsCss.get("surface");
  ok(SURFACE !== undefined, "--surface existe, on mesure dessus");
  const niveaux = ["text", "text2", "muted"].map((n) => ({
    n, rgb: jetonsCss.get(n), c: contraste(jetonsCss.get(n), SURFACE),
  }));

  for (const l of niveaux) {
    console.log("         --" + l.n.padEnd(6) + "#" + l.rgb
      + "   " + l.c.toFixed(2) + ":1");
  }

  for (let i = 0; i + 1 < niveaux.length; i++) {
    const a = niveaux[i], b = niveaux[i + 1];
    /* 1,30 et non 1,25 : c'est le seuil que tenait la copie supprimee de
       ingame-menu.test.js. La retirer sans remonter son seuil aurait
       relache la contrainte sans que personne ne le voie — le genre de
       perte qu'un nettoyage produit quand il ne compare pas les deux
       textes avant d'en jeter un. */
    ok(a.c / b.c >= 1.3,
       "--" + a.n + " se distingue de --" + b.n + " : "
         + (a.c / b.c).toFixed(2) + "x");
  }

  /* Et le plus discret reste au-dessus du plancher que son commentaire
     justifie. */
  ok(niveaux[2].c >= 4.5,
     "--muted tient " + niveaux[2].c.toFixed(2) + ":1 sur panneau");
}

console.log("");
console.log("=== La fenetre peint le meme fond que la page ===");
{
  /* main.js donne a la fenetre une couleur de fond, peinte AVANT que la page
     n'ait charge et a chaque redimensionnement. Elle valait #050806 — le
     vert-noir de la palette foret — deux palettes apres : chaque ouverture
     du launcher commencait par un eclair d'un autre produit. */
  const main = lire("main.js");
  const m = /backgroundColor:\s*"#([0-9A-Fa-f]{6})"/.exec(main);
  ok(m !== null, "main.js declare une couleur de fond de fenetre");
  if (m) {
    ok(m[1].toUpperCase() === jetonsCss.get("bg"),
       "fenetre #" + m[1].toUpperCase() + "  ===  --bg #" + jetonsCss.get("bg"));
  }
}

console.log("");
console.log("--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
