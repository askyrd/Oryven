"use strict";

/* Un champ lu que la fonction ne rend jamais.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ce fichier existe pour empecher
 * ------------------------------------------------------------------------
 *
 * Dans le gestionnaire `shop-buy` de main.js :
 *
 *     const r = await acheterPiece(id);
 *     ...
 *     if (Number.isFinite(r.coins)) observerNotifs({ coins: r.coins });
 *
 * `acheterPiece` nomme ce champ `balance`. `coins` est le nom du RELAIS, et
 * c'est `acheterPiece` elle-meme qui traduit l'un en l'autre. La lecture
 * rendait donc undefined, `Number.isFinite` etait faux pour toujours, et la
 * ligne ne s'executait jamais.
 *
 * Rien ne pouvait le signaler. Ce n'est pas une erreur de syntaxe, pas une
 * exception, pas un avertissement : c'est une condition qui est simplement
 * fausse. Le commentaire juste au-dessus annoncait pourtant la bonne
 * intention — « le solde qui suit est aussi porte au repere » — et le repere
 * restait au solde d'AVANT l'achat.
 *
 * Ce que cela coutait au joueur : `Notifications.observer()` n'annonce une
 * hausse de solde que si elle depasse SEUIL_CREDIT. Apres l'achat d'une
 * piece a mille cinq cents coins, un credit d'administrateur de mille
 * laissait le solde SOUS un repere trop haut : aucune hausse vue, aucune
 * annonce, et le repere se realignait sans un mot. Le cadeau n'etait jamais
 * dit.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il mesure
 * ------------------------------------------------------------------------
 *
 * Pour chaque `const x = f(...)` du code de production, les champs lus sur
 * `x` doivent figurer parmi ceux que `f` rend.
 *
 * La machinerie — resolution des formes, suivi des relais, equilibre des
 * accolades — vit dans helpers/formes-de-retour.js, partagee avec
 * tests/formes-ipc.test.js qui pose la meme question de l'autre cote du
 * pont. Ce qu'elle refuse de dire, et pourquoi, est explique la-bas.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cette mesure a mis du temps a voir quoi que ce soit
 * ------------------------------------------------------------------------
 *
 * La premiere version portait son propre decoupage lexical et ne
 * connaissait pas les litteraux d'expression reguliere. Sur la ligne
 * `if (/[;&|`$\n\r<>"']/.test(brut))` de main.js elle prenait l'accent grave
 * pour l'ouverture d'un gabarit et avalait la suite du fichier :
 * `acheterPiece` n'existait plus pour elle, le releve ne trouvait rien, et
 * ce silence se lisait exactement comme un resultat propre.
 *
 * C'est le piege que `tests/helpers/code-seul.js` documente et a ferme. Ce
 * fichier s'en sert donc, plutot que d'en tenir une seconde copie.
 */

const fs = require("fs");
const path = require("path");
const { codeSeul } = require("./helpers/code-seul");
const { indexer, desequilibres, champsLus } = require("./helpers/formes-de-retour");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const { forme, sources, fonctions } = indexer(ROOT);

/* Le releve. */
const lectures = [];
const fantomes = [];
for (const [f, src] of sources) {
  const lignes = src.split("\n");
  for (const m of src.matchAll(
      /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?([A-Za-z_$][\w$]*)\s*\(/g)) {
    const [, v, fn] = m;
    const champs = forme({ nom: fn });
    if (!champs) continue;

    const { ligne, champs: lus } = champsLus(src, lignes, m.index, v);
    /* Sans await, une fonction async rend une PROMESSE : `.then`, `.catch`
       et `.finally` sont les siens, pas des champs de l'objet attendu
       (main.js : `const solde = portefeuille(); solde.catch(...)`). */
    const promesse = !/\bawait\s+[A-Za-z_$][\w$]*\s*\($/.test(m[0]);
    for (const champ of lus) {
      if (promesse && (champ === "then" || champ === "catch" || champ === "finally")) continue;
      lectures.push({ f, v, fn, champ });
      if (!champs.has(champ)) {
        fantomes.push({ f, ligne, lu: v + "." + champ, fn,
                        rend: [...champs].sort().join(", ") });
      }
    }
  }
}

/* ====================================================================== */
console.log("\n=== Le corpus a bien ete lu ===");
{
  ok(sources.size >= 35, sources.size + " fichiers de production lus");

  /* Le filet qui rend l'absence signifiante : si le decoupage se
     desynchronise, les corps de fonction sont faux, le releve se vide, et un
     releve vide se lit comme un resultat propre. */
  const tordus = desequilibres(sources);
  ok(tordus.length === 0,
     tordus.length === 0
       ? "accolades equilibrees dans les " + sources.size + " fichiers"
       : "decoupage desynchronise sur : " + tordus.join(", ")
         + " — le releve ci-dessous ne vaut plus rien");

  const resolues = [...fonctions.keys()].filter((k) => forme({ nom: k }));
  ok(resolues.length >= 20,
     resolues.length + " fonctions de forme entierement connue, sur "
     + fonctions.size + " nommees");

  /* Sans cette ligne, « aucun champ fantome » pourrait vouloir dire
     « aucune lecture examinee ». */
  ok(lectures.length >= 40,
     lectures.length + " lectures de champ examinees");
}

/* ====================================================================== */
console.log("\n=== Aucun champ lu n'est absent de ce que la fonction rend ===");
{
  const vus = new Set();
  const uniques = fantomes.filter((t) => {
    const k = t.f + t.lu + t.fn;
    if (vus.has(k)) return false;
    vus.add(k); return true;
  });

  ok(uniques.length === 0,
     uniques.length === 0
       ? "les " + lectures.length + " lectures portent toutes sur un champ rendu"
       : uniques.map((t) => t.f + ":~" + t.ligne + " lit " + t.lu + " — " + t.fn
           + "() ne rend que : " + t.rend).join(" | "));
}

/* ====================================================================== */
console.log("\n=== Et le solde d'un achat est bien porte au repere ===");
{
  /* Le cas qui a motive ce fichier, nomme.
   *
   * Le releve ci-dessus suffirait a le revoir s'il revenait a l'identique.
   * Mais il ne verrait pas la ligne SUPPRIMEE : plus de lecture, plus de
   * fantome, et le repere resterait au solde d'avant l'achat — le defaut
   * d'origine, sans sa trace. */
  const src = codeSeul(fs.readFileSync(path.join(ROOT, "main.js"), "utf8"));
  const h = /ipcMain\.handle\(\s*[^)]*shop-buy[^)]*,/.exec(src)
         || /const r = await acheterPiece\(/.exec(src);
  ok(!!h, "le gestionnaire d'achat est trouve dans main.js");

  if (h) {
    const zone = src.slice(h.index, h.index + 1200);
    ok(/observerNotifs\(\s*\{\s*coins:\s*r\.balance\s*\}\s*\)/.test(zone),
       "le solde rendu par l'achat est porte au repere des notifications");
  }
}

console.log(fails === 0 ? "\nchamps-fantomes : tout est vert."
                        : "\n" + fails + " echec(s)");
process.exit(fails ? 1 : 0);
