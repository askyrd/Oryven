"use strict";

/* Les quarante-huit modeles voxel des compagnons.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier garde
 * ------------------------------------------------------------------------
 *
 * Un compagnon etait une particule en jeu et une icone plate dans l'apercu.
 * Il a maintenant une geometrie reelle : seize styles x trois silhouettes,
 * chacun une liste de boites et un atlas 64x64.
 *
 * Tout ce qui peut mal tourner la-dedans est muet :
 *
 *   - un `uv` decale d'un pixel : le modele s'affiche, une face porte la
 *     texture de sa voisine ;
 *   - deux boites qui se partagent des pixels d'atlas : l'une des deux
 *     montre le dessin de l'autre ;
 *   - une zone qui depasse l'atlas : la face se texture avec du vide ;
 *   - un atlas peint ailleurs que la ou le patron le reclame : des faces
 *     transparentes, donc des trous dans la creature ;
 *   - un style sans modele : l'apercu retombe sur le plan plat et personne
 *     ne le sait, puisque le plan plat existe toujours.
 *
 * Aucun de ces cas ne leve, aucun ne se mesure, tous se voient a l'ecran.
 *
 * ------------------------------------------------------------------------
 * La convention, ecrite une fois, verifiee a trois endroits
 * ------------------------------------------------------------------------
 *
 * Le depliage « Box UV » de Minecraft est implemente trois fois dans ce
 * projet : `limbUV` dans le viewer (pour les skins, depuis toujours),
 * `zonesDepliage` dans core/ModelesCompagnons.js (pour valider), et
 * `uvrect` dans tools/pets-sources/export_voxel.py (pour exporter vers
 * Blender). Trois ecritures de la meme regle.
 *
 * Ce fichier en pose une QUATRIEME, litterale, recopiee de la
 * specification remise au fournisseur des modeles — et compare les autres a
 * celle-la. C'est deliberement une duplication : il faut un temoin
 * independant, sinon on verifie le code avec lui-meme.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const MC = require(ROOT + "/core/ModelesCompagnons");
const { buildCatalog } = require(ROOT + "/core/CosmeticCatalog");
const { lirePng } = require("./helpers/png");
const { extraireDuFichier } = require("./helpers/source-js");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* Un modele TEMOIN, deduit du catalogue plutot qu'ecrit en dur.
 *
 * Ces tests nommaient « pets.emerald.guardian ». Le jour ou les silhouettes
 * abstraites ont cede la place a quatorze animaux, cet identifiant a cesse
 * d'exister et trois blocs sont tombes sur un fichier absent — alors que
 * rien n'etait casse. Un test doit porter sur une propriete du catalogue,
 * pas sur le nom du jour. */
const MODELE_TEMOIN = MC.idModele("pets.emerald");
const VARIANTE_TEMOIN = MODELE_TEMOIN.split(".")[2];

/**
 * Le depliage, mot pour mot depuis PROMPT-RETOUR-1.md.
 *
 * Une boite (w, h, d) posee a (u, v) occupe 2(d+w) x (d+h) :
 *   dessus   (u+d,     v)      w x d
 *   dessous  (u+d+w,   v)      w x d
 *   droite   (u,       v+d)    d x h
 *   devant   (u+d,     v+d)    w x h
 *   gauche   (u+d+w,   v+d)    d x h
 *   derriere (u+2d+w,  v+d)    w x h
 */
const TEMOIN = (u, v, w, h, d) => ({
  dessus:   [u + d, v, w, d],
  dessous:  [u + d + w, v, w, d],
  droite:   [u, v + d, d, h],
  devant:   [u + d, v + d, w, h],
  gauche:   [u + d + w, v + d, d, h],
  derriere: [u + 2 * d + w, v + d, w, h],
});

/* Des boites volontairement dissymetriques : w = h = d laisserait passer
   n'importe quelle permutation des trois axes. */
const CAS = [[0, 0, 6, 5, 4], [3, 7, 8, 6, 5], [11, 2, 1, 3, 2], [20, 20, 2, 2, 1]];

