"use strict";

/* Les quarante-huit compagnons ont un visage, et il est a sa place.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier garde
 * ------------------------------------------------------------------------
 *
 * La passe `tools/visages-compagnons.js` ne change que des couleurs, a
 * l'interieur de pixels deja peints. Trois choses peuvent donc mal tourner
 * sans que rien ne tombe :
 *
 *  1. le visage n'est pas peint du tout — l'outil existe, personne ne l'a
 *     lance, et les atlas livres sont ceux d'avant ;
 *  2. il est peint au mauvais endroit — une arete, une autre face, un bord ;
 *  3. il ne se voit pas — un oeil a deux points de luminance de son fond est
 *     un oeil absent.
 *
 * Aucune de ces trois ne fait rougir `modeles-compagnons.test.js` : son
 * controle fort compare l'ENSEMBLE des pixels opaques au patron, et repeindre
 * un pixel ne change pas cet ensemble. C'etait d'ailleurs toute la contrainte
 * de la passe. Il fallait donc un second controle, et c'est celui-ci.
 *
 * ------------------------------------------------------------------------
 * Avec quel decodeur
 * ------------------------------------------------------------------------
 *
 * Les atlas sont relus par `tests/helpers/png.js`, ecrit pour les tests, et
 * NON par `tools/png-io.js` qui a servi a les ecrire. Verifier le travail
 * d'un outil avec le decodeur de cet outil ne prouve rien : une erreur de
 * lecture commune aux deux passerait inapercue. C'est la meme regle que pour
 * le depliage Box UV, dont les quatre ecritures sont confrontees a un temoin
 * litteral plutot qu'entre elles.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const { lirePng } = require("./helpers/png");
const io = require(ROOT + "/tools/png-io");
const V = require(ROOT + "/tools/visages-compagnons");
const MC = require(ROOT + "/core/ModelesCompagnons");
const { STYLES } = require(ROOT + "/core/CosmeticCatalog");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const L = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const ids = V.modeles();
const modele = (id) => JSON.parse(fs.readFileSync(path.join(V.DOSSIER, id + ".json"), "utf8"));

/* ====================================================================== */
console.log("\n=== Les quarante-huit atlas livres portent bien le visage ===");
{
  ok(ids.length === 48, ids.length + " modeles sur le disque");

  /* Le controle qui ferme la chaine : l'atlas LIVRE doit etre exactement
     `passe(base)`, la base etant l'atlas sans visage archive sous
     tools/pets-sources.
   *
   * Et non `passe(livre)`, qui etait la premiere version. Elle ne voyait pas
   * le defaut qui a le plus compte : peindre par-dessus le resultat precedent
   * laisse les anciens pixels quand les positions du visage changent. En
   * deplaçant les yeux d'un cran, `pets.sakura.sprout` s'est retrouve avec
   * quatre yeux — deux neufs, deux residus presque noirs au centre — et ce
   * controle restait vert, parce que rejouer la passe ne touchait toujours
   * pas aux residus. Compare a la base, il n'y a plus d'angle mort. */
  let nonConformes = [], pixelsChanges = 0, basesManquantes = 0;
  for (const id of ids) {
    const base = V.cheminBase(id);
    if (!fs.existsSync(base)) { basesManquantes++; continue; }

    const livre = io.lire(path.join(V.DOSSIER, id + "_atlas.png"));
    const refait = io.lire(base);
    V.peindre(io.vue(refait), modele(id));

    if (!refait.pixels.equals(livre.pixels)) {
      let n = 0;
      for (let i = 0; i < refait.pixels.length; i += 4) {
        if (refait.pixels.readUInt32BE(i) !== livre.pixels.readUInt32BE(i)) n++;
      }
      nonConformes.push(id + " (" + n + " px)");
      pixelsChanges += n;
    }
  }
  ok(basesManquantes === 0,
     basesManquantes ? basesManquantes + " atlas de base absents de tools/pets-sources"
                     : "les 48 atlas de base sont archives a cote de leur script");
  ok(nonConformes.length === 0,
     nonConformes.length
       ? "atlas livres qui ne sont pas « base + passe » — " + pixelsChanges
         + " pixel(s) : " + nonConformes.slice(0, 4).join(", ")
         + (nonConformes.length > 4 ? " …" : "")
         + "\n         relancer : node tools/visages-compagnons.js"
       : "les 48 atlas livres sont exactement « base + passe de visages »");

  /* Et la base porte bien ce qu'elle annonce : un atlas SANS visage. Si elle
     etait identique au livre, la passe ne ferait rien et tout ce qui precede
     serait vrai pour une mauvaise raison. */
  const identiques = ids.filter((id) =>
    io.lire(V.cheminBase(id)).pixels.equals(
      io.lire(path.join(V.DOSSIER, id + "_atlas.png")).pixels));
  ok(identiques.length === 0,
     identiques.length ? identiques.length + " base(s) identique(s) au livre : la passe ne peint rien"
                       : "et aucune base n'est deja peinte — la passe fait bien quelque chose");
}

