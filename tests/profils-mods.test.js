"use strict";

/* Les profils de mods : des jeux de reglages nommes.
 *
 * ------------------------------------------------------------------------
 * Ce qu'ils resolvent
 * ------------------------------------------------------------------------
 *
 * Les reglages de mods sont UNIQUES — une carte `mods`, une disposition
 * `modsHud`. On ne joue pourtant pas en PvP comme en survie : le compteur de
 * coups et les clics par seconde n'ont rien a faire dans une partie
 * tranquille, et la disposition qui convient a l'une encombre l'autre.
 *
 * Sans profils, changer de facon de jouer demande de recocher une quinzaine
 * de cases et de redeplacer autant de blocs, dans les deux sens, a chaque
 * fois. Ce qui revient a ne pas le faire.
 *
 * ------------------------------------------------------------------------
 * Ce que ces tests gardent
 * ------------------------------------------------------------------------
 *
 * Les deux pieges d'une fonction de ce genre :
 *
 *   - un profil qui reste une FENETRE sur les reglages courants au lieu
 *     d'une photo. Cocher une case apres l'avoir applique le modifierait en
 *     silence, et le joueur decouvrirait son profil change au retour ;
 *
 *   - une application qui FUSIONNE au lieu de remplacer. Un profil « PvP »
 *     applique apres avoir teste quinze mods ne donnerait alors pas la meme
 *     partie que le meme profil applique a froid — et c'est justement cette
 *     reproductibilite qu'on vient chercher.
 */

const fs = require("fs");
const path = require("path");
const { sansCommentaires } = require("./helpers/code-seul");
const ROOT = path.resolve(__dirname, "..");

const P = require(ROOT + "/core/ProfilsMods");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

function cfgDepart() {
  return {
    mods: { fps: true, coords: true, zoom: false },
    modsHud: { fps: { x: 10, y: 20 }, coords: { x: 30, y: 40, c: 0x00FF00 } },
  };
}

console.log("\n=== Enregistrer prend une photo, pas une reference ===");
{
  const cfg = cfgDepart();
  const r = P.enregistrer(cfg, "PvP");
  ok(r.ok, "profil enregistre : " + JSON.stringify(r));

  /* On change les reglages APRES. Un profil qui partagerait les objets
     suivrait le changement — c'est le piege principal. */
  cfg.mods.zoom = true;
  cfg.mods.fps = false;
  cfg.modsHud.fps.x = 999;
  cfg.modsHud.nouveau = { x: 1, y: 1 };

  const photo = P.lire(cfg)["PvP"];
  ok(photo.mods.fps === true, "la bascule enregistree n'a pas suivi : " + photo.mods.fps);
  ok(photo.mods.zoom === false, "ni celle qu'on a allumee apres");
  ok(photo.hud.fps.x === 10, "ni la position : " + photo.hud.fps.x);
  ok(!("nouveau" in photo.hud), "ni un bloc place depuis");
}

console.log("\n=== Appliquer REMPLACE, sans fusionner ===");
{
  const cfg = cfgDepart();
  P.enregistrer(cfg, "Survie");

  /* On part ailleurs : d'autres mods, d'autres positions. */
  cfg.mods = { zoom: true, cps: true };
  cfg.modsHud = { zoom: { x: 5, y: 5 } };

  const r = P.appliquer(cfg, "Survie");
  ok(r.ok, "profil applique");
  ok(cfg.mods.fps === true && cfg.mods.coords === true,
     "les reglages du profil sont revenus");
  ok(!("cps" in cfg.mods),
     "et ceux d'apres ont disparu : " + Object.keys(cfg.mods).join(", "));
  ok(!("zoom" in cfg.modsHud) && cfg.modsHud.fps.x === 10,
     "la disposition aussi : " + JSON.stringify(cfg.modsHud));
  ok(cfg.modsProfilActif === "Survie", "et le profil actif est retenu");
}

console.log("\n=== La couleur voyage avec la position ===");
{
  const cfg = cfgDepart();
  P.enregistrer(cfg, "Couleurs");
  cfg.modsHud = {};
  P.appliquer(cfg, "Couleurs");
  ok(cfg.modsHud.coords && cfg.modsHud.coords.c === 0x00FF00,
     "la teinte est revenue : " + JSON.stringify(cfg.modsHud.coords));
}

