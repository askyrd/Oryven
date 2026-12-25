"use strict";

/* AUDIT.md avait cesse de suivre, et c'est lui qui sert de registre.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ce fichier garde
 * ------------------------------------------------------------------------
 *
 * AUDIT.md n'est pas un document d'archive : c'est le registre de ce qui a
 * ete passe au crible. Le depot s'en sert comme tel — l'en-tete de
 * `modules-audites.test.js` raisonne dessus noir sur blanc : « Neuf d'entre
 * eux — environ 1 900 lignes — n'avaient aucune mention dans AUDIT.md apres
 * onze audits. »
 *
 * Un registre perime rend cette question insoluble. Il s'etait arrete a la
 * vingtieme passe, le 13 septembre, pendant que SOIXANTE-DIX-HUIT commits
 * atterrissaient. Plus personne ne pouvait dire ce qui avait ete couvert : la
 * passe suivante refait le travail, ou saute une zone en croyant l'avoir
 * vue — et aucun test ne s'en plaignait, parce qu'aucun ne le lisait.
 *
 * ------------------------------------------------------------------------
 * Ce qu'on exige, et ce qu'on n'exige pas
 * ------------------------------------------------------------------------
 *
 * On N'EXIGE PAS une entree par commit. Les messages de commit de ce depot
 * sont deja des comptes rendus complets, et les recopier donnerait deux
 * sources pour une verite — le defaut que ces passes passent leur temps a
 * retirer.
 *
 * On exige que le registre ne DERIVE pas : sa derniere date doit rester
 * proche de celle du dernier commit. Le reproche porte sur le silence
 * prolonge, pas sur le detail.
 *
 * La comparaison se fait entre deux dates du DEPOT — la derniere entree et
 * le dernier commit — et non avec aujourd'hui. Un depot au repos ne derive
 * donc jamais : les deux dates sont figees ensemble.
 */

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

/** Au-dela de ce silence, le registre a cesse de servir. */
const DERIVE_MAX_JOURS = 21;

const audit = fs.readFileSync(path.join(ROOT, "AUDIT.md"), "utf8");

const MOIS = {
  janvier: 0, "fevrier": 1, "février": 1, mars: 2, avril: 3, mai: 4,
  juin: 5, juillet: 6, aout: 7, "août": 7, septembre: 8, octobre: 9,
  novembre: 10, "decembre": 11, "décembre": 11,
};

/** Toutes les dates en clair du registre, du plus ancien au plus recent. */
function datesDuRegistre(texte) {
  const out = [];
  const re = /(\d{1,2})\s+(janvier|f[eé]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[eé]cembre)\s+(\d{4})/gi;
  for (const m of texte.matchAll(re)) {
    const mois = MOIS[m[2].toLowerCase()];
    if (mois === undefined) continue;
    out.push(new Date(Date.UTC(Number(m[3]), mois, Number(m[1]))));
  }
  return out.sort((a, b) => a - b);
}

