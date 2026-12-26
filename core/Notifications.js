"use strict";

const { montant } = require("./Montants");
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

/* Fenetre du filet anti-doublon, en millisecondes.
 *
 * Le filet existe pour un cas precis : une condition d'observation qui se
 * trompe et reannonce la MEME chose a chaque relance. C'est arrive — cinq
 * annonces de credit identiques en relancant cinq fois — et ces cinq-la
 * tombaient en quelques minutes.
 *
 * Il balayait le journal ENTIER, sans limite de temps, et supprimait donc
 * aussi les vrais retours :
 *
 *   - banni, puis debanni, puis banni a nouveau : le second bannissement
 *     n'etait pas annonce ;
 *   - deux credits du meme montant : le second non plus, le titre portant
 *     la somme ;
 *   - une licence retiree puis re-accordee ;
 *   - et le plus facile a produire : quelqu'un demande en ami, on refuse, il
 *     redemande. La note est « <pseudo> veut t'ajouter. », donc identique, et
 *     la seconde demande n'apparaissait jamais.
 *
 * Ce sont precisement les annonces qui comptent le plus. Un bannissement
 * qu'on ne voit pas vaut moins qu'un doublon qu'on voit.
 *
 * Dix minutes separent les deux cas sans avoir a les distinguer : une rafale
 * de relances tient dedans, un vrai retour d'evenement non. Et la cause
 * premiere de la rafale — comparer deux soldes de SOURCES differentes — est
 * corrigee par ailleurs ; ce filet n'est plus que la ceinture. */
const FENETRE_DOUBLON_MS = 10 * 60 * 1000;

/* Au-dessous, c'est du temps de jeu : dix pieces par heure, donc jamais
   plus de quelques dizaines entre deux observations. Au-dessus, quelqu'un
   a credite le compte a la main.

   Declaree ICI et non en fin de fichier, ou elle se trouvait : `observer()`
   la lit, et une constante declaree apres son lecteur ne tient que parce que
   personne n'appelle cette methode pendant l'evaluation du module. C'est une
   condition qu'un appel ajoute plus haut suffirait a briser, et le meme piege
   a ete ferme dans renderer/app.js. */
const SEUIL_CREDIT = 200;

/** Un fichier de journal plus gros que cela n'est plus un journal. */
const TAILLE_MAX = 512 * 1024;

