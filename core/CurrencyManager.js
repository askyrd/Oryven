"use strict";

/**
 * CurrencyManager — solde d'Ory Coins.
 *
 * Toute variation passe par ici. Aucun autre module n'ecrit dans
 * state.coins : centraliser permet de garantir qu'un solde ne devient jamais
 * negatif et que chaque mouvement est journalise.
 */
/**
 * Plafond du solde.
 *
 * Aligne sur la borne que `SaveManager.validate` applique a la relecture.
 * Sans ce controle a l'entree, un montant absurde — issu d'un defaut de
 * code ou d'une entree corrompue — etait accepte en memoire, puis le profil
 * entier etait rejete au demarrage suivant et **toute la progression mise
 * en quarantaine**.
 *
 * C'est le meme piege que la borne sur le temps de jeu : une validation qui
 * ne s'exerce qu'a la relecture punit l'utilisateur au lieu d'empecher
 * l'erreur. Mieux vaut refuser l'operation fautive et laisser le reste
 * intact.
 */
const MAX_BALANCE = 1e12;

class CurrencyManager {
  constructor(save, logger = console) {
    this.save = save;
    this.log = logger;
    this._listeners = new Set();
  }

  get balance() {
    return this.save.get().coins;
  }

  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit(delta, reason) {
    for (const fn of this._listeners) {
      try {
        fn(this.balance, delta, reason);
      } catch (e) {
        this.log.error("Auditeur de solde en echec", e);
      }
    }
  }

  /**
   * @param {number} amount  entier strictement positif
   * @param {string} reason  motif, pour le journal
   */
  credit(amount, reason = "inconnu") {
    if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "montant invalide" };

    const n = Math.floor(amount);
    const st = this.save.get();

    // Le depassement est refuse, pas plafonne : plafonner en silence
    // laisserait croire l'operation reussie alors que le montant credite
    // differerait de celui demande.
    if (n > MAX_BALANCE || st.coins + n > MAX_BALANCE) {
      this.log.warn(
        `Credit de ${n} refuse (${reason}) : depasserait le plafond de ${MAX_BALANCE}.`);
      return { ok: false, error: "plafond de solde atteint", balance: st.coins };
    }

    st.coins += n;

    this.log.info(`+${n} OC (${reason}) — solde ${st.coins}`);
    this.save.touch();
    this._emit(n, reason);
    return { ok: true, balance: st.coins };
  }

  /**
   * Retire des coins si le solde le permet.
   *
   * Le test et le retrait sont dans la meme fonction volontairement : laisser
   * l'appelant verifier puis debiter ouvrirait la porte a un double achat si
   * deux actions se croisent.
   */
  debit(amount, reason = "inconnu") {
    if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "montant invalide" };

    const n = Math.floor(amount);
    const st = this.save.get();
    if (st.coins < n) {
      return { ok: false, error: "solde insuffisant", missing: n - st.coins, balance: st.coins };
    }

    st.coins -= n;
    this.log.info(`-${n} OC (${reason}) — solde ${st.coins}`);
    this.save.touch();
    this._emit(-n, reason);
    return { ok: true, balance: st.coins };
  }
}

/* ====================================================================== */

/**
 * PlaytimeManager — comptabilise le temps de jeu et verse les coins.
 *
 * Ce taux ne vaut que pour le portefeuille hors ligne. En ligne, le relais
 * compte lui-meme le temps passe sur un serveur : 1 coin par minute, 2 avec
 * Trader (site/plugins/oryven/config/banque.php).
 *
 * Le versement se calcule a partir du temps total cumule, pas par
 * increments : on garde en memoire combien de coins ont deja ete verses, et
 * l'on verse la difference avec ce qui est du. Ainsi une fermeture brutale
 * du launcher ne fait ni perdre ni dupliquer de coins — au pire, le dernier
 * fragment d'heure est recalcule au lancement suivant.
 *
 * Seul le temps ou Minecraft tourne reellement est compte. Laisser le
 * launcher ouvert toute la nuit ne rapporte rien : ce serait la premiere
 * chose que tout le monde ferait.
 */
const COINS_PER_HOUR = 30;
const MS_PER_HOUR = 3600000;

/** Au-dela, on considere que la machine a ete mise en veille. */
const MAX_TICK_GAP_MS = 120000;

class PlaytimeManager {
  /**
   * @param {function(): boolean} [shouldAward] decide si le versement LOCAL a
   *   lieu. En mode Microsoft, le temps de jeu est verse par le relais dans le
   *   portefeuille serveur (voir main.js) : crediter aussi en local ferait
   *   remonter un solde local, invisible et non depensable, jusqu'a
   *   l'interface — qui affiche le solde serveur. Les deux se disputeraient
   *   l'affichage a chaque tick.
   *
   *   Le temps, lui, continue d'etre COMPTE dans tous les cas : c'est cette
   *   duree que le launcher annonce au relais.
   */
  constructor(save, currency, logger = console, shouldAward = () => true) {
    this.save = save;
    this.currency = currency;
    this.log = logger;
    this.shouldAward = shouldAward;

    this.sessionStart = null;
    this.lastTick = null;
    this._timer = null;
  }

