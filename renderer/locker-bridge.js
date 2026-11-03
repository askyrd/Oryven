/**
 * locker-bridge.js — expose le viewer 3D (module ES) a app.js (script classique).
 *
 * character-viewer.js utilise import/export parce qu'il depend de three.js,
 * lui-meme distribue en module ES. Convertir tout app.js en module aurait
 * force a revoir l'ordre de chargement de fichiers deja en place et testes ;
 * ce pont isole le seul morceau qui a besoin d'etre un module, et n'expose
 * qu'une poignee de fonctions simples sur window.
 */
import { createViewer, attachFlatCosmetic, attacherCompagnon } from "./character-viewer.js";

let viewerState = null;

/** Charge une image en texture three.js, en attendant son decodage complet. */
async function loadTexture(THREE, url) {
  return new Promise((resolve, reject) => {
    const loader = new THREE.TextureLoader();
    loader.load(
      url,
      (tex) => {
        tex.magFilter = THREE.NearestFilter;   // pas de flou : c'est du pixel art
        tex.minFilter = THREE.NearestFilter;
        tex.colorSpace = THREE.SRGBColorSpace;
        resolve(tex);
      },
      undefined,
      reject
    );
  });
}

/**
 * Initialise le viewer sur un canvas, avec le skin par defaut.
 * A appeler une seule fois, quand l'onglet Boutique s'ouvre pour la
 * premiere fois — le construire a chaque affichage recreerait un contexte
 * WebGL a chaque clic, ce que les navigateurs limitent en nombre.
 */
window.lockerInit = async function lockerInit(canvasId, skinUrl) {
  if (viewerState) return; // deja initialise

  const THREE = await import("./vendor/three.module.min.js");
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;

  const texture = await loadTexture(THREE, skinUrl);
  const viewer = createViewer(canvas, texture);

  const rect = canvas.getBoundingClientRect();
  viewer.resize(rect.width || 360, rect.height || 300);

  let raf = null;
  let t0 = performance.now();

  /* Declare avant la boucle de rendu, qui le lit a chaque image. */
  let dragging = false, lastX = 0, pointeur = null;

  function frame(now) {
    const t = (now - t0) / 1000;
    /* `dragging` coupe le balancement : sous le curseur, un modele qui
       oscille donne l'impression de resister. */
    viewer.character.idle(t, dragging);
    viewer.renderer.render(viewer.scene, viewer.camera);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  /* Rotation a la souris/au doigt : glisser fait pivoter le personnage sur
     son axe vertical, comme le Locker de reference. */
  /* `setPointerCapture` plutot que des ecouteurs sur `window`.
   *
   * Sans capture, sortir du canvas en pleine rotation — ce qui arrive des
   * qu'on tourne un peu vite — faisait perdre les evenements : le modele se
   * figeait en pleine course et il fallait relacher puis recommencer. Avec
   * la capture, le canvas garde le pointeur jusqu'au relachement, ou qu'il
   * aille. C'est aussi ce qui garantit de recevoir le `pointerup` meme si
   * le bouton est relache au-dessus d'une autre fenetre. */
  canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    lastX = e.clientX;
    pointeur = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* sans capture, tant pis */ }
    /* Empeche la selection de texte pendant le glisser : sans cela, le
       curseur attrape les libelles autour et le panneau se couvre de bleu. */
    e.preventDefault();
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    lastX = e.clientX;
    viewer.character.rotationJoueur += dx * 0.012;
  });

  const relacher = (e) => {
    if (!dragging) return;
    dragging = false;
    if (pointeur !== null) {
      try { canvas.releasePointerCapture(pointeur); } catch { /* deja relache */ }
      pointeur = null;
    }
  };
  canvas.addEventListener("pointerup", relacher);
  canvas.addEventListener("pointercancel", relacher);

  /* La molette fait tourner aussi : une souris sans bouton enfonce reste le
     geste le plus rapide pour jeter un oeil au dos d'une cape. */
  canvas.addEventListener("wheel", (e) => {
    viewer.character.rotationJoueur += Math.sign(e.deltaY) * 0.25;
    e.preventDefault();
  }, { passive: false });

  const ro = new ResizeObserver(() => {
    const r = canvas.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) viewer.resize(r.width, r.height);
  });
  ro.observe(canvas);

  viewerState = { THREE, viewer, texture, cosmeticMesh: null, raf, ro };
};

