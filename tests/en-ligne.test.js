"use strict";

/* Le compteur de joueurs en ligne, et le quota qu'il ne doit pas brûler.
 *
 * Compter, c'est enumerer les cles de presence : une operation LIST. Sur le
 * plan gratuit, LIST est la ressource la plus rare de toutes — mille par
 * jour, contre cent mille lectures. Un compteur rafraichi toutes les trente
 * secondes par chaque launcher ouvert l'epuiserait en quelques heures, et
 * une fois sature, tout ce qui en depend tombe.
 *
 * Ce fichier verifie donc surtout que le cache EPARGNE le quota, et que la
 * route reste honnete quand l'enumeration echoue.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const src = fs.readFileSync(path.join(ROOT, "tools/license-worker/worker.js"), "utf8");

/* Le worker est un module ES qu'on ne peut pas `require`. On extrait donc la
   fonction et ses deux constantes, et on les exerce avec un KV simule — le
   corps est celui du fichier reel, pas une reecriture. */
function extraire(nom) {
  const i = src.indexOf("async function " + nom + "(");
  if (i < 0) throw new Error("fonction introuvable : " + nom);
  let p = src.indexOf("{", i), n = 0, j = p;
  do { if (src[j] === "{") n++; else if (src[j] === "}") n--; j++; } while (n > 0 && j < src.length);
  return src.slice(i, j);
}

function neuf() {
  const reponses = [];
  const json = (d, s) => { reponses.push({ corps: d, statut: s || 200 }); return reponses[reponses.length - 1]; };
  const ctx = {};
  const code =
    "const PRESENCE_TTL_SEC = 900;\n"
    + src.slice(src.indexOf("const EN_LIGNE_CACHE_MS"), src.indexOf("async function handleEnLigne")) + "\n"
    + extraire("handleEnLigne") + "\n"
    + "ctx.handleEnLigne = handleEnLigne;"
    + "ctx.reset = () => { enLigneCache = { a: 0, valeur: null }; };"
    + "ctx.EN_LIGNE_CACHE_MS = EN_LIGNE_CACHE_MS;"
    + "ctx.LIST_MAX = LIST_MAX;";
  // eslint-disable-next-line no-new-func
  new Function("json", "console", "ctx", code)(json, console, ctx);
  return ctx;
}

/** KV simule qui COMPTE ses enumerations : c'est la mesure qui nous occupe. */
function kv(nbCles, opts) {
  const o = opts || {};
  return {
    lists: 0,
    list(q) {
      this.lists++;
      if (o.leve) throw new Error("KV indisponible");
      const n = Math.min(nbCles, q.limit);
      return {
        keys: Array.from({ length: n }, (_, i) => ({ name: "p:uuid" + i })),
        list_complete: nbCles <= q.limit,
      };
    },
  };
}

/* Le handler est asynchrone : tout ce qui suit vit donc dans une fonction
   qui peut l'attendre. L'ordre des blocs reste celui de la lecture. */
(async () => {

console.log("\n=== Le compte est celui des cles de presence ===");
{
  const ctx = neuf();
  const store = kv(7);
  const r = await ctx.handleEnLigne(null, { PRESENCE: store });

  ok(r.corps.ok === true && r.corps.enLigne === 7, "sept cles -> sept joueurs");
  ok(r.corps.complet === true, "et l'enumeration est complete");
  ok(r.corps.cache === false, "premier appel : pas de cache");
  ok(store.lists === 1, "une seule enumeration");
}

console.log("\n=== Le cache epargne le quota ===");
{
  /* Le point entier de ce test. Cent appels rapproches ne doivent couter
     QU'UNE enumeration : c'est ce qui separe un compteur decoratif d'un
     relais sature. */
  const ctx = neuf();
  const store = kv(3);

  for (let i = 0; i < 100; i++) await ctx.handleEnLigne(null, { PRESENCE: store });

  ok(store.lists === 1, "100 appels -> " + store.lists + " enumeration(s)");

  const r = await ctx.handleEnLigne(null, { PRESENCE: store });
  ok(r.corps.cache === true, "et la reponse se declare servie depuis le cache");
  ok(r.corps.enLigne === 3, "avec la bonne valeur");
}

console.log("\n=== La fenetre de cache tient le quota du plan gratuit ===");
{
  /* Mille LIST par jour. Un isolat qui enumere toutes les EN_LIGNE_CACHE_MS
     fait 86 400 000 / EN_LIGNE_CACHE_MS appels par jour. */
  const ctx = neuf();
  const parJour = 86400000 / ctx.EN_LIGNE_CACHE_MS;

  ok(parJour <= 1000,
     "un isolat fait au plus " + Math.round(parJour) + " enumerations/jour (quota : 1000)");
  ok(parJour <= 800,
     "avec de la marge pour plusieurs isolats (" + Math.round(1000 / parJour)
     + " isolats tiennent dans le quota)");
}

console.log("\n=== Au-dela de la borne, le compte se declare incomplet ===");
{
  /* Paginer multiplierait le cout par le nombre de pages, et personne ne
     lit « 1 000+ » comme un chiffre exact. */
  const ctx = neuf();
  const r = await ctx.handleEnLigne(null, { PRESENCE: kv(5000) });

  ok(r.corps.enLigne === ctx.LIST_MAX, "le compte s'arrete a " + ctx.LIST_MAX);
  ok(r.corps.complet === false, "et se declare incomplet plutot que de mentir");
}

console.log("\n=== Une panne ne devient pas « personne en ligne » ===");
{
  /* « 0 joueur en ligne » est une AFFIRMATION. Une enumeration ratee n'en
     est pas une, et afficher zero ferait croire le launcher desert. */
  const ctx = neuf();
  const bon = kv(12);
  await ctx.handleEnLigne(null, { PRESENCE: bon });          // remplit le cache

  ctx.reset();
  await ctx.handleEnLigne(null, { PRESENCE: kv(12) });        // valeur connue
  const r = await ctx.handleEnLigne(null, { PRESENCE: kv(0, { leve: true }) });

  ok(r.corps.enLigne === 12, "la derniere valeur connue est rendue, pas zero");
  ok(r.corps.cache === true || r.corps.perime === true,
     "et la reponse dit qu'elle n'est pas fraiche");
}

console.log("\n=== Sans valeur connue, la panne se dit ===");
{
  const ctx = neuf();
  const r = await ctx.handleEnLigne(null, { PRESENCE: kv(0, { leve: true }) });

  ok(r.corps.ok === false && r.statut === 503,
     "une panne des le premier appel rend 503, jamais « 0 en ligne »");
}

console.log("\n=== Sans stockage, la route ne pretend rien ===");
{
  const ctx = neuf();
  const r = await ctx.handleEnLigne(null, {});
  ok(r.corps.ok === false && r.statut === 503, "binding absent -> 503");
}

console.log("\n=== La route est declaree et servie ===");
{
  /* Le cablage : une fonction parfaite qu'aucune route n'appelle ne compte
     pas. C'est le defaut recurrent de ce depot. */
  const bloc = src.slice(src.indexOf("const ROUTES = {"), src.indexOf("};", src.indexOf("const ROUTES = {")));
  ok(/"\/v1\/en-ligne":\s*\{[^}]*GET:\s*handleEnLigne/.test(bloc),
     "/v1/en-ligne est declaree en GET vers handleEnLigne");
  ok(/"\/v1\/en-ligne":\s*\{[^}]*lecture:\s*true/.test(bloc),
     "avec le plafond « lecture » : elle ne touche ni Base44 ni Mojang");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;

})();
