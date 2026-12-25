"use strict";

const fs = require("fs");
const path = require("path");

/**
 * Le fichier `options.txt` de Minecraft, touche d'une seule main.
 *
 * ------------------------------------------------------------------------
 * Pourquoi passer par ce fichier
 * ------------------------------------------------------------------------
 *
 * La 1.8.9 n'a pas d'argument de ligne de commande pour le plein ecran —
 * `--fullscreen` est arrive bien plus tard. Le seul canal est `options.txt`,
 * que le jeu lit au demarrage et reecrit lui-meme ensuite.
 *
 * Le reglage existait pourtant dans le launcher : la case a cocher etait la,
 * la valeur etait validee, rangee dans le profil et affichee. Elle n'allait
 * simplement nulle part. Un reglage qu'on peut poser et que personne ne lit
 * est pire qu'un reglage absent : il donne l'illusion d'avoir agi.
 *
 * ------------------------------------------------------------------------
 * Ce que ce module ne fait pas
 * ------------------------------------------------------------------------
 *
 * Il ne reecrit pas le fichier : il remplace UNE ligne et laisse le reste
 * octet pour octet. `options.txt` porte les touches, le volume, la distance
 * d'affichage, la langue — des centaines de reglages que le joueur a mis du
 * temps a poser. Les recopier « proprement » serait le meilleur moyen d'en
 * perdre un.
 *
 * Il ne cree pas le fichier s'il manque, sauf pour y mettre cette seule
 * ligne : le jeu completera le reste avec ses valeurs par defaut, ce qu'il
 * fait de toute facon au premier lancement.
 */

/** Taille au-dela de laquelle on n'y touche pas : ce n'est plus un options.txt. */
const TAILLE_MAX = 1024 * 1024;

/**
 * Ecrit par fichier temporaire puis renommage.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cela manquait, et pourquoi c'est ici que ca compte le plus
 * ------------------------------------------------------------------------
 *
 * Six modules de core/ posent deja leurs fichiers ainsi — les cosmetiques,
 * le chargeur Fabric, les notifications, la sauvegarde, les shaders, le
 * skin. Celui-ci ecrivait directement, et c'est pourtant lui qui touche le
 * fichier le plus dense : l'en-tete de ce module le dit en propres termes,
 * options.txt porte « les touches, le volume, la distance d'affichage, la
 * langue — des centaines de reglages que le joueur a mis du temps a poser ».
 *
 * Le module prend grand soin de ne REMPLACER qu'une ligne pour ne pas en
 * perdre une seule. Mais une coupure pendant l'ecriture — plus de place,
 * extinction brutale, antivirus qui intervient — laissait un fichier
 * tronque, c'est-a-dire tous les reglages perdus d'un coup. Le soin apporte
 * au contenu etait annule par la facon de l'ecrire.
 *
 * Le renommage, lui, est atomique : le jeu voit soit l'ancien fichier
 * entier, soit le nouveau, jamais un fichier a moitie ecrit.
 */
function ecrireAtomique(fichier, contenu) {
  const tmp = fichier + ".tmp";
  /* latin1 : voir la lecture dans poserPleinEcran. */
  fs.writeFileSync(tmp, contenu, "latin1");
  fs.renameSync(tmp, fichier);
}

/**
 * Remplace (ou ajoute) des lignes `cle:valeur` dans options.txt, et RIEN d'autre.
 *
 * C'est la mecanique de poserPleinEcran, generalisee : memes garanties (le reste
 * du fichier octet pour octet, fin de ligne d'origine, doublons retires, ecriture
 * atomique), pour n'importe quel ensemble de cles.
 *
 * @param {string} gameDir
 * @param {Object<string,string>} lignes  cle -> valeur DEJA formatee pour le fichier
 */
