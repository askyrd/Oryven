"use strict";

/* L'inventaire d'un dossier de jeu, sur un vrai dossier.
 *
 * Ce module ne fait que lire, et c'est exactement pour cela qu'il faut le
 * tenir : une lecture qui leve fait disparaitre tout un panneau, et une
 * lecture qui ment envoie le joueur chercher un fichier au mauvais endroit.
 * L'essentiel de ce fichier verifie donc le comportement face a ce qui
 * n'existe pas, ou n'est pas ce qu'on croit.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const D = require(ROOT + "/core/DossiersJeu");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

function monde(base, nom, opts) {
  const o = opts || {};
  const p = path.join(base, "saves", nom);
  fs.mkdirSync(p, { recursive: true });
  if (o.level !== false) fs.writeFileSync(path.join(p, "level.dat"), "nbt");
  for (const dp of o.datapacks || []) {
    fs.mkdirSync(path.join(p, "datapacks", dp), { recursive: true });
  }
  return p;
}

function jeuComplet() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "eg-dj-"));

  fs.mkdirSync(path.join(d, "resourcepacks"), { recursive: true });
  fs.writeFileSync(path.join(d, "resourcepacks", "Faithful.zip"), "z".repeat(2048));
  fs.mkdirSync(path.join(d, "resourcepacks", "MonPack"), { recursive: true });
  fs.writeFileSync(path.join(d, "resourcepacks", "MonPack", "pack.mcmeta"), "{}");
  /* Un fichier qui n'est pas un pack : il ne doit PAS figurer. */
  fs.writeFileSync(path.join(d, "resourcepacks", "notes.txt"), "rien");

  fs.mkdirSync(path.join(d, "shaderpacks"), { recursive: true });
  fs.writeFileSync(path.join(d, "shaderpacks", "BSL.zip"), "z".repeat(512));

  monde(d, "Nouveau monde", { datapacks: ["vanilla-tweaks", "plus"] });
  monde(d, "Creatif");
  monde(d, "reste-sans-level", { level: false });

  fs.mkdirSync(path.join(d, "screenshots"), { recursive: true });
  fs.writeFileSync(path.join(d, "screenshots", "a.png"), "img");
  fs.writeFileSync(path.join(d, "screenshots", "b.jpg"), "img");
  fs.writeFileSync(path.join(d, "screenshots", "lisezmoi.txt"), "pas une image");

  return d;
}

console.log("\n=== Packs de ressources : zip ET dossier ===");
{
  /* Minecraft accepte les deux formes. N'en montrer qu'une ferait croire a
     une disparition, et on chercherait le pack ailleurs. */
  const d = jeuComplet();
  const r = D.resourcePacks(d);

  ok(r.length === 2, "deux packs trouves (" + r.map((x) => x.nom).join(", ") + ")");
  ok(r.some((x) => x.nom === "Faithful" && !x.dossier), "le .zip est vu, sans son extension");
  ok(r.some((x) => x.nom === "MonPack" && x.dossier), "le dossier aussi, marque comme dossier");
  ok(!r.some((x) => /notes/.test(x.nom)), "et un .txt n'est pas pris pour un pack");
  ok(r.find((x) => x.nom === "Faithful").taille === 2048, "la taille du zip est lue");
}

console.log("\n=== Mondes : le plus recemment joue en tete ===");
{
  const d = jeuComplet();
  /* On vieillit « Creatif » pour que l'ordre soit une VRAIE mesure et non un
     hasard de systeme de fichiers. */
  const vieux = new Date(Date.now() - 86400e3 * 30);
  fs.utimesSync(path.join(d, "saves", "Creatif", "level.dat"), vieux, vieux);

  const m = D.mondes(d);
  ok(m.length === 3, "trois dossiers dans saves");
  ok(m[0].nom === "Nouveau monde", "le plus recent vient en tete : " + m[0].nom);
  ok(m.find((x) => x.nom === "Creatif").joue < m[0].joue, "et la date le confirme");
}

console.log("\n=== Un dossier sans level.dat n'est pas un monde ===");
{
  /* Il est LISTE mais marque invalide : le cacher ferait chercher pourquoi
     le jeu ne le propose pas, alors que la reponse est la. */
  const d = jeuComplet();
  const reste = D.mondes(d).find((x) => x.nom === "reste-sans-level");

  ok(reste !== undefined, "le dossier est tout de meme montre");
  ok(reste.valide === false, "mais marque comme n'etant pas un monde");
  ok(D.mondes(d).filter((x) => x.valide).length === 2, "deux mondes valides");
}