console.log("\n=== La convention Box UV dit la meme chose partout ===");
{
  for (const [u, v, w, h, d] of CAS) {
    const t = TEMOIN(u, v, w, h, d);
    const vues = new Map(MC.zonesDepliage(u, v, w, h, d).map((z) => [z[0], z.slice(1)]));
    const ecarts = Object.keys(t).filter(
      (f) => JSON.stringify(vues.get(f)) !== JSON.stringify(t[f]));
    ok(ecarts.length === 0,
      "ModelesCompagnons.zonesDepliage(" + [u, v, w, h, d] + ")"
      + (ecarts.length ? " diverge sur : " + ecarts.join(", ") : " suit le temoin"));
  }

  /* Le viewer, lui, exprime la meme regle en coordonnees UV normalisees.
     On remonte donc ses u0/v0 en pixels pour les comparer au temoin. */
  const VUE = ROOT + "/renderer/character-viewer.js";
  const uvBox = extraireDuFichier(VUE, "uvBox");
  const limbUV = extraireDuFichier(VUE, "limbUV", { uvBox });

  for (const [u, v, w, h, d] of CAS) {
    const t = TEMOIN(u, v, w, h, d);
    const vu = limbUV(64, 64, u, v, w, h, d);
    const nom = { dessus: "top", dessous: "bottom", droite: "right",
                  devant: "front", gauche: "left", derriere: "back" };
    const ecarts = [];
    for (const [fr, en] of Object.entries(nom)) {
      const b = vu[en];
      const [x, y, zw, zh] = t[fr];
      /* v est inverse par uvBox : v0 = 1 - y/64. */
      const memeX = Math.abs(b.u0 * 64 - x) < 1e-9 && Math.abs(b.u1 * 64 - (x + zw)) < 1e-9;
      const memeY = Math.abs((1 - b.v0) * 64 - y) < 1e-9
                 && Math.abs((1 - b.v1) * 64 - (y + zh)) < 1e-9;
      if (!memeX || !memeY) ecarts.push(fr);
    }
    ok(ecarts.length === 0,
      "character-viewer.limbUV(" + [u, v, w, h, d] + ")"
      + (ecarts.length ? " diverge sur : " + ecarts.join(", ") : " suit le temoin"));
  }

  /* L'exporteur Blender est du Python : on ne l'execute pas, on verifie que
     sa formule est ecrite telle quelle. Une regex est un controle faible —
     elle teste une orthographe — mais l'absence totale de controle sur ce
     fichier serait pire : c'est lui qui fabriquera les .glb. */
  const exp = fs.readFileSync(ROOT + "/tools/pets-sources/export_voxel.py", "utf8");
  const attendus = [
    '"top":(u+d,v,w,d)', '"bottom":(u+d+w,v,w,d)', '"right":(u,v+d,d,h)',
    '"front":(u+d,v+d,w,h)', '"left":(u+d+w,v+d,d,h)', '"back":(u+2*d+w,v+d,w,h)',
  ];
  const compact = exp.replace(/[ \t]/g, "");
  const absents = attendus.filter((a) => !compact.includes(a.replace(/ /g, "")));
  ok(absents.length === 0,
    "export_voxel.py ecrit les six faces du temoin"
    + (absents.length ? " — manquent : " + absents.join(" ") : ""));
}

console.log("\n=== Les quarante-huit modeles tiennent leur contrat ===");
const modeles = MC.inventaire();
{
  ok(modeles.length === 48, modeles.length + " modeles sur le disque (attendu 48)");

  let refuses = 0, sansAtlas = 0;
  for (const id of modeles) {
    let m = null;
    try { m = JSON.parse(fs.readFileSync(MC.chemin(id), "utf8")); } catch (e) {
      ok(false, id + " : JSON illisible — " + e.message);
      refuses++;
      continue;
    }
    const motif = MC.motifDeRefus(m);
    if (motif) { ok(false, id + " : " + motif); refuses++; }
    if (m && m.id !== id) { ok(false, id + " : l'id interne dit « " + m.id + " »"); refuses++; }
    if (!fs.existsSync(MC.cheminAtlas(id))) { sansAtlas++; }
  }
  ok(refuses === 0, "aucun modele refuse par motifDeRefus");
  ok(sansAtlas === 0, sansAtlas + " modele(s) sans atlas");
}

