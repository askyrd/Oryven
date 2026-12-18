"use strict";

/* La Banque en tableau de bord : ce qui doit tenir.
 *
 * 1. Le relais calcule l'analyse depuis le registre, sans rien estimer, et
 *    ne peut pas faire tomber la page s'il echoue.
 * 2. Les objectifs d'epargne (config locale) sont nettoyes par main.js.
 * 3. La vraie page, sous jsdom : chiffres = donnees du relais, aucun nom de
 *    joueur interprete comme du balisage, panneaux de detail, et les deux
 *    interfaces Black reservees au Black.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require("jsdom");
const { extraireFonction } = require("./helpers/source-js");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const banque = lire("site/plugins/oryven/src/Noyau/Banque.php");
const main = lire("main.js");
const app = lire("renderer/app.js");

console.log("\n=== 1. L'analyse du relais ===");
{
  const corps = banque.slice(banque.indexOf("public function analyse("), banque.indexOf("return ['debut' => $debut"));
  ok(banque.includes("'analysis' => $this->analyseSure($uuid, $coins, $epargne, $t),"), "etat() expose l'analyse");
  ok(/function analyseSure[\s\S]{0,200}try \{[\s\S]{0,120}catch \(\\Throwable\)[\s\S]{0,40}return null;/.test(banque),
     "une erreur d'analyse rend null : la page Banque s'affiche quand meme");
  ok(/MOUVEMENTS_INTERNES = \['epargne_depot', 'epargne_retrait', 'ouverture'\]/.test(banque),
     "courant <-> epargne et l'ouverture ne sont ni des entrees ni des sorties");
  ok(corps.includes("! in_array($l['type'], self::MOUVEMENTS_INTERNES, true)"), "le filtre est bien applique");
  ok(corps.includes("$jours[$i][$col] = (int) $l['balance_after'];"), "les soldes viennent du registre (balance_after)");
  ok(/LIMIT 20000/.test(corps) && /LIMIT 1'/.test(corps), "toutes les lectures sont bornees");
  ok(corps.includes("$jours[$n - 1][0] = $courant;") && corps.includes("$jours[$n - 1][1] = $epargne;"),
     "la derniere tranche porte les soldes reels du moment");
  ok(/compte IN \('courant', 'epargne'\)/.test(corps), "les cosmetiques (compte objet) n'entrent pas dans les flux");
}

console.log("\n=== 2. Les objectifs d'epargne dans la config ===");
{
  const nettoyer = extraireFonction(main, "nettoyerObjectifs");
  ok(main.includes('"bankTheme", "bankObjectifs",'), "bankObjectifs est une cle de config autorisee");
  ok(/THEMES_BANQUE = new Set\(\["oryven", "classique", "patrimoine"/.test(main), "les deux interfaces Black sont des themes connus");
  const n = nettoyer([
    { id: "abcdef12", nom: "  Pack Premium  ", cible: 15000 },
    { id: "abcdef12", nom: "Doublon", cible: 1 },
    { id: "AB", nom: "id trop court", cible: 1 },
    { id: "zzzzzz99", nom: "\u0007Cape\u0000", cible: 8000 },
    { id: "yyyyyy99", nom: "Fraction", cible: 1.5 },
    { id: "xxxxxx99", nom: "", cible: 10 },
    { id: "wwwwww99", nom: "x".repeat(50), cible: 10 },
  ]);
  ok(n.length === 3, "les entrees invalides et les doublons sont jetes (" + n.length + " gardees)");
  ok(n[0].nom === "Pack Premium" && n[1].nom === "Cape" && n[2].nom.length === 32, "noms nettoyes et bornes a 32");
  const beaucoup = nettoyer(Array.from({ length: 10 }, (_, i) => ({ id: "objet" + String(i).padStart(3, "0"), nom: "O" + i, cible: 5 })));
  ok(beaucoup.length === 6, "six objectifs au plus");
  ok(Array.isArray(nettoyer("x")) && nettoyer("x").length === 0, "une valeur non tableau donne une liste vide");
}

/* ---------------------------------------------------------------------- */
/* 3. La page                                                              */
/* ---------------------------------------------------------------------- */

const XSS = '<img src=x id=pwn onerror="window.PWN=1">';
const J = 86400000;
const pause = (ms) => new Promise((r) => setTimeout(r, ms || 60));

