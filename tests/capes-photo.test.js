"use strict";

/* Les capes photo animees : rendu, planches, catalogue, apercu, installation. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { lire } = require("../tools/png-io");
const Photo = require("../core/cape-photo");
const CapesPhoto = require("../core/CapesPhoto");
const { fabriquer } = require("../tools/make-cape-photo");
const Catalog = require("../core/CosmeticCatalog");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

console.log("\n=== La liste ===");
const P = CapesPhoto.PHOTOS;
ok(P.length >= 10, P.length + " capes photo");
ok(new Set(P.map((p) => p.id)).size === P.length && P.every((p) => /^[a-z0-9]+$/.test(p.id)), "identifiants uniques, a-z et chiffres (chemin sur du jeu)");
ok(P.every((p) => (p.prix >= 3500 && p.prix <= 4785) || (p.prix === 10000 && /prime$/.test(p.id))), "prix entre 3500 et 4785 Ory Coins, 10000 pour les trois « Prime » (decision du proprietaire)");
ok(P.some((p) => p.prix === 4785) && P.some((p) => p.prix === 3500) && P.filter((p) => p.prix === 10000).length === 3, "les bornes sont atteintes, et les trois Prime valent 10000");
ok(P.every((p) => (p.rarity === "legendary") === (p.prix >= 4200)), "les plus cheres sont legendaires, les autres epiques");
ok(P.every((p) => Photo.MOUVEMENTS[p.mouvement] && Photo.EFFETS[p.effet]), "mouvement et effet connus pour chacune");
ok(P.every((p) => fs.existsSync(path.join(CapesPhoto.SOURCES, p.id + ".png"))), "chaque image source existe (tools/capes-photo-src)");

console.log("\n=== Le rendu ===");
{
  const c = Object.assign({ style: "t" }, P[0]);
  const src = lire(path.join(CapesPhoto.SOURCES, c.id + ".png"));
  const a = Photo.image(src, c, 3), b = Photo.image(src, c, 3);
  ok(a.data.equals(b.data), "deterministe (memes entrees, memes pixels)");
  ok(a.width === 512 && a.height === 256, "texture HD 512 x 256 (8 fois 64 x 32 : le jeu l'echantillonne au meme endroit)");
  const alpha = (x, y) => a.data[(y * 512 + x) * 4 + 3];
  ok(alpha(Photo.FACE.x + 40, Photo.FACE.y + 64) === 255 && alpha(Photo.INTERIEUR.x + 5, Photo.INTERIEUR.y + 5) === 255, "dos et interieur opaques");
  ok(alpha(300, 200) === 0 && alpha(200, 10) === 0, "hors de la cape : transparent (rien ne deborde sur les elytres)");
  const empreinte = (i) => require("crypto").createHash("sha1").update(Photo.image(src, c, i).data).digest("hex");
  const differentes = new Set([0, 4, 8, 12].map(empreinte)).size;
  ok(differentes > 1, "l'image change au fil du temps");
}

console.log("\n=== Les planches du disque correspondent a la liste ===");
{
  const { sorties, apercu } = fabriquer();
  let identiques = true, fiches = true;
  for (const s of sorties) {
    const f = path.join(ROOT, "assets/cosmetics/capes-anim", s.style);
    if (!fs.existsSync(f + ".png") || !fs.existsSync(f + ".json")) { identiques = false; continue; }
    const img = lire(f + ".png");
    if (img.largeur !== s.png.largeur || img.hauteur !== s.png.hauteur || !img.pixels.equals(s.png.pixels)) identiques = false;
    if (fs.readFileSync(f + ".json", "utf8").replace(/\r\n/g, "\n") !== s.json) fiches = false;
    const fiche = JSON.parse(fs.readFileSync(f + ".json", "utf8"));
    if (img.largeur !== 512 || img.hauteur !== 256 * fiche.frames || fiche.frames < 2 || fiche.frames > 64) fiches = false;
  }
  ok(identiques, "chaque planche est a jour — sinon : node tools/make-cape-photo.js");
  ok(fiches, "chaque fiche dit vrai, et reste dans ce que les mods acceptent (2 a 64 images)");
  const enregistre = JSON.parse(fs.readFileSync(CapesPhoto.APERCU, "utf8"));
  ok(JSON.stringify(enregistre) === JSON.stringify(apercu), "les apercus sont a jour");
  const poids = sorties.reduce((n, s) => n + fs.statSync(path.join(ROOT, "assets/cosmetics/capes-anim", s.style + ".png")).size, 0);
  ok(poids < 12 * 1024 * 1024, "les planches tiennent dans un poids raisonnable (" + Math.round(poids / 1024) + " Ko)");
}

console.log("\n=== Le catalogue ===");
const items = Catalog.buildCatalog().filter((i) => i.photo);
ok(items.length === P.length, items.length + " capes photo au catalogue");
ok(items.every((i) => i.category === "capesanim" && i.slot === "cape" && i.textureDir === "capes-anim"), "categorie « Capes animees », emplacement cape");
ok(items.every((i) => P.find((p) => "capesanim." + CapesPhoto.styleDe(p.id) === i.id).prix === i.price), "prix fixes, sans majoration par rarete");
ok(items.every((i) => i.icon.startsWith("<svg") && i.icon.includes('viewBox="0 0 10 16"') && i.icon.includes("data:image/png;base64,")), "vignette : la photo du dos dans un SVG 10 x 16");
ok(items.every((i) => i.animation && i.animation.images === Photo.IMAGES), "chaque piece declare son animation");
ok(Catalog.pieceVisible(items[0]), "visibles en boutique");
const relais = JSON.parse(fs.readFileSync(path.join(ROOT, "site/plugins/oryven/data/catalogue.json"), "utf8"));
ok(items.every((i) => relais.some((r) => r.id === i.id && r.price === i.price)), "le catalogue du relais les connait, au meme prix (sinon : node tools/exporter-catalogue-relais.js)");

console.log("\n=== L'apercu du launcher ===");
{
  const { ShopManager } = require("../core/ShopManager");
  const faux = { get: (id) => items.find((i) => i.id === id) || null };
  const r = ShopManager.prototype.frames.call({ cosmetics: faux }, items[0].id);
  ok(r.ok && r.svg.length === Photo.IMAGES && r.svg.every((s) => s.includes("data:image/png;base64,")), "ShopManager.frames rend les images de la photo");
}

console.log("\n=== L'installation pour le jeu ===");
{
  const { CosmeticInstaller } = require("../core/CosmeticInstaller");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-photo-"));
  const it = items[0];
  const cosm = { get: (id) => (id === it.id ? it : null), items: [it], equippedAll: () => ({ cape: it.id }), ownedIds: () => [it.id] };
  try {
    const inst = new CosmeticInstaller(tmp, path.join(ROOT, "assets", "cosmetics"), cosm, { info() {}, warn() {}, log() {}, error() {} });
    inst.write(0);
    const trouve = (nom) => { const pile = [tmp]; while (pile.length) { const d = pile.pop(); for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) pile.push(p); else if (e.name === nom) return p; } } return null; };
    const png = trouve("active.png"), json = trouve("active.json");
    ok(png && json, "la cape photo equipee pose sa planche ET sa fiche");
    if (png) { const img = lire(png); ok(img.largeur === 512, "la planche posee est la HD"); }
  } catch (e) {
    ok(false, "installation : " + e.message);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
