"use strict";

/* La DGFO cote launcher : ce qui doit tenir.
 *
 * Les droits, limites et soldes se testent sur le vrai relais
 * (site/plugins/oryven/tests/dgfo.test.php). Ici :
 * 1. le client n'envoie que des champs attendus, jamais une identite ;
 * 2. la section n'apparait qu'avec la permission annoncee par le relais ;
 * 3. la vraie page sous jsdom, sur des reponses ENREGISTREES du vrai relais
 *    (tests/fixtures/dgfo.json, voir dgfo-scenario.php) ;
 * 4. un avis administratif s'annonce une fois, sans doubler la baisse de solde.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require("jsdom");
const { verifier, nettoyer, message, dans, OPERATIONS } = require("../core/Dgfo");
const { Notifications } = require("../core/Notifications");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const fixture = JSON.parse(lire("tests/fixtures/dgfo.json"));
const BOB = fixture.joueur.joueur.uuid;
const CLE = "a".repeat(32);

console.log("\n=== 1. Le client ===");
{
  const relais = lire("site/plugins/oryven/src/Noyau/Relais.php");
  const routes = [...relais.matchAll(/'\/dgfo\/([a-z-]+)' => \['\w+', true, \['POST'/g)].map((m) => m[1]).sort();
  ok(JSON.stringify(routes) === JSON.stringify(Object.keys(OPERATIONS).sort()), "memes operations que le relais, toutes authentifiees, en POST");
  const bon = { joueur: BOB, montant: 25000, motif: "controle", idempotency_key: CLE };
  ok(verifier("retirer", bon) === null, "une demande bien formee passe");
  for (const m of [0, -1, 1.5, "25000", NaN, undefined]) ok(!!verifier("retirer", { ...bon, montant: m }), "montant refuse : " + String(m));
  for (const m of ["", "  ", "ab", undefined]) ok(/motif/.test(verifier("geler", { ...bon, motif: m }) || ""), "motif obligatoire : " + JSON.stringify(m));
  ok(!!verifier("retirer", { ...bon, joueur: "Bob_2" }), "un joueur se designe par son UUID");
  ok(!!verifier("toString", bon) && !!verifier("inconnue", bon), "operation inconnue refusee");
  const envoye = nettoyer("retirer", { ...bon, agent: "x", permissions: ["DGFO_ADMIN"], solde: 1 });
  ok(JSON.stringify(Object.keys(envoye)) === JSON.stringify(["joueur", "montant", "motif", "idempotency_key"]), "ni agent, ni permission, ni solde ne partent");
  ok(message("plafond_dgfo", {}) === "Opération refusée. Le compte DGFO a atteint sa capacité maximale.", "phrase du plafond");
  ok(dans(63 * 3600e3 + 24 * 60e3, 0) === "63 h 24 min", "delai avant reinitialisation");
}

console.log("\n=== 2. Main et avis ===");
{
  const main = lire("main.js");
  ok(/ipcMain\.handle\("dgfo-op"[\s\S]{0,700}banqueFermee\(\)[\s\S]{0,300}dgfo\.operation\(op, donnees\)/.test(main), "l'IPC exige un compte Microsoft et passe par le client");
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "dgfo-"));
  const n = new Notifications(dossier);
  n.observer({ coins: 1000, source: "serveur" });
  n.observer({ coins: 400, source: "serveur", baisse: { type: "dgfo", description: "operation administrative" } });
  ok(n.etat().liste.length === 0, "la baisse due a la DGFO n'est pas annoncee une seconde fois");
  n.ajouter("banque", "ORYVEN BANQUE", "600 Ory Coins ont été retirés de votre compte.");
  ok(n.etat().liste[0].type === "banque" && n.etat().liste[0].ton === "", "avis de type banque, sans couleur d'alerte");
  n.observer({ coins: 300, source: "serveur", baisse: { type: "admin" } });
  ok(n.etat().liste.length === 2, "les autres baisses restent annoncees");
  fs.rmSync(dossier, { recursive: true, force: true });
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms || 60));
const clic = (w, n) => n.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));

function monter(dgfo, permissions) {
  const appels = [];
  const etat = JSON.parse(JSON.stringify(fixture.etat));
  if (permissions) etat.permissions = permissions;
  const base = {
    cfgGet: async () => ({ authMode: "msa", mods: {}, servers: [], account: { name: "Alice", uuid: "11111111-2222-4333-8444-555555555555", mode: "msa" } }),
    cfgSet: async (p) => p,
    appInfo: async () => ({ version: "1" }),
    modCatalog: async () => [],
    modsVersions: async () => require(ROOT + "/core/ModsParVersion").table(),
    walletGet: async () => ({ balance: 0, playtime: { totalMs: 0 }, collection: {}, dgfo }),
    shopMeta: async () => ({ categories: [], styles: [], rarities: [] }),
    shopIcons: async () => ({}),
    shopList: async () => [],
    licenseStatus: async () => ({ ok: true, applicable: false, licensed: true }),
    dgfoOp: async (op, d) => {
      appels.push([op, d]);
      if (op === "etat") return etat;
      if (op === "historique") return fixture["historique:" + d.filtre];
      if (op === "virements") return fixture["virements:" + d.sens];
      if (op === "recherche") {
        if (d.q === "bo") return fixture["recherche:debut"];
        return fixture[/^[0-9a-f-]{36}$/.test(d.q) ? "recherche:operation" : "recherche:pseudo"];
      }
      if (op === "retirer") return { ok: true, operation: { montant: d.montant, joueur: "Bob_2" } };
      return fixture[op];
    },
  };
  const eg = new Proxy(base, { get: (o, k) => (k in o ? o[k] : (typeof k === "string" ? async () => ({ ok: true }) : undefined)) });
  const dom = new JSDOM(lire("renderer/index.html"), {
    runScripts: "outside-only", pretendToBeVisual: true, url: "http://localhost/",
    beforeParse(w) { w.eg = eg; w.onerror = () => {}; },
  });
  const w = dom.window;
  const erreurs = [];
  w.console.error = (...a) => erreurs.push(a.join(" "));
  w.addEventListener("error", (e) => erreurs.push(e.message));
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  /* Dans la vraie page, les deux scripts partagent leurs declarations. */
  try { w.eval(lire("renderer/app.js") + "\n" + lire("renderer/dgfo.js").replace(/^"use strict";/, "")); } catch (e) { erreurs.push("chargement: " + e.message); }
  return { w, d: w.document, appels, erreurs };
}

