"use strict";

/* Les capes animees : effets, planches, catalogue, installation, apercu, mod. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { lire } = require("../tools/png-io");
const Effets = require("../core/cape-effets");
const Animees = require("../core/CapesAnimees");
const { fabriquer } = require("../tools/make-cape-anim");
const Catalog = require("../core/CosmeticCatalog");
const { CosmeticInstaller } = require("../core/CosmeticInstaller");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const lireTexte = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

console.log("\n=== Les effets ===");
const base = lire(path.join(ROOT, "assets/cosmetics/capes-art/evergreen.png"));
const src = { width: base.largeur, height: base.hauteur, data: base.pixels };
for (const [nom, e] of Object.entries(Effets.EFFETS)) {
  const a = Effets.image(nom, src, 3), b = Effets.image(nom, src, 3);
  ok(a.data.equals(b.data), nom + " : deterministe (memes entrees, memes pixels)");
  ok(e.images >= 8 && e.images <= 32 && e.ms >= 40 && e.ms <= 500, nom + " : cadence raisonnable (" + e.images + " images, " + e.ms + " ms)");
  let alphaIntact = true, vide = true;
  for (let i = 3; i < src.data.length; i += 4) {
    if (a.data[i] !== src.data[i] && !Effets.EFFETS[nom].decalage) alphaIntact = false;
    if (src.data[i] === 0 && a.data[i] !== 0 && !Effets.EFFETS[nom].decalage) vide = false;
  }
  ok(alphaIntact && vide, nom + " : la forme de la cape ne change pas (transparence intacte)");
  const premiere = Effets.image(nom, src, 0), derniere = Effets.image(nom, src, e.images - 1);
  const bouge = Array.from({ length: e.images }, (_, i) => Effets.image(nom, src, i).data.toString("hex")).some((h) => h !== Effets.image(nom, src, 0).data.toString("hex"));
  ok(bouge, nom + " : l'image change au fil du temps");
  ok(premiere.data.length === src.data.length && derniere.data.length === src.data.length, nom + " : memes dimensions");
}

console.log("\n=== La liste ===");
ok(Animees.ANIMEES.length >= 10, Animees.ANIMEES.length + " capes animees");
const { CAPES } = require("../core/cape-pack");
ok(Animees.ANIMEES.every((a) => CAPES.some((c) => c.style === a.base)), "chacune part d'une cape illustree qui existe");
ok(Animees.ANIMEES.every((a) => Effets.EFFETS[a.effet]), "chacune a un effet connu");
ok(new Set(Animees.ANIMEES.map((a) => a.base)).size === Animees.ANIMEES.length, "aucune cape n'est animee deux fois");
ok(Animees.ANIMEES.every((a) => /^[a-z0-9]+$/.test(a.base)) && Animees.styleDe("x") === "x-anim", "les styles tiennent dans le chemin sur du jeu (a-z, 0-9, tiret)");

console.log("\n=== Les planches du disque correspondent a la liste ===");
{
  const { sorties, apercu } = fabriquer();
  let identiques = true, fichesOk = true;
  for (const s of sorties) {
    const f = path.join(ROOT, "assets/cosmetics", Animees.DOSSIER, s.style);
    if (!fs.existsSync(f + ".png") || !fs.existsSync(f + ".json")) { identiques = false; continue; }
    const img = lire(f + ".png");
    if (img.largeur !== s.png.largeur || img.hauteur !== s.png.hauteur || !img.pixels.equals(s.png.pixels)) identiques = false;
    /* Les fins de ligne ne comptent pas : git (core.autocrlf) reecrit ces fiches en CRLF sur un poste Windows, le contenu reste le meme. */
    if (fs.readFileSync(f + ".json", "utf8").replace(/\r\n/g, "\n") !== s.json) fichesOk = false;
    const fiche = JSON.parse(fs.readFileSync(f + ".json", "utf8"));
    if (img.largeur !== 64 || img.hauteur !== 32 * fiche.frames) fichesOk = false;
  }
  ok(identiques, "chaque planche est a jour — sinon : node tools/make-cape-anim.js");
  ok(fichesOk, "chaque fiche .json dit vrai : 64 de large, 32 de haut par image");
  const enregistre = JSON.parse(fs.readFileSync(Animees.APERCU, "utf8"));
  ok(JSON.stringify(enregistre) === JSON.stringify(apercu), "les images d'apercu sont a jour");
  const disque = fs.readdirSync(path.join(ROOT, "assets/cosmetics", Animees.DOSSIER)).filter((n) => n.endsWith(".png")).length;
  /* Les capes photo (core/CapesPhoto.js, tests/capes-photo.test.js) partagent ce dossier. */
  const photos = require("../core/CapesPhoto").PHOTOS.length;
  ok(disque === Animees.ANIMEES.length + photos, "aucune planche orpheline sur le disque : " + disque);
}

