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
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const SORTIE = process.argv[2] || ".";
const TYPES = { ".html":"text/html", ".js":"text/javascript", ".css":"text/css",
  ".json":"application/json", ".png":"image/png", ".jpg":"image/jpeg",
  ".svg":"image/svg+xml", ".woff2":"font/woff2", ".ttf":"font/ttf", ".webp":"image/webp" };

const serveur = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p === "/") p = "/renderer/index.html";
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    res.writeHead(404); return res.end("non trouve");
  }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});

const PONT = () => {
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
  };
  window.eg = new Proxy({}, {
    get(_, nom) {
      if (typeof nom !== "string") return undefined;
      if (nom.startsWith("on")) return () => {};           // abonnements : rien a faire
      return async () => (nom in vrai ? vrai[nom] : (/List$|Icons$|s$/.test(nom) ? [] : {}));
    },
  });
};

(async () => {
  await new Promise((r) => serveur.listen(0, r));
  const port = serveur.address().port;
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
})().catch((e) => { console.error("BANC EN ECHEC :", e); process.exit(1); });
