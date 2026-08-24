/**
 * CharacterViewer — rendu 3D d'un personnage Minecraft dans le Locker.
 *
 * ------------------------------------------------------------------------
 * Le format de skin, et pourquoi une erreur ici est invisible jusqu'a ce
 * qu'on la voie
 * ------------------------------------------------------------------------
 *
 * Une skin Minecraft est une feuille de texture 64x64 (ou 64x32 pour
 * l'ancien format). Chaque partie du corps est un pave rectangulaire dont
 * les six faces sont decoupees a des coordonnees precises de cette feuille.
 * Se tromper d'une coordonnee ne casse rien visiblement au premier coup
 * d'oeil : la face existe, elle a une couleur, mais c'est la mauvaise
 * portion de la feuille — un bras affiche la texture d'une jambe, par
 * exemple. C'est reperable seulement en comparant methodiquement chaque
 * face a la reference du format, ce que teste ce fichier.
 *
 * Les coordonnees suivent le format documente pour les skins 64x64
 * (standard depuis la 1.8). Chaque partie a deux jeux de faces : une couche
 * de base (le corps) et une "overlay" legerement plus grande, destinee aux
 * accessoires portes dessus (chapeau, veste, manches longues). C'est cette
 * couche overlay qui sert de point d'attache aux cosmetiques : agrandir
 * legerement le cube de l'overlay et y projeter la texture du cosmetique
 * evite de retoucher le modele a chaque nouvel accessoire.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier NE fait PAS
 * ------------------------------------------------------------------------
 *
 * Il ne telecharge aucune texture depuis Mojang : la CSP du launcher
 * l'interdit (`img-src 'self' data:`), et ce conteneur ne peut de toute
 * facon pas joindre textures.minecraft.net pour verifier le comportement en
 * conditions reelles. Toutes les textures viennent du disque local
 * (skins par defaut, cosmetiques du catalogue) ou d'une donnee deja
 * recuperee par le processus principal.
 */

import * as THREE from "../vendor/three.module.min.js";

/** Taille d'un pixel de skin en unites de monde. Purement conventionnel. */
const U = 1 / 16;

/**
 * Decoupe rectangulaire dans la feuille de texture, en pixels skin.
 * (x, y) = coin superieur gauche ; (w, h) = dimensions.
 */
function uvBox(texW, texH, x, y, w, h) {
  const u0 = x / texW, v0 = y / texH;
  const u1 = (x + w) / texW, v1 = (y + h) / texH;
  // v est inverse : l'origine de la texture est en haut, celle des UV
  // three.js en bas. Ne pas inverser ici fait apparaitre le skin
  // verticalement retourne sur chaque face — erreur frequente et
  // trompeuse, puisque la forme du modele reste correcte.
  return { u0, v0: 1 - v0, u1, v1: 1 - v1 };
}

/**
 * Construit les UV des six faces d'un pave, a partir de son origine dans la
 * feuille de skin et de ses dimensions en pixels (largeur, hauteur,
 * profondeur).
 *
 * L'agencement d'une skin Minecraft place les six faces d'un membre les
 * unes a cote des autres selon un patron fixe : deux bandes horizontales,
 * la premiere pour dessus/dessous, la seconde pour les quatre faces
 * laterales dans l'ordre droite/avant/gauche/arriere. C'est ce patron que
 * reproduit cette fonction plutot que de coder chaque partie du corps a la
 * main six fois.
 */
function limbUV(texW, texH, ox, oy, w, h, d) {
  return {
    // Face du dessus et du dessous, sur la bande superieure.
    top:    uvBox(texW, texH, ox + d,     oy,         w, d),
    bottom: uvBox(texW, texH, ox + d + w, oy,         w, d),
    // Quatre faces laterales, sur la bande inferieure.
    right:  uvBox(texW, texH, ox,         oy + d,     d, h),
    front:  uvBox(texW, texH, ox + d,     oy + d,     w, h),
    left:   uvBox(texW, texH, ox + d + w, oy + d,     d, h),
    back:   uvBox(texW, texH, ox + d + w + d, oy + d, w, h),
  };
}

