"use strict";

/**
 * ApiManager — annonce la presence du joueur a l'API EverGreen.
 *
 * ------------------------------------------------------------------------
 * Pourquoi le launcher annonce, alors que le mod en jeu le fait deja
 * ------------------------------------------------------------------------
 *
 * Le mod ne se charge qu'une fois Minecraft demarre, ce qui prend entre dix
 * et soixante secondes selon la machine et la version. Pendant ce temps, un
 * joueur deja connecte au serveur n'apparait pour personne. L'annonce du
 * launcher couvre cet intervalle.
 *
 * Les deux annonces portent le meme identifiant : cote API elles se
 * confondent, la seconde ne fait que rafraichir la premiere.
 *
 * ------------------------------------------------------------------------
 * Le reseau est facultatif
 * ------------------------------------------------------------------------
 *
 * Aucune erreur reseau ne remonte a l'interface ni n'empeche quoi que ce
 * soit. Un launcher qui refuserait de lancer le jeu parce qu'une API
 * decorative ne repond pas serait absurde. Les echecs sont comptes et
 * consultables, rien de plus.
 */

const http = require("http");
const https = require("https");
const { URL } = require("url");

/* Renouvellement de l'annonce.

   Chaque annonce est une ecriture dans Cloudflare KV, dont le plan gratuit
   plafonne a environ mille par jour — et nous annoncons DEUX fois, ici et
   depuis le mod en jeu. L'histoire de cette constante est celle de ce
   plafond :

     45 s  / TTL  90 s, deux annonceurs   ->  160 ecritures/joueur-heure
     150 s / TTL 330 s, deux annonceurs   ->   48 ecritures/joueur-heure
     300 s / TTL 900 s, dedupliquees      ->   12 ecritures/joueur-heure

   Le dernier palier ne vient pas seulement de l'espacement : le relais
   ignore desormais une annonce identique et recente (PRESENCE_REFRESH_MS),
   si bien que le second annonceur ne coute plus rien. Environ 83
   joueur-heures par jour tiennent dans le quota gratuit, contre 21 avant.

   Trois valeurs doivent rester d'accord, et celle-ci nettement sous le
   TTL : PRESENCE_TTL_SEC et PRESENCE_REFRESH_MS dans
   site/plugins/oryven/src/Noyau/Relais.php, et ANNOUNCE_SEC dans
   mods-source/.../EverGreenPresence.java. Le rapport 900/300 tolere deux
   annonces perdues avant l'oubli. */
const RENEW_MS = 300000;

/** Delai maximal d'une requete. Court : rien n'attend cette reponse. */
const TIMEOUT_MS = 5000;

class ApiManager {
  /**
   * @param {function} getEndpoint  fournit l'adresse courante, relue a chaque
   *                                appel pour qu'un changement dans les
   *                                options prenne effet sans redemarrage
   * @param {object}   logger
   */
  constructor(getEndpoint, logger = console, getPresenceToken = () => null) {
    this.getEndpoint = getEndpoint;
    this.log = logger;
    /* Jeton de presence, relu a chaque requete : il est frappe apres la
       connexion Microsoft, donc parfois APRES le demarrage de cette classe.
       Le figer au constructeur donnerait une session qui n'annonce jamais. */
    this.getPresenceToken = getPresenceToken;

    this.session = null;
    this.timer = null;
    this.stats = { sent: 0, failed: 0, lastError: null, lastSuccess: null };
  }

  get active() {
    return this.session !== null;
  }

  /** « launcher », « jeu », ou null sans session. */
  get etat() {
    return this.session ? this.session.state : null;
  }

  /**
   * Debut de session. Appele au lancement du jeu.
   *
   * @param {object} info  { uuid, name, version, server }
   */
  start(info) {
    if (!info || !info.uuid || !info.name) return false;
    if (!this.getEndpoint()) return false;   // fonction desactivee

    /* « launcher » : le joueur a le launcher ouvert, sans jeu lance.
       « jeu » : Minecraft tourne. Le relais en tire les trois etats montres
       aux amis — En ligne, En jeu, Hors ligne (aucune annonce). Le mod, qui
       n'envoie pas ce champ, annonce donc toujours « jeu ». */
    this.session = {
      uuid: String(info.uuid).toLowerCase(),
      name: String(info.name),
      version: String(info.version || ""),
      server: String(info.server || ""),
      state: info.state === "launcher" ? "launcher" : "jeu",
    };

    /* Un second depart sans arret laissait tourner le minuteur du premier :
       deux annonces a chaque echeance, pour toujours. */
    if (this.timer) clearInterval(this.timer);

    this._announce();
    this.timer = setInterval(() => this._announce(), RENEW_MS);
    // unref : ce minuteur ne doit pas retenir le processus a la fermeture.
    if (this.timer.unref) this.timer.unref();

    return true;
  }

