"use strict";

const fs = require("fs");
const path = require("path");
const OptionsJeu = require("./OptionsJeu");

/**
 * Profils de performance : Qualite, Equilibre, PvP, Ultra Performance (et « manuel » = on ne touche a rien).
 *
 * Un profil est un jeu de reglages OptiFine (optionsof.txt) et vanilla (options.txt) qui n'agissent que sur
 * le COUT du rendu — jamais sur ce que le joueur a choisi de voir : ni la distance d'affichage, ni les
 * touches, ni la langue, ni le FOV.
 *
 * Application : au lancement, SEULEMENT si le profil choisi differe de celui deja pose (un marqueur dans
 * evergreen/ memorise le dernier). Le joueur peut donc retoucher un reglage en jeu sans que le launcher le
 * remette au prochain demarrage ; pour reappliquer, il rechoisit le profil.
 *
 * Valeurs OptiFine 1.8.9 : DynamicLights 1 rapide / 2 detaille / 3 desactive ; Rain, Trees, DroppedItems
 * 0 defaut / 1 rapide / 2 detaille / 3 (pluie) desactive ; FogType 1 rapide / 2 detaille / 3 desactive.
 */

const PROFILS = ["qualite", "equilibre", "pvp", "ultra"];

const BASE_OF = {
  qualite: {
    ofFastRender: "false", ofSmartAnimations: "false", ofRenderRegions: "false", ofShowGlErrors: "true",
    ofFastMath: "false", ofDynamicLights: "2", ofSmoothBiomes: "true", ofWeather: "true",
    ofAnimatedFire: "true", ofAnimatedPortal: "true", ofAnimatedRedstone: "true", ofAnimatedExplosion: "true",
    ofAnimatedFlame: "true", ofAnimatedSmoke: "true", ofVoidParticles: "true", ofWaterParticles: "true",
    ofPortalParticles: "true", ofDrippingWaterLava: "true", ofRainSplash: "true", ofAnimatedTerrain: "true",
    ofAnimatedTextures: "true",
  },
};
/* ofFastMath reste a "false" partout : sa table de sinus passe de 65536 a 4096 pas, et le rayon de
   visee avance alors par crans de 0,088 degre. Lunar Client le laisse eteint. */
BASE_OF.equilibre = Object.assign({}, BASE_OF.qualite, {
  ofSmartAnimations: "true", ofRenderRegions: "true", ofShowGlErrors: "false",
  ofDynamicLights: "3", ofRainSplash: "false",
});
BASE_OF.pvp = Object.assign({}, BASE_OF.equilibre, {
  ofFastRender: "true", ofSmoothBiomes: "false", ofWeather: "false",
  ofAnimatedFire: "false", ofAnimatedPortal: "false", ofAnimatedRedstone: "false", ofAnimatedExplosion: "false",
  ofAnimatedFlame: "false", ofAnimatedSmoke: "false", ofVoidParticles: "false", ofWaterParticles: "false",
  ofPortalParticles: "false", ofDrippingWaterLava: "false", ofAnimatedTerrain: "false", ofAnimatedTextures: "false",
});
BASE_OF.ultra = Object.assign({}, BASE_OF.pvp, {
  ofStars: "false", ofSunMoon: "false", ofFogType: "3", ofConnectedTextures: "1", ofRain: "3",
  ofTrees: "1", ofDroppedItems: "1", ofBetterGrass: "3", ofVignette: "1",
});

/* options.txt : valeurs vanilla. ao : 0 non, 1 minimal, 2 maximal. particles : 0 tout, 1 reduit, 2 minimal. */
const BASE_VANILLA = {
  qualite:   { useVbo: "true", ao: "2", particles: "0", entityShadows: "true",  fancyGraphics: "true",  renderClouds: "true",  mipmapLevels: "4" },
  equilibre: { useVbo: "true", ao: "1", particles: "1", entityShadows: "true",  fancyGraphics: "false", renderClouds: "false", mipmapLevels: "4" },
  pvp:       { useVbo: "true", ao: "0", particles: "2", entityShadows: "false", fancyGraphics: "false", renderClouds: "false", mipmapLevels: "2" },
  ultra:     { useVbo: "true", ao: "0", particles: "2", entityShadows: "false", fancyGraphics: "false", renderClouds: "false", mipmapLevels: "0" },
};

/* 1.21 : memes profils, dialecte de la 1.21 (booleens, nuages entre guillemets). Pas d'OptiFine.
   La 1.21.11 ne lit plus graphicsMode : elle l'a eclate en cutoutLeaves, weatherRadius et
   improvedTransparency. graphicsMode reste pour les fichiers sans numero de version (ecrits
   par la 1.8.9), que le jeu convertit a la lecture. */
const RAPIDE_121 = { graphicsMode: "0", graphicsPreset: '"custom"', cutoutLeaves: "false", weatherRadius: "5", improvedTransparency: "false" };
const DETAILLE_121 = { graphicsMode: "1", graphicsPreset: '"custom"', cutoutLeaves: "true", weatherRadius: "10", improvedTransparency: "false" };
const BASE_VANILLA_121 = {
  qualite:   { ...DETAILLE_121, ao: "true",  particles: "0", entityShadows: "true",  renderClouds: '"true"',  mipmapLevels: "4", vignette: "true" },
  equilibre: { ...RAPIDE_121, ao: "true",  particles: "1", entityShadows: "true",  renderClouds: '"false"', mipmapLevels: "4", vignette: "true" },
  pvp:       { ...RAPIDE_121, ao: "false", particles: "2", entityShadows: "false", renderClouds: '"false"', mipmapLevels: "2", vignette: "false", biomeBlendRadius: "0" },
  ultra:     { ...RAPIDE_121, ao: "false", particles: "2", entityShadows: "false", renderClouds: '"false"', mipmapLevels: "0", vignette: "false", biomeBlendRadius: "0", entityDistanceScaling: "0.5" },
};