console.log("\n=== Le catalogue ===");
/* Les capes photo sont dans la meme categorie, testees a part (tests/capes-photo.test.js). */
const items = Catalog.buildCatalog().filter((i) => i.category === "capesanim" && !i.photo);
ok(items.length === Animees.ANIMEES.length, items.length + " pieces dans la categorie « Capes animees »");
ok(items.every((i) => i.slot === "cape" && i.textureDir === Animees.DOSSIER), "meme emplacement que les capes, dossier de textures a part");
ok(items.every((i) => i.animation && i.animation.images >= 8 && i.animation.ms >= 40), "chaque piece declare son animation");
ok(items.every((i) => i.icon && i.icon.startsWith("<svg")), "chaque piece a une vignette");
ok(new Set(items.map((i) => i.id)).size === items.length, "identifiants uniques");
ok(items.every((i) => /^capesanim\.[a-z0-9]+-anim$/.test(i.id)), "identifiants de la forme capesanim.<style>-anim");
ok(items.every((i) => i.price >= 900), "plus cheres qu'une cape fixe de meme dessin");
const baseCapes = Catalog.buildCatalog().filter((i) => i.category === "capesart");
ok(items.every((i) => { const b = baseCapes.find((c) => c.style === i.style.replace(/-anim$/, "")); return b && i.price > b.price; }), "…chacune plus chere que sa cape de base");
ok(items.every((i) => i.name.endsWith(" animée")), "le nom le dit : « … animée »");
ok(Catalog.pieceVisible(items[0]), "visibles en boutique");

console.log("\n=== L'apercu du launcher ===");
{
  const ap = Animees.apercu("evergreen-anim", Effets.svgDuDos);
  ok(ap && ap.svg.length === ap.images && ap.images >= 8, "l'apercu rend toutes les images : " + (ap && ap.images));
  ok(ap.svg.every((s) => s.startsWith("<svg") && s.includes('viewBox="0 0 10 16"')), "chaque image est une vignette 10 x 16");
  ok(new Set(ap.svg).size > 1, "les images different");
  ok(Animees.apercu("inconnu-anim", Effets.svgDuDos) === null, "un style inconnu ne rend rien");
  const { ShopManager } = require("../core/ShopManager");
  const faux = { get: (id) => items.find((i) => i.id === id) || null };
  const r = ShopManager.prototype.frames.call({ cosmetics: faux }, items[0].id);
  ok(r.ok && r.svg.length === r.images && r.ms === items[0].animation.ms, "ShopManager.frames repond avec les images et la cadence");
  ok(ShopManager.prototype.frames.call({ cosmetics: { get: () => ({ style: "x" }) } }, "x").ok === false, "une piece non animee repond ok: false");
  ok(ShopManager.prototype.frames.call({ cosmetics: { get: () => null } }, "x").ok === false, "une piece inconnue aussi");
}