function poserLignes(gameDir, lignes, nomFichier) {
  if (typeof gameDir !== "string" || !gameDir) {
    return { ok: false, error: "dossier de jeu inconnu" };
  }
  const cles = Object.keys(lignes);
  for (const c of cles) {
    if (!/^[A-Za-z0-9_.]+$/.test(c) || /[\r\n]/.test(String(lignes[c]))) {
      return { ok: false, error: "reglage invalide : " + c };
    }
  }
  const voulues = new Map(cles.map((c) => [c, c + ":" + lignes[c]]));

  const fichier = path.join(gameDir, nomFichier || "options.txt");
  let contenu = null;
  try {
    if (fs.existsSync(fichier)) {
      if (fs.statSync(fichier).size > TAILLE_MAX) {
        /* Un options.txt fait quelques kilo-octets. Au-dela, c'est autre
           chose qui porte ce nom, et on ne le modifie pas. */
        return { ok: false, error: "options.txt anormalement volumineux" };
      }
      /* latin1 : un caractere par octet. La 1.8.9 ecrit ce fichier dans
         l'encodage du systeme (Cp1252), la 1.21 en UTF-8 ; lu en utf8, un
         accent Cp1252 devenait U+FFFD et etait reecrit corrompu. Les lignes
         qu'on pose sont en ASCII, identiques dans les deux encodages. */
      contenu = fs.readFileSync(fichier, "latin1");
    }
  } catch (e) {
    return { ok: false, error: "options.txt illisible : " + String(e && e.message || e) };
  }

  if (contenu === null) {
    /* Premier lancement : on pose ces lignes, le jeu ecrira le reste. */
    try {
      fs.mkdirSync(gameDir, { recursive: true });
      ecrireAtomique(fichier, [...voulues.values()].join("\n") + "\n");
      return { ok: true, change: true, cree: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  }

  /* Le saut de ligne d'origine est conserve : un fichier en CRLF reecrit en LF
     se voit dans n'importe quel outil de comparaison. */
  const finDeLigne = contenu.includes("\r\n") ? "\r\n" : "\n";
  const lues = contenu.split(/\r?\n/);
  /* Le dernier element vide d'un fichier qui finit par un saut de ligne est
     retire, puis le saut est remis : sinon une ligne blanche par passage. */
  if (lues.length && lues[lues.length - 1] === "") lues.pop();

  /* TOUTES les occurrences, pas seulement la premiere : Minecraft lit le
     fichier dans une table, la DERNIERE occurrence gagne. On pose la valeur
     sur la premiere et on retire les suivantes. */
  const posees = new Set();
  const gardees = [];
  let change = false;
  for (const l of lues) {
    const m = /^([A-Za-z0-9_.]+)\s*:/.exec(l);
    if (!m || !voulues.has(m[1])) { gardees.push(l); continue; }
    if (posees.has(m[1])) { change = true; continue; }
    posees.add(m[1]);
    const ligne = voulues.get(m[1]);
    if (l !== ligne) change = true;
    gardees.push(ligne);
  }
  for (const [c, ligne] of voulues) {
    if (!posees.has(c)) { gardees.push(ligne); change = true; }
  }

  if (!change) return { ok: true, change: false };
  try {
    ecrireAtomique(fichier, gardees.join(finDeLigne) + finDeLigne);
    return { ok: true, change: true };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

/* Echelle d'interface : sur un grand ecran, l'echelle automatique de Minecraft vaut 4 et tout
   (inventaire, barre de vie, chat) parait enorme. On la ramene a 3 (-25 %), UNE SEULE FOIS par
   instance : un marqueur dans evergreen/ garde la trace, et le joueur reste libre de la changer
   ensuite dans les options du jeu. Ne touche pas aux joueurs deja a 1, 2 ou 3, ni aux petits
   ecrans (l'automatique y vaut deja 3 ou moins). */
const ECHELLE_UI_VERSION = 1;
function poserEchelleInterface(gameDir, hauteurEcran) {
  try {
    if (typeof gameDir !== "string" || !gameDir) return { ok: false, error: "dossier de jeu inconnu" };
    const dossier = path.join(gameDir, "evergreen");
    const marque = path.join(dossier, "gui-echelle");
    try { if (Number(fs.readFileSync(marque, "utf8")) >= ECHELLE_UI_VERSION) return { ok: true, change: false, raison: "deja pose" }; } catch { /* jamais pose */ }
    const fichier = path.join(gameDir, "options.txt");
    let actuel = 0;
    try {
      const m = /^guiScale:(\d+)\s*$/m.exec(fs.readFileSync(fichier, "utf8"));
      if (m) actuel = parseInt(m[1], 10);
    } catch { /* pas encore de options.txt : automatique */ }
    const auto = Math.floor((Number(hauteurEcran) || 0) / 240);
    const grand = actuel >= 4 || (actuel === 0 && auto >= 4);
    let change = false;
    if (grand) {
      const r = poserLignes(gameDir, { guiScale: "3" });
      if (!r.ok) return r;
      change = true;
    }
    fs.mkdirSync(dossier, { recursive: true });
    fs.writeFileSync(marque, String(ECHELLE_UI_VERSION));
    return { ok: true, change };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

/**
 * Pose `fullscreen:true|false` dans options.txt.
 *
 * @param {string} gameDir  dossier .minecraft
 * @param {boolean} actif
 * @returns {{ok: boolean, change?: boolean, error?: string}}
 */
function poserPleinEcran(gameDir, actif) {
  return poserLignes(gameDir, { fullscreen: actif === true ? "true" : "false" });
}

/* ------------------------------------------------------------------------
 * Les reglages du panneau « Options Minecraft »
 * ------------------------------------------------------------------------
 *
 * Seulement des cles dont le NOM et le FORMAT sont les memes en 1.8.9 et en
 * 1.21 : le launcher ecrit dans le fichier du jeu, il ne peut pas se tromper
 * de dialecte. Ce qui differe d'une version a l'autre (nuages, qualite
 * graphique, saut automatique...) reste dans les menus du jeu.
 *
 * Pas de copie dans config.json : options.txt est la seule source. Le jeu le
 * modifie lui-meme, une copie divergerait au premier changement en jeu.
 *
 * Le jeu REECRIT le fichier a sa fermeture : le panneau refuse donc d'ecrire
 * pendant qu'une partie est ouverte (main.js), faute de quoi le reglage serait
 * ecrase sans un mot.
 */
const REGLAGES = {
  renderDistance:    { type: "entier",   min: 2,  max: 32 },
  maxFps:            { type: "entier",   min: 10, max: 260 },          // 260 = illimite
  enableVsync:       { type: "bool" },
  fov:               { type: "degres",   min: 30, max: 110 },          // stocke (deg - 70) / 40
  guiScale:          { type: "entier",   min: 0,  max: 4 },            // 0 = auto
  gamma:             { type: "reel",     min: 0,  max: 1 },
  /* Huit decimales : reprendre 0.26056337 de Lunar en l'arrondissant ne donnerait pas la meme rotation. */
  mouseSensitivity:  { type: "reel",     min: 0,  max: 1, decimales: 8 },
  soundCategory_master: { type: "reel",  min: 0,  max: 1 },
  bobView:           { type: "bool" },                                 // « viewBobbing » etait une cle morte : le fichier dit bobView
  fullscreen:        { type: "bool" },
  simulationDistance: { type: "entier",  min: 5,  max: 32 },           // 1.18+
  /* Nuages : « true », « fast » ou « false » (entre guillemets depuis la 1.19). */
  renderClouds:      { type: "texte",    re: /^"?(true|false|fast)"?$/ },
  entityShadows:     { type: "bool" },
  showSubtitles:     { type: "bool" },
  particles:         { type: "entier",   min: 0,  max: 2 },            // 0 tout, 1 reduit, 2 minimal

  /* ---- Video ---- */
  graphicsMode:      { type: "entier",   min: 0,  max: 2 },            // 1.16+ : rapide, detaille, fabuleux
  fancyGraphics:     { type: "bool" },                                 // avant la 1.16
  ao:                { type: "ao" },                                   // 0-2 avant la 1.14, booleen apres
  mipmapLevels:      { type: "entier",   min: 0,  max: 4 },
  biomeBlendRadius:  { type: "entier",   min: 0,  max: 7 },
  entityDistanceScaling: { type: "reel", min: 0.5, max: 5 },
  attackIndicator:   { type: "entier",   min: 0,  max: 2 },            // 0 non, 1 viseur, 2 barre
  /* ---- Son ---- */
  soundCategory_music:   { type: "reel", min: 0,  max: 1 },
  soundCategory_record:  { type: "reel", min: 0,  max: 1 },
  soundCategory_weather: { type: "reel", min: 0,  max: 1 },
  soundCategory_block:   { type: "reel", min: 0,  max: 1 },
  soundCategory_hostile: { type: "reel", min: 0,  max: 1 },
  soundCategory_neutral: { type: "reel", min: 0,  max: 1 },
  soundCategory_player:  { type: "reel", min: 0,  max: 1 },
  soundCategory_ambient: { type: "reel", min: 0,  max: 1 },
  soundCategory_voice:   { type: "reel", min: 0,  max: 1 },
  /* ---- Controles ---- */
  invertYMouse:      { type: "bool" },
  mouseWheelSensitivity: { type: "reel", min: 0.01, max: 10 },
  rawMouseInput:     { type: "bool" },
  discrete_mouse_scroll: { type: "bool" },
  touchscreen:       { type: "bool" },
  autoJump:          { type: "bool" },
  toggleCrouch:      { type: "bool" },
  toggleSprint:      { type: "bool" },
  /* ---- Chat ---- */
  chatVisibility:    { type: "entier",   min: 0,  max: 2 },            // 0 tout, 1 commandes, 2 masque
  chatColors:        { type: "bool" },
  chatLinks:         { type: "bool" },
  chatLinksPrompt:   { type: "bool" },
  autoSuggestions:   { type: "bool" },
  chatOpacity:       { type: "reel",     min: 0,  max: 1 },
  chatScale:         { type: "reel",     min: 0,  max: 1 },
  chatWidth:         { type: "reel",     min: 0,  max: 1 },
  chatHeightFocused: { type: "reel",     min: 0,  max: 1 },
  chatHeightUnfocused: { type: "reel",   min: 0,  max: 1 },
  textBackgroundOpacity: { type: "reel", min: 0,  max: 1 },
  /* ---- Accessibilite ---- */
  narrator:          { type: "entier",   min: 0,  max: 3 },
  highContrast:      { type: "bool" },
  hideLightningFlashes: { type: "bool" },
  darkMojangStudiosBackground: { type: "bool" },
  panoramaScrollSpeed: { type: "reel",   min: 0,  max: 1 },
  screenEffectScale: { type: "reel",     min: 0,  max: 1 },
  fovEffectScale:    { type: "reel",     min: 0,  max: 1 },
  glintStrength:     { type: "reel",     min: 0,  max: 1 },            // 0 = plus de brillance d'enchantement
  glintSpeed:        { type: "reel",     min: 0,  max: 1 },
  /* ---- Interface et divers ---- */
  lang:              { type: "texte",    re: /^[A-Za-z]{2,3}_[A-Za-z]{2,3}$/ },
  forceUnicodeFont:  { type: "bool" },
  advancedItemTooltips: { type: "bool" },
  pauseOnLostFocus:  { type: "bool" },
  heldItemTooltips:  { type: "bool" },
  reducedDebugInfo:  { type: "bool" },
  realmsNotifications: { type: "bool" },
};

/** Un flottant tel que Java l'ecrit : « 0.5 », « 1.0 », jamais « 1 » ni « 0.30000001 ». */
function ecrireReel(x, decimales = 4) {
  const n = Number(x.toFixed(decimales));
  /* Sous un millionieme, JavaScript ecrirait « 1e-7 ». */
  const s = n !== 0 && Math.abs(n) < 1e-6 ? "0.0" : String(n);
  return s.includes(".") ? s : s + ".0";
}

/** Valide une valeur du panneau et rend la ligne a ecrire, ou null. */
function formater(cle, v) {
  const r = REGLAGES[cle];
  if (!r) return null;
  if (r.type === "bool") return typeof v === "boolean" ? String(v) : null;
  /* « ao » : un entier 0-2 dans les anciennes versions, un booleen dans les recentes. */
  if (r.type === "ao") {
    if (typeof v === "boolean") return String(v);
    return Number.isInteger(v) && v >= 0 && v <= 2 ? String(v) : null;
  }
  if (r.type === "texte") return typeof v === "string" && r.re.test(v) ? v : null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < r.min || v > r.max) return null;
  if (r.type === "entier") return Number.isInteger(v) ? String(v) : null;
  if (r.type === "degres") return ecrireReel((Math.round(v) - 70) / 40);
  return ecrireReel(v, r.decimales);
}

/** Pose plusieurs reglages du panneau. Une valeur invalide fait tout refuser. */
function poserOptions(gameDir, patch) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    return { ok: false, error: "demande invalide" };
  }
  const lignes = {};
  for (const [cle, v] of Object.entries(patch)) {
    const l = formater(cle, v);
    if (l === null) return { ok: false, error: "valeur refusee pour " + cle };
    lignes[cle] = l;
  }
  if (!Object.keys(lignes).length) return { ok: true, change: false };
  return poserLignes(gameDir, lignes);
}

/**
 * Les valeurs actuelles, au format du panneau (degres pour le champ de vision).
 * Une cle absente du fichier est absente du resultat : le panneau y met la
 * valeur par defaut du jeu, il n'invente rien.
 */
function lireOptions(gameDir) {
  const fichier = path.join(gameDir || "", "options.txt");
  let contenu;
  try {
    if (fs.statSync(fichier).size > TAILLE_MAX) return { ok: false, error: "options.txt anormalement volumineux" };
    contenu = fs.readFileSync(fichier, "latin1");
  } catch (e) {
    if (e && e.code === "ENOENT") return { ok: true, valeurs: {}, existe: false };
    return { ok: false, error: "options.txt illisible" };
  }
  const valeurs = {};
  for (const l of contenu.split(/\r?\n/)) {
    const m = /^([A-Za-z0-9_.]+):(.*)$/.exec(l);
    if (!m || !REGLAGES[m[1]]) continue;
    const r = REGLAGES[m[1]];
    const brut = m[2].trim().replace(/^"|"$/g, "");
    let v;
    if (r.type === "bool") { if (brut === "true" || brut === "false") v = brut === "true"; }
    else if (r.type === "ao") {
      if (brut === "true" || brut === "false") v = brut === "true";
      else if (/^[0-2]$/.test(brut)) v = Number(brut);
    } else if (r.type === "texte") { if (r.re.test(brut)) v = brut; }
    else {
      const n = Number(brut);
      if (Number.isFinite(n)) v = r.type === "degres" ? Math.round(n * 40 + 70) : n;
    }
    /* Valeur du jeu hors des bornes du panneau (edition a la main) : ignoree. */
    if (v === undefined) continue;
    if (typeof v === "number" && (v < r.min || v > r.max)) continue;
    valeurs[m[1]] = v;      // la derniere occurrence gagne, comme dans le jeu
  }
  return { ok: true, valeurs, existe: true };
}

module.exports = { poserEchelleInterface, poserPleinEcran, poserLignes, poserOptions, lireOptions, REGLAGES, TAILLE_MAX };
