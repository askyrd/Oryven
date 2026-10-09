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
 * Elle n'accuse que ce qu'elle SAIT. Une presence et une absence se lisent
 * sur le nom seul : un jar ajoute ou retire est donc toujours vu, meme
 * illisible. Une modification, elle, demande d'avoir lu les deux contenus —
 * et quand l'un manque, le fichier est porte au compte des inconnus, jamais
 * des modifies. Une surveillance qui arrete la partie sur une erreur de
 * lecture passagere est pire qu'absente : elle accuse le joueur honnete, et
 * c'est lui qui finit par l'eteindre.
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

/* Ce qu'on inscrit pour un fichier dont le CONTENU n'a pas pu etre lu.
 *
 * Un symbole, et non une chaine : une chaine sentinelle serait comparable a
 * une empreinte, et c'est exactement la confusion qu'on retire ici.
 *
 * Ce module arrete la partie du joueur. Il doit donc distinguer trois etats,
 * la ou il n'en connaissait que deux : identique, different, et NE SAIT PAS.
 * Un jar verrouille le temps d'un passage d'antivirus — ce qui arrive, sur
 * Windows, a des fichiers que le jeu tient ouverts — etait inscrit
 * « illisible », compare a une empreinte, declare MODIFIE, et la session
 * s'arretait sur une accusation. Le message du launcher cite justement
 * l'antivirus parmi les causes innocentes : il le citait apres avoir tue le
 * jeu. */
const INCONNU = Symbol("contenu illisible");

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

  /* La lecture est injectable, pour une raison precise : le comportement qui
     compte le plus ici est celui du chemin d'ECHEC, et un fichier verrouille
     ne se fabrique pas dans un test — sous Windows il faut un antivirus ou un
     privilege. Sans cette couture, la garde ne pouvait verifier que la
     decision de `comparer`, en lui donnant le sentinelle a la main : les deux
     moities etaient justes et rien ne verifiait qu'elles se rejoignent.
     Exactement le defaut que ce depot passe son temps a trouver ailleurs. */
  const lire = opts.lire || fs.readFileSync;
  const out = new Map();

  let noms;
  try {
    noms = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".jar")).sort();
  } catch (e) {
    /* Dossier absent : ce n'est pas une anomalie en soi (aucun mod
       installe) — un dossier vide est la bonne reponse. C'est son
       APPARITION en cours de partie qui en serait une, et la comparaison
       la verra.

       Illisible, c'est autre chose, et les deux cas etaient confondus. Un
       dossier qu'on n'arrive pas a ouvrir rendait une empreinte VIDE : prise
       comme reference au demarrage, le premier passage reussi presentait
       alors tous les jars du joueur comme « ajoutes », et la partie
       s'arretait. `null` dit qu'on ne sait pas — ce depot prefere partout
       un `null` a un resultat qui mentirait. */
    if (e && e.code === "ENOENT") return out;
    return null;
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

      const h = crypto.createHash("sha256").update(lire(complet)).digest("hex");
      out.set(nom, h);
    } catch {
      /* Illisible : note comme tel, et surtout PAS comme un changement.
         Le fichier est la — sa presence, elle, est connue et comparable. */
      out.set(nom, INCONNU);
    }
  }
  return out;
}

/**
 * Differences entre deux empreintes, en langage lisible.
 *
 * L'ordre des trois questions n'est pas indifferent. La PRESENCE se lit sur
 * le nom, donc un jar apparu est signale meme si son contenu est illisible :
 * c'est sa venue qui compte, pas ce qu'il porte. La MODIFICATION, elle,
 * demande les deux contenus ; si l'un des deux manque, le fichier va aux
 * inconnus. Mettre le test d'illisibilite en premier cacherait un jar depose
 * puis verrouille — l'inverse du defaut qu'on corrige.
 */