/* ====================================================================== */
console.log("\n=== Le visage est sur la face avant de la tete, et nulle part ailleurs ===");
{
  /* Les positions sont recalculees ici depuis le JSON et la convention du
     depliage, sans demander a l'outil ou il a peint. */
  let horsFace = 0, horsPatron = 0, mauvaiseLigne = 0, examinees = 0;
  let avecBouche = 0, sansBouche = 0;

  for (const id of ids) {
    const m = modele(id);
    const tete = m.boites.find((b) => b.nom === "tete");
    if (!tete) { ok(false, id + " : aucune boite « tete »"); continue; }

    const [w, h, d] = tete.taille;
    const [u, v] = tete.uv;
    /* La face « devant » selon core/ModelesCompagnons, pas selon l'outil. */
    const devant = MC.zonesDepliage(u, v, w, h, d).find((z) => z[0] === "devant");
    const face = { x: devant[1], y: devant[2], w: devant[3], h: devant[4] };

    /* Tout le patron du modele, pour verifier qu'on ne peint pas a cote. */
    const patron = new Set();
    for (const b of m.boites) {
      const [bw, bh, bd] = b.taille;
      for (const [, x0, y0, zw, zh] of MC.zonesDepliage(b.uv[0], b.uv[1], bw, bh, bd)) {
        for (let y = y0; y < y0 + zh; y++) {
          for (let x = x0; x < x0 + zw; x++) patron.add(x + "," + y);
        }
      }
    }

    const { yeux, bouche } = V.positionsVisageDuModele(m, face);
    for (const [x, y] of [...yeux, ...bouche]) {
      examinees++;
      if (x < face.x || y < face.y || x >= face.x + face.w || y >= face.y + face.h) horsFace++;
      if (!patron.has(x + "," + y)) horsPatron++;
    }

    if (yeux.length !== 2) { mauvaiseLigne++; continue; }
    if (yeux[0][1] !== yeux[1][1]) mauvaiseLigne++;
    /* Les yeux restent a l'INTERIEUR des aretes : un oeil pose sur le bord de
       la face se lit comme une encoche, pas comme un oeil. Constate sur
       planche-contact, et c'est la raison de la marge. */
    if (yeux[0][0] === face.x || yeux[1][0] === face.x + face.w - 1) mauvaiseLigne++;

    /* La bouche sous les yeux, jamais sur la derniere ligne de la face :
       c'est l'arete d'ombre, elle s'y confondrait. Elle est absente sous cinq
       pixels de large, faute de place — voir positionsVisage(). */
    if (bouche.length) avecBouche++; else sansBouche++;
    const aUnMuseau = m.boites.some((b) => b.nom === "museau");
    /* Une bouche est attendue quand la face est assez large ET que l'animal
       n'a pas de museau pour la masquer. */
    if (bouche.length && (face.w < 5 || aUnMuseau)) mauvaiseLigne++;
    if (!bouche.length && face.w >= 5 && !aUnMuseau) mauvaiseLigne++;
    for (const [, y] of bouche) {
      if (y <= yeux[0][1] || y > face.y + face.h - 2) mauvaiseLigne++;
    }
  }

  const attendu = avecBouche * 4 + sansBouche * 2;
  ok(examinees === attendu,
     examinees + " positions examinees — " + avecBouche + " visages avec bouche, "
     + sansBouche + " sans (museau, ou face trop etroite)");
  ok(horsFace === 0, "toutes sur la face avant de la tete");
  ok(horsPatron === 0, "toutes dans le patron du modele");
  ok(mauvaiseLigne === 0,
     "yeux alignes et a l'interieur des aretes, bouche en dessous quand il y a la place");
}

