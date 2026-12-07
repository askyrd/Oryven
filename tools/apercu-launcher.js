"use strict";

/* Apercu visuel du launcher, sans Electron.
 *
 * ------------------------------------------------------------------------
 * A quoi ca sert
 * ------------------------------------------------------------------------
 *
 * Les tests de ce depot lisent du CODE. Aucun ne REGARDE l'interface, et
 * une mise en page cassee, un panneau vide ou une liste deroulante blanche
 * ne se voient dans aucune assertion.
 *
 * Cet outil ouvre les dix ecrans dans Chromium et en fait une image
 * chacun, en quelques secondes. Il a servi des sa premiere execution : il a
 * montre que la liste deroulante « Taille de la fenetre » s'affichait VIDE
 * des que la configuration portait une valeur inconnue — corrige depuis,
 * dans main.js (TAILLES_FENETRE) et dans l'ecran Options.
 *
 * ------------------------------------------------------------------------
 * Pourquoi Chromium et pas Electron
 * ------------------------------------------------------------------------
 *
 * Le renderer est du HTML/CSS/JS ordinaire : Chromium le charge tel quel.
 * Le dossier est servi en HTTP et non ouvert en file://, parce que
 * locker-bridge.js est un module et que file:// interdit les modules.
 *
 * Ce N'EST PAS le vrai launcher : le pont `eg` — quatre-vingts methodes
 * normalement fournies par preload.js — est SIMULE, avec des valeurs
 * plausibles. On juge donc la mise en page, les espacements, les couleurs
 * et l'etat de chaque ecran, pas le comportement reel du jeu ni les
 * donnees du relais.
 *
 * ------------------------------------------------------------------------
 * Usage
 * ------------------------------------------------------------------------
 *
 *     node tools/apercu-launcher.js [dossier-de-sortie]
 *
 * Le dossier vaut « . » par defaut. Une image par ecran, plus la liste des
 * erreurs de console — celles-ci viennent souvent du pont simule, pas de
 * l'application : les lire avant de conclure.
 *
 * Demande playwright et le Chromium deja presents pour les tests.
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
/* Requis mollement : son absence fait tomber l'outil en mode serveur,
   elle ne doit pas l'empecher de demarrer. */
let chromium = null;
try { ({ chromium } = require("playwright")); } catch { /* mode serveur */ }

/* 0 = port libre. `APERCU_PORT` sert quand on veut une adresse stable, par
   exemple pour ouvrir l'apercu dans un navigateur deja ouvert. */
const PORT_FIXE = Number(process.env.APERCU_PORT || 0);

const ROOT = path.resolve(__dirname, "..");
const SORTIE = process.argv[2] || ".";
const TYPES = { ".html":"text/html", ".js":"text/javascript", ".css":"text/css",
  ".json":"application/json", ".png":"image/png", ".jpg":"image/jpeg",
  ".svg":"image/svg+xml", ".woff2":"font/woff2", ".ttf":"font/ttf", ".webp":"image/webp" };

const serveur = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p === "/") p = "/renderer/index.html";
  const f = path.join(ROOT, p);
  /* path.relative plutot qu'un prefixe : un dossier voisin nomme
     « EverGreenClient-v1_22_0-x » passait startsWith. Et aucun segment
     cache (.git, .claude) n'est servi. Revue du 07/12/2026. */
  const rel = path.relative(ROOT, f);
  const hors = rel.startsWith("..") || path.isAbsolute(rel)
    || rel.split(/[/\\]/).some((s) => s.startsWith("."));
  if (hors || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    res.writeHead(404); return res.end("non trouve");
  }

  /* Le pont simule est INSERE dans la page servie, et non pose par le
     navigateur avant le chargement.
   *
   * Playwright sait faire la seconde chose (`addInitScript`) ; un navigateur
   * ordinaire, non — et la page aurait alors deja execute app.js, qui lit
   * `window.eg` des sa premiere ligne. En l'inserant ici, le serveur suffit
   * a lui seul, et l'outil fonctionne meme sur une machine ou playwright
   * n'est pas installe : il reste alors un serveur, qu'on ouvre a la main.

     La balise est posee juste apres <head> : avant tout script de la page,
     et donc avant app.js. */
  if (f.endsWith("index.html")) {
    const html = fs.readFileSync(f, "utf8").replace(
      /<head([^>]*)>/i,
      "<head$1>\n<script>window.__APERCU_DONNEES = "
        + JSON.stringify(donneesReelles()) + ";</script>\n"
        + "<script>(" + PONT.toString() + ")();</script>");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(html);
  }

  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});

