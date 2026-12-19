"use strict";

/* La boutique pose ses cartes par lots.
 *
 * Elle les construisait toutes d'un coup, a chaque changement de filtre —
 * donc a chaque caractere tape dans la recherche. Depuis les capes
 * illustrees, dont l'icone porte le dessin complet de la cape, cela
 * representait environ neuf mille cinq cents rectangles SVG a analyser et
 * poser dans le document pour une poignee de cartes reellement visibles.
 *
 * Ce fichier execute le VRAI renderer/app.js dans jsdom. La panne qu'il
 * attrape est de celles qui ne levent rien : une grille qui se remplit
 * quand meme entierement continue de « marcher », simplement elle rame.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require("jsdom");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* Une promesse rejetee sans recuperation TUE le processus sous Node. Le
   test mourrait alors avant sa premiere ligne de diagnostic, sur une
   « DOMException {} » nue, et l'on ne saurait pas laquelle des
   verifications a cede — ce qui a deja fait conclure a tort qu'une panne
   n'etait pas rattrapee alors qu'elle l'etait.

   C'est exactement le sort du rendu quand l'observation n'est pas coupee
   avant de vider la grille : la sentinelle precedente sort du document,
   `insertBefore` ne la trouve plus, et le rendu se rompt. On recolte donc
   ces rejets pour les juger comme le reste. */
const rejets = [];
process.on("unhandledRejection", (e) => rejets.push(String((e && e.message) || (e && e.name) || e)));

const META = {
  categories: [{ id: "capes", name: "Capes" }],
  styles: [{ id: "fire", name: "Feu" }],
  rarities: [{ id: "rare", name: "Rare" }],
};

/** Un catalogue de `n` pieces, avec une icone plausible. */
function pieces(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: "capesart.p" + i,
    name: "Cape " + i,
    slot: "cape",
    style: "fire",
    rarity: "rare",
    rarityName: "Rare",
    rarityTint: "#fff",
    price: 100,
    description: "piece " + i,
    owned: false,
    equipped: false,
    affordable: true,
  }));
}

/* Faux IntersectionObserver : il retient ce qu'on lui confie et permet de
   declencher l'entree dans le champ a la demande. jsdom n'en fournit pas ;
   sans ce double, le code retomberait sur sa voie de secours et le test
   verifierait la secours plutot que les lots. */
function poseObservateur(w, journal) {
  w.IntersectionObserver = class {
    constructor(cb) { this.cb = cb; this.actif = true; journal.instances.push(this); }
    observe(el) { this.cible = el; journal.observes++; }

    /* `disconnect()` doit reellement eteindre l'observateur. Une premiere
       version se contentait d'oublier la cible : `declencher()` appelait
       encore la fonction de rappel, ce qu'un vrai IntersectionObserver ne
       fait JAMAIS apres coupure. Le double etait plus permissif que la
       realite, et le test accusait le code d'un defaut qui n'existait pas. */
    disconnect() { this.cible = null; this.actif = false; journal.disconnects++; }

    declencher() {
      if (!this.actif) return false;
      this.cb([{ isIntersecting: true, target: this.cible }]);
      return true;
    }
  };
}