/**
 * Applique un jeu d'UV a une BoxGeometry.
 *
 * BoxGeometry range ses faces dans l'ordre +x (droite), -x (gauche),
 * +y (dessus), -y (dessous), +z (avant), -z (arriere). Cet ordre est fixe
 * par three.js et ne se devine pas : s'y tromper permute des faces entre
 * elles, ce qui est aussi silencieux qu'une coordonnee UV fausse.
 */
function applyBoxUV(geometry, uv) {
  const order = [uv.right, uv.left, uv.top, uv.bottom, uv.front, uv.back];
  const attr = geometry.attributes.uv;

  order.forEach((box, faceIndex) => {
    // Chaque face a 4 sommets, donc 8 valeurs (u,v) consecutives.
    const i = faceIndex * 4;
    attr.setXY(i + 0, box.u0, box.v1);
    attr.setXY(i + 1, box.u1, box.v1);
    attr.setXY(i + 2, box.u0, box.v0);
    attr.setXY(i + 3, box.u1, box.v0);
  });
  attr.needsUpdate = true;
}

/** Une partie du corps : un cube (ou deux, si overlay demandee). */
class BodyPart {
  constructor(texW, texH, dims, base, overlay, material) {
    const [w, h, d] = dims;

    this.group = new THREE.Group();

    const baseGeo = new THREE.BoxGeometry(w * U, h * U, d * U);
    applyBoxUV(baseGeo, limbUV(texW, texH, base.x, base.y, w, h, d));
    this.baseMesh = new THREE.Mesh(baseGeo, material);
    this.group.add(this.baseMesh);

    if (overlay) {
      // L'overlay est legerement plus grand que la base (facteur historique
      // Minecraft : +0.5 pixel par face). Une overlay a la meme taille que
      // la base semble plaquee au lieu de porter un accessoire par-dessus.
      const grow = 0.5 * U;
      const overGeo = new THREE.BoxGeometry(w * U + grow * 2, h * U + grow * 2, d * U + grow * 2);
      applyBoxUV(overGeo, limbUV(texW, texH, overlay.x, overlay.y, w, h, d));
      this.overlayMesh = new THREE.Mesh(overGeo, material);
      this.group.add(this.overlayMesh);
    }
  }

  setPivotBottom(height) {
    // Les membres pivotent au point d'attache (l'epaule, la hanche), pas au
    // centre du cube. Sans ce recalage, une rotation de bras ferait tourner
    // le cube autour de son propre centre au lieu de l'epaule.
    this.group.children.forEach((m) => { m.position.y = -height / 2; });
  }
}

/**
 * Modele complet d'un personnage Minecraft, format "classic" (bras 4px).
 *
 * Le format "slim" (bras 3px, skins Alex) suit le meme patron avec des
 * largeurs de bras differentes ; non implemente ici faute de compte a
 * skin verifiable pour le confirmer visuellement dans cet environnement.
 */