console.log("\n=== Chaque atlas peint exactement le patron de son modele ===");
{
  /* Le controle fort : l'ensemble des pixels opaques du PNG doit etre
     EGAL a l'ensemble que le depliage reclame. Pas inclus, pas de meme
     cardinal — egal.

     Un pixel du patron laisse transparent, c'est un trou sur la creature.
     Un pixel peint hors du patron, c'est de la place perdue dans un atlas
     ou tout est deja a l'etroit — et le signe que le script et le JSON ne
     parlent plus du meme modele. */
  let trous = 0, debords = 0, ternes = 0;
  for (const id of modeles) {
    const m = JSON.parse(fs.readFileSync(MC.chemin(id), "utf8"));
    const exiges = new Set();
    for (const b of m.boites) {
      const [w, h, d] = b.taille;
      const [u, v] = b.uv;
      for (const [, x0, y0, zw, zh] of MC.zonesDepliage(u, v, w, h, d)) {
        for (let y = y0; y < y0 + zh; y++) {
          for (let x = x0; x < x0 + zw; x++) exiges.add(x + "," + y);
        }
      }
    }

    const png = lirePng(MC.cheminAtlas(id));
    if (png.largeur !== MC.ATLAS || png.hauteur !== MC.ATLAS) {
      ok(false, id + " : atlas " + png.largeur + "x" + png.hauteur);
      continue;
    }

    let manquants = 0, parasites = 0;
    const couleurs = new Set();
    for (let y = 0; y < png.hauteur; y++) {
      for (let x = 0; x < png.largeur; x++) {
        const opaque = png.alpha(x, y) > 0;
        const reclame = exiges.has(x + "," + y);
        if (reclame && !opaque) manquants++;
        if (!reclame && opaque) parasites++;
        if (opaque) couleurs.add(png.couleur(x, y).join(","));
      }
    }
    if (manquants) { ok(false, id + " : " + manquants + " pixel(s) du patron transparent(s)"); trous++; }
    if (parasites) { ok(false, id + " : " + parasites + " pixel(s) peint(s) hors du patron"); debords++; }
    /* Un aplat est valide et illisible : sans relief, la creature est une
       silhouette unie a la taille ou elle sera vue. */
    if (couleurs.size < 3) { ok(false, id + " : " + couleurs.size + " couleur(s)"); ternes++; }
  }
  ok(trous === 0, "aucun trou : tout le patron est peint");
  ok(debords === 0, "aucun pixel peint hors du patron");
  ok(ternes === 0, "chaque atlas porte au moins trois couleurs");
}

console.log("\n=== Chaque compagnon du catalogue a son modele ===");
{
  const articles = buildCatalog().filter((a) => a.category === "pets");
  ok(articles.length === 16, articles.length + " compagnons au catalogue");

  const orphelins = [];
  const silhouettes = new Map();
  for (const a of articles) {
    const id = MC.idModele(a.id);
    if (!id || !fs.existsSync(MC.chemin(id))) { orphelins.push(a.id); continue; }
    silhouettes.set(id.split(".")[2], (silhouettes.get(id.split(".")[2]) || 0) + 1);
    const r = MC.lire(a.id);
    if (!r.ok) orphelins.push(a.id + " (" + r.error + ")");
  }
  ok(orphelins.length === 0,
    orphelins.length ? "sans modele : " + orphelins.join(", ")
                     : "les seize articles resolvent vers un modele lisible");

  /* La VARIETE, et c'est tout l'objet de la refonte.
   *
   * Ce controle exigeait « les trois silhouettes sont utilisees » — un
   * plancher a trois, qui etait aussi le plafond : il n'en existait que
   * trois. Le proprietaire a juge le resultat contre les compagnons d'un
   * gros serveur et tranche : des animaux reconnaissables, pas des formes
   * recolorees. Quatorze especes ont remplace les trois silhouettes.
   *
   * On exige donc qu'au moins la moitie des styles montrent une espece
   * differente. Attribuer un renard aux seize serait revenu au defaut
   * d'avant sous un autre nom. */
  ok(silhouettes.size >= 8,
    silhouettes.size + " especes distinctes pour seize styles : "
    + [...silhouettes.entries()].sort((a, b) => b[1] - a[1])
        .map(([s, n]) => s + " x" + n).join(", "));
  const plusFrequente = Math.max(...silhouettes.values());
  ok(plusFrequente <= 4,
    "et aucune n'ecrase les autres : la plus employee sert " + plusFrequente + " styles");

  /* Chaque espece nommee dans la table existe vraiment comme modele. Une
     faute de frappe y serait invisible : `lire()` ne trouverait pas le
     fichier et rendrait un refus propre, que l'apercu traiterait comme
     « pas de modele pour cet article ». */
  const especesConnues = new Set(MC.SILHOUETTES);
  const inventees = [...new Set(Object.values(MC.SILHOUETTE_PAR_STYLE))]
    .filter((e) => !especesConnues.has(e));
  ok(inventees.length === 0,
    inventees.length ? "especes nommees et inconnues : " + inventees.join(", ")
                     : "les " + especesConnues.size + " especes declarees sont toutes reelles");

  /* L'autre sens du canal : un modele sur le disque qui ne correspond a
     aucun style du catalogue est un fichier mort. On l'accepte pour les
     especes de reserve — celles qu'aucun style ne met en avant — mais pas
     pour un STYLE inconnu, qui serait une faute de frappe invisible. */
  const stylesCatalogue = new Set(articles.map((a) => a.id.split(".")[1]));
  const inconnus = modeles.filter((id) => !stylesCatalogue.has(id.split(".")[1]));
  ok(inconnus.length === 0,
    inconnus.length ? "modeles sans style au catalogue : " + inconnus.join(", ")
                    : "aucun modele ne vise un style inexistant");

  /* Et la table de silhouettes ne doit pas nommer un style disparu. */
  const nommesEnTrop = Object.keys(MC.SILHOUETTE_PAR_STYLE)
    .filter((s) => !stylesCatalogue.has(s));
  ok(nommesEnTrop.length === 0,
    nommesEnTrop.length ? "SILHOUETTE_PAR_STYLE nomme : " + nommesEnTrop.join(", ")
                        : "SILHOUETTE_PAR_STYLE ne nomme que des styles existants");
  ok(Object.keys(MC.SILHOUETTE_PAR_STYLE).length === stylesCatalogue.size,
    "SILHOUETTE_PAR_STYLE couvre les " + stylesCatalogue.size + " styles");
}