function monter(eg, journal) {
  const html = fs.readFileSync(path.join(ROOT, "renderer/index.html"), "utf8");
  const dom = new JSDOM(html, {
    runScripts: "outside-only", pretendToBeVisual: true, url: "http://localhost/",
    beforeParse(w) {
      w.eg = eg;
      w.navigator.clipboard = { writeText: async () => {} };
      w.onerror = () => {};
      if (journal) poseObservateur(w, journal);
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
  return { w, erreurs };
}

function pont(sur) {
  const base = {
    cfgGet: async () => ({ authMode: "offline", mods: {}, servers: [], account: null }),
    appInfo: async () => ({ version: "test" }),
    modCatalog: async () => [],
    modsVersions: async () => require(ROOT + "/core/ModsParVersion").table(),
    walletGet: async () => ({ balance: 0, playtime: { totalMs: 0 }, collection: {} }),
    shopMeta: async () => JSON.parse(JSON.stringify(META)),
    shopIcons: async () => ({}),
    shopList: async () => [],
  };
  Object.assign(base, sur || {});
  return new Proxy(base, { get: (t, k) =>
    k in t ? t[k] : (typeof k === "string" ? async () => ({ ok: true }) : undefined) });
}

const cartes = (w) => w.document.querySelectorAll("#shopGrid .piece").length;
const sentinelles = (w) => w.document.querySelectorAll("#shopGrid .shop-sentinelle").length;

async function ouvrirBoutique(w) {
  const nav = w.document.querySelector('[data-go="shop"]');
  nav.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 120));
}

(async () => {
  console.log("\n=== Un premier lot, pas les 380 cartes ===");
  {
    const journal = { instances: [], observes: 0, disconnects: 0 };
    const { w, erreurs } = monter(pont({ shopList: async () => pieces(308) }), journal);
    await ouvrirBoutique(w);

    const posees = cartes(w);
    ok(posees > 0 && posees < 308,
       "seule une partie du catalogue est posee : " + posees + " / 308");
    ok(posees === 48, "le lot fait la taille annoncee : " + posees);
    ok(sentinelles(w) === 1, "une sentinelle attend la fin de la grille");
    ok(journal.observes === 1, "elle est bien observee");
    ok(erreurs.length === 0, "aucune erreur : " + erreurs.join(" | "));
  }

  console.log("\n=== Descendre pose le lot suivant ===");
  {
    const journal = { instances: [], observes: 0, disconnects: 0 };
    const { w } = monter(pont({ shopList: async () => pieces(308) }), journal);
    await ouvrirBoutique(w);

    const avant = cartes(w);
    journal.instances[journal.instances.length - 1].declencher();
    const apres = cartes(w);
    ok(apres === avant + 48, "un lot de plus : " + avant + " -> " + apres);

    /* La sentinelle doit rester EN DERNIER, sinon le lot suivant s'insere
       au milieu de la grille et l'ordre de tri saute. */
    const grid = w.document.getElementById("shopGrid");
    ok(grid.lastElementChild && grid.lastElementChild.classList.contains("shop-sentinelle"),
       "la sentinelle reste apres la derniere carte");
  }

  console.log("\n=== Au bout, plus de sentinelle ni d'observation ===");
  {
    const journal = { instances: [], observes: 0, disconnects: 0 };
    const { w } = monter(pont({ shopList: async () => pieces(60) }), journal);
    await ouvrirBoutique(w);

    journal.instances[journal.instances.length - 1].declencher();
    ok(cartes(w) === 60, "les 60 pieces sont posees : " + cartes(w));
    ok(sentinelles(w) === 0, "la sentinelle a ete retiree");
    ok(journal.disconnects >= 1, "l'observation est arretee, pas laissee en fond");
  }

  console.log("\n=== Un nouveau filtre repart de zero ===");
  {
    /* Hypothese initiale, et elle etait FAUSSE : on croyait qu'une
       observation non coupee ferait surgir des pieces de l'ancien filtre.
       Elle ne le peut pas — `poserLotSuivant()` travaille toujours sur
       l'etat courant, donc un ancien observateur qui se declenche ne trouve
       plus rien a poser.
       
       Le vrai cout est ailleurs : un observateur par rendu, jamais coupe,
       donc un de plus a chaque caractere tape. C'est cela qu'on mesure. */
    const journal = { instances: [], observes: 0, disconnects: 0 };
    let lot = pieces(308);
    const { w } = monter(pont({ shopList: async () => lot }), journal);
    await ouvrirBoutique(w);

    const premier = journal.instances[journal.instances.length - 1];

    /* Le second resultat doit lui aussi DEPASSER un lot. Avec dix pieces, le
       rendu les pose toutes et ne cree aucun observateur : le scenario ne
       pouvait alors pas produire la fuite qu'il pretendait mesurer. */
    lot = pieces(200).map((p, i) => ({ ...p, id: "filtre." + i, name: "Filtre " + i }));
    const search = w.document.getElementById("shopSearch");
    search.value = "filtre";
    search.dispatchEvent(new w.Event("input", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 350));

    ok(cartes(w) === 48,
       "la grille repart au premier lot du nouveau resultat : " + cartes(w));
    ok(rejets.length === 0,
       "le second rendu s'est deroule sans rupture : " + (rejets.join(" | ") || "aucun rejet"));

    // L'ancienne sentinelle ne doit plus rien pouvoir ajouter.
    premier.declencher();
    ok(cartes(w) === 48,
       "l'ancienne observation n'ajoute plus rien : " + cartes(w));

    const noms = [...w.document.querySelectorAll("#shopGrid .piece-name")]
      .map((e) => e.textContent);
    ok(noms.every((n) => n.startsWith("Filtre")),
       "aucune carte de l'ancien filtre n'a survecu");

    /* Le controle qui compte. Chaque rendu cree un observateur ; chacun doit
       etre coupe avant le suivant. Sinon la boutique en accumule un par
       caractere tape, tous pointant sur des sentinelles hors du document. */
    const vivants = journal.instances.length - journal.disconnects;
    ok(vivants <= 1,
       "au plus une observation en vie : " + vivants
       + " (creees " + journal.instances.length
       + ", coupees " + journal.disconnects + ")");
  }

  console.log("\n=== Sans IntersectionObserver, la grille reste entiere ===");
  {
    /* Voie de secours : mieux vaut une page lourde qu'une page amputee. */
    const { w } = monter(pont({ shopList: async () => pieces(120) }), null);
    await ouvrirBoutique(w);
    ok(cartes(w) === 120,
       "tout est pose quand l'observation n'existe pas : " + cartes(w));
  }

  console.log("\n=== Aucun resultat : le message reste ===");
  {
    const journal = { instances: [], observes: 0, disconnects: 0 };
    const { w } = monter(pont({ shopList: async () => [] }), journal);
    await ouvrirBoutique(w);
    ok(cartes(w) === 0 && sentinelles(w) === 0, "grille vide, sans sentinelle");
    ok(/Aucune piece/.test(w.document.getElementById("shopGrid").textContent),
       "et le message d'absence est affiche");
  }

  // Un rejet de fond reste un echec, meme si aucune assertion ne l'a nomme.
  ok(rejets.length === 0, "aucun rejet non recupere au total : " + (rejets.join(" | ") || "aucun"));

  console.log(fails ? "\n" + fails + " echec(s)" : "\nTous les tests passent");
  process.exit(fails ? 1 : 0);
})().catch((e) => {
  /* Le scenario lui-meme s'est rompu. Le recolteur ci-dessus ne doit SURTOUT
     pas l'absorber : une premiere version le faisait, et le test sortait en 0
     sans avoir rien verifie — vert parce que mort. */
  console.log("  ECHEC  le scenario s'est rompu : " + ((e && e.message) || e));
  process.exit(1);
});
