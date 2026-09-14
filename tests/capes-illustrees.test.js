"use strict";

/* Les 84 capes illustrees.
 *
 * Elles ne sont pas dessinees a la main : `tools/make-cape-pack.py` les
 * extrait de `assets/cosmetics/sources/capes-illustrees.png`. Ce fichier
 * verifie ce que la generation doit garantir, et que rien ne peut constater
 * a l'oeil sur quatre-vingt-quatre pieces.
 *
 * Les pannes visees sont silencieuses, toutes : une cape sans texture
 * s'achete et ne s'affiche pas ; un identifiant en double rend une piece
 * impossible a retirer ; un prix hors de sa bande passe une legendaire a
 * soixante-dix pieces sans que personne ne s'en apercoive avant qu'un joueur
 * ne vide la boutique. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const { CAPES, ALPHABET } = require(ROOT + "/core/cape-pack");
const { buildCatalog, CATEGORIE_CAPES_ART } = require(ROOT + "/core/CosmeticCatalog");
const { SaveManager } = require(ROOT + "/core/SaveManager");
const { CosmeticManager, ShopManager } = require(ROOT + "/core/ShopManager");
const { CurrencyManager } = require(ROOT + "/core/CurrencyManager");
const { CosmeticInstaller } = require(ROOT + "/core/CosmeticInstaller");

const ASSETS = ROOT + "/assets/cosmetics";
const TEX = ASSETS + "/capes-art";

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const quiet = { info() {}, warn() {}, error() {} };

/* Bandes de prix par rarete, telles que le generateur les applique. Les
   recopier ici est volontaire : si les deux tables divergent, c'est
   justement ce qu'on veut apprendre. */
const BANDES = {
  common: [70, 200],
  rare: [210, 550],
  epic: [575, 1150],
  legendary: [1225, 1950],
};

console.log("\n=== Le pack est complet et coherent ===");
{
  ok(CAPES.length === 84, "84 capes : " + CAPES.length);

  const styles = CAPES.map((c) => c.style);
  ok(new Set(styles).size === styles.length,
     "aucun style en double — deux capes de meme style se partageraient un fichier");

  ok(CAPES.every((c) => /^[a-z][a-z0-9]*$/.test(c.style)),
     "les styles tiennent dans un nom de fichier sur tous les systemes");

  ok(CAPES.every((c) => c.name && c.name.startsWith("Cape ")),
     "toutes portent un nom affichable");
}

console.log("\n=== Chaque cape a sa texture, au patron Minecraft ===");
{
  const fichiers = fs.readdirSync(TEX).filter((f) => f.endsWith(".png"));
  ok(fichiers.length === CAPES.length,
     `${CAPES.length} textures attendues, ${fichiers.length} presentes`);

  const manquantes = CAPES.filter((c) => !fichiers.includes(c.style + ".png"));
  ok(manquantes.length === 0,
     manquantes.length ? "sans texture : " + manquantes.map((c) => c.style).join(", ")
                       : "chaque cape du catalogue a son fichier");

  /* Dimensions lues dans l'en-tete PNG (octets 16 a 23) : pas de dependance
     pour verifier ce qui doit etre exact. */
  let mauvaises = [];
  for (const c of CAPES) {
    const buf = fs.readFileSync(path.join(TEX, c.style + ".png"));
    if (buf.readUInt32BE(16) !== 64 || buf.readUInt32BE(20) !== 32) mauvaises.push(c.style);
  }
  ok(mauvaises.length === 0,
     mauvaises.length ? "hors format 64x32 : " + mauvaises.join(", ")
                      : "les 84 sont au format cape 64x32");
}

