"use strict";

/* Les ailes avaient une épaisseur nulle, et les deux arbres doivent la
 * gagner ensemble.
 *
 * ------------------------------------------------------------------------
 * Le défaut
 * ------------------------------------------------------------------------
 *
 * Une aile était UN quad de profondeur zéro, dans les deux arbres :
 *
 *   1.8.9     addCuboid(0, -8, 0, 32, 32, 0)
 *   1.21.11   cuboid(0, 0, 0, 10, 16, 0.0f, …)
 *
 * De face elle paraissait correcte. De profil elle disparaissait — le joueur
 * voyait deux traits. Le commentaire du rendu 1.8.9 l'avouait à demi-mot :
 * « deux plans qui pivotent sur un seul axe restent deux plans ».
 *
 * ------------------------------------------------------------------------
 * Pourquoi pas une vraie profondeur
 * ------------------------------------------------------------------------
 *
 * Parce que le dépliage Box UV de Minecraft donne à une boîte (w, h, d) un
 * rectangle de 2(d+w) sur (d+h). Passer d de 0 à 1 fait donc grandir la zone
 * de texture, et les seize PNG d'ailes — dessinés pour des quads plats, 64×32
 * partagés en deux moitiés — deviendraient invalides. Il faudrait les
 * redessiner tous les seize pour un pixel d'épaisseur.
 *
 * On empile la même face plusieurs fois, décalée et pivotée. Le dépliage ne
 * change pas, les textures restent intactes.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier garde
 * ------------------------------------------------------------------------
 *
 * Que les deux arbres empilent le MÊME nombre de couches, au MÊME écart et
 * au MÊME galbe. C'est une aile, pas deux : un joueur qui change de version
 * ne doit pas voir sa paire maigrir. Les viseurs ont montré ce que coûte une
 * divergence qu'aucun test ne mesure — neuf styles de forme différente
 * pendant des mois.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const ARBRES = {
  "1.8.9": "/mods-source/src/main/java/fr/evergreen/mods/WingsRenderer.java",
  "1.21.11": "/mods-source-1.21/src/main/java/fr/evergreen/mods/WingsFeature.java",
};

const src = {};
for (const [v, f] of Object.entries(ARBRES)) src[v] = fs.readFileSync(ROOT + f, "utf8");

/** Une constante `private static final <type> NOM = <valeur>` du fichier. */
function constante(texte, nom) {
  const m = texte.match(new RegExp(
    "static final (?:int|float) " + nom + "\\s*=\\s*([0-9.]+)f?\\s*;"));
  return m ? Number(m[1]) : null;
}

/* ====================================================================== */
console.log("\n=== Les deux arbres empilent la meme aile ===");
{
  for (const nom of ["COUCHES", "EPAISSEUR", "GALBE"]) {
    const a = constante(src["1.8.9"], nom);
    const b = constante(src["1.21.11"], nom);
    ok(a !== null && b !== null,
       nom + " est declaree des deux cotes : 1.8.9 " + a + ", 1.21.11 " + b);
    ok(a === b, nom + " vaut la meme chose : " + a + " / " + b);
  }

  const couches = constante(src["1.8.9"], "COUCHES");
  ok(couches >= 2,
     "il y a plus d'une couche — une seule redonnerait le quad plat d'avant ("
     + couches + ")");
  ok(couches <= 5,
     "et pas plus de cinq : chaque couche redessine l'aile entiere pour "
     + "chaque joueur visible (" + couches + ")");
}

/* ====================================================================== */
console.log("\n=== L'epaisseur est convertie, pas posee telle quelle ===");
{
  /* Le piège : `EPAISSEUR` est en pixels de modèle, les translations sont en
     unités du monde. Oublier le facteur d'échelle ne casse rien à la
     compilation — ça donne une aile décalée d'un bloc et demi derrière le
     joueur, ce qui se lit comme un défaut de position. */
  for (const [v, texte] of Object.entries(src)) {
    const m = texte.match(/translate\([^;]*EPAISSEUR[^;]*\)/);
    ok(m !== null, v + " : la translation d'epaisseur est lisible");
    ok(m && /ECHELLE/.test(m[0]),
       v + " : elle passe par ECHELLE — " + (m ? m[0].replace(/\s+/g, " ") : ""));
  }
}