console.log("\n=== Trois silhouettes distinctes, seize palettes distinctes ===");
{
  /* « Trois variantes » et « seize styles » doivent etre des faits, pas des
     mots : trois geometries vraiment differentes, et seize palettes
     vraiment differentes. Sans ce controle, quarante-huit copies du meme
     chat vert passeraient tous les autres tests de ce fichier. */
  const formes = new Map();
  for (const id of modeles) {
    const m = JSON.parse(fs.readFileSync(MC.chemin(id), "utf8"));
    const empreinte = JSON.stringify(m.boites.map((b) => [b.origine, b.taille, b.uv]));
    const silhouette = id.split(".")[2];
    if (!formes.has(silhouette)) formes.set(silhouette, new Set());
    formes.get(silhouette).add(empreinte);
  }
  ok(formes.size === MC.SILHOUETTES.length,
    formes.size + " silhouettes livrees (attendu " + MC.SILHOUETTES.length + ")");
  const multiples = [...formes.entries()].filter(([, s]) => s.size !== 1).map(([n]) => n);
  ok(multiples.length === 0,
    multiples.length ? "geometrie flottante pour : " + multiples.join(", ")
                     : "une silhouette a la meme geometrie dans tous les styles");
  const distinctes = new Set([...formes.values()].map((s) => [...s][0]));
  ok(distinctes.size === formes.size, "les silhouettes sont geometriquement distinctes");

  /* Les palettes se lisent dans les atlas, pas dans les scripts : c'est
     l'image livree qui compte. */
  const palettes = new Map();
  for (const id of modeles) {
    const png = lirePng(MC.cheminAtlas(id));
    const vues = new Set();
    for (let y = 0; y < png.hauteur; y++) {
      for (let x = 0; x < png.largeur; x++) {
        if (png.alpha(x, y) > 0) vues.add(png.couleur(x, y).join(","));
      }
    }
    palettes.set(id, [...vues].sort().join("|"));
  }
  const parStyle = new Map();
  for (const [id, p] of palettes) parStyle.set(id.split(".")[1], p);
  ok(new Set(parStyle.values()).size === parStyle.size,
    new Set(parStyle.values()).size + " palettes distinctes pour " + parStyle.size + " styles");
}

console.log("\n=== lire() refuse proprement, sans faire tomber l'apercu ===");
{
  ok(MC.lire("wings.emerald").ok === false, "un article qui n'est pas un compagnon est refuse");
  ok(MC.lire("pets.inexistant").ok === false, "un style inconnu est refuse");
  ok(MC.lire("pets").ok === false, "un identifiant tronque est refuse");
  ok(MC.lire(MODELE_TEMOIN).ok === false,
    "un id de MODELE n'est pas un id d'ARTICLE : refuse");
  ok(MC.lire(null).ok === false, "null est refuse");
  ok(MC.lire("pets../../../../etc/passwd").ok === false,
    "un identifiant qui remonte l'arborescence est refuse");

  /* Le refus doit porter un motif. Un `{ ok: false }` muet laisse le
     renderer retomber sur le plan plat sans que rien n'explique pourquoi —
     et c'est le genre de panne qu'on cherche trois heures. */
  const r = MC.lire("pets.inexistant");
  ok(typeof r.error === "string" && r.error.length > 0, "le refus dit pourquoi : " + r.error);

  /* Un modele present mais casse doit etre refuse, pas servi. On passe un
     faux `fs` plutot que d'ecrire un fichier : le test ne doit pas pouvoir
     salir assets/. */
  const faux = (contenu) => ({
    readFileSync: () => contenu,
    existsSync: () => true,
  });
  ok(MC.lire("pets.emerald", faux("{ pas du json")).ok === false, "un JSON mal forme est refuse");
  ok(MC.lire("pets.emerald", faux('{"id":"x","atlas":{"largeur":64,"hauteur":64},"boites":[]}')).ok === false,
    "un modele sans boite est refuse");

  const troisBoitesSuperposees = JSON.stringify({
    id: "x", atlas: { largeur: 64, hauteur: 64 },
    boites: [
      { nom: "a", origine: [0, 0, 0], taille: [6, 5, 4], uv: [0, 0] },
      { nom: "b", origine: [0, 0, 0], taille: [6, 5, 4], uv: [0, 0] },
    ],
  });
  ok(MC.lire("pets.emerald", faux(troisBoitesSuperposees)).ok === false,
    "deux boites sur les memes pixels d'atlas sont refusees");

  const horsAtlas = JSON.stringify({
    id: "x", atlas: { largeur: 64, hauteur: 64 },
    boites: [{ nom: "a", origine: [0, 0, 0], taille: [6, 5, 4], uv: [60, 60] }],
  });
  ok(MC.lire("pets.emerald", faux(horsAtlas)).ok === false,
    "une boite qui depasse l'atlas est refusee");

  const tropDeBoites = JSON.stringify({
    id: "x", atlas: { largeur: 64, hauteur: 64 },
    boites: Array.from({ length: MC.BOITES_MAX + 1 }, (_, i) => (
      { nom: "b" + i, origine: [0, 0, 0], taille: [1, 1, 1], uv: [i * 4, 0] })),
  });
  ok(MC.lire("pets.emerald", faux(tropDeBoites)).ok === false,
    "au-dela de " + MC.BOITES_MAX + " boites, le modele est refuse");

  /* Et le cas inverse : un modele valide doit passer, sinon les refus
     ci-dessus ne prouvent rien. */
  const bon = MC.lire("pets.emerald");
  ok(bon.ok === true, "pets.emerald est accepte : " + (bon.error || bon.id));
  ok(bon.ok && bon.atlas.startsWith("../assets/"),
    "l'atlas est un chemin relatif au renderer, pas un chemin disque : " + bon.atlas);
  ok(bon.ok && !path.isAbsolute(bon.atlas), "l'atlas n'est pas un chemin absolu");
}

