"use strict";

/* L'ecran Mods, vu par un joueur, sur chacune des deux versions.
 *
 * ------------------------------------------------------------------------
 * Ce qu'on corrige, et pourquoi aucun test ne pouvait le voir
 * ------------------------------------------------------------------------
 *
 * L'interface tenait deux listes ecrites en dur — les mods forces, les mods
 * sans effet — et les appliquait a toutes les versions. C'etait vrai tant
 * qu'il n'y en avait qu'une. Depuis la 1.21.11, c'est faux deux fois :
 *
 *   - cinq cosmetiques y sont FORCES. Le launcher les presentait comme des
 *     cases a cocher : les decocher ne faisait rien, sans un mot ;
 *   - « hitdelay » etait grise PARTOUT, alors qu'il fonctionne en 1.21. La
 *     1.8.9 est la seule a n'avoir aucun delai d'attaque a montrer, la
 *     notion datant de la 1.9.
 *
 * Les tests qui existaient lisaient la SOURCE de app.js a la recherche de
 * ces listes. Ils verifiaient donc qu'elles etaient ecrites, pas qu'elles
 * disaient vrai — et n'avaient aucun moyen de remarquer qu'une seule liste
 * servait a deux versions.
 *
 * Celui-ci monte la vraie page et compte les vraies cartes, sur une version
 * puis sur l'autre.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require("jsdom");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

process.on("unhandledRejection", () => { /* juges via `erreurs` */ });

const TABLE = require(ROOT + "/core/ModsParVersion").table();
const CATALOGUE = require(ROOT + "/core/mod-catalog.json");

function monter(cfg) {
  const etat = { cfg: Object.assign({
    authMode: "offline", mods: {}, servers: [],
    account: { name: "Askyrd", mode: "offline" },
    gameDir: "C:\\jeu\\.minecraft", lastVersion: "1.8.9",
  }, cfg || {}) };

  const base = {
    cfgGet: async () => JSON.parse(JSON.stringify(etat.cfg)),
    cfgSet: async (patch) => { Object.assign(etat.cfg, patch); return etat.cfg; },
    appInfo: async () => ({ version: "test" }),
    modCatalog: async () => CATALOGUE,
    modsVersions: async () => TABLE,
    walletGet: async () => ({ balance: 0, playtime: { totalMs: 0 }, collection: {} }),
    shopMeta: async () => ({ categories: [], styles: [], rarities: [] }),
    shopIcons: async () => ({}),
    shopList: async () => [],
    licenseStatus: async () => ({ ok: true, applicable: false, licensed: true }),
    versionsList: async () => ({ ok: true, versions: [] }),
  };
  const eg = new Proxy(base, { get: (t, k) =>
    k in t ? t[k] : (typeof k === "string" ? async () => ({ ok: true }) : undefined) });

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
  return { w, erreurs, etat };
}

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

/* Les cartes visibles, par nom affiche — c'est ce que le joueur lit. */
function cartes(w) {
  return [...w.document.querySelectorAll("#modBody .mod")].map((c) => ({
    nom: c.querySelector(".mod-name").textContent.replace("\u25C6", "").trim(),
    grisee: c.classList.contains("unavailable"),
    raison: (c.querySelector(".mod-unavailable") || {}).textContent || "",
  }));
}

function nomDe(id) {
  for (const g of CATALOGUE) for (const m of g.items) if (m.id === id) return m.n;
  return id;
}