console.log("\n=== Le dessin est exploitable par la boutique ===");
{
  const mauvais = CAPES.filter((c) =>
    c.pixels.length !== 160
    || [...c.pixels].some((ch) => {
      const k = ALPHABET.indexOf(ch);
      return k < 0 || k >= c.palette.length;
    }));
  ok(mauvais.length === 0,
     mauvais.length ? "dessin illisible : " + mauvais.map((c) => c.style).join(", ")
                    : "160 pixels par cape, tous dans la palette");

  ok(CAPES.every((c) => c.palette.every((h) => /^#[0-9A-F]{6}$/.test(h))),
     "palettes en hexadecimal");
  ok(CAPES.every((c) => c.colors.length === 2
                        && c.colors.every((h) => /^#[0-9A-F]{6}$/.test(h))),
     "deux couleurs representatives par cape");

  /* L'icone doit montrer le VRAI dessin. Une silhouette generique afficherait
     quatre-vingt-quatre fois la meme vignette dans la boutique. */
  const items = buildCatalog().filter((i) => i.category === CATEGORIE_CAPES_ART.id);
  ok(items.length === 84, "les 84 sont dans le catalogue : " + items.length);
  ok(items.every((i) => i.icon.startsWith("<svg") && i.icon.includes("<rect")),
     "chaque icone est le dessin en rectangles, pas une silhouette");
  ok(items.every((i) => i.icon.includes("shape-rendering=\"crispEdges\"")),
     "rendu en pixels francs, sans lissage");
}

console.log("\n=== Prix et raretes ===");
{
  const hors = [];
  for (const c of CAPES) {
    const bande = BANDES[c.rarity];
    if (!bande) { hors.push(c.style + " (rarete inconnue : " + c.rarity + ")"); continue; }
    if (c.price < bande[0] || c.price > bande[1]) {
      hors.push(`${c.style} ${c.price} hors [${bande[0]}-${bande[1]}]`);
    }
  }
  ok(hors.length === 0,
     hors.length ? "prix hors bande : " + hors.join(", ")
                 : "chaque prix tient dans la bande de sa rarete");

  for (const r of Object.keys(BANDES)) {
    const n = CAPES.filter((c) => c.rarity === r).length;
    ok(n > 0, `rarete ${r} : ${n} cape(s)`);
  }

  /* Une legendaire doit coûter plus cher que n'importe quelle commune :
     c'est la seule chose que le joueur lit vraiment dans une rarete. */
  const min = (r) => Math.min(...CAPES.filter((c) => c.rarity === r).map((c) => c.price));
  const max = (r) => Math.max(...CAPES.filter((c) => c.rarity === r).map((c) => c.price));
  ok(max("common") < min("rare") && max("rare") < min("epic")
     && max("epic") < min("legendary"),
     "les bandes ne se chevauchent pas");
}

console.log("\n=== Aucune collision avec la grille ===");
{
  const tous = buildCatalog();
  ok(new Set(tous.map((i) => i.id)).size === tous.length,
     "identifiants uniques sur tout le catalogue : " + tous.length + " pieces");

  /* Le piege etait le RECOUPEMENT des styles : la grille et les capes
     illustrees partageaient « forest », « ocean », « fire »… d'ou deux
     dossiers de textures distincts, sans quoi l'une ecrasait le fichier de
     l'autre.

     La grille de capes a quitte le catalogue. Le piege est donc ferme par
     construction, et ce test verifie desormais qu'il le reste : si une
     categorie revenait servir l'emplacement `cape`, la question des
     dossiers se reposerait aussitot. */
  const surLeSlotCape = new Set(tous.filter((i) => i.slot === "cape").map((i) => i.category));
  ok(surLeSlotCape.size === 1 && surLeSlotCape.has(CATEGORIE_CAPES_ART.id),
     "une seule categorie sert l'emplacement cape : " + [...surLeSlotCape].join(", "));
  ok(CATEGORIE_CAPES_ART.textureDir !== "capes",
     "et elle garde son propre dossier : " + CATEGORIE_CAPES_ART.textureDir);
}

console.log("\n=== Achat, equipement, et texture transmise au jeu ===");
{
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "capes-"));
  const gameDir = fs.mkdtempSync(path.join(os.tmpdir(), "capesjeu-"));
  const save = new SaveManager(dataDir, quiet); save.load();
  const cosmetics = new CosmeticManager(save, quiet);
  const currency = new CurrencyManager(save, quiet);
  const shop = new ShopManager(cosmetics, currency, save, quiet);

  currency.credit(5000, "test");
  const r = shop.buy("capesart.creeper");
  ok(r.ok, "une cape illustree s'achete : " + r.message);
  ok(cosmetics.equip("capesart.creeper").ok, "et s'equipe");

  const inst = new CosmeticInstaller(gameDir, ASSETS, cosmetics, quiet);
  ok(inst.write().ok, "l'etat est transmis au jeu");

  /* Le point qui compte : la texture vient de capes-art/, pas de capes/,
     et arrive quand meme la ou le mod la lit. */
  const dest = path.join(gameDir, "evergreen", "capes", "active.png");
  ok(fs.existsSync(dest), "capes/active.png ecrit — la ou le mod lit");
  ok(fs.readFileSync(dest).equals(fs.readFileSync(path.join(TEX, "creeper.png"))),
     "c'est bien la texture de capes-art/, pas une homonyme de la grille");

  /* Le risque de collision a disparu avec la grille.
   *
   * Ce bloc verifiait que changer pour une cape de la GRILLE reprenait bien
   * le fichier de `capes/` et non son homonyme de `capes-art/` : les deux
   * dossiers contenaient des noms identiques (emerald, fire, ice…).
   *
   * Les seize capes unies ont quitte le catalogue : plus rien ne peuple
   * `capes/`, et l'emplacement `cape` n'est plus servi que par les capes
   * illustrees. On verifie donc directement ce qui remplace l'ancienne
   * garantie — il n'y a plus deux sources a departager. */
  const capesDuCatalogue = cosmetics.items.filter((i) => i.slot === "cape");
  ok(capesDuCatalogue.length > 0
     && capesDuCatalogue.every((i) => i.category === CATEGORIE_CAPES_ART.id),
     "une seule source pour l'emplacement cape : "
     + [...new Set(capesDuCatalogue.map((i) => i.category))].join(", "));

  /* Changer de cape illustree change bien le fichier lu par le mod. */
  cosmetics.grant("capesart.void");
  cosmetics.equip("capesart.void");
  inst.write();
  ok(!fs.readFileSync(dest).equals(fs.readFileSync(path.join(TEX, "creeper.png"))),
     "changer de cape reecrit active.png");

  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(gameDir, { recursive: true, force: true });
}

console.log("\n=== La planche source est versionnee ===");
{
  /* Sans elle, le generateur n'est pas rejouable : on ne pourrait plus
     corriger une cape sans tout redessiner. */
  const planche = ASSETS + "/sources/capes-illustrees.png";
  ok(fs.existsSync(planche), "la planche de reference est dans le depot");

  const gen = fs.readFileSync(ROOT + "/tools/make-cape-pack.py", "utf8");
  ok(gen.includes("capes-illustrees.png"), "le generateur la designe");
  ok(fs.readFileSync(ROOT + "/core/cape-pack.js", "utf8").includes("NE PAS EDITER"),
     "le fichier genere se declare comme tel");
}

console.log(fails ? "\n" + fails + " echec(s)" : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