console.log("\n=== La chaine est reliee des deux cotes ===");
{
  /* Le defaut habituel de ce depot : une moitie ecrite, l'autre pas, et un
     echec silencieux au milieu. On parcourt donc la chaine entiere. */
  const main = fs.readFileSync(ROOT + "/main.js", "utf8");
  const pre = fs.readFileSync(ROOT + "/preload.js", "utf8");
  const app = fs.readFileSync(ROOT + "/renderer/app.js", "utf8");
  const pont = fs.readFileSync(ROOT + "/renderer/locker-bridge.js", "utf8");
  const vue = fs.readFileSync(ROOT + "/renderer/character-viewer.js", "utf8");

  ok(main.includes('ipcMain.handle("pet-model"'), "main.js repond a pet-model");
  ok(main.includes("ModelesCompagnons"), "main.js charge ModelesCompagnons");
  ok(pre.includes('invoke("pet-model"') && /petModel/.test(pre),
    "preload expose petModel sur ce canal");
  ok(/lockerShowCosmetic\([\s\S]{0,80}?it\.slot,\s*it\.id\)/.test(app),
    "app.js transmet l'identifiant de l'article a l'apercu");
  ok(/function lockerShowCosmetic\(iconSvg, slot, id\)/.test(pont),
    "le pont accepte ce troisieme argument");
  ok(pont.includes("petModel") && pont.includes("attacherCompagnon"),
    "le pont demande le modele et le passe au viewer");
  ok(/export function attacherCompagnon/.test(vue), "le viewer expose attacherCompagnon");
  ok(vue.includes("character.compagnon = groupe"),
    "le viewer retient le compagnon pour l'animer");
  ok(/if \(this\.compagnon\)/.test(vue), "idle() anime le compagnon");
  ok(pont.includes("viewer.character.compagnon = null"),
    "le pont oublie le compagnon au retrait — sinon l'animation pousse un objet retire");

  /* L'apercu ne doit pas dependre des icones pour afficher une creature :
     le bloc du compagnon vient AVANT le garde sur iconSvg. */
  const iModele = pont.indexOf('slot === "pet"');
  const iGarde = pont.indexOf("if (!iconSvg) return;");
  ok(iModele > 0 && iGarde > 0 && iModele < iGarde,
    "le modele est tente avant le garde sur l'icone");

  /* Le viewer ne reecrit pas le depliage : il appelle celui des skins. */
  const bloc = vue.slice(vue.indexOf("export function attacherCompagnon"));
  ok(bloc.includes("applyBoxUV(geo, limbUV("),
    "attacherCompagnon reutilise limbUV plutot que d'ecrire un second depliage");
}

