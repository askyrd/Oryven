/**
 * runtime.js — installation automatique du runtime Java.
 *
 * Chaque version de Minecraft declare elle-meme le Java dont elle a besoin,
 * dans le champ javaVersion de son fichier de version :
 *
 *   "javaVersion": { "component": "java-runtime-delta", "majorVersion": 21 }
 *
 * Mojang publie ces runtimes et le launcher officiel les telecharge de la
 * meme facon. On lit donc le composant demande, on le recupere depuis les
 * serveurs Mojang, et le joueur n'a rien a installer.
 *
 * Correspondance des composants (pour reference) :
 *   jre-legacy ............ Java 8   — 1.8 a 1.16
 *   java-runtime-alpha .... Java 16  — 1.17
 *   java-runtime-beta ..... Java 17  — 1.17.1 a 1.18-pre1
 *   java-runtime-gamma .... Java 17  — 1.18 a 1.20.4
 *   java-runtime-delta .... Java 21  — 1.20.5 et suivantes
 *   java-runtime-epsilon .. Java 25  — versions les plus recentes
 *
 * Rien n'est code en dur : le composant vient du fichier de version, ce qui
 * couvre automatiquement les composants futurs.
 */

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");

/* Manifeste racine des runtimes. Meme adresse que celle utilisee par le
   launcher officiel de Mojang. */
const ALL_RUNTIMES_URL =
  "https://launchermeta.mojang.com/v1/products/java-runtime/" +
  "2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json";

/* Nombre de telechargements simultanes. Un JRE compte plus d'un millier de
   fichiers : en serie l'installation serait interminable, mais ouvrir une
   connexion par fichier ferait tomber les limites du serveur. */
const PARALLEL = 8;

/* ------------------------------------------------------------------ */
/* Systeme                                                             */
/* ------------------------------------------------------------------ */

/**
 * Cle systeme utilisee par Mojang, avec ses replis.
 * Sur Apple Silicon, Java 8 n'existe pas en natif : le launcher officiel
 * utilise la version Intel via Rosetta. Meme logique sur Windows ARM.
 */
function osKeys() {
  const arch = process.arch;
  switch (process.platform) {
    case "win32":
      if (arch === "arm64") return ["windows-arm64", "windows-x64", "windows-x86"];
      if (arch === "x64")   return ["windows-x64", "windows-x86"];
      return ["windows-x86"];
    case "darwin":
      if (arch === "arm64") return ["mac-os-arm64", "mac-os"];
      return ["mac-os"];
    case "linux":
      /* Pas d'emulation sous Linux : un Java i386 ou x64 ne demarre pas sur
         un ARM. On ne propose donc que la cle de l'architecture reelle ;
         Mojang ne publiant rien pour linux-arm64, l'erreur qui suit
         (« ne publie pas ... ») invite a installer Java a la main, plutot
         que d'installer un runtime 32 bits inutilisable. */
      if (arch === "x64")   return ["linux"];
      if (arch === "ia32")  return ["linux-i386"];
      if (arch === "arm64") return ["linux-arm64"];
      return [];
    default:
      return [];
  }
}

/* ------------------------------------------------------------------ */
/* Installation                                                        */
/* ------------------------------------------------------------------ */

/**
 * Repere l'executable Java dans la liste des fichiers du manifeste.
 * On le deduit du manifeste plutot que de le coder en dur : l'arborescence
 * differe selon le systeme (bin/javaw.exe sous Windows, mais
 * jre.bundle/Contents/Home/bin/java sous macOS).
 */
function pickJavaBinary(files) {
  const names = Object.keys(files);
  const wanted = process.platform === "win32"
    ? ["bin/javaw.exe", "bin/java.exe"]
    : ["bin/java"];

  for (const suffix of wanted) {
    // Le chemin le plus court gagne : c'est le binaire principal, pas une
    // copie enfouie dans un sous-repertoire.
    const hits = names
      .filter((n) => n === suffix || n.endsWith("/" + suffix))
      .filter((n) => files[n].type === "file")
      .sort((a, b) => a.length - b.length);
    if (hits.length) return hits[0];
  }
  return null;
}

/**
 * Resout un chemin issu du manifeste, en garantissant qu'il reste sous la
 * racine.
 *
 * Les noms de fichiers viennent d'un document distant. Les passer tels quels
 * a path.join permet a un nom contenant « ../ » d'ecrire hors du dossier de
 * destination — jusqu'a n'importe quel emplacement du disque accessible a
 * l'utilisateur.
 *
 * La liste blanche d'hotes rend l'exploitation difficile, mais elle ne la
 * rend pas impossible : un manifeste altere chez Mojang, ou une redirection
 * mal maitrisee, suffirait. Verifier le chemin resolu coute une comparaison
 * de chaine et ferme la porte entierement.
 *
 * @returns {string|null} chemin absolu sur, ou null si le nom sort de la racine
 */
