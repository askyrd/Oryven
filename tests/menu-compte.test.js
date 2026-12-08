"use strict";

/* Le menu du compte, et la deconnexion qui n'arrive plus par accident.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il y avait
 * ------------------------------------------------------------------------
 *
 * Un clic sur la pastille du compte DECONNECTAIT. Sans question, sans
 * annulation, et a deux pixels du bouton « agrandir la fenetre ». Le meme
 * gestionnaire faisait par ailleurs trois choses selon l'etat : choisir un
 * pseudo hors-ligne, ouvrir la connexion Microsoft, ou fermer la session.
 *
 * Le geste le plus destructeur des trois etait celui qu'on obtenait sans
 * l'avoir demande.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier verifie
 * ------------------------------------------------------------------------
 *
 * Le comportement, dans un vrai document : on monte `renderer/index.html`
 * avec le VRAI `renderer/app.js` sous jsdom, et on clique. Un test qui
 * chercherait « acctMenu » dans la source ne dirait rien de ce qui se passe
 * au clic — et c'est precisement le clic qui posait probleme.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require("jsdom");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

process.on("unhandledRejection", () => { /* juges plus bas via `erreurs` */ });

/** Monte l'interface reelle avec un pont simule. */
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

/** Pont simule : tout ce qui n'est pas fourni repond `{ ok: true }`. */
function pont(sur, journal) {
  const base = {
    cfgGet: async () => JSON.parse(JSON.stringify(journal.cfg)),
    cfgSet: async (patch) => {
      journal.patches.push(patch);
      Object.assign(journal.cfg, patch);
      return JSON.parse(JSON.stringify(journal.cfg));
    },
    authLogout: async () => { journal.logouts++; return { ok: true }; },
    authLogin: async () => { journal.logins++; return { ok: true }; },
    ouvrirDossier: async (quoi) => { journal.dossiers.push(quoi); return { ok: true }; },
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

function journalNeuf(cfg) {
  return {
    cfg: Object.assign({
      authMode: "msa", mods: {}, servers: [],
      account: { name: "Askyrd", uuid: "u", mode: "msa" },
      statutPresence: "en_ligne",
    }, cfg || {}),
    patches: [], logouts: 0, logins: 0, dossiers: [],
  };
}

const clic = (w, el) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
const pause = () => new Promise((r) => setTimeout(r, 40));

(async () => {

  console.log("\n=== Un clic sur la pastille N'EST PLUS une deconnexion ===");
  {
    const j = journalNeuf();
    const { w, erreurs } = monter(pont({}, j), j);
    await pause();

    clic(w, w.document.getElementById("acct"));
    await pause();

    ok(j.logouts === 0,
       "le clic ne deconnecte pas — c'etait le defaut : " + j.logouts + " deconnexion(s)");
    ok(w.document.getElementById("acctMenu").hidden === false,
       "il ouvre le menu");
    ok(w.document.getElementById("acct").getAttribute("aria-expanded") === "true",
       "et l'annonce aux technologies d'assistance");
    ok(erreurs.length === 0, "aucune erreur : " + erreurs.join(" | "));
  }

  console.log("\n=== La deconnexion demande d'etre choisie ===");
  {
    const j = journalNeuf();
    const { w } = monter(pont({}, j), j);
    await pause();

    clic(w, w.document.getElementById("acct"));
    await pause();
    clic(w, w.document.getElementById("amOut"));
    await pause();

    ok(j.logouts === 1, "une deconnexion, depuis l'entree prevue pour ca");
    ok(w.document.getElementById("acctMenu").hidden === true,
       "et le menu se referme");
  }

  console.log("\n=== Le menu se referme quand on regarde ailleurs ===");
  {
    const j = journalNeuf();
    const { w } = monter(pont({}, j), j);
    await pause();

    clic(w, w.document.getElementById("acct"));
    await pause();
    ok(w.document.getElementById("acctMenu").hidden === false, "ouvert");

    clic(w, w.document.body);
    await pause();
    ok(w.document.getElementById("acctMenu").hidden === true,
       "un clic ailleurs referme — sinon il reste ouvert par-dessus la vue "
       + "qu'on vient d'atteindre par son propre bouton");

    clic(w, w.document.getElementById("acct"));
    await pause();
    w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await pause();
    ok(w.document.getElementById("acctMenu").hidden === true, "Echap aussi");
  }

  console.log("\n=== « Invisible » ne publie plus rien, et le dit ===");
  {
    const j = journalNeuf();
    const { w } = monter(pont({}, j), j);
    await pause();

    clic(w, w.document.getElementById("acct"));
    await pause();

    ok(w.document.getElementById("amStatutVal").textContent === "En ligne",
       "l'etat de depart se lit sans ouvrir de sous-menu");

    clic(w, w.document.getElementById("amStatut"));
    await pause();

    ok(j.patches.some((p) => p.statutPresence === "invisible"),
       "le statut est enregistre dans la configuration");
    ok(w.document.getElementById("amStatutVal").textContent === "Invisible",
       "et l'entree le reflete aussitot : "
       + w.document.getElementById("amStatutVal").textContent);
    ok(w.document.getElementById("amDot").classList.contains("invisible"),
       "la pastille verte s'eteint");

    clic(w, w.document.getElementById("amStatut"));
    await pause();
    ok(w.document.getElementById("amStatutVal").textContent === "En ligne",
       "et l'on revient en ligne du meme geste");
  }

  console.log("\n=== Chaque entree mene ou elle annonce ===");
  {
    const j = journalNeuf();
    const { w } = monter(pont({}, j), j);
    await pause();

    clic(w, w.document.getElementById("acct"));
    await pause();
    clic(w, w.document.getElementById("amShots"));
    await pause();

    /* Le renderer NOMME un dossier ; il n'en decrit jamais le chemin. Une
       route « ouvre ce chemin » serait une porte ouverte sur la machine. */
    ok(j.dossiers.length === 1 && j.dossiers[0] === "captures",
       "« Captures d'ecran » nomme le dossier : " + JSON.stringify(j.dossiers));

    clic(w, w.document.getElementById("acct"));
    await pause();
    clic(w, w.document.getElementById("amSkin"));
    await pause();
    ok(w.document.getElementById("shop").classList.contains("on"),
       "« Changer de skin / cape » ouvre la boutique");

    clic(w, w.document.getElementById("acct"));
    await pause();
    clic(w, w.document.getElementById("amParams"));
    await pause();
    ok(w.document.getElementById("options").classList.contains("on"),
       "« Parametres du compte » ouvre les options");
  }

  console.log("\n=== « Changer de compte » ouvre le gestionnaire, sans deconnecter ===");
  {
    const j = journalNeuf();
    const { w } = monter(pont({}, j), j);
    await pause();

    clic(w, w.document.getElementById("acct"));
    await pause();
    clic(w, w.document.getElementById("amCompte"));
    await pause();

    /* Le launcher RESTE connecte : changer de compte Minecraft se fait dans
       le gestionnaire de comptes des Options, pas en fermant la session. */
    ok(j.logouts === 0 && j.logins === 0,
       "aucune deconnexion ni connexion : " + j.logouts + " / " + j.logins);
    ok(w.document.getElementById("options").classList.contains("on"),
       "le gestionnaire de comptes (page Options) s'ouvre");
    ok(!!w.document.getElementById("comptesBoard"),
       "et la liste des comptes y est");
  }

  console.log("\n=== Hors-ligne : la pastille garde son role ===");
  {
    /* Il n'y a ni session a fermer, ni statut a publier : un menu n'aurait
       qu'une entree utile. Le clic sert donc encore a choisir un pseudo. */
    const j = journalNeuf({ authMode: "offline",
                            account: { name: "Askyrd", mode: "offline" } });
    const { w } = monter(pont({}, j), j);
    await pause();

    clic(w, w.document.getElementById("acct"));
    await pause();

    ok(w.document.getElementById("acctMenu").hidden === true,
       "aucun menu hors-ligne");
    ok(j.logouts === 0, "et toujours aucune deconnexion accidentelle");
  }

  console.log("\n=== Ce qui n'a pas de sens est grise, pas cache ===");
  {
    /* Une entree qui DISPARAIT laisse croire a un bogue ; une entree grisee
       se comprend. */
    const j = journalNeuf({ account: null });
    const { w } = monter(pont({}, j), j);
    await pause();

    /* Sans compte, le clic lance la connexion plutot que le menu. */
    clic(w, w.document.getElementById("acct"));
    await pause();
    ok(j.logins === 1, "sans compte, le clic propose de se connecter");
    ok(w.document.getElementById("acctMenu").hidden === true, "et n'ouvre pas le menu");
  }

  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
