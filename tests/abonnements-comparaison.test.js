"use strict";

/* « Mon abonnement » : les trois offres montrent la MEME liste d'avantages (celle de
   Black), avec une croix quand l'offre ne l'a pas, et « Options & Avantages » est centre. */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require("jsdom");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const app = lire("renderer/app.js");
const css = lire("renderer/style.css");
const pause = (ms) => new Promise((r) => setTimeout(r, ms || 60));


const T = (o) => Object.assign({ prix: 0, courant_max: 10000, epargne_max: 15000, interets_pb: 150, reception_max: 2500, reception_fenetre_h: 48,
  cosmetiques_envoi: 1, support_h: null, reduc_boutique_pct: 0, reduc_modules_pct: 0, extras: false, instances_max: 1, engagements: [] }, o);
const tiers = [
  T({ id: "basic", nom: "Basic" }),
  T({ id: "gold", nom: "Gold", prix: 500, courant_max: 45000, epargne_max: 70000, interets_pb: 200, cosmetiques_envoi: 3, support_h: 72, reduc_boutique_pct: 1, reduc_modules_pct: 2, instances_max: 3 }),
  T({ id: "black", nom: "Black", prix: 1250, courant_max: 100000, epargne_max: 135000, interets_pb: 250, cosmetiques_envoi: 5, support_h: 48, reduc_boutique_pct: 2, reduc_modules_pct: 3, extras: true, instances_max: 7 }),
];

(async () => {
  const etat = { ok: true, tier: "basic", tiers, modules: [
    { id: "extra", nom: "Extra+", prix_mois: 100, engagements: [], effets: { amis_bonus: 75 } },
    { id: "business", nom: "Business", prix_mois: 100, engagements: [], effets: { cosmetiques_mult: 2 } },
    { id: "trader", nom: "Trader", prix_mois: 100, engagements: [], effets: { coins_heure: 40 } },
  ], history: [], limits: {}, current: 0, savings: 0, subscription_days: 30 };
  const base = { cfgGet: async () => ({ authMode: "msa", mods: {}, servers: [], account: { name: "J", uuid: "48600871-bd2c-4a6c-9c65-0cbc5ce684d3", mode: "msa" } }),
    cfgSet: async (p) => p, appInfo: async () => ({ version: "1" }), modCatalog: async () => [], modsVersions: async () => require(ROOT + "/core/ModsParVersion").table(),
    walletGet: async () => ({ balance: 0, playtime: { totalMs: 0 }, collection: {} }), shopMeta: async () => ({ categories: [], styles: [], rarities: [] }),
    shopIcons: async () => ({}), shopList: async () => [], licenseStatus: async () => ({ ok: true, applicable: false, licensed: true }), bankState: async () => etat };
  const eg = new Proxy(base, { get: (o, k) => (k in o ? o[k] : (typeof k === "string" ? async () => ({ ok: true }) : undefined)) });
  const dom = new JSDOM(lire("renderer/index.html"), { runScripts: "outside-only", pretendToBeVisual: true, url: "http://localhost/",
    beforeParse(w) { w.eg = eg; w.navigator.clipboard = { writeText: async () => {} }; w.onerror = () => {}; } });
  const w = dom.window, d = w.document;
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  try { w.eval(app); } catch (e) { console.log("chargement: " + e.message); }
  await pause(150);
  d.querySelector('.nav[data-go="bank"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await pause(300);

  console.log("\n=== La comparaison ===");
  const cartes = [...d.querySelectorAll("#bankNiveaux .ab-carte")];
  ok(cartes.length === 3, "trois cartes : Basic, Gold, Black");
  const lignes = cartes.map((c) => [...c.querySelectorAll(".ab-liste li")]);
  ok(lignes.every((l) => l.length === lignes[2].length && l.length >= 9), "les trois cartes ont la meme liste de " + lignes[2].length + " avantages");
  const croix = lignes.map((l) => l.map((li, i) => li.classList.contains("ab-non") ? i : -1).filter((i) => i >= 0));
  ok(croix[2].length === 0, "Black : que des coches");
  ok(JSON.stringify(croix[0]) === "[5,6,7,8]" && JSON.stringify(croix[1]) === "[8]", "Basic : croix sur support, deux remises, betas ; Gold : croix sur les betas seulement");
  ok(lignes[1][lignes[1].length - 1].classList.contains("ab-non"), "Gold : les betas privees (Black seulement) sont barrees");
  ok(/72 h/.test(lignes[1][5].textContent) && /48 h/.test(lignes[2][5].textContent) && /48 h/.test(lignes[0][5].textContent), "chaque ligne garde sa valeur (72 h, 48 h), Basic montre celle de Black barree");
  ok(/7 parties/.test(lignes[2][4].textContent) && /3 parties/.test(lignes[1][4].textContent) && /1 partie/.test(lignes[0][4].textContent), "parties simultanees : 1, 3, 7");

  console.log("\n=== Le style ===");
  ok(/\.ab-liste li\.ab-non::before[\s\S]{0,400}M3\.4 3\.4l5\.2 5\.2/.test(css), "la croix remplace le coche");
  ok(/\.ab-options \{ display: flex; flex-wrap: wrap; justify-content: center;/.test(css), "Options & Avantages : groupe centre, qui passe a la ligne");
  ok(d.querySelectorAll("#bankModules .ab-option").length === 3, "trois options affichees");

  console.log(fails ? "\n" + fails + " echec(s)" : "\nTout est vert");
  process.exit(fails ? 1 : 0);
})();