/* Le dossier de jeu est partage : chaque version reecrit options.txt dans SON dialecte et jette les
   cles qu'elle ne connait pas. Apres une partie dans l'autre version, ces reglages-la sont perdus ;
   on les repose sans toucher a ceux que le joueur a pu changer. */
const DIALECTE_18 = { useVbo: /^(true|false)$/, ao: /^[0-2]$/, fancyGraphics: /^(true|false)$/, renderClouds: /^(true|false|fast)$/ };
const DIALECTE_121 = { ao: /^(true|false)$/, renderClouds: /^"(true|false|fast)"$/, graphicsPreset: /^"/, cutoutLeaves: /^(true|false)$/,
  weatherRadius: /^\d+$/, improvedTransparency: /^(true|false)$/, vignette: /^(true|false)$/,
  biomeBlendRadius: /^\d+$/, entityDistanceScaling: /^\d+(\.\d+)?$/ };

function reposerPerdues(gameDir, profil, dialecte) {
  let texte;
  try { texte = fs.readFileSync(path.join(gameDir, "options.txt"), "latin1"); }
  catch { return { ok: true, change: false, raison: "deja pose" }; }
  const perdues = {};
  for (const [cle, forme] of Object.entries(dialecte)) {
    if (!(cle in profil)) continue;
    const m = new RegExp("^" + cle + ":(.*)$", "m").exec(texte);
    if (!m || !forme.test(m[1].trim())) perdues[cle] = profil[cle];
  }
  /* Sans ligne « version » (fichier ecrit par la 1.8.9), la 1.21 convertit options.txt a la lecture et
     deduit feuilles, meteo et vignette de graphicsMode : absent, elle les remet en « detaille ». */
  if (profil.graphicsMode !== undefined && !/^version:/m.test(texte) && !/^graphicsMode:/m.test(texte)) {
    perdues.graphicsMode = profil.graphicsMode;
  }
  if (!Object.keys(perdues).length) return { ok: true, change: false, raison: "deja pose" };
  return OptionsJeu.poserLignes(gameDir, perdues);
}

/** Profil 1.21 : options.txt seulement, repere par un fichier a part (le dossier de jeu est partage avec la 1.8). */
function appliquer121(gameDir, nom) {
  try {
    if (!PROFILS.includes(nom)) return { ok: true, change: false, raison: "manuel" };
    if (typeof gameDir !== "string" || !gameDir) return { ok: false, error: "dossier de jeu inconnu" };
    const dossier = path.join(gameDir, "evergreen");
    const marque = path.join(dossier, "profil-perf-121");
    let pose = "";
    try { pose = fs.readFileSync(marque, "utf8").trim(); } catch { /* jamais pose */ }
    if (pose === nom) return reposerPerdues(gameDir, BASE_VANILLA_121[nom], DIALECTE_121);
    const b = OptionsJeu.poserLignes(gameDir, BASE_VANILLA_121[nom]);
    if (!b.ok) return b;
    fs.mkdirSync(dossier, { recursive: true });
    fs.writeFileSync(marque, nom);
    return { ok: true, change: true };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

/** Nos profils allumaient ofFastMath jusqu'a la 1.36.9. Eteint UNE fois : un joueur qui le rallume le garde. */
function retirerFastMath(gameDir, dossier) {
  const fait = path.join(dossier, "visee-precise");
  if (fs.existsSync(fait)) return;
  const r = OptionsJeu.poserLignes(gameDir, { ofFastMath: "false" }, "optionsof.txt");
  if (r.ok) fs.writeFileSync(fait, "1");
}

/** Applique le profil, une fois par changement. Sans OptiFine (pas d'optionsof.txt) : rien. */
function appliquer(gameDir, nom) {
  try {
    if (!PROFILS.includes(nom)) return { ok: true, change: false, raison: "manuel" };
    if (typeof gameDir !== "string" || !gameDir) return { ok: false, error: "dossier de jeu inconnu" };
    const of = path.join(gameDir, "optionsof.txt");
    if (!fs.existsSync(of)) return { ok: true, change: false, raison: "pas d'OptiFine" };
    const dossier = path.join(gameDir, "evergreen");
    const marque = path.join(dossier, "profil-perf");
    let pose = "";
    try { pose = fs.readFileSync(marque, "utf8").trim(); } catch { /* jamais pose */ }
    if (pose) retirerFastMath(gameDir, dossier);
    if (pose === nom) return reposerPerdues(gameDir, BASE_VANILLA[nom], DIALECTE_18);
    const a = OptionsJeu.poserLignes(gameDir, BASE_OF[nom], "optionsof.txt");
    if (!a.ok) return a;
    const b = OptionsJeu.poserLignes(gameDir, BASE_VANILLA[nom]);
    if (!b.ok) return b;
    fs.mkdirSync(dossier, { recursive: true });
    fs.writeFileSync(marque, nom);
    fs.writeFileSync(path.join(dossier, "visee-precise"), "1");
    return { ok: true, change: true };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

/**
 * La memoire conseillee pour Minecraft 1.8.9, en Go, selon la RAM de la machine.
 * Plus n'est pas mieux : un tas enorme allonge les pauses du ramasse-miettes.
 */
function ramConseilleeGo(physiqueGo) {
  const g = Number(physiqueGo) || 0;
  if (g <= 0) return 4;
  if (g <= 6) return 2;
  if (g <= 12) return 3;
  if (g <= 20) return 4;
  return 5;
}

module.exports = { PROFILS, appliquer, appliquer121, BASE_VANILLA_121, ramConseilleeGo, BASE_OF, BASE_VANILLA };