(async () => {
  const { w, erreurs } = monter();
  await attendre(400);

  console.log("\n=== 1.8.9 : ce que la page montre ===");
  {
    const vues = cartes(w);
    const t = TABLE["1.8.9"];

    ok(vues.length > 0, vues.length + " cartes affichees");

    /* Les mods forces n'ont pas de carte du tout : une case verrouillee se
       confondrait avec un reglage. */
    for (const id of t.permanents) {
      ok(!vues.some((c) => c.nom === nomDe(id)),
         "« " + nomDe(id) + " » est force, donc sans carte");
    }

    /* hitdelay : present au catalogue, absent de l'arbre 1.8.9. La carte
       reste, grisee, et dit POURQUOI — disparaitre sans explication est plus
       deroutant qu'une carte inerte qui se justifie. */
    const hd = vues.find((c) => c.nom === nomDe("hitdelay"));
    ok(hd !== undefined, "« " + nomDe("hitdelay") + " » a bien une carte");
    ok(hd && hd.grisee, "elle est grisee");
    ok(hd && /1\.8\.9/.test(hd.raison),
       "et la raison nomme la version : " + (hd ? hd.raison : ""));

    /* Les inertes, eux, ne parlent pas de version : ils ne feront rien
       nulle part. Confondre les deux raisons etait precisement le defaut. */
    const rep = vues.find((c) => c.nom === nomDe("replay"));
    ok(rep && rep.grisee, "« " + nomDe("replay") + " » est grise aussi");
    ok(rep && !/1\.8\.9|1\.21/.test(rep.raison),
       "mais sans parler de version : " + (rep ? rep.raison : ""));

    /* Et la cape, reglable sur cette version, a une vraie case. */
    const cape = vues.find((c) => c.nom === nomDe("cosmeticcape"));
    ok(cape !== undefined && !cape.grisee,
       "« " + nomDe("cosmeticcape") + " » est reglable en 1.8.9");

    ok(/1\.8\.9/.test(w.document.getElementById("modLead").textContent),
       "l'en-tete dit de quelle version il parle : "
       + w.document.getElementById("modLead").textContent.slice(0, 70));
  }

  console.log("\n=== On passe en 1.21.11 ===");
  {
    const avant = cartes(w).length;

    const carte121 = [...w.document.querySelectorAll("#verGrid .vcard, #verGrid button")]
      .find((b) => /1\.21\.11/.test(b.textContent));
    ok(carte121 !== undefined, "la 1.21.11 se choisit depuis la grille");
    if (carte121) carte121.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    await attendre(400);

    const vues = cartes(w);
    const t = TABLE["1.21.11"];

    ok(vues.length !== avant,
       "la page a change : " + avant + " cartes -> " + vues.length);

    /* Les cinq cosmetiques forces en 1.21 perdent leur carte : les decocher
       n'aurait rien fait. */
    for (const id of ["cosmeticcape", "cosmeticfx", "cosmeticcrosshair",
                      "cosmetickill", "nametag"]) {
      ok(t.permanents.includes(id), id + " est bien force en 1.21.11");
      ok(!vues.some((c) => c.nom === nomDe(id)),
         "« " + nomDe(id) + " » n'a plus de carte en 1.21.11");
    }

    /* hitdelay redevient reglable : c'est la version ou il fonctionne. */
    const hd = vues.find((c) => c.nom === nomDe("hitdelay"));
    ok(hd !== undefined && !hd.grisee,
       "« " + nomDe("hitdelay") + " » est reglable en 1.21.11"
       + (hd && hd.grisee ? " — grise a tort : " + hd.raison : ""));

    /* L'emote aussi, sur les deux versions desormais. */
    const em = vues.find((c) => c.nom === nomDe("cosmeticemote"));
    ok(em !== undefined && !em.grisee, "« " + nomDe("cosmeticemote") + " » aussi");

    ok(/1\.21\.11/.test(w.document.getElementById("modLead").textContent),
       "et l'en-tete suit : "
       + w.document.getElementById("modLead").textContent.slice(0, 70));
  }

  console.log("\n=== Le compte d'actifs suit la version ===");
  {
    /* Le compteur additionnait les mods coches et une taille de liste fixe.
       Il annoncait donc le meme total sur les deux versions, alors que
       sept modules tournent d'office en 1.21 contre deux en 1.8.9. */
    const tally = w.document.getElementById("modTally").textContent;
    ok(/\d+ actifs?/.test(tally), "le compteur s'affiche : " + tally);
    const n = parseInt(tally, 10);
    ok(n >= TABLE["1.21.11"].permanents.length,
       "il compte au moins les " + TABLE["1.21.11"].permanents.length
       + " modules forces de la 1.21.11 : " + n);
  }

  console.log("\n--- Erreurs ---");
  console.log(erreurs.length ? erreurs.map((e) => "  " + e).join("\n") : "  aucune");
  ok(erreurs.length === 0, "aucune erreur pendant le scenario");

  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exit(fails ? 1 : 0);
})().catch((e) => {
  console.log("  ECHEC  scenario rompu : " + (e && e.stack || e));
  process.exit(1);
});