/**
 * Les donnees REELLES du depot, pour que les ecrans se remplissent.
 *
 * Le pont rendait des listes vides, et l'ecran Mods s'affichait donc avec
 * « 0 actif » alors qu'il en porte quarante-cinq. On jugeait la mise en page
 * d'un ecran vide — c'est-a-dire rien. Un debordement, une colonne trop
 * etroite, une carte qui passe a la ligne ne se voient qu'avec du contenu.
 *
 * On lit donc le vrai catalogue de mods et le vrai catalogue de cosmetiques.
 * Ce qui n'existe pas dans le depot — des amis, des serveurs, un journal —
 * est inventé, mais avec des longueurs plausibles : un pseudo de seize
 * caracteres et une adresse de serveur longue sont precisement ce qui fait
 * deborder une colonne.
 */
/**
 * @param {string} mcVersion la version dont on veut l'etat Fabric. Elle
 *   change ce que l'ecran Mods affiche : sur « 1.8.9 » les mods EverGreen
 *   sont compatibles, sur une version qu'ils ne couvrent pas l'ecran bascule
 *   dans une autre branche — celle qui explique pourquoi ils ne marcheront
 *   pas. Les deux doivent etre regardees : un texte casse dans une branche
 *   rare ne se voit que si l'on y va.
 */
function donneesReelles(mcVersion) {
  const version = mcVersion || "1.8.9";
  const lire = (rel, defaut) => {
    try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8")); }
    catch { return defaut; }
  };

  let cosmetiques = [], meta = { categories: [], styles: [], rarities: [] };
  try {
    const cat = require(path.join(ROOT, "core/CosmeticCatalog"));
    cosmetiques = cat.buildCatalog().map((i) => ({
      id: i.id, name: i.name, price: i.price, rarity: i.rarity,
      category: i.category, categoryName: i.categoryName, style: i.style,
      styleName: i.styleName, description: i.description, slot: i.slot,
      owned: false, equipped: false, affordable: i.price <= 1250, effet: "jeu",
    }));
    meta = {
      categories: cat.CATEGORIES.concat([cat.CATEGORIE_CAPES_ART])
        .map((c) => ({ id: c.id, name: c.name })),
      styles: cat.STYLES.map((s) => ({ id: s.id, name: s.name })),
      rarities: cat.RARITIES.map((r) => ({ id: r.id, name: r.name, tint: r.tint })),
    };
  } catch { /* la boutique restera vide, le reste s'affiche */ }

  const catalogueMods = lire("core/mod-catalog.json", []);

  /* L'etat Fabric, calcule par le VRAI module plutot qu'invente.
   *
   * Le pont rendait `{ installe: true, version: "0.15.11" }`, qui ne
   * ressemble a rien de ce que `FabricInstaller.status()` produit : ni
   * `minMods`, ni `modsWork`, ni `loaderFlavour`. L'ecran Mods affichait donc
   * « compiles specifiquement pour Minecraft undefined » — un defaut du BANC,
   * pas du launcher, et j'ai failli corriger le launcher pour ca.
   *
   * Un banc qui ment sur la forme des donnees fait chercher des defauts qui
   * n'existent pas, ce qui est pire que de ne rien regarder. */
  let fabric = {};
  try {
    const { FabricInstaller } = require(path.join(ROOT, "core/FabricInstaller"));
    /* Un dossier de jeu qui n'existe pas : `status()` doit s'en accommoder,
       et c'est aussi l'etat d'une installation neuve. */
    fabric = new FabricInstaller(path.join(ROOT, "__apercu_sans_jeu__")).status(version);
  } catch (e) {
    console.log("NOTE : FabricInstaller.status() indisponible — " + (e && e.message));
  }

  let parVersion = {};
  try { parVersion = require(path.join(ROOT, "core/ModsParVersion")).table(); }
  catch { /* table absente */ }

  return {
    modCatalog: catalogueMods,
    fabricStatus: fabric,
    /* L'interface lit la version choisie ici aussi. */
    lastVersion: version,
    modsVersions: parVersion,
    shopList: cosmetiques,
    shopMeta: meta,
    /* Des longueurs qui mettent la mise en page a l'epreuve plutot que de la
       flatter : un pseudo au maximum autorise, une adresse interminable. */
    friendsList: {
      amis: [
        { pseudo: "Askyrd", enLigne: true, serveur: "hypixel.net", depuis: "2 h" },
        { pseudo: "UnPseudoTresLong", enLigne: false, serveur: "", depuis: "hier" },
        { pseudo: "Steve", enLigne: true, serveur: "mc.evergreen-client.example.com", depuis: "5 min" },
      ],
      demandes: [{ pseudo: "Alex", recue: true }],
    },
    shaderStatus: {
      actif: "ComplementaryReimagined_r5.3",
      packs: [
        { nom: "BSL_v8.2.09", actif: false },
        { nom: "ComplementaryReimagined_r5.3", actif: true },
        { nom: "SildursVibrantShaders_v1.51", actif: false },
      ],
    },
    securityAudit: {
      score: 92,
      points: [
        { nom: "Archive ASAR scellee", ok: true },
        { nom: "Fusibles Electron graves", ok: true },
        { nom: "Binaire signe", ok: false, detail: "editeur inconnu a l'installation" },
      ],
    },
  };
}

