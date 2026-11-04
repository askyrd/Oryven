"use strict";

/* Un reglage offert au joueur doit etre LU par du code.
 *
 * ========================================================================
 * Le defaut
 * ========================================================================
 *
 * core/ModsParVersion.js le nomme lui-meme, a propos des cases du launcher :
 *
 *     « Une case qui ne fait rien est le pire des trois etats possibles.
 *       Absente, on ne la cherche pas ; grisee avec sa raison, on comprend ;
 *       cochable et inerte, on croit a une panne de son cote. »
 *
 * Le meme raisonnement vaut pour les reglages des mods, et trois d'entre eux
 * etaient precisement dans ce troisieme etat :
 *
 *   CosmeticParticlesMod (1.8.9)     « Voir ceux des autres joueurs »
 *                                    declaree, jamais lue : la decocher ne
 *                                    faisait rien.
 *   CosmeticParticlesMod (1.8.9)     « Portee », curseur de 8 a 48 blocs,
 *                                    tandis que la boucle comparait a la
 *                                    constante PORTEE. Le deplacer ne
 *                                    changeait rien.
 *   CosmeticKillEffectMod (1.8.9)    « Portee » de meme, la comparaison se
 *                                    faisant sur RANGE. La 1.21 lisait deja
 *                                    l'option au meme endroit — la derive
 *                                    va dans les DEUX sens.
 *
 * La 1.21, elle, n'offrait pas du tout les deux reglages de particules, alors
 * que son code decore bien les autres joueurs. La fonction etait la, le
 * controle manquait.
 *
 * ========================================================================
 * Pourquoi ce controle est delicat, et comment il s'abstient
 * ========================================================================
 *
 * Un reglage peut etre lu AILLEURS que dans le fichier du mod : par un
 * mixin, ou par un autre mod. La premiere version de cet audit ne regardait
 * que le fichier et accusait six mods ; TROIS etaient innocents.
 *
 *   ChatMod.format, ChatMod.horodatage   lus par un mixin
 *   HitColorMod.teinte                   lu par DamageTintMod, qui dessine
 *   CosmeticCapeMod.autres               lu hors du mod
 *
 * Et un mod peut resoudre ses cles DYNAMIQUEMENT. ItemTooltipMod porte :
 *
 *     private static boolean vu(String cle) {
 *         return "1".equals(ModManager.option("tooltip", cle, "1"));
 *     }
 *
 * La cle est une VARIABLE. Aucune recherche de litteral ne la trouvera, et
 * ses trois reglages fonctionnent parfaitement. Il figurait pourtant dans ma
 * liste d'accuses.
 *
 * D'ou la regle de ce fichier : devant une lecture a cle variable, il
 * S'ABSTIENT au lieu d'accuser. Un faux positif ici pousserait a « corriger »
 * du code juste — ce qui est pire que de ne rien verifier.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
/* sansCommentaires, et NON codeSeul.
 *
 * Les cles de reglage SONT des chaines litterales — Reglage.bascule("autres",
 * ...) — et codeSeul() les vide justement pour qu'un commentaire ne puisse
 * pas satisfaire une assertion de structure. Employe ici, il faisait
 * disparaitre toutes les cles : zero reglage examine, et l'assertion
 * « aucun reglage sans lecteur » passait A VIDE.
 *
 * C'est la distinction que tests/helpers/code-seul.js documente en tete, et
 * l'erreur a ete faite dans les deux sens dans ce depot. Le garde
 * « declares >= 60 » ci-dessous existe pour cela : un controle structurel qui
 * n'examine rien passe au vert, et rien ne le dit. */
const { sansCommentaires } = require("./helpers/code-seul");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/** Tous les .java d'un arbre, commentaires et chaines de prose retires. */
const toutLeCode = (base) => {
  const sortie = [];
  const descendre = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) descendre(p);
      else if (e.name.endsWith(".java")) sortie.push(sansCommentaires(fs.readFileSync(p, "utf8")));
    }
  };
  descendre(base);
  return sortie.join("\n");
};

const ARBRES = [
  { nom: "1.8.9",   dir: "mods-source" },
  { nom: "1.21.11", dir: "mods-source-1.21" },
];

for (const arbre of ARBRES) {
  const base = path.join(ROOT, arbre.dir, "src/main/java");

  /* Un arbre introuvable fait ECHOUER, il ne fait pas sauter : c'est la
     panne que ce genre de fichier existe pour empecher. */
  if (!fs.existsSync(base)) { ok(false, "arbre introuvable : " + arbre.dir); continue; }

  const tout = toutLeCode(base);
  const modsDir = path.join(base, "fr/evergreen/mods/mods");
  const fichiers = fs.readdirSync(modsDir).filter((f) => f.endsWith(".java"));

  console.log("\n=== " + arbre.nom + " : tout reglage offert est lu ===");

  ok(fichiers.length >= 40,
     fichiers.length + " mods lus (au moins 40 attendus)");

  const morts = [];
  const abstentions = [];
  let declares = 0;

  for (const f of fichiers) {
    const src = sansCommentaires(fs.readFileSync(path.join(modsDir, f), "utf8"));
    const nom = f.replace(/\.java$/, "");

    const mid = /getModId\(\)\s*\{\s*return\s*"([a-z0-9]+)"/.exec(src);
    const modId = mid ? mid[1] : null;

    /* Une lecture a cle VARIABLE quelque part pour ce mod : on ne peut plus
       prouver qu'un reglage est mort, donc on s'abstient pour ce mod. */
    const dynamique = modId
      ? new RegExp('option\\(\\s*"' + modId + '"\\s*,\\s*[A-Za-z_]').test(tout)
        || /option\(\s*[A-Za-z_][A-Za-z0-9_.]*\s*,\s*[A-Za-z_]/.test(src)
      : true;

    const cles = [...src.matchAll(/Reglage\.\w+\(\s*"([a-z0-9_]+)"/g)].map((m) => m[1]);
    for (const cle of new Set(cles)) {
      declares++;
      if (new RegExp('opt\\(\\s*"' + cle + '"').test(src)) continue;
      if (modId && new RegExp('option\\(\\s*"' + modId + '"\\s*,\\s*"' + cle + '"').test(tout)) continue;
      if (new RegExp('option\\(\\s*[A-Za-z_][A-Za-z0-9_.]*\\s*,\\s*"' + cle + '"').test(tout)) continue;
      if (dynamique) { abstentions.push(nom + "." + cle); continue; }
      morts.push(nom + "." + cle);
    }
  }

  ok(declares >= 60,
     declares + " reglages declares et examines");

  ok(morts.length === 0,
     morts.length === 0
       ? "aucun reglage declare sans lecteur"
       : "declares mais lus par PERSONNE : " + morts.join(", "));

  /* Les abstentions sont affichees, pas comptees en echec : elles disent
     « ce mod resout ses cles dynamiquement, je ne peux pas trancher ». Les
     taire donnerait l'illusion d'une couverture totale. */
  console.log("  (abstentions, cles resolues dynamiquement : "
              + (abstentions.length ? abstentions.join(", ") : "aucune") + ")");
}

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
