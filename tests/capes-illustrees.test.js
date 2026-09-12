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

  /* Le vrai piege : les styles, eux, SE RECOUPENT (« forest », « ocean »,
     « fire »...). C'est pour cela que les textures vivent dans deux dossiers
     distincts — sans quoi une cape ecraserait le fichier de l'autre. */
  const grille = new Set(tous.filter((i) => i.category === "capes").map((i) => i.style));
  const communs = CAPES.filter((c) => grille.has(c.style)).map((c) => c.style);
  ok(communs.length > 0,
     "des styles se recoupent bien avec la grille (" + communs.length + ") : "
     + "c'est ce que la separation des dossiers doit couvrir");
  ok(CATEGORIE_CAPES_ART.textureDir !== "capes",
     "les capes illustrees ont leur propre dossier : " + CATEGORIE_CAPES_ART.textureDir);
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

  /* La grille garde la sienne : les deux dossiers ne se marchent pas dessus. */
  cosmetics.grant("capes.emerald"); cosmetics.equip("capes.emerald");
  inst.write();
  ok(fs.readFileSync(dest).equals(fs.readFileSync(ASSETS + "/capes/emerald.png")),
     "changer pour une cape de la grille reprend bien le fichier de la grille");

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
