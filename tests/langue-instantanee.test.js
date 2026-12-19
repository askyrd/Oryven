"use strict";

/* Changer de langue sans recharger : francais -> anglais -> francais, dans la
   meme fenetre, y compris pour ce que le code ajoute apres coup. */

const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const dom = new JSDOM('<!doctype html><html lang="fr"><body><button id="b" title="Fermer">Jouer</button><p id="p">Boutique</p></body></html>',
  { runScripts: "outside-only", url: "http://localhost/" });
const w = dom.window;
w.eval(fs.readFileSync(path.join(ROOT, "renderer/i18n-en.js"), "utf8"));
w.eval(fs.readFileSync(path.join(ROOT, "renderer/i18n.js"), "utf8"));
const I = w.OryvenI18n;
const d = w.document;
const attendre = () => new Promise((r) => setTimeout(r, 20));

(async () => {
  console.log("\n=== Langue instantanee ===");
  ok(!I.estActif() && d.getElementById("b").textContent === "Jouer", "au depart : francais");
  I.changer(w, "en");
  ok(d.getElementById("b").textContent === "Play" && d.getElementById("b").title === "Close", "francais -> anglais, texte et attribut, sans recharger");
  ok(d.documentElement.lang === "en" && I.langueStockee(w) === "en", "langue du document et memorisation");
  const n = d.createElement("span"); n.textContent = "Boutique"; d.body.append(n);
  await attendre();
  ok(n.textContent === "Shop", "ce que le code ajoute ensuite est traduit");
  I.changer(w, "fr");
  ok(d.getElementById("b").textContent === "Jouer" && d.getElementById("b").title === "Fermer" && d.getElementById("p").textContent === "Boutique" && n.textContent === "Boutique", "anglais -> francais : tout est revenu, attributs compris");
  ok(d.documentElement.lang === "fr" && I.langueStockee(w) === "fr" && !I.estActif(), "langue du document, memorisation, moteur arrete");
  const m = d.createElement("span"); m.textContent = "Boutique"; d.body.append(m);
  await attendre();
  ok(m.textContent === "Boutique", "en francais, plus rien n'est traduit");
  I.changer(w, "en");
  ok(d.getElementById("b").textContent === "Play" && m.textContent === "Shop", "et de nouveau en anglais, autant de fois qu'on veut");
  ok(w.Number.prototype.toLocaleString.call(1500, "fr-FR") === "1,500", "nombres au format anglais en anglais");
  I.changer(w, "fr");
  ok(w.Number.prototype.toLocaleString.call(1500, "fr-FR") !== "1,500", "et de nouveau francais en francais");

  console.log("\n=== Le branchement ===");
  const app = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8");
  ok(/OryvenI18n\.changer\(window, voulue\)/.test(app) && !/location\.reload\(\)/.test(app.slice(app.indexOf("function majWidgetLangue"), app.indexOf("majWidgetLangue(false)"))), "le menu applique la langue tout de suite, sans location.reload");
  console.log(fails ? "\n" + fails + " echec(s)" : "\nTout est vert");
  process.exit(fails ? 1 : 0);
})();
