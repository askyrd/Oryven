"use strict";

/* Reentrance : deux fois la meme action, avant que la premiere ait repondu.
 *
 * Un garde pose AVANT un `await` ne garde rien. Le drapeau qu'il consulte
 * n'est affecte qu'apres l'aller-retour, si bien que deux appels rapproches
 * le franchissent tous les deux. Ce fichier verifie les deux endroits ou ce
 * piege etait reellement present dans le launcher.
 *
 *  1. Boutique — `initShop()` : deux `go("shop")` rapproches (un double-clic
 *     sur l'onglet suffit) rechargeaient les metadonnees deux fois, doublant
 *     les entrees des listes de filtres ET tous les ecouteurs. Verifie ici en
 *     executant le VRAI renderer/app.js dans jsdom.
 *
 *  2. Lancement — `game-launch` : `if (child) return` ne pouvait rien
 *     empecher, `child` n'etant affecte qu'apres l'installation complete
 *     (plusieurs minutes au premier lancement). Verifie sur la structure du
 *     source : le verrou doit etre pose avant le premier await et libere
 *     dans un `finally`.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require("jsdom");
const { codeSeul } = require("./helpers/code-seul");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* Fabrique un faux pont. `sur` permet de remplacer une methode precise ;
   tout le reste rend une forme plausible, pour que le demarrage aille au
   bout comme avec le vrai pont. */
function pont(sur) {
  const base = {
    cfgGet:      async () => ({ authMode: "offline", mods: {}, servers: [], account: null }),
    appInfo:     async () => ({ version: "test" }),
    modCatalog:  async () => [],
    modsVersions: async () => require(ROOT + "/core/ModsParVersion").table(),
    shopList:    async () => ({ items: [], total: 0 }),
    walletGet:   async () => ({ balance: 0, playtime: { totalMs: 0 }, collection: {} }),
    shopMeta:    async () => JSON.parse(JSON.stringify(META)),
  };
  Object.assign(base, sur || {});
  return new Proxy(base, { get: (t, k) =>
    k in t ? t[k] : (typeof k === "string" ? async () => ({ ok: true }) : undefined) });
}

/* Monte le vrai renderer/app.js dans jsdom avec ce pont. */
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

const META = {
  categories: [{ id: "cape", name: "Capes" }, { id: "aura", name: "Auras" }],
  styles:     [{ id: "neon", name: "Neon" }],
  rarities:   [{ id: "rare", name: "Rare" }, { id: "commun", name: "Commun" }],
};