const TYPES = new Set([
  "ami",        // demande d'ami recue
  "message",    // message prive recu d'un ami
  "groupe",     // invitation dans un groupe d'amis
  "licence",    // licence accordee, refusee, expiree
  "bannissement",
  "coins",      // credit recu sans achat de notre part
  "achat",      // confirmation d'achat
  "cadeau",     // cosmetique offert par un administrateur
  "systeme",
  "banque",     // operation administrative sur le compte (DGFO)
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

    /* Combien de notifications ont REELLEMENT ete creees depuis le
       demarrage. `observer()` s'en sert pour rendre un compte juste : il
       comptait ses propres appels a `ajouter`, dont certains sont filtres
       comme doublons. Voir le commentaire de `observer()`. */
    this._creees = 0;

    /* Les pieces que le serveur disait posseder au dernier releve. null tant
       qu'aucun releve n'a eu lieu : le premier POSE le repere sans rien
       annoncer, sinon un launcher neuf annoncerait toute la collection comme
       autant de cadeaux. Tenu a part de `repere` : il ne se compare pas
       champ a champ avec le solde ou la licence. */
    this.cosmetiquesVus = null;

    /* Les pieces achetees par le joueur pendant cette session. Une
       reconciliation partie avant l'achat et revenue apres ecrase la liste
       vue ; sans cet ensemble, la piece reapparaitrait au releve suivant
       comme un cadeau. */
    this._achetes = new Set();

    /* Le dernier message non lu vu, par ami (uuid -> id), et le nombre
       d'invitations de groupe. null tant qu'aucun releve n'a eu lieu : le
       premier POSE le repere en silence. Tenu en memoire seulement : au
       redemarrage, les non-lus s'affichent en pastille sur la page Amis, ils
       n'ont pas a etre reannonces un par un. */
    this.messagesVus = null;
    this.invitationsVues = null;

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
      if (Array.isArray(d.cosmetiques)) {
        this.cosmetiquesVus = d.cosmetiques.map(String).slice(0, 2000);
      }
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
        JSON.stringify({ liste: this.liste, repere: this.repere,
                         cosmetiques: this.cosmetiquesVus }), "utf8");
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

    /* Rien deux fois.
     *
     * Le filet de securite, en plus des conditions propres a chaque
     * evenement. Celles-ci peuvent se tromper — celle du solde s'est
     * trompee, et le proprietaire a eu cinq fois la meme annonce de credit
     * en relancant cinq fois le launcher. Une notification repetee apprend
     * surtout a ignorer la pastille, et la fois ou elle comptera vraiment,
     * personne ne la lira.
     *
     * On compare le type, le titre et la note : ce sont exactement les trois
     * choses que le joueur LIT. Deux annonces qui se lisent pareil sont la
     * meme annonce, quelle que soit la raison qui les a produites.
     *
     * On balaye les entrees RECENTES, pas le journal entier : les evenements
     * s'intercalent, donc on ne peut pas se limiter a la derniere — mais
     * au-dela de la fenetre, une annonce identique est un vrai retour
     * d'evenement, pas un doublon. Voir FENETRE_DOUBLON_MS. */
    /* Sans « § » ni caracteres de controle : le jeu lit « § » comme un code de couleur, et un pseudo
       ou un message d'ami pourrait sinon fabriquer une fausse alerte (rouge, « critique »...) en jeu. */
    const nettoyer = (s, max) => String(s || "").replace(/[\u0000-\u001f\u007f\u00a7]/g, " ").replace(/ {2,}/g, " ").trim().slice(0, max);
    const titrePropre = nettoyer(titre, 120);
    const notePropre = nettoyer(note, 300);

    const limite = Date.now() - FENETRE_DOUBLON_MS;
    const dejaLa = this.liste.find((x) => {
      if (x.type !== type || x.titre !== titrePropre || x.note !== notePropre) {
        return false;
      }
      /* Une date illisible — journal edite a la main, horloge changee — ne
         doit pas faire passer l'entree pour eternellement recente : dans le
         doute on annonce, ce qui est le defaut le moins couteux. */
      const quand = Date.parse(x.date);
      return Number.isFinite(quand) && quand >= limite;
    });
    if (dejaLa) return dejaLa;

    /* `titrePropre` et `notePropre`, et non un second nettoyage identique.
     *
     * Les deux calculs etaient ecrits deux fois : une fois pour comparer,
     * une fois pour ranger. Tant qu'ils donnent le meme resultat, personne
     * ne voit rien ; le jour ou l'un des deux change — une limite de
     * longueur ajustee, un `trim()` ajoute — le filet anti-doublon compare
     * autre chose que ce qui est stocke, et cesse de filtrer sans qu'aucun
     * test ne tombe. Une regle, une ecriture. */
    const n = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      type,
      titre: titrePropre,
      note: notePropre,
      ton: ton === "good" || ton === "bad" || ton === "warn" || ton === "crit" ? ton : "",
      date: new Date().toISOString(),
      lue: false,
    };
    this.liste.push(n);
    this._creees++;
    if (this.liste.length > MAX) this.liste = this.liste.slice(-MAX);
    this._ecrire();
    if (this.onNouvelle) {
      try { this.onNouvelle(n); } catch { /* un ecouteur qui leve ne doit pas perdre la notification */ }
    }
    return n;
  }

  /**
   * Compare la liste des pieces que le serveur dit posseder a celle du
   * releve precedent, et annonce chaque piece nouvelle comme un cadeau.
   *
   * @param {string[]} ids  les pieces possedees selon le serveur
   * @param {(id:string)=>string} [nomDe]  nom lisible d'une piece
   * @returns {number} cadeaux annonces
   */
  observerCosmetiques(ids, nomDe) {
    if (!Array.isArray(ids)) return 0;
    const maintenant = ids.map(String);

    if (this.cosmetiquesVus === null) {
      this.cosmetiquesVus = maintenant;
      this._ecrire();
      return 0;
    }

    const connus = new Set(this.cosmetiquesVus);
    const nouveaux = maintenant.filter((id) => !connus.has(id) && !this._achetes.has(id));
    const avant = this._creees;

    for (const id of nouveaux.slice(0, 5)) {
      let nom = id;
      try { nom = (nomDe && nomDe(id)) || id; } catch { /* le nom n'est qu'un confort */ }
      this.ajouter("cadeau", "Nouveau cadeau",
        "Tu as recu le cosmetique " + nom + ".", "good");
    }
    if (nouveaux.length > 5) {
      this.ajouter("cadeau", "Nouveau cadeau",
        "Et " + (nouveaux.length - 5) + " autres cosmetiques.", "good");
    }

    this.cosmetiquesVus = maintenant;
    this._ecrire();
    return this._creees - avant;
  }

  /** Une piece achetee par le joueur n'est pas un cadeau : on la note sans bruit. */
  reconnaitreCosmetique(id) {
    const s = String(id);
    this._achetes.add(s);
    if (this.cosmetiquesVus === null) return;
    if (this.cosmetiquesVus.includes(s)) return;
    this.cosmetiquesVus.push(s);
    this._ecrire();
  }

  /**
   * Oublie les reperes (solde, licence, pieces vues) : a la connexion ou a la
   * deconnexion d'un compte. Le compte suivant n'a pas le meme portefeuille ;
   * comparer son solde a celui du precedent annoncerait un credit ou un
   * retrait d'administrateur qui n'a jamais eu lieu. Le releve suivant pose
   * un repere neuf, en silence.
   */
  oublier() {
    this.repere = null;
    this.cosmetiquesVus = null;
    this.messagesVus = null;
    this.invitationsVues = null;
    this._achetes.clear();
    this._ecrire();
  }

  /**
   * Messages prives non lus et invitations de groupe, tels que /chat/unread
   * les rend. Annonce un message quand le dernier non lu d'un ami a avance
   * depuis le releve precedent, et une invitation quand leur nombre monte.
   * Rend le nombre de notifications creees.
   *
   * @param {object} r
   * @param {{uuid:string, pseudo:string, n:number, last_id:string, preview:string}[]} r.conversations
   * @param {number} r.invitations
   */
  observerMessages(r) {
    if (!r || !Array.isArray(r.conversations)) return 0;
    const creeesAvant = this._creees;
    const vus = new Map();
    for (const c of r.conversations) {
      if (!c || typeof c.uuid !== "string") continue;
      const id = Number(c.last_id);
      if (Number.isSafeInteger(id) && id > 0) vus.set(c.uuid, { id, c });
    }
    const invitations = Number.isSafeInteger(r.invitations) && r.invitations >= 0 ? r.invitations : null;

    if (this.messagesVus !== null) {
      const neufs = [...vus.values()].filter(({ id, c }) => id > (this.messagesVus.get(c.uuid) || 0));
      if (neufs.length === 1) {
        const c = neufs[0].c;
        this.ajouter("message", "Message de " + String(c.pseudo || "?").slice(0, 32),
          String(c.preview || "").slice(0, 120));
      } else if (neufs.length > 1) {
        this.ajouter("message", neufs.length + " conversations non lues",
          neufs.map(({ c }) => String(c.pseudo || "?").slice(0, 32)).join(", "));
      }
    }
    if (this.invitationsVues !== null && invitations !== null && invitations > this.invitationsVues) {
      this.ajouter("groupe", "Invitation de groupe", "Un ami t'invite dans un groupe : ouvre Amis > Groupes.");
    }

    /* Un ami dont tout est lu disparait de la reponse : on oublie son
       repere, et son prochain message sera bien annonce. */
    this.messagesVus = new Map([...vus].map(([u, { id }]) => [u, id]));
    if (invitations !== null) this.invitationsVues = invitations;
    return this._creees - creeesAvant;
  }

  /**
   * Ce qui est arrive APRES la notification `apres`, pour le jeu.
   *
   * - repere inconnu ou vide : aucune notification, seulement le repere courant.
   *   Le jeu qui s'ouvre ne doit pas rejouer les annonces des jours passes.
   * - le journal est borne (MAX) : un repere sorti du journal vaut « inconnu ».
   *
   * Les champs rendus sont ceux qu'on AFFICHE ; rien d'interne ne part.
   */
  depuis(apres) {
    const dernier = this.liste.length ? this.liste[this.liste.length - 1].id : "";
    const i = apres ? this.liste.findIndex((n) => n.id === apres) : -1;
    if (i < 0) return { ok: true, notifs: [], dernier };
    const neuves = this.liste.slice(i + 1, i + 1 + 20).map((n) => ({
      id: n.id, type: n.type, titre: n.titre, note: n.note, ton: n.ton,
    }));
    return { ok: true, notifs: neuves, dernier: neuves.length ? neuves[neuves.length - 1].id : apres };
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
   * @param {number}  [etat.coins]     solde
   * @param {string}  [etat.source]    d'ou vient ce solde : "serveur" ou "local"
   * @param {string[]}[etat.demandes]  identifiants des demandes d'ami RECUES
   * @returns {number} nombre de notifications REELLEMENT ajoutees
   *
   * Il comptait ses propres appels a `ajouter`, un par un — alors que
   * `ajouter` en filtre certains comme doublons et ne cree alors rien. Le
   * compte rendu pouvait donc annoncer trois notifications quand zero
   * avaient ete posees.
   *
   * Personne ne lisait ce retour, et c'est precisement ce qui rendait
   * l'ecart invisible : la documentation promettait une chose, le code en
   * faisait une autre, et aucun appelant ne les confrontait. Le premier a
   * s'en servir — « afficher une pastille si observer() > 0 » — aurait
   * herite du defaut sans jamais soupconner ce module.
   */
  /**
   * Ce que dit la notification d'un gain, selon le dernier mouvement positif
   * que le relais a enregistre. Avant, toute hausse etait « Credit d'un
   * administrateur », y compris le temps de jeu, les virements et les gains
   * d'investissement.
   */
  static origineDuGain(origine) {
    const type = origine && typeof origine.type === "string" ? origine.type : "";
    const desc = origine && typeof origine.description === "string" ? origine.description.trim() : "";
    if (type === "reward" && /trader/i.test(desc)) return "Gain Trader : Ory Coins gagnes en jouant, au taux Trader.";
    if (type === "reward" && /temps de jeu/i.test(desc)) return "Recompense temps de jeu (Ory Coins gagnes en jouant).";
    if (type === "reward" && /rembours|annulation/i.test(desc)) return "Remboursement : " + desc + ".";
    if (type === "admin") return "Votre solde a ete modifie par un administrateur.";
    if (type === "transfer") return "Vous avez recu un virement en votre faveur.";
    if (type === "invest" && /^commission/i.test(desc)) return "Commission sur ton actif (Invest).";
    if (type === "invest") return "Gain d'investissement.";
    if (type === "promo") return "Code promo.";
    if (desc) return desc.charAt(0).toUpperCase() + desc.slice(1) + ".";
    return "Ton solde a augmente.";
  }

  /**
   * Ce que dit la notification d'une BAISSE du solde, selon le dernier
   * mouvement negatif du relais. Avant, toute baisse etait « modifie par un
   * administrateur », y compris l'achat d'un abonnement (19/12/2026).
   */
  static origineDeLaBaisse(origine) {
    const type = origine && typeof origine.type === "string" ? origine.type : "";
    if (type === "purchase") return "Ton solde a ete modifie suite a un achat.";
    if (type === "admin") return "Votre solde a ete modifie par un administrateur.";
    if (type === "transfer") return "Virement envoye.";
    if (type === "invest") return "Achat d'investissement.";
    return "Ton solde a baisse.";
  }

  observer(etat) {
    const creeesAvant = this._creees;
    const vu = {
      licence: typeof etat.licence === "string" ? etat.licence : null,
      coins: Number.isFinite(etat.coins) ? etat.coins : null,
      /* D'ou vient le solde. Le launcher en a DEUX : celui du serveur et un
         portefeuille local hors-ligne, figes a des valeurs tres differentes.
         Au demarrage, le premier releve tombe souvent avant que la session
         relais existe et rend donc le local ; le suivant rend le serveur.
         Comparer ces deux-la revenait a annoncer un credit de quatorze mille
         pieces a chaque lancement — le proprietaire l'a eu cinq fois de
         suite. Un changement de SOURCE n'est pas un changement de VALEUR. */
      source: etat.source === "serveur" || etat.source === "local"
        ? etat.source : null,
      /* null, et non [], quand le champ manque : « je ne sais pas » n'est
         pas « aucune demande ». Voir la fusion du repere plus bas. */
      demandes: Array.isArray(etat.demandes) ? etat.demandes.map(String) : null,
    };

    /* Premiere observation : on pose le repere, on se tait. Voir l'en-tete. */
    if (!this.repere) {
      this.repere = vu;
      this._ecrire();
      return 0;
    }

    const avant = this.repere;

    /* --- Licence et bannissement ---------------------------------- */
    if (vu.licence && avant.licence && vu.licence !== avant.licence) {
      if (vu.licence === "active") {
        this.ajouter("licence", "Licence EverGreen accordee",
          "Tu peux lancer le jeu.", "good");
      } else if (vu.licence === "banned") {
        this.ajouter("bannissement", "Compte banni",
          "Contacte un administrateur si tu penses que c'est une erreur.", "bad");
      } else if (avant.licence === "banned") {
        /* Debannissement : le statut quitte « banned » pour autre chose que
           « active ».
         *
         * Le cas « banned -> active » ne passe PAS ici : il est capte plus
         * haut par « Licence accordee », qui dit l'essentiel. Le message
         * portait pourtant un `vu.licence === "active" ? "Ta licence est
         * active." : …` — une branche que rien ne pouvait atteindre, et qui
         * laissait croire en la lisant que les deux cas etaient traites ici.
         * Une condition morte dans une expression ne leve rien et se relit
         * comme une intention tenue.
         *
         * Merite d'etre dit meme si la licence n'est pas encore accordee :
         * c'est une bonne nouvelle en soi. */
        this.ajouter("bannissement", "Bannissement leve",
          "Ta licence reste a accorder.", "good");
      } else if (vu.licence === "refused") {
        this.ajouter("licence", "Demande de licence refusee", "", "bad");
      } else if (vu.licence === "expired") {
        this.ajouter("licence", "Licence expiree",
          "Demande un renouvellement a un administrateur.", "bad");
      }
    }

    /* --- Credit recu ----------------------------------------------- */
    /* Les deux releves doivent venir de la MEME source. Sans cette
       condition, le passage du portefeuille local au portefeuille serveur
       — qui se produit a chaque demarrage, dans cet ordre — se lit comme un
       gain enorme. */
    const memeSource = vu.source != null && vu.source === avant.source;

    if (memeSource && vu.coins != null && avant.coins != null && vu.coins > avant.coins) {
      /* On n'annonce QUE les hausses non expliquees par nos propres gains.
         Le temps de jeu est verse par quart d'heure et ne surprend
         personne ; un credit d'administrateur, si. Le seuil separe les
         deux sans avoir a les distinguer a la source. */
      const gagne = vu.coins - avant.coins;
      /* Le seuil ne sert qu'au portefeuille LOCAL, ou le temps de jeu arrive
         par petits versements que rien ne reporte au repere. Sur le serveur,
         tout gain du joueur (temps de jeu, code promo, achat) est porte au
         repere par le launcher au moment ou il a lieu : ce qui reste est un
         ajout d'administrateur, meme de quelques pieces. */
      const seuil = vu.source === "serveur" ? 1 : SEUIL_CREDIT;
      if (gagne >= seuil) {
        this.ajouter("coins", montant(gagne) + " Ory Coins recus",
          Notifications.origineDuGain(vu.source === "serveur" ? etat.origine : null), "good");
      }
    }

    /* --- Credit retire ---------------------------------------------- */
    /* Une BAISSE du solde serveur que ni un achat ni rien d'autre cote
       launcher n'explique : l'achat reporte son solde dans le repere avant
       que la synchronisation ne regarde (voir observerNotifs dans main.js).
       Meme condition de source que la hausse — le portefeuille local n'est
       pas celui du serveur. */
    if (memeSource && vu.source === "serveur" && vu.coins != null
        && avant.coins != null && vu.coins < avant.coins
        /* Un retrait de la DGFO a son propre avis, avec le montant exact. */
        && !(etat.baisse && etat.baisse.type === "dgfo")) {
      const perdu = avant.coins - vu.coins;
      /* Achat, virement envoye, investissement : le joueur l a fait lui-meme. */
      const parLui = etat.baisse && ["purchase", "transfer", "invest"].includes(etat.baisse.type);
      this.ajouter("coins", montant(perdu) + " Ory Coins retires",
        Notifications.origineDeLaBaisse(etat.baisse), parLui ? "" : "bad");
    }

    /* --- Demandes d'ami -------------------------------------------- */
    /* Seulement si les DEUX releves portent la liste : un repere qui n'en a
       jamais eu se pose en silence, comme une premiere observation, au lieu
       d'annoncer d'un coup des demandes vieilles de semaines. */
    const connues = new Set(avant.demandes || []);
    const nouvelles = vu.demandes && Array.isArray(avant.demandes)
      ? vu.demandes.filter((d) => !connues.has(d)) : [];
    if (nouvelles.length === 1) {
      this.ajouter("ami", "Demande d'ami", nouvelles[0] + " veut t'ajouter.");
    } else if (nouvelles.length > 1) {
      this.ajouter("ami", nouvelles.length + " demandes d'ami",
        nouvelles.slice(0, 3).join(", ") + (nouvelles.length > 3 ? "..." : ""));
    }

    /* FUSION champ par champ, et non remplacement.
     *
     * `this.repere = vu` ecrasait le repere disque par null ou [] des qu'un
     * releve arrivait incomplet (relais muet sur un champ, appel partiel).
     * Au releve complet suivant, tout paraissait neuf : les demandes d'ami
     * en attente etaient reannoncees, et une licence passee a null perdait
     * sa transition. On ne remplace donc que ce qui a ete fourni et valide.
     *
     * Le solde et sa source vont ENSEMBLE : un solde n'a de sens que rapporte
     * a sa source (voir `memeSource`). Fourni, il emporte sa source, meme
     * inconnue — la comparaison suivante sera alors simplement sautee ;
     * absent, on garde l'ancien couple intact. */
    const suivant = { ...avant };
    if (vu.licence != null) suivant.licence = vu.licence;
    if (vu.coins != null) { suivant.coins = vu.coins; suivant.source = vu.source; }
    if (vu.demandes != null) suivant.demandes = vu.demandes;
    this.repere = suivant;
    this._ecrire();
    return this._creees - creeesAvant;
  }
}

module.exports = { Notifications, MAX, TYPES, SEUIL_CREDIT };
