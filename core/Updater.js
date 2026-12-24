"use strict";

/**
 * Mise a jour differentielle et signee du launcher.
 *
 * ------------------------------------------------------------------------
 * Le principe
 * ------------------------------------------------------------------------
 *
 * Le dossier d'une version (l'executable, app.asar, les dlls, les assets) est
 * decoupe en blocs de 256 Kio. Un MANIFESTE liste chaque fichier, ses blocs
 * (empreinte SHA-256, position et taille dans la charge utile compressee) et
 * l'empreinte du fichier entier. Le manifeste est SIGNE (Ed25519) : le launcher
 * n'installe que ce qui correspond a une signature qu'il sait verifier avec
 * la cle publique qu'il porte.
 *
 * Le launcher compare, bloc par bloc, ce qu'il a deja sur le disque avec ce
 * que dit le manifeste, et ne telecharge que les blocs qui manquent. Passer
 * de 1.4.0 a 1.4.1 coute quelques Mo, pas les 200 Mo de l'executable : le
 * moindre changement d'app.asar modifie l'empreinte gravee dans l'exe, mais
 * ne change que quelques blocs de celui-ci.
 *
 * ------------------------------------------------------------------------
 * Pourquoi une signature maison alors que l'exe n'est pas signe
 * ------------------------------------------------------------------------
 *
 * Telecharger puis lancer ce qu'une reponse reseau designe donnerait la
 * machine du joueur a qui prendrait la main sur cette reponse. La signature
 * Authenticode (SignPath) authentifie l'executable aupres de Windows ; celle-ci
 * authentifie la MISE A JOUR aupres du launcher, et n'attend pas la premiere.
 * La cle privee reste hors du depot (secret de la CI). Un manifeste vole ou
 * rejoue d'une version plus ancienne est refuse : la version doit etre
 * strictement plus recente que celle installee.
 *
 * ------------------------------------------------------------------------
 * Ce que ce module garantit
 * ------------------------------------------------------------------------
 *
 *   - rien n'est installe sans signature valide ;
 *   - chaque bloc est verifie apres decompression, puis chaque fichier en
 *     entier : un transfert corrompu ou tronque est refuse ;
 *   - tout est assemble dans un dossier a part ; le fichier `pret.json` n'est
 *     ecrit qu'une fois TOUT verifie, et l'installation le exige : une version
 *     telechargee a moitie ne peut pas etre appliquee ;
 *   - un telechargement interrompu reprend la ou il s'est arrete (les blocs
 *     verifies sont gardes) ;
 *   - l'application remplace les fichiers un a un en gardant l'ancien, et
 *     remet tout en place au moindre echec (voir ecrireScriptApplication).
 *
 * Ce module n'ouvre aucune fenetre et se teste seul, sous Node comme sous
 * Electron.
 */

/* Sous Electron, le `fs` ordinaire prend tout fichier `.asar` pour un DOSSIER.
   Un app.asar laisse par une preparation precedente ne pouvait plus etre efface
   (« rm returned EISDIR ») : la mise a jour echouait a chaque essai, pour
   toujours. Et l'app.asar installe, illisible comme fichier, etait retelecharge
   en entier a chaque version. `original-fs` est le `fs` sans cette magie. Tout
   ce qui touche au dossier de preparation DOIT passer par ce module : un seul
   acces par le `fs` d'Electron garde l'archive ouverte, donc verrouillee. */
const fs = process.versions.electron ? require("original-fs") : require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");
const http = require("http");
const https = require("https");
const { spawn } = require("child_process");

const FORMAT = 1;
const TAILLE_BLOC = 256 * 1024;
const MAX_FICHIERS = 5000;
const MAX_TAILLE_FICHIER = 2 * 1024 * 1024 * 1024;
const MAX_MANIFESTE = 8 * 1024 * 1024;
const NOM_MANIFESTE_INSTALLE = ".oryven-manifest.json";

/* Prefixe DER d'une cle publique Ed25519 (SubjectPublicKeyInfo) : la cle brute
   de 32 octets s'y ajoute. */
const SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex");

class ErreurMaj extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = "ErreurMaj";
    this.code = code;
  }
}

const sha256Hex = (octets) => crypto.createHash("sha256").update(octets).digest("hex");

