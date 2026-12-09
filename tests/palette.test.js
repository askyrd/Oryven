"use strict";

/* La palette de navigation, exercee sur le VRAI balisage.
 *
 * L'enjeu n'est pas qu'elle s'ouvre : c'est que ses destinations restent
 * vraies. Elles sont derivees des boutons .nav du balisage plutot que
 * recopiees, precisement pour qu'une vue ajoutee ou retiree suive toute
 * seule. Ce test verifie que la derivation marche, et qu'aucune destination
 * profonde ne pointe vers une vue qui n'existe pas — un « Memoire allouee »
 * qui mene nulle part serait pire que pas de recherche du tout.
 */

const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const html = fs.readFileSync(path.join(ROOT, "renderer/index.html"), "utf8");
const app = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8");

const dom = new JSDOM(html, { url: "http://localhost/" });
const { document } = dom.window;

/* On rejoue les fonctions de la palette dans le vrai document, sans charger
   tout app.js : celui-ci appelle le pont des sa premiere ligne, et ce test
   ne parle que de recherche. Les corps sont extraits du fichier reel — pas
   reecrits ici, sinon on testerait une copie. */
function extraire(nom) {
  const i = app.indexOf("function " + nom + "(");
  if (i < 0) throw new Error("fonction introuvable : " + nom);
  let p = app.indexOf("{", i), n = 0, j = p;
  do { if (app[j] === "{") n++; else if (app[j] === "}") n--; j++; } while (n > 0 && j < app.length);
  return app.slice(i, j);
}

const bloc = app.slice(app.indexOf("const PAL_PROFONDES"),
                       app.indexOf("let palItems"));

const ctx = { document };
new dom.window.Function("document", "ctx",
  /* L'onglet Securite est reserve aux admins : la palette lit `estAdmin`.
     On l'expose au test par un setter qui partage la meme fermeture. */
  "var estAdmin = true;\n"
  + "ctx.setAdmin = (v) => { estAdmin = v; };\n"
  + bloc + "\n"
  + extraire("palDestinations") + "\n"
  + extraire("palPlat") + "\n"
  + extraire("palChercher") + "\n"
  + extraire("palNomVue") + "\n"
  + "ctx.PAL_PROFONDES = PAL_PROFONDES;"
  + "ctx.palDestinations = palDestinations;"
  + "ctx.palChercher = palChercher;"
  + "ctx.palNomVue = palNomVue;"
)(document, ctx);

/* Session admin pour les blocs « miroir » et « recherche » : l'onglet
   Securite est alors visible, comme apres une licence admin verifiee. */
ctx.setAdmin(true);
document.querySelector('.nav[data-go="security"]').hidden = false;

console.log("\n=== Les vues sont derivees du balisage, pas recopiees ===");
{
  const vuesBalisage = [...document.querySelectorAll(".nav[data-go]")]
    .filter((n) => !n.hidden)   // un onglet masque n'est pas dans la palette
    .map((n) => n.dataset.go);
  const dest = ctx.palDestinations().filter((d) => d.page).map((d) => d.vue);

  ok(vuesBalisage.length >= 8, vuesBalisage.length + " vues dans la barre laterale");
  ok(dest.length === vuesBalisage.length,
     "la palette en propose exactement autant (" + dest.length + ")");
  ok(vuesBalisage.every((v) => dest.includes(v)),
     "et ce sont les memes : " + dest.join(", "));

  /* La derivation doit lire le LIBELLE, pas l'identifiant : chercher
     « Jouer » ne doit pas exiger de connaitre « home ». */
  const jouer = ctx.palDestinations().find((d) => d.vue === "home");
  ok(jouer && /jouer/i.test(jouer.label), "le libelle vient du balisage : " + (jouer && jouer.label));
}

console.log("\n=== Chaque destination profonde mene a une vue reelle ===");
{
  /* Une entree qui pointe vers une vue inexistante mene le joueur dans le
     vide en silence : `go()` ne trouve rien et rien ne se passe. */
  const idsVues = new Set([...document.querySelectorAll(".view")].map((v) => v.id));
  idsVues.add("home");   // l'accueil n'est pas une .view mais reste une cible

  const mortes = ctx.PAL_PROFONDES.filter((d) => !idsVues.has(d.vue));
  for (const m of mortes) console.log("      " + m.label + " -> " + m.vue);
  ok(mortes.length === 0,
     mortes.length ? mortes.length + " destination(s) vers une vue inexistante"
                   : ctx.PAL_PROFONDES.length + " destinations profondes, toutes valides");

  const sansNom = ctx.PAL_PROFONDES.filter((d) => ctx.palNomVue(d.vue) === d.vue);
  ok(sansNom.length === 0,
     sansNom.length ? "vues sans libelle lisible : " + sansNom.map((d) => d.vue).join(", ")
                    : "et toutes nommables pour l'affichage « dans ... »");
}

