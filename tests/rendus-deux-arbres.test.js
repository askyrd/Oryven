"use strict";

/* Un cosmetique rendu des deux cotes, mais pas de la meme facon.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ce fichier existe pour empecher
 * ------------------------------------------------------------------------
 *
 * Le proprietaire l'avait dit en trois mots : « le compagnon, c'est de la
 * fumee ». L'arbre 1.8.9 a recu un vrai modele — CompagnonRenderer, qui lit
 * le fichier depose par le launcher et le dessine en volume. L'arbre 1.21
 * ne l'a pas eu : les quarante-huit animaux y sont restes une orbite de
 * particules pendant tout ce temps.
 *
 * Rien ne pouvait le voir. `menus-deux-arbres` compare les ECRANS ouverts.
 * `catalogue-deux-arbres` compare les PIECES offertes. Un emplacement
 * present des deux cotes, vendu au meme prix, et rendu differemment tombait
 * exactement entre les deux.
 *
 * C'est la meme famille que les neuf viseurs : la divergence n'etait pas
 * cachee, elle etait simplement non mesuree.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il mesure
 * ------------------------------------------------------------------------
 *
 * Pour chaque emplacement du catalogue, les classes qui le rendent EN JEU —
 * celles qui nomment l'emplacement et qui dessinent. Les deux arbres doivent
 * en avoir autant.
 *
 * Pas les memes noms : `WingsRenderer` d'un cote, `WingsFeature` de l'autre,
 * et c'est normal — les deux API n'ont rien de commun, et exiger un nom
 * identique obligerait a mentir sur l'un des deux. Ce qui doit coincider,
 * c'est le NOMBRE de rendus dedies : un joueur qui paie la meme piece doit
 * voir la meme chose.
 *
 * Les ecrans sont exclus : ils dessinent des APERCUS de boutique, pas le
 * cosmetique sur le personnage. Les compter ferait passer pour « rendu » un
 * emplacement qu'on peut seulement regarder dans une vitrine.
 */

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const { buildCatalog } = require(path.join(ROOT, "core/CosmeticCatalog"));

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/**
 * Les emplacements dont le rendu ne passe PAS par un dessin direct.
 *
 * Chacun porte sa raison, et c'est ce qui rend l'ajout d'une ligne
 * inconfortable. Une table d'exceptions sans raisons devient un debarras,
 * et un debarras finit par cacher le defaut qu'on cherchait.
 */
const AUTREMENT = {
  cape: "passe par getSkin() et un mixin, pas par un modele — voir PlayerCapeMixin",
  crosshair: "dessine dans le HUD par des rectangles, pas par un modele",
  nametag: "remplace l'etiquette du jeu, qui a son propre rendu",
  background: "fond du LAUNCHER : il n'a rien a rendre en jeu",
};

/* Ce qui compte comme « dessiner ». Volontairement etroit : un fichier qui
   nomme l'emplacement sans rien dessiner — le catalogue, l'etat equipe, le
   coffre — n'est pas un rendu. */
/* `vanilla.render(` est exclu : c'est CrosshairMod (1.21) qui RELAIE le
   viseur du jeu quand il est eteint — il ne dessine aucun cosmetique. */
