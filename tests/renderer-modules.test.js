"use strict";

/* Resolution des modules ES du renderer.
 *
 * Ce test existe a cause d'un bug reel et particulierement sournois :
 * character-viewer.js importait « ../vendor/three.module.min.js » alors que
 * three.js vit dans renderer/vendor/. Depuis renderer/character-viewer.js,
 * « ../vendor/ » designe la RACINE du depot, ou il n'y a rien.
 *
 * Pourquoi c'etait invisible :
 *
 *  - a la lecture, « ../vendor/ » ressemble a un chemin plausible ;
 *  - aucun test ne chargeait le renderer, donc rien ne l'exercait ;
 *  - locker-bridge.js importe character-viewer.js STATIQUEMENT, si bien
 *    qu'un seul chemin faux fait echouer tout le graphe de modules au
 *    chargement — window.lockerInit n'etait alors meme pas defini ;
 *  - app.js appelait window.lockerInit dans un try/catch dont le message
 *    annonce « Apercu 3D indisponible sur cet appareil ». Le symptome
 *    accusait donc le materiel du joueur pour une faute de chemin.
 *
 * Verifier la resolution des specificateurs coute trois lignes et rattrape
 * toute la famille. */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const RENDERER = path.join(ROOT, "renderer");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* Import statique en tete de ligne, ou import() dynamique. On ne retient que
   les specificateurs relatifs : eux seuls designent un fichier du depot. */
