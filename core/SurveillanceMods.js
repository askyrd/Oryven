"use strict";

/**
 * Surveille le dossier mods PENDANT la partie, et arrete le jeu si son
 * contenu change.
 *
 * ------------------------------------------------------------------------
 * Ce que le controle au lancement ne couvre pas
 * ------------------------------------------------------------------------
 *
 * Le launcher verifie deja le dossier mods avant de lancer (scanModsFolder).
 * Ce controle ne regarde qu'une fois, au demarrage, et il regarde des NOMS
 * DE FICHIERS. Deux consequences :
 *
 *   1. Un jar depose APRES le lancement n'est jamais vu. Fabric charge ses
 *      mods au demarrage, donc un jar arrive en cours de partie ne se
 *      chargera pas tout de suite — mais il sera la au prochain lancement,
 *      et surtout rien ne l'aura signale.
 *
 *   2. Un jar RENOMME passait : appeler son fichier « sodium.jar » suffisait
 *      a satisfaire une liste blanche de noms. C'est pour cela que celle-ci
 *      travaille sur l'EMPREINTE du contenu, pas sur le nom.
 *
 * ------------------------------------------------------------------------
 * Ce que cette surveillance vaut, et ce qu'elle ne vaut pas
 * ------------------------------------------------------------------------
 *
 * Elle detecte un fichier ajoute, retire ou MODIFIE pendant la partie, et
 * arrete le jeu. C'est ce qui a ete demande, et c'est utile contre le cas
 * courant : quelqu'un qui glisse un jar dans le dossier en cours de session.
 *
 * Elle ne rend rien « impenetrable », et il faut le dire clairement :
 *
 *   - le joueur est administrateur de sa machine. Il peut arreter le
 *     launcher, modifier ce fichier, lancer Minecraft sans nous ;
 *   - une injection en memoire (agent attache a chaud, modification du
 *     processus) ne touche aucun fichier et reste invisible d'ici ;
 *   - un mod de triche peut vivre ailleurs que dans mods/.
 *
 * La seule barriere qu'un joueur ne peut pas contourner est celle qui
 * s'applique la ou il n'a pas la main : le SERVEUR. C'est le plugin qui
 * decide qui entre, et c'est la que doit vivre l'anti-triche qui compte.
 * Cette surveillance-ci est une gene serieuse pour l'opportuniste, pas un
 * mur pour le determine.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

/** Intervalle de verification. */
const PERIODE_MS = 4000;

/**
 * Empreinte du dossier mods : nom + taille + date + empreinte du contenu.
 *
 * Le contenu est hache, pas seulement la taille et la date : celles-ci se
 * falsifient en une commande, alors que produire un jar de triche ayant la
 * meme empreinte SHA-256 qu'un jar legitime n'est pas a la portee de
 * quelqu'un qui cherche a tricher a Minecraft.
 */
function empreinteDossier(dir, opts = {}) {
  const maxOctets = opts.maxOctets || 64 * 1024 * 1024;
  const out = new Map();

  let noms;
  try {
    noms = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".jar")).sort();
  } catch {
    /* Dossier absent : ce n'est pas une anomalie en soi (aucun mod
       installe). C'est son APPARITION en cours de partie qui en serait
       une, et la comparaison la verra. */
    return out;
  }

  for (const nom of noms) {
    const complet = path.join(dir, nom);
    try {
      const st = fs.statSync(complet);
      if (!st.isFile()) continue;

      /* Un fichier demesure n'est pas hache : lire deux cents megaoctets
         toutes les quatre secondes couterait plus cher au joueur honnete
         que la protection ne vaut. On retient alors taille et date, qui
         suffisent a voir un remplacement. */
      if (st.size > maxOctets) {
        out.set(nom, "taille:" + st.size + ":" + Math.floor(st.mtimeMs));
        continue;
      }

      const h = crypto.createHash("sha256").update(fs.readFileSync(complet)).digest("hex");
      out.set(nom, h);
    } catch {
      /* Illisible : on le note comme tel plutot que de l'ignorer. Un
         fichier soudain verrouille est en soi un changement. */
      out.set(nom, "illisible");
    }
  }
  return out;
}

/** Differences entre deux empreintes, en langage lisible. */
function comparer(avant, apres) {
  const ajoutes = [];
  const retires = [];
  const modifies = [];

  for (const [nom, h] of apres) {
    if (!avant.has(nom)) ajoutes.push(nom);
    else if (avant.get(nom) !== h) modifies.push(nom);
  }
  for (const nom of avant.keys()) {
    if (!apres.has(nom)) retires.push(nom);
  }
  return { ajoutes, retires, modifies };
}

class SurveillanceMods {
  /**
   * @param {string}   modsDir  dossier a surveiller
   * @param {Function} onAlerte (detail) => void — appele UNE fois, a la
   *                            premiere anomalie
   * @param {object}   logger
   */
  constructor(modsDir, onAlerte, logger = console) {
    this.modsDir = modsDir;
    this.onAlerte = onAlerte;
    this.log = logger;
    this.timer = null;
    this.reference = null;
  }

  demarrer() {
    if (this.timer) return;
    this.reference = empreinteDossier(this.modsDir);
    this.log.info("Surveillance des mods active : " + this.reference.size + " jar(s) de reference.");

    this.timer = setInterval(() => this.verifier(), PERIODE_MS);
    /* unref : cette surveillance ne doit jamais retenir la fermeture du
       launcher. Sans cela, quitter pendant une partie laisserait un
       processus vivant sans fenetre. */
    if (this.timer.unref) this.timer.unref();
  }

  verifier() {
    if (!this.reference) return;

    let maintenant;
    try {
      maintenant = empreinteDossier(this.modsDir);
    } catch (e) {
      this.log.warn("Surveillance des mods : lecture impossible — " + e.message);
      return;
    }

    const d = comparer(this.reference, maintenant);
    if (!d.ajoutes.length && !d.retires.length && !d.modifies.length) return;

    /* On s'arrete a la PREMIERE anomalie : continuer produirait une alerte
       toutes les quatre secondes pour le meme fait, et le joueur verrait
       une avalanche plutot qu'un message. */
    this.arreter();

    const detail = [];
    if (d.ajoutes.length)  detail.push("ajoute(s) : " + d.ajoutes.join(", "));
    if (d.modifies.length) detail.push("modifie(s) : " + d.modifies.join(", "));
    if (d.retires.length)  detail.push("retire(s) : " + d.retires.join(", "));

    this.log.warn("Modification du dossier mods pendant la partie — " + detail.join(" ; "));
    try {
      this.onAlerte({ ...d, resume: detail.join(" ; ") });
    } catch (e) {
      this.log.error("Alerte de surveillance non traitee.", e);
    }
  }

  arreter() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.reference = null;
  }
}

module.exports = { SurveillanceMods, empreinteDossier, comparer, PERIODE_MS };