console.log("\n=== Les noms qu'on refuse ===");
{
  const cfg = cfgDepart();
  for (const [quoi, nom] of [
    ["vide", ""],
    ["des espaces seuls", "   "],
    ["trop long", "a".repeat(25)],
    ["avec un chemin", "../evasion"],
    ["avec une accolade", "{}"],
    ["avec un saut de ligne", "PvP\nSurvie"],
    ["pas une chaine", 42],
    ["nul", null],
  ]) {
    const r = P.enregistrer(cfg, nom);
    ok(!r.ok, quoi + " : refuse (" + (r.error || "?") + ")");
  }
  ok(Object.keys(P.lire(cfg)).length === 0, "et aucun n'a ete cree");

  /* Ceux qu'on accepte : un nom lisible, accents et espaces compris. */
  for (const nom of ["PvP", "Arene PvP", "Survie tranquille", "Hypixel Skyblock", "L'ile"]) {
    const r = P.enregistrer(cfg, nom);
    ok(r.ok, "« " + nom + " » : accepte");
  }
}

console.log("\n=== Un nom deja pris ecrase, plutot que de refuser ===");
{
  const cfg = cfgDepart();
  P.enregistrer(cfg, "PvP");
  cfg.mods = { cps: true };
  const r = P.enregistrer(cfg, "PvP");
  ok(r.ok, "reenregistrer sous le meme nom fonctionne");
  ok(P.lire(cfg)["PvP"].mods.cps === true,
     "et c'est bien le nouvel etat qui est garde");
  ok(Object.keys(P.lire(cfg)).length === 1, "sans creer de doublon");
}

console.log("\n=== Le nombre de profils est borne ===");
{
  const cfg = cfgDepart();
  for (let i = 0; i < P.MAX_PROFILS; i++) {
    ok(P.enregistrer(cfg, "Profil " + i).ok === true, "profil " + i + " accepte");
  }
  const r = P.enregistrer(cfg, "Un de trop");
  ok(!r.ok, "au-dela du plafond : refuse (" + r.error + ")");

  /* Mais ecraser un profil EXISTANT reste possible au plafond : sinon on ne
     pourrait plus modifier ses propres profils sans en supprimer un. */
  ok(P.enregistrer(cfg, "Profil 0").ok === true,
     "ecraser un profil existant reste possible au plafond");
}

console.log("\n=== Supprimer oublie l'etiquette, pas les reglages ===");
{
  const cfg = cfgDepart();
  P.enregistrer(cfg, "PvP");
  P.appliquer(cfg, "PvP");

  const avant = JSON.stringify(cfg.mods);
  const r = P.supprimer(cfg, "PvP");
  ok(r.ok, "profil supprime");
  ok(JSON.stringify(cfg.mods) === avant,
     "les reglages en cours n'ont pas bouge");
  ok(cfg.modsProfilActif === null, "et plus aucun profil n'est actif");

  ok(!P.supprimer(cfg, "PvP").ok, "supprimer deux fois : refuse");
  ok(!P.appliquer(cfg, "Fantome").ok, "appliquer un inconnu : refuse");
}

console.log("\n=== Trois noms que l'objet JavaScript avalait ===");
{
  /* Le nom d'un profil est ce que le joueur TAPE, et trois de ces noms ne
     sont pas des clefs sur un objet ordinaire.

     `profils["__proto__"] = {...}` ne range rien : il remplace le prototype.
     `JSON.stringify` n'ecrivant que les proprietes propres, le profil
     s'enregistrait avec un `{ ok: true }`, un fichier reecrit, un message de
     reussite — et rien sur le disque. C'est le defaut dont ce depot porte la
     signature : une reussite annoncee pour un travail non fait. */
  const cfg = cfgDepart();
  cfg.mods = { fps: true, zoom: false };
  cfg.modsHud = { fps: { x: 7, y: 9 } };

  const r = P.enregistrer(cfg, "__proto__");
  ok(r.ok === true, "le nom est accepte");

  /* La seule verification qui compte : ce que le disque retiendra. */
  const ecrit = JSON.stringify(cfg.modsProfils);
  ok(/__proto__/.test(ecrit), "et il est VRAIMENT range : " + ecrit);

  const relu = JSON.parse(JSON.stringify(cfg));
  const l = P.liste(relu);
  ok(l.profils.length === 1 && l.profils[0].nom === "__proto__",
     "il survit a l'aller-retour par le fichier");
  ok(l.actif === "__proto__", "et reste marque actif");

  const a = P.appliquer(relu, "__proto__");
  ok(a.ok === true && a.mods.fps === true && a.hud.fps.x === 7,
     "il s'applique comme les autres");

  /* Et rien n'a fuit sur le prototype commun : c'est tout l'objet du
     changement, et une regression ici contaminerait tout le processus. */
  ok(({}).fps === undefined && ({}).mods === undefined,
     "aucune propriete n'a atteint Object.prototype");
}

