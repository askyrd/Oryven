"use strict";

/* La page Amis, en deux colonnes.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il y avait
 * ------------------------------------------------------------------------
 *
 * Quatre sections empilees verticalement — demandes recues, demandes
 * envoyees, amis, plus un encart d'erreur — dont trois etaient vides la
 * plupart du temps. On faisait defiler des titres sans contenu pour
 * atteindre une liste de deux lignes, et un ami choisi n'avait nulle part ou
 * s'afficher.
 *
 * Et la liste ne disait rien de la presence : un ami en partie et un ami
 * absent depuis trois semaines s'affichaient a l'identique, alors que c'est
 * la premiere chose qu'on regarde dans une liste d'amis.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier verifie
 * ------------------------------------------------------------------------
 *
 * Le comportement dans un vrai document, avec le VRAI renderer/app.js sous
 * jsdom : ce qui s'affiche, ce qui se selectionne, et ce qui part au relais
 * quand on clique.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require("jsdom");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

process.on("unhandledRejection", () => { /* juges via `erreurs` */ });

function monter(eg) {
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
  return { w, erreurs };
}

function pont(sur, j) {
  const base = {
    cfgGet: async () => ({
      authMode: "msa", mods: {}, servers: [],
      account: { name: "Askyrd", uuid: "u", mode: "msa" },
      statutPresence: "en_ligne",
    }),
    friendsList: async () => JSON.parse(JSON.stringify(j.amis)),
    friendsRequest: async (p) => { j.demandes.push(p); return { ok: true }; },
    friendsRespond: async (o) => { j.reponses.push(o); return { ok: true }; },
    friendsRemove: async (id) => { j.retraits.push(id); return { ok: true }; },
    appInfo: async () => ({ version: "test" }),
    modCatalog: async () => [],
    modsVersions: async () => require(ROOT + "/core/ModsParVersion").table(),
    walletGet: async () => ({ balance: 0, playtime: { totalMs: 0 }, collection: {} }),
    shopMeta: async () => ({ categories: [], styles: [], rarities: [] }),
    shopIcons: async () => ({}),
    shopList: async () => [],
    licenseStatus: async () => ({ ok: true, applicable: false, licensed: true }),
  };
  Object.assign(base, sur || {});
  return new Proxy(base, { get: (t, k) =>
    k in t ? t[k] : (typeof k === "string" ? async () => ({ ok: true }) : undefined) });
}

function journal(amis) {
  return {
    amis: Object.assign({ ok: true, friends: [], incoming: [], outgoing: [] }, amis || {}),
    demandes: [], reponses: [], retraits: [],
  };
}

const clic = (w, el) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
const pause = (ms) => new Promise((r) => setTimeout(r, ms || 60));

async function ouvrirAmis(w) {
  clic(w, w.document.querySelector('[data-go="friends"]'));
  await pause(120);
}

const lignes = (w) => [...w.document.querySelectorAll("#frList .fr-row")];
const noms = (w) => lignes(w).map((r) => r.querySelector(".fr-name").textContent);

