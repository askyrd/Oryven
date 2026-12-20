"use strict";

/* Sections de la boutique : Rarissime en rouge, puis Noel, puis le reste — launcher et jeu. */

const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

console.log("\n=== Sections de la boutique ===");
const app = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8");
const debut = app.indexOf("const RE_NOEL");
const fin = app.indexOf("const SECTIONS");
const sectionDe = new Function(app.slice(debut, fin) + "\nreturn sectionDe;")();

const cat = require("../core/CosmeticCatalog.js").buildCatalog();
const items = cat.items || cat;
const par = { rarissime: 0, noel: 0, autres: 0 };
for (const it of items) par[sectionDe(it)]++;
/* 20/12/2026 : plus aucune cape n'est « Rarissime » dans le catalogue ; la section reste prete, vide. */
ok(par.rarissime === 0, par.rarissime + " piece rarissime (les capes animees sont rangees avec les autres)");
ok(par.noel >= 8, par.noel + " capes de Noel");
ok(sectionDe({ id: "capesart.sapinnoel", name: "Cape Sapin de Noel", rarity: "epic" }) === "noel", "une cape sapin est dans Noel");
ok(sectionDe({ id: "hats.ice", name: "Chapeau Glace", rarity: "rare" }) === "autres", "un chapeau glace n'est pas une cape de Noel");
ok(sectionDe({ id: "capesanim.void-anim", name: "x", rarity: "rarissime" }) === "rarissime", "une rarissime reste en tete meme sur un theme de Noel");

const css = fs.readFileSync(path.join(ROOT, "renderer/style.css"), "utf8");
ok(/\.shop-section-rarissime\s*\{[^}]*#E5342F/i.test(css), "le titre Rarissime est rouge");

for (const arbre of ["mods-source", "mods-source-1.21"]) {
  const f = path.join(ROOT, arbre, "src/main/java/fr/evergreen/mods/screen/SectionsBoutique.java");
  const j = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
  ok(/rarissime/i.test(j) && /0xFFE5342F/.test(j), arbre + " : section Rarissime en rouge");
}

if (fails) { console.log("\n" + fails + " echec(s)"); process.exit(1); }
console.log("\nboutique sections : ok");
