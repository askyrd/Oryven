"use strict";

/* Les actualites de l'accueil doivent dire le vrai.
 *
 * ========================================================================
 * Le defaut
 * ========================================================================
 *
 * NEWS, en tete de renderer/app.js, est la PREMIERE chose que lit un
 * joueur qui ouvre le launcher. Trois de ses six entrees etaient fausses :
 *
 *   « Client verrouille sur Minecraft 1.8.9 : plus de selection d'une
 *     version ou ils ne tourneraient pas. »
 *         -> le launcher propose 1.8.9 ET 1.21.11, avec un selecteur.
 *
 *   « 32 mods reecrits [...] Douze autres — cape, badge, menu-titre,
 *     chat — restent au catalogue mais grises. »
 *         -> 45 mods en 1.8.9, et ces quatre-la FONCTIONNENT.
 *
 *   « Ecran Mods : 36 modules »
 *         -> 46 au catalogue.
 *
 * La deuxieme est la plus couteuse : elle annonce comme cassees quatre
 * fonctions qui marchent. Un joueur qui lit cela ne les essaiera pas, et
 * conclura que son client est en retard sur ce qu'on lui a vendu.
 *
 * ------------------------------------------------------------------------
 * Pourquoi un test, et pas seulement une correction
 * ------------------------------------------------------------------------
 *
 * Ces phrases etaient VRAIES quand elles ont ete ecrites. C'est le produit
 * qui a avance sans elles — un second arbre de mods, douze mods degrises,
 * quatorze mods ajoutes. Les corriger une fois ne change rien au fait que
 * rien ne les rattache a la realite qu'elles decrivent.
 *
 * Ce fichier les y rattache : tout chiffre de mods annonce est compare au
 * catalogue, et aucune entree ne peut declarer grise une fonction qui
 * marche.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const CATALOGUE = require(path.join(ROOT, "core/mod-catalog.json"));
const PAR_VERSION = require(path.join(ROOT, "core/ModsParVersion.js"));

/* Le tableau NEWS, extrait du source : l'importer demanderait un DOM, et
   app.js s'execute entierement au chargement. On delimite par comptage de
   crochets plutot que par une expression reguliere, qui s'arreterait au
   premier crochet fermant venu — il y en a dans le texte. */
const app = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8");
const debut = app.indexOf("const NEWS = [");
let prof = 0, i = app.indexOf("[", debut), fin = i;
for (let j = i; j < app.length; j++) {
  if (app[j] === "[") prof++;
  else if (app[j] === "]") { prof--; if (prof === 0) { fin = j + 1; break; } }
}
const brut = app.slice(i, fin);
const textes = [...brut.matchAll(/t:\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);

console.log("\n=== Les actualites sont lisibles et nombreuses ===");
ok(debut > 0, "le tableau NEWS est trouve dans renderer/app.js");
ok(textes.length >= 5, textes.length + " actualites extraites");

/* -------------------------------------------------------------------- */
console.log("\n=== Aucun chiffre de mods ne contredit le catalogue ===");
{
  const total = CATALOGUE.flatMap((g) => g.items.map((m) => m.id)).length;
  const parVersion = PAR_VERSION.versions().map((v) => PAR_VERSION.pourVersion(v).mods.length);
  /* Les comptes qu'une phrase a le droit d'annoncer : le catalogue entier,
     ou le nombre porte par une version. Tout autre nombre suivi de
     « mods » ou « modules » est une affirmation que rien ne soutient. */
  const admis = new Set([total, ...parVersion]);

  const fautifs = [];
  for (const t of textes) {
    for (const m of t.matchAll(/(\d+)\s+(mods|modules)\b/gi)) {
      if (!admis.has(Number(m[1]))) fautifs.push(m[0] + "  (" + t.slice(0, 55) + "...)");
    }
  }
  ok(fautifs.length === 0,
     fautifs.length === 0
       ? "tous les comptes annonces existent (" + [...admis].sort((a, b) => a - b).join(", ") + ")"
       : "comptes sans fondement : " + fautifs.join(" | "));
}

/* -------------------------------------------------------------------- */
console.log("\n=== Aucune actualite ne declare grise une fonction qui marche ===");
{
  /* On ne regarde QUE les phrases qui parlent d'indisponibilite. Ailleurs,
     le nom d'un mod est une mention ordinaire et ne promet rien. */
  const ACCUSE = /gris|sans effet|indisponible|ne fonctionne pas|pas encore/i;

  /* ...et pas celles qui la NIENT.
   *
   * Ce controle a d'abord accuse la phrase qui le satisfait le mieux :
   * « Cape, badge, menu-titre et chat ne sont plus grises : ils
   * fonctionnent. » Elle contient « gris », donc elle etait lue comme une
   * accusation, alors qu'elle affirme exactement le contraire.
   *
   * C'est de l'analyse de prose, et elle restera approximative. La regle
   * est donc de s'abstenir plutot que d'accuser a tort : une phrase qui
   * nie l'indisponibilite n'en declare pas une. Un faux positif ici
   * pousserait a reecrire une phrase JUSTE pour satisfaire un motif. */
  const NIE = /\bne (?:sont|est) plus\b|\bn'(?:est|sont) plus\b|\bplus gris/i;

  /* Ce qui est REELLEMENT indisponible quelque part : sans effet partout,
     ou absent d'au moins une version. */
  const indispo = new Set(PAR_VERSION.SANS_EFFET);
  for (const v of PAR_VERSION.versions()) {
    for (const a of PAR_VERSION.pourVersion(v).absents) indispo.add(a);
  }

  /* Les noms affiches, rattaches a leur identifiant : une actualite parle
     en francais (« cape », « badge »), pas en identifiants. */
  const parNom = [];
  for (const g of CATALOGUE) {
    for (const m of g.items) parNom.push([m.name || m.nom || m.id, m.id]);
  }

  const faussement = [];
  for (const t of textes) {
    if (!ACCUSE.test(t)) continue;
    if (NIE.test(t)) continue;
    for (const [nom, id] of parNom) {
      if (!nom || nom.length < 4) continue;
      const mot = new RegExp("\\b" + nom.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i");
      if (mot.test(t) && !indispo.has(id)) faussement.push(nom + " (" + id + ")");
    }
  }
  ok(faussement.length === 0,
     faussement.length === 0
       ? "aucune fonction qui marche n'est annoncee comme grisee"
       : "annonces grisees alors qu'elles fonctionnent : " + [...new Set(faussement)].join(", "));

  ok(indispo.size > 0,
     indispo.size + " fonction(s) reellement indisponible(s) : " + [...indispo].join(", "));
}

/* -------------------------------------------------------------------- */
console.log("\n=== Aucune actualite ne dit le client limite a une seule version ===");
{
  const versions = PAR_VERSION.versions();
  const pretendLimite = textes.filter((t) =>
    /verrouill|une seule version|plus de selection d'une version/i.test(t));
  ok(versions.length >= 2,
     versions.length + " versions portees : " + versions.join(", "));
  ok(pretendLimite.length === 0,
     pretendLimite.length === 0
       ? "aucune actualite ne pretend le contraire"
       : "pretend(ent) le client limite : " + pretendLimite.map((t) => t.slice(0, 60)).join(" | "));
}

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