console.log("\n=== attacherCompagnon construit vraiment la creature ===");
{
  /* Relire le source ne dit pas si le modele est bien assemble. On
     construit donc un compagnon pour de vrai, avec three.js, et on mesure.

     Les deux fautes visees sont silencieuses et classiques : oublier que
     `origine` est un COIN alors que BoxGeometry est centree — chaque partie
     se decale de sa propre moitie, la creature se disloque — et permuter des
     faces, qui donne un museau sur la nuque. */
  global.self = global;
  const THREE = require(ROOT + "/node_modules/three/build/three.cjs");

  const VUE = ROOT + "/renderer/character-viewer.js";
  const src = fs.readFileSync(VUE, "utf8");
  const extraire = (nom, deps) => extraireDuFichier(VUE, nom, deps);
  const uvBox = extraire("uvBox");
  const limbUV = extraire("limbUV", { uvBox });
  const applyBoxUV = extraire("applyBoxUV");

  /* Les constantes viennent du fichier, pas d'une copie : c'est la valeur
     livree qu'on veut mesurer. */
  const constante = (nom) => {
    const m = new RegExp("const " + nom + " = ([^;]+);").exec(src);
    if (!m) throw new Error("constante introuvable : " + nom);
    return new Function("return (" + m[1] + ");")();
  };
  const U = constante("U");
  const BLOC = constante("BLOC");
  const EMISSIONS_PAR_SECONDE = constante("EMISSIONS_PAR_SECONDE");
  const COMPAGNON_ECHELLE = constante("COMPAGNON_ECHELLE");

  const attacherCompagnon = extraire("attacherCompagnon", {
    THREE, U, limbUV, applyBoxUV, BLOC, EMISSIONS_PAR_SECONDE, COMPAGNON_ECHELLE,
  });

  const PIEDS = -0.75;
  const ajoutes = [];
  const perso = {
    legR: { group: { position: { y: PIEDS } } },
    root: { add: (o) => ajoutes.push(o) },
  };

  const m = JSON.parse(fs.readFileSync(MC.chemin(MODELE_TEMOIN), "utf8"));
  const groupe = attacherCompagnon(perso, m, new THREE.Texture());

  ok(groupe.children.length === m.boites.length,
    groupe.children.length + " paves construits pour " + m.boites.length + " boites");
  ok(ajoutes.length === 1 && ajoutes[0] === groupe, "le groupe est accroche au personnage");
  ok(perso.compagnon === groupe, "le personnage le retient pour l'animer");
  ok(Math.abs(groupe.scale.x - COMPAGNON_ECHELLE) < 1e-9, "l'echelle est appliquee");

  /* Un seul materiau partage : dix en creerait dix pour la meme image. */
  const materiaux = new Set(groupe.children.map((c) => c.material));
  ok(materiaux.size === 1, materiaux.size + " materiau pour " + groupe.children.length + " paves");
  ok([...materiaux][0].transparent === false,
    "le materiau n'est pas transparent — l'atlas est opaque, et le tri couterait");

  let decales = 0, mauvaisesTailles = 0;
  m.boites.forEach((b, i) => {
    const mesh = groupe.children[i];
    const [w, h, d] = b.taille;
    const [ox, oy, oz] = b.origine;
    const attendu = [(ox + w / 2) * U, (oy + h / 2) * U, (oz + d / 2) * U];
    const vu = [mesh.position.x, mesh.position.y, mesh.position.z];
    if (attendu.some((v, k) => Math.abs(v - vu[k]) > 1e-9)) decales++;
    const p = mesh.geometry.parameters;
    if (Math.abs(p.width - w * U) > 1e-9 || Math.abs(p.height - h * U) > 1e-9
        || Math.abs(p.depth - d * U) > 1e-9) mauvaisesTailles++;
  });
  ok(decales === 0, decales + " pave(s) mal centre(s) — `origine` est un coin");
  ok(mauvaisesTailles === 0, mauvaisesTailles + " pave(s) a la mauvaise taille");

  /* Les UV du premier pave, face par face, contre le temoin.
   *
   * BoxGeometry range ses faces dans l'ordre +x, -x, +y, -y, +z, -z — soit
   * gauche, droite, dessus, dessous, devant, derriere : la face +z est le
   * devant, donc la droite du modele est du cote -x (c'est aussi l'ordre
   * du jeu, qui donne a +x la region u+d+w). Ce test attendait « droite »
   * sur +x et figeait l'inversion des flancs. Une permutation ici est
   * parfaitement silencieuse : le modele garde sa forme. */
  {
    const b = m.boites[0];
    const [w, h, d] = b.taille;
    const [u, v] = b.uv;
    const t = TEMOIN(u, v, w, h, d);
    const ordre = ["gauche", "droite", "dessus", "dessous", "devant", "derriere"];
    const attr = groupe.children[0].geometry.attributes.uv;
    const faux = [];
    ordre.forEach((face, idx) => {
      const [x, y, zw, zh] = t[face];
      const i = idx * 4;
      const attendu = [
        [x / 64, 1 - y / 64],
        [(x + zw) / 64, 1 - y / 64],
        [x / 64, 1 - (y + zh) / 64],
        [(x + zw) / 64, 1 - (y + zh) / 64],
      ];
      for (let k = 0; k < 4; k++) {
        if (Math.abs(attr.getX(i + k) - attendu[k][0]) > 1e-9
         || Math.abs(attr.getY(i + k) - attendu[k][1]) > 1e-9) {
          if (!faux.includes(face)) faux.push(face);
        }
      }
    });
    ok(faux.length === 0,
      faux.length ? "faces mal depliees sur « " + b.nom + " » : " + faux.join(", ")
                  : "les six faces de « " + b.nom + " » lisent la bonne zone d'atlas");
  }

  /* L'orbite, convertie en unites de scene. `vitesse` est un increment par
     EMISSION, pas par seconde : la prendre telle quelle donnait un tour en
     quarante secondes, soit une creature immobile a l'oeil. */
  const o = groupe.userData.orbite;
  const a = m.animation;
  ok(Math.abs(o.rayon - a.rayon * BLOC) < 1e-9, "rayon converti en unites de scene");
  ok(Math.abs(o.vitesse - a.vitesse * EMISSIONS_PAR_SECONDE) < 1e-9,
    "vitesse convertie en radians par seconde : " + o.vitesse.toFixed(3));
  ok(o.vitesse > 1, "un tour en moins de sept secondes, pas en quarante");
  ok(Math.abs(o.hauteur - (PIEDS - 6 * U + 1.25 * BLOC)) < 1e-9,
    "hauteur mesuree depuis les pieds, comme en jeu");

  /* Un modele sans bloc d'animation ne doit pas donner NaN : une position
     NaN fait disparaitre l'objet sans message. */
  const sansAnim = JSON.parse(JSON.stringify(m));
  delete sansAnim.animation;
  const g2 = attacherCompagnon(perso, sansAnim, new THREE.Texture());
  const o2 = g2.userData.orbite;
  ok([o2.rayon, o2.vitesse, o2.oscillation, o2.hauteur].every(Number.isFinite),
    "sans bloc animation, l'orbite reste finie — pas de NaN qui efface l'objet");
}

