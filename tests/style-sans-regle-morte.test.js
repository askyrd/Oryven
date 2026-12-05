"use strict";
/* ---------------------------------------------------------------------------
   La feuille de style ne range que des elements qui existent.
   ---------------------------------------------------------------------------

   Ce garde est ne d'une regle trouvee a la cinquante-deuxieme passe :

       .mod.locked { cursor: default; border-color: var(--accent-d); }
       .mod-lock   { ... }

   surmontees d'un commentaire au PRESENT — « Ils sont montres actifs et non
   cliquables » — alors que `renderMods` retire ces mods de la liste avant
   de peindre. Aucun element ne pouvait porter ces classes. Du style
   inatteignable sous une explication fausse : qui lisait la feuille pour
   savoir a quoi ressemble un mod permanent obtenait une reponse perimee.

   C'est la forme habituelle du defaut de ce depot — une chaine branchee
   d'un seul cote — vue depuis le CSS. Rien ne la signalait : une regle
   morte ne leve pas, ne ralentit pas, et un navigateur ne s'en plaint
   jamais.

   DEUX CONTROLES, et chacun regarde les deux cotes :

   1. toute classe nommee dans un SELECTEUR doit se retrouver dans le
      document ou dans un script du rendu ;
   2. tout jeton `var(--x)` doit etre defini quelque part dans la feuille —
      un `var()` sans valeur ne colore rien et ne dit rien.

   Les SELECTEURS seulement, jamais les commentaires : la premiere version
   de ce controle lisait `.cols` dans une phrase et `app.js` dans un chemin,
   puis accusait la feuille de garder des regles qu'elle n'a pas. Un garde
   qui epelle au lieu de mesurer est deja le defaut qu'il cherche.
   --------------------------------------------------------------------------- */

const fs = require("fs");
const path = require("path");

const RACINE = path.join(__dirname, "..");
const RENDU = path.join(RACINE, "renderer");

let echecs = 0;
const ok = (cond, msg) => {
  console.log((cond ? "  ok     " : "  ECHEC  ") + msg);
  if (!cond) echecs++;
};

console.log("=== La feuille ne range que des elements qui existent ===");

const css = fs.readFileSync(path.join(RENDU, "style.css"), "utf8");

/* Les scripts et le document, en un seul texte : une classe peut etre
   ecrite dans le HTML, ou posee par el("div", "news-item"). */
const sources = fs.readdirSync(RENDU)
  .filter((f) => /\.(html|js)$/.test(f))
  .map((f) => fs.readFileSync(path.join(RENDU, f), "utf8"))
  .join("\n");

/* ---- Les selecteurs, et rien d'autre ---- */

/* Commentaires retires d'abord : ils citent des classes en prose. */
const sansCommentaires = css.replace(/\/\*[\s\S]*?\*\//g, "");

/* Le texte qui precede chaque `{` est un selecteur — sauf quand il
   commence par `@` (media, keyframes, supports) ou qu'il contient `:` sans
   etre une pseudo-classe, c'est-a-dire une declaration. */
const selecteurs = [];
for (const m of sansCommentaires.matchAll(/([^{}]+)\{/g)) {
  const s = m[1].trim();
  if (!s || s.startsWith("@")) continue;
  selecteurs.push(s);
}

ok(selecteurs.length > 150,
   "selecteurs releves : " + selecteurs.length);

const classes = new Set();
for (const s of selecteurs) {
  for (const m of s.matchAll(/\.(-?[A-Za-z_][A-Za-z0-9_-]*)/g)) classes.add(m[1]);
}

ok(classes.size > 120, "classes distinctes dans les selecteurs : " + classes.size);

/* Une classe est PORTEE si son nom apparait, entier, dans le document ou
   dans un script. Le mot entier : `.on` ne doit pas etre valide par le mot
   « on » d'une phrase anglaise, ni `.news` par « news-item ». */
const porte = (nom) => {
  const motif = new RegExp("(^|[\\s\"'`])" + nom.replace(/[-]/g, "\\-")
                           + "($|[\\s\"'`])", "m");
  return motif.test(sources);
};

const orphelines = [...classes].filter((c) => !porte(c)).sort();

ok(orphelines.length === 0,
   orphelines.length === 0
     ? "aucune regle ne vise une classe que rien ne porte"
     : "classes rangees par la feuille que rien ne porte : " + orphelines.join(", "));

/* ---- Les jetons ---- */

console.log("\n=== Aucun var() sans valeur ===");

const definis = new Set(
  [...css.matchAll(/^\s*(--[A-Za-z0-9-]+)\s*:/gm)].map((m) => m[1]));
const utilises = new Set(
  [...css.matchAll(/var\(\s*(--[A-Za-z0-9-]+)/g)].map((m) => m[1]));

/* Un jeton peut aussi etre POSE PAR LE SCRIPT, sur un element precis :
   `--px`/`--py` suivent le pointeur (parallaxe du fond), `--theme-a` est
   la teinte du theme equipe, posee sur le rail. La premiere version de ce
   garde ne lisait que la feuille et les declarait « jamais definis » — elle
   accusait la feuille d'un manque qui n'en etait pas un. On releve donc
   les `setProperty("--x", ...)` des sources avant de conclure. */
const posesParScript = new Set(
  [...sources.matchAll(/setProperty\(\s*["'`](--[A-Za-z0-9-]+)["'`]/g)].map((m) => m[1]));

ok(definis.size > 20, "jetons definis dans la feuille : " + definis.size);
ok(posesParScript.size > 0,
   "jetons poses par le script : " + [...posesParScript].sort().join(", "));
ok(utilises.size > 20, "jetons utilises : " + utilises.size);

const sansValeur = [...utilises]
  .filter((j) => !definis.has(j) && !posesParScript.has(j)).sort();
ok(sansValeur.length === 0,
   sansValeur.length === 0
     ? "chaque var() renvoie a un jeton defini"
     : "jetons utilises et jamais definis : " + sansValeur.join(", "));

/* Un jeton defini que personne n'emploie n'est pas une panne — c'est une
   reserve. On le DIT sans echouer : le signaler aide a le retirer quand il
   n'a plus de raison, l'interdire ferait tomber la suite sur un choix de
   style. Les jetons du script (il en pose a la volee sur .hero) sont
   cherches dans les sources avant d'etre appeles inutilises. */
const inutilises = [...definis]
  .filter((j) => !utilises.has(j) && !sources.includes(j)).sort();
console.log("  note   jetons definis et jamais lus : "
            + (inutilises.length ? inutilises.join(", ") : "aucun"));

console.log("\n--- Erreurs ---");
console.log(echecs === 0 ? "  aucune" : "  " + echecs);
process.exit(echecs === 0 ? 0 : 1);