function safeJoin(root, name) {
  // Un nom absolu, ou contenant une remontee, n'a rien a faire dans un
  // manifeste de runtime : ce sont toujours des chemins relatifs simples.
  if (typeof name !== "string" || !name) return null;
  if (path.isAbsolute(name)) return null;

  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, name);

  // On compare avec le separateur pour eviter qu'un dossier voisin dont le
  // nom commence pareil — « runtime-evil » a cote de « runtime » — passe le
  // controle.
  if (resolved !== resolvedRoot && !resolved.startsWith(resolvedRoot + path.sep)) {
    return null;
  }
  return resolved;
}

/** Execute les taches par lots pour limiter les connexions simultanees. */
async function pool(items, limit, worker) {
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const i = index++;
      await worker(items[i], i);
    }
  });
  await Promise.all(runners);
}

/**
 * Garantit la presence du runtime demande et renvoie le chemin de l'executable.
 *
 * @param {object}   deps            getJson / ensureFile / assertHost de launcher.js
 * @param {string}   dataDir         dossier de donnees du launcher
 * @param {string}   component       ex. "java-runtime-delta"
 * @param {function} onProgress      ({ pct, label })
 * @returns {Promise<{bin: string, version: string, managed: true}>}
 */
async function ensureRuntime(deps, dataDir, component, onProgress) {
  const { getJson, ensureFile } = deps;
  const report = (pct, label) => onProgress && onProgress({ pct, label });

  /* Le composant vient du fichier de version, donc d'un document distant,
     et devient un nom de dossier : « ../ » y ecrirait hors du dossier des
     runtimes. Les composants de Mojang n'emploient que ces caracteres. */
  if (!composantValide(component)) {
    throw new Error("Composant Java invalide dans le fichier de version.");
  }

  const keys = osKeys();
  if (!keys.length) {
    throw new Error("Systeme non pris en charge pour l'installation automatique de Java.");
  }

  report(1, "Recherche du runtime Java " + component + "...");
  const all = await getJson(ALL_RUNTIMES_URL);

  /* Selection de la variante : cle systeme principale, puis replis. */
  let entry = null;
  let usedKey = null;
  for (const k of keys) {
    const list = all[k] && all[k][component];
    if (Array.isArray(list) && list.length && list[0].manifest) {
      entry = list[0];
      usedKey = k;
      break;
    }
  }

  if (!entry) {
    throw new Error(
      "Mojang ne publie pas " + component + " pour ce systeme (" +
      process.platform + "/" + process.arch + "). " +
      "Installe Java manuellement, puis renseigne le chemin dans les options."
    );
  }

  const versionName = (entry.version && entry.version.name) || "?";

  /* Arborescence identique a celle du launcher officiel, ce qui permet de
     partager l'installation si elle existe deja. */
  const root = path.join(dataDir, "runtime", component, usedKey, component);
  const stamp = path.join(dataDir, "runtime", component, usedKey, component + ".evergreen.json");

  /* Deja installe ? On se fie a l'empreinte du manifeste : si elle n'a pas
     bouge et que le binaire est la, inutile de revalider un millier de
     fichiers a chaque lancement. */
  if (fs.existsSync(stamp)) {
    try {
      const prev = JSON.parse(fs.readFileSync(stamp, "utf8"));
      if (prev.manifestSha1 === entry.manifest.sha1 && prev.bin && fs.existsSync(prev.bin)) {
        report(6, "Runtime Java " + versionName + " deja installe.");
        return { bin: prev.bin, version: versionName, managed: true };
      }
    } catch { /* marqueur illisible : on reinstalle */ }
  }

  report(2, "Telechargement du runtime Java " + versionName + "...");
  const manifest = await getJson(entry.manifest.url);
  const files = manifest.files || {};
  const names = Object.keys(files);
  if (!names.length) throw new Error("Manifeste du runtime Java vide.");

  const binRel = pickJavaBinary(files);
  if (!binRel) throw new Error("Executable Java introuvable dans le manifeste.");

  /* 1. Repertoires d'abord, pour que les fichiers aient ou atterrir. */
  let rejected = 0;
  for (const name of names) {
    if (files[name].type !== "directory") continue;
    const dir = safeJoin(root, name);
    if (!dir) { rejected++; continue; }
    fs.mkdirSync(dir, { recursive: true });
  }

  /* 2. Fichiers. On prend la variante "raw" : Mojang propose aussi une
        version compressee en LZMA, mais la decompresser demanderait une
        dependance externe pour un gain de bande passante seulement. */
  const toDownload = names.filter(
    (n) => files[n].type === "file" && files[n].downloads && files[n].downloads.raw
  );

  let done = 0;
  let lastPct = -1;

  await pool(toDownload, PARALLEL, async (name) => {
    const f = files[name];
    const raw = f.downloads.raw;
    const dest = safeJoin(root, name);
    if (!dest) {
      // Un chemin qui sort de la racine est ignore, pas fatal : le reste du
      // runtime peut etre parfaitement legitime.
      rejected++;
      return;
    }

    fs.mkdirSync(path.dirname(dest), { recursive: true });
    await ensureFile(raw.url, dest, raw.sha1, raw.size);

    /* Bit d'execution : sans lui, le binaire Java ne demarre pas sous
       macOS et Linux. */
    if (f.executable && process.platform !== "win32") {
      try { fs.chmodSync(dest, 0o755); } catch { /* systeme de fichiers sans permissions */ }
    }

    done++;
    /* Progression bornee a 5-90 % : le lancement du jeu occupe le reste.
       On ne signale qu'aux changements de pourcentage entier, sinon un
       millier de messages traversent le pont IPC. */
    const pct = 5 + Math.round((done / toDownload.length) * 85);
    if (pct !== lastPct) {
      lastPct = pct;
      report(pct, "Installation de Java " + versionName + " (" + done + "/" + toDownload.length + ")");
    }
  });

  /* 3. Liens symboliques, apres les fichiers pour que les cibles existent. */
  for (const name of names) {
    const f = files[name];
    if (f.type !== "link" || !f.target) continue;
    const dest = safeJoin(root, name);
    if (!dest) { rejected++; continue; }

    // La cible du lien doit elle aussi rester sous la racine : un lien
    // pointant vers /etc/passwd exposerait ce fichier sous le dossier du
    // runtime.
    const linkTarget = safeJoin(path.dirname(dest), f.target);
    if (!linkTarget) { rejected++; continue; }

    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (fs.existsSync(dest) || fs.lstatSync(dest, { throwIfNoEntry: false })) {
        fs.rmSync(dest, { force: true });
      }
      fs.symlinkSync(f.target, dest);
    } catch {
      /* Sous Windows, creer un lien symbolique demande des droits eleves.
         On recopie la cible : plus lourd, mais fonctionnel sans elevation. */
      try {
        const src = path.resolve(path.dirname(dest), f.target);
        if (fs.existsSync(src) && fs.statSync(src).isFile()) fs.copyFileSync(src, dest);
      } catch { /* lien non essentiel */ }
    }
  }

  if (rejected) {
    // Signale sans faire echouer : le runtime peut etre utilisable malgre
    // quelques entrees ecartees, et un message vaut mieux qu'un silence.
    console.warn("[EverGreen] " + rejected + " entree(s) du manifeste Java ecartee(s) : "
               + "chemin hors du dossier de destination.");
  }

  const bin = safeJoin(root, binRel);
  if (!bin) throw new Error("Chemin d'executable invalide dans le manifeste.");
  if (!fs.existsSync(bin)) {
    throw new Error("Installation de Java incomplete : " + binRel + " est absent.");
  }
  if (process.platform !== "win32") {
    try { fs.chmodSync(bin, 0o755); } catch { /* ignore */ }
  }

  fs.writeFileSync(stamp, JSON.stringify({
    component,
    osKey: usedKey,
    version: versionName,
    manifestSha1: entry.manifest.sha1,
    files: toDownload.length,
    bin,
    installedAt: new Date().toISOString(),
  }, null, 2));

  report(92, "Java " + versionName + " installe.");
  return { bin, version: versionName, managed: true };
}