function etatBanque(tier) {
  const t = Date.now();
  const jours = [];
  for (let i = 0; i < 90; i++) jours.push([10000 + i * 100, 2000, i % 3 === 0 ? 500 : 0, i % 4 === 0 ? 200 : 0]);
  jours[89] = [20000, 3000, 700, 100];
  const tiers = [
    { id: "basic", nom: "Basic", prix: 0, courant_max: 50000, epargne_max: 20000, interets_pb: 50, reception_max: 20000, reception_fenetre_h: 24, cosmetiques_envoi: 2 },
    { id: "gold", nom: "Gold", prix: 2500, courant_max: 150000, epargne_max: 60000, interets_pb: 150, reception_max: 50000, reception_fenetre_h: 24, cosmetiques_envoi: 5 },
    { id: "black", nom: "Black", prix: 7500, courant_max: 500000, epargne_max: 200000, interets_pb: 250, reception_max: 150000, reception_fenetre_h: 24, cosmetiques_envoi: 10 },
  ];
  return {
    ok: true, tier, tier_expires_at: tier === "basic" ? null : t + 5 * J, refund_estimate: 0, auto_renew: true,
    current: 20000, current_max: 50000, account_full: false, savings: 3000, savings_max: 20000,
    interest_rate_bp: 50, next_interest_at: t + J, next_interest_estimate: 15, interest_paused: false, frozen: false,
    plus: { active: false, expires_at: null, auto_renew: false, refund_estimate: 0, engagements: [], prix: 1000, bonus: 750, amis_max: 35, coins_heure: 40 },
    modules: [],
    limits: { reception: { used: 0, max: 20000, window_h: 24 }, cosmetics_sent: { used: 0, max: 2, window_days: 30 }, cosmetics_received: { used: 0, max: 0, window_days: 30 } },
    tiers, subscription_days: 30,
    history: [
      { id: 1, type: "transfert_recu", amount: 500, account: "courant", other: XSS, detail: "", balance_after: 20000, at: t - 3600000 },
      { id: 2, type: "achat_boutique", amount: -300, account: "courant", other: null, detail: XSS, balance_after: 19500, at: t - 7200000 },
      { id: 3, type: "cosmetique_envoye", amount: 0, account: "objet", other: null, detail: "x", balance_after: 0, at: t - 9000000 },
    ],
    analysis: { debut: t - 90 * J, tranche_ms: J, jours },
  };
}

function monter(tier, theme, objectifs) {
  const appels = [];
  let cfg = { authMode: "msa", mods: {}, servers: [], bankTheme: theme || "oryven", bankObjectifs: objectifs || [],
    account: { name: "Joueur_1", uuid: "48600871-bd2c-4a6c-9c65-0cbc5ce684d3", mode: "msa" } };
  const base = {
    cfgGet: async () => cfg,
    cfgSet: async (p) => { appels.push(["cfgSet", p]); cfg = Object.assign({}, cfg, p); return cfg; },
    appInfo: async () => ({ version: "1" }),
    modCatalog: async () => [],
    modsVersions: async () => require(ROOT + "/core/ModsParVersion").table(),
    walletGet: async () => ({ balance: 0, playtime: { totalMs: 0 }, collection: {} }),
    shopMeta: async () => ({ categories: [], styles: [], rarities: [] }),
    shopIcons: async () => ({}),
    shopList: async () => [],
    licenseStatus: async () => ({ ok: true, applicable: false, licensed: true }),
    bankState: async () => etatBanque(tier),
    investState: async () => ({ ok: true, portefeuille: { valeur: 4000, utilises: 2 } }),
  };
  const eg = new Proxy(base, { get: (o, k) => (k in o ? o[k] : (typeof k === "string" ? async () => ({ ok: true }) : undefined)) });
  const dom = new JSDOM(lire("renderer/index.html"), {
    runScripts: "outside-only", pretendToBeVisual: true, url: "http://localhost/",
    beforeParse(w) { w.eg = eg; w.navigator.clipboard = { writeText: async () => {} }; w.onerror = () => {}; },
  });
  const w = dom.window;
  const erreurs = [];
  w.console.error = (...a) => erreurs.push(a.join(" "));
  w.addEventListener("error", (e) => erreurs.push(e.message));
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  try { w.eval(app); } catch (e) { erreurs.push("chargement: " + e.message); }
  return { w, d: w.document, appels, erreurs };
}
const clic = (w, n) => n.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
async function ouvrirBanque(m) {
  await pause(150);
  clic(m.w, m.d.querySelector('.nav[data-go="bank"]'));
  await pause(250);
}

