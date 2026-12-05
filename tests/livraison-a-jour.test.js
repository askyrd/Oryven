"use strict";

/* Le build empaquete portait quatre jours de retard, et rien ne le disait.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ce fichier garde
 * ------------------------------------------------------------------------
 *
 * Le joueur ne lance pas les sources : il double-clique
 * « dist/EverGreen Client-win32-x64/EverGreen Client.exe ». Ce dossier est
 * une COPIE, figee au dernier `npm run dist`.
 *
 * Quatre jours de corrections ont ete ecrites, construites, testees et
 * commitees sans qu'une seule arrive dans la partie : les jars neufs
 * atterrissaient dans assets/mods/, le build empaquete continuait de
 * recopier les siens — ceux du 4 octobre — par-dessus a chaque lancement.
 * Le joueur a signale « rien n'a ete fait », et il avait raison.
 *
 * Ce qui rend le cas particulierement sournois, c'est que le garde existant
 * FONCTIONNAIT. `FabricInstaller.modsAJour()` compare bien le jar pose au
 * jar livre, et aurait detecte un jar perime. Mais il compare au jar livre
 * PAR SON PROPRE BUILD : les deux etaient coherents entre eux. Un garde
 * enferme dans la copie perime ne peut pas s'apercevoir que la copie entiere
 * est en retard.
 *
 * C'est la troisieme fois dans ce depot qu'une chaine cablee d'un seul cote
 * echoue en silence. Celle-ci n'avait aucun garde du tout : la verification
 * « le jar est construit et copie » s'arretait a assets/, c'est-a-dire une
 * etape AVANT celle que le joueur ouvre.
 *
 * ------------------------------------------------------------------------
 * Ce qu'on compare, et pourquoi
 * ------------------------------------------------------------------------
 *
 * Les jars : la TAILLE, pour la raison deja ecrite dans `modsAJour()` — deux
 * builds du meme source font le meme octetage, et lire deux cents kilo-
 * octets deux fois pour un fichier qu'on produit soi-meme serait payer cher
 * une certitude qu'on a deja.
 *
 * Le code : l'EMPREINTE, parce qu'ici la taille ne suffit pas. Une ligne
 * corrigee sans changer la longueur du fichier est exactement ce qu'on
 * cherche a ne pas manquer, et un fichier de code coute quelques
 * kilo-octets a lire.
 *
 * S'il n'y a pas de build empaquete sur la machine, il n'y a rien a
 * perimer : le test le dit et passe. On ne reclame pas un `npm run dist`
 * a quelqu'un qui travaille depuis les sources.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

/* L'empreinte du CONTENU, fins de ligne mises a plat.
 *
 * `core.autocrlf` est a `true` sur la machine de developpement : un simple
 * `git checkout` reecrit un fichier de LF en CRLF, ce qui change tous ses
 * octets sans changer une ligne de code. Un garde qui rougirait la-dessus
 * reclamerait un `npm run dist` pour rien, et on apprendrait a l'ignorer —
 * ce qui est la pire fin possible pour un garde.
 *
 * On normalise donc avant de comparer. Ce qu'on cherche a ne pas manquer,
 * c'est une ligne corrigee qui n'arrive pas dans le build ; cela reste
 * visible, fins de ligne ou non. */
const CR = String.fromCharCode(13);
const LF = String.fromCharCode(10);

const empreinte = (buf) =>
  crypto.createHash("sha256")
        .update(buf.toString("utf8").split(CR + LF).join(LF))
        .digest("hex");

/* Les dossiers du build qui contiennent NOTRE code. node_modules n'est pas
   compare : il vient d'un lockfile, il ne change pas sous nos corrections, et
   il represente a lui seul quatre-vingt-sept pour cent des entrees. assets
   non plus — il est deballe a cote de l'archive, et les jars qu'il porte sont
   verifies separement, a la taille. */
const NOTRE_CODE = /^(main|preload|auth|launcher|runtime)\.js$|^(core|api|renderer)[\\/]/;

/**
 * Tout ce qui, sur le DISQUE, doit se retrouver dans l'archive.
 *
 * Ce garde ne comparait que dans un sens : il enumerait l'archive, puis
 * verifiait que chaque entree correspondait au fichier du disque. Un module
 * NEUF, present sur le disque et jamais empaquete, n'etait donc pas dans
 * l'archive — donc pas enumere — donc pas compare. Invisible.
 *
 * Or c'est la panne la plus brutale possible : un module requis au demarrage
 * et absent du paquet fait planter le launcher a l'ouverture, alors que les
 * sources tournent parfaitement. Exactement le defaut que ce fichier existe
 * pour attraper, et dans sa propre forme preferee — une chaine branchee d'un
 * seul cote.
 *
 * Le dossier d'exclusion est celui de `tools/build-exe.js` : `core/`, `api/`,
 * `renderer/` et les cinq fichiers de la racine sont livres en entier.
 */
