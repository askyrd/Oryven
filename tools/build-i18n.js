"use strict";
/*
 * Construit renderer/i18n-en.js : le dictionnaire francais -> anglais de l'interface.
 *
 *   node tools/build-i18n.js
 *
 * Sources :
 *  - notes-reprise/chantier-d-i18n/ : 965 textes de app.js + 263 de index.html,
 *    avec leurs traductions (en1..en6.txt, indices alignes sur l'ordre des textes) ;
 *  - tools/i18n-extras.json : ce qui s'est ajoute depuis ou ne vient pas de ces
 *    deux fichiers (messages du processus principal, notifications, nouveaux ecrans).
 *
 * Un texte avec {variable} devient un MODELE : « Tu joueras sous le pseudo {name} »
 * reconnait n'importe quel pseudo. Le moteur (renderer/i18n.js) lit ces paires.
 *
 * Le fichier produit est committe : ce script sert a le regenerer, pas a le
 * reconstruire a chaque lancement.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const D = path.join(ROOT, "notes-reprise", "chantier-d-i18n");

const ent = JSON.parse(fs.readFileSync(path.join(D, "ent.frozen.json"), "utf8"));
const html = JSON.parse(fs.readFileSync(path.join(D, "html-added.json"), "utf8"));
const fr = [...Object.keys(ent.entries).map((k) => ent.entries[k].fr), ...html.map((h) => h[1])];

const en = new Map();
for (let i = 1; i <= 6; i++) {
  for (const l of fs.readFileSync(path.join(D, "en" + i + ".txt"), "utf8").split(/\r?\n/)) {
    if (!l) continue;
    const j = l.indexOf("|");
    en.set(Number(l.slice(0, j)), l.slice(j + 1));
  }
}

const paires = new Map();
fr.forEach((f, i) => {
  const e = en.get(i + 1);
  if (e === undefined) throw new Error("traduction manquante : " + (i + 1) + " " + f);
  paires.set(f, e);
});

const extras = JSON.parse(fs.readFileSync(path.join(__dirname, "i18n-extras.json"), "utf8"));
for (const [f, e] of Object.entries(extras)) paires.set(f, e);

/* Le catalogue de cosmetiques : 300 pieces nees de « type x style » et de capes illustrees.
   On les rejoue depuis le vrai catalogue pour ne rien oublier quand il grandit. */
{
  const T = JSON.parse(fs.readFileSync(path.join(__dirname, "i18n-cosmetiques.json"), "utf8"));
  const C = require(path.join(ROOT, "core", "CosmeticCatalog.js"));
  const manques = [];
  const prendre = (cle, table, fr) => { if (table[fr] === undefined) { manques.push(cle + " : " + fr); return null; } return table[fr]; };
  for (const [k, v] of Object.entries(T.categories)) paires.set(k, v);
  for (const [k, v] of Object.entries(T.rarities)) paires.set(k, v);
  for (const [k, v] of Object.entries(T.types)) paires.set(k, v);
  for (const [k, [n, m]] of Object.entries(T.styles)) paires.set(k, n);
  const mots = Object.assign({}, T.mots, Object.fromEntries(Object.entries(T.styles).map(([k, v]) => [k, v[0]])));
  for (const it of C.buildCatalog()) {
    const premier = it.name.split(" ")[0];
    const reste = it.name.slice(premier.length + 1);
    const type = prendre("type", T.types, premier);
    if (it.description.startsWith("Cape animée")) {
      const nom = it.name.replace(/^Cape /, "").replace(/ animée$/, "");
      const mot = prendre("mot", mots, nom);
      if (type && mot) {
        paires.set(it.name, "Animated " + mot + " Cape");
        paires.set(it.description, "Animated cape: " + mot.toLowerCase() + ".");
      }
      continue;
    }
    if (it.description.startsWith("Cape illustr")) {
      const mot = prendre("mot", mots, reste);
      if (type && mot) {
        paires.set(it.name, mot + " Cape");
        paires.set(it.description, "Illustrated cape: " + mot.toLowerCase() + ".");
      }
      continue;
    }
    const st = T.styles[reste];
    if (!st) { manques.push("style : " + it.name); continue; }
    if (type) {
      paires.set(it.name, st[0] + " " + type);
      paires.set(it.description, type + ", " + st[1] + ".");
    }
    if (it.categoryName && T.categories[it.categoryName] === undefined) manques.push("categorie : " + it.categoryName);
    if (it.rarityName && T.rarities[it.rarityName] === undefined) manques.push("rarete : " + it.rarityName);
  }
  if (manques.length) throw new Error("cosmetiques sans traduction :\n  " + [...new Set(manques)].join("\n  "));
}

/* Le catalogue de mods : noms de categories et descriptions. */
{
  const catalogue = JSON.parse(fs.readFileSync(path.join(__dirname, "i18n-mods.json"), "utf8"));
  for (const [k, v] of Object.entries(catalogue)) paires.set(k, v);
}

/* Ce qui n'est pas du texte a lire : des cles, des valeurs, des identifiants. */
const utiles = [...paires].filter(([f, e]) => f.trim() && f !== e);

const sortie = "/* GENERE par tools/build-i18n.js — ne pas editer a la main (voir tools/i18n-extras.json). */\n"
  + "window.ORYVEN_I18N_EN = " + JSON.stringify(utiles) + ";\n";
fs.writeFileSync(path.join(ROOT, "renderer", "i18n-en.js"), sortie);
console.log(utiles.length + " paires ecrites dans renderer/i18n-en.js (" + Math.round(sortie.length / 1024) + " Ko)");