/* ====================================================================== */
console.log("\n=== Le visage se voit, et garde la couleur de son style ===");
{
  /* On mesure l'ecart avec les VOISINS, pas avec la dominante de la face.
   *
   * Premiere version : l'ecart contre la dominante, avec un seuil de 60. Elle
   * rougissait a 56, et c'etait moi qui avais tort deux fois :
   *
   *  - mon comparateur de dominante n'etait pas TOTAL — `b[1] - a[1]` seul —
   *    et sur une face de quatre par quatre les deux aretes occupent six
   *    pixels chacune. Le fond retenu dependait donc de l'ordre d'insertion,
   *    dans un test cense mesurer autre chose. Le defaut exact que je venais
   *    de corriger dans l'outil, reintroduit dans son test ;
   *  - et surtout la dominante ne dit rien de ce qui TOUCHE le pixel. En
   *    mesurant contre les voisins, l'oeil de `pets.dragon.guardian` sortait
   *    a zero point d'ecart : invisible, sur un controle vert. C'est cette
   *    mesure-la qui a fait corriger l'outil. */
  let pires = [], symetrieRompue = 0;
  const couleursYeux = new Map();

  for (const id of ids) {
    const m = modele(id);
    const tete = m.boites.find((b) => b.nom === "tete");
    const [w, h, d] = tete.taille;
    const devant = MC.zonesDepliage(tete.uv[0], tete.uv[1], w, h, d).find((z) => z[0] === "devant");
    const face = { x: devant[1], y: devant[2], w: devant[3], h: devant[4] };
    const { yeux, bouche } = V.positionsVisageDuModele(m, face);

    /* Relu par le decodeur des tests, pas par celui de l'outil. */
    const png = lirePng(path.join(V.DOSSIER, id + "_atlas.png"));
    const couleur = ([x, y]) => png.couleur(x, y);

    /* Ce qui touche un pixel du visage, a l'interieur de la face, et qui ne
       fait pas partie du visage : c'est contre cela qu'il doit se detacher. */
    const exclues = new Set([...yeux, ...bouche].map(([x, y]) => x + "," + y));
    const ecartMinimal = ([x, y]) => {
      const ecarts = [];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < face.x || ny < face.y) continue;
        if (nx >= face.x + face.w || ny >= face.y + face.h) continue;
        if (exclues.has(nx + "," + ny) || png.alpha(nx, ny) === 0) continue;
        ecarts.push(Math.abs(L(couleur([x, y])) - L(png.couleur(nx, ny))));
      }
      return ecarts.length ? Math.min(...ecarts) : Infinity;
    };

    const ecartOeil = Math.min(...yeux.map(ecartMinimal));
    /* Infinity quand il n'y a pas de bouche : elle ne tire alors pas le
       minimum vers le bas, et le compte de visages sans bouche est verifie
       plus haut. */
    const ecartBouche = bouche.length ? Math.min(...bouche.map(ecartMinimal)) : Infinity;
    pires.push([id, Math.round(ecartOeil), ecartBouche]);

    if (couleur(yeux[0]).join() !== couleur(yeux[1]).join()) symetrieRompue++;

    const style = id.split(".")[1];
    if (!couleursYeux.has(style)) couleursYeux.set(style, new Set());
    couleursYeux.get(style).add(couleur(yeux[0]).join(","));
  }

  /* Les seuils sont les minima mesures, baisses d'une marge : ils constatent
     ce que la passe obtient aujourd'hui et interdisent qu'elle regresse. Un
     seuil pris dans l'abstrait aurait rougi sur un travail correct, ou laisse
     passer un oeil invisible. */
  pires.sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
  const minOeil = pires[0];
  ok(minOeil[1] >= 35,
     "l'oeil le moins contraste garde " + minOeil[1]
     + " points de luminance d'ecart avec son voisin le plus proche ("
     + minOeil[0] + ")");
  const minBouche = [...pires].sort((a, b) => a[2] - b[2] || a[0].localeCompare(b[0]))[0];
  ok(minBouche[2] >= 20,
     "la bouche la moins marquee garde " + Math.round(minBouche[2]) + " points d'ecart ("
     + minBouche[0] + ")");
  ok(symetrieRompue === 0, "les deux yeux de chaque compagnon ont la meme couleur");

  /* L'identite des styles : un oeil noir partout serait un visage pose sur
     seize creatures differentes. Chaque style doit avoir le sien. */
  const distinctes = new Set([...couleursYeux.values()].flatMap((s) => [...s]));
  ok(couleursYeux.size === STYLES.length,
     "les " + STYLES.length + " styles ont tous un visage");
  ok(distinctes.size >= 14,
     distinctes.size + " couleurs d'oeil distinctes sur " + STYLES.length
     + " styles — l'oeil derive de la palette, il n'est pas un noir universel");
}

