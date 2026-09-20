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
