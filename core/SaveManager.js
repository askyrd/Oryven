"use strict";

/**
 * SaveManager — persistance locale de la progression.
 *
 * Format retenu : JSON plutot que SQLite. Le volume est minuscule (quelques
 * kilo-octets : un solde, un compteur, deux listes d'identifiants), et SQLite
 * imposerait une dependance native a recompiler pour chaque version
 * d'Electron et chaque architecture. Le JSON se lit aussi a la main en cas
 * de probleme, ce qui compte pour un fichier que l'utilisateur possede.
 *
 * ------------------------------------------------------------------------
 * Ce que l'integrite protege, et ce qu'elle ne protege pas
 * ------------------------------------------------------------------------
 *
 * Le fichier est signe par un HMAC-SHA256. La cle derive d'un identifiant
 * propre a la machine, melange a une valeur fixe du programme.
 *
 * Cela arrete :
 *   - l'edition directe du fichier (ouvrir le JSON, changer le solde) ;
 *   - la copie d'une sauvegarde d'une machine vers une autre ;
 *   - la corruption silencieuse (coupure de courant en pleine ecriture).
 *
 * Cela n'arrete PAS quelqu'un qui lit le code source du launcher : la cle y
 * figure, il peut donc recalculer une signature valide. C'est inherent a
 * tout systeme purement local — le programme doit pouvoir verifier seul,
 * donc il detient le secret, donc l'utilisateur le detient aussi.
 *
 * Une protection reelle demanderait que le serveur fasse autorite sur le
 * solde. Tant que tout est local, l'objectif honnete est de rendre la triche
 * volontaire et non accidentelle, pas de la rendre impossible.
 */

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

/* Le taux de gain vient de la MONNAIE, qui en est proprietaire.
 *
 * `repair()` plafonne le compteur de gains a ce que le temps de jeu doit, et
 * le calculait avec un `* 5` nu — une troisieme ecriture d'un taux ecrit
 * ailleurs sous un nom. Si le taux changeait, ce litteral resterait : le
 * compteur serait ramene a une valeur calculee avec l'ANCIEN taux, et le
 * joueur se verrait soit recredite pour du temps deja paye, soit prive de
 * tout gain futur.
 *
 * C'est le defaut nomme a la vingt-et-unieme passe — une borne ecrite six
 * fois, dont cinq sans nom. Ici on ne la recopie plus : on va la chercher.
 * La dependance ne porte que sur deux nombres, jamais sur un comportement, et
 * `CurrencyManager` ne requiert rien, donc aucun cycle. */
const { COINS_PER_HOUR, MS_PER_HOUR } = require("./CurrencyManager");

/* Valeur fixe du programme. Sa presence en clair est assumee : voir l'en-tete. */
const PEPPER = "evergreen.save.v1.9f3a2c7e";

const SCHEMA_VERSION = 1;