function composantValide(component) {
  return typeof component === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(component);
}

/** Renvoie l'installation geree pour ce composant, si elle existe deja. */
function installedRuntime(dataDir, component) {
  if (!composantValide(component)) return null;
  for (const k of osKeys()) {
    const stamp = path.join(dataDir, "runtime", component, k, component + ".evergreen.json");
    try {
      const prev = JSON.parse(fs.readFileSync(stamp, "utf8"));
      if (prev.bin && fs.existsSync(prev.bin)) {
        return { bin: prev.bin, version: prev.version, managed: true };
      }
    } catch { /* pas installe */ }
  }
  return null;
}

/** Liste les runtimes geres presents sur la machine, pour l'ecran Options. */
function listInstalled(dataDir) {
  const base = path.join(dataDir, "runtime");
  const out = [];
  let comps;
  try { comps = fs.readdirSync(base); } catch { return out; }

  for (const comp of comps) {
    const found = installedRuntime(dataDir, comp);
    if (found) out.push({ component: comp, version: found.version, bin: found.bin });
  }
  return out;
}

/** Espace occupe par les runtimes geres, en octets. */
function diskUsage(dataDir) {
  const base = path.join(dataDir, "runtime");
  let total = 0;
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) { try { total += fs.statSync(p).size; } catch { /* ignore */ } }
    }
  };
  walk(base);
  return total;
}

module.exports = {
  ensureRuntime,
  installedRuntime,
  listInstalled,
  diskUsage,
  osKeys,
  safeJoin,
  ALL_RUNTIMES_URL,
};