console.log("");
console.log("=== Le registre suit le depot ===");
{
  const dates = datesDuRegistre(audit);
  ok(dates.length > 10, dates.length + " dates lues dans AUDIT.md");

  const derniereEntree = dates[dates.length - 1];

  /* La date du dernier commit, et non celle d'aujourd'hui : c'est le depot
     qui avance, pas le calendrier. */
  const brut = execSync("git log -1 --format=%cI", { cwd: ROOT, encoding: "utf8" }).trim();
  const dernierCommit = new Date(brut);

  ok(!isNaN(dernierCommit.getTime()), "la date du dernier commit est lisible");

  const jours = Math.floor((dernierCommit - derniereEntree) / 86400000);
  const fmt = (d) => d.toISOString().slice(0, 10);

  console.log("         derniere entree  " + fmt(derniereEntree));
  console.log("         dernier commit   " + fmt(dernierCommit));

  ok(jours <= DERIVE_MAX_JOURS,
     jours <= DERIVE_MAX_JOURS
       ? "derive de " + jours + " jour(s), tolere " + DERIVE_MAX_JOURS
       : "le registre a " + jours + " jours de retard — ajoute une passe a "
         + "AUDIT.md (ce qui a ete couvert, pas le detail : il est dans les "
         + "messages de commit)");

  /* La derive se mesurait sur la date la PLUS RECENTE du document, d'ou
     qu'elle vienne. Or la convention — une date sous le titre de chaque
     passe — avait cesse d'etre tenue : les passes 46 a 49 n'en portaient
     aucune, et ce controle mesurait donc la 35e, vieille de quinze entrees.
     Il restait vert parce qu'elle datait de trois jours, et il aurait rougi
     dix-huit jours plus tard pour une raison sans rapport avec la fraicheur
     du registre.
     C'est la forme habituelle : deux moities qui marchent separement — la
     date existe quelque part, le titre existe quelque part — et plus rien
     qui les tienne ensemble. On exige donc que la DERNIERE passe titree
     porte sa date, ce qui est la seule facon de garantir que la mesure
     ci-dessus parle bien d'elle. */
  const titres = [...audit.matchAll(/^#\s+[^\n]*passe[^\n]*$/gim)];
  const dernierTitre = titres[titres.length - 1];
  ok(dernierTitre !== undefined, "le registre titre au moins une passe");

  if (dernierTitre) {
    const suite = audit.slice(dernierTitre.index + dernierTitre[0].length,
                              dernierTitre.index + dernierTitre[0].length + 200);
    const datee = datesDuRegistre(suite).length > 0;
    ok(datee,
       datee ? "et la derniere passe titree porte bien sa date"
             : "la derniere passe titree n'a pas de date sous son titre — "
               + "la derive ci-dessus mesure alors une entree plus ancienne, "
               + "et ne dit plus rien de la fraicheur du registre");
  }
}

console.log("");
console.log("=== Les passes sont numerotees sans trou ===");
{
  /* Le numero est la seule prise pour s'y reperer. Deux « vingt-et-unieme »
     ou un saut de la vingtieme a la vingt-deuxieme rendraient les renvois
     entre passes faux, et il y en a beaucoup dans ce document. */
  const NOMS = [
    "premiere", "deuxieme", "troisieme", "quatrieme", "cinquieme", "sixieme",
    "septieme", "huitieme", "neuvieme", "dixieme", "onzieme", "douzieme",
    "treizieme", "quatorzieme", "quinzieme", "seizieme", "dix-septieme",
    "dix-huitieme", "dix-neuvieme", "vingtieme", "vingt-et-unieme",
    "vingt-deuxieme", "vingt-troisieme", "vingt-quatrieme", "vingt-cinquieme",
    "vingt-sixieme", "vingt-septieme", "vingt-huitieme", "vingt-neuvieme",
    "trentieme", "trente-et-unieme", "trente-deuxieme", "trente-troisieme",
    "trente-quatrieme", "trente-cinquieme", "trente-sixieme", "trente-septieme", "trente-huitieme", "trente-neuvieme", "quarantieme", "quarante-et-unieme", "quarante-deuxieme", "quarante-troisieme", "quarante-quatrieme", "quarante-cinquieme", "quarante-sixieme", "quarante-septieme", "quarante-huitieme", "quarante-neuvieme", "cinquantieme", "cinquante-et-unieme", "cinquante-deuxieme", "cinquante-troisieme", "cinquante-quatrieme", "cinquante-cinquieme", "cinquante-sixieme", "cinquante-septieme", "cinquante-huitieme", "cinquante-neuvieme", "soixantieme", "soixante-et-unieme", "soixante-deuxieme",
  ];

  /* Sans accents ni casse : le document ecrit « Vingtième », « Dix-neuvième ». */
  const plat = (s) => s.toLowerCase()
    .replace(/[éèê]/g, "e").replace(/[àâ]/g, "a").replace(/[îï]/g, "i")
    .replace(/[ôö]/g, "o").replace(/[ûü]/g, "u");

  const titres = [...audit.matchAll(/^#\s+([^\n]*passe[^\n]*)$/gim)]
    .map((m) => plat(m[1]));

  /* Le document MELANGE deux nomenclatures : ses premieres entrees sont des
     « audits » (« Second audit », « Cinquieme audit »), les suivantes des
     « passes » numerotees. Exiger un nombre minimal de passes supposait une
     uniformite qui n'existe pas — ma premiere version de ce bloc reclamait
     six passes la ou le document en titre quatre, et rougissait sur un
     document parfaitement sain.
     *
     * On ne compte donc plus : on verifie ce qui compte reellement quand on
     * AJOUTE une passe — que la suite numerotee soit continue, sans double,
     * et que la derniere du fichier porte le plus grand numero. */
  ok(titres.length > 0, titres.length + " passe(s) numerotee(s) titree(s)");

  const vues = [];
  for (let i = 0; i < NOMS.length; i++) {
    if (titres.some((t) => t.startsWith(NOMS[i] + " passe"))) vues.push(i + 1);
  }

  ok(vues.length > 0, "numeros reconnus : " + vues.join(", "));

  const trous = [];
  for (let i = 1; i < vues.length; i++) {
    if (vues[i] !== vues[i - 1] + 1) trous.push(vues[i - 1] + " -> " + vues[i]);
  }
  ok(trous.length === 0,
     trous.length === 0
       ? "la suite est continue jusqu'a la " + vues[vues.length - 1] + "e"
       : "trou(s) dans la numerotation : " + trous.join(", "));

  /* Et aucun numero en double : deux passes du meme nom se renvoient l'une
     a l'autre sans qu'on sache laquelle. */
  const doubles = NOMS
    .map((n, i) => ({ n, i, c: titres.filter((t) => t.startsWith(n + " passe")).length }))
    .filter((x) => x.c > 1)
    .map((x) => x.n + " (" + x.c + ")");
  ok(doubles.length === 0,
     doubles.length === 0 ? "et aucun numero en double" : doubles.join(", "));

  /* La DERNIERE passe du fichier porte le plus grand numero.
   *
   * C'est la seule chose qu'on puisse se tromper en ajoutant une entree :
   * la coller au milieu, ou lui donner un numero deja pris plus haut. Les
   * renvois entre passes — ce document en est plein — deviendraient faux
   * sans que rien ne le dise. */
  const dernierTitre = titres[titres.length - 1];
  const plusGrand = vues[vues.length - 1];
  ok(dernierTitre.startsWith(NOMS[plusGrand - 1] + " passe"),
     "la derniere entree du fichier est la " + plusGrand + "e");
}

console.log("");
console.log("--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