/** Etat neuf, utilise au premier lancement et apres une sauvegarde illisible. */
function blankState() {
  return {
    schema: SCHEMA_VERSION,
    coins: 0,
    playtimeMs: 0,
    coinsAwarded: 0,        // coins deja verses pour le temps de jeu
    owned: [],              // identifiants de cosmetiques achetes
    equipped: {},           // categorie -> identifiant
    redeemedCodes: [],      // empreintes des codes deja utilises
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

class SaveManager {
  /**
   * @param {string} dataDir  dossier de donnees du launcher
   * @param {object} logger   objet avec .info / .warn / .error
   */
  constructor(dataDir, logger = console) {
    this.dir = dataDir;
    this.file = path.join(dataDir, "profile.json");
    this.log = logger;
    this.state = blankState();
    this.key = this._deriveKey();
    this._dirty = false;
    this._flushTimer = null;
  }

  /* ---------------------------------------------------------------- */
  /* Signature                                                         */
  /* ---------------------------------------------------------------- */

  /**
   * Cle liee a la machine.
   *
   * On evite os.hostname(), que l'utilisateur peut changer : la sauvegarde
   * deviendrait invalide apres un simple renommage du poste. Les elements
   * retenus ne bougent pas au cours de la vie d'une installation.
   */
  _deriveKey() {
    const parts = [
      PEPPER,
      os.platform(),
      os.arch(),
      os.userInfo().username || "",
      os.homedir() || "",
    ];
    return crypto.createHash("sha256").update(parts.join("\u0000")).digest();
  }

  _sign(payload) {
    return crypto.createHmac("sha256", this.key).update(payload).digest("hex");
  }

  /* ---------------------------------------------------------------- */
  /* Coherence                                                         */
  /* ---------------------------------------------------------------- */

  /**
   * Repare ce qui peut l'etre, AVANT de valider.
   *
   * `validate()` a raison de signaler une piece equipee mais non possedee.
   * En faire un motif de rejet, en revanche, met tout le profil en
   * quarantaine — solde, temps de jeu, collection entiere — pour une
   * incoherence qui se corrige en retirant une entree d'un objet.
   *
   * C'est exactement le piege que l'auteur de ce fichier a deja identifie
   * pour le temps de jeu, deux paragraphes plus bas : « la validation doit
   * proteger la progression, pas la detruire ». La borne relative a l'age du
   * profil a ete corrigee pour cette raison ; ce controle-ci etait reste.
   *
   * On repare donc, on le DIT, et on valide ensuite. Ce qui reste signale
   * apres reparation est une vraie anomalie.
   *
   * @returns {string[]} liste des reparations effectuees, vide si aucune
   */
  static repair(state) {
    const faites = [];
    if (!state || typeof state !== "object") return faites;

    /* Une piece equipee sans etre possedee : on la desequipe. Le joueur perd
       un chapeau, pas cent heures de jeu. */
    if (state.equipped && typeof state.equipped === "object" && !Array.isArray(state.equipped)) {
      const owned = new Set(Array.isArray(state.owned) ? state.owned : []);
      for (const [cat, id] of Object.entries(state.equipped)) {
        if (id !== null && !owned.has(id)) {
          delete state.equipped[cat];
          faites.push(`desequipe ${cat} -> ${id} (non possedee)`);
        }
      }
    }

    /* Doublons dans la liste des achats : ils ne cassent rien mais faussent
       le compteur de collection affiche au joueur. */
    if (Array.isArray(state.owned)) {
      const vus = new Set();
      const uniques = state.owned.filter((x) => {
        if (typeof x !== "string" || vus.has(x)) return false;
        vus.add(x);
        return true;
      });
      if (uniques.length !== state.owned.length) {
        faites.push(`${state.owned.length - uniques.length} achat(s) en double retire(s)`);
        state.owned = uniques;
      }
    }

    /* Le compteur de gains ne peut pas depasser ce que le temps de jeu doit :
       s'il le fait, le joueur ne recevrait plus jamais rien. On le ramene. */
    if (typeof state.playtimeMs === "number" && Number.isFinite(state.playtimeMs)
        && typeof state.coinsAwarded === "number" && Number.isFinite(state.coinsAwarded)) {
      const du = Math.floor((state.playtimeMs / MS_PER_HOUR) * COINS_PER_HOUR);
      if (state.coinsAwarded > du) {
        faites.push(`compteur de gains ramene de ${state.coinsAwarded} a ${du}`);
        state.coinsAwarded = du;
      }
    }

    /* Une date de creation illisible ne vaut pas cent heures de jeu.
     *
     * `validate()` la refusait, et un refus met TOUT le profil en
     * quarantaine : solde, temps de jeu, collection. Or ce champ, de l'aveu
     * du commentaire qui l'accompagne, « sert a l'affichage et a d'eventuelles
     * migrations » — il est decoratif. Le rejet coutait la progression
     * entiere pour une chaine abimee.
     *
     * On la remplace par la date de derniere mise a jour quand elle est
     * lisible, faute de quoi par maintenant : les deux sont fausses, mais
     * fausses de quelques jours au lieu de detruire le fichier. */
    if (state.createdAt !== undefined
        && !Number.isFinite(Date.parse(state.createdAt))) {
      const repli = Number.isFinite(Date.parse(state.updatedAt))
        ? state.updatedAt : new Date().toISOString();
      faites.push("date de creation illisible, remplacee par " + repli);
      state.createdAt = repli;
    }

    /* Une liste de codes abimee non plus.
     *
     * Et le module qui s'en sert, `PromoCodeManager`, la repare DEJA de son
     * cote : « if (!Array.isArray(st.redeemedCodes)) st.redeemedCodes = [] ».
     * Le validateur detruisait donc un profil entier pour un champ que son
     * seul consommateur sait remettre d'aplomb en une ligne. Deux modules,
     * deux avis, et c'est le plus destructeur qui parlait le premier.
     *
     * La consequence assumee : un code promo deja utilise redevient
     * utilisable. C'est une perte possible pour la boutique contre la
     * progression du joueur — et le relais tient sa propre liste depuis que
     * les codes passent par `/promo/redeem`. */
    if (state.redeemedCodes !== undefined && !Array.isArray(state.redeemedCodes)) {
      faites.push("liste de codes illisible, remise a vide");
      state.redeemedCodes = [];
    }

    /* Les entrees non textuelles de cette liste, pour la meme raison : un
       seul element abime ne doit pas couter le fichier. */
    if (Array.isArray(state.redeemedCodes)) {
      const propres = state.redeemedCodes.filter((x) => typeof x === "string");
      if (propres.length !== state.redeemedCodes.length) {
        faites.push((state.redeemedCodes.length - propres.length)
                    + " empreinte(s) de code illisible(s) retiree(s)");
        state.redeemedCodes = propres;
      }
    }

    return faites;
  }

  /**
   * Verifie qu'un etat est interne-ment coherent.
   *
   * Distinct de la signature : un fichier peut etre parfaitement signe et
   * malgre tout absurde, par exemple apres un bug de notre cote. On refuse
   * aussi bien un solde negatif qu'un solde delirant.
   *
   * @returns {string[]} liste des anomalies, vide si tout va bien
   */
  static validate(state) {
    const bad = [];
    if (!state || typeof state !== "object") return ["etat absent"];

    const num = (v) => typeof v === "number" && Number.isFinite(v);

    if (!num(state.coins) || state.coins < 0) bad.push("solde invalide");
    if (state.coins > 1e12) bad.push("solde hors limites");
    if (!num(state.playtimeMs) || state.playtimeMs < 0) bad.push("temps de jeu invalide");
    if (!num(state.coinsAwarded) || state.coinsAwarded < 0) bad.push("compteur de gains invalide");

    /* Le temps de jeu est borne dans l'absolu, pas relativement a l'age du
       profil.
       
       La regle precedente comparait le temps de jeu a l'age du fichier, avec
       une tolerance d'un jour. Elle rejetait le profil d'un joueur assidu :
       jouer plus de vingt-quatre heures cumulees pendant sa premiere journee
       suffisait a faire declarer le fichier « trafique », et toute la
       progression etait perdue. C'est exactement le contraire du but
       recherche — la validation doit proteger la progression, pas la
       detruire.
       
       Une borne absolue attrape les vraies absurdites (un fichier annoncant
       des siecles de jeu) sans jamais punir un usage reel : cent ans de jeu
       cumule ne s'atteignent pas. */
    const CENTURY_MS = 100 * 365.25 * 24 * 3600 * 1000;
    if (state.playtimeMs > CENTURY_MS) {
      bad.push("temps de jeu hors limites");
    }

    // La date de creation doit rester lisible : elle sert a l'affichage et a
    // d'eventuelles migrations. Une valeur illisible signale un fichier abime.
    if (state.createdAt && !Number.isFinite(Date.parse(state.createdAt))) {
      bad.push("date de creation illisible");
    }

    if (!Array.isArray(state.owned)) bad.push("liste d'achats invalide");
    else if (state.owned.some((x) => typeof x !== "string")) bad.push("achat non textuel");

    if (!Array.isArray(state.redeemedCodes)) bad.push("liste de codes invalide");

    if (!state.equipped || typeof state.equipped !== "object" || Array.isArray(state.equipped)) {
      bad.push("equipement invalide");
    } else {
      // On ne peut pas equiper ce qu'on ne possede pas.
      const owned = new Set(Array.isArray(state.owned) ? state.owned : []);
      for (const [cat, id] of Object.entries(state.equipped)) {
        if (id !== null && !owned.has(id)) {
          bad.push(`equipe sans posseder : ${cat} -> ${id}`);
        }
      }
    }

    return bad;
  }

  /* ---------------------------------------------------------------- */
  /* Lecture / ecriture                                                */
  /* ---------------------------------------------------------------- */

  load() {
    if (!fs.existsSync(this.file)) {
      this.log.info("Aucun profil — creation d'un profil neuf.");
      this.state = blankState();
      this.save();
      return { ok: true, fresh: true };
    }

    let raw;
    try {
      raw = fs.readFileSync(this.file, "utf8");
    } catch (e) {
      return this._recover("profil illisible", e);
    }

    let env;
    try {
      env = JSON.parse(raw);
    } catch (e) {
      return this._recover("profil non analysable", e);
    }

    if (!env || typeof env.data !== "string" || typeof env.sig !== "string") {
      return this._recover("enveloppe de profil malformee");
    }

    // Comparaison a temps constant. Le gain est theorique pour un fichier
    // local, mais comparer des signatures avec === est le genre d'habitude
    // qu'on ne veut pas prendre.
    const expected = this._sign(env.data);
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(env.sig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return this._recover("signature du profil invalide");
    }

    let state;
    try {
      state = JSON.parse(Buffer.from(env.data, "base64").toString("utf8"));
    } catch (e) {
      return this._recover("contenu de profil illisible", e);
    }

    /* Reparer d'abord. Sans cela, une piece equipee mais non possedee — une
       ligne a retirer d'un objet — envoyait tout le profil en quarantaine. */
    const reparations = SaveManager.repair(state);
    if (reparations.length) {
      this.log.warn("Profil repare : " + reparations.join(" ; "));
    }

    const problems = SaveManager.validate(state);
    if (problems.length) {
      return this._recover("profil incoherent : " + problems.join(", "));
    }

    /* Une reparation doit etre ecrite, sinon elle est refaite a chaque
       demarrage et l'avertissement se repete sans fin. */
    if (reparations.length) this._dirty = true;

    // Champs ajoutes par une version ulterieure du schema : on complete
    // plutot que de rejeter, sinon toute mise a jour effacerait la
    // progression.
    this.state = Object.assign(blankState(), state, { schema: SCHEMA_VERSION });
    return { ok: true, fresh: false };
  }

  /**
   * Profil inutilisable : on repart a neuf, mais on conserve l'original.
   *
   * Effacer sans garder de trace rendrait tout diagnostic impossible, et
   * l'utilisateur qui perd sa progression merite au moins que le fichier
   * fautif existe encore.
   */
  _recover(reason, err) {
    this.log.error("Profil rejete — " + reason, err || "");

    /* Mettre de cote l'original, et ne pas se contenter d'essayer UNE fois.
     *
     * L'en-tete de cette methode promet qu'on conserve le fichier fautif, et
     * que « l'utilisateur qui perd sa progression merite au moins qu'il
     * existe encore ». Le code ne tenait pas cette promesse : le renommage
     * echoue sous Windows des qu'un antivirus ou un autre processus tient le
     * fichier ouvert, le `catch` etait vide — documente comme un plus — et le
     * `save()` juste apres ECRASAIT l'original. Le fichier a diagnostiquer
     * disparaissait precisement quand quelque chose allait mal.
     *
     * Deux tentatives, donc : le renommage, puis la copie, qui n'a pas besoin
     * de detacher le fichier de son nom. Et si les deux echouent, on ne
     * remplace rien : on le DIT, et l'appelant le sait. */
    let conserve = false;
    if (fs.existsSync(this.file)) {
      const quarantine = this.file + "." + Date.now() + ".rejete";
      try {
        fs.renameSync(this.file, quarantine);
        conserve = true;
      } catch {
        try {
          fs.copyFileSync(this.file, quarantine);
          conserve = true;
        } catch { /* les deux voies sont fermees : dit plus bas */ }
      }
      if (conserve) {
        this.log.warn("Ancien profil conserve sous " + path.basename(quarantine));
      } else {
        /* Le commentaire ci-dessus promettait « on ne remplace rien », et le
           save() plus bas remplacait quand meme. L'original reste en place :
           la session repart d'un profil neuf EN MEMOIRE, sans ecriture, et
           un prochain demarrage pourra encore le mettre de cote. */
        this._ecritureBloquee = true;
        this.log.error("Ancien profil NI deplace NI copie — il est laisse "
                       + "en place ; rien ne sera ecrit pendant cette session.");
      }
    } else {
      /* Pas de fichier : rien a conserver, et rien a signaler. */
      conserve = true;
    }

    this.state = blankState();
    if (conserve) this.save();
    return { ok: false, reason, fresh: true, conserve };
  }

  save() {
    /* Voir _recover : ecrire ecraserait le seul exemplaire d'un profil
       qu'on n'a pas pu mettre de cote. */
    if (this._ecritureBloquee) return false;
    this.state.updatedAt = new Date().toISOString();

    const data = Buffer.from(JSON.stringify(this.state), "utf8").toString("base64");
    const env = { v: SCHEMA_VERSION, data, sig: this._sign(data) };

    try {
      fs.mkdirSync(this.dir, { recursive: true });

      // Ecriture atomique : on ecrit a cote puis on renomme. Une coupure
      // pendant un writeFileSync direct laisserait un fichier tronque, donc
      // un profil perdu. Le renommage, lui, est atomique.
      const tmp = this.file + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(env), { mode: 0o600 });
      fs.renameSync(tmp, this.file);

      this._dirty = false;
      return true;
    } catch (e) {
      this.log.error("Profil non enregistre", e);
      return false;
    }
  }

  /**
   * Marque l'etat comme modifie et programme une ecriture.
   *
   * Le temps de jeu bouge a chaque seconde ; ecrire le fichier aussi souvent
   * userait le disque pour rien. On regroupe.
   */
  touch(delayMs = 4000) {
    this._dirty = true;
    if (this._flushTimer) return;
    this._flushTimer = setTimeout(() => {
      this._flushTimer = null;
      if (this._dirty) this.save();
    }, delayMs);
  }

  /** Ecriture immediate — a appeler avant la fermeture de l'application. */
  flush() {
    if (this._flushTimer) {
      clearTimeout(this._flushTimer);
      this._flushTimer = null;
    }
    if (this._dirty) this.save();
  }

  get() {
    return this.state;
  }
}

module.exports = { SaveManager, blankState, SCHEMA_VERSION };
