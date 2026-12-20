"use strict";

/**
 * LocalApi — fait tourner l'API de presence dans le launcher.
 *
 * ------------------------------------------------------------------------
 * Pourquoi
 * ------------------------------------------------------------------------
 *
 * Le badge EverGreen dans la liste des joueurs demande une API joignable.
 * Jusqu'ici il fallait la lancer a la main (`npm run api`) et renseigner son
 * adresse dans les options. Personne ne le faisait, donc le badge ne
 * s'affichait jamais — la fonction existait sans jamais fonctionner.
 *
 * L'API tourne desormais dans le processus du launcher, demarree au
 * lancement et arretee a la fermeture. Le mod la joint sur localhost.
 *
 * ------------------------------------------------------------------------
 * Ce que cela permet, et ce que cela ne permet pas
 * ------------------------------------------------------------------------
 *
 * Avec une API locale, le joueur voit **son propre badge**. C'est deja ce
 * qu'il faut pour verifier que la chaine fonctionne de bout en bout.
 *
 * Voir le badge des autres joueurs demande une API partagee, joignable par
 * tout le monde — donc hebergee quelque part. L'adresse reste modifiable
 * dans les options exactement pour cela : renseigner une API publique
 * remplace l'API locale.
 *
 * Il n'y a pas de demi-mesure possible : deux joueurs sur deux machines
 * differentes, chacun avec son API locale, ne se verront jamais. C'est la
 * nature du probleme, pas une limite de l'implementation.
 */

const { createApi } = require("../api/server");

/** Port par defaut. Au-dessus de 1024 pour ne pas exiger de privileges. */
const DEFAULT_PORT = 8787;

class LocalApi {
  /**
   * @param {object} logger
   * @param {object} opts
   * @param {string}   opts.token     jeton partage exige par les routes d'ecriture
   * @param {Function} opts.onModOption (id, cle, valeur) => {ok} — retient un
   *                    reglage interne d'un mod (ce qu'il fait, pas s'il tourne)
   * @param {Function} opts.onReglage (id, actif) => {ok} — applique un reglage
   * @param {Function} opts.onServeur (adresse) => {ok} — ajoute un serveur
   * @param {Function} opts.onShaders () => etat — packs de shaders
   * @param {Function} opts.onStatutServeurs () => etats des serveurs enregistres
   * @param {Function} opts.onProfilsHud () => { active, profiles } — profils de HUD
   * @param {Function} opts.onProfilHud (action, nom) => applique ou enregistre un profil
   * @param {Function} opts.onShaderChoix (pack|null) => {ok} — choisit un pack
   * @param {Function} opts.onBoutique () => {coins, items} — catalogue
   * @param {Function} opts.onPortefeuille () => nombre — solde seul, pour la
   *                                  pastille du menu en jeu
   * @param {Function} opts.onAchat (id) => {ok} — achete une piece
   * @param {Function} opts.onEquiper (id) => {ok} — equipe une piece
   *                                  demande depuis le jeu. Le launcher reste
   *                                  seul ecrivain de config.json ; voir le
   *                                  rappel dans api/server.js.
   */
  constructor(logger = console, opts = {}) {
    this.log = logger;
    this.server = null;
    this.port = null;
    this.error = null;
    this.token = typeof opts.token === "string" ? opts.token : "";
    this.onReglage = typeof opts.onReglage === "function" ? opts.onReglage : null;
    this.onHudPosition = typeof opts.onHudPosition === "function" ? opts.onHudPosition : null;
    this.onModOption = typeof opts.onModOption === "function" ? opts.onModOption : null;
    this.onServeur = typeof opts.onServeur === "function" ? opts.onServeur : null;
    /* Retirer un serveur depuis l'ecran multijoueur en jeu. Le rappel etait
       fourni par main.js mais perdu ici : la route repondait donc toujours
       « non disponible », et le retrait en jeu ne marchait jamais. */
    this.onServeurRetrait = typeof opts.onServeurRetrait === "function"
      ? opts.onServeurRetrait : null;
    this.onShaders = typeof opts.onShaders === "function" ? opts.onShaders : null;
    /* Chat d'amis et notifications en jeu : sans ces deux lignes (et leur
       passage a createApi plus bas), main.js fournirait les rappels pour
       rien, comme onServeurRetrait l'a deja ete. */
    this.onSocial = typeof opts.onSocial === "function" ? opts.onSocial : null;
    this.onNotifs = typeof opts.onNotifs === "function" ? opts.onNotifs : null;
    this.onMedia = typeof opts.onMedia === "function" ? opts.onMedia : null;
    this.onMediaCmd = typeof opts.onMediaCmd === "function" ? opts.onMediaCmd : null;
    this.onStatutServeurs = typeof opts.onStatutServeurs === "function" ? opts.onStatutServeurs : null;
    this.onProfilsHud = typeof opts.onProfilsHud === "function" ? opts.onProfilsHud : null;
    this.onProfilHud = typeof opts.onProfilHud === "function" ? opts.onProfilHud : null;
    this.onShaderChoix = typeof opts.onShaderChoix === "function" ? opts.onShaderChoix : null;
    this.onBoutique = typeof opts.onBoutique === "function" ? opts.onBoutique : null;
    this.onPortefeuille = typeof opts.onPortefeuille === "function"
      ? opts.onPortefeuille : null;
    this.onOuvrirLauncher = typeof opts.onOuvrirLauncher === "function"
      ? opts.onOuvrirLauncher : null;
    /* Gestion des amis depuis le jeu : le jeu nomme une personne, le
       launcher agit. Voir api/server.js pour pourquoi c'est un pseudo et
       jamais un identifiant d'amitie. */
    this.onAmiDemande = typeof opts.onAmiDemande === "function" ? opts.onAmiDemande : null;
    this.onAmiReponse = typeof opts.onAmiReponse === "function" ? opts.onAmiReponse : null;
    this.onAmiRetrait = typeof opts.onAmiRetrait === "function" ? opts.onAmiRetrait : null;
    this.onAchat = typeof opts.onAchat === "function" ? opts.onAchat : null;
    this.onEquiper = typeof opts.onEquiper === "function" ? opts.onEquiper : null;
    this.onAmis = typeof opts.onAmis === "function" ? opts.onAmis : null;
    this.onOuvrirDossier = typeof opts.onOuvrirDossier === "function"
      ? opts.onOuvrirDossier : null;
  }