console.log("\n=== L'apercu et le jeu tournent de la meme facon ===");
{
  /* Les valeurs d'orbite ne sont pas decoratives : elles existent DEJA dans
     le mod (CosmeticParticlesMod.emitPet). Si les deux divergent, le joueur
     voit en boutique une orbite qu'il n'aura pas en jeu — et personne ne
     compare jamais ces deux endroits.

     C'est le seul controle de ce fichier qui franchisse la frontiere
     launcher / mod, et c'est celui qui restera utile le jour ou le mod
     rendra les modeles. */
  const java = fs.readFileSync(
    ROOT + "/mods-source-1.21/src/main/java/fr/evergreen/mods/mods/CosmeticParticlesMod.java",
    "utf8");
  const emit = java.slice(java.indexOf("private void emitPet"));
  const corps = emit.slice(0, emit.indexOf("\n    }"));

  const petEvery = Number(/PET_EVERY = (\d+)/.exec(java)[1]);
  const pas = Number(/\* ([\d.]+);/.exec(corps)[1]);          // increment d'angle
  const nombres = [...corps.matchAll(/([\d]+\.[\d]+)/g)].map((x) => Number(x[1]));

  const m = JSON.parse(fs.readFileSync(MC.chemin(MODELE_TEMOIN), "utf8"));
  ok(pas === m.animation.vitesse,
    "le mod avance de " + pas + " par emission, le modele annonce " + m.animation.vitesse);
  ok(nombres.includes(m.animation.rayon),
    "le rayon du mod (" + m.animation.rayon + ") est celui du modele");
  ok(nombres.includes(m.animation.oscillation),
    "l'oscillation du mod (" + m.animation.oscillation + ") est celle du modele");
  ok(petEvery === 2 && 20 / petEvery === 10,
    "le mod emet " + (20 / petEvery) + " fois par seconde, comme EMISSIONS_PAR_SECONDE");

  /* Et tous les modeles doivent annoncer la meme orbite : le mod n'en a
     qu'une, et il l'applique a tous les compagnons. */
  const orbites = new Set(modeles.map((id) => {
    const a = JSON.parse(fs.readFileSync(MC.chemin(id), "utf8")).animation;
    return [a.type, a.rayon, a.vitesse, a.oscillation].join("/");
  }));
  ok(orbites.size === 1,
    orbites.size + " orbite(s) distincte(s) sur 48 modeles — le mod n'en applique qu'une");
}

