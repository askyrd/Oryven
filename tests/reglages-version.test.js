"use strict";

/* Les reglages d'une version.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il y avait
 * ------------------------------------------------------------------------
 *
 * Le dossier du jeu et la memoire vivaient dans l'onglet Options, melanges a
 * ce qui concerne le LAUNCHER — la taille de sa fenetre, son fond d'ecran,
 * son mode d'authentification. Ces reglages-la ne parlent pourtant que de la
 * partie qu'on va lancer.
 *
 * La resolution, elle, n'existait qu'a moitie : `launcher.js` acceptait
 * `width`/`height` depuis toujours, et personne ne les lui passait. Le jeu
 * demarrait donc invariablement en 854x480, quelle que soit la machine. Un
 * reglage absent se remarque ; un reglage cable d'un seul cote, non.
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
    cfgGet: async () => JSON.parse(JSON.stringify(j.cfg)),
    cfgSet: async (patch) => {
      j.patches.push(patch);
      Object.assign(j.cfg, patch);
      return JSON.parse(JSON.stringify(j.cfg));
    },
    machineMemoire: async () => ({ totalGo: 32, libreGo: 23.9 }),

    /* Les reglages de la partie vivent dans un PROFIL, pas dans la
       configuration globale : changer la memoire pour la 1.8.9 ne doit pas
       la changer pour la 1.21.11. Le pont simule donc les routes de profil,
       et `j.profil` tient lieu de fichier. */
    profilsList: async (v) => ({
      ok: true, version: v, actif: j.profil.id, profils: [j.profil],
    }),
    profilSet: async (patch) => {
      j.patches.push(patch);
      Object.assign(j.profil, patch);
      return { ok: true, profil: JSON.parse(JSON.stringify(j.profil)) };
    },
    profilChoisir: async () => ({ ok: true }),
    profilCreer: async () => ({ ok: true }),
    choisirDossierJeu: async () => ({ ok: true, path: "D:\\Jeux\\minecraft" }),
    ouvrirDossier: async (q) => { j.dossiers.push(q); return { ok: true }; },
    appInfo: async () => ({ version: "test" }),
    modCatalog: async () => [],
    modsVersions: async () => require(ROOT + "/core/ModsParVersion").table(),
    walletGet: async () => ({ balance: 0, playtime: { totalMs: 0 }, collection: {} }),
    shopMeta: async () => ({ categories: [], styles: [], rarities: [] }),
    shopIcons: async () => ({}),
    shopList: async () => [],
    licenseStatus: async () => ({ ok: true, applicable: false, licensed: true }),
    versionsList: async () => ({ ok: true, versions: [] }),
  };
  Object.assign(base, sur || {});
  return new Proxy(base, { get: (t, k) =>
    k in t ? t[k] : (typeof k === "string" ? async () => ({ ok: true }) : undefined) });
}

function journal(cfg) {
  const c = Object.assign({
    authMode: "offline", mods: {}, servers: [],
    account: { name: "Askyrd", mode: "offline" },
    gameDir: "C:\\jeu\\.minecraft", ramMax: "8G",
    largeurJeu: 854, hauteurJeu: 480, pleinEcran: false,
  }, cfg || {});

  return {
    cfg: c,
    /* Le profil part des memes valeurs : c'est ce que fait le launcher pour
       une configuration ecrite avant les profils. */
    profil: {
      id: "p1", nom: "Par defaut", version: "1.8.9",
      gameDir: c.gameDir, ramMax: c.ramMax,
      largeurJeu: c.largeurJeu, hauteurJeu: c.hauteurJeu,
      pleinEcran: c.pleinEcran,
    },
    patches: [], dossiers: [],
  };
}

const clic = (w, el) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));

const change = (w, el) => el.dispatchEvent(new w.Event("change", { bubbles: true }));
const pause = (ms) => new Promise((r) => setTimeout(r, ms || 60));

/**
 * Ouvre le panneau comme un joueur le ferait : par la tuile de version.
 *
 * `w.eval()` n'attache pas les fonctions de premier niveau a `window` —
 * appeler `w.ouvrirReglagesVersion(...)` depuis le test echouerait. C'est
 * une contrainte heureuse : on exerce ainsi le chemin reel, du clic a
 * l'affichage, plutot qu'une fonction prise isolement.
 */
async function ouvrirPanneau(w) {
  clic(w, w.document.getElementById("verChip"));
  await pause(140);
  const tuile = w.document.querySelector("#verGrid .vertile");
  if (!tuile) throw new Error("aucune tuile de version");
  clic(w, tuile.querySelector(".vertile-gear"));
  await pause(180);
}

