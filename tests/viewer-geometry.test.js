const path = require("path");
const ROOT = path.resolve(__dirname, "..");
/* Verification geometrique du moteur de rendu de personnage.
   Ne fait pas de rendu pixel (WebGL indisponible dans ce conteneur) mais
   construit reellement la geometrie three.js et verifie chaque coordonnee
   UV et chaque position contre le format de skin documente. C'est plus
   rigoureux qu'une inspection visuelle : une erreur d'un seul pixel UV,
   invisible a l'oeil sur un rendu 3D, echoue ici immediatement. */

global.self = global;
const THREE = require(ROOT + "/node_modules/three/build/three.cjs");

// character-viewer.js est un module ES ; on en reimplemente les fonctions
// pures ici a l'identique pour les tester sans bundler. Toute divergence
// avec le fichier reel doit etre reportee manuellement — limite acceptee
// et documentee dans le rapport final.
const fs = require("fs");
const src = fs.readFileSync(ROOT + "/renderer/character-viewer.js", "utf8");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* ------------------------------------------------------------------ */
/* On extrait et evalue les fonctions pures du fichier reel, pour tester
   exactement leur code plutot qu'une copie. */
/**
 * Extrait une fonction du fichier source reel et l'evalue, en lui
 * fournissant les autres fonctions du meme fichier dont elle depend.
 *
 * On teste ainsi le code exact de character-viewer.js — pas une copie
 * susceptible de diverger — sans avoir besoin d'un bundler ES modules pour
 * un script Node classique.
 */
function extractFunction(name, deps = {}) {
  const re = new RegExp("function " + name + "\\([^)]*\\)\\s*\\{");
  const m = src.match(re);
  if (!m) throw new Error("fonction introuvable : " + name);

  let i = m.index + m[0].length, depth = 1;
  const start = i;
  while (depth > 0) {
    if (src[i] === "{") depth++;
    if (src[i] === "}") depth--;
    i++;
  }
  const body = src.slice(start, i - 1);
  const params = m[0].slice(m[0].indexOf("(") + 1, m[0].indexOf(")"));

  const depNames = Object.keys(deps);
  const factory = new Function(...depNames, "return function(" + params + ") {" + body + "};");
  return factory(...depNames.map((k) => deps[k]));
}

const uvBox = extractFunction("uvBox");
const limbUV = extractFunction("limbUV", { uvBox });

console.log("\n=== uvBox : conversion pixel -> UV ===");
{
  const b = uvBox(64, 64, 8, 8, 8, 8);
  ok(Math.abs(b.u0 - 0.125) < 1e-9, "u0 = 8/64 = 0.125 : " + b.u0);
  ok(Math.abs(b.u1 - 0.25) < 1e-9, "u1 = 16/64 = 0.25 : " + b.u1);
  // v est inverse : y=8 (proche du haut) doit donner un v proche de 1.
  ok(b.v0 > b.v1, "v0 > v1 apres inversion (origine texture en haut)");
  ok(Math.abs(b.v0 - (1 - 8/64)) < 1e-9, "v0 = 1 - 8/64 : " + b.v0);
}

console.log("\n=== limbUV : patron du format 64x64 ===");
{
  // Tete : origine (0,0), 8x8x8. Le patron place droite/avant/gauche/arriere
  // cote a cote sur la bande basse, dessus/dessous sur la bande haute.
  const head = limbUV(64, 64, 0, 0, 8, 8, 8);

  // Face "front" attendue en x=8 (apres la profondeur de 8), y=8, taille 8x8.
  const expectedFront = uvBox(64, 64, 8, 8, 8, 8);
  ok(head.front.u0 === expectedFront.u0 && head.front.u1 === expectedFront.u1,
     "face avant de la tete alignee sur (8,8,8x8) : u0=" + head.front.u0);

  // Face "top" attendue en x=8, y=0, taille 8x8 (largeur), profondeur=8.
  const expectedTop = uvBox(64, 64, 8, 0, 8, 8);
  ok(head.top.u0 === expectedTop.u0 && head.top.v0 === expectedTop.v0,
     "face dessus alignee sur (8,0,8x8)");

  // Les quatre faces laterales ne doivent jamais se chevaucher entre elles :
  // chacune occupe une plage de u distincte a y egal.
  const lateralFaces = [head.right, head.front, head.left, head.back];
  const ranges = lateralFaces.map(f => [Math.min(f.u0,f.u1), Math.max(f.u0,f.u1)]);
  let overlap = false;
  for (let i = 0; i < ranges.length; i++) {
    for (let j = i+1; j < ranges.length; j++) {
      const [a0,a1] = ranges[i], [b0,b1] = ranges[j];
      if (a0 < b1 - 1e-9 && b0 < a1 - 1e-9) overlap = true;
    }
  }
  ok(!overlap, "les 4 faces laterales de la tete ne se chevauchent pas en U");
}