function sourcesALivrer() {
  const out = [];

  const descendre = (rel) => {
    let entrees;
    try {
      entrees = fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true });
    } catch {
      return;                       // dossier absent : rien a livrer
    }
    for (const e of entrees) {
      const enfant = rel + "/" + e.name;
      if (e.isDirectory()) descendre(enfant);
      else if (e.isFile()) out.push(enfant);
    }
  };

  for (const d of ["core", "api", "renderer"]) descendre(d);

  for (const f of ["main.js", "preload.js", "auth.js", "launcher.js",
                   "runtime.js"]) {
    try {
      if (fs.statSync(path.join(ROOT, f)).isFile()) out.push(f);
    } catch { /* runtime.js n'existe pas dans toutes les versions */ }
  }

  return out;
}

/** Les builds empaquetes presents, s'il y en a. */
function buildsEmpaquetes() {
  const dist = path.join(ROOT, "dist");
  let noms = [];
  try {
    noms = fs.readdirSync(dist);
  } catch {
    return [];
  }
  return noms
    .map((n) => path.join(dist, n))
    .filter((d) => {
      try {
        return fs.statSync(path.join(d, "resources", "app.asar")).isFile();
      } catch {
        return false;
      }
    });
}

console.log("");
console.log("=== Le jar construit est celui qui est livre ===");
{
  /* LE MAILLON QUE L'EN-TETE DE CE FICHIER NOMMAIT SANS LE MESURER.
   *
   * « La verification "le jar est construit et copie" s'arretait a assets/,
   * c'est-a-dire une etape AVANT celle que le joueur ouvre. » C'est ecrit
   * plus haut, et ce fichier a ensuite garde l'etape SUIVANTE
   * (assets -> dist) en laissant la premiere — `build/libs` -> `assets` —
   * aussi ouverte qu'avant.
   *
   * Elle s'est refermee sur moi le 5 decembre 2026 : les deux arbres
   * recompiles avec la palette Oryven et la marque neuve, `npm test` vert,
   * `npm run dist` relance, et les jars d'`assets/mods` dataient toujours
   * de novembre. Le launcher aurait livre l'ancienne marque en jeu pendant
   * que le depot entier affirmait le contraire. Aucun garde ne regardait :
   * la copie `build/libs` -> `assets/mods` est MANUELLE en local — seule la
   * CI la fait — donc la seule chose a l'oublier est la personne.
   *
   * On compare a la TAILLE, pour la raison deja ecrite plus haut : deux
   * builds du meme source font le meme octetage.
   *
   * Un arbre NON CONSTRUIT ne reproche rien. Sur une machine fraiche il n'y
   * a pas de `build/`, et exiger un build ferait rougir ce garde pour une
   * raison qui n'est pas la sienne. Ce qu'on refuse, c'est le cas precis qui
   * s'est produit : un jar construit QUI N'EST PAS celui qui part. */
  const ARBRES = [
    { nom: "1.8.9", dir: "mods-source", jar: "evergreen-mods-1.0.0.jar" },
    { nom: "1.21", dir: "mods-source-1.21", jar: "evergreen-mods-mc1.21.11-1.0.0.jar" },
  ];

  let construits = 0;
  for (const a of ARBRES) {
    const bati = path.join(ROOT, a.dir, "build", "libs", a.jar);
    const livre = path.join(ROOT, "assets", "mods", a.jar);

    if (!fs.existsSync(bati)) {
      console.log("         " + a.nom + " : pas construit sur cette machine");
      continue;
    }
    construits++;

    if (!fs.existsSync(livre)) {
      ok(false, a.nom + " : " + a.jar + " construit mais ABSENT d'assets/mods"
         + " — copie-le, puis `npm run dist`");
      continue;
    }

    const tBati = fs.statSync(bati).size;
    const tLivre = fs.statSync(livre).size;
    ok(tBati === tLivre,
       a.nom + " : " + tLivre + " octets livres, " + tBati + " construits"
         + (tBati === tLivre ? "" : " — le jar d'assets/mods est PERIME :"
            + " copie " + a.dir + "/build/libs/" + a.jar
            + " dans assets/mods/, puis `npm run dist`"));

    /* Le jar de sources ne doit jamais partir : chaine-livraison le tient
       pour la CI, on le tient ici pour la copie a la main. */
    const sources = a.jar.replace(/\.jar$/, "-sources.jar");
    ok(!fs.existsSync(path.join(ROOT, "assets", "mods", sources)),
       sources + " n'est pas dans assets/mods");
  }

  console.log("         " + construits + " arbre(s) construit(s) sur cette machine");
}