/**
 * Libere un objet de scene et tout ce qu'il porte.
 *
 * L'ancien code supposait un maillage unique a materiau unique :
 *
 *     mesh.geometry.dispose();
 *     mesh.material.map?.dispose();
 *     mesh.material.dispose();
 *
 * Les deux hypotheses sont tombees avec la cape. C'est un GROUPE (le pivot
 * des epaules) qui n'a pas de `.geometry` du tout — la premiere ligne levait
 * donc une TypeError, et `lockerShowCosmetic` sortait par son `finally` sans
 * jamais poser le cosmetique suivant : apres avoir regarde une cape, plus
 * aucun autre cosmetique ne s'affichait. Et son maillage porte un TABLEAU de
 * materiaux, sur lequel `.dispose()` n'existe pas davantage.
 *
 * On parcourt donc l'arbre, et on traite les deux formes. Les textures
 * vivent hors du ramasse-miettes de JavaScript : ne pas les liberer accumule
 * de la memoire graphique jusqu'a la fermeture du launcher.
 */
function libererObjet(objet) {
  objet.traverse((n) => {
    if (n.geometry) n.geometry.dispose();
    if (!n.material) return;
    for (const m of (Array.isArray(n.material) ? n.material : [n.material])) {
      /* Le meme materiau peut servir plusieurs faces — la doublure de la
         cape en occupe cinq. three.js tolere une double liberation, mais la
         texture, elle, ne doit partir qu'une fois. */
      if (m.map) { m.map.dispose(); m.map = null; }
      m.dispose();
    }
  });
}

/**
 * Affiche (ou retire) un cosmetique sur le personnage.
 *
 * @param {string|null} iconSvg  markup SVG de l'icone du cosmetique, ou null
 *                               pour retirer l'accessoire actuellement pose
 * @param {string} slot          emplacement (cape, hat, ...), decide la
 *                                position approximative du plan
 * @param {string} [id]          identifiant de l'article, pour les
 *                                cosmetiques qui ont un vrai modele 3D
 *                                plutot qu'une icone (les compagnons)
 */
window.lockerShowCosmetic = async function lockerShowCosmetic(iconSvg, slot, id) {
  if (!viewerState) return;
  const { THREE, viewer } = viewerState;

  if (viewerState.cosmeticMesh) {
    viewer.character.root.remove(viewerState.cosmeticMesh);
    libererObjet(viewerState.cosmeticMesh);
    viewerState.cosmeticMesh = null;

    /* La cape est retenue par le personnage pour etre animee (voir idle).
       Oublier de defaire cette reference laisserait l'animation pousser un
       objet retire de la scene : sans effet visible, mais c'est une fuite —
       le pivot et sa geometrie ne seraient jamais ramasses. */
    viewer.character.cape = null;
    viewer.character.ailes = null;
    viewer.character.compagnon = null;
  }

  /* Retrait : l'appelant passe null. On vient de defaire ce qu'il y avait,
     il n'y a rien a poser. */
  if (iconSvg === null || iconSvg === undefined) return;

  /* Les compagnons passent par leur modele voxel, pas par leur icone.
   *
   * Ce bloc est AVANT le test sur `iconSvg` : le modele ne depend pas de
   * l'icone, et une seule requete d'icones manquee aurait sinon prive
   * l'apercu des creatures en meme temps que des vignettes — exactement le
   * genre de dependance invisible qui fait croire a une panne du rendu 3D.
   *
   * Tout echec retombe sur le plan plat : un apercu approximatif vaut mieux
   * qu'un personnage nu sans explication. */
  if (slot === "pet" && id && window.eg && typeof window.eg.petModel === "function") {
    try {
      const r = await window.eg.petModel(id);
      if (r && r.ok && r.modele) {
        const atlas = await loadTexture(THREE, r.atlas);
        viewerState.cosmeticMesh = attacherCompagnon(viewer.character, r.modele, atlas);
        return;
      }
    } catch { /* on continue vers le plan plat */ }
  }

  if (!iconSvg) return;

  // Le SVG genere par CosmeticCatalog.js est transforme en texture via une
  // image data URI : c'est la facon standard de faire tenir un SVG dans une
  // texture WebGL, qui n'accepte pas nativement ce format.
  const blob = new Blob([iconSvg], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);

  try {
    const tex = await loadTexture(THREE, url);
    viewerState.cosmeticMesh = attachFlatCosmetic(viewer.character, tex, slot);
  } finally {
    URL.revokeObjectURL(url);
  }
};

