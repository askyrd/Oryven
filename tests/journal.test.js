"use strict";

/* Le journal : chercher, filtrer, et ne pas se faire arracher la page.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il y avait
 * ------------------------------------------------------------------------
 *
 * Les lignes etaient ecrites directement dans le document. Cela rendait tout
 * le reste impossible : on ne peut filtrer, chercher ni recompter ce qu'on
 * n'a pas garde. Le journal etait un mur sans prise — et c'est pourtant le
 * seul endroit ou regarder quand quelque chose se passe mal, avec deux mille
 * lignes ecrites en une minute de telechargement.
 *
 * Elles vivent desormais dans un tableau, dont le document n'est qu'une vue.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require("jsdom");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

process.on("unhandledRejection", () => { /* juges via `erreurs` */ });

function monter(sur) {
  const html = fs.readFileSync(path.join(ROOT, "renderer/index.html"), "utf8");
  const journal = { dossiers: [], copie: null, surLog: null, surProgres: null };

  const base = {
    /* Les deux canaux par lesquels le journal se remplit reellement. On les
       retient pour pouvoir les declencher : appeler `pushLog` directement
       serait impossible de toute facon — `w.eval()` n'attache pas les
       fonctions de premier niveau a `window` — et ce serait tester une
       fonction plutot que le chemin qui l'emprunte. */
    onGameLog: (cb) => { journal.surLog = cb; },
    onGameProgress: (cb) => { journal.surProgres = cb; },
    cfgGet: async () => ({ authMode: "offline", mods: {}, servers: [], account: null }),
    ouvrirDossier: async (q) => { journal.dossiers.push(q); return { ok: true }; },
    appInfo: async () => ({ version: "test" }),
    modCatalog: async () => [],
    modsVersions: async () => require(ROOT + "/core/ModsParVersion").table(),
    walletGet: async () => ({ balance: 0, playtime: { totalMs: 0 }, collection: {} }),
    shopMeta: async () => ({ categories: [], styles: [], rarities: [] }),
    shopIcons: async () => ({}),
    shopList: async () => [],
    versionsList: async () => ({ ok: true, versions: [] }),
  };
  Object.assign(base, sur || {});
  const eg = new Proxy(base, { get: (t, k) =>
    k in t ? t[k] : (typeof k === "string" ? async () => ({ ok: true }) : undefined) });

  const dom = new JSDOM(html, {
    runScripts: "outside-only", pretendToBeVisual: true, url: "http://localhost/",
    beforeParse(w) {
      w.eg = eg;
      w.navigator.clipboard = { writeText: async (t) => { journal.copie = t; } };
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
  /* Ce que le launcher produit, par les deux canaux reels :
       une etape de preparation -> ligne « systeme »
       une ligne du jeu         -> « jeu », ou « erreur » si elle en parle */
  /* Le journal ne se repeint que lorsqu'on le REGARDE (un repeint par
     image, pas un par ligne) : on ouvre donc sa vue, comme le joueur. */
  journal.ouvrir = () => {
    const nav = w.document.querySelector('[data-go="journal"]');
    nav.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  };

  journal.semer = () => {
    journal.ouvrir();
    /* Le launcher ecrit deja quelques lignes a son demarrage — sa version,
       l'etat du catalogue de mods. On repart d'une ardoise nette pour que
       les comptes portent sur ce que le test pose, et pas sur ce qui s'y
       trouvait deja. */
    const vider = w.document.getElementById("logClear");
    vider.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));

    journal.surProgres({ pct: 10, label: "Lecture du manifeste de version..." });
    journal.surProgres({ pct: 90, label: "Lancement de Minecraft 1.8.9" });
    journal.surLog("[main/INFO]: Loading Minecraft 1.8.9 with Fabric Loader");
    journal.surLog("[Client thread/INFO]: Setting user: Askyrd");
    journal.surLog("[Client thread/FATAL]: Error executing task");
    journal.surLog("java.lang.NullPointerException");
  };

  return { w, erreurs, journal };
}

const clic = (w, el) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
const pause = (ms) => new Promise((r) => setTimeout(r, ms || 60));

/** Les lignes reellement affichees. */
const affichees = (w) =>
  [...w.document.querySelectorAll("#console .log")]
    .map((r) => r.querySelector(".log-m").textContent);

(async () => {

  console.log("\n=== Les lignes sont gardees, pas seulement affichees ===");
  {
    const { w, erreurs, journal } = monter();
    await pause();

    journal.semer();
    await pause();

    ok(affichees(w).length === 6, "les six lignes sont posees : " + affichees(w).length);
    ok(/^6 lignes$/.test(w.document.getElementById("logCount").textContent),
       "et comptees : " + w.document.getElementById("logCount").textContent);
    ok(erreurs.length === 0, "aucune erreur : " + erreurs.join(" | "));
  }

  console.log("\n=== La recherche filtre, et surligne ===");
  {
    const { w, journal } = monter();
    await pause();
    journal.semer();

    const champ = w.document.getElementById("logSearch");
    champ.value = "minecraft";
    champ.dispatchEvent(new w.Event("input", { bubbles: true }));
    await pause();

    const vues = affichees(w);
    ok(vues.length === 2 && vues.every((l) => /minecraft/i.test(l)),
       "seules les lignes correspondantes restent : " + vues.length);

    ok(w.document.querySelectorAll("#console .log-hit").length >= 2,
       "et la portion trouvee est surlignee");

    /* Le texte pose par morceaux, jamais en innerHTML : une ligne de journal
       contient ce que le jeu a bien voulu ecrire, chevrons compris. */
    const app = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8");
    const bloc = app.slice(app.indexOf("function poserTexte"),
                           app.indexOf("function peindreJournal"));

    /* Les deux ancres existent, et dans cet ordre : une tranche vide ferait
       passer l'assertion d'absence ci-dessous, qui declarerait le
       surlignage sans injection HTML en ne lisant plus rien. */
    ok(bloc.length > 0, "la zone de surlignage est bien delimitee");

    ok(!/innerHTML/.test(bloc),
       "le surlignage n'injecte pas de HTML — le journal vient du dehors");

    ok(/2 sur 6/.test(w.document.getElementById("logCount").textContent),
       "le compteur dit combien sur combien : "
       + w.document.getElementById("logCount").textContent);

    clic(w, w.document.getElementById("logSearchClear"));
    await pause();
    ok(affichees(w).length === 6, "et l'effacement rend toutes les lignes");
  }

  console.log("\n=== Les filtres par famille ===");
  {
    const { w, journal } = monter();
    await pause();
    journal.semer();

    const bouton = (n) => w.document.querySelector('.jr-lvl[data-niveau="' + n + '"]');

    clic(w, bouton("game"));
    await pause();
    ok(affichees(w).length === 4,
       "sans le jeu, il reste systeme et erreurs : " + affichees(w).length);
    ok(!bouton("game").classList.contains("on"),
       "et le bouton montre qu'il est eteint — sinon on cherche une ligne "
       + "qu'on a soi-meme masquee");

    clic(w, bouton("sys"));
    await pause();
    const restantes = affichees(w);
    ok(restantes.length === 2 && restantes.every((l) => /Error|Null/.test(l)),
       "il ne reste que les erreurs : " + restantes.length);

    clic(w, bouton("game"));
    clic(w, bouton("sys"));
    await pause();
    ok(affichees(w).length === 6, "et tout revient");
  }

  console.log("\n=== Un journal vide le dit ===");
  {
    /* « Rien ne s'affiche » et « tout est masque » se ressemblent a l'ecran
       et n'appellent pas la meme reaction. */
    const { w, journal } = monter();
    await pause();
    journal.semer();

    const champ = w.document.getElementById("logSearch");
    champ.value = "introuvable-xyz";
    champ.dispatchEvent(new w.Event("input", { bubbles: true }));
    await pause();

    const vide = w.document.querySelector("#console .jr-vide");
    ok(vide !== null, "un message remplace la liste vide");
    ok(/masquee/.test(vide.textContent),
       "et il distingue « rien » de « tout est filtre » : " + vide.textContent);
  }

  console.log("\n=== Les outils ===");
  {
    const { w, journal } = monter();
    await pause();
    journal.semer();

    clic(w, w.document.getElementById("logDense"));
    await pause();
    ok(w.document.getElementById("console").classList.contains("dense"),
       "la densite resserree s'applique");

    clic(w, w.document.getElementById("logWrap"));
    await pause();
    ok(w.document.getElementById("console").classList.contains("wrap"),
       "la coupure des lignes longues aussi");

    clic(w, w.document.getElementById("logFolder"));
    await pause(120);
    /* Le renderer NOMME un dossier ; il n'en decrit jamais le chemin. */
    ok(journal.dossiers.length === 1 && journal.dossiers[0] === "journaux",
       "le bouton dossier nomme « journaux » : " + JSON.stringify(journal.dossiers));

    /* La copie prend ce qui est AFFICHE : recopier deux mille lignes quand
       on en regarde douze n'aide personne. */
    const champ = w.document.getElementById("logSearch");
    champ.value = "null";
    champ.dispatchEvent(new w.Event("input", { bubbles: true }));
    await pause();

    clic(w, w.document.getElementById("logCopy"));
    await pause(120);
    ok(journal.copie !== null && journal.copie.split("\n").length === 1,
       "la copie suit le filtre : " + JSON.stringify(journal.copie));

    clic(w, w.document.getElementById("logClear"));
    await pause();
    ok(w.document.querySelector("#console .jr-vide") !== null,
       "et « Vider » vide reellement le modele, pas seulement l'affichage");
  }

  console.log("\n=== Le journal reste borne ===");
  {
    /* Un telechargement ecrit deux mille lignes en une minute. Les garder
       toutes ferait grossir la page sans fin. */
    const { w, journal } = monter();
    await pause();

    const app = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8");
    const max = Number(/const LOG_MAX = (\d+)/.exec(app)[1]);
    journal.ouvrir();

    for (let i = 0; i < max + 40; i++) journal.surLog("ligne " + i);
    await pause();

    ok(affichees(w).length === max,
       "au-dela de " + max + " lignes, les plus anciennes partent : "
       + affichees(w).length);
    ok(affichees(w)[0] === "ligne 40",
       "et ce sont bien les plus anciennes : " + affichees(w)[0]);
  }

  console.log("\n=== Hors de sa vue, le journal ne repeint pas ===");
  {
    /* Chaque ligne recue repeignait les cinq cents dernieres, meme quand le
       joueur regardait l'accueil : des saccades au lancement pour un ecran
       invisible. Les lignes sont gardees, et peintes a l'ouverture. */
    const { w, journal } = monter();
    await pause();
    journal.ouvrir();
    clic(w, w.document.getElementById("logClear"));
    clic(w, w.document.querySelector('[data-go="home"]'));
    await pause();

    for (let i = 0; i < 30; i++) journal.surLog("cache " + i);
    await pause();
    ok(affichees(w).length === 0, "rien n'est peint pendant qu'on regarde ailleurs");

    journal.ouvrir();
    await pause();
    ok(affichees(w).length === 30, "et tout apparait a l'ouverture : " + affichees(w).length);
  }

  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