const PONT = () => {
  /* Pose par le serveur juste avant ce script. */
  const reel = window.__APERCU_DONNEES || {};
  const vrai = {
    appInfo: { version: "1.0.0", nom: "EverGreen Client", canal: "stable" },
    /* authMode « msa » et hasSecret : c'est la seule combinaison qui mene
       l'amorcage vers authRestore() plutot que vers la feuille de pseudo
       hors-ligne, laquelle recouvre l'interface et intercepte tout clic. */
    cfgGet: { ramMax: "4G", javaPath: "", winSize: "1280x720", authMode: "msa",
      hasSecret: true, autoJava: true, lastVersion: "1.8.9", mods: {}, servers: [],
      statutPresence: "en_ligne",
      account: { pseudo: "Steve", uuid: "069a79f4-44e9-4726-a5be-fca90e38aaf5" } },
    authRestore: { ok: true },
    versionsList: [
      { id: "1.8.9", type: "release", installee: true },
      { id: "1.21.11", type: "release", installee: false },
    ],
    modsVersions: { "1.8.9": {}, "1.21.11": {} },
    javaStatus: { autoJava: true, runtimes: [], system: [{ major: 21 }], manualPath: "" },
    /* « licensed », et non « licencie » : checkLicenceGate lit r.licensed.
       Avec le mauvais nom, la porte de licence recouvrait tout. */
    licenseStatus: { ok: true, licensed: true, applicable: true, status: "ok",
      pseudo: "Steve", uuid: "069a79f4-44e9-4726-a5be-fca90e38aaf5" },
    walletGet: { coins: 1250 },
    enLigne: { enLigne: 7, total: 42 },
    friendsList: { amis: [], demandes: [] },
    shopList: { items: [], total: 0 },
    shopMeta: { categories: [], slots: [] },
    shopIcons: {},
    cosmeticEquipped: {},
    profilsList: [{ id: "defaut", nom: "Par defaut", actif: true }],
    modsProfils: [],
    dossiersJeu: [],
    notifsEtat: { nonLues: 0, liste: [] },
    fabricStatus: { installe: true, version: "0.15.11" },
    shaderStatus: { packs: [], actif: null },
    securityAudit: { score: 100, points: [] },
    machineMemoire: { totalGo: 16 },
    skinProfile: { pseudo: "Steve", skinUrl: "", capeUrl: "" },
    petModel: null,
    modCatalog: [],
    serverPing: { ms: 24, joueurs: 12, max: 100 },
    versionCheck: { aJour: true },
    /* Les vraies donnees ecrasent les valeurs vides ci-dessus. */
    ...reel,
  };
  window.eg = new Proxy({}, {
    get(_, nom) {
      if (typeof nom !== "string") return undefined;
      if (nom.startsWith("on")) return () => {};           // abonnements : rien a faire
      return async () => (nom in vrai ? vrai[nom] : (/List$|Icons$|s$/.test(nom) ? [] : {}));
    },
  });
};