const DESSINE = /submitModelPart|addParticle|bindTexture|(?<!vanilla)\.render\(/;

const suivis = execSync("git ls-files", { cwd: ROOT, encoding: "utf8" })
  .split("\n").map((s) => s.trim()).filter(Boolean);

function rendusDe(arbre) {
  return suivis
    .filter((f) => f.startsWith(arbre + "/src/") && /\.java$/.test(f)
                && !/Screen\.java$/.test(f) && !/IconesVives\.java$/.test(f))
    .map((f) => ({
      nom: path.basename(f, ".java"),
      src: fs.readFileSync(path.join(ROOT, f), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, " ")
        .replace(/\/\/[^\n]*/g, " "),
    }));
}

const ARBRES = { "1.8.9": rendusDe("mods-source"), "1.21": rendusDe("mods-source-1.21") };
const slots = [...new Set(buildCatalog().map((p) => p.slot))].sort();

/* ====================================================================== */
console.log("\n=== Les deux arbres ont bien ete lus ===");
{
  ok(slots.length >= 10, slots.length + " emplacements au catalogue");
  for (const [nom, c] of Object.entries(ARBRES)) {
    ok(c.length > 40, nom + " : " + c.length + " classes examinees (ecrans exclus)");
  }
}

/* ====================================================================== */
console.log("\n=== Chaque emplacement est rendu autant de fois des deux cotes ===");
{
  const parSlot = {};
  for (const slot of slots) {
    parSlot[slot] = {};
    for (const [nom, c] of Object.entries(ARBRES)) {
      parSlot[slot][nom] = c
        .filter(({ src }) => new RegExp('"' + slot + '"').test(src) && DESSINE.test(src))
        .map(({ nom: n }) => n)
        .sort();
    }
  }

  for (const slot of slots) {
    const a = parSlot[slot]["1.8.9"], b = parSlot[slot]["1.21"];

    if (slot in AUTREMENT) {
      /* Une exception doit decrire une situation REELLE : si l'emplacement
         se met a avoir un rendu direct, la ligne est perimee et le dit. */
      ok(a.length === 0 && b.length === 0,
         a.length === 0 && b.length === 0
           ? slot + " : rendu autrement — " + AUTREMENT[slot]
           : slot + " : il a MAINTENANT un rendu direct (" + a.join(",") + " / "
             + b.join(",") + ") — retire-le de AUTREMENT");
      continue;
    }

    ok(a.length > 0 && b.length > 0 && a.length === b.length,
       a.length === b.length && a.length > 0
         ? slot + " : " + a.length + " rendu(s) de chaque cote — "
           + a.join(",") + " / " + b.join(",")
         : slot + " : DESEQUILIBRE — 1.8.9 a [" + (a.join(",") || "rien")
           + "], 1.21 a [" + (b.join(",") || "rien")
           + "]. Le joueur paie la meme piece et ne voit pas la meme chose.");
  }
}

/* ====================================================================== */
console.log("\n=== Le compagnon est en VOLUME des deux cotes ===");
{
  /* Le cas qui a motive ce fichier, verifie nommement.
   *
   * La regle de comptage ci-dessus suffirait : les particules comptent pour
   * un rendu dans les deux arbres, et le modele pour un second. Mais un
   * emplacement peut redevenir equilibre en PERDANT son modele des deux
   * cotes, et le compte ne bougerait pas. On nomme donc ce qu'on veut. */
  for (const [nom, c] of Object.entries(ARBRES)) {
    const volume = c.some(({ src }) =>
      /"pet"/.test(src) && /(addCuboid|cuboid\()/.test(src));
    ok(volume, nom + " : un modele a boites lit l'emplacement « pet »");
  }
}


/* ====================================================================== */
console.log("\n=== Et chaque Feature de la 1.21 est bien BRANCHEE ===");
{
  /* Un rendu qui existe n'est pas un rendu qui tourne.
   *
   * En 1.21, un `FeatureRenderer` ne dessine que si quelqu'un l'enregistre
   * sur le renderer du joueur. La classe peut etre parfaite, compiler, et
   * ne jamais etre appelee — exactement le defaut d'EverGreenTitleScreen,
   * 185 lignes remplacees et laissees en place.
   *
   * Le comptage ci-dessus ne peut pas le voir : il lit les fichiers, pas
   * les branchements. Une epreuve l'a montre en restant verte alors que le
   * compagnon avait cesse de fonctionner. */

  const entry = fs.readFileSync(path.join(ROOT,
    "mods-source-1.21/src/main/java/fr/evergreen/mods/EverGreenModsEntrypoint.java"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");

  const features = ARBRES["1.21"]
    .filter(({ nom }) => /Feature$/.test(nom))
    .map(({ nom }) => nom)
    .sort();

  /* Sans ce filet, un arbre qui n'aurait plus aucune Feature passerait
     l'assertion suivante en silence. */
  ok(features.length >= 2,
     features.length + " Feature(s) de cosmetique dans l'arbre 1.21 : "
     + features.join(", "));

  const orphelines = features.filter(
    (f) => !new RegExp("register\\s*\\(\\s*new\\s+" + f + "\\s*\\(").test(entry));

  ok(orphelines.length === 0,
     orphelines.length === 0
       ? "toutes sont enregistrees sur le renderer du joueur"
       : orphelines.length + " Feature(s) que rien n'enregistre — elles "
         + "compilent et ne dessinent jamais : " + orphelines.join(", "));
}

console.log(fails === 0 ? "\nrendus-deux-arbres : tout est vert."
                        : "\n" + fails + " echec(s)");
process.exit(fails ? 1 : 0);