console.log("\n=== Torse : verification contre le format documente ===");
{
  // Torse : base en (16,16), 8x12x4. Face avant attendue en x=16+4=20, y=16+4=20.
  const torso = limbUV(64, 64, 16, 16, 8, 12, 4);
  const expectedFront = uvBox(64, 64, 20, 20, 8, 12);
  ok(torso.front.u0 === expectedFront.u0 && torso.front.v0 === expectedFront.v0,
     "face avant du torse en (20,20,8x12), coherent avec check-mods equivalent visuel");
}

console.log("\n=== Bras droit : chevauchement avec le torse ? ===");
{
  // Le bras droit (base en 40,16) et le torse (base en 16,16) ne doivent
  // jamais lire la meme region de la feuille de texture, sinon l'un affiche
  // la texture de l'autre.
  const torso = limbUV(64, 64, 16, 16, 8, 12, 4);
  const armR = limbUV(64, 64, 40, 16, 4, 12, 4);

  const allTorso = Object.values(torso).map(f => [Math.min(f.u0,f.u1), Math.max(f.u0,f.u1), Math.min(f.v0,f.v1), Math.max(f.v0,f.v1)]);
  const allArm = Object.values(armR).map(f => [Math.min(f.u0,f.u1), Math.max(f.u0,f.u1), Math.min(f.v0,f.v1), Math.max(f.v0,f.v1)]);

  let clash = false;
  for (const [au0,au1,av0,av1] of allTorso) {
    for (const [bu0,bu1,bv0,bv1] of allArm) {
      const xOverlap = au0 < bu1 - 1e-9 && bu0 < au1 - 1e-9;
      const yOverlap = av0 < bv1 - 1e-9 && bv0 < av1 - 1e-9;
      if (xOverlap && yOverlap) clash = true;
    }
  }
  ok(!clash, "aucune region partagee entre torse et bras droit");
}

console.log("\n=== BoxGeometry + applyBoxUV : la geometrie reelle recoit les bonnes UV ===");
{
  // On instancie THREE pour de vrai et on applique applyBoxUV extraite du
  // fichier source, pour verifier l'ordre des faces de BoxGeometry.
  const applyBoxUV = extractFunction("applyBoxUV");

  const geo = new THREE.BoxGeometry(1, 1, 1);
  const uv = limbUV(64, 64, 16, 16, 8, 12, 4); // torse
  applyBoxUV(geo, uv);

  const attr = geo.attributes.uv;
  ok(attr.count === 24, "24 sommets UV (6 faces x 4 sommets) : " + attr.count);

  // BoxGeometry ordonne ses faces +x,-x,+y,-y,+z,-z. On verifie que la face
  // +x (indices 0-3) porte bien les UV de "right", pas ceux d'une autre face.
  const faceRightU = [attr.getX(0), attr.getX(1), attr.getX(2), attr.getX(3)];
  const expectedU = [uv.right.u0, uv.right.u1, uv.right.u0, uv.right.u1];
  const matches = faceRightU.every((v,i) => Math.abs(v - expectedU[i]) < 1e-6);
  ok(matches, "face +x de BoxGeometry porte les UV 'right' (pas une autre face)");
}