(async () => {

  console.log("\n=== Le panneau s'ouvre sur la version, et se ferme ===");
  {
    const j = journal();
    const { w, erreurs } = monter(pont({}, j));
    await pause();

    ok(w.document.getElementById("verSet").hidden === true, "ferme au depart");

    await ouvrirPanneau(w);

    ok(w.document.getElementById("verSet").hidden === false, "ouvert a la demande");
    ok(w.document.getElementById("vsTitre").textContent === "Minecraft 1.8.9",
       "et il nomme la version : " + w.document.getElementById("vsTitre").textContent);

    /* Un panneau modal dont on ne peut sortir ni par Echap ni par le voile
       donne l'impression d'etre coince. */
    w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await pause();
    ok(w.document.getElementById("verSet").hidden === true, "Echap le ferme");

    await ouvrirPanneau(w);
    clic(w, w.document.getElementById("verSet"));
    await pause();
    ok(w.document.getElementById("verSet").hidden === true, "un clic sur le voile aussi");

    /* Echap ne ferme que la couche du DESSUS : la boite « Renommer le
       profil » se ferme, le panneau dessous reste ouvert. */
    await ouvrirPanneau(w);
    clic(w, w.document.getElementById("vsProfRenommer"));
    await pause();
    const boite = w.document.getElementById("askModal");
    if (!boite.hidden) {
      w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await pause();
      ok(boite.hidden === true, "Echap ferme la boite de saisie");
      ok(w.document.getElementById("verSet").hidden === false,
         "et seulement elle : le panneau dessous reste ouvert");
    } else {
      ok(false, "la boite de renommage s'ouvre depuis le panneau");
    }

    ok(erreurs.length === 0, "aucune erreur : " + erreurs.join(" | "));
  }

  console.log("\n=== Il montre l'etat reel, pas des valeurs par defaut ===");
  {
    const j = journal({ gameDir: "E:\\mc", ramMax: "12G",
                        largeurJeu: 1920, hauteurJeu: 1080, pleinEcran: true });
    const { w } = monter(pont({}, j));
    await pause();

    await ouvrirPanneau(w);

    ok(w.document.getElementById("vsDir").textContent === "E:\\mc",
       "le dossier courant : " + w.document.getElementById("vsDir").textContent);
    ok(w.document.getElementById("vsRam").value === "12",
       "la memoire courante : " + w.document.getElementById("vsRam").value);
    ok(w.document.getElementById("vsW").value === "1920"
       && w.document.getElementById("vsH").value === "1080",
       "la resolution courante");
    ok(w.document.getElementById("vsFull").checked === true, "et le plein ecran");
  }

  console.log("\n=== La memoire libre de la machine est annoncee ===");
  {
    /* « Vous avez tant de libre a allouer » vaut mieux qu'une regle
       generale : l'avertissement etait une phrase fixe, affichee en
       permanence, donc plus lue. */
    const j = journal();
    const { w } = monter(pont({}, j));
    await pause();
    await ouvrirPanneau(w);

    const hint = w.document.getElementById("vsRamHint").textContent;
    ok(/32 Go/.test(hint) && /23\.9|23,9/.test(hint),
       "il compte les gigaoctets reels : " + hint);

    /* Au-dela de la moitie, on le dit — et on ne le disait jamais. */
    w.document.getElementById("vsRam").value = "24";
    w.document.getElementById("vsRam").dispatchEvent(new w.Event("input", { bubbles: true }));
    await pause();
    ok(w.document.getElementById("vsRamHint").classList.contains("warn"),
       "24 Go sur 32 : l'avertissement s'allume");

    w.document.getElementById("vsRam").value = "8";
    w.document.getElementById("vsRam").dispatchEvent(new w.Event("input", { bubbles: true }));
    await pause();
    ok(!w.document.getElementById("vsRamHint").classList.contains("warn"),
       "8 Go sur 32 : il s'eteint");
  }

  console.log("\n=== Chaque reglage part vers le PROFIL, pas vers le global ===");
  {
    const j = journal();
    const { w } = monter(pont({}, j));
    await pause();
    await ouvrirPanneau(w);
    j.patches.length = 0;

    w.document.getElementById("vsRam").value = "16";
    change(w, w.document.getElementById("vsRam"));
    await pause();
    ok(j.patches.some((p) => p.ramMax === "16G"),
       "memoire : " + JSON.stringify(j.patches));

    j.patches.length = 0;
    w.document.getElementById("vsPreset").value = "1600x900";
    change(w, w.document.getElementById("vsPreset"));
    await pause();
    ok(j.patches.some((p) => p.largeurJeu === 1600 && p.hauteurJeu === 900),
       "prereglage de resolution : " + JSON.stringify(j.patches));
    ok(w.document.getElementById("vsPreset").value === "",
       "et la liste revient a son intitule, sinon elle affiche un choix fige");

    j.patches.length = 0;
    w.document.getElementById("vsFull").checked = true;
    change(w, w.document.getElementById("vsFull"));
    await pause();
    ok(j.patches.some((p) => p.pleinEcran === true), "plein ecran");

    j.patches.length = 0;
    clic(w, w.document.getElementById("vsDirPick"));
    await pause(120);
    ok(j.patches.some((p) => p.gameDir === "D:\\Jeux\\minecraft"),
       "dossier choisi au selecteur : " + JSON.stringify(j.patches));
    ok(w.document.getElementById("vsDir").textContent === "D:\\Jeux\\minecraft",
       "et le panneau le montre aussitot");
  }

  console.log("\n=== La resolution atteint reellement le jeu ===");
  {
    /* Le cablage cote processus principal : `launch()` acceptait
       `width`/`height` depuis toujours, et l'appel ne les passait pas. Un
       reglage qui s'enregistre sans jamais servir est pire qu'un reglage
       absent — il donne l'illusion d'avoir agi. */
    const main = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
    const appel = main.slice(main.indexOf("gameLauncher.launch({"));

    ok(/width: Number\(reglages\.largeurJeu\)/.test(appel.slice(0, 900)),
       "la largeur est transmise au lancement, depuis le profil");
    ok(/height: Number\(reglages\.hauteurJeu\)/.test(appel.slice(0, 900)),
       "la hauteur aussi");
    ok(/ramMax: reglages\.ramMax/.test(appel.slice(0, 900)),
       "et la memoire — sinon le profil ne servirait qu'a l'affichage");

    const lanceur = fs.readFileSync(path.join(ROOT, "launcher.js"), "utf8");
    ok(/resolution_width: width \|\| 854/.test(lanceur),
       "et le lanceur sait quoi en faire");
  }

  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
