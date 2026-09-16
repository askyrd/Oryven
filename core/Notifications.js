"use strict";

const fs = require("fs");
const path = require("path");

/**
 * Le journal des notifications, et ce qui les declenche.
 *
 * ------------------------------------------------------------------------
 * Pourquoi un module plutot que des appels disperses
 * ------------------------------------------------------------------------
 *
 * Tout ce qui merite une notification est un CHANGEMENT : une licence qui
 * passe d'« en attente » a « acceptee », un solde qui monte sans qu'on ait
 * rien achete, une demande d'ami qui apparait. Aucun de ces evenements n'est
 * annonce par le relais — le launcher les decouvre en comparant ce qu'il
 * voit maintenant a ce qu'il voyait avant.
 *
 * Semer ces comparaisons dans les quatre endroits qui interrogent le relais
 * donnerait quatre memoires separees du « avant », et quatre facons
 * subtilement differentes de decider qu'il s'est passe quelque chose. C'est
 * exactement ainsi qu'on obtient une notification qui part deux fois, ou une
 * qui ne part jamais.
 *
 * Une seule fonction compare donc : `observer()`. On lui donne l'etat
 * courant ; elle rend les evenements a annoncer et retient l'etat pour la
 * fois suivante.
 *
 * ------------------------------------------------------------------------
 * Le premier passage n'annonce rien
 * ------------------------------------------------------------------------
 *
 * Sans cette regle, le premier demarrage apres installation annoncerait
 * « licence acceptee », « 15 000 pieces recues » et toutes les demandes
 * d'ami en attente d'un coup — des evenements qui datent parfois de
 * semaines. Une premiere observation POSE le repere et se tait.
 *
 * ------------------------------------------------------------------------
 * Ce qui est garde sur le disque
 * ------------------------------------------------------------------------
 *
 * Le journal ET le repere. Le repere surtout : sans lui, chaque redemarrage
 * serait un premier passage, et le launcher ne remarquerait plus jamais
 * qu'une licence a ete accordee pendant qu'il etait ferme — soit precisement
 * le moment ou elle a le plus de chances de l'etre.
 */

/** Au-dela, les plus anciennes tombent. Un journal sans fin ne se lit pas. */
const MAX = 60;

/** Un fichier de journal plus gros que cela n'est plus un journal. */
const TAILLE_MAX = 512 * 1024;

const TYPES = new Set([
  "ami",        // demande d'ami recue
  "licence",    // licence accordee, refusee, expiree
  "bannissement",
  "coins",      // credit recu sans achat de notre part
  "achat",      // confirmation d'achat
  "systeme",
]);

class Notifications {
  /**
   * @param {string} dossier  ou ranger notifications.json
   * @param {(n:object)=>void} [onNouvelle]  appele pour chaque notification ajoutee
   */
  constructor(dossier, onNouvelle) {
    this.fichier = path.join(dossier, "notifications.json");
    this.onNouvelle = typeof onNouvelle === "function" ? onNouvelle : null;
    this.liste = [];
    this.repere = null;   // null = aucune observation encore faite
    this._charger();
  }

  _charger() {
    try {
      if (!fs.existsSync(this.fichier)) return;
      if (fs.statSync(this.fichier).size > TAILLE_MAX) return;
      const d = JSON.parse(fs.readFileSync(this.fichier, "utf8"));
      if (Array.isArray(d.liste)) {
        this.liste = d.liste
          .filter((n) => n && typeof n === "object" && TYPES.has(n.type))
          .slice(-MAX);
      }
      if (d.repere && typeof d.repere === "object") this.repere = d.repere;
    } catch {
      /* Journal illisible : on repart d'un journal vide plutot que de
         refuser de demarrer. Perdre des notifications deja vues est sans
         consequence ; empecher le launcher de s'ouvrir n'en serait pas. */
    }
  }

  _ecrire() {
    try {
      fs.mkdirSync(path.dirname(this.fichier), { recursive: true });
      const tmp = this.fichier + ".tmp";
      fs.writeFileSync(tmp,
        JSON.stringify({ liste: this.liste, repere: this.repere }), "utf8");
      fs.renameSync(tmp, this.fichier);
    } catch { /* l'ecriture rate : le journal vit en memoire pour cette session */ }
  }

  /* ------------------------------------------------------------------ */