console.log("\n=== La cape est une cape, pas une decalcomanie ===");
{
  /* Elle etait un PlaneGeometry de 10x10 pose a z = -3U : un carre plat, a
     un pixel derriere le dos, parfaitement vertical. Vu de derriere on ne
     voyait pas un vetement mais un motif imprime sur le torse ; vu de
     profil, rien du tout — un plan n'a pas d'epaisseur.

     On construit ici la VRAIE geometrie et on mesure. Un test qui cherche
     « BoxGeometry » dans la source dirait « present » a une boite de la
     mauvaise taille, posee au mauvais endroit. */
  const U = 1 / 16;
  const CAPE_L = 10, CAPE_H = 16, CAPE_E = 1;
  const CAPE_REPOS = Number(/const CAPE_REPOS = ([\d.]+)/.exec(src)[1]);

  const attacherCape = extractFunction("attacherCape",
    { THREE, U, CAPE_L, CAPE_H, CAPE_E, CAPE_REPOS });

  /* Torse du modele reel : 12 de haut, centre a legH + 6U = 18U. */
  const personnage = {
    torso: { group: { position: { y: 18 * U } } },
    root: { add(o) { this.ajoute = o; }, ajoute: null },
  };

  const pivot = attacherCape(personnage, null);

  ok(personnage.root.ajoute === pivot, "la cape est bien ajoutee au personnage");
  ok(personnage.cape === pivot,
     "le personnage la retient — sans quoi idle() ne pourrait pas l'animer");

  /* Le point d'attache. Une cape pend des EPAULES ; un pivot au centre du
     tissu ecarterait le haut du dos en meme temps qu'il rapproche le bas. */
  ok(Math.abs(pivot.position.y - 24 * U) < 1e-9,
     "le pivot est a la nuque (haut du torse), pas au milieu du dos : "
     + (pivot.position.y / U).toFixed(2) + "U");

  /* Derriere la face arriere du torse (-2U) ET derriere son overlay
     (-2.5U) : sinon la cape et la veste se disputent la profondeur et
     clignotent selon l'angle. */
  ok(pivot.position.z < -2.5 * U,
     "posee derriere l'overlay du torse, pas dedans : "
     + (pivot.position.z / U).toFixed(2) + "U");

  ok(pivot.rotation.x > 0.05,
     "inclinee vers l'arriere au repos, pas plaquee a la verticale : "
     + pivot.rotation.x.toFixed(3) + " rad");

  const mesh = pivot.children[0];
  ok(!!mesh && mesh.isMesh, "le pivot porte un maillage");

  /* Les dimensions du jeu : 10 large, 16 haut, 1 d'epaisseur. Le carre de
     10x10 d'avant etait a la fois trop court et sans epaisseur. */
  mesh.geometry.computeBoundingBox();
  const bb = mesh.geometry.boundingBox;
  const dims = [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z]
    .map((v) => Math.round(v / U));
  ok(dims[0] === 10 && dims[1] === 16 && dims[2] === 1,
     "dimensions Minecraft : " + dims.join("x") + " pixels de skin");

  ok(dims[2] >= 1, "elle a une epaisseur — de profil, un plan disparaissait");

  /* Le maillage pend SOUS le pivot, de la moitie de sa hauteur : c'est ce
     decalage qui fait tourner la cape autour des epaules. */
  ok(Math.abs(mesh.position.y + 8 * U) < 1e-9,
     "le tissu pend sous le point d'attache : " + (mesh.position.y / U).toFixed(2) + "U");

  /* Le bas de la cape doit descendre plus bas que le torse (qui s'arrete a
     12U) sans toucher le sol (0U) : une cape qui traine se coince dans les
     jambes a chaque oscillation. */
  const basCape = pivot.position.y - CAPE_H * U;
  ok(basCape < 12 * U && basCape > 0,
     "le bas tombe entre la taille et les pieds : " + (basCape / U).toFixed(1) + "U");

  /* Un materiau par face, et une seule porte l'illustration.
     Ordre three.js : +X, -X, +Y, -Y, +Z, -Z. Le personnage regarde vers
     +Z ; la face visible de la cape est donc -Z, l'indice 5. */
  ok(Array.isArray(mesh.material) && mesh.material.length === 6,
     "six materiaux, un par face");
  ok(mesh.material[5] !== mesh.material[0],
     "la face exterieure ne partage pas le materiau des tranches");
  ok(mesh.material[0] === mesh.material[4],
     "les cinq autres faces partagent une doublure unie");
}