/**
 * Remplace le skin affiche, sans reconstruire le viewer.
 *
 * Le viewer ne s'initialise qu'une fois — recreer un contexte WebGL a chaque
 * ouverture d'onglet finirait par atteindre la limite que les navigateurs
 * imposent. Mais le skin, lui, change : un joueur peut ouvrir la boutique
 * AVANT de se connecter, auquel cas le modele porte le skin par defaut. Sans
 * cette fonction il le gardait pour toute la session, et l'apercu montrait
 * quelqu'un d'autre que le joueur.
 *
 * L'ancienne texture est liberee explicitement : les textures WebGL vivent
 * hors du ramasse-miettes de JavaScript, et changer de skin plusieurs fois
 * sans les liberer accumule de la memoire graphique jusqu'a la fermeture.
 */
window.lockerSetSkin = async function lockerSetSkin(skinUrl) {
  if (!viewerState || !skinUrl) return false;
  const { THREE, viewer } = viewerState;

  let texture;
  try {
    texture = await loadTexture(THREE, skinUrl);
  } catch {
    // Skin injoignable (hors ligne, URL perimee) : on garde l'actuel plutot
    // que d'afficher un modele sans texture.
    return false;
  }

  const ancienne = viewerState.texture;
  viewer.character.setTexture(texture);
  viewerState.texture = texture;
  if (ancienne && ancienne !== texture) ancienne.dispose();
  return true;
};

/* =========================================================================
   Apercu de l'ecran Skins
   =========================================================================

   Un SECOND apercu, independant de celui du Locker.

   Le Locker montre un cosmetique EverGreen essaye sur un skin ; celui-ci
   montre le skin seul, celui que Mojang sert au monde entier. Ils ne
   changent pas au meme moment et ne repondent pas a la meme question —
   partager un contexte les obligerait a se disputer le canvas a chaque
   changement d'onglet.

   Deux contextes WebGL, donc. Les navigateurs en limitent le nombre a une
   quinzaine ; deux ne coute rien, et chacun se libere separement. */

let skinState = null;

window.skinViewerInit = async function skinViewerInit(canvasId, skinUrl) {
  if (skinState) return true;

  const THREE = await import("./vendor/three.module.min.js");
  const canvas = document.getElementById(canvasId);
  if (!canvas || !skinUrl) return false;

  let texture;
  try { texture = await loadTexture(THREE, skinUrl); }
  catch { return false; }

  const viewer = createViewer(canvas, texture);
  const rect = canvas.getBoundingClientRect();
  viewer.resize(rect.width || 280, rect.height || 340);

  const t0 = performance.now();
  let dragging = false, lastX = 0, pointeur = null;

  function frame(now) {
    viewer.character.idle((now - t0) / 1000, dragging);
    viewer.renderer.render(viewer.scene, viewer.camera);
    skinState.raf = requestAnimationFrame(frame);
  }

  canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    lastX = e.clientX;
    pointeur = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* sans capture, tant pis */ }
    e.preventDefault();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    viewer.character.rotationJoueur += (e.clientX - lastX) * 0.012;
    lastX = e.clientX;
  });
  const relacher = () => {
    if (!dragging) return;
    dragging = false;
    if (pointeur !== null) {
      try { canvas.releasePointerCapture(pointeur); } catch { /* deja relache */ }
      pointeur = null;
    }
  };
  canvas.addEventListener("pointerup", relacher);
  canvas.addEventListener("pointercancel", relacher);
  canvas.addEventListener("wheel", (e) => {
    viewer.character.rotationJoueur += Math.sign(e.deltaY) * 0.25;
    e.preventDefault();
  }, { passive: false });

  const ro = new ResizeObserver(() => {
    const r = canvas.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) viewer.resize(r.width, r.height);
  });
  ro.observe(canvas);

  skinState = { THREE, viewer, texture, ro, raf: null };
  skinState.raf = requestAnimationFrame(frame);
  return true;
};

/** Remplace le skin affiche. L'ancienne texture est liberee explicitement. */
window.skinViewerSet = async function skinViewerSet(skinUrl) {
  if (!skinState || !skinUrl) return false;

  let texture;
  try { texture = await loadTexture(skinState.THREE, skinUrl); }
  catch { return false; }

  const ancienne = skinState.texture;
  skinState.viewer.character.setTexture(texture);
  skinState.texture = texture;
  /* Les textures WebGL vivent hors du ramasse-miettes : changer de skin
     plusieurs fois sans les liberer accumule de la memoire graphique. */
  if (ancienne && ancienne !== texture) ancienne.dispose();
  return true;
};

window.lockerDispose = function lockerDispose() {
  if (!viewerState) return;
  cancelAnimationFrame(viewerState.raf);
  viewerState.ro.disconnect();
  viewerState.viewer.dispose();
  viewerState = null;
};