  /**
   * Ajoute une notification et la signale.
   * @param {string} type   l'un de TYPES
   * @param {string} titre
   * @param {string} [note]
   * @param {string} [ton]  "good" | "bad" | undefined
   */
  ajouter(type, titre, note, ton) {
    if (!TYPES.has(type)) type = "systeme";
    const n = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      type,
      titre: String(titre || "").slice(0, 120),
      note: String(note || "").slice(0, 300),
      ton: ton === "good" || ton === "bad" ? ton : "",
      date: new Date().toISOString(),
      lue: false,
    };
    this.liste.push(n);
    if (this.liste.length > MAX) this.liste = this.liste.slice(-MAX);
    this._ecrire();
    if (this.onNouvelle) {
      try { this.onNouvelle(n); } catch { /* un ecouteur qui leve ne doit pas perdre la notification */ }
    }
    return n;
  }

  /** Les notifications, la plus recente d'abord, et le compte de non-lues. */
  etat() {
    return {
      liste: [...this.liste].reverse(),
      nonLues: this.liste.filter((n) => !n.lue).length,
    };
  }

  marquerLues() {
    let change = false;
    for (const n of this.liste) if (!n.lue) { n.lue = true; change = true; }
    if (change) this._ecrire();
    return change;
  }

  vider() {
    if (!this.liste.length) return false;
    this.liste = [];
    this._ecrire();
    return true;
  }

  /* ------------------------------------------------------------------ */

  /**
   * Compare l'etat courant au precedent et annonce ce qui a change.
   *
   * @param {object} etat
   * @param {string}  [etat.licence]   "active" | "pending" | "refused" | "banned" | "expired"
   * @param {number}  [etat.coins]     solde serveur
   * @param {string[]}[etat.demandes]  identifiants des demandes d'ami RECUES
   * @returns {number} nombre de notifications ajoutees
   */
  observer(etat) {
    const vu = {
      licence: typeof etat.licence === "string" ? etat.licence : null,
      coins: Number.isFinite(etat.coins) ? etat.coins : null,
      demandes: Array.isArray(etat.demandes) ? etat.demandes.map(String) : [],
    };

    /* Premiere observation : on pose le repere, on se tait. Voir l'en-tete. */
    if (!this.repere) {
      this.repere = vu;
      this._ecrire();
      return 0;
    }

    const avant = this.repere;
    let n = 0;

    /* --- Licence et bannissement ---------------------------------- */
    if (vu.licence && avant.licence && vu.licence !== avant.licence) {
      if (vu.licence === "active") {
        this.ajouter("licence", "Licence EverGreen accordee",
          "Tu peux lancer le jeu.", "good");
        n++;
      } else if (vu.licence === "banned") {
        this.ajouter("bannissement", "Compte banni",
          "Contacte un administrateur si tu penses que c'est une erreur.", "bad");
        n++;
      } else if (avant.licence === "banned") {
        /* Debannissement : le statut quitte « banned » pour autre chose.
           Merite d'etre dit meme si la licence n'est pas encore accordee —
           c'est une bonne nouvelle en soi. */
        this.ajouter("bannissement", "Bannissement leve",
          vu.licence === "active" ? "Ta licence est active."
                                  : "Ta licence reste a accorder.", "good");
        n++;
      } else if (vu.licence === "refused") {
        this.ajouter("licence", "Demande de licence refusee", "", "bad");
        n++;
      } else if (vu.licence === "expired") {
        this.ajouter("licence", "Licence expiree",
          "Demande un renouvellement a un administrateur.", "bad");
        n++;
      }
    }

    /* --- Credit recu ----------------------------------------------- */
    if (vu.coins != null && avant.coins != null && vu.coins > avant.coins) {
      /* On n'annonce QUE les hausses non expliquees par nos propres gains.
         Le temps de jeu est verse par quart d'heure et ne surprend
         personne ; un credit d'administrateur, si. Le seuil separe les
         deux sans avoir a les distinguer a la source. */
      const gagne = vu.coins - avant.coins;
      if (gagne >= SEUIL_CREDIT) {
        this.ajouter("coins", gagne.toLocaleString("fr-FR") + " Ever Coins recus",
          "Credit d'un administrateur.", "good");
        n++;
      }
    }

    /* --- Demandes d'ami -------------------------------------------- */
    const connues = new Set(avant.demandes || []);
    const nouvelles = vu.demandes.filter((d) => !connues.has(d));
    if (nouvelles.length === 1) {
      this.ajouter("ami", "Demande d'ami", nouvelles[0] + " veut t'ajouter.");
      n++;
    } else if (nouvelles.length > 1) {
      this.ajouter("ami", nouvelles.length + " demandes d'ami",
        nouvelles.slice(0, 3).join(", ") + (nouvelles.length > 3 ? "..." : ""));
      n++;
    }

    this.repere = vu;
    this._ecrire();
    return n;
  }
}

/* Au-dessous, c'est du temps de jeu : cinq pieces par heure, donc jamais
   plus de quelques dizaines entre deux observations. Au-dessus, quelqu'un
   a credite le compte a la main. */
const SEUIL_CREDIT = 200;

module.exports = { Notifications, MAX, TYPES, SEUIL_CREDIT };