/* ====================================================================== */
console.log("\n=== Le galbe s'ouvre vers l'exterieur des deux cotes ===");
{
  /* Une aile droite et une aile gauche qui se courbent dans le même sens
     donnent une paire tordue : l'une s'ouvre, l'autre rentre dans le dos.
     Chaque arbre l'exprime à sa façon — un paramètre `sens` en 1.8.9, le
     signe du `yaw` en 1.21 — et les deux doivent le faire. */
  const a = src["1.8.9"];
  ok(/empiler\(aileDroite,[^;]*\+1\.0f\)/.test(a.replace(/\s+/g, " ")),
     "1.8.9 : l'aile droite recoit un sens positif");
  ok(/empiler\(aileGauche,[^;]*-1\.0f\)/.test(a.replace(/\s+/g, " ")),
     "1.8.9 : et l'aile gauche un sens negatif");

  const b = src["1.21.11"].replace(/\s+/g, " ");
  ok(/yawDroite = battement \+ galbe;/.test(b),
     "1.21.11 : le galbe s'ajoute au battement a droite");
  ok(/yawGauche = -battement - galbe;/.test(b),
     "1.21.11 : et s'en retranche a gauche, donc s'ouvre du meme cote");
}

/* ====================================================================== */
console.log("\n=== Les angles vont dans la matrice, pas dans les parties partagees ===");
{
  /* En 1.21.11 le rendu d'entite est DIFFERE : la file copie la matrice a
     l'envoi, mais lit le yaw/pitch des `ModelPart` (construits une fois,
     partages par tous les joueurs) au moment ou elle se vide. Un angle pose
     sur la partie valait donc pour tout le monde ce qu'avait laisse le
     dernier joueur : ailes plates, meme battement pour tous. Un defaut qui
     ne se voit qu'a plusieurs, donc jamais en test solo. */
  const b = src["1.21.11"];
  const boucle = b.indexOf("for (int c = 0; c < COUCHES; c++)");
  ok(boucle > 0, "la boucle des couches est identifiable");
  const corps = b.slice(boucle).replace(/\s+/g, " ");
  ok(/orienter\(matrices, aileDroite, yawDroite, releve\); queue\.submitModelPart\(aileDroite/.test(corps)
     && /orienter\(matrices, aileGauche, yawGauche, releve\); queue\.submitModelPart\(aileGauche/.test(corps),
     "1.21.11 : chaque aile est orientee dans la matrice juste avant son envoi");
  ok(!/aile(Droite|Gauche)\.(yaw|pitch) = (?!0\.0f;)/.test(b),
     "1.21.11 : aucune partie partagee ne recoit d'autre angle que zero");
}

/* ====================================================================== */
console.log("\n=== Les textures n'ont pas eu a changer ===");
{
  const io = require(ROOT + "/tools/png-io");
  const dossier = path.join(ROOT, "assets/cosmetics/wings");
  const fichiers = fs.readdirSync(dossier).filter((f) => f.endsWith(".png"));

  let mauvaises = [], partiels = 0, total = 0;
  for (const f of fichiers) {
    const img = io.lire(path.join(dossier, f));
    if (img.largeur !== 64 || img.hauteur !== 32) {
      mauvaises.push(f + " (" + img.largeur + "x" + img.hauteur + ")");
      continue;
    }
    const v = io.vue(img);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 64; x++) {
        const a = v.lire(x, y)[3];
        if (a > 0) total++;
        if (a > 0 && a < 255) partiels++;
      }
    }
  }
  ok(mauvaises.length === 0,
     mauvaises.length ? "textures au mauvais format : " + mauvaises.join(", ")
                      : "les " + fichiers.length + " textures restent en 64x32");

  /* La raison pour laquelle l'empilement ne change aucune couleur : aucune
     couche n'en recouvre une autre partiellement. Un seul pixel à alpha
     intermédiaire s'assombrirait à chaque couche. */
  ok(partiels === 0,
     partiels ? partiels + " pixel(s) semi-transparent(s) : l'empilement les assombrirait"
              : total + " pixels opaques, aucun semi-transparent — l'empilement "
                + "ne change aucune couleur");
}

/* ====================================================================== */
console.log("\n=== Ce qui n'est PAS fait, et doit rester visible ===");
{
  /* L'épaisseur est simulée, pas modélisée. Vue de très près et de profil,
     une aile reste trois plans superposés et non un volume fermé : il n'y a
     ni tranche ni bord dessinés. Le dire évite qu'on cherche un bogue de
     rendu en le constatant. */
  for (const [v, texte] of Object.entries(src)) {
    ok(/depliage|Box UV/i.test(texte),
       v + " : le code dit pourquoi l'epaisseur est empilee et non modelisee");
  }
  ok(/empil/i.test(fs.readFileSync(ROOT + "/AUDIT.md", "utf8")),
     "AUDIT.md garde la trace du choix");
}

console.log(fails === 0 ? "\nailes-deux-arbres : tout est vert." : "\n" + fails + " echec(s)");
process.exit(fails ? 1 : 0);
