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
 * `x` doivent figurer parmi ceux que `f` rend. On ne retient `f` que si sa
 * forme est ENTIEREMENT connue : tous ses `return` sont des litteraux
 * d'objet, ou des relais vers une fonction elle-meme entierement connue.
 *
 * Tout le reste est ecarte, exprès : un nom defini deux fois, un `...reste`,
 * une cle calculee, un retour conditionnel, un relais vers une methode dont
 * on ne sait pas retrouver la classe. Un garde qui se tait est penible ; un
 * garde qui crie a tort est supprime au bout de trois semaines.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cette mesure a mis du temps a voir quoi que ce soit
 * ------------------------------------------------------------------------
 *
 * La premiere version de ce releve portait son propre decoupage lexical et
 * ne connaissait pas les litteraux d'expression reguliere. Sur la ligne
 * `if (/[;&|`$\n\r<>"']/.test(brut))` de main.js elle prenait l'accent grave
 * pour l'ouverture d'un gabarit et avalait la suite du fichier :
 * `acheterPiece` n'existait plus pour elle, le releve ne trouvait rien, et
 * ce silence se lisait exactement comme un resultat propre.
 *
 * C'est le piege que `tests/helpers/code-seul.js` documente et a ferme. Ce
 * fichier s'en sert donc, plutot que d'en tenir une seconde copie — la
 * raison exacte pour laquelle ce depot a un helper partage.
 */

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const { codeSeul } = require("./helpers/code-seul");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* Le code de production seulement.
 *
 * `tests/` est exclu pour une raison mesurable : codeSeul() garde les
 * litteraux d'expression reguliere tels quels — c'est voulu, une regex est
 * du code — et vingt-six fichiers de tests contiennent des regex qui citent
 * du Java avec une accolade non appariee. Leur equilibre d'accolades est
 * donc faux, et la section suivante le verifie sur le corpus retenu. */
const fichiers = execSync("git ls-files", { cwd: ROOT, encoding: "utf8" })
  .split("\n").map((s) => s.trim()).filter(Boolean)
  .filter((f) => /\.js$/.test(f))
  .filter((f) => !f.startsWith("tests/") && !f.startsWith("tools/"));

const sources = new Map(
  fichiers.map((f) => [f, codeSeul(fs.readFileSync(path.join(ROOT, f), "utf8"))]));

/** Bloc `{ ... }` equilibre, a partir de l'accolade ouvrante. */
function bloc(s, i) {
  let p = 0;
  for (let k = i; k < s.length; k++) {
    if (s[k] === "{") p++;
    else if (s[k] === "}") { p--; if (p === 0) return s.slice(i, k + 1); }
  }
  return null;
}

/** Cles de premier niveau d'un litteral d'objet, et s'il en reste d'inconnues. */
function cles(lit) {
  const out = new Set();
  const termes = [];
  let p = 0, debut = 1;
  for (let i = 1; i < lit.length - 1; i++) {
    const c = lit[i];
    if (c === "{" || c === "[" || c === "(") p++;
    else if (c === "}" || c === "]" || c === ")") p--;
    else if (c === "," && p === 0) { termes.push(lit.slice(debut, i)); debut = i + 1; }
  }
  termes.push(lit.slice(debut, lit.length - 1));

  let inconnu = false;
  for (const t of termes) {
    const s = t.trim();
    if (!s) continue;
    /* `...reste` et `[cle]:` ajoutent des champs qu'on ne sait pas nommer :
       la forme n'est plus complete, et la fonction sera ecartee. */
    if (s.startsWith("...") || s.startsWith("[")) { inconnu = true; continue; }
    const m = /^([A-Za-z_$][\w$]*)\s*(:|$)/.exec(s);
    if (m) out.add(m[1]); else inconnu = true;
  }
  return { out, inconnu };
}

/**
 * Forme de retour d'un corps de fonction.
 *
 * `champs` : les cles de ses litteraux de retour.
 * `relais` : les `return f(...)` / `return x.m(...)`, a resoudre ensuite.
 * `inconnu`: un retour dont on ne sait rien dire — la fonction sera ecartee.
 */