const SPEC = /(?:^import[^"']*|import\()\s*["'](\.[^"']+)["']/gm;

console.log("\n=== Chaque import relatif designe un fichier existant ===");
{
  let trouves = 0;

  /* Le graphe ENTIER, vendor compris — et c'est la le point.
   *
   * Ce test ne parcourait que renderer/*.js. Or three.js est livre en deux
   * fichiers depuis quelques versions : three.module.min.js importe
   * ./three.core.min.js, et seul le premier avait ete copie dans vendor/.
   * Le noyau manquait donc, TOUT le graphe echouait au chargement,
   * window.lockerInit n'etait jamais defini, et l'onglet Cosmetiques
   * annoncait « Apercu 3D indisponible (module non charge) ».
   *
   * Le test passait au vert pendant ce temps : il ne regardait pas la ou le
   * lien etait casse. Un import qu'on n'examine pas est un import qui n'est
   * pas verifie, quel que soit le dossier ou il vit. */
  function fichiersJs(dossier) {
    const out = [];
    for (const e of fs.readdirSync(dossier, { withFileTypes: true })) {
      const complet = path.join(dossier, e.name);
      if (e.isDirectory()) out.push(...fichiersJs(complet));
      else if (e.name.endsWith(".js")) out.push(complet);
    }
    return out;
  }

  for (const complet of fichiersJs(RENDERER)) {
    const src = fs.readFileSync(complet, "utf8");
    const dossier = path.dirname(complet);
    const nom = path.relative(RENDERER, complet).replace(/\\/g, "/");

    for (const m of src.matchAll(SPEC)) {
      trouves++;
      const spec = m[1];
      /* Resolu depuis le fichier qui importe, pas depuis renderer/ : un
         import de vendor/ designe un voisin de vendor/, pas de la racine. */
      const cible = path.resolve(dossier, spec);
      ok(fs.existsSync(cible), nom + " -> " + spec);
    }
  }

  /* Sans cette garde, supprimer tous les imports rendrait le test vert :
     il ne verifierait plus rien tout en affichant « tout passe ». */
  ok(trouves >= 3, "des imports ont bien ete examines : " + trouves);

  /* Le noyau de three, nommement. Le controle ci-dessus l'attrape deja, mais
     une assertion qui le NOMME dit a celui qui la lira un jour ce qui s'est
     reellement casse, et pourquoi les deux fichiers doivent voyager
     ensemble. */
  const noyau = path.join(RENDERER, "vendor", "three.core.min.js");
  const entree = path.join(RENDERER, "vendor", "three.module.min.js");
  if (fs.existsSync(entree)) {
    ok(fs.existsSync(noyau),
       "three.core.min.js accompagne three.module.min.js — ils sont livres par paire");
  }
}

console.log("\n=== Le viewer est cable de bout en bout ===");
{
  const html = fs.readFileSync(path.join(RENDERER, "index.html"), "utf8");
  const app = fs.readFileSync(path.join(RENDERER, "app.js"), "utf8");
  const bridge = fs.readFileSync(path.join(RENDERER, "locker-bridge.js"), "utf8");

  /* Le pont DOIT etre charge en module : sans type="module", les import y
     sont une erreur de syntaxe et rien ne s'execute. */
  ok(/<script\s+type="module"\s+src="locker-bridge\.js">/.test(html),
     "locker-bridge.js est charge avec type=\"module\"");

  ok(/id="lockerCanvas"/.test(html), "le canvas du viewer existe dans la page");

  // Les trois fonctions que le pont expose, et qu'app.js appelle.
  for (const fn of ["lockerInit", "lockerShowCosmetic"]) {
    ok(new RegExp("window\\." + fn + "\\s*=").test(bridge), fn + " est expose par le pont");
    ok(new RegExp("window\\." + fn).test(app), fn + " est appele par l'interface");
  }
}

console.log("\n=== Une panne de module ne s'affiche plus comme une panne materielle ===");
{
  const app = fs.readFileSync(path.join(RENDERER, "app.js"), "utf8");

  /* Les deux causes doivent etre distinguees : un module non charge est un
     bug de notre cote, WebGL absent est une limite de la machine. Les
     confondre envoie chercher au mauvais endroit — c'est exactement ce qui
     s'est produit. */
  ok(/typeof window\.lockerInit !== "function"/.test(app),
     "le cas « module non charge » est teste separement");
  ok(/module non charge/.test(app),
     "et son message le dit, au lieu d'accuser l'appareil");

  /* La cause reelle doit atterrir dans le journal, pas etre avalee.

     Commentaires retires d'abord : ce fichier est abondamment commente, et
     une fenetre mesuree en caracteres compterait surtout de la prose — le
     bloc vise en contient a lui seul deux cents. */
  const code = app.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const bloc = code.slice(code.indexOf("async function ensureLockerViewer"));
  ok(/catch \(e\)[\s\S]{0,120}pushLog/.test(bloc),
     "l'erreur reelle est journalisee, pas silencieuse");
}

console.log("\n=== Chaque categorie du catalogue a un placement dedie ===");
{
  /* Le viewer ne connaissait que quatre emplacements sur quatorze ; les dix
     autres tombaient dans le cas par defaut et s'affichaient tous a plat
     devant le torse. Une cape, un compagnon et une trainee de pas donnaient
     donc exactement le meme apercu — ce qui vide l'apercu de son interet.

     Ce test lie les deux fichiers : ajouter une categorie au catalogue sans
     lui donner de place ici redevient visible. */
  const cat = fs.readFileSync(path.join(ROOT, "core/CosmeticCatalog.js"), "utf8");
  const viewer = fs.readFileSync(path.join(RENDERER, "character-viewer.js"), "utf8");

  const slots = [...new Set([...cat.matchAll(/slot: *"([a-z]+)"/g)].map((m) => m[1]))].sort();
  ok(slots.length >= 10, "le catalogue expose bien des emplacements : " + slots.length);

  const debut = viewer.indexOf("const PLACEMENTS");
  const bloc = viewer.slice(debut, viewer.indexOf("PLACEMENT_DEFAUT"));
  ok(debut >= 0, "la table de placements existe");

  const places = new Set([...bloc.matchAll(/^ {2}([a-z]+):/gm)].map((m) => m[1]));
  const manquants = slots.filter((s) => !places.has(s));
  ok(manquants.length === 0,
     manquants.length ? "sans placement : " + manquants.join(", ")
                      : "les " + slots.length + " emplacements sont places");

  /* Un placement par defaut doit subsister : une categorie ajoutee au
     catalogue et oubliee ici doit s'afficher quelque part, pas disparaitre. */
  ok(/PLACEMENT_DEFAUT/.test(viewer), "un placement par defaut existe malgre tout");
}

console.log("\n=== Le skin suit le compte connecte ===");
{
  const viewer = fs.readFileSync(path.join(RENDERER, "character-viewer.js"), "utf8");
  const bridge = fs.readFileSync(path.join(RENDERER, "locker-bridge.js"), "utf8");
  const app = fs.readFileSync(path.join(RENDERER, "app.js"), "utf8");

  ok(/setTexture\(/.test(viewer), "le personnage sait changer de texture");

  /* Sans needsUpdate, three.js resservirait la texture deja televersee au
     GPU : le modele garderait l'ancien skin alors que tout parait correct
     cote JavaScript. Panne muette, donc verifiee. */
  const st = viewer.slice(viewer.indexOf("setTexture(texture)"));
  ok(/needsUpdate = true/.test(st.slice(0, 400)),
     "needsUpdate est pose (sinon le GPU garde l'ancienne image)");

  ok(/window\.lockerSetSkin\s*=/.test(bridge), "le pont expose lockerSetSkin");
  ok(/dispose\(\)/.test(bridge.slice(bridge.indexOf("lockerSetSkin"))),
     "l'ancienne texture est liberee (elle vit hors du ramasse-miettes)");

  /* Le viewer ne s'initialise qu'une fois : sans rappel apres connexion, un
     joueur ayant ouvert la boutique avant de se connecter garderait le skin
     par defaut toute la session. */
  const appels = (app.match(/syncLockerSkin\(\);/g) || []).length;
  ok(appels >= 2,
     "le skin est resynchronise apres connexion ET restauration : " + appels);
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