console.log("");
console.log("=== Le build que le joueur lance porte le code d'aujourd'hui ===");

const builds = buildsEmpaquetes();

if (builds.length === 0) {
  /* Rien a reprocher : on developpe depuis les sources, et aucune copie
     figee ne peut donc contredire le depot. */
  ok(true, "aucun build empaquete sur cette machine — rien a perimer");
} else {
  const asarTool = require("@electron/asar");

  for (const build of builds) {
    const nom = path.basename(build);
    const asar = path.join(build, "resources", "app.asar");
    const deballe = path.join(build, "resources", "app.asar.unpacked");

    console.log("");
    console.log("--- " + nom + " ---");

    /* 1. Les jars de mods. C'est CE decalage qui a coute les quatre jours :
          le build en recopie un par-dessus celui du dossier de jeu a chaque
          lancement, donc un jar perime ici gagne toujours. */
    const source = path.join(ROOT, "assets", "mods");
    let jars = [];
    try {
      jars = fs.readdirSync(source).filter((f) => /\.jar$/i.test(f));
    } catch { /* pas de jar construit : les tests mods-jar le disent deja */ }

    ok(jars.length > 0, "des jars sont construits dans assets/mods : " + jars.length);

    for (const j of jars) {
      const attendu = fs.statSync(path.join(source, j)).size;
      const pose = path.join(deballe, "assets", "mods", j);

      if (!fs.existsSync(pose)) {
        ok(false, j + " : absent du build — `npm run dist`");
        continue;
      }
      const vu = fs.statSync(pose).size;
      ok(vu === attendu,
         j + " : " + vu + " octets, attendu " + attendu
           + (vu === attendu ? "" : " — `npm run dist`"));
    }

    /* 2. Le code du launcher. Les jars peuvent etre a jour et le processus
          principal en retard : ce sont deux copies independantes, et la
          moitie des corrections de ces quatre jours etaient cote launcher
          (depot du skin, route des options de mods, bornes de l'API locale). */
    let entrees = [];
    try {
      entrees = asarTool.listPackage(asar);
    } catch (e) {
      ok(false, "archive illisible : " + (e && e.message));
      continue;
    }

    const notres = entrees
      .map((e) => e.replace(/^[\\/]/, ""))
      .filter((e) => NOTRE_CODE.test(e))
      .filter((e) => {
        /* listPackage liste aussi les dossiers ; on ne compare que ce qui
           existe comme fichier sur le disque. */
        try {
          return fs.statSync(path.join(ROOT, e)).isFile();
        } catch {
          return false;
        }
      });

    ok(notres.length > 0, "l'archive contient notre code : " + notres.length + " fichiers");

    const divergents = [];
    const absents = [];

    for (const rel of notres) {
      let dedans;
      try {
        dedans = asarTool.extractFile(asar, rel);
      } catch {
        absents.push(rel);
        continue;
      }
      const dehors = fs.readFileSync(path.join(ROOT, rel));
      if (empreinte(dedans) !== empreinte(dehors)) divergents.push(rel);
    }

    ok(absents.length === 0,
       absents.length === 0
         ? "chaque fichier compare est bien lisible dans l'archive"
         : absents.length + " illisible(s) : " + absents.slice(0, 4).join(", "));

    ok(divergents.length === 0,
       divergents.length === 0
         ? "et chacun est identique a sa source"
         : divergents.length + " fichier(s) en retard — `npm run dist` : "
           + divergents.slice(0, 6).join(", ")
           + (divergents.length > 6 ? ", ..." : ""));

    /* ---- L'AUTRE SENS : du disque vers l'archive ----
     *
     * Sans ce bloc, un fichier source jamais empaquete passait inapercu : il
     * n'etait pas dans l'archive, donc pas enumere, donc pas compare. */
    const dansArchive = new Set(
      entrees.map((e) => e.replace(/^[\\/]/, "").replace(/\\/g, "/")));

    const oublies = sourcesALivrer()
      .filter((rel) => !dansArchive.has(rel));

    ok(oublies.length === 0,
       oublies.length === 0
         ? "et aucun fichier source ne manque a l'archive ("
           + sourcesALivrer().length + " verifies)"
         : oublies.length + " fichier(s) source ABSENT(S) du paquet — le "
           + "launcher empaquete planterait s'il en requiert un : "
           + oublies.slice(0, 6).join(", ")
           + (oublies.length > 6 ? ", ..." : ""));
  }
}

console.log("");
console.log("--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
