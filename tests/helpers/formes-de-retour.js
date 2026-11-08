"use strict";

/* ==========================================================================
   Quelle FORME une fonction rend-elle ?
   ==========================================================================

   Deux gardes posent la meme question, de part et d'autre du pont :

     tests/champs-fantomes.test.js  — `const r = f(); r.champ` dans un meme
                                      processus ;
     tests/formes-ipc.test.js       — `const r = await eg.m()` dans le
                                      renderer, contre le gestionnaire de
                                      main.js.

   La machinerie vit ICI, une fois. Elle a d'abord ete ecrite deux fois, et
   la seconde copie avait deja divergé de la premiere avant d'etre relue :
   c'est la phrase d'ouverture de core/ShopManager.js, « deux listes qui
   doivent rester d'accord finissent toujours par diverger en silence ».

   --------------------------------------------------------------------------
   Ce qu'elle refuse de dire
   --------------------------------------------------------------------------

   Une forme n'est rendue que si elle est ENTIEREMENT connue : tous les
   `return` sont des litteraux d'objet, ou des relais vers quelque chose
   d'elle-meme entierement connu. Sinon : `null`, et le garde se taira.

   Sont donc ecartes, expres : un nom defini deux fois dans le depot, un
   `...reste`, une cle calculee, un retour conditionnel, un relais vers une
   methode dont on ne sait pas retrouver la classe. Un garde qui se tait est
   penible ; un garde qui crie a tort est supprime au bout de trois semaines.

   --------------------------------------------------------------------------
   Pourquoi codeSeul() et pas le source brut
   --------------------------------------------------------------------------

   Tout ici apparie des accolades. Un decoupage qui se desynchronise rend un
   corps de fonction faux, et le releve se VIDE — ce qui se lit exactement
   comme un resultat propre. C'est arrive : la premiere version de
   champs-fantomes portait son propre decoupage, ignorait les litteraux
   d'expression reguliere, avalait la moitie de main.js sur
   `/[;&|`$\n\r<>"']/`, et ne trouvait rien.

   `codeSeul()` connait ces litteraux, et c'est la SEULE lecture dont les
   accolades s'equilibrent sur tout le code livre — mesure faite :
   `sansCommentaires()` garde les chaines, et le code livre en porte cent
   neuf qui desequilibrent un appariement, dont `"}"` dans main.js. Les
   gardes qui s'appuient sur ce fichier verifient cet equilibre avant de
   conclure quoi que ce soit.
   ========================================================================== */

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const { codeSeul } = require("./code-seul");

/** Bloc `{ ... }` equilibre, a partir de l'accolade ouvrante en `i`. */
function bloc(s, i) {
  if (s[i] !== "{") return null;
  let p = 0;
  for (let k = i; k < s.length; k++) {
    if (s[k] === "{") p++;
    else if (s[k] === "}") { p--; if (p === 0) return s.slice(i, k + 1); }
  }
  return null;
}

/** Contenu entre la parenthese ouvrante en `i` et sa fermante. */
function parens(s, i) {
  if (s[i] !== "(") return null;
  let p = 0;
  for (let k = i; k < s.length; k++) {
    if (s[k] === "(") p++;
    else if (s[k] === ")") { p--; if (p === 0) return s.slice(i + 1, k); }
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
    if (s.startsWith("...") || s.startsWith("[")) { inconnu = true; continue; }
    const m = /^([A-Za-z_$][\w$]*)\s*(:|$)/.exec(s);
    if (m) out.add(m[1]); else inconnu = true;
  }
  return { champs: out, inconnu };
}

/**
 * Forme d'UNE expression rendue.
 *
 * @returns {{champs:Set<string>, relais:Array, inconnu:boolean}}
 */
