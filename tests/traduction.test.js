"use strict";

/* La traduction FR/EN : le moteur (renderer/i18n.js) et son dictionnaire. */

const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const ROOT = path.resolve(__dirname, "..");
const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const dicoSrc = lire("renderer/i18n-en.js");
const sandbox = {};
new Function("window", dicoSrc)(sandbox);
const PAIRES = sandbox.ORYVEN_I18N_EN;
const I = require("../renderer/i18n.js");
I.charger(PAIRES);

console.log("\n=== Le dictionnaire ===");
ok(Array.isArray(PAIRES) && PAIRES.length > 1500, "plus de 1500 paires : " + PAIRES.length);
ok(PAIRES.every((p) => p.length === 2 && typeof p[0] === "string" && typeof p[1] === "string" && p[0] && p[1]), "chaque paire a un francais et un anglais non vides");
const vars = (s) => (s.match(/\{[A-Za-z0-9_]+\}/g) || []).sort().join();
const bancals = PAIRES.filter(([f, e]) => vars(f) !== vars(e));
ok(bancals.length === 0, "les variables {x} sont les memes des deux cotes" + (bancals.length ? " : " + bancals[0] : ""));
const vus = new Map(); let doubles = 0;
for (const [f, e] of PAIRES) { const k = f.replace(/\s+/g, " ").trim(); if (vus.has(k) && vus.get(k) !== e) doubles++; vus.set(k, e); }
ok(doubles === 0, "aucun francais n'a deux traductions differentes");
ok(!PAIRES.some(([f, e]) => f === e), "aucune paire n'est une identite");
ok(!PAIRES.some(([, e]) => /\u00e9|\u00e8|\u00e0|\u00e7/.test(e) && !/[a-z]\u00e9[a-z]*:/i.test(e) && /\b(le|la|les|des|ton|tu|est)\b/.test(e)), "aucune traduction n'est restee en francais");

console.log("\n=== Le moteur ===");
ok(I.traduire("Jouer") === "Play", "phrase exacte");
ok(I.traduire("  Jouer \n") === "  Play \n", "les espaces de bord sont gardes");
ok(I.traduire("Jouer\n   maintenant") === "Jouer\n   maintenant", "sans traduction, le texte reste tel quel");
ok(I.traduire("Tu joueras sous le pseudo Oscar.") === "You will play as Oscar.", "un modele reconnait n'importe quel pseudo");
ok(I.traduire("Pseudo hors-ligne : Oscar") === "Offline username: Oscar", "la valeur est recopiee dans la phrase anglaise");
ok(I.traduire("Pseudo hors-ligne : Jouer") === "Offline username: Jouer", "un pseudo qui est aussi un mot du dictionnaire n'est PAS traduit");
ok(I.traduire("") === "" && I.traduire(null) === null && I.traduire(undefined) === undefined, "vide, null, undefined : renvoyes tels quels");
ok(I.traduire("   ") === "   ", "des espaces seuls ne sont pas touches");
ok(I.traduire("84 pieces  ·  1 deja a toi").startsWith("84 items"), "un texte en morceaux separes par « · » se traduit morceau par morceau");

console.log("\n=== Le document ===");
function fenetre(langue, corps) {
  const dom = new JSDOM("<!doctype html><title>Jouer</title><body>" + (corps || "") + "</body>", { url: "http://localhost/", pretendToBeVisual: true });
  const w = dom.window;
  w.ORYVEN_I18N_EN = PAIRES;
  if (langue) w.localStorage.setItem("oryven.langue", langue);
  return w;
}
const attendre = () => require("timers/promises").setTimeout(30);