/* ====================================================================== */
console.log("\n=== La passe refuse de peindre hors du patron ===");
{
  /* L'outil ne compte pas sur le test pour s'en apercevoir : il refuse
     lui-meme. On le verifie en lui donnant une tete dont la face avant
     deborde de l'atlas, et une autre posee sur du transparent. */
  const vide = { largeur: 64, hauteur: 64, pixels: Buffer.alloc(64 * 64 * 4) };

  const debordante = {
    boites: [{ nom: "tete", origine: [0, 0, 0], taille: [6, 5, 5], uv: [60, 60] }],
  };
  const r1 = V.peindre(io.vue({ ...vide, pixels: Buffer.from(vide.pixels) }), debordante);
  ok(r1.peints === 0 && r1.refuses > 0,
     "une face qui sort de l'atlas : " + r1.peints + " peint(s), " + r1.refuses + " refuse(s)");

  const surTransparent = {
    boites: [{ nom: "tete", origine: [0, 0, 0], taille: [6, 5, 5], uv: [0, 0] }],
  };
  const r2 = V.peindre(io.vue({ ...vide, pixels: Buffer.from(vide.pixels) }), surTransparent);
  /* Rien n'est peint, et rien n'est meme tente : faute d'un seul pixel
     opaque, la face n'a pas de couleur dominante dont deriver un visage.
     J'attendais ici quatre refus, par raisonnement et non par mesure. */
  ok(r2.peints === 0 && r2.refuses === 0,
     "une face entierement transparente : aucun visage, et rien de tente faute"
     + " de couleur de reference");

  /* Le garde pixel par pixel, lui, s'eprouve sur une face a MOITIE peinte :
     il y a de quoi calculer une dominante, et des positions de visage qui
     tombent dans le vide. */
  const moitie = { largeur: 64, hauteur: 64, pixels: Buffer.alloc(64 * 64 * 4) };
  const vueMoitie = io.vue(moitie);
  /* La face avant d'une tete 6x5 posee en uv(0,0) occupe (5,5,6,5). On ne
     peint que ses deux premieres lignes : les yeux tombent dedans, la bouche
     dans le transparent. */
  for (let y = 5; y < 7; y++) {
    for (let x = 5; x < 11; x++) vueMoitie.poser(x, y, [120, 80, 60, 255]);
  }
  const r3 = V.peindre(vueMoitie, surTransparent);
  ok(r3.peints === 2 && r3.refuses === 2,
     "une face a moitie peinte : " + r3.peints + " pixel(s) de visage pose(s), "
     + r3.refuses + " refuse(s) parce qu'ils tombaient sur du transparent");

  /* Et une face trop petite n'invente pas un visage sur deux pixels. */
  ok(V.positionsVisage({ x: 0, y: 0, w: 2, h: 2 }).yeux.length === 0,
     "une face de deux par deux ne recoit aucun visage");
}

/* ====================================================================== */
console.log("\n=== La chaine de production est ecrite quelque part ===");
{
  /* Les scripts Python de base ne connaissent pas les visages : relancer
     l'un d'eux efface le visage de son atlas. Qui l'ignore le decouvre en
     voyant une creature redevenue aveugle, sans savoir pourquoi. */
  const lisezMoi = fs.readFileSync(
    path.join(ROOT, "tools/pets-sources/LISEZ-MOI.txt"), "utf8");
  ok(/visages-compagnons/.test(lisezMoi),
     "LISEZ-MOI.txt nomme la passe de visages");
  ok(/efface/i.test(lisezMoi),
     "et dit que relancer un script Python efface le visage");

  const outil = fs.readFileSync(path.join(ROOT, "tools/visages-compagnons.js"), "utf8");
  ok(/paint_atlas\.py/.test(outil) && /idempotent/.test(outil),
     "l'outil dit sa place dans la chaine et son idempotence");

  /* L'outil n'a rien a faire dans le paquet livre au joueur. */
  const build = fs.readFileSync(path.join(ROOT, "tools/build-exe.js"), "utf8");
  const debut = build.indexOf("const IGNORE = [");
  const fin = build.indexOf("\n];", debut);
  const motifs = new Function("return " + build.slice(debut + "const IGNORE = ".length, fin + 2))();
  /* Les motifs sont ancres sur un slash initial — `/^\/tools($|\/)/`. Une
     premiere version leur passait « tools/… » sans ce slash : aucun ne
     correspondait, et le controle declarait les outils livres alors qu'ils
     sont exclus depuis toujours. Un faux negatif, sur une orthographe. */
  const exclu = (p) => motifs.some((re) => re.test(p));
  ok(exclu("/tools/visages-compagnons.js") && exclu("/tools/png-io.js"),
     "les deux outils restent hors de la livraison");
  ok(!exclu("/assets/cosmetics/pets/" + V.modeles()[0] + "_atlas.png"),
     "et les atlas repeints partent bien avec elle");
}

console.log(fails === 0
  ? "\nvisages-compagnons : tout est vert."
  : "\n" + fails + " echec(s)");
process.exit(fails ? 1 : 0);