function expression(txt) {
  const t = String(txt).replace(/^\s*/, "");

  if (t.startsWith("{")) {
    const lit = bloc(t, 0);
    if (!lit) return { champs: new Set(), relais: [], inconnu: true };
    const c = cles(lit);
    return { champs: c.champs, relais: [], inconnu: c.inconnu };
  }

  let m = /^(?:await\s+)?([A-Za-z_$][\w$]*)\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/.exec(t);
  if (m) return { champs: new Set(), relais: [{ recepteur: m[1], nom: m[2] }], inconnu: false };

  m = /^(?:await\s+)?([A-Za-z_$][\w$]*)\s*\(/.exec(t);
  if (m) return { champs: new Set(), relais: [{ nom: m[1] }], inconnu: false };

  /* Un ternaire, une variable, un `return;` nu : la forme est inconnue. */
  return { champs: new Set(), relais: [], inconnu: true };
}

/** Forme de retour d'un corps de fonction, ou null s'il ne rend rien. */
function analyser(corps) {
  const retours = [...corps.matchAll(/\breturn\b/g)];
  if (!retours.length) return null;

  const champs = new Set(), relais = [];
  let inconnu = false;
  for (const r of retours) {
    const e = expression(corps.slice(r.index + 6));
    if (e.inconnu) inconnu = true;
    for (const k of e.champs) champs.add(k);
    for (const x of e.relais) relais.push(x);
  }
  return { champs, relais, inconnu };
}

/* Ce qui ressemble a `nom(args) {` sans en etre. */
const MOTS = new Set(["if", "for", "while", "switch", "catch", "function", "return",
                      "else", "do", "try", "with", "constructor", "get", "set"]);

/**
 * Les fichiers de production du depot, lus par codeSeul().
 *
 * `tests/` et `tools/` sont exclus : ce sont les gardes et l'outillage, pas
 * ce que le joueur lance. Et codeSeul() garde les litteraux d'expression
 * reguliere — voulu, une regex est du code — or vingt-six fichiers de tests
 * portent des regex citant du Java avec une accolade non appariee. Leur
 * equilibre est donc faux, et tout ce fichier apparie des accolades.
 */
function fichiersDeProduction(racine) {
  return execSync("git ls-files", { cwd: racine, encoding: "utf8" })
    .split("\n").map((s) => s.trim()).filter(Boolean)
    .filter((f) => /\.js$/.test(f))
    .filter((f) => !f.startsWith("tests/") && !f.startsWith("tools/"));
}

/**
 * Indexe le depot et rend de quoi resoudre une forme.
 *
 * @param {string} racine
 * @returns {{forme:function, sources:Map, fonctions:Map, classes:Map, instances:Map}}
 */
function indexer(racine) {
  const fichiers = fichiersDeProduction(racine);
  const sources = new Map(
    fichiers.map((f) => [f, codeSeul(fs.readFileSync(path.join(racine, f), "utf8"))]));

  const fonctions = new Map();   // nom -> analyse, ou null si le nom est ambigu
  const classes = new Map();     // Classe -> Map(methode -> analyse | null)
  const instances = new Map();   // variable -> Classe, ou null si ambigu

  for (const [, src] of sources) {
    for (const m of src.matchAll(/\bclass\s+([A-Za-z_$][\w$]*)/g)) {
      const o = src.indexOf("{", m.index);
      if (o < 0) continue;
      const corps = bloc(src, o);
      if (!corps) continue;
      const meth = classes.get(m[1]) || new Map();
      for (const mm of corps.matchAll(
          /\n[ \t]+(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(([^()]*)\)\s*\{/g)) {
        if (MOTS.has(mm[1])) continue;
        const c = bloc(corps, mm.index + mm[0].length - 1);
        if (!c) continue;
        const a = analyser(c);
        if (a) meth.set(mm[1], meth.has(mm[1]) ? null : a);
      }
      classes.set(m[1], meth);
    }

    for (const m of src.matchAll(
        /(?:^|[\n;{}])\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
      const o = src.indexOf("{", m.index + m[0].length);
      if (o < 0) continue;
      const corps = bloc(src, o);
      if (!corps) continue;
      const a = analyser(corps);
      if (!a) continue;
      fonctions.set(m[1], fonctions.has(m[1]) ? null : a);
    }

    /* `const shop = new ShopManager(...)` : de quoi resoudre `shop.buy`. */
    for (const m of src.matchAll(
        /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*new\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
      const vu = instances.get(m[1]);
      instances.set(m[1], instances.has(m[1]) && vu !== m[2] ? null : m[2]);
    }
  }

  function forme(ref, vus = new Set()) {
    const cle = (ref.recepteur || "") + "." + ref.nom;
    if (vus.has(cle)) return null;              // relais circulaire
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
      if (!sous) return null;                   // un relais opaque rend tout opaque
      for (const k of sous) champs.add(k);
    }
    return champs.size ? champs : null;
  }

  /** Resout une analyse deja faite (corps anonyme : gestionnaire IPC, etc.). */
  function resoudre(a) {
    if (!a || a.inconnu) return null;
    const champs = new Set(a.champs);
    for (const r of a.relais) {
      const sous = forme(r);
      if (!sous) return null;
      for (const k of sous) champs.add(k);
    }
    return champs.size ? champs : null;
  }

  return { forme, resoudre, sources, fonctions, classes, instances };
}

/**
 * Les accolades s'equilibrent-elles dans chaque source lu ?
 *
 * Le filet qui rend une absence signifiante : sans lui, un decoupage
 * desynchronise vide le releve, et un releve vide passe pour un resultat
 * propre.
 *
 * @returns {string[]} les fichiers fautifs, vide si tout va bien
 */
function desequilibres(sources) {
  const tordus = [];
  for (const [f, src] of sources) {
    let p = 0, plancher = 0;
    for (const c of src) {
      if (c === "{") p++;
      else if (c === "}") { p--; if (p < plancher) plancher = p; }
    }
    if (p !== 0 || plancher < 0) tordus.push(f + " (solde " + p + ")");
  }
  return tordus;
}

/**
 * Les champs lus sur `variable` dans les lignes qui suivent `depuis`.
 *
 * On s'arrete a la prochaine affectation de la variable : au-dela, elle peut
 * porter autre chose.
 */
function champsLus(src, lignes, indexDuMatch, variable, portee = 40) {
  const ligne = src.slice(0, indexDuMatch).split("\n").length;
  const fenetre = lignes.slice(ligne, ligne + portee).join("\n");
  const coupe = new RegExp("\\b(?:const|let|var)\\s+" + variable + "\\s*=|\\b"
                           + variable + "\\s*=[^=]").exec(fenetre);
  const zone = coupe ? fenetre.slice(0, coupe.index) : fenetre;
  return {
    ligne,
    champs: [...zone.matchAll(new RegExp("\\b" + variable + "\\.([A-Za-z_$][\\w$]*)", "g"))]
      .map((m) => m[1]),
  };
}

module.exports = { bloc, parens, cles, expression, analyser, indexer,
                   desequilibres, champsLus, fichiersDeProduction };