(async () => {
  {
    const w = fenetre("en", `<button id="b" title="Fermer">Jouer</button><textarea id="t">Jouer</textarea><p id="chat" data-no-i18n>Jouer</p><input id="i" placeholder="Fermer" value="Jouer"><script id="s">Jouer</script><span class="fr-name">Jouer</span><div class="grp-membre-nom"><b>Fermer</b></div>`);
    I.init(w, "en");
    ok(w.document.getElementById("b").textContent === "Play", "en anglais, le texte affiche est traduit");
    ok(w.document.getElementById("b").getAttribute("title") === "Close", "les attributs title sont traduits");
    ok(w.document.getElementById("i").getAttribute("placeholder") === "Close", "les placeholder aussi");
    ok(w.document.getElementById("i").value === "Jouer", "ce que le joueur a tape n'est pas touche");
    ok(w.document.getElementById("t").value === "Jouer" && w.document.getElementById("t").textContent === "Jouer", "un champ de saisie multiligne n'est pas touche");
    ok(w.document.getElementById("chat").textContent === "Jouer", "data-no-i18n protege le contenu des joueurs");
    ok(w.document.getElementById("s").textContent === "Jouer", "un script n'est pas touche");
    ok(w.document.querySelector(".fr-name").textContent === "Jouer" && w.document.querySelector(".grp-membre-nom b").textContent === "Fermer", "les pseudos et noms de groupe ne sont pas traduits");
    ok(w.document.documentElement.lang === "en", "<html lang> passe a en");
    ok(w.document.title === "Play", "le titre de la page est traduit");

    const ajout = w.document.createElement("div");
    ajout.innerHTML = `<span id="n1">Fermer</span><p data-no-i18n id="n2">Fermer</p>`;
    w.document.body.appendChild(ajout);
    await attendre();
    ok(w.document.getElementById("n1").textContent === "Close", "ce que le code ajoute apres coup est traduit");
    ok(w.document.getElementById("n2").textContent === "Fermer", "…sauf le contenu protege");
    const b = w.document.getElementById("b");
    b.firstChild.nodeValue = "Fermer";
    await attendre();
    ok(b.textContent === "Close", "un texte reecrit par le code est retraduit");
    b.setAttribute("title", "Jouer");
    await attendre();
    ok(b.getAttribute("title") === "Play", "un attribut reecrit est retraduit");
    ok(w.document.getElementById("b").textContent === "Close", "idempotent : pas de double traduction");
  }
  {
    const w = fenetre("fr", `<button id="b">Jouer</button>`);
    I.init(w, I.langueStockee(w));
    ok(w.document.getElementById("b").textContent === "Jouer", "en francais, rien n'est touche");
    ok(w.document.documentElement.lang !== "en", "…ni <html lang>");
  }
  {
    const w = fenetre(null);
    ok(I.langueStockee(w) === "fr", "sans choix memorise : francais");
    I.memoriser(w, "en");
    ok(I.langueStockee(w) === "en", "le choix est memorise");
    w.localStorage.setItem("oryven.langue", "klingon");
    ok(I.langueStockee(w) === "fr", "une valeur inconnue retombe sur le francais");
  }
  {
    const w = fenetre("en", "");
    I.init(w, "en");
    const d = new w.Date(Date.UTC(2026, 11, 18, 13, 5));
    ok(!/déc|décembre/i.test(d.toLocaleDateString("fr-FR", { month: "long", timeZone: "UTC" })) && /December/.test(d.toLocaleDateString("fr-FR", { month: "long", timeZone: "UTC" })), "en anglais, une date demandee en fr-FR sort en anglais");
    ok(/^1,500$/.test((1500).toLocaleString("fr-FR")), "…et un nombre avec une virgule de milliers");
    ok(/,\s?1/.test((1500.1).toLocaleString("fr-FR", { minimumFractionDigits: 1 })) === false, "…et un point decimal");
  }

  console.log("\n=== Le branchement ===");
  const html = lire("renderer/index.html");
  const iDico = html.indexOf('<script src="i18n-en.js">'), iMoteur = html.indexOf('<script src="i18n.js">'), iApp = html.indexOf('<script src="app.js">');
  ok(iDico > 0 && iDico < iMoteur && iMoteur < iApp, "index.html charge le dictionnaire, puis le moteur, puis app.js");
  ok(!/id="langueWrap"[^>]*hidden/.test(html), "le selecteur de langue est visible");
  ok(/data-langue="fr"/.test(html) && /data-langue="en"/.test(html), "…avec les deux langues");
  const app = lire("renderer/app.js");
  ok(/chat-texte[\s\S]{0,200}data-no-i18n/.test(app), "le texte des messages d'amis est protege");
  ok(/OryvenI18n/.test(app) && /changer\(window, voulue\)/.test(app), "changer de langue memorise le choix et l'applique tout de suite (tests/langue-instantanee.test.js)");
  ok(!/location\.reload\(\)/.test(app.slice(app.indexOf("function majWidgetLangue"), app.indexOf("majWidgetLangue(false)"))), "…sans recharger la fenetre");
  const main = lire("main.js");
  ok(/"langue"/.test(main) && /cfg\.langue === "en" \? "en" : "fr"/.test(main), "la configuration ne retient que fr ou en");

  console.log("\n=== Tout le banc du renderer, en anglais ===");
  const r = require("child_process").spawnSync(process.execPath, [path.join(ROOT, "tests", "run.js")], {
    env: Object.assign({}, process.env, { ORYVEN_LANG: "en" }), encoding: "utf8", timeout: 120000, maxBuffer: 1 << 26,
  });
  ok(r.status === 0, "le banc complet tourne en anglais sans erreur" + (r.status === 0 ? "" : " : " + String(r.stdout).split("--- Erreurs ---")[1]));

  console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
  process.exit(fails ? 1 : 0);
})();