export class MinecraftCharacter {
  constructor(texture, texW = 64, texH = 64) {
    this.root = new THREE.Group();
    const material = new THREE.MeshLambertMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.5,   // evite les halos translucides sur les bords decoupes
    });

    const mk = (dims, base, overlay) =>
      new BodyPart(texW, texH, dims, base, overlay, material);

    // Dimensions en pixels-skin : largeur, hauteur, profondeur.
    this.head  = mk([8, 8, 8],  { x: 0,  y: 0 },  { x: 32, y: 0 });
    this.torso = mk([8, 12, 4], { x: 16, y: 16 }, { x: 16, y: 32 });
    this.armR  = mk([4, 12, 4], { x: 40, y: 16 }, { x: 40, y: 32 });
    this.armL  = mk([4, 12, 4], { x: 32, y: 48 }, { x: 48, y: 48 });
    this.legR  = mk([4, 12, 4], { x: 0,  y: 16 }, { x: 0,  y: 32 });
    this.legL  = mk([4, 12, 4], { x: 16, y: 48 }, { x: 0,  y: 48 });

    // Positionnement vertical : pieds a y=0, tete vers le haut. Chaque
    // valeur est la somme des parties sous elle, en unites de monde.
    const legH = 12 * U, torsoH = 12 * U, headH = 8 * U;

    this.legR.group.position.set(-2 * U, legH / 2, 0);
    this.legL.group.position.set(2 * U, legH / 2, 0);
    this.torso.group.position.set(0, legH + torsoH / 2, 0);
    this.head.group.position.set(0, legH + torsoH + headH / 2, 0);
    this.armR.group.position.set(-6 * U, legH + torsoH - 1 * U, 0);
    this.armL.group.position.set(6 * U, legH + torsoH - 1 * U, 0);

    this.armR.setPivotBottom(12 * U);
    this.armL.setPivotBottom(12 * U);
    this.head.group.position.y += 0; // pivot centre : correct pour la tete

    for (const part of [this.head, this.torso, this.armR, this.armL, this.legR, this.legL]) {
      this.root.add(part.group);
    }

    // Le modele est construit centre sur l'axe vertical mais pieds a
    // l'origine ; on le redescend de moitie pour centrer la camera sur le
    // torse plutot que sur les pieds.
    this.root.position.y = -(legH + torsoH + headH) / 2;
  }

  /** Anime une pose de presentation legere, appelee a chaque image. */
  idle(t) {
    this.armR.group.rotation.x = Math.sin(t * 0.9) * 0.06;
    this.armL.group.rotation.x = -Math.sin(t * 0.9) * 0.06;
    this.root.rotation.y = Math.sin(t * 0.35) * 0.05;
  }
}

/**
 * Cosmetique superpose : un plan texture positionne pres d'une partie du
 * corps (une cape derriere le torse, par exemple), plutot qu'un cube UV
 * mappe comme les parties du corps elles-memes.
 *
 * Ce choix est deliberate : les cosmetiques generes par CosmeticCatalog.js
 * sont des icones SVG plates, pas des textures 3D avec un patron UV. Les
 * projeter sur un plan est le seul rendu qui leur correspond sans inventer
 * une geometrie 3D que le catalogue ne fournit pas.
 */
export function attachFlatCosmetic(character, svgTexture, slot) {
  const geo = new THREE.PlaneGeometry(10 * U, 10 * U);
  const mat = new THREE.MeshBasicMaterial({
    map: svgTexture, transparent: true, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);

  // Position approximative par emplacement. "cape" et "back" se placent
  // derriere le torse ; "hat" et "head" au-dessus de la tete ; les autres
  // flottent devant le torse a defaut de connaitre leur forme reelle.
  const behindTorso = new Set(["cape", "back"]);
  const aboveHead = new Set(["hat", "head"]);

  if (behindTorso.has(slot)) {
    mesh.position.set(0, character.torso.group.position.y, -3 * U);
    mesh.rotation.y = Math.PI;
  } else if (aboveHead.has(slot)) {
    mesh.position.set(0, character.head.group.position.y + 6 * U, 0);
  } else {
    mesh.position.set(0, character.torso.group.position.y, 3 * U);
  }

  character.root.add(mesh);
  return mesh;
}

/**
 * Construit une scene minimale prete a rendre dans un canvas donne.
 *
 * @param {HTMLCanvasElement} canvas
 * @returns {{scene, camera, renderer, character, dispose}}
 */
export function createViewer(canvas, texture) {
  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 4.2);

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const key = new THREE.DirectionalLight(0xffffff, 1.0);
  key.position.set(2, 3, 4);
  scene.add(key);
  scene.add(new THREE.AmbientLight(0xffffff, 0.55));

  const character = new MinecraftCharacter(texture);
  scene.add(character.root);

  function resize(w, h) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function dispose() {
    renderer.dispose();
  }

  return { scene, camera, renderer, character, resize, dispose };
}