console.log("\n=== L'installation pour le jeu ===");
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-anim-"));
  const outDir = path.join(tmp, "evergreen");
  const assetsDir = path.join(ROOT, "assets", "cosmetics");
  const tous = Catalog.buildCatalog();
  let equipes = {};
  const cosmetics = {
    items: tous,
    get: (id) => tous.find((i) => i.id === id) || null,
    equippedAll: () => equipes,
    ownedIds: () => [],
  };
  const log = { warn() {}, info() {}, error() {} };
  const inst = new CosmeticInstaller(tmp, assetsDir, cosmetics, log);
  const anim = items[0];
  equipes = { cape: anim.id };
  inst.write();
  const actif = path.join(outDir, "capes", "active.png");
  ok(fs.existsSync(actif) && fs.existsSync(path.join(outDir, "capes", "active.json")), "la cape animee equipee pose sa planche ET sa fiche");
  const fiche = JSON.parse(fs.readFileSync(path.join(outDir, "capes", "active.json"), "utf8"));
  ok(fiche.frames === anim.animation.images && fiche.ms === anim.animation.ms, "la fiche dit ce que le catalogue annonce");
  ok(lire(actif).hauteur === 32 * fiche.frames, "la planche fait bien « images x 32 » de haut");
  ok(fs.existsSync(path.join(outDir, "textures", Animees.DOSSIER, anim.style + ".json")), "la bibliotheque (capes des autres joueurs) recoit aussi la fiche");

  equipes = { cape: "capesart.evergreen" };
  inst.write();
  ok(fs.existsSync(actif) && !fs.existsSync(path.join(outDir, "capes", "active.json")), "changer pour une cape fixe retire la fiche : sinon elle serait decoupee comme l'ancienne");
  equipes = {};
  inst.write();
  ok(!fs.existsSync(path.join(outDir, "capes")), "retirer la cape nettoie tout");
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log("\n=== Le mod, dans les deux arbres ===");
for (const [arbre, p] of [["1.8.9", "mods-source/src/main/java/fr/evergreen/mods/"], ["1.21", "mods-source-1.21/src/main/java/fr/evergreen/mods/"]]) {
  const anim = lireTexte(p + "AnimationTexture.java");
  ok(/aUneFiche/.test(anim) && /courant\(\)/.test(anim) && /fermer\(\)/.test(anim), arbre + " : AnimationTexture charge, sert l'image du moment et se ferme");
  ok(/IMAGES_MAX/.test(anim) && /h \* n != /.test(anim), arbre + " : une fiche qui ment (nombre absurde, hauteur indivisible) est refusee");
  const tex = lireTexte(p + "CosmeticTexture.java");
  ok(/AnimationTexture\.aUneFiche\(/.test(tex) && /anim\.fermer\(\)/.test(tex), arbre + " : la cape portee s'anime, et se libere a l'invalidation");
  const bib = /CosmeticLibrary/.test(p) ? "" : "";
  const autres = arbre === "1.8.9" ? lireTexte(p + "CosmeticLibrary.java") : tex;
  ok(/AnimationTexture\.(charger|preparer)\(/.test(autres) && /(animees|ANIMEES)\.put/.test(autres), arbre + " : les capes animees des autres joueurs aussi");
}
ok(/"capesanim", "cape"/.test(lireTexte("mods-source-1.21/src/main/java/fr/evergreen/mods/EverGreenPresence.java")), "1.21 : un joueur qui porte une cape animee est reconnu comme portant une cape");

console.log("\n=== Le viewer et le canal ===");
{
  const pont = lireTexte("renderer/locker-bridge.js"), pre = lireTexte("preload.js"), main = lireTexte("main.js");
  ok(/shopFrames/.test(pont) && /arreterAnimation/.test(pont) && /clearInterval/.test(pont), "le viewer enchaine les images et arrete son minuteur");
  ok((pont.match(/arreterAnimation\(\)/g) || []).length >= 3, "…quand on change de piece et quand on ferme l'apercu");
  ok(/invoke\("shop-frames"/.test(pre) && /ipcMain\.handle\("shop-frames"/.test(main), "preload et main parlent sur shop-frames");
  ok(/id\.length > 64/.test(main.slice(main.indexOf('"shop-frames"'), main.indexOf('"shop-frames"') + 300)), "l'identifiant venu du renderer est borne");
}

console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