(async () => {
  console.log("\n=== 3. La page, compte Basic ===");
  {
    const m = await (async () => { const x = monter("basic", "patrimoine"); await ouvrirBanque(x); return x; })();
    const { d, w } = m;
    const dash = d.getElementById("bkDash");
    ok(!d.getElementById("bankCorps").hidden && !dash.hidden && dash.children.length > 0, "le tableau de bord s'affiche");
    ok(dash.dataset.vue === "standard", "Basic : interface standard, meme si la config demande le patrimoine");
    ok(d.getElementById("bkParametres").hidden, "Basic : pas de parametres d'apparence (reserves au Black)");
    ok(!d.getElementById("pwn") && w.PWN === undefined, "un pseudo ou un detail piege n'est pas du balisage");
    ok(/20\s000/.test(d.querySelector(".bk-pr-montant").textContent), "le solde principal est celui du relais");
    const ref = ((20000 - (10000 + 59 * 100)) * 100) / (10000 + 59 * 100);
    const attendu = "↗ +" + ref.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " %";
    ok(d.querySelector(".bk-principal .inv-var").textContent === attendu,
       "evolution sur 30 jours calculee depuis l'analyse du relais (" + attendu + ")");
    const j = etatBanque("basic").analysis.jours.slice(-30);
    const entrees = j.reduce((s, x) => s + x[2], 0), sorties = j.reduce((s, x) => s + x[3], 0);
    const stats = [...d.querySelectorAll(".bk-an-stat strong")].map((x) => x.textContent.replace(/\D/g, ""));
    ok(stats[0] === String(entrees) && stats[1] === String(sorties) && stats[2] === String(entrees - sorties),
       "entrees, sorties et bilan sur 30 jours = somme des tranches du relais");
    ok(d.querySelectorAll(".bk-op").length === 2, "dernieres operations : les mouvements d'argent seulement (pas les cosmetiques)");
    /* app.js est en mode strict : ses fonctions ne sortent pas de l'evaluation.
       On en extrait le texte de la fonction pure et on la rejoue ici. */
    const numeroCarteOryven = new Function(
      app.match(/function numeroCarteOryven\([\s\S]*?\r?\n\}\r?\n/)[0] + "; return numeroCarteOryven;")();
    const numCarte = d.querySelector(".bk-cv-num").textContent;
    ok(/^\d{4} \d{4} \d{4} \d{4}$/.test(numCarte)
       && !d.querySelector(".bk-cv").textContent.includes("48600871"), "la carte porte seize chiffres, jamais l'UUID brut");
    ok(numCarte === numeroCarteOryven("48600871-bd2c-4a6c-9c65-0cbc5ce684d3")
       && numCarte === numeroCarteOryven("48600871BD2C4A6C9C650CBC5CE684D3"),
       "le numero ne depend que de l'UUID (avec ou sans tirets, majuscules ou non)");
    {
      const vus = new Set();
      /* Des UUID distincts et reproductibles : l'empreinte de i (un generateur
         maison en avait produit en double, ce qui faussait le test). */
      for (let i = 0; i < 20000; i++) {
        const h = require("crypto").createHash("sha256").update("carte-" + i).digest("hex").slice(0, 32);
        vus.add(numeroCarteOryven(h));
      }
      ok(vus.size === 20000, "20 000 UUID differents donnent 20 000 numeros differents");
    }
    ok(numeroCarteOryven("") === "" && numeroCarteOryven("pas-un-uuid") === "", "un UUID absent ou invalide ne donne aucun numero");
    ok([...d.querySelectorAll(".bk-cpt strong")].some((x) => x.textContent === "Portefeuille Invest"),
       "Mes comptes : le portefeuille Invest apparait quand il vaut quelque chose");
    ok(d.querySelectorAll(".bk-action").length === 5, "cinq operations : Deposer, Retirer, Virement, Recevoir, Historique");

    clic(w, d.querySelector('[data-bk-action="depot"]'));
    const pan = d.getElementById("bkPanneau");
    ok(!pan.hidden && dash.hidden && pan.dataset.pan === "epargne", "Deposer ouvre le detail de l'epargne, sur la meme page");
    ok(d.activeElement === d.getElementById("bankEpMontant"), "le champ du montant prend le focus");
    d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    ok(pan.hidden && !dash.hidden, "Echap revient au tableau de bord");
    clic(w, d.querySelector('[data-bk-action="recevoir"]'));
    ok(d.getElementById("bkRecPseudo").textContent === "Joueur_1", "Recevoir montre le pseudo exact a donner");
    clic(w, d.getElementById("bkRetour"));
    ok(pan.hidden, "« Retour a la banque » referme le detail");
    clic(w, d.querySelector('.nav[data-go="bank"]'));
    await pause(120);

    clic(w, d.querySelector('[data-bk-action="depot"]'));
    d.getElementById("bkObjNom").value = "Pack Premium";
    d.getElementById("bkObjCible").value = "2000";
    d.getElementById("bkObjForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    await pause(60);
    d.getElementById("bkObjNom").value = "Cape";
    d.getElementById("bkObjCible").value = "5000";
    d.getElementById("bkObjForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    await pause(60);
    const dernier = m.appels.filter((a) => a[0] === "cfgSet").pop();
    ok(dernier && dernier[1].bankObjectifs.length === 2 && dernier[1].bankObjectifs[1].cible === 5000
       && /^[a-z0-9]{6,24}$/.test(dernier[1].bankObjectifs[0].id), "un objectif ajoute est enregistre dans la config");
    const lignes = [...d.querySelectorAll("#bkObjListe .bk-obj-chiffres")].map((x) => x.textContent);
    ok(/^2\s000 \/ 2\s000 OC · 100 %$/.test(lignes[0]) && /^1\s000 \/ 5\s000 OC · 20 %$/.test(lignes[1]),
       "l'epargne (3 000) remplit les objectifs dans l'ordre : 2 000 puis 1 000");
    ok(m.erreurs.length === 0, "aucune erreur dans la page" + (m.erreurs.length ? " : " + m.erreurs.join(" | ") : ""));
  }

  console.log("\n=== 4. Compte Black : deux interfaces ===");
  {
    const m = monter("black", "classique");
    await ouvrirBanque(m);
    const { d, w } = m;
    const dash = d.getElementById("bkDash");
    ok(dash.dataset.vue === "classique" && !!d.querySelector(".bk-principal.bk-premium"), "Black, interface classique : banque privee");
    ok(!d.getElementById("bkParametres").hidden, "Black : les parametres d'apparence sont proposes");
    clic(w, d.getElementById("bkParametres"));
    const radio = d.querySelector('input[name="bkApparence"][value="patrimoine"]');
    ok(d.querySelector('input[name="bkApparence"][value="classique"]').checked, "le choix actuel est coche");
    radio.checked = true;
    radio.dispatchEvent(new w.Event("change", { bubbles: true }));
    ok(dash.dataset.vue === "patrimoine", "le changement d'interface est immediat");
    await pause(60);
    ok(m.appels.some((a) => a[0] === "cfgSet" && a[1].bankTheme === "patrimoine"), "et memorise");
    clic(w, d.getElementById("bkRetour"));
    ok(!!d.querySelector(".bk-pat-total") && !!d.querySelector(".bk-rep") && !d.querySelector(".bk-principal"),
       "l'interface patrimoine a sa propre disposition (total, repartition), pas la meme page recoloree");
    ok(/27\s000/.test(d.querySelector(".bk-pat-total .bk-pr-montant").textContent),
       "patrimoine total = courant + epargne + investissements (20 000 + 3 000 + 4 000)");
    ok(d.querySelectorAll(".bk-rep-ligne").length === 3, "repartition en trois comptes");
    ok(m.erreurs.length === 0, "aucune erreur dans la page" + (m.erreurs.length ? " : " + m.erreurs.join(" | ") : ""));
  }

  console.log(fails === 0 ? "\nbanque-tableau : tout est vert." : "\n" + fails + " echec(s)");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  ECHEC  exception : " + (e && e.stack || e)); process.exit(1); });
