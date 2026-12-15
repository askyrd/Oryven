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

  /* Une seule exception, nommee et bornee : preparerAvantLancement, qui
     cree les dossiers que le jeu suppose presents (crash du pack serveur en
     1.8.9). Elle est appelee par launcher.js, jamais par l'inventaire. On
     la retire du texte avant de chercher une ecriture ailleurs. */
  const brut = fs.readFileSync(path.join(ROOT, "core/DossiersJeu.js"), "utf8").replace(/\r\n/g, "\n")
    .replace(/\/\*[\s\S]*?\*\//g, " ");
  const debut = brut.indexOf("function preparerAvantLancement(");
  const fin = debut < 0 ? -1 : brut.indexOf("\n}\n", debut);
  ok(debut >= 0 && fin > debut, "preparerAvantLancement est bien une fonction a part");
  const src = debut >= 0 && fin > debut ? brut.slice(0, debut) + brut.slice(fin + 3) : brut;
  ok(!/\b(mkdirSync|writeFileSync|rmSync|unlinkSync|renameSync)\s*\(/.test(src),
     "et le module n'appelle aucune fonction d'ecriture hors preparerAvantLancement");
  ok(!/\b(writeFileSync|rmSync|unlinkSync|renameSync)\s*\(/.test(brut.slice(debut, fin)),
     "preparerAvantLancement ne fait que creer des dossiers (rien n'est ecrit ni efface)");
}

console.log("\n=== Une liste tronquee le DIT ===");
{
  /* Le plafond existe pour une bonne raison, et il ne le disait a personne :
     un joueur avec quatre cent cinq mondes en voyait quatre cents, sans un
     indice. Il cherchait alors ailleurs un monde qui est bien la. */
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "eg-trop-"));
  for (let i = 0; i < D.MAX_ENTREES + 5; i++) monde(d, "m" + i);

  const inv = D.inventaire(d);
  ok(inv.mondes.length === D.MAX_ENTREES,
     "la liste reste bornee a " + D.MAX_ENTREES + " (" + inv.mondes.length + ")");
  ok(inv.tronque && inv.tronque.mondes === 5,
     "et les cinq laisses de cote sont comptes : "
     + (inv.tronque && inv.tronque.mondes));

  ok(D.restantes(path.join(d, "saves")) === 5, "restantes() rend la difference");
  ok(D.restantes(path.join(d, "shaderpacks")) === 0,
     "et zero pour un dossier absent, pas undefined");

  fs.rmSync(d, { recursive: true, force: true });
}

console.log("\n=== Les quatre nombres sont rendus meme a zero ===");
{
  /* Rendre `undefined` quand rien n'est cache obligerait l'interface a
     distinguer « rien de cache » de « on ne sait pas » — et c'est exactement
     la confusion qu'on vient de retirer. */
  const inv = D.inventaire(jeuComplet());
  ok(inv.tronque !== undefined, "le bloc est toujours la");

  /* Lu a travers un objet de secours : si le bloc disparaissait, `inv.tronque[k]`
     LEVERAIT, et un test qui plante n'execute pas les assertions suivantes —
     une garde muette de plus, exactement ce qu'on corrige ici. */
  const t = inv.tronque || {};
  for (const k of ["resourcepacks", "shaderpacks", "mondes", "captures"]) {
    ok(t[k] === 0, "tronque." + k + " vaut 0, pas undefined");
  }
}

console.log("\n=== Une mesure bornee ne se presente pas comme exacte ===");
{
  /* Le parcours s'arrete au budget pour que le panneau reste instantane. Un
     vrai monde le depasse — il porte des milliers de fichiers de region — et
     le sous-total etait affiche tel quel : quelques dizaines de megaoctets la
     ou il y en a plusieurs gigaoctets, et l'on en conclut que la partie est
     presque vide. */
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "eg-gros-"));

  const petit = monde(d, "Petit");
  fs.writeFileSync(path.join(petit, "icon.png"), "i".repeat(100));

  const region = path.join(monde(d, "Gros"), "region");
  fs.mkdirSync(region, { recursive: true });
  for (let i = 0; i <= D.BUDGET_PARCOURS; i++) {
    fs.writeFileSync(path.join(region, "r." + i + ".mca"), "x");
  }

  const m = D.mondes(d);
  const p = m.find((x) => x.nom === "Petit");
  const g = m.find((x) => x.nom === "Gros");

  ok(p.tailleExacte === true, "un monde compte en entier se dit exact");
  ok(g.tailleExacte === false, "celui qui depasse le budget se dit approche");
  ok(g.taille > 0, "la mesure partielle est tout de meme rendue : " + g.taille);
  ok(g.taille <= D.BUDGET_PARCOURS + 200,
     "et elle vaut ce qui a pu etre compte, pas une invention");

  fs.rmSync(d, { recursive: true, force: true });
}

console.log("\n=== L'incertitude va jusqu'a l'ecran ===");
{
  /* Le defaut de ce depot : une chaine branchee d'un seul cote. Le coeur peut
     rendre le drapeau et le compte, s'ils ne sont lus nulle part le joueur
     voit toujours le meme chiffre muet. */
  const src = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8");

  ok(/vsTaille\(p\.taille,\s*p\.tailleExacte\)/.test(src),
     "les packs passent leur drapeau a l'affichage");
  ok(/vsTaille\(m\.taille,\s*m\.tailleExacte\)/.test(src),
     "les mondes aussi");
  ok(/exacte === false \? "≥ "/.test(src),
     "et une taille approchee s'affiche precedee de « au moins »");

  const appels = (src.match(/^\s+vsResteNonListe\(/gm) || []).length;
  ok(appels >= 2, "vsResteNonListe est appele pour les listes (" + appels + ")");
  ok(/inv\.tronque\[clef\]|inv\.tronque\.captures/.test(src),
     "et il lit bien le bloc rendu par le coeur");
}

console.log("\n=== Avant le lancement : server-resource-packs (crash 1.8.9) ===");
{
  /* La 1.8.9 liste ce dossier des qu'on accepte le pack de textures d'un
     serveur, et se ferme s'il manque : le launcher doit le poser. */
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "eg-dj-av-"));
  const r = D.preparerAvantLancement(d);
  ok(r.ok && fs.statSync(path.join(d, "server-resource-packs")).isDirectory(),
     "le dossier est cree dans un dossier de jeu neuf");
  ok(D.preparerAvantLancement(d).ok, "un second passage ne leve pas et reste ok");

  /* Un FICHIER du meme nom : signale, jamais efface. */
  const e = fs.mkdtempSync(path.join(os.tmpdir(), "eg-dj-av-"));
  fs.writeFileSync(path.join(e, "server-resource-packs"), "a moi");
  const r2 = D.preparerAvantLancement(e);
  ok(!r2.ok && r2.echecs.includes("server-resource-packs"), "un fichier du meme nom est signale");
  ok(fs.readFileSync(path.join(e, "server-resource-packs"), "utf8") === "a moi",
     "et il n'est pas efface");
  ok(D.preparerAvantLancement("").ok === false, "un dossier vide ne leve pas");

  const lanceur = fs.readFileSync(ROOT + "/launcher.js", "utf8");
  ok(/preparerAvantLancement\(gameDir\)/.test(lanceur),
     "launcher.js l'appelle avant chaque lancement");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