console.log("\n=== Un nom herite n'est pas un profil existant ===");
{
  /* `appliquer` posait sa question autrement que ses deux voisines : `if (!p)`
     apres une lecture indexee, la ou `enregistrer` et `supprimer` demandent
     `hasOwnProperty`. Sur un objet ordinaire, `profils["constructor"]` rend
     une fonction : le profil inexistant passait pour present, et la ligne
     suivante LEVAIT sur son `hud` absent. Une exception dans un gestionnaire
     IPC, la ou le module a une reponse prevue. */
  const cfg = { modsProfils: { PvP: { mods: {}, hud: {} } } };

  for (const nom of ["constructor", "__proto__", "toString", "valueOf",
                     "hasOwnProperty", "isPrototypeOf"]) {
    let r;
    let leve = null;
    try { r = P.appliquer(cfg, nom); } catch (e) { leve = e; }

    ok(leve === null, "appliquer(" + nom + ") ne leve pas"
       + (leve ? " — " + leve.message : ""));
    ok(r && r.ok === false && r.error === "profil inconnu",
       "  et repond « profil inconnu » : " + JSON.stringify(r));

    let rs;
    try { rs = P.supprimer(cfg, nom); } catch (e) { rs = { leve: e.message }; }
    ok(rs && rs.ok === false, "  supprimer(" + nom + ") refuse de meme");
  }

  ok(P.liste(cfg).profils.length === 1, "et le vrai profil est intact");

  /* Ce que les assertions ci-dessus ne prouvent PAS, et il faut le dire :
     elles passent aussi avec l'ancien `if (!p)`, parce que la carte rendue par
     `lire` n'a plus de prototype — plus rien a heriter, donc plus rien a
     confondre. C'est ce changement-la qui porte le comportement.

     Reste que les trois fonctions doivent poser la MEME question : un lecteur
     ne devrait pas avoir a remonter jusqu'a `Object.create(null)` pour savoir
     si `appliquer` est sur ses pieds, et un jour ou `lire` changerait de forme,
     l'asymetrie ferait revenir l'exception. C'est cette symetrie qu'on garde
     ici, et elle se lit sur le texte. */
  const code = sansCommentaires(
    fs.readFileSync(path.join(__dirname, "..", "core", "ProfilsMods.js"), "utf8"));
  const questions = (code.match(/porte\(profils, v\.nom\)/g) || []).length;
  ok(questions === 3,
     "enregistrer, appliquer et supprimer demandent tous les trois "
     + "l'appartenance reelle (" + questions + ")");
  ok(!/const p = profils\[v\.nom\];\s*if \(!p\)/.test(code),
     "et aucune ne conclut l'existence d'une lecture indexee");
}

console.log("\n=== Une entree nommee __proto__ dans les reglages eux-memes ===");
{
  /* La meme cause, un etage plus bas. `Object.assign({}, src)` ecrit par
     affectation, donc declenche le setter `__proto__` : une bascule ou une
     position portant ce nom — ce que `JSON.parse` sait produire des qu'on a
     edite config.json a la main — disparaissait de la photo sans un mot.

     Un identifiant de mod ne s'appelle pas ainsi dans notre catalogue. Mais
     une copie qui perd une entree selon son nom est une copie qui ment, et
     c'est le genre de perte qu'on ne rattache jamais a sa cause. */
  const cfg = JSON.parse('{"mods":{"fps":true,"__proto__":true},'
                       + '"modsHud":{"__proto__":{"x":4,"y":5}}}');

  ok(Object.prototype.hasOwnProperty.call(cfg.mods, "__proto__"),
     "le depart porte bien l'entree, comme apres un JSON.parse");

  ok(P.enregistrer(cfg, "PvP").ok === true, "l'enregistrement reussit");
  const ecrit = JSON.stringify(cfg.modsProfils.PvP);
  ok((ecrit.match(/__proto__/g) || []).length === 2,
     "la bascule ET la position sont dans la photo : " + ecrit);

  const relu = JSON.parse(JSON.stringify(cfg));
  relu.mods = {};
  relu.modsHud = {};
  const a = P.appliquer(relu, "PvP");
  ok(Object.prototype.hasOwnProperty.call(a.mods, "__proto__"),
     "et elles reviennent a l'application");
  ok(a.hud["__proto__"] && a.hud["__proto__"].x === 4,
     "la position avec ses coordonnees : " + JSON.stringify(a.hud));

  ok(({}).x === undefined && ({}).fps === undefined,
     "sans rien poser sur Object.prototype");
}