console.log("\n=== Les modeles partent dans la livraison ===");
{
  /* assets/ est copie en entier par tools/build-exe.js, et c'est pour cela
     que ce controle a l'air inutile. Il ne l'est pas : les SOURCES, elles,
     sont sous tools/, qui est exclu. Si quelqu'un deplaçait les atlas a cote
     de leurs scripts, la livraison partirait sans eux et l'apercu
     retomberait sur le plan plat chez le joueur — vert chez nous. */
  /* On eprouve les MOTIFS, pas leur orthographe : la liste est extraite du
     fichier reel et appliquee a de vrais chemins. Un premier jet de ce
     controle cherchait la chaine « assets » dans le texte de la liste — il
     la trouvait dans un COMMENTAIRE, et rougissait sur une livraison
     correcte. C'est la faute que ce depot corrige en boucle : tester une
     orthographe au lieu d'une propriete. */
  const build = fs.readFileSync(ROOT + "/tools/build-exe.js", "utf8");
  const debut = build.indexOf("const IGNORE = [");
  const fin = build.indexOf("\n];", debut);
  ok(debut > 0 && fin > debut, "la liste IGNORE de build-exe.js est localisable");
  const IGNORE = new Function("return " + build.slice(debut + "const IGNORE = ".length, fin + 2))();
  ok(Array.isArray(IGNORE) && IGNORE.length > 0, IGNORE.length + " motifs d'exclusion lus");

  const exclu = (p) => IGNORE.some((re) => re.test(p));
  ok(!exclu("/assets/cosmetics/pets/" + MODELE_TEMOIN + ".json"),
    "un modele de compagnon part dans la livraison");
  ok(!exclu("/assets/cosmetics/pets/" + MODELE_TEMOIN + "_atlas.png"),
    "son atlas part aussi");
  ok(exclu("/tools/pets-sources/emerald/" + VARIANTE_TEMOIN + "/base_atlas.png"),
    "les scripts de peinture restent au depot");
  ok(MC.DOSSIER.includes(path.join("assets", "cosmetics", "pets")),
    "les modeles vivent sous assets/, donc dans la livraison");

  const dansAssets = fs.readdirSync(ROOT + "/assets/cosmetics/pets");
  ok(dansAssets.filter((f) => f.endsWith(".json")).length === 48
    && dansAssets.filter((f) => f.endsWith("_atlas.png")).length === 48,
    "48 modeles et 48 atlas sous assets/cosmetics/pets");
  ok(!dansAssets.some((f) => f.endsWith(".py")),
    "aucun script Python sous assets/ — ils vivent sous tools/");
}

console.log("\n=== Ce qui n'est PAS fait, et doit rester visible ===");
{
  /* L'apercu montre une creature ; le jeu, lui, montre toujours une
     particule. Cette asymetrie est reelle et temporaire, et elle doit etre
     ECRITE : sans cela, on la redecouvre en jeu dans six mois.

     Ce controle tombera le jour ou le mod rendra les modeles — et c'est
     exactement a ce moment-la qu'il faudra retirer l'avertissement. */
  const mod = fs.readFileSync(
    ROOT + "/mods-source-1.21/src/main/java/fr/evergreen/mods/mods/CosmeticParticlesMod.java",
    "utf8");
  ok(/emitPet/.test(mod), "le mod en est toujours a la particule (emitPet)");

  const note = fs.readFileSync(ROOT + "/core/ModelesCompagnons.js", "utf8");
  ok(/LE JEU, NON/.test(note),
    "ModelesCompagnons.js dit noir sur blanc que le jeu n'affiche pas encore ces modeles");

  /* Cette place-ci portait une limite de plus : « les atlas sont ombres, pas
     dessines — sans yeux ni museau ». Elle etait vraie, et elle a cesse de
     l'etre : `tools/visages-compagnons.js` peint desormais yeux, bouche et
     rehaut de gemme sur les quarante-huit.
   *
   * Le controle d'alors cherchait la phrase « sans yeux ni museau » dans
     AUDIT.md. Il serait encore VERT aujourd'hui — le journal garde ce
     constat a sa date, et c'est normal : on ne reecrit pas un journal. Il
     garderait donc une affirmation devenue fausse, exactement ce que ce
     fichier reproche ailleurs au code.
   *
   * On verifie a la place que le garde des visages existe ET qu'il tourne
     dans la suite : une limite levee doit laisser derriere elle un test, pas
     un commentaire. */
  const paquet = JSON.parse(fs.readFileSync(ROOT + "/package.json", "utf8"));
  ok(fs.existsSync(ROOT + "/tests/visages-compagnons.test.js"),
    "le garde des visages existe");
  ok(/visages-compagnons\.test\.js/.test(paquet.scripts["test:base"]),
    "et il tourne dans npm run test:base");
}

console.log(fails === 0
  ? "\nmodeles-compagnons : tout est vert.\n"
  : "\nmodeles-compagnons : " + fails + " echec(s).\n");
process.exit(fails === 0 ? 0 : 1);
