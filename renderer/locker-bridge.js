/**
 * locker-bridge.js — expose le viewer 3D (module ES) a app.js (script classique).
 *
 * character-viewer.js utilise import/export parce qu'il depend de three.js,
 * lui-meme distribue en module ES. Convertir tout app.js en module aurait
 * force a revoir l'ordre de chargement de fichiers deja en place et testes ;
 * ce pont isole le seul morceau qui a besoin d'etre un module, et n'expose
 * qu'une poignee de fonctions simples sur window.
 */
import { createViewer, attachFlatCosmetic, attacherCompagnon, preparerSkin } from "./character-viewer.js";

let viewerState = null;

/* Jeton de generation des cosmetiques : voir lockerShowCosmetic. */
let generationCosmetique = 0;

/* Skin local de repli, relatif a la page (renderer/index.html), comme dans
   app.js. Il n'y a qu'un skin par defaut dans le depot (classic). */
const SKIN_DEFAUT = "../assets/skins/default-classic.png";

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

/** Texture unie 64x64, dernier recours si meme le skin local manque. */
function textureUnie(THREE) {
  const c = document.createElement("canvas");
  c.width = 64; c.height = 64;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#8a8f98";
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Charge un skin pret pour le viewer, avec repli.
 *
 * L'URL demandee d'abord ; si elle est injoignable (hors ligne, URL
 * perimee, refus de la politique de securite), le skin local par defaut ;
 * si meme lui manque, une texture unie. Sans repli, un echec laissait le
 * viewer sans modele du tout — un rectangle vide, sans explication.
 *
 * @returns {Promise<{texture, slim: boolean, repli: boolean}>}
 */
async function chargerSkinAvecRepli(THREE, url, modele) {
  if (url) {
    try {
      return { ...preparerSkin(await loadTexture(THREE, url), modele), repli: false };
    } catch { /* on passe au skin local */ }
  }
  try {
    return { ...preparerSkin(await loadTexture(THREE, SKIN_DEFAUT), "classic"), repli: true };
  } catch {
    return { texture: textureUnie(THREE), slim: false, repli: true };
  }
}

/**
 * Boucle de rendu qui ne tourne que si le canvas est visible.
 *
 * Les deux apercus (Locker et Skins) relancaient requestAnimationFrame a
 * chaque image, pour toujours, meme onglet ferme : deux rendus WebGL a
 * soixante images par seconde pour des canvas que personne ne voyait.
 *
 * Un IntersectionObserver dit quand le canvas sort de l'ecran (un onglet
 * masque par display:none ne coupe plus rien) : la boucle s'arrete, et
 * repart quand il revient. Sans IntersectionObserver, elle tourne comme
 * avant.
 *
 * @returns {{arreter: Function}}
 */
function animerSiVisible(canvas, dessiner) {
  let raf = null, visible = true, arrete = false;

  const tick = (now) => {
    raf = null;
    if (arrete || !visible) return;
    dessiner(now);
    raf = requestAnimationFrame(tick);
  };
  const demarrer = () => {
    if (raf === null && !arrete && visible) raf = requestAnimationFrame(tick);
  };
  const suspendre = () => {
    if (raf !== null) cancelAnimationFrame(raf);
    raf = null;
  };

  let io = null;
  if (typeof IntersectionObserver === "function") {
    io = new IntersectionObserver((entrees) => {
      visible = entrees.some((e) => e.isIntersecting);
      if (visible) demarrer(); else suspendre();
    });
    io.observe(canvas);
  }
  demarrer();

  return {
    arreter() {
      arrete = true;
      suspendre();
      if (io) io.disconnect();
    },
  };
}

/**
 * Initialise le viewer sur un canvas, avec le skin par defaut.
 * A appeler une seule fois, quand l'onglet Boutique s'ouvre pour la
 * premiere fois — le construire a chaque affichage recreerait un contexte
 * WebGL a chaque clic, ce que les navigateurs limitent en nombre.
 */
/* Meme garde que skinViewerInit : deux appels rapproches passaient tous
   deux le test `viewerState` pendant l'attente du module et de la texture,
   et posaient deux viewers — deux contextes WebGL sur le meme canvas, le
   premier orphelin avec sa boucle de rendu. */
let lockerInitEnCours = null;

window.lockerInit = function lockerInit(canvasId, skinUrl, modele) {
  if (viewerState) return Promise.resolve();
  if (!lockerInitEnCours) {
    lockerInitEnCours = initialiserLocker(canvasId, skinUrl, modele)
      .finally(() => { lockerInitEnCours = null; });
  }
  return lockerInitEnCours;
};

/* Generations des changements de skin : deux changements rapproches
   pouvaient revenir dans le desordre, et l'ancien skin s'afficher en
   dernier. Seul le plus recent pose sa texture. */
let generationSkinLocker = 0;
let generationSkinApercu = 0;

async function initialiserLocker(canvasId, skinUrl, modele) {
  const THREE = await import("./vendor/three.module.min.js");
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;

  /* Repli sur le skin local si l'URL est injoignable : un apercu sur un
     modele generique vaut mieux que pas d'apercu du tout. */
  const { texture, slim } = await chargerSkinAvecRepli(THREE, skinUrl, modele);
  const viewer = createViewer(canvas, texture, slim);

  const rect = canvas.getBoundingClientRect();
  viewer.resize(rect.width || 360, rect.height || 300);

  let t0 = performance.now();

  /* Declare avant la boucle de rendu, qui le lit a chaque image. */
  let dragging = false, lastX = 0, pointeur = null;

  function frame(now) {
    const t = (now - t0) / 1000;
    /* `dragging` coupe le balancement : sous le curseur, un modele qui
       oscille donne l'impression de resister. */
    viewer.character.idle(t, dragging);
    viewer.renderer.render(viewer.scene, viewer.camera);
  }
  const boucle = animerSiVisible(canvas, frame);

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

  viewerState = { THREE, viewer, texture, cosmeticMesh: null, boucle, ro };
}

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
/* Une cape animee change de texture au fil du temps : ses images et le minuteur
   qui les enchaine appartiennent a l'apercu, pas au maillage. */
function arreterAnimation() {
  if (!viewerState || !viewerState.animation) return;
  clearInterval(viewerState.animation.minuteur);
  for (const t of viewerState.animation.textures) t.dispose();
  viewerState.animation = null;
}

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

  /* Jeton de generation. Deux clics rapproches lancent deux appels qui
     attendent chacun une texture ; le premier a revenir posait son
     maillage, le second posait le sien PAR-DESSUS sans retirer l'autre
     (deja retire au debut, quand il n'existait pas encore). Le premier
     restait dans la scene, orphelin, jusqu'a la fermeture. Seul l'appel le
     plus recent a donc le droit de poser quelque chose : apres chaque
     attente, un appel depasse libere ce qu'il a charge et s'en va. */
  const jeton = ++generationCosmetique;
  const depasse = () => jeton !== generationCosmetique || !viewerState;

  arreterAnimation();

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
      if (depasse()) return;
      if (r && r.ok && r.modele) {
        const atlas = await loadTexture(THREE, r.atlas);
        if (depasse()) { atlas.dispose(); return; }
        viewerState.cosmeticMesh = attacherCompagnon(viewer.character, r.modele, atlas);
        return;
      }
    } catch { /* on continue vers le plan plat */ }
    if (depasse()) return;
  }

  if (!iconSvg) return;

  // Le SVG genere par CosmeticCatalog.js est transforme en texture via une
  // image data URI : c'est la facon standard de faire tenir un SVG dans une
  // texture WebGL, qui n'accepte pas nativement ce format.
  const blob = new Blob([iconSvg], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);

  try {
    const tex = await loadTexture(THREE, url);
    if (depasse()) { tex.dispose(); return; }
    viewerState.cosmeticMesh = attachFlatCosmetic(viewer.character, tex, slot);
  } finally {
    URL.revokeObjectURL(url);
  }

  /* Une cape animee : on charge ses images et on les enchaine. La vignette
     posee ci-dessus sert de premiere image, donc rien ne manque pendant
     le chargement — et si celui-ci echoue, la cape reste simplement fixe. */
  if (slot === "cape" && id && window.eg && typeof window.eg.shopFrames === "function") {
    try {
      const r = await window.eg.shopFrames(id);
      if (depasse() || !r || !r.ok || !Array.isArray(r.svg) || r.svg.length < 2) return;

      const textures = [];
      for (const svg of r.svg) {
        const u = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
        try { textures.push(await loadTexture(THREE, u)); } finally { URL.revokeObjectURL(u); }
        if (depasse()) { textures.forEach((t) => t.dispose()); return; }
      }

      const pivot = viewerState.cosmeticMesh;
      const materiau = pivot && pivot.children[0] && Array.isArray(pivot.children[0].material)
        ? pivot.children[0].material[5] : null;
      if (!materiau) { textures.forEach((t) => t.dispose()); return; }

      let i = 0;
      const minuteur = setInterval(() => {
        i = (i + 1) % textures.length;
        materiau.map = textures[i];
        materiau.needsUpdate = true;
      }, Math.max(40, Math.min(500, Number(r.ms) || 100)));
      viewerState.animation = { minuteur, textures };
    } catch { /* l'apercu reste sur sa premiere image */ }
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
window.lockerSetSkin = async function lockerSetSkin(skinUrl, modele) {
  if (!viewerState || !skinUrl) return false;
  const { THREE, viewer } = viewerState;
  const jeton = ++generationSkinLocker;

  let texture, slim;
  try {
    ({ texture, slim } = preparerSkin(await loadTexture(THREE, skinUrl), modele));
  } catch {
    // Skin injoignable (hors ligne, URL perimee) : on garde l'actuel plutot
    // que d'afficher un modele sans texture.
    return false;
  }
  if (!viewerState || viewerState.viewer !== viewer || jeton !== generationSkinLocker) {
    texture.dispose();
    return false;
  }

  const ancienne = viewerState.texture;
  viewer.character.setSlim(slim);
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

/* Initialisation en cours, partagee. Deux appels rapproches (ouverture de
   l'onglet puis retour du profil) passaient tous deux le garde `skinState`
   pendant l'attente du module et de la texture : deux viewers, deux
   contextes WebGL sur le meme canvas, et le premier orphelin avec sa
   boucle de rendu. Le second appel attend desormais le premier. */
let skinInitEnCours = null;

window.skinViewerInit = function skinViewerInit(canvasId, skinUrl, modele) {
  if (skinState) return Promise.resolve(true);
  if (!skinInitEnCours) {
    skinInitEnCours = initialiserSkinViewer(canvasId, skinUrl, modele)
      .finally(() => { skinInitEnCours = null; });
  }
  return skinInitEnCours;
};

async function initialiserSkinViewer(canvasId, skinUrl, modele) {
  const THREE = await import("./vendor/three.module.min.js");
  const canvas = document.getElementById(canvasId);
  if (!canvas) return false;

  /* Meme repli que le Locker : URL absente ou injoignable, skin local. */
  const { texture, slim } = await chargerSkinAvecRepli(THREE, skinUrl, modele);

  const viewer = createViewer(canvas, texture, slim);
  const rect = canvas.getBoundingClientRect();
  viewer.resize(rect.width || 280, rect.height || 340);

  const t0 = performance.now();
  let dragging = false, lastX = 0, pointeur = null;

  function frame(now) {
    viewer.character.idle((now - t0) / 1000, dragging);
    viewer.renderer.render(viewer.scene, viewer.camera);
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

  skinState = { THREE, viewer, texture, ro, boucle: animerSiVisible(canvas, frame) };
  return true;
}

/** Remplace le skin affiche. L'ancienne texture est liberee explicitement. */
window.skinViewerSet = async function skinViewerSet(skinUrl, modele) {
  if (!skinState || !skinUrl) return false;
  const jeton = ++generationSkinApercu;

  let texture, slim;
  try { ({ texture, slim } = preparerSkin(await loadTexture(skinState.THREE, skinUrl), modele)); }
  catch { return false; }
  if (!skinState || jeton !== generationSkinApercu) { texture.dispose(); return false; }

  const ancienne = skinState.texture;
  skinState.viewer.character.setSlim(slim);
  skinState.viewer.character.setTexture(texture);
  skinState.texture = texture;
  /* Les textures WebGL vivent hors du ramasse-miettes : changer de skin
     plusieurs fois sans les liberer accumule de la memoire graphique. */
  if (ancienne && ancienne !== texture) ancienne.dispose();
  return true;
};

window.lockerDispose = function lockerDispose() {
  if (!viewerState) return;
  /* `viewerState.raf` gardait l'identifiant de la PREMIERE image : la
     boucle en demandait un nouveau a chaque image, si bien que l'annulation
     visait un identifiant perime et que le rendu continuait sur un viewer
     libere. La boucle s'arrete desormais elle-meme. */
  viewerState.boucle.arreter();
  /* Un cosmetique en cours de chargement ne doit plus rien poser. */
  generationCosmetique++;
  viewerState.ro.disconnect();
  viewerState.viewer.dispose();
  arreterAnimation();
  viewerState = null;
};