(async () => {
  console.log("\n=== Boutique : ouvrir deux fois avant la reponse ===");
  {
    let appels = 0;
    const rejets = [];
    const surRejet = (r) => rejets.push(String((r && r.stack) || r));
    process.on("unhandledRejection", surRejet);

    const { w, erreurs } = monter(pont({
      shopMeta: async () => {
        appels++;
        /* Le vrai pont fait un aller-retour IPC : il n'est pas instantane.
           C'est precisement cette fenetre que le garde laissait ouverte. */
        await new Promise((r) => setTimeout(r, 30));
        return JSON.parse(JSON.stringify(META));
      },
    }));

    const nav = w.document.querySelector('[data-go="shop"]');
    nav.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    nav.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 300));

    ok(appels === 1,
      "les metadonnees ne sont chargees qu'une fois (vu : " + appels + ")");

    /* Les listes de filtres portent une entree « toutes » en plus de celles
       du catalogue : ce qui compte est qu'aucune ne soit DOUBLEE. */
    const compte = (id) => {
      const sel = w.document.getElementById(id);
      return sel ? sel.querySelectorAll("option").length : -1;
    };
    ok(compte("shopRarity") <= META.rarities.length + 1,
      "le filtre Rarete n'a pas d'entrees dupliquees (vu : " + compte("shopRarity") + ")");
    ok(compte("shopCat") <= META.categories.length + 1,
      "le filtre Categorie n'a pas d'entrees dupliquees (vu : " + compte("shopCat") + ")");

    process.removeListener("unhandledRejection", surRejet);
    ok(rejets.length === 0,
      "aucune promesse rejetee sans rattrapage"
      + (rejets.length ? " : " + rejets[0].slice(0, 120) : ""));
    ok(erreurs.length === 0,
      "aucune erreur au demarrage" + (erreurs.length ? " : " + erreurs[0].slice(0, 120) : ""));
  }

  console.log("\n=== Boutique : un echec laisse une nouvelle tentative possible ===");
  {
    let appels = 0;
    const { w } = monter(pont({
      shopMeta: async () => {
        appels++;
        await new Promise((r) => setTimeout(r, 10));
        if (appels === 1) throw new Error("relais injoignable");
        return JSON.parse(JSON.stringify(META));
      },
    }));

    const nav = w.document.querySelector('[data-go="shop"]');
    nav.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 120));
    nav.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 200));

    ok(appels === 2,
      "apres un echec, rouvrir la Boutique reessaie (vu : " + appels + " appels)");
  }

  console.log("\n=== Catalogue de mods illisible : le repli est REELLEMENT applique ===");
  {
    /* core/mod-catalog.json est charge par `require` cote principal et rendu
       tel quel : corrompu en objet, il arrive ici sans rejet. Le controle le
       detectait et l'annoncait, puis renderMods() levait sur .forEach et tout
       le demarrage s'arretait la. */
    const { w, erreurs } = monter(pont({ modCatalog: async () => ({ casse: true }) }));
    await new Promise((r) => setTimeout(r, 120));

    ok(erreurs.length === 0,
      "un catalogue non conforme n'interrompt pas le demarrage"
      + (erreurs.length ? " : " + erreurs[0].slice(0, 140) : ""));

    /* La preuve que le demarrage est alle jusqu'au bout : les ecrans qui
       suivent renderMods() dans start() ont bien ete rendus.
       Le journal ne se peint que lorsqu'on le regarde : on ouvre sa vue. */
    w.document.querySelector('[data-go="journal"]')
      .dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    const journal = w.document.getElementById("console");
    ok(journal && /Catalogue des mods illisible/.test(journal.textContent),
      "le joueur est prevenu que le catalogue est illisible");
    ok(journal && /pret\./.test(journal.textContent),
      "le demarrage se poursuit apres l'avertissement (message « pret »)");
  }

  console.log("\n=== Lancement : le verrou tient avant le premier await ===");
  {
    const brut = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");

    /* On REPERE dans la source brute — codeSeul() remplace les chaines par
       "" et ferait disparaitre le nom du canal — puis on n'analyse que le
       code de la tranche ainsi trouvee. */
    const i = brut.indexOf('ipcMain.handle("game-launch"');
    ok(i !== -1, "le gestionnaire game-launch existe");
    const handler = codeSeul(brut.slice(i, i + 700));

    ok(/lancementEnCours/.test(handler),
      "le gestionnaire game-launch consulte un verrou de lancement");

    /* L'ordre est tout : pose APRES un await, le verrou serait aussi
       inoperant que le `if (child)` qu'il remplace. */
    const posePos  = handler.indexOf("lancementEnCours = true");
    const awaitPos = handler.indexOf("await");
    ok(posePos !== -1 && awaitPos !== -1 && posePos < awaitPos,
      "le verrou est pose AVANT le premier await, pas apres");

    ok(/finally\s*\{[\s\S]*?lancementEnCours\s*=\s*false/.test(handler),
      "le verrou est libere dans un finally — un echec ne doit pas bloquer le launcher");

    /* Le corps du lancement vit dans sa propre fonction : c'est ce qui permet
       au finally d'englober TOUS les retours, y compris les nombreux retours
       precoces d'erreur. */
    ok(/async function lancerPartie\s*\(/.test(codeSeul(brut)),
      "le corps du lancement est isole dans lancerPartie()");
  }


  /* ====================================================================== */
  console.log("\n=== Tout rendu qui vide avant d'attendre porte un garde ===");
  {
    /* Pourquoi ce balayage s'ajoute aux deux cas nommes ci-dessus.
     *
     * L'en-tete de ce fichier annonçait « les deux endroits ou ce piege etait
     * reellement present ». Il y en avait six. Les quatre autres dormaient
     * parce que personne ne les avait cherches : on avait corrige des cas, pas
     * un motif.
     *
     * `renderProfilsMods` a fini par le montrer en public — six pastilles pour
     * deux profils — le jour ou la sequence de demarrage s'est resserree.
     * Elle vidait sa boite AVANT d'attendre : deux appels rapproches vidaient
     * chacun, puis ajoutaient chacun leurs elements dans la meme boite deja
     * videe.
     *
     * ----------------------------------------------------------------
     * Ce qu'on mesure
     * ----------------------------------------------------------------
     *
     * Une fonction `async` qui, dans cet ordre : vide une boite, attend, puis
     * AJOUTE. Les trois conditions comptent.
     *
     * Sans ajout apres l'attente, deux appels concurrents ne peuvent rien
     * cumuler — `renderServers` remplit tout avant son premier `await`, et
     * sortait pourtant de la premiere version de ce balayage. Un faux positif
     * se corrige dans l'outil, pas en l'ignorant dans le rapport.
     *
     * Le vidage reste ou il est, volontairement : il donne au joueur le signe
     * immediat que quelque chose se recharge. C'est l'ECRITURE qui est gardee,
     * par `nouvelleDemande` — une seule implementation pour toutes les vues,
     * parce que cinq copies d'un meme compteur seraient cinq occasions de
     * diverger. */

    const src = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/\/\/[^\n]*/g, " ");

    function corpsDe(s, depuis) {
      const i = s.indexOf("{", depuis);
      if (i < 0) return null;
      let n = 0;
      for (let j = i; j < s.length; j++) {
        if (s[j] === "{") n++;
        else if (s[j] === "}") { n--; if (n === 0) return s.slice(i + 1, j); }
      }
      return null;
    }

    const sansGarde = [];
    let examinees = 0, exposees = 0;

    for (const m of src.matchAll(/\basync\s+function\s+(\w+)\s*\([^)]*\)\s*\{/g)) {
      const b = corpsDe(src, m.index + m[0].length - 1);
      if (b === null) continue;
      examinees++;

      const vidage = b.search(/\.(textContent|innerHTML)\s*=\s*""/);
      const attente = b.search(/\bawait\b/);
      if (vidage < 0 || attente < 0 || vidage > attente) continue;
      if (!/appendChild|insertBefore|append\(/.test(b.slice(attente))) continue;

      exposees++;

    /* Un garde, c'est trois choses DANS CET ORDRE, pas un mot quelque part.

       La premiere version de ce balayage cherchait la simple presence de
       « encoreMoi » dans le corps. Les deux epreuves sont passees au vert :
       en retirant la DECLARATION et en laissant le test, le mot etait
       toujours la et le garde restait muet. Il mesurait une orthographe,
       pas un mecanisme — le defaut meme qu'on traque ailleurs. */
    const decl = b.search(/nouvelleDemande\s*\(|\+\+\s*generation/);
    const test = b.search(/if\s*\(\s*!\s*encoreMoi\s*\(\s*\)\s*\)|if\s*\(\s*moi\s*!==\s*generation/);
    const ajout = attente + b.slice(attente).search(/appendChild|insertBefore|append\(/);

    const correct = decl >= 0 && decl < attente
                 && test > attente && test < ajout;
    if (!correct) {
      sansGarde.push(m[1] + (decl < 0 ? " (aucune demande ouverte)"
        : test < 0 ? " (demande ouverte, jamais verifiee)"
        : test < attente ? " (verifiee AVANT l'attente : ne garde rien)"
        : " (verifiee apres le premier ajout : trop tard)"));
    }
    }

    /* Deux filets. Un balayage qui n'examine rien, ou qui ne trouve aucune
       fonction exposee, passerait l'assertion suivante sans rien prouver. */
    ok(examinees > 20, examinees + " fonction(s) async examinee(s)");
    ok(exposees > 0,
       exposees + " rendu(s) exposes au doublement (vidage, attente, ajout)");

    ok(sansGarde.length === 0,
       sansGarde.length === 0
         ? "tous portent un garde de demande"
         : sansGarde.length + " rendu(s) sans garde — deux appels rapproches "
           + "doubleront l'affichage : " + sansGarde.join(", "));
  }
  console.log(fails ? "\n" + fails + " echec(s)" : "\nTout est vert");
  process.exit(fails ? 1 : 0);
})();
