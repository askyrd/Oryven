"use strict";

/* Les capes « themes » : source, textures, module genere, catalogue. */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { lire } = require("../tools/png-io");
const { THEMES, dessin } = require("../tools/capes-themes-src");
const { CAPES_THEMES } = require("../core/capes-themes");
const { CAPES, ALPHABET } = require("../core/cape-pack");
const Catalog = require("../core/CosmeticCatalog");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

console.log("\n=== La source ===");
ok(THEMES.length >= 50, THEMES.length + " capes themes");
const ids = THEMES.map((t) => t.style);
ok(new Set(ids).size === ids.length, "aucun identifiant en double");
const deja = new Set(CAPES.map((c) => c.style));
ok(ids.every((s) => !deja.has(s)), "aucune ne reprend une cape illustree existante");
ok(ids.every((s) => /^[a-z0-9]+$/.test(s)), "identifiants en minuscules et chiffres");
ok(THEMES.every((t) => { const d = dessin(t); return d.length === 16 && d.every((l) => l.length === 10); }),
  "chaque dessin fait 10 x 16");
ok(!THEMES.some((t) => /officiel|official|mojang|pokeball|pok[eé]/i.test(t.name + " " + t.style)),
  "ni cape officielle de Mojang ni licence dans les noms");
ok(THEMES.every((t) => ["common", "rare", "epic", "legendary"].includes(t.rarity) && t.price > 0),
  "rarete et prix renseignes");

console.log("\n=== Le module genere suit la source ===");
ok(CAPES_THEMES.length === THEMES.length, "meme nombre : " + CAPES_THEMES.length);
const derive = CAPES_THEMES.filter((c, i) => {
  const t = THEMES[i];
  if (!t || t.style !== c.style) return true;
  const attendu = dessin(t).join("").split("").map((k) => t.pal[k].toUpperCase());
  const lu = c.pixels.split("").map((ch) => c.palette[ALPHABET.indexOf(ch)]);
  return attendu.join() !== lu.join();
});
ok(derive.length === 0, "dessins identiques a la source"
  + (derive.length ? " — relancer node tools/make-capes-themes.js (" + derive[0].style + ")" : ""));

console.log("\n=== Les textures ===");
const fautives = [];
for (const c of CAPES_THEMES) {
  const f = path.join(ROOT, "assets", "cosmetics", "capes-art", c.style + ".png");
  if (!fs.existsSync(f)) { fautives.push(c.style + " absente"); continue; }
  const img = lire(f);
  if (img.largeur !== 64 || img.hauteur !== 32) { fautives.push(c.style + " pas en 64x32"); continue; }
  for (let y = 0; y < 16 && fautives.length < 5; y++) {
    for (let x = 0; x < 10; x++) {
      const o = ((y + 1) * 64 + x + 1) * 4;
      const h = "#" + [0, 1, 2].map((k) => img.pixels[o + k].toString(16).padStart(2, "0")).join("").toUpperCase();
      if (h !== c.palette[ALPHABET.indexOf(c.pixels[y * 10 + x])] || img.pixels[o + 3] !== 255) {
        fautives.push(c.style + " : dos different en " + x + "," + y); x = 10; y = 16;
      }
    }
  }
  let elytre = 0;
  for (let y = 0; y < 32; y++) for (let x = 22; x < 64; x++) if (img.pixels[(y * 64 + x) * 4 + 3]) elytre++;
  if (elytre) fautives.push(c.style + " : zone d'elytre non transparente");
}
ok(fautives.length === 0, "textures 64x32, dos fidele, elytre transparente" + (fautives.length ? " — " + fautives[0] : ""));

console.log("\n=== Le catalogue ===");
const items = Catalog.buildCatalog().filter((i) => i.category === "capesart");
const parStyle = new Map(items.map((i) => [i.style, i]));
ok(CAPES_THEMES.every((c) => parStyle.has(c.style)), "toutes dans la famille des capes illustrees");
ok(CAPES_THEMES.every((c) => { const i = parStyle.get(c.style); return i.textureDir === "capes-art" && i.icon.includes("<rect"); }),
  "meme dossier de textures, vignette dessinee");
const relais = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "plugins", "oryven", "data", "catalogue.json"), "utf8"));
const listeRelais = JSON.stringify(relais);
ok(CAPES_THEMES.every((c) => listeRelais.includes("capesart." + c.style)), "le catalogue du relais les connait");

console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