/** Compare deux versions « x.y.z ». Rend -1, 0 ou 1. */
function comparerVersions(a, b) {
  const na = String(a || "").split(".").map((n) => parseInt(n, 10) || 0);
  const nb = String(b || "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(na.length, nb.length); i++) {
    const d = (na[i] || 0) - (nb[i] || 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/* ------------------------------------------------------------------------ */
/* Signature                                                                 */
/* ------------------------------------------------------------------------ */

function clePubliqueDepuisHex(hex) {
  if (!/^[0-9a-f]{64}$/i.test(String(hex || ""))) {
    throw new ErreurMaj("cle_invalide", "Cle publique de mise a jour illisible.");
  }
  return crypto.createPublicKey({
    key: Buffer.concat([SPKI_ED25519, Buffer.from(hex, "hex")]),
    format: "der",
    type: "spki",
  });
}

/** Vrai si `signatureB64` est la signature Ed25519 de `octets` par la cle donnee. */
function verifierSignature(octets, signatureB64, clePubliqueHex) {
  const signature = Buffer.from(String(signatureB64 || "").trim(), "base64");
  if (signature.length !== 64) return false;
  try {
    return crypto.verify(null, octets, clePubliqueDepuisHex(clePubliqueHex), signature);
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------------ */
/* Manifeste                                                                 */
/* ------------------------------------------------------------------------ */

const SEGMENT_SUR = /^[A-Za-z0-9._+-][A-Za-z0-9._+ -]*$/;
const NOMS_RESERVES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/**
 * Un chemin du manifeste doit rester DANS le dossier d'installation et ne
 * contenir aucun caractere que le script d'application (cmd.exe) interpreterait.
 * C'est la seule barriere entre un manifeste signe malencontreux et l'ecriture
 * hors du dossier : on ne s'en remet pas a la signature seule.
 */
function cheminSur(p) {
  if (typeof p !== "string" || !p || p.length > 240) return false;
  if (p.startsWith("/") || p.endsWith("/")) return false;
  for (const seg of p.split("/")) {
    if (!SEGMENT_SUR.test(seg) || seg === "." || seg === "..") return false;
    if (/[ .]$/.test(seg)) return false;
    if (NOMS_RESERVES.test(seg)) return false;
  }
  return true;
}

const estHex64 = (v) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
const estEntier = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;

function validerManifeste(m) {
  const bad = (msg) => { throw new ErreurMaj("manifeste_invalide", "Manifeste invalide : " + msg); };
  if (!m || typeof m !== "object" || Array.isArray(m)) bad("pas un objet");
  if (m.format !== FORMAT) bad("format " + m.format + " inconnu");
  if (typeof m.version !== "string" || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(m.version)) bad("version");
  if (m.minimum !== undefined && (typeof m.minimum !== "string" || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(m.minimum))) bad("minimum");
  if (m.tailleBloc !== TAILLE_BLOC) bad("taille de bloc");
  if (!m.charge || typeof m.charge !== "object" || !estEntier(m.charge.taille, 8 * 1024 * 1024 * 1024)) bad("charge utile");
  if (!Array.isArray(m.fichiers) || m.fichiers.length === 0 || m.fichiers.length > MAX_FICHIERS) bad("liste de fichiers");

  const vus = new Set();
  for (const f of m.fichiers) {
    if (!f || typeof f !== "object") bad("entree");
    if (!cheminSur(f.chemin)) bad("chemin refuse : " + String(f && f.chemin).slice(0, 80));
    const cle = f.chemin.toLowerCase();
    if (vus.has(cle)) bad("chemin en double : " + f.chemin);
    vus.add(cle);
    if (!estEntier(f.taille, MAX_TAILLE_FICHIER)) bad("taille de " + f.chemin);
    if (!estHex64(f.sha256)) bad("empreinte de " + f.chemin);
    if (!Array.isArray(f.blocs)) bad("blocs de " + f.chemin);
    let somme = 0;
    f.blocs.forEach((b, i) => {
      if (!b || !estHex64(b.h)) bad("bloc " + i + " de " + f.chemin);
      if (!estEntier(b.r, TAILLE_BLOC) || b.r === 0) bad("taille brute du bloc " + i + " de " + f.chemin);
      if (!estEntier(b.o, m.charge.taille) || !estEntier(b.c, TAILLE_BLOC + 1024) || b.c === 0) bad("position du bloc " + i + " de " + f.chemin);
      if (b.o + b.c > m.charge.taille) bad("bloc " + i + " de " + f.chemin + " hors de la charge utile");
      if (b.z !== 0 && b.z !== 1) bad("mode du bloc " + i + " de " + f.chemin);
      if (b.z === 0 && b.c !== b.r) bad("bloc stocke de taille incoherente");
      if (i < f.blocs.length - 1 && b.r !== TAILLE_BLOC) bad("bloc intermediaire incomplet dans " + f.chemin);
      somme += b.r;
    });
    if (somme !== f.taille) bad("la somme des blocs de " + f.chemin + " ne fait pas sa taille");
  }
  return m;
}

/**
 * Verifie la signature PUIS lit le manifeste. L'ordre compte : on ne parse pas
 * un JSON dont l'origine n'est pas etablie.
 */
function lireManifeste(octets, signatureB64, clePubliqueHex) {
  if (!Buffer.isBuffer(octets) || octets.length === 0 || octets.length > MAX_MANIFESTE) {
    throw new ErreurMaj("manifeste_invalide", "Manifeste absent ou demesure.");
  }
  if (!verifierSignature(octets, signatureB64, clePubliqueHex)) {
    throw new ErreurMaj("signature_invalide", "La signature de la mise a jour est invalide : elle est refusee.");
  }
  let m;
  try { m = JSON.parse(octets.toString("utf8")); }
  catch { throw new ErreurMaj("manifeste_invalide", "Manifeste illisible."); }
  return validerManifeste(m);
}

/* ------------------------------------------------------------------------ */
/* Construction (cote editeur : tools/make-update.js)                        */
/* ------------------------------------------------------------------------ */

function listerFichiers(racine) {
  const out = [];
  (function parcourir(dossier, prefixe) {
    for (const e of fs.readdirSync(dossier, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const rel = prefixe ? prefixe + "/" + e.name : e.name;
      if (e.isDirectory()) parcourir(path.join(dossier, e.name), rel);
      else if (e.isFile()) out.push(rel);
    }
  })(racine, "");
  return out;
}

/**
 * Decoupe un dossier en blocs compresses. Rend { manifeste (objet), charge
 * (Buffer[]), tailleCharge }. Les blocs identiques ne sont ecrits qu'une fois.
 */
function construireCharge(dossier, version, options = {}) {
  const fichiers = [];
  const morceaux = [];
  const vus = new Map();          // empreinte -> { o, c, z }
  let position = 0;

  for (const rel of listerFichiers(dossier)) {
    if (rel === NOM_MANIFESTE_INSTALLE) continue;
    if (!cheminSur(rel)) throw new ErreurMaj("chemin_refuse", "Nom de fichier non pris en charge par la mise a jour : " + rel);
    const abs = path.join(dossier, ...rel.split("/"));
    const contenu = fs.readFileSync(abs);
    const blocs = [];
    for (let i = 0; i < contenu.length; i += TAILLE_BLOC) {
      const brut = contenu.subarray(i, Math.min(i + TAILLE_BLOC, contenu.length));
      const h = sha256Hex(brut);
      let place = vus.get(h);
      if (!place) {
        const comprime = zlib.deflateRawSync(brut, { level: 6 });
        const z = comprime.length < brut.length ? 1 : 0;
        const octets = z ? comprime : brut;
        place = { o: position, c: octets.length, z };
        morceaux.push(octets);
        position += octets.length;
        vus.set(h, place);
      }
      blocs.push({ h, o: place.o, c: place.c, r: brut.length, z: place.z });
    }
    fichiers.push({ chemin: rel, taille: contenu.length, sha256: sha256Hex(contenu), blocs });
  }

  const manifeste = {
    format: FORMAT,
    version,
    ...(options.minimum ? { minimum: options.minimum } : {}),
    cree: options.cree || new Date().toISOString(),
    tailleBloc: TAILLE_BLOC,
    charge: { nom: "update-payload.bin", taille: position },
    fichiers,
  };
  return { manifeste, charge: morceaux, tailleCharge: position };
}

function signer(octets, clePriveePem) {
  return crypto.sign(null, octets, crypto.createPrivateKey(clePriveePem)).toString("base64");
}

/* ------------------------------------------------------------------------ */
/* Lecture du disque et plan                                                 */
/* ------------------------------------------------------------------------ */

/** Laisse respirer la boucle d'evenements : le calcul se fait dans le processus principal. */
const cederLaMain = () => require("timers/promises").setImmediate();

/** Empreintes par blocs d'un fichier local, et empreinte du fichier entier. */
async function empreintesFichier(chemin) {
  const fd = fs.openSync(chemin, "r");
  try {
    const tout = crypto.createHash("sha256");
    const blocs = [];
    const tampon = Buffer.allocUnsafe(TAILLE_BLOC);
    for (;;) {
      let lu = 0;
      while (lu < TAILLE_BLOC) {
        const n = fs.readSync(fd, tampon, lu, TAILLE_BLOC - lu, null);
        if (n === 0) break;
        lu += n;
      }
      if (lu === 0) break;
      const vue = tampon.subarray(0, lu);
      tout.update(vue);
      blocs.push({ h: sha256Hex(vue), r: lu });
      if (lu < TAILLE_BLOC) break;
      /* Une fenetre qui se fige pendant le calcul serait pire que la mise a
         jour qu'elle annonce : on rend la main tous les 4 Mio. */
      if (blocs.length % 16 === 0) await cederLaMain();
    }
    return { sha256: tout.digest("hex"), blocs };
  } finally {
    fs.closeSync(fd);
  }
}

const cheminLocal = (dossier, rel) => path.join(dossier, ...rel.split("/"));

/**
 * Compare le dossier installe au manifeste. Rend :
 *   - fichiers : ceux a (re)construire, avec, pour chaque bloc, sa source ;
 *   - aTelecharger : les blocs absents du disque (uniques par empreinte) ;
 *   - octets : ce que cela coute (octets compresses) ;
 *   - identiques : nombre de fichiers deja a jour.
 */
async function planifier(dossier, manifeste) {
  const locaux = new Map();         // empreinte de bloc -> { fichier, pos, r }
  const etat = [];

  for (const f of manifeste.fichiers) {
    const chemin = cheminLocal(dossier, f.chemin);
    let local = null;
    try {
      if (fs.statSync(chemin).isFile()) local = await empreintesFichier(chemin);
    } catch { /* absent ou illisible : il sera reconstruit */ }
    if (local) {
      local.blocs.forEach((b, i) => {
        if (!locaux.has(b.h)) locaux.set(b.h, { fichier: chemin, pos: i * TAILLE_BLOC, r: b.r });
      });
    }
    etat.push({ f, local });
  }

  const fichiers = [];
  const aTelecharger = new Map();
  let identiques = 0;

  for (const { f, local } of etat) {
    if (local && local.sha256 === f.sha256) { identiques++; continue; }
    const sources = f.blocs.map((b) => {
      const src = locaux.get(b.h);
      if (src && src.r === b.r) return { local: src };
      if (!aTelecharger.has(b.h)) aTelecharger.set(b.h, b);
      return { local: null };
    });
    fichiers.push({ f, sources });
  }

  let octets = 0;
  for (const b of aTelecharger.values()) octets += b.c;
  return { version: manifeste.version, fichiers, aTelecharger, octets, identiques };
}

/* ------------------------------------------------------------------------ */
/* Telechargement                                                            */
/* ------------------------------------------------------------------------ */

/**
 * Lecture d'une plage d'octets par HTTPS. `https` obligatoire, sauf pour une
 * boucle locale quand `autoriserLocal` est pose (les tests).
 */
function fournisseurHttp(url, options = {}) {
  const adresse = new URL(url);
  const local = options.autoriserLocal === true && /^(127\.0\.0\.1|localhost|\[::1\])$/.test(adresse.hostname);
  if (adresse.protocol !== "https:" && !(local && adresse.protocol === "http:")) {
    throw new ErreurMaj("transport_refuse", "Le telechargement de la mise a jour exige HTTPS.");
  }

  const lire = (cible, debut, longueur, redirections) => new Promise((resolve, reject) => {
    const u = new URL(cible);
    const moteur = u.protocol === "http:" ? http : https;
    let fini = false;
    const echec = (e) => { if (!fini) { fini = true; reject(e instanceof ErreurMaj ? e : new ErreurMaj("reseau", "Telechargement impossible : " + (e && e.message))); } };
    const req = moteur.get(u, {
      headers: { Range: "bytes=" + debut + "-" + (debut + longueur - 1), "Accept-Encoding": "identity", "User-Agent": "OryvenClient-update" },
      timeout: options.delai || 30000,
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirections > 0) {
        res.resume();
        fini = true;
        const suite = new URL(res.headers.location, u);
        if (suite.protocol !== "https:" && !(local && suite.protocol === "http:")) return reject(new ErreurMaj("transport_refuse", "Redirection hors HTTPS refusee."));
        return resolve(lire(suite.href, debut, longueur, redirections - 1));
      }
      if (res.statusCode !== 206 && !(res.statusCode === 200 && debut === 0)) {
        res.resume();
        return echec(new ErreurMaj("reseau", "Reponse " + res.statusCode + " du serveur de mises a jour."));
      }
      const morceaux = [];
      let recu = 0;
      res.on("data", (c) => {
        recu += c.length;
        if (recu > longueur) { echec(new ErreurMaj("reseau", "Reponse plus longue que demande.")); res.destroy(); req.destroy(); return; }
        morceaux.push(c);
      });
      res.on("end", () => {
        if (fini) return;
        if (recu !== longueur) return echec(new ErreurMaj("reseau", "Reponse tronquee (" + recu + " sur " + longueur + " octets)."));
        fini = true;
        resolve(Buffer.concat(morceaux));
      });
      res.on("close", () => { if (!res.complete) echec(new ErreurMaj("reseau", "Connexion interrompue.")); });
      res.on("error", echec);
    });
    req.on("timeout", () => { echec(new ErreurMaj("reseau", "Delai depasse.")); req.destroy(); });
    req.on("error", echec);
  });

  return { lire: (debut, longueur) => lire(adresse.href, debut, longueur, 3) };
}

/**
 * Telecharge un petit fichier (manifeste, signature) en entier. Meme regles que
 * fournisseurHttp : HTTPS, trois redirections au plus, taille plafonnee.
 */
function telechargerPetit(url, max, options = {}) {
  const adresse = new URL(url);
  const local = options.autoriserLocal === true && /^(127\.0\.0\.1|localhost|\[::1\])$/.test(adresse.hostname);
  const lire = (cible, redirections) => new Promise((resolve, reject) => {
    const u = new URL(cible);
    if (u.protocol !== "https:" && !(local && u.protocol === "http:")) return reject(new ErreurMaj("transport_refuse", "Le telechargement de la mise a jour exige HTTPS."));
    let fini = false;
    const echec = (e) => { if (!fini) { fini = true; reject(e instanceof ErreurMaj ? e : new ErreurMaj("reseau", "Telechargement impossible : " + (e && e.message))); } };
    const req = (u.protocol === "http:" ? http : https).get(u, { timeout: options.delai || 20000, headers: { "User-Agent": "OryvenClient-update", "Accept-Encoding": "identity" } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirections > 0) {
        res.resume();
        fini = true;
        return resolve(lire(new URL(res.headers.location, u).href, redirections - 1));
      }
      if (res.statusCode !== 200) { res.resume(); return echec(new ErreurMaj("reseau", "Reponse " + res.statusCode + " du serveur de mises a jour.")); }
      const morceaux = [];
      let recu = 0;
      res.on("data", (c) => {
        recu += c.length;
        if (recu > max) { echec(new ErreurMaj("reseau", "Fichier de mise a jour demesure.")); res.destroy(); req.destroy(); return; }
        morceaux.push(c);
      });
      res.on("end", () => { if (!fini) { fini = true; resolve(Buffer.concat(morceaux)); } });
      res.on("close", () => { if (!res.complete) echec(new ErreurMaj("reseau", "Connexion interrompue.")); });
      res.on("error", echec);
    });
    req.on("timeout", () => { echec(new ErreurMaj("reseau", "Delai depasse.")); req.destroy(); });
    req.on("error", echec);
  });
  return lire(adresse.href, 3);
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/** Un antivirus tient souvent un exe ou une dll neufs quelques instants : on insiste. */
async function renommer(de, vers) {
  for (let essai = 0; ; essai++) {
    try { return fs.renameSync(de, vers); }
    catch (e) {
      if (essai >= 10 || !["EPERM", "EACCES", "EBUSY"].includes(e && e.code)) throw e;
      await dormir(150);
    }
  }
}

/** Efface le dossier de preparation. Rend faux s'il en reste (repris plus tard). */
function nettoyer(staging) {
  try {
    fs.rmSync(staging, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    return true;
  } catch {
    return false;
  }
}

/** Reste-t-il la sauvegarde d'un echange termine ? */
function aNettoyer(staging) {
  return fs.existsSync(path.join(staging, "sauvegarde"));
}

/** Regroupe des blocs voisins dans la charge en requetes de 8 Mio au plus. */
function grouper(blocs, max) {
  const tries = [...blocs].sort((a, b) => a.o - b.o);
  const groupes = [];
  for (const b of tries) {
    const g = groupes[groupes.length - 1];
    if (g && b.o - (g.fin) <= 64 * 1024 && (b.o + b.c) - g.debut <= max) {
      g.blocs.push(b);
      g.fin = Math.max(g.fin, b.o + b.c);
    } else {
      groupes.push({ debut: b.o, fin: b.o + b.c, blocs: [b] });
    }
  }
  return groupes;
}

function ecrireAtomique(cible, octets) {
  fs.mkdirSync(path.dirname(cible), { recursive: true });
  const tmp = cible + ".tmp";
  fs.writeFileSync(tmp, octets);
  fs.renameSync(tmp, cible);
}

function decompresserBloc(b, brut) {
  let octets;
  if (b.z === 1) {
    try { octets = zlib.inflateRawSync(brut, { maxOutputLength: TAILLE_BLOC + 1 }); }
    catch { throw new ErreurMaj("bloc_corrompu", "Un bloc telecharge est illisible."); }
  } else {
    octets = brut;
  }
  if (octets.length !== b.r || sha256Hex(octets) !== b.h) {
    throw new ErreurMaj("hash_incorrect", "Un bloc telecharge ne correspond pas a son empreinte : il est refuse.");
  }
  return octets;
}

/**
 * Telecharge les blocs manquants, assemble les fichiers neufs dans `staging` et
 * n'ecrit `pret.json` qu'une fois tout verifie.
 *
 *   options.fournisseur   { lire(debut, longueur) -> Promise<Buffer> }
 *   options.parallele     requetes simultanees (4 par defaut)
 *   options.groupeMax     taille maximale d'une requete groupee (8 Mio par defaut)
 *   options.progres       ({ octets, total, blocs, totalBlocs, fichiers, totalFichiers, phase })
 *   options.annule        () -> vrai pour interrompre (les blocs verifies sont gardes)
 */
async function preparer(plan, manifesteOctets, staging, options = {}) {
  const fournisseur = options.fournisseur;
  const parallele = Math.max(1, Math.min(8, options.parallele || 4));
  const progres = options.progres || (() => {});
  const annule = options.annule || (() => false);
  const verifierAnnulation = () => { if (annule()) throw new ErreurMaj("annule", "Mise a jour annulee."); };

  const dossierBlocs = path.join(staging, "blocs");
  const dossierFichiers = path.join(staging, "fichiers");
  fs.mkdirSync(dossierBlocs, { recursive: true });
  fs.mkdirSync(dossierFichiers, { recursive: true });
  /* Un pret.json d'une tentative precedente ne vaut plus rien : il sera
     reecrit a la fin, ou il n'existera pas. */
  fs.rmSync(path.join(staging, "pret.json"), { force: true });

  const total = plan.octets;
  let recu = 0;
  const totalBlocs = plan.aTelecharger.size;
  let blocsFaits = 0;
  const emettre = (phase, fichiers) => progres({
    phase, octets: recu, total, blocs: blocsFaits, totalBlocs,
    fichiers: fichiers || 0, totalFichiers: plan.fichiers.length,
  });

  /* Les blocs deja en cache (reprise) sont recomptes, pas retelecharges. */
  const manquants = [];
  for (const [h, b] of plan.aTelecharger) {
    const f = path.join(dossierBlocs, h);
    let bon = false;
    try {
      const c = fs.readFileSync(f);
      bon = c.length === b.r && sha256Hex(c) === h;
    } catch { /* absent */ }
    if (bon) { recu += b.c; blocsFaits++; } else { fs.rmSync(f, { force: true }); manquants.push(b); }
  }
  emettre("telechargement");

  const groupes = grouper(manquants, options.groupeMax || 8 * 1024 * 1024);
  let suivant = 0;
  let arret = false;
  const travailleur = async () => {
    while (!arret && suivant < groupes.length) {
      verifierAnnulation();
      const g = groupes[suivant++];
      let brut = null;
      for (let essai = 0; ; essai++) {
        try {
          brut = await fournisseur.lire(g.debut, g.fin - g.debut);
          break;
        } catch (e) {
          if (e && e.code === "transport_refuse") throw e;
          if (arret) return;
          if (essai >= 3) throw (e instanceof ErreurMaj ? e : new ErreurMaj("reseau", "Telechargement interrompu : " + (e && e.message)));
          await dormir(400 * (essai + 1));
          verifierAnnulation();
        }
      }
      for (const b of g.blocs) {
        const octets = decompresserBloc(b, brut.subarray(b.o - g.debut, b.o - g.debut + b.c));
        ecrireAtomique(path.join(dossierBlocs, b.h), octets);
        recu += b.c;
        blocsFaits++;
      }
      emettre("telechargement");
    }
  };
  /* On attend TOUS les travailleurs, meme apres un echec : rendre la main plus
     tot laissait les autres ecrire dans le dossier pendant l'essai suivant. */
  let premierEchec = null;
  await Promise.all(Array.from({ length: Math.min(parallele, groupes.length) }, () =>
    travailleur().catch((e) => { arret = true; premierEchec = premierEchec || e; })));
  if (premierEchec) throw premierEchec;

  /* Assemblage : chaque fichier est reconstruit bloc par bloc, puis verifie en
     entier avant de prendre sa place dans `fichiers/`. */
  let faits = 0;
  for (const { f, sources } of plan.fichiers) {
    verifierAnnulation();
    const cible = cheminLocal(dossierFichiers, f.chemin);
    fs.mkdirSync(path.dirname(cible), { recursive: true });
    const partiel = cible + ".partiel";
    const fd = fs.openSync(partiel, "w");
    const tout = crypto.createHash("sha256");
    try {
      for (let i = 0; i < f.blocs.length; i++) {
        const b = f.blocs[i];
        let octets;
        const src = sources[i].local;
        if (src) {
          octets = Buffer.allocUnsafe(src.r);
          const lfd = fs.openSync(src.fichier, "r");
          try {
            const n = fs.readSync(lfd, octets, 0, src.r, src.pos);
            if (n !== src.r) throw new ErreurMaj("hash_incorrect", "Un fichier installe a change pendant la mise a jour.");
          } finally { fs.closeSync(lfd); }
        } else {
          octets = fs.readFileSync(path.join(dossierBlocs, b.h));
        }
        if (octets.length !== b.r || sha256Hex(octets) !== b.h) {
          throw new ErreurMaj("hash_incorrect", "Un bloc de " + f.chemin + " ne correspond pas a son empreinte.");
        }
        fs.writeSync(fd, octets);
        tout.update(octets);
        if (i % 16 === 15) await cederLaMain();
      }
    } finally {
      fs.closeSync(fd);
    }
    if (tout.digest("hex") !== f.sha256 || fs.statSync(partiel).size !== f.taille) {
      fs.rmSync(partiel, { force: true });
      throw new ErreurMaj("hash_incorrect", f.chemin + " ne correspond pas a l'empreinte du manifeste.");
    }
    fs.rmSync(cible, { force: true });
    await renommer(partiel, cible);
    faits++;
    emettre("assemblage", faits);
  }

  /* Le manifeste signe voyage avec les fichiers : il devient le « manifeste
     installe », qui dira a la prochaine mise a jour ce qui a ete retire. */
  ecrireAtomique(path.join(dossierFichiers, NOM_MANIFESTE_INSTALLE), manifesteOctets);

  const pret = {
    version: plan.version,
    manifeste: sha256Hex(manifesteOctets),
    fichiers: plan.fichiers.map(({ f }) => f.chemin).concat([NOM_MANIFESTE_INSTALLE]),
    prepare: new Date().toISOString(),
  };
  ecrireAtomique(path.join(staging, "pret.json"), Buffer.from(JSON.stringify(pret, null, 2)));
  emettre("pret", faits);
  return pret;
}

/* ------------------------------------------------------------------------ */
/* Application                                                               */
/* ------------------------------------------------------------------------ */

/** Chemins presents dans l'ancien manifeste installe et absents du nouveau. */
function fichiersSupprimes(installe, manifeste) {
  if (!installe) return [];
  const gardes = new Set(manifeste.fichiers.map((f) => f.chemin.toLowerCase()));
  return installe.fichiers.map((f) => f.chemin).filter((c) => cheminSur(c) && !gardes.has(c.toLowerCase()));
}

/** Le manifeste que la derniere mise a jour a laisse dans le dossier, ou null. */
function lireManifesteInstalle(dossier) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dossier, NOM_MANIFESTE_INSTALLE), "utf8"));
    return validerManifeste(m);
  } catch {
    return null;
  }
}

/** Peut-on ecrire dans le dossier d'installation sans droits d'administrateur ? */
function dossierModifiable(dossier) {
  try {
    const t = path.join(dossier, ".ecriture-" + process.pid + "-" + Date.now());
    fs.writeFileSync(t, "");
    fs.rmSync(t, { force: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * Le script qui remplace les fichiers APRES la fermeture du launcher (Windows ne
 * laisse pas ecraser un executable en cours). C'est du cmd.exe : toujours la,
 * et aucun programme tiers a embarquer.
 *
 * Les CHEMINS ne sont pas ecrits dans le script : ils passent par des variables
 * d'environnement (ORY_INST, ORY_STAGE, ORY_EXE, ORY_PID, ORY_RES), que cmd lit
 * en Unicode. Un dossier utilisateur accentue ne casse donc rien, et le script
 * reste du pur ASCII.
 *
 * Pour chaque fichier : l'ancien est DEPLACE dans `sauvegarde/` (jamais efface),
 * puis le neuf est deplace a sa place. Chaque etape est journalisee. Au moindre
 * echec, le journal est rejoue a l'envers : les anciens fichiers reviennent, les
 * nouveaux disparaissent, et l'ancienne version redemarre. Le resultat
 * (« ok x.y.z » ou « echec : raison ») est ecrit dans ORY_RES, que le launcher
 * lit au demarrage suivant pour le dire au joueur.
 *
 * Limite assumee : une coupure de courant AU MILIEU de l'echange (quelques
 * millisecondes) peut laisser l'installation incomplete ; reinstaller depuis le
 * site la repare. L'executable est echange en dernier, juste apres app.asar.
 */
function scriptApplication() {
  return [
    "@echo off",
    "setlocal enableextensions",
    "set \"LISTE=%ORY_STAGE%\\liste.txt\"",
    "set \"SUPPR=%ORY_STAGE%\\supprimes.txt\"",
    "set \"NEUF=%ORY_STAGE%\\fichiers\"",
    "set \"SAUV=%ORY_STAGE%\\sauvegarde\"",
    "set \"JOURNAL=%ORY_STAGE%\\journal.txt\"",
    "set \"RAISON=\"",
    "set /a essais=0",
    "",
    /* Uniquement des commandes INTERNES a cmd. Le script tourne detache, donc
       sans console : chaque programme externe (tasklist, find, ping) s'en
       creait une, que Windows Terminal affichait malgre windowsHide, et un
       « find » y restait bloque — la mise a jour ne s'appliquait jamais
       (vu le 19/12/2026 en passant de la 1.28 a la 1.29).
       On attend donc que l'EXE soit libre : Windows refuse de l'ouvrir en
       ecriture tant qu'un processus l'execute, y compris les processus
       auxiliaires d'Electron. L'ouverture en ajout sans rien ecrire ne
       modifie ni le contenu ni la date du fichier. */
    ":attendre",
    "set \"VERROU=0\"",
    "2>nul (>>\"%ORY_INST%\\%ORY_EXE%\" (call )) || set \"VERROU=1\"",
    "if \"%VERROU%\"==\"0\" goto echanger",
    "set /a essais+=1",
    "if %essais% GTR 500 ( set \"RAISON=le launcher ne s'est pas ferme\" & goto relancer )",
    "for /l %%i in (1,1,2000) do rem.",
    "goto attendre",
    "",
    ":echanger",
    "if not exist \"%ORY_STAGE%\\pret.json\" ( set \"RAISON=mise a jour incomplete\" & goto relancer )",
    "if exist \"%SAUV%\" rmdir /s /q \"%SAUV%\"",
    "mkdir \"%SAUV%\"",
    "type nul > \"%JOURNAL%\"",
    "for /f \"usebackq delims=\" %%F in (\"%SUPPR%\") do (",
    "  if exist \"%ORY_INST%\\%%F\" (",
    "    for %%P in (\"%SAUV%\\%%F\") do if not exist \"%%~dpP\" mkdir \"%%~dpP\"",
    "    move /Y \"%ORY_INST%\\%%F\" \"%SAUV%\\%%F\" >nul",
    "    if errorlevel 1 ( set \"RAISON=impossible de retirer %%F\" & goto retour )",
    "    >>\"%JOURNAL%\" echo R %%F",
    "  )",
    ")",
    "for /f \"usebackq delims=\" %%F in (\"%LISTE%\") do (",
    "  if exist \"%ORY_INST%\\%%F\" (",
    "    for %%P in (\"%SAUV%\\%%F\") do if not exist \"%%~dpP\" mkdir \"%%~dpP\"",
    "    move /Y \"%ORY_INST%\\%%F\" \"%SAUV%\\%%F\" >nul",
    "    if errorlevel 1 ( set \"RAISON=impossible de remplacer %%F\" & goto retour )",
    "    >>\"%JOURNAL%\" echo R %%F",
    "  )",
    "  for %%P in (\"%ORY_INST%\\%%F\") do if not exist \"%%~dpP\" mkdir \"%%~dpP\"",
    "  move /Y \"%NEUF%\\%%F\" \"%ORY_INST%\\%%F\" >nul",
    "  if errorlevel 1 ( set \"RAISON=impossible d'installer %%F\" & goto retour )",
    "  >>\"%JOURNAL%\" echo N %%F",
    ")",
    "goto reussite",
    "",
    ":retour",
    "for /f \"usebackq tokens=1,* delims= \" %%A in (\"%JOURNAL%\") do (",
    "  if \"%%A\"==\"N\" if not exist \"%SAUV%\\%%B\" del /Q \"%ORY_INST%\\%%B\" >nul 2>&1",
    ")",
    "for /f \"usebackq tokens=1,* delims= \" %%A in (\"%JOURNAL%\") do (",
    "  if \"%%A\"==\"R\" move /Y \"%SAUV%\\%%B\" \"%ORY_INST%\\%%B\" >nul 2>&1",
    ")",
    "goto relancer",
    "",
    ":reussite",
    "set \"RESULTAT=ok %ORY_VERSION%\"",
    "goto ecrire",
    "",
    ":relancer",
    "set \"RESULTAT=echec : %RAISON%\"",
    "",
    ":ecrire",
    ">\"%ORY_RES%\" echo %RESULTAT%",
    "start \"\" \"%ORY_INST%\\%ORY_EXE%\"",
    "endlocal",
    "exit /b 0",
    "",
  ].join("\r\n");
}

/**
 * Pose les listes et lance le script, detache. Rend quand le script est parti :
 * l'appelant doit alors fermer le launcher (c'est ce qui libere l'executable).
 */
function lancerApplication({ dossier, staging, exe, pid, version, resultat, supprimes }) {
  const pret = JSON.parse(fs.readFileSync(path.join(staging, "pret.json"), "utf8"));
  if (!pret || pret.version !== version || !Array.isArray(pret.fichiers)) {
    throw new ErreurMaj("incomplet", "La mise a jour n'est pas prete.");
  }
  for (const c of pret.fichiers) {
    if (c !== NOM_MANIFESTE_INSTALLE && !cheminSur(c)) throw new ErreurMaj("manifeste_invalide", "Chemin refuse : " + c);
  }
  const win = (c) => c.split("/").join("\\");
  /* L'executable passe en dernier : app.asar et lui portent l'un l'autre
     (l'empreinte de l'archive est gravee dans l'exe). */
  const exeCible = (c) => c.toLowerCase() === exe.toLowerCase();
  const ordre = pret.fichiers.filter((c) => !exeCible(c)).concat(pret.fichiers.filter(exeCible));
  fs.writeFileSync(path.join(staging, "liste.txt"), ordre.map(win).join("\r\n") + "\r\n", "utf8");
  const aSupprimer = (supprimes || []).filter(cheminSur);
  fs.writeFileSync(path.join(staging, "supprimes.txt"), aSupprimer.map(win).join("\r\n") + (aSupprimer.length ? "\r\n" : ""), "utf8");
  const script = path.join(staging, "appliquer.cmd");
  fs.writeFileSync(script, scriptApplication(), "ascii");
  fs.mkdirSync(path.dirname(resultat), { recursive: true });

  const enfant = spawn(process.env.ComSpec || "cmd.exe", ["/d", "/c", script], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: {
      ...process.env,
      ORY_INST: dossier, ORY_STAGE: staging, ORY_EXE: exe,
      ORY_PID: String(pid), ORY_VERSION: version, ORY_RES: resultat,
    },
  });
  enfant.unref();
  return enfant;
}

/** Lit puis efface le compte rendu de la derniere application. */
function lireResultat(fichier) {
  try {
    const texte = fs.readFileSync(fichier, "utf8").trim();
    fs.rmSync(fichier, { force: true });
    if (/^ok /.test(texte)) return { ok: true, version: texte.slice(3).trim() };
    return { ok: false, raison: texte.replace(/^echec :\s*/, "") };
  } catch {
    return null;
  }
}

module.exports = {
  FORMAT, TAILLE_BLOC, NOM_MANIFESTE_INSTALLE, ErreurMaj,
  sha256Hex, comparerVersions, verifierSignature, cheminSur,
  validerManifeste, lireManifeste, construireCharge, signer,
  empreintesFichier, planifier, fournisseurHttp, telechargerPetit, preparer, MAX_MANIFESTE,
  fichiersSupprimes, lireManifesteInstalle, dossierModifiable,
  scriptApplication, lancerApplication, lireResultat, nettoyer, aNettoyer,
};