(async () => {

  console.log("\n=== Ceux qui jouent en premier ===");
  {
    /* La presence est la seule chose qui change d'une minute a l'autre :
       c'est donc la seule qu'on vienne regarder. La liste la fait remonter
       au lieu de la laisser se perdre dans l'ordre alphabetique. */
    const j = journal({ friends: [
      { id: "a", other_pseudo: "Zoe", other_uuid: "1", online: false },
      { id: "b", other_pseudo: "Kaptor", other_uuid: "2", online: true },
      { id: "c", other_pseudo: "Alix", other_uuid: "3", online: false },
      { id: "d", other_pseudo: "Nolan", other_uuid: "4", online: true },
    ] });
    const { w, erreurs } = monter(pont({}, j));
    await ouvrirAmis(w);

    ok(noms(w).join(", ") === "Kaptor, Nolan, Alix, Zoe",
       "en jeu d'abord, puis par ordre alphabetique : " + noms(w).join(", "));

    const pastilles = lignes(w).map((r) => r.querySelector(".fr-dot").classList.contains("on"));
    ok(pastilles.join(",") === "true,true,false,false",
       "chaque ligne porte sa pastille de presence : " + pastilles.join(","));

    ok(w.document.getElementById("frCountAmis").textContent === "4",
       "l'onglet compte les amis");
    ok(erreurs.length === 0, "aucune erreur : " + erreurs.join(" | "));
  }

  console.log("\n=== On ouvre sur ce qui attend une action ===");
  {
    /* Une demande recue attend une reponse ; une liste d'amis n'attend
       rien. Ouvrir sur la premiere evite d'avoir a la decouvrir. */
    const j = journal({
      friends: [{ id: "a", other_pseudo: "Zoe", other_uuid: "1", online: false }],
      incoming: [{ id: "i1", other_pseudo: "Vaelis", other_uuid: "9" }],
    });
    const { w } = monter(pont({}, j));
    await ouvrirAmis(w);

    ok(w.document.getElementById("frTabDem").classList.contains("on"),
       "l'onglet « Demandes » est ouvert d'emblee");
    ok(noms(w).join(",") === "Vaelis", "et montre la demande : " + noms(w).join(","));
    ok(w.document.getElementById("frCountDem").textContent === "1",
       "la pastille annonce le nombre");
  }

  console.log("\n=== Sans demande, la pastille disparait ===");
  {
    /* Une pastille a zero attire l'oeil pour rien. */
    const j = journal({ friends: [{ id: "a", other_pseudo: "Zoe", other_uuid: "1" }] });
    const { w } = monter(pont({}, j));
    await ouvrirAmis(w);

    ok(w.document.getElementById("frCountDem").classList.contains("zero"),
       "zero demande : rien a annoncer");
    ok(w.document.getElementById("frTabAmis").classList.contains("on"),
       "et l'on ouvre sur les amis");
  }

  console.log("\n=== Choisir quelqu'un remplit la colonne de droite ===");
  {
    const j = journal({ friends: [
      { id: "a", other_pseudo: "Kaptor", other_uuid: "2", online: true },
    ] });
    const { w } = monter(pont({}, j));
    await ouvrirAmis(w);

    ok(w.document.querySelector("#frDetail .fr-void") !== null,
       "au depart, un etat vide occupe la colonne");

    clic(w, lignes(w)[0]);
    await pause();

    ok(w.document.querySelector("#frDetail .fr-head-name").textContent === "Kaptor",
       "le detail porte le pseudo choisi");
    ok(lignes(w)[0].classList.contains("on"), "et la ligne est marquee comme choisie");
  }

  console.log("\n=== Les actions partent bien au relais ===");
  {
    const j = journal({
      incoming: [{ id: "i1", other_pseudo: "Vaelis", other_uuid: "9" }],
    });
    const { w } = monter(pont({}, j));
    await ouvrirAmis(w);

    clic(w, lignes(w)[0]);
    await pause();

    const boutons = [...w.document.querySelectorAll("#frDetail .fr-acts button")]
      .map((b) => b.textContent);
    ok(boutons.join(", ") === "Accepter, Refuser",
       "une demande recue propose les deux reponses : " + boutons.join(", "));

    clic(w, w.document.querySelector("#frDetail .fr-acts button"));
    await pause(120);

    ok(j.reponses.length === 1 && j.reponses[0].action === "accept"
       && j.reponses[0].friendshipId === "i1",
       "« Accepter » envoie la bonne action sur la bonne relation : "
       + JSON.stringify(j.reponses));
  }

  console.log("\n=== Une selection ne survit pas a ce qu'elle designait ===");
  {
    /* Un ami retire laisserait sinon un panneau de detail ouvert sur
       quelqu'un qui n'est plus dans la liste. */
    const j = journal({ friends: [
      { id: "a", other_pseudo: "Kaptor", other_uuid: "2", online: true },
    ] });
    const { w } = monter(pont({}, j));
    await ouvrirAmis(w);

    clic(w, lignes(w)[0]);
    await pause();
    ok(w.document.querySelector("#frDetail .fr-head-name") !== null, "detail ouvert");

    j.amis.friends = [];               // le relais ne le connait plus
    clic(w, w.document.querySelector("#frDetail .fr-acts button"));
    await pause(160);

    ok(j.retraits.length === 1 && j.retraits[0] === "a",
       "le retrait part avec le bon identifiant");
    ok(w.document.querySelector("#frDetail .fr-void") !== null,
       "et le detail revient a l'etat vide, pas sur un fantome");
  }

  console.log("\n=== Un relais muet le dit, au lieu d'une liste vide ===");
  {
    /* « Aucun ami » et « je n'ai pas pu demander » se ressemblent a l'ecran
       et n'appellent pas la meme reaction. */
    const j = journal();
    const { w } = monter(pont({
      friendsList: async () => ({ ok: false, error: "Relais injoignable." }),
    }, j));
    await ouvrirAmis(w);

    const vide = w.document.querySelector("#frDetail .fr-void");
    ok(vide !== null && /indisponible/i.test(vide.textContent),
       "l'echec est nomme : " + (vide ? vide.querySelector("h3").textContent : "aucun"));
    ok(/injoignable/i.test(vide.textContent),
       "et le motif du relais est transmis tel quel");
  }

  console.log("\n=== Ajouter quelqu'un ===");
  {
    const j = journal();
    const { w } = monter(pont({}, j));
    await ouvrirAmis(w);

    w.document.getElementById("friendIn").value = "  Vaelis  ";
    clic(w, w.document.getElementById("friendAdd"));
    await pause(140);

    ok(j.demandes.length === 1 && j.demandes[0] === "Vaelis",
       "le pseudo part sans ses espaces : " + JSON.stringify(j.demandes));
    ok(w.document.getElementById("friendIn").value === "",
       "et le champ se vide, sinon un second clic renvoie la meme demande");
  }

  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