console.log("\n=== La recherche trouve ce qu'on lui demande ===");
{
  const premier = (q) => {
    const r = ctx.palChercher(q);
    return r.length ? r[0] : null;
  };

  ok(premier("mods") && premier("mods").vue === "mods", "« mods » -> Mods");
  ok(premier("boutique") && premier("boutique").vue === "shop", "« boutique » -> Boutique");
  ok(premier("amis") && premier("amis").vue === "friends", "« amis » -> Amis");

  /* Les reglages caches : c'est LA raison d'etre de la palette. */
  ok(premier("ram") && premier("ram").vue === "options",
     "« ram » mene aux Options : " + (premier("ram") || {}).label);
  ok(premier("plein ecran") && premier("plein ecran").vue === "options",
     "« plein ecran » aussi");
  ok(premier("promo") && premier("promo").vue === "shop",
     "« promo » mene a la Boutique : " + (premier("promo") || {}).label);
}

console.log("\n=== Les accents et la casse ne comptent pas ===");
{
  /* « Memoire » est ecrit sans accent dans le code, mais un joueur tapera
     « mémoire ». Les deux doivent aboutir. */
  const a = ctx.palChercher("MEMOIRE");
  const b = ctx.palChercher("mémoire");
  ok(a.length > 0, "« MEMOIRE » en majuscules trouve quelque chose");
  ok(b.length > 0, "« mémoire » avec accent aussi");
  ok(a.length && b.length && a[0].label === b[0].label,
     "et les deux donnent le meme premier resultat : " + (a[0] || {}).label);
}

console.log("\n=== Le classement prefere le debut du libelle ===");
{
  /* Sans score, un filtre « contient » remonterait n'importe quoi : « ser »
     doit donner Serveurs avant une entree qui contient « ser » au milieu
     d'un autre mot. */
  const r = ctx.palChercher("ser");
  ok(r.length > 0 && r[0].vue === "servers",
     "« ser » propose Serveurs en tete : " + (r[0] || {}).label);

  const vide = ctx.palChercher("");
  ok(vide.length > 0 && vide.length <= 10,
     "une recherche vide propose des suggestions, bornees a 10 (" + vide.length + ")");

  ok(ctx.palChercher("zzzzqqqq").length === 0, "un motif absent ne rend rien");
}

console.log("\n=== Les resultats sont bornes ===");
{
  /* Une liste sans borne deborde la carte et pousse le pied hors de
     l'ecran sur une fenetre courte. */
  for (const q of ["e", "a", "o", ""]) {
    const n = ctx.palChercher(q).length;
    if (n > 10) { ok(false, "« " + q + " » rend " + n + " resultats"); break; }
  }
  ok(["e", "a", "o", ""].every((q) => ctx.palChercher(q).length <= 10),
     "aucune recherche ne depasse 10 resultats");
}

console.log("\n=== Le raccourci ne vole pas la frappe d'un champ ===");
{
  /* La barre oblique ouvre la palette — sauf pendant qu'on tape ailleurs,
     sinon chercher un mod contenant « / » deviendrait impossible. */
  ok(/dansUnChamp/.test(app), "app.js distingue la frappe dans un champ");
  const garde = app.slice(app.indexOf('e.key === "/"'), app.indexOf('e.key === "/"') + 200);
  ok(/!dansUnChamp/.test(garde),
     "et la barre oblique n'ouvre pas quand une saisie est en cours");

  ok(/\(e\.ctrlKey \|\| e\.metaKey\)/.test(app),
     "Ctrl+K fonctionne aussi en Cmd+K");
}

console.log("\n=== La page Securite ne s'offre qu'aux administrateurs ===");
{
  /* Admin : Securite est proposee, comme vue et comme entree profonde. */
  ctx.setAdmin(true);
  document.querySelector('.nav[data-go="security"]').hidden = false;
  const admin = ctx.palDestinations().map((d) => d.vue);
  ok(admin.includes("security"), "admin : la palette propose Securite");
  ok(ctx.palChercher("audit").some((d) => d.vue === "security"),
     "admin : « audit » mene a Securite");

  /* Joueur lambda : l'onglet est masque et aucune entree n'y conduit. */
  ctx.setAdmin(false);
  document.querySelector('.nav[data-go="security"]').hidden = true;
  const lambda = ctx.palDestinations().map((d) => d.vue);
  ok(!lambda.includes("security"), "non-admin : Securite absente de la palette");
  ok(ctx.palChercher("audit").every((d) => d.vue !== "security"),
     "non-admin : « audit » ne mene jamais a Securite");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