  get running() {
    return this.server !== null;
  }

  /** Adresse a donner au mod, ou null si l'API n'a pas demarre. */
  get endpoint() {
    return this.port ? "http://127.0.0.1:" + this.port : null;
  }

  /**
   * Demarre l'API.
   *
   * L'ecoute est limitee a l'interface de bouclage : le launcher d'un
   * particulier n'a aucune raison d'exposer un service au reseau local, et
   * l'API n'authentifie personne. Ecouter sur toutes les interfaces
   * ouvrirait un service anonyme sur le reseau de l'utilisateur.
   */
  start(port = DEFAULT_PORT) {
    if (this.server) return { ok: true, endpoint: this.endpoint, alreadyRunning: true };

    try {
      const { server } = createApi({
        logger: this.log,
        token: this.token,
        onReglage: this.onReglage,
        onHudPosition: this.onHudPosition,
        onModOption: this.onModOption,
        onServeur: this.onServeur,
        onServeurRetrait: this.onServeurRetrait,
        onShaders: this.onShaders,
        onSocial: this.onSocial,
        onNotifs: this.onNotifs,
        onMedia: this.onMedia,
        onMediaCmd: this.onMediaCmd,
        onStatutServeurs: this.onStatutServeurs,
        onProfilsHud: this.onProfilsHud,
        onProfilHud: this.onProfilHud,
        onShaderChoix: this.onShaderChoix,
        onBoutique: this.onBoutique,
        onPortefeuille: this.onPortefeuille,
        onOuvrirLauncher: this.onOuvrirLauncher,
        onAmiDemande: this.onAmiDemande,
        onAmiReponse: this.onAmiReponse,
        onAmiRetrait: this.onAmiRetrait,
        onAchat: this.onAchat,
        onEquiper: this.onEquiper,
        onAmis: this.onAmis,
        onOuvrirDossier: this.onOuvrirDossier,
      });

      return new Promise((resolve) => {
        server.once("error", (e) => {
          // Port occupe : c'est le cas courant si une autre instance du
          // launcher tourne deja, ou si l'utilisateur a lance l'API a la
          // main. On ne considere pas cela comme une panne — l'API
          // existante fera l'affaire.
          this.error = e.code === "EADDRINUSE"
            ? "port " + port + " deja utilise"
            : String(e.message || e);
          this.server = null;

          this.log.warn("API locale non demarree (" + this.error
                      + ") — le badge utilisera l'API deja presente si elle repond.");

          // On renvoie tout de meme l'adresse : si le port est occupe par
          // une autre instance de cette meme API, elle repondra.
          resolve({ ok: false, error: this.error,
                    endpoint: "http://127.0.0.1:" + port });
        });

        server.listen(port, "127.0.0.1", () => {
          this.server = server;
          this.port = port;
          this.error = null;
          this.log.info("API de presence locale sur " + this.endpoint);
          resolve({ ok: true, endpoint: this.endpoint });
        });
      });

    } catch (e) {
      this.error = String(e && e.message || e);
      this.log.error("API locale impossible a demarrer.", e);
      return { ok: false, error: this.error, endpoint: null };
    }
  }

  stop() {
    if (!this.server) return;
    try {
      this.server.close();
    } catch { /* fermeture au mieux */ }
    this.server = null;
    this.port = null;
  }

  status() {
    return {
      running: this.running,
      endpoint: this.endpoint,
      error: this.error,
      // Rappel explicite pour l'interface : une API locale ne montre que
      // son propre badge.
      scope: this.running ? "locale" : "aucune",
    };
  }
}

module.exports = { LocalApi, DEFAULT_PORT };