function analyser(corps) {
  const retours = [...corps.matchAll(/\breturn\b/g)];
  if (!retours.length) return null;

  const champs = new Set(), relais = [];
  let inconnu = false;

  for (const r of retours) {
    const suite = corps.slice(r.index + 6).replace(/^[ \t]*/, "");

    if (suite.startsWith("{")) {
      const lit = bloc(corps, corps.indexOf("{", r.index + 6));
      if (!lit) { inconnu = true; continue; }
      const c = cles(lit);
      if (c.inconnu) inconnu = true;
      for (const k of c.out) champs.add(k);
      continue;
    }

    let m = /^(?:await\s+)?([A-Za-z_$][\w$]*)\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/.exec(suite);
    if (m) { relais.push({ recepteur: m[1], nom: m[2] }); continue; }
    m = /^(?:await\s+)?([A-Za-z_$][\w$]*)\s*\(/.exec(suite);
    if (m) { relais.push({ nom: m[1] }); continue; }

    inconnu = true;
  }
  return { champs, relais, inconnu };
}

/* Ce qui ressemble a `nom(args) {` sans en etre. */
const MOTS = new Set(["if", "for", "while", "switch", "catch", "function", "return",
                      "else", "do", "try", "with", "constructor", "get", "set"]);

const fonctions = new Map();   // nom -> analyse, ou null si le nom est ambigu
const classes = new Map();     // Classe -> Map(methode -> analyse | null)
const instances = new Map();   // variable -> Classe, ou null si ambigu

for (const [, src] of sources) {
  /* Classes et leurs methodes : de quoi resoudre `shop.buy`. */
  for (const m of src.matchAll(/\bclass\s+([A-Za-z_$][\w$]*)/g)) {
    const o = src.indexOf("{", m.index);
    if (o < 0) continue;
    const corps = bloc(src, o);
    if (!corps) continue;
    const meth = classes.get(m[1]) || new Map();
    for (const mm of corps.matchAll(/\n[ \t]+(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(([^()]*)\)\s*\{/g)) {
      if (MOTS.has(mm[1])) continue;
      const c = bloc(corps, mm.index + mm[0].length - 1);
      if (!c) continue;
      const a = analyser(c);
      if (a) meth.set(mm[1], meth.has(mm[1]) ? null : a);
    }
    classes.set(m[1], meth);
  }

  for (const m of src.matchAll(/(?:^|[\n;{}])\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
    const o = src.indexOf("{", m.index + m[0].length);
    if (o < 0) continue;
    const corps = bloc(src, o);
    if (!corps) continue;
    const a = analyser(corps);
    if (!a) continue;
    /* Deux fonctions du meme nom dans le depot : on ne saurait pas laquelle
       est appelee. On ecarte le nom entier. */
    fonctions.set(m[1], fonctions.has(m[1]) ? null : a);
  }

  for (const m of src.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*new\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
    const vu = instances.get(m[1]);
    instances.set(m[1], instances.has(m[1]) && vu !== m[2] ? null : m[2]);
  }
}

/** Champs qu'une reference rend a coup sur, ou null si la forme est incertaine. */
function forme(ref, vus = new Set()) {
  const cle = (ref.recepteur || "") + "." + ref.nom;
  if (vus.has(cle)) return null;           // relais circulaire
  vus.add(cle);

  let a;
  if (ref.recepteur) {
    const cls = instances.get(ref.recepteur);
    const meth = cls ? classes.get(cls) : null;
    a = meth ? meth.get(ref.nom) : null;
  } else {
    a = fonctions.get(ref.nom);
  }
  if (!a || a.inconnu) return null;

  const champs = new Set(a.champs);
  for (const r of a.relais) {
    const sous = forme(r, vus);
    if (!sous) return null;                // un relais opaque rend tout opaque
    for (const k of sous) champs.add(k);
  }
  return champs.size ? champs : null;
}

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

    /* On ne lit que jusqu'a la prochaine affectation de `v` : au-dela, la
       variable peut porter autre chose. */
    const ligne = src.slice(0, m.index).split("\n").length;
    const fenetre = lignes.slice(ligne, ligne + 40).join("\n");
    const coupe = new RegExp("\\b(?:const|let|var)\\s+" + v + "\\s*=|\\b" + v + "\\s*=[^=]")
      .exec(fenetre);
    const zone = coupe ? fenetre.slice(0, coupe.index) : fenetre;

    for (const x of zone.matchAll(new RegExp("\\b" + v + "\\.([A-Za-z_$][\\w$]*)", "g"))) {
      lectures.push({ f, v, fn, champ: x[1] });
      if (!champs.has(x[1])) {
        fantomes.push({ f, lu: v + "." + x[1], fn,
                        rend: [...champs].sort().join(", ") });
      }
    }
  }
}

/* ====================================================================== */
console.log("\n=== Le corpus a bien ete lu ===");
{
  ok(sources.size >= 35, sources.size + " fichiers de production lus");

  /* Le filet qui rend l'absence signifiante.
   *
   * Si le decoupage lexical se desynchronise, les accolades cessent de
   * s'equilibrer, `bloc()` rend n'importe quoi, et le releve devient vide
   * — ce qui se lit comme un resultat propre. C'est exactement l'accident
   * de la premiere version de ce fichier. */
  const tordus = [];
  for (const [f, src] of sources) {
    let p = 0, plancher = 0;
    for (const c of src) {
      if (c === "{") p++;
      else if (c === "}") { p--; if (p < plancher) plancher = p; }
    }
    if (p !== 0 || plancher < 0) tordus.push(f + " (solde " + p + ")");
  }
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
       : uniques.map((t) => t.f + " lit " + t.lu + " — " + t.fn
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