console.log("\n=== Les ailes ne sont pas une cape ===");
{
  /* L'emplacement `back` pointait sur le MEME placement que `cape` : meme
     rectangle, meme position, meme orientation. Depuis que la cape est un
     volume drape accroche a la nuque, les ailes en heritaient jusqu'au
     drape — une paire d'ailes tombant dans le dos comme un tissu.

     Ce qui fait lire « ailes » tient a deux choses, et aucune ne demande un
     modele que le catalogue ne fournit pas : elles sont DEUX, et elles sont
     OUVERTES. */
  const U = 1 / 16;
  const AILE_L = 11, AILE_H = 14;
  const AILE_OUVERTURE = Number(/const AILE_OUVERTURE = ([\d.]+)/.exec(src)[1]);
  const AILE_RECUL = Number(/const AILE_RECUL = ([\d.]+)/.exec(src)[1]);

  const attacherAiles = extractFunction("attacherAiles",
    { THREE, U, AILE_L, AILE_H, AILE_OUVERTURE, AILE_RECUL });

  const personnage = {
    torso: { group: { position: { y: 18 * U } } },
    root: { add(o) { this.ajoute = o; }, ajoute: null },
  };

  const groupe = attacherAiles(personnage, null);

  ok(groupe.children.length === 2,
     "deux ailes, pas un dossard : " + groupe.children.length);
  ok(personnage.ailes === groupe,
     "le personnage les retient — sans quoi idle() ne pourrait pas les animer");

  const [g, d] = groupe.children;
  ok(Math.abs(g.rotation.y + d.rotation.y) < 1e-9,
     "elles s'ouvrent en miroir : " + g.rotation.y.toFixed(3)
     + " / " + d.rotation.y.toFixed(3));
  ok(Math.abs(g.rotation.y) > 0.2,
     "et elles sont reellement OUVERTES — deux panneaux paralleles se "
     + "liraient comme un dossard : " + Math.abs(g.rotation.y).toFixed(2) + " rad");

  /* Chaque aile pivote depuis son bord INTERIEUR. Faire tourner un panneau
     autour de son milieu l'enfoncerait dans le torse d'un cote pendant
     qu'il s'en ecarte de l'autre. */
  for (const pivot of groupe.children) {
    const mesh = pivot.children[0];
    ok(Math.abs(Math.abs(mesh.position.x) - (AILE_L * U) / 2) < 1e-9,
       "l'aile est decalee d'une demi-largeur : le pivot est sur son bord");
  }

  /* Miroir : sans lui, les deux portent le dessin dans le meme sens et la
     paire parait de travers. */
  const echelles = groupe.children.map((p) => p.children[0].scale.x);
  ok(echelles.includes(-1) && echelles.includes(1),
     "une aile est le miroir de l'autre : " + echelles.join(" / "));

  /* Plus haute que large : c'est ce qui distingue une aile d'un pan de
     tissu, avant meme le dessin qu'elle porte. */
  ok(AILE_H > AILE_L, "plus haute que large : " + AILE_L + "x" + AILE_H);
}

console.log("\n=== Le balancement de la cape s'ajoute, il ne remplace pas ===");
{
  /* Meme faute que celle qui a coute deux tours sur la rotation du joueur :
     une animation qui ASSIGNE efface ce qu'elle devrait moduler. Ici, elle
     rendrait la cape verticale — donc plaquee au dos — une fois par cycle. */
  const idle = src.slice(src.indexOf("idle(t, immobile)"));
  const corps = idle.slice(0, idle.indexOf("\n  }"));

  ok(/this\.cape\.rotation\.x = CAPE_REPOS \+/.test(corps),
     "l'oscillation part de l'inclinaison de repos");
  ok(!/this\.cape\.rotation\.x = Math\.sin/.test(corps),
     "elle ne l'ecrase pas");
  ok(/if \(this\.cape\)/.test(corps),
     "et ne suppose pas qu'une cape est toujours equipee");
}