console.log("\n=== Data packs : groupes par monde, jamais a plat ===");
{
  /* La difference qui surprend : un pack de ressources vaut pour toute
     l'installation, un data pack seulement pour SA partie. Une liste plate
     laisserait croire qu'ils s'appliquent partout. */
  const d = jeuComplet();
  const dp = D.dataPacks(d);

  ok(dp.length === 1, "un seul monde porte des data packs");
  ok(dp[0].monde === "Nouveau monde", "et il est nomme : " + dp[0].monde);
  ok(dp[0].packs.length === 2, "avec ses deux packs");
  ok(D.mondes(d).find((x) => x.nom === "Nouveau monde").datapacks === 2,
     "le compte figure aussi sur la fiche du monde");
}

console.log("\n=== Galerie : images seulement, la plus recente d'abord ===");
{
  const d = jeuComplet();
  const vieux = new Date(Date.now() - 3600e3);
  fs.utimesSync(path.join(d, "screenshots", "b.jpg"), vieux, vieux);

  const c = D.captures(d);
  ok(c.length === 2, "deux images (" + c.map((x) => x.nom).join(", ") + ")");
  ok(!c.some((x) => /lisezmoi/.test(x.nom)), "le .txt est ecarte");
  ok(c[0].nom === "a.png", "la plus recente en tete");
  ok(typeof c[0].chemin === "string" && c[0].chemin.includes("screenshots"),
     "chaque capture porte son chemin, pour l'afficher");
}

console.log("\n=== Un dossier de jeu tout neuf ne leve pas ===");
{
  /* Le cas NORMAL avant la premiere partie : aucun de ces dossiers n'existe.
     Une exception ici ferait disparaitre les six onglets d'un coup. */
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "eg-vide-"));
  const inv = D.inventaire(d);

  ok(inv.ok === true, "l'inventaire reussit sur un dossier vide");
  ok(inv.resourcepacks.length === 0 && inv.mondes.length === 0
     && inv.captures.length === 0 && inv.datapacks.length === 0,
     "et rend des listes vides plutot que de lever");
  ok(inv.existe === true, "le dossier lui-meme est signale comme existant");
}

console.log("\n=== Un dossier qui n'existe pas du tout ===");
{
  const inv = D.inventaire(path.join(os.tmpdir(), "eg-absent-" + Date.now()));
  ok(inv.ok === true, "l'inventaire reussit quand meme");
  ok(inv.existe === false, "mais dit que le dossier n'existe pas");
  ok(inv.mondes.length === 0, "avec des listes vides");

  ok(D.inventaire("").ok === false, "un chemin vide est refuse plutot que devine");
  ok(D.inventaire(null).ok === false, "et null aussi");
}

console.log("\n=== L'inventaire rend les six sections d'un seul appel ===");
{
  /* Six allers-retours feraient clignoter les onglets l'un apres l'autre
     pendant l'ouverture du panneau. */
  const inv = D.inventaire(jeuComplet());
  for (const k of ["resourcepacks", "shaderpacks", "mondes", "datapacks", "captures"]) {
    ok(Array.isArray(inv[k]), k + " est present dans le meme appel");
  }
  ok(inv.gameDir && typeof inv.gameDir === "string",
     "et l'inventaire rappelle de QUEL dossier il parle");
}

console.log("\n=== Les tailles se lisent ===");
{
  ok(D.lisible(512) === "512 o", "octets");
  ok(D.lisible(2048) === "2 Ko", "kilo-octets");
  ok(/Mo$/.test(D.lisible(5 * 1024 * 1024)), "mega-octets");
  ok(D.lisible(-1) === "" && D.lisible(NaN) === "",
     "une taille absurde ne produit pas de texte absurde");
}

console.log("\n=== Les listes sont bornees ===");
{
  /* Un dossier de captures d'un joueur assidu en compte des milliers. Une
     liste sans borne bloque le rendu pendant plusieurs secondes. */
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "eg-many-"));
  fs.mkdirSync(path.join(d, "screenshots"), { recursive: true });
  for (let i = 0; i < D.MAX_ENTREES + 60; i++) {
    fs.writeFileSync(path.join(d, "screenshots", "s" + i + ".png"), "i");
  }
  ok(D.captures(d).length <= D.MAX_ENTREES,
     "au plus " + D.MAX_ENTREES + " captures rendues (" + D.captures(d).length + ")");
}

console.log("\n=== Le module ne modifie rien ===");
{
  /* Un inventaire qui creerait les dossiers manquants ferait apparaitre un
     `saves` vide dans une installation neuve, et on se demanderait d'ou il
     sort. Lire, c'est lire. */
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "eg-ro-"));
  D.inventaire(d);
  ok(fs.readdirSync(d).length === 0, "aucun dossier cree par la lecture");

  const src = fs.readFileSync(path.join(ROOT, "core/DossiersJeu.js"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ");
  ok(!/\b(mkdirSync|writeFileSync|rmSync|unlinkSync|renameSync)\s*\(/.test(src),
     "et le module n'appelle aucune fonction d'ecriture");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
