"use strict";

/**
 * Les reglages de souris que Lunar Client utilise sur ce PC, en lecture seule.
 *
 * Lunar lance le jeu dans le dossier note dans son launcher.json (par defaut .minecraft) : la
 * sensibilite y est dans options.txt, comme dans le jeu d'origine. On rend la valeur EXACTE du
 * fichier, pas le pourcentage affiche : 0.26056337 et 0.2606 s'affichent pareil et ne tournent pas
 * pareil.
 *
 * Rien n'est ecrit chez Lunar, et aucun autre fichier n'est ouvert (comptes et jetons compris).
 */

const fs = require("fs");
const os = require("os");
const path = require("path");

const TAILLE_MAX = 1024 * 1024;

function lire(fichier) {
  try {
    const s = fs.statSync(fichier);
    if (!s.isFile() || s.size > TAILLE_MAX) return null;
    return fs.readFileSync(fichier, "latin1");
  } catch { return null; }
}

function valeur(texte, cle) {
  let v = null;
  for (const l of String(texte || "").split(/\r?\n/)) if (l.startsWith(cle + ":")) v = l.slice(cle.length + 1).trim();
  return v;
}

/**
 * @param {{ maison?: string, appData?: string }} [ou]  remplace les dossiers du systeme (tests)
 * @returns {{ installe: boolean, sensibilite?: number, fov?: number, brut?: boolean|null }}
 */
function lireLunar(ou = {}) {
  const maison = ou.maison || os.homedir();
  const appData = ou.appData || process.env.APPDATA || path.join(maison, "AppData", "Roaming");
  const reglages = lire(path.join(maison, ".lunarclient", "settings", "launcher.json"));
  if (reglages === null) return { installe: false };

  let dossier = path.join(appData, ".minecraft");
  try {
    const d = JSON.parse(reglages).settings.gameDirectory;
    if (typeof d === "string" && path.isAbsolute(d) && !d.startsWith("\\\\")) dossier = d;
  } catch { /* fichier d'une autre forme : le dossier par defaut */ }

  const options = lire(path.join(dossier, "options.txt"));
  if (options === null) return { installe: true };
  const r = { installe: true };
  const s = Number(valeur(options, "mouseSensitivity") || NaN);
  if (Number.isFinite(s) && s >= 0 && s <= 1) r.sensibilite = s;
  const f = Number(valeur(options, "fov") || NaN);
  if (Number.isFinite(f) && f >= -1 && f <= 1) r.fov = Math.round(f * 40 + 70);
  /* L'option « Raw Mouse Input » de Lunar, qu'il range a part. */
  const b = /"rawMouseInput"\s*:\s*"?(true|false)"?/.exec(lire(path.join(dossier, "optionsLC.txt")) || "");
  r.brut = b ? b[1] === "true" : null;
  return r;
}

module.exports = { lireLunar };