console.log("\n=== Un profil invisible ne contourne pas la borne ===");
{
  /* Consequence de la meme cause : `Object.keys` ne voyait pas le profil
     range sous `__proto__`. La limite comptait donc un profil de moins, et le
     joueur pouvait la depasser d'un cran — un cran sur douze, mais la barre
     deborde quand meme. */
  const cfg = cfgDepart();
  ok(P.enregistrer(cfg, "__proto__").ok === true, "le premier passe");
  for (let i = 1; i < P.MAX_PROFILS; i++) {
    ok(P.enregistrer(cfg, "Profil " + i).ok === true, "profil " + i + " accepte");
  }
  const trop = P.enregistrer(cfg, "Un de trop");
  ok(trop.ok === false && /trop de profils/.test(trop.error),
     "et le treizieme est refuse : " + (trop.error || "accepte !"));
}

console.log("\n=== La longueur se compte en caracteres ===");
{
  /* `.length` compte des unites de code : une lettre hors du plan de base en
     vaut deux, alors que l'expression reguliere, en mode `u`, compte des
     caracteres. Les deux bornes se contredisaient, et c'est la plus sourde
     qui parlait au joueur — « nom trop long » pour treize lettres, sous une
     limite affichee a vingt-quatre. */
  const astrale = "\u{1D400}";                      // A mathematique gras
  ok([...astrale].length === 1 && astrale.length === 2,
     "la lettre d'essai vaut bien un caractere pour deux unites de code");

  ok(P.validerNom(astrale.repeat(13)).ok === true,
     "treize de ces lettres sont acceptees");
  ok(P.validerNom(astrale.repeat(24)).ok === true,
     "vingt-quatre aussi — la borne annoncee est la borne appliquee");
  ok(P.validerNom(astrale.repeat(25)).ok === false,
     "vingt-cinq non");
  ok(P.validerNom("a".repeat(25)).ok === false,
     "et rien n'a change pour les lettres latines");
}

console.log("\n=== Une configuration abimee ne fait rien tomber ===");
{
  /* config.json peut avoir ete edite a la main, ou ecrit par une version
     anterieure. Lire doit rendre ce qui est exploitable et ignorer le reste,
     jamais lever : une exception ici emporterait le demarrage du launcher. */
  for (const abime of [
    { modsProfils: null },
    { modsProfils: [] },
    { modsProfils: "PvP" },
    { modsProfils: { PvP: null } },
    { modsProfils: { PvP: { mods: "oui", hud: 3 } } },
    { modsProfils: { "../evasion": { mods: {}, hud: {} } } },
    {},
  ]) {
    let r;
    try { r = P.liste(abime); } catch (e) { r = { leve: String(e && e.message) }; }
    ok(!r.leve, JSON.stringify(abime).slice(0, 46) + " : lu sans lever");
  }

  const recupere = P.liste({ modsProfils: { PvP: { mods: "oui", hud: 3 } } });
  ok(recupere.profils.length === 1 && recupere.profils[0].actifs === 0,
     "une entree abimee est ramenee a du vide, pas rejetee");
  ok(P.liste({ modsProfils: { "../evasion": { mods: {}, hud: {} } } }).profils.length === 0,
     "un nom invalide en fichier est ignore a la lecture");
}

console.log("\n=== Le compte affiche est celui des mods ACTIFS ===");
{
  /* Une carte peut porter quarante entrees dont deux a true. Annoncer « 40 »
     serait un chiffre faux au moment precis ou il sert a choisir. */
  const cfg = { mods: { a: true, b: false, c: true, d: false }, modsHud: {} };
  P.enregistrer(cfg, "Deux");
  const l = P.liste(cfg);
  ok(l.profils[0].actifs === 2,
     "deux actifs sur quatre entrees : " + l.profils[0].actifs);
  ok(l.actif === "Deux", "et le profil enregistre devient l'actif");
}