  /** Fin de session. Appele a la sortie du jeu et a la fermeture. */
  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (!this.session) return;

    const uuid = this.session.uuid;
    this.session = null;

    /* Depart explicite : sans lui, la presence subsiste jusqu'a expiration
       et le joueur reste affiche un quart d'heure apres avoir quitte.

       L'?uuid= reste dans le chemin, mais il n'a plus le meme statut selon
       l'interlocuteur : le RELAIS ne le lit plus du tout — il derive
       l'identite du jeton, ce qui est precisement ce qui empeche d'effacer
       la presence d'autrui — tandis que l'API LOCALE (core/LocalApi.js,
       api/server.js), qui ecoute sur le bouclage et ne connait pas de
       jeton, s'en sert encore. Une seule requete satisfait les deux. */
    this._request("DELETE", "/v1/presence?uuid=" + encodeURIComponent(uuid), null)
      .catch(() => { /* le TTL fera le menage */ });
  }

  /** Met a jour le serveur en cours sans rouvrir de session. */
  setServer(server) {
    if (!this.session) return;
    this.session.server = String(server || "");
    this._announce();
  }

  _announce() {
    if (!this.session) return;

    this._request("POST", "/v1/presence", this.session)
      .then(() => {
        this.stats.sent++;
        this.stats.lastSuccess = Date.now();
        this.stats.lastError = null;
      })
      .catch((e) => {
        this.stats.failed++;
        // Une seule ligne au premier echec : une API injoignable produirait
        // sinon un message toutes les quarante-cinq secondes.
        if (!this.stats.lastError) {
          this.log.warn("API de presence injoignable — la fonction est decorative, "
            + "le jeu n'est pas affecte. (" + e.message + ")");
        }
        this.stats.lastError = e.message;
      });
  }

  _request(method, path, body) {
    return new Promise((resolve, reject) => {
      let url;
      try {
        url = new URL(this.getEndpoint() + path);
      } catch {
        return reject(new Error("adresse d'API invalide"));
      }

      // Seuls http et https : un manifeste ou une configuration detournee ne
      // doit pas pouvoir faire lire un fichier local par ce chemin.
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        return reject(new Error("protocole non autorise"));
      }

      const payload = body ? JSON.stringify(body) : null;
      const mod = url.protocol === "https:" ? https : http;

      const headers = {};
      if (payload) {
        headers["content-type"] = "application/json";
        headers["content-length"] = Buffer.byteLength(payload);
      }
      /* Le relais exige desormais ce jeton pour annoncer comme pour partir :
         sans lui, l'annonce etait une ecriture gratuite offerte a tous, et le
         depart acceptait l'UUID de n'importe qui. */
      const jeton = this.getPresenceToken();
      if (jeton) headers["x-evergreen-presence"] = jeton;

      const req = mod.request({
        method,
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        timeout: TIMEOUT_MS,
        headers,
      }, (res) => {
        // On ne lit pas le corps mais il faut le consommer, sinon la socket
        // reste ouverte et le pool finit par saturer.
        res.resume();
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(res.statusCode);
        else reject(new Error("reponse " + res.statusCode));
      });

      req.on("timeout", () => { req.destroy(new Error("delai depasse")); });
      req.on("error", reject);

      if (payload) req.write(payload);
      req.end();
    });
  }

  summary() {
    return {
      endpoint: this.getEndpoint() || null,
      active: this.active,
      sent: this.stats.sent,
      failed: this.stats.failed,
      lastError: this.stats.lastError,
      lastSuccess: this.stats.lastSuccess,
    };
  }
}

module.exports = { ApiManager, RENEW_MS };