console.log("\n=== Le HAUT d'une face lit le HAUT de sa region ===");
{
  /* Ce fichier verifiait deja « la geometrie reelle recoit les bonnes UV ».
     Il ne comparait que les U.

     Les V, eux, etaient inverses : les sommets du HAUT de chaque face
     recevaient le bord INFERIEUR de la region de texture. Toutes les faces
     du modele — tete, torse, bras, jambes — lisaient donc leur image a
     l'envers. Le modele restait parfaitement forme, d'ou le silence, mais le
     visage se retrouvait sous le menton et les cheveux en bas du crane.

     Un test qui ne regarde qu'une moitie des coordonnees passe au vert sur
     une image retournee. Il l'a fait pendant tout ce temps. */
  const applyBoxUV = extractFunction("applyBoxUV");
  const uv = limbUV(64, 64, 0, 0, 8, 8, 8);   // tete : face avant en (8,8)
  const geo = new THREE.BoxGeometry(1, 1, 1);
  applyBoxUV(geo, uv);
  const a = geo.attributes.uv;

  /* BoxGeometry, par face : sommet 0 = haut-gauche, 2 = bas-gauche.
     Face +z (avant) = 5e face, donc sommets 16..19. */
  const vHaut = a.getY(16), vBas = a.getY(18);
  const ligneHaut = (1 - vHaut) * 64, ligneBas = (1 - vBas) * 64;

  ok(vHaut > vBas,
     "le haut de la face lit le haut de la region (lignes texture "
     + ligneHaut.toFixed(0) + " -> " + ligneBas.toFixed(0) + ")");
  ok(Math.abs(ligneHaut - 8) < 1e-6 && Math.abs(ligneBas - 16) < 1e-6,
     "et ce sont les bonnes lignes : 8 en haut, 16 en bas");

  /* Toutes les faces, pas seulement celle qu'on a sous les yeux : une seule
     retournee suffit a poser un bras a l'envers. */
  let retournees = 0;
  for (let f = 0; f < 6; f++) {
    if (a.getY(f * 4) <= a.getY(f * 4 + 2)) retournees++;
  }
  ok(retournees === 0, "aucune des six faces n'est retournee : " + retournees);
}

console.log("\n=== La peau est OPAQUE, seul le vetement est decoupe ===");
{
  /* Un seul materiau servait les deux couches, `alphaTest: 0.5`. Un pixel
     transparent de la couche de BASE etait donc decoupe comme s'il
     s'agissait d'un vetement : il percait un trou dans le corps.

     Beaucoup de skins ont des zones de base transparentes — leur auteur n'a
     dessine que l'overlay a cet endroit. Celui du proprietaire a l'arriere
     des bras entierement transparent sur la base : « la moitie du bras
     n'est pas visible ».

     Minecraft rend la base opaque, l'alpha y est ignore, et n'applique la
     decoupe qu'a l'overlay. C'est la reference, pas un raffinement. */
  const bloc = src.slice(src.indexOf("const materialBase"),
                         src.indexOf("this.materialBase"));

  ok(/const materialBase = new THREE\.MeshLambertMaterial\(\{ map: texture \}\)/.test(bloc),
     "la couche de peau n'a ni transparence ni alphaTest");
  ok(/materialOverlay[\s\S]*alphaTest: 0\.5/.test(bloc),
     "la couche de vetement, si");

  /* Et changer de skin doit toucher LES DEUX : n'en mettre qu'un a jour
     laisserait un modele composite, moitie l'ancien skin moitie le
     nouveau, sans la moindre erreur nulle part. */
  const st = src.slice(src.indexOf("setTexture(texture)"));
  ok(/\[this\.materialBase, this\.materialOverlay\]/.test(st.slice(0, 600)),
     "setTexture met a jour les deux materiaux");
}

console.log("\n=== Skin par defaut : coherence avec le patron attendu par le viewer ===");
{
  const { PNG } = (() => {
    try { return require(ROOT + "/node_modules/pngjs"); }
    catch { return {}; }
  })();

  if (!PNG) {
    console.log("  (pngjs absent, verification de coherence sautee)");
  } else {
    const buf = fs.readFileSync(ROOT + "/assets/skins/default-classic.png");
    const png = PNG.sync.read(buf);
    ok(png.width === 64 && png.height === 64, "skin par defaut 64x64 : " + png.width + "x" + png.height);

    // Le viewer attend le torse en (16,16). On verifie qu'un pixel a
    // l'interieur de cette region, cote genere par make-default-skin.py,
    // est bien opaque et distinct du fond.
    const idx = (png.width * (20) + 22) * 4; // (22,20) : dans la face avant du torse
    const a = png.data[idx+3];
    ok(a === 255, "le skin par defaut a bien de la matiere a l'endroit ou le viewer lit le torse");
  }
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
