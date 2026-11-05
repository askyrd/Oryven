"use strict";

/* Les dix écrans du launcher, montés et relus.
 *
 * ------------------------------------------------------------------------
 * Ce qu'aucun autre test ne regardait
 * ------------------------------------------------------------------------
 *
 * Les tests de ce dépôt lisent du CODE. Ils vérifient qu'un canal existe,
 * qu'un réglage est lu, qu'une table est cohérente. Aucun ne regarde ce que
 * le joueur a SOUS LES YEUX.
 *
 * Un `undefined` concaténé dans une phrase, un `NaN` dans un compteur, un
 * `[object Object]` à la place d'un nom : tout cela compile, passe les
 * contrôles, et s'affiche. C'est exactement la classe de défaut que
 * l'aperçu visuel a révélée en une minute là où les tests existants n'y
 * voyaient rien.
 *
 * ------------------------------------------------------------------------
 * Avec quel pont
 * ------------------------------------------------------------------------
 *
 * Celui de `tools/apercu-launcher.js`, et pas un second écrit ici.
 *
 * Ce point n'est pas une commodité. En montant l'interface avec un pont qui
 * rendait `fabricStatus: { installe: true }` — là où le vrai module en rend
 * onze champs — l'écran Mods affichait « compilés spécifiquement pour
 * Minecraft undefined ». J'ai failli corriger le launcher pour un défaut qui
 * venait du banc. Un faux positif pousse à « corriger » du code juste, ce
 * qui est pire que de ne rien vérifier.
 *
 * Le pont sert donc les vraies données du dépôt : le vrai catalogue de mods,
 * le vrai `FabricInstaller.status()`, le vrai catalogue de cosmétiques.
 *
 * ------------------------------------------------------------------------
 * Sa limite, qu'il faut connaître
 * ------------------------------------------------------------------------
 *
 * jsdom ne calcule aucune mise en page : `getBoundingClientRect` y rend des
 * zéros. Ce test ne voit donc PAS les débordements, les colonnes trop
 * étroites ni les chevauchements — seulement le texte. Pour le reste, il
 * faut regarder : `node tools/apercu-launcher.js` sert l'interface, pont
 * compris, et n'importe quel navigateur l'ouvre.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require("jsdom");

const { PONT, donneesReelles } = require(ROOT + "/tools/apercu-launcher");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/** Monte renderer/index.html + app.js dans jsdom, avec le pont de l'aperçu. */
async function monter(mcVersion) {
  const html = fs.readFileSync(path.join(ROOT, "renderer/index.html"), "utf8");
  const donnees = donneesReelles(mcVersion);

  const dom = new JSDOM(html, {
    runScripts: "outside-only",
    pretendToBeVisual: true,
    url: "http://localhost/",
    beforeParse(w) {
      w.__APERCU_DONNEES = JSON.parse(JSON.stringify(donnees));
      /* Le pont est écrit pour un navigateur : on l'exécute dans la fenêtre
         jsdom, où il posera `window.eg` exactement comme dans l'aperçu. */
      w.eval("(" + PONT.toString() + ")();");
      w.navigator.clipboard = { writeText: async () => {} };
      w.onerror = () => {};
      if (typeof w.matchMedia !== "function") {
        w.matchMedia = () => ({ matches: false, addEventListener() {},
          removeEventListener() {}, addListener() {}, removeListener() {} });
      }
    },
  });

  const w = dom.window;
  const erreurs = [];
  w.console.error = (...a) => erreurs.push(a.join(" ").slice(0, 160));

  w.eval(fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8"));
  await new Promise((r) => setTimeout(r, 400));

  /* Un recouvrement — porte de licence, feuille de pseudo — intercepte les
     clics. On le lève pour pouvoir visiter les écrans, et on le DIT. */
  const leves = [];
  for (const e of w.document.querySelectorAll('#ov, #licGate, [role="dialog"]')) {
    if (e.classList.contains("on")) { leves.push(e.id || e.className); e.classList.remove("on"); }
  }

  return { w, erreurs, leves };
}

/* Trois etats, et non un seul.
 *
 * Une epreuve l'a impose : remettre un `undefined` dans le message « les
 * mods sont compiles pour… » laissait le test VERT, parce que ce message ne
 * s'affiche que lorsque les mods ne couvrent PAS la version choisie — et le
 * banc n'en visitait qu'une, ou ils la couvrent. Un texte casse dans une
 * branche rare ne se voit que si l'on y va.
 *
 *   1.8.9     LegacyFabric, mods compatibles
 *   1.21.11   Fabric, mods compatibles
 *   1.20.1    Fabric, mods INCOMPATIBLES — la branche qui manquait
 */
const ETATS = ["1.8.9", "1.21.11", "1.20.1"];

/* ====================================================================== */
console.log("\n=== Les dix ecrans s'ouvrent ===");

(async () => {
  const { w, erreurs, leves } = await monter(ETATS[0]);
  const doc = w.document;

  const vues = [...doc.querySelectorAll("nav.rail button[data-go]")]
    .map((b) => b.dataset.go);
  ok(vues.length >= 10, vues.length + " ecrans au rail : " + vues.join(", "));
  if (leves.length) console.log("         (recouvrement leve pour la visite : " + leves.join(", ") + ")");

  const absents = vues.filter((v) => !doc.getElementById(v));
  ok(absents.length === 0,
     absents.length ? "boutons de rail sans section : " + absents.join(", ")
                    : "chaque bouton du rail designe une section qui existe");

  /* ==================================================================== */
  console.log("\n=== Aucun ecran n'affiche de texte casse ===");

  /* `null` n'est pas cherche : il apparait legitimement dans des libelles
     ordinaires. Les trois autres ne sortent jamais d'une intention. */
  const MOTIFS = ["undefined", "NaN", "[object Object]"];
  const casses = [];
  const vides = [];
  const contenus = {};

  for (const etat of ETATS) {
    /* Le premier etat est deja monte ; les suivants demandent une page
       neuve, l'interface lisant sa version au demarrage. */
    const page = etat === ETATS[0] ? { w, doc } : await (async () => {
      const m = await monter(etat);
      return { w: m.w, doc: m.w.document };
    })();

    for (const v of vues) {
      const bouton = page.doc.querySelector(`nav.rail button[data-go="${v}"]`);
      if (!bouton) continue;
      bouton.dispatchEvent(new page.w.MouseEvent("click", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 200));

      const sec = page.doc.getElementById(v);
      if (!sec) continue;
      const texte = (sec.textContent || "").replace(/\s+/g, " ").trim();
      contenus[v] = Math.max(contenus[v] || 0, texte.length);

      for (const m of MOTIFS) {
        const i = texte.indexOf(m);
        if (i >= 0) {
          casses.push(etat + " / " + v + " : « …"
            + texte.slice(Math.max(0, i - 45), i + m.length + 25) + "… »");
        }
      }
      /* Un ecran qui ne dit rien du tout est une page blanche pour le
         joueur. Le seuil est bas expres : certains sont sobres. */
      if (texte.length < 40 && !vides.includes(v)) vides.push(v + " (" + texte.length + " car.)");
    }
  }

  ok(casses.length === 0,
     casses.length ? casses.length + " texte(s) casse(s) :\n       " + casses.join("\n       ")
                   : "les " + vues.length + " ecrans sont lisibles dans les " + ETATS.length
                     + " etats — ni undefined, ni NaN, ni [object Object]");
  ok(vides.length === 0,
     vides.length ? "ecran(s) quasi vide(s) : " + vides.join(", ")
                  : "et aucun n'est vide : de "
                    + Math.min(...Object.values(contenus)) + " a "
                    + Math.max(...Object.values(contenus)) + " caracteres");

  /* ==================================================================== */
  console.log("\n=== Les ecrans se remplissent vraiment ===");
  {
    /* Le piège : un banc qui sert des listes vides rend tous les écrans
       sobres, et le contrôle ci-dessus passe sur une interface qui ne montre
       rien. On vérifie donc que l'écran Mods porte bien ses cartes. */
    const mods = doc.getElementById("mods");
    const cartes = mods.querySelectorAll("label, .mod, [data-mod]").length;
    ok(cartes >= 20,
       cartes + " controles de mod affiches — le banc sert bien le vrai catalogue");

    const d = donneesReelles();
    ok(Object.keys(d.modsVersions || {}).length >= 2,
       "la table des mods par version couvre "
       + Object.keys(d.modsVersions || {}).join(", "));
    ok(d.fabricStatus && Array.isArray(d.fabricStatus.versionsMods)
         && d.fabricStatus.versionsMods.length >= 1,
       "fabricStatus vient du vrai module (versions couvertes : "
       + (d.fabricStatus && (d.fabricStatus.versionsMods || []).join(", ")) + ")");

    /* La branche ou les mods ne couvrent pas la version choisie doit etre
       ATTEIGNABLE, sinon le balayage ci-dessus n'y passe jamais et le
       controle vaut pour deux etats sur trois. */
    const incompatible = donneesReelles("1.20.1");
    ok(incompatible.fabricStatus.modsWork === false,
       "l'etat « mods incompatibles » est bien atteint par le banc (1.20.1)");
  }

  /* ==================================================================== */
  console.log("\n=== L'interface ne se plaint pas en montant ===");
  {
    /* Les erreurs du pont simulé ne comptent pas : il ne couvre pas les
       quatre-vingts méthodes du vrai preload. On ne retient que ce qui vient
       du code du launcher lui-même. */
    const siennes = erreurs.filter((e) =>
      !/eg\.|pont|not a function|undefined is not/i.test(e));
    ok(siennes.length === 0,
       siennes.length ? siennes.length + " erreur(s) : " + siennes.slice(0, 3).join(" | ")
                      : "aucune erreur imputable au launcher ("
                        + erreurs.length + " du pont simule, ignorees)");
  }

  console.log(fails === 0 ? "\necrans-sains : tout est vert." : "\n" + fails + " echec(s)");
  process.exit(fails ? 1 : 0);
})().catch((e) => {
  console.log("  ECHEC  le scenario s'est rompu : " + (e && e.stack || e));
  process.exit(1);
});