  get totalMs() {
    return this.save.get().playtimeMs;
  }

  get sessionMs() {
    return this.sessionStart ? Date.now() - this.sessionStart : 0;
  }

  /** Appele quand Minecraft demarre. */
  start() {
    if (this.sessionStart) return;
    this.sessionStart = Date.now();
    this.lastTick = Date.now();

    this._timer = setInterval(() => this._tick(), 30000);
    this.log.info("Comptage du temps de jeu — depart");
  }

  /** Appele quand Minecraft se termine. */
  stop() {
    if (!this.sessionStart) return;
    this._tick();

    clearInterval(this._timer);
    this._timer = null;
    this.sessionStart = null;
    this.lastTick = null;

    this.save.flush();
    this.log.info("Comptage du temps de jeu — arret");
  }

  _tick() {
    const now = Date.now();
    if (this.lastTick === null) {
      this.lastTick = now;
      return;
    }

    let elapsed = now - this.lastTick;
    this.lastTick = now;

    // Un ecart enorme signifie veille ou horloge modifiee. On plafonne
    // plutot que de crediter des heures qui n'ont pas ete jouees.
    if (elapsed < 0) {
      this.log.warn("Horloge reculee — intervalle ignore.");
      return;
    }
    if (elapsed > MAX_TICK_GAP_MS) {
      this.log.warn(`Intervalle de ${Math.round(elapsed / 1000)}s plafonne (veille ?).`);
      elapsed = MAX_TICK_GAP_MS;
    }

    const st = this.save.get();
    st.playtimeMs += elapsed;

    this._award();
    this.save.touch();
  }

  /**
   * Verse la difference entre ce qui est du et ce qui a deja ete verse.
   */
  _award() {
    const st = this.save.get();
    const due = Math.floor((st.playtimeMs / MS_PER_HOUR) * COINS_PER_HOUR);
    const owed = due - st.coinsAwarded;

    if (owed <= 0) return;

    /* Mode Microsoft : c'est le relais qui paie ce temps, dans le
     * portefeuille SERVEUR. On ne credite donc rien ici — mais on avance
     * quand meme le repere.
     *
     * C'est le correctif, et il est contre-intuitif : `return` sans avancer
     * `coinsAwarded` semblait prudent, il creait en realite une ardoise.
     * Chaque heure jouee en mode Microsoft restait marquee comme non payee
     * localement, et la moindre bascule vers le hors-ligne la versait d'un
     * coup. Mesure faite avant correction, sur ces memes classes : 100 h
     * jouees en mode Microsoft puis bascule en hors-ligne SANS rejouer une
     * minute -> 500 OC verses localement, pour un temps que le serveur avait
     * deja paye.
     *
     * `coinsAwarded` compte donc le temps DEJA REGLE, par le portefeuille qui
     * faisait foi a ce moment-la — pas le temps regle localement. */
    if (!this.shouldAward()) {
      st.coinsAwarded = due;
      return;
    }

    /* Le repere n'avance qu'APRES un credit reussi. L'ordre inverse marquait
     * le temps comme paye avant de le payer : un credit refuse — le plafond
     * de solde, aujourd'hui, n'importe quel motif ajoute demain — perdait
     * definitivement les coins correspondants. */
    const r = this.currency.credit(owed, "temps de jeu");
    if (!r || r.ok !== true) {
      this.log.warn(
        `Versement de ${owed} OC (temps de jeu) refuse : ${(r && r.error) || "motif inconnu"}. `
        + "Le temps reste du et sera reproposé au prochain calcul.");
      return;
    }
    st.coinsAwarded = due;
  }

  /** Progression vers le prochain coin, entre 0 et 1 — pour l'interface. */
  progressToNextCoin() {
    const st = this.save.get();
    const msPerCoin = MS_PER_HOUR / COINS_PER_HOUR;
    const intoCoin = st.playtimeMs % msPerCoin;
    return intoCoin / msPerCoin;
  }

  summary() {
    const st = this.save.get();
    return {
      totalMs: st.playtimeMs,
      sessionMs: this.sessionMs,
      hours: st.playtimeMs / MS_PER_HOUR,
      coinsAwarded: st.coinsAwarded,
      coinsPerHour: COINS_PER_HOUR,
      nextCoinProgress: this.progressToNextCoin(),
      running: this.sessionStart !== null,
    };
  }
}

/* MS_PER_HOUR est exporte avec le taux, et pas par gout de la symetrie :
   `SaveManager.repair` plafonne le compteur de gains avec les DEUX, et ne
   prendre que le taux lui laissait un `undefined` au denominateur. Le calcul
   rendait NaN, la comparaison devenait fausse, et le plafond ne s'appliquait
   plus — en silence. Deux nombres qui servent ensemble voyagent ensemble. */
module.exports = { CurrencyManager, PlaytimeManager, COINS_PER_HOUR, MS_PER_HOUR };
