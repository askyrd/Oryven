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
BASE_OF.equilibre = Object.assign({}, BASE_OF.qualite, {
  ofSmartAnimations: "true", ofRenderRegions: "true", ofShowGlErrors: "false", ofFastMath: "true",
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

/* 1.21 : memes profils, dialecte de la 1.21 (booleens, graphicsMode, nuages entre guillemets). Pas d'OptiFine. */
const BASE_VANILLA_121 = {
  qualite:   { graphicsMode: "1", ao: "true",  particles: "0", entityShadows: "true",  cloudRenderMode: '"true"',  mipmapLevels: "4", vignette: "true" },
  equilibre: { graphicsMode: "0", ao: "true",  particles: "1", entityShadows: "true",  cloudRenderMode: '"false"', mipmapLevels: "4", vignette: "true" },
  pvp:       { graphicsMode: "0", ao: "false", particles: "2", entityShadows: "false", cloudRenderMode: '"false"', mipmapLevels: "2", vignette: "false", biomeBlendRadius: "0" },
  ultra:     { graphicsMode: "0", ao: "false", particles: "2", entityShadows: "false", cloudRenderMode: '"false"', mipmapLevels: "0", vignette: "false", biomeBlendRadius: "0", entityDistanceScaling: "0.5" },
};

/** Profil 1.21 : options.txt seulement, repere par un fichier a part (le dossier de jeu est partage avec la 1.8). */
function appliquer121(gameDir, nom) {
  try {
    if (!PROFILS.includes(nom)) return { ok: true, change: false, raison: "manuel" };
    if (typeof gameDir !== "string" || !gameDir) return { ok: false, error: "dossier de jeu inconnu" };
    const dossier = path.join(gameDir, "evergreen");
    const marque = path.join(dossier, "profil-perf-121");
    try { if (fs.readFileSync(marque, "utf8").trim() === nom) return { ok: true, change: false, raison: "deja pose" }; } catch { /* jamais pose */ }
    const b = OptionsJeu.poserLignes(gameDir, BASE_VANILLA_121[nom]);
    if (!b.ok) return b;
    fs.mkdirSync(dossier, { recursive: true });
    fs.writeFileSync(marque, nom);
    return { ok: true, change: true };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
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
    try { if (fs.readFileSync(marque, "utf8").trim() === nom) return { ok: true, change: false, raison: "deja pose" }; } catch { /* jamais pose */ }
    const a = OptionsJeu.poserLignes(gameDir, BASE_OF[nom], "optionsof.txt");
    if (!a.ok) return a;
    const b = OptionsJeu.poserLignes(gameDir, BASE_VANILLA[nom]);
    if (!b.ok) return b;
    fs.mkdirSync(dossier, { recursive: true });
    fs.writeFileSync(marque, nom);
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