(async () => {
  console.log("\n=== 3. La page ===");
  {
    const m = monter(false);
    await pause(200);
    const nav = m.d.querySelector('.nav[data-go="dgfo"]');
    ok(nav.hidden, "sans permission : la section n'est pas dans la barre");
    clic(m.w, nav);
    await pause(50);
    ok(!m.d.getElementById("dgfo").classList.contains("on") && !m.appels.length, "sans permission : la page ne s'ouvre pas et ne demande rien");
    m.w.close();
  }
  {
    const m = monter(true);
    const { w, d } = m;
    const texte = (id) => d.getElementById(id).textContent;
    await pause(200);
    clic(w, d.querySelector('.nav[data-go="dgfo"]'));
    await pause(100);
    ok(d.getElementById("dgfo").classList.contains("on") && !d.getElementById("dgCorps").hidden, "avec permission : la page s'ouvre");
    const c = fixture.etat.compte;
    ok(texte("dgZone").includes(c.solde.toLocaleString("en-US")) && texte("dgZone").includes("/ 15,000,000"), "compte DGFO : solde et plafond du relais");
    ok(texte("dgZone").includes("20,000 / 75,000 OC utilisés") && texte("dgZone").includes("55,000 OC disponibles"), "limite de l'agent");
    ok(/Prochaine réinitialisation : dans 62 h/.test(texte("dgZone")), "prochaine reinitialisation, a l'heure du serveur");

    d.getElementById("dgRecherche").value = "Bob_2";
    d.getElementById("dgForme").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    await pause(100);
    ok(texte("dgZone").includes("COMPTE GELÉ") && texte("dgZone").includes("<img src=x"), "fiche : compte gele, avec la raison en texte");
    ok(texte("dgZone").includes(fixture.joueur.compte.carte_uid) && texte("dgZone").includes(fixture.joueur.compte.uid), "fiche : UUID du compte et de la carte");
    ok(texte("dgZone").includes(fixture.joueur.bilan.valeur_totale.toLocaleString("en-US")), "fiche : valeur totale du relais");
    for (const b of d.querySelectorAll("#dgZone [data-sous]")) {
      clic(w, b);
      await pause(60);
      const t = texte("dgZone");
      ok(!/undefined|NaN|\[object|Invalid Date/.test(t) && !t.includes("Chargement"), "onglet " + b.textContent + " : rien d'illisible");
      if (b.dataset.sous === "historique") {
        for (const f of d.querySelectorAll("#dgZone .inv-filtre")) {
          clic(w, f);
          await pause(20);
          ok(!/undefined|NaN|Chargement/.test(texte("dgZone")), "chronologie, filtre " + f.textContent);
        }
      }
    }
    ok(!d.getElementById("pwn") && w.PWN === undefined, "un motif piege n'est pas du balisage");

    d.getElementById("dgRecherche").value = fixture.compte.operations[0].uid;
    d.getElementById("dgForme").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    await pause(100);
    ok(texte("dgZone").includes("Résultat : Opération DGFO") && texte("dgZone").includes("Coins obtenus par un bug"), "recherche par UUID d'operation");

    const retirer = [...d.querySelectorAll(".dg-actions button")].find((b) => /Retirer/.test(b.textContent));
    clic(w, retirer);
    const saisir = (id, v) => { d.getElementById(id).value = v; d.getElementById(id).dispatchEvent(new w.Event("input", { bubbles: true })); };
    saisir("dgMontant", "25,000");
    ok(texte("dgQuestion") === "Retirer 25,000 Ory Coins du compte de Bob_2 ?", "confirmation : la question");
    ok(d.getElementById("dgOui").disabled, "confirmation : impossible sans raison");
    saisir("dgMotif", "controle");
    ok(!d.getElementById("dgOui").disabled, "confirmation : possible avec une raison");
    clic(w, d.getElementById("dgOui"));
    clic(w, d.getElementById("dgOui"));
    await pause(100);
    const envois = m.appels.filter(([op]) => op === "retirer");
    ok(envois.length === 1 && envois[0][1].montant === 25000 && envois[0][1].joueur === BOB, "double clic : une seule demande");
    ok(verifier("retirer", envois[0][1]) === null, "la demande envoyee est bien formee");
    ok(d.getElementById("dgModal").hidden, "la fenetre se ferme apres la reussite");
    ok(m.erreurs.length === 0, "aucune erreur de script" + (m.erreurs.length ? " : " + m.erreurs[0] : ""));
    w.close();
  }
  {
    const m = monter(true, ["DGFO_VIEW"]);
    await pause(200);
    clic(m.w, m.d.querySelector('.nav[data-go="dgfo"]'));
    await pause(80);
    m.d.getElementById("dgRecherche").value = "Bob_2";
    m.d.getElementById("dgForme").dispatchEvent(new m.w.Event("submit", { bubbles: true, cancelable: true }));
    await pause(100);
    const actions = m.d.querySelector(".dg-actions").textContent;
    ok(!/Retirer|eler le compte/.test(actions), "DGFO_VIEW seule : ni retrait ni gel proposes");
    ok([...m.d.querySelectorAll("#dgZone [data-sous]")].map((b) => b.dataset.sous).join() === "resume,historique,investissements", "DGFO_VIEW seule : trois onglets");
    m.w.close();
  }
  console.log(fails ? "\n" + fails + " echec(s)" : "\nDGFO : tout passe");
  process.exit(fails ? 1 : 0);
})();