function comparer(avant, apres) {
  const ajoutes = [];
  const retires = [];
  const modifies = [];
  const inconnus = [];

  for (const [nom, h] of apres) {
    if (!avant.has(nom)) {
      ajoutes.push(nom);                       // la presence suffit a conclure
      continue;
    }
    if (h === INCONNU || avant.get(nom) === INCONNU) {
      inconnus.push(nom);                      // rien a conclure, donc rien
      continue;
    }
    if (avant.get(nom) !== h) modifies.push(nom);
  }
  for (const nom of avant.keys()) {
    if (!apres.has(nom)) retires.push(nom);    // l'absence aussi
  }
  return { ajoutes, retires, modifies, inconnus };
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
    this.dernierInconnu = null;
  }

  demarrer() {
    if (this.timer) return;

    this.reference = empreinteDossier(this.modsDir);
    if (this.reference) {
      this.log.info("Surveillance des mods active : "
                    + this.reference.size + " jar(s) de reference.");
    } else {
      /* Pas de reference, donc rien a comparer — et surtout pas une
         empreinte vide, qui ferait passer le dossier entier pour un ajout
         au premier passage lisible. Le prochain passage la prendra. */
      this.log.warn("Surveillance des mods active, mais le dossier n'a pas pu "
                    + "etre lu : la reference sera prise au premier passage "
                    + "lisible.");
    }

    this.timer = setInterval(() => this.verifier(), PERIODE_MS);
    /* unref : cette surveillance ne doit jamais retenir la fermeture du
       launcher. Sans cela, quitter pendant une partie laisserait un
       processus vivant sans fenetre. */
    if (this.timer.unref) this.timer.unref();
  }

  verifier() {
    /* Une surveillance arretee ne conclut plus rien, meme si un passage
       etait deja en file. */
    if (!this.timer) return;

    let maintenant;
    try {
      maintenant = empreinteDossier(this.modsDir);
    } catch (e) {
      this.log.warn("Surveillance des mods : lecture impossible — " + e.message);
      return;
    }

    /* Dossier illisible : aucune information, donc aucune conclusion. */
    if (!maintenant) {
      this._direInconnus("dossier illisible");
      return;
    }

    /* Premier passage lisible apres un demarrage aveugle. */
    if (!this.reference) {
      this.reference = maintenant;
      this.log.info("Surveillance des mods : reference prise ("
                    + this.reference.size + " jar(s)).");
      return;
    }

    const d = comparer(this.reference, maintenant);

    /* Les inconnus sont dits, pas reproches — et dits une seule fois par
       etat, sinon le journal porterait la meme ligne toutes les quatre
       secondes pendant tout un passage d'antivirus. */
    this._direInconnus(d.inconnus.length ? d.inconnus.join(", ") : "");

    if (!d.ajoutes.length && !d.retires.length && !d.modifies.length) return;

    /* On s'arrete a la PREMIERE anomalie : continuer produirait une alerte
       toutes les quatre secondes pour le meme fait, et le joueur verrait
       une avalanche plutot qu'un message. */
    this.arreter();

    const detail = [];
    if (d.ajoutes.length)  detail.push("ajoute(s) : " + d.ajoutes.join(", "));
    if (d.modifies.length) detail.push("modifie(s) : " + d.modifies.join(", "));
    if (d.retires.length)  detail.push("retire(s) : " + d.retires.join(", "));

    if (d.inconnus.length) {
      /* Dit dans la meme ligne que l'alerte : un diagnostic a besoin de
         savoir que d'autres fichiers etaient illisibles au meme moment. */
      detail.push("illisible(s), non compte(s) : " + d.inconnus.join(", "));
    }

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
    this.dernierInconnu = null;
  }

  /** Journalise un etat illisible, une fois par etat. */
  _direInconnus(etat) {
    if (etat === this.dernierInconnu) return;
    this.dernierInconnu = etat;
    if (etat) {
      this.log.warn("Surveillance des mods : " + etat
                    + " — ces fichiers ne sont ni comptes comme modifies, ni "
                    + "reproches.");
    }
  }
}

module.exports = {
  SurveillanceMods, empreinteDossier, comparer, PERIODE_MS, INCONNU,
};