async function principal() {
  /* Boucle locale seulement : sans hote, Node ecoutait sur toutes les
     interfaces, et n'importe quelle machine du reseau lisait le depot. */
  await new Promise((r) => serveur.listen(PORT_FIXE, "127.0.0.1", r));
  const port = serveur.address().port;

  /* Sans playwright, l'outil ne photographie pas — il SERT, et le dit.
     C'est deja l'essentiel : la page est complete, pont compris, et
     n'importe quel navigateur l'ouvre. Echouer ici priverait d'un outil qui
     marche a 90 %. */
  if (!chromium) {
    console.log("playwright absent — mode serveur seul.");
    console.log("  ouvre : http://127.0.0.1:" + port + "/renderer/index.html");
    console.log("  le pont simule est deja injecte dans la page.");
    console.log("  Ctrl+C pour arreter.");
    return;
  }

  const nav = await chromium.launch({ args: ["--no-sandbox"] });
  const page = await nav.newPage({ viewport: { width: 1280, height: 800 },
                                   deviceScaleFactor: 2 });
  const soucis = [];
  page.on("console", (m) => { if (m.type() === "error") soucis.push(m.text().slice(0, 160)); });
  page.on("pageerror", (e) => soucis.push("pageerror: " + String(e).slice(0, 160)));

  await page.addInitScript(PONT);
  await page.goto(`http://127.0.0.1:${port}/renderer/index.html`, { waitUntil: "load" });
  await page.waitForTimeout(1500);

  /* Si un recouvrement subsiste, on le note et on le leve : mieux vaut une
     photo de chaque ecran avec une reserve explicite qu'aucune photo. */
  const leves = await page.evaluate(() => {
    const noms = [];
    for (const e of document.querySelectorAll('#ov, #licGate, [role="dialog"]')) {
      if (e.classList.contains("on")) { noms.push(e.id || e.className); e.classList.remove("on"); }
    }
    return noms;
  });
  if (leves.length) {
    console.log("NOTE : recouvrement(s) leve(s) pour la prise de vue : " + leves.join(", "));
    console.log("       (le pont simule ne satisfait pas toutes leurs conditions)");
  } else {
    console.log("aucun recouvrement : l'interface s'est ouverte d'elle-meme sur l'accueil");
  }

  const vues = await page.$$eval("nav.rail button[data-go]",
    (bs) => bs.map((b) => [b.dataset.go, b.dataset.label]));
  console.log("vues du rail :", vues.map((v) => v[0]).join(", "));

  for (const [id, libelle] of vues) {
    await page.click(`nav.rail button[data-go="${id}"]`);
    await page.waitForTimeout(700);
    const visible = await page.$eval(`#${id}`, (e) => e.classList.contains("on")).catch(() => false);
    const vide = await page.$eval(`#${id}`, (e) => e.innerText.trim().length).catch(() => -1);
    await page.screenshot({ path: path.join(SORTIE, `${id}.png`) });
    console.log(`  ${id.padEnd(10)} ${visible ? "affichee" : "NON AFFICHEE"}  texte: ${vide} car.`);
  }

  console.log("\n--- erreurs console (" + soucis.length + ") ---");
  [...new Set(soucis)].slice(0, 25).forEach((s) => console.log("  " + s));
  await nav.close(); serveur.close();
}

if (require.main === module) {
  principal().catch((e) => { console.error("BANC EN ECHEC :", e); process.exit(1); });
}

/* `PONT` et `donneesReelles` sont exportes pour que les TESTS montent la
   meme interface que cet apercu, avec les memes donnees.
 *
 * Sans ce partage, le test ecrirait son propre pont simule — et c'est
 * exactement ce qui a failli me faire corriger le launcher : un pont qui
 * rendait `{ installe: true }` la ou `FabricInstaller.status()` rend onze
 * champs faisait afficher « Minecraft undefined ». Un faux positif pousse a
 * corriger du code juste, ce qui est pire que de ne rien verifier. */
module.exports = { PONT, donneesReelles, serveur };