console.log("\n=== La chaine jusqu'a l'interface ===");
{
  const main = fs.readFileSync(ROOT + "/main.js", "utf8");
  const preload = fs.readFileSync(ROOT + "/preload.js", "utf8");
  const app = fs.readFileSync(ROOT + "/renderer/app.js", "utf8");
  const html = fs.readFileSync(ROOT + "/renderer/index.html", "utf8");

  for (const canal of ["mods-profils", "mods-profil-enregistrer",
                       "mods-profil-appliquer", "mods-profil-supprimer"]) {
    ok(main.includes('ipcMain.handle("' + canal + '"'), canal + " : traite cote launcher");
    ok(preload.includes('invoke("' + canal + '"'), canal + " : expose par le pont");
  }

  ok(/eg\.modsProfils\(\)/.test(app) && /eg\.modsProfilApply\(/.test(app),
     "l'interface les lit et les applique");
  ok(/id="modProfils"/.test(html), "et la barre existe dans le balisage");

  /* Appliquer change des cases que l'interface affiche DEJA : sans signal,
     l'ecran garderait l'ancien etat jusqu'au prochain changement de vue, et
     le joueur croirait que rien ne s'est passe. */
  const bloc = main.slice(main.indexOf('ipcMain.handle("mods-profil-appliquer"'),
                          main.indexOf('ipcMain.handle("mods-profil-supprimer"'));
  ok(/webContents\.send\("mods-changed"/.test(bloc),
     "l'interface est prevenue apres une application");
  ok(/cfg = await eg\.cfgGet\(\)/.test(app),
     "et elle RELIT la configuration plutot que de deviner ce qu'elle contient");
}

/* ===================================================================== */
/* Et l'interface, montee pour de vrai                                   */
/* ===================================================================== */

const { JSDOM } = require("jsdom");
process.on("unhandledRejection", () => { /* juges via `erreurs` */ });

(async () => {
  console.log("\n=== La barre, telle qu'un joueur la voit ===");

  const appels = [];
  const etat = {
    actif: "PvP",
    profils: [
      { nom: "PvP", actifs: 7, places: 3 },
      { nom: "Survie", actifs: 2, places: 1 },
    ],
  };

  const base = {
    cfgGet: async () => ({
      authMode: "offline", mods: {}, servers: [],
      account: { name: "Askyrd", mode: "offline" }, lastVersion: "1.8.9",
    }),
    cfgSet: async () => ({}),
    appInfo: async () => ({ version: "test" }),
    modCatalog: async () => require(ROOT + "/core/mod-catalog.json"),
    modsVersions: async () => require(ROOT + "/core/ModsParVersion").table(),
    modsProfils: async () => etat,
    modsProfilApply: async (nom) => { appels.push(["appliquer", nom]); return { ok: true, nom }; },
    modsProfilSave: async (nom) => { appels.push(["enregistrer", nom]); return { ok: true, nom }; },
    walletGet: async () => ({ balance: 0, playtime: { totalMs: 0 }, collection: {} }),
    shopMeta: async () => ({ categories: [], styles: [], rarities: [] }),
    shopIcons: async () => ({}),
    shopList: async () => [],
    licenseStatus: async () => ({ ok: true, applicable: false, licensed: true }),
    versionsList: async () => ({ ok: true, versions: [] }),
  };
  const eg = new Proxy(base, { get: (t, k) =>
    k in t ? t[k] : (typeof k === "string" ? async () => ({ ok: true }) : undefined) });

  const html = fs.readFileSync(path.join(ROOT, "renderer/index.html"), "utf8");
  const dom = new JSDOM(html, {
    runScripts: "outside-only", pretendToBeVisual: true, url: "http://localhost/",
    beforeParse(w) {
      w.eg = eg;
      w.navigator.clipboard = { writeText: async () => {} };
      w.onerror = () => {};
    },
  });
  const w = dom.window;
  const erreurs = [];
  w.console.error = (...a) => erreurs.push(a.join(" "));
  w.addEventListener("error", (e) => erreurs.push(e.message));
  if (typeof w.matchMedia !== "function") {
    w.matchMedia = () => ({
      matches: false, addEventListener() {}, removeEventListener() {},
      addListener() {}, removeListener() {},
    });
  }
  try {
    w.eval(fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8"));
  } catch (e) {
    erreurs.push("chargement: " + e.message);
  }
  await new Promise((r) => setTimeout(r, 400));

  const chips = [...w.document.querySelectorAll("#modProfils .profil")];
  ok(chips.length === 3,
     "deux profils et le bouton d'enregistrement : " + chips.length + " pastilles");

  const noms = chips.map((c) => c.textContent);
  ok(noms[0].includes("PvP") && noms[0].includes("7"),
     "le profil porte son nom et son compte d'actifs : " + noms[0]);
  ok(chips[0].classList.contains("on"),
     "l'actif est marque");
  ok(!chips[1].classList.contains("on"), "et l'autre non");

  chips[1].dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 300));
  ok(appels.some((a) => a[0] === "appliquer" && a[1] === "Survie"),
     "un clic applique le profil : " + JSON.stringify(appels));

  console.log("\n--- Erreurs ---");
  console.log(erreurs.length ? erreurs.map((e) => "  " + e).join("\n") : "  aucune");
  ok(erreurs.length === 0, "aucune erreur pendant le scenario");

  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exit(fails ? 1 : 0);
})().catch((e) => {
  console.log("  ECHEC  scenario rompu : " + (e && e.stack || e));
  process.exit(1);
});
