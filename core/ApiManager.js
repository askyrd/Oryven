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

/* Renouvellement de l'annonce. L'API oublie au bout de PRESENCE_TTL_SEC,
   soit 330 s (tools/license-worker/worker.js) : ces deux valeurs doivent
   rester d'accord, et celle-ci nettement sous celle-la.

   C'etait 45 s pour un TTL de 90 s. Chaque annonce est une ecriture dans
   Cloudflare KV, dont le plan gratuit plafonne a environ mille par jour ;
   et nous annoncons DEUX fois, ici et depuis le mod en jeu. A 45 s cela
   faisait 160 ecritures par joueur et par heure : le quota d'une journee
   entiere partait en six heures de jeu a un seul joueur, apres quoi plus
   personne n'apparaissait en ligne. Le rapport 330/150 tolere deux
   annonces perdues avant l'oubli, au lieu d'une seule auparavant. */
const RENEW_MS = 150000;

/** Delai maximal d'une requete. Court : rien n'attend cette reponse. */
const TIMEOUT_MS = 5000;

class ApiManager {
  /**
   * @param {function} getEndpoint  fournit l'adresse courante, relue a chaque
   *                                appel pour qu'un changement dans les
   *                                options prenne effet sans redemarrage
   * @param {object}   logger
   */
  constructor(getEndpoint, logger = console) {
    this.getEndpoint = getEndpoint;
    this.log = logger;

    this.session = null;
    this.timer = null;
    this.stats = { sent: 0, failed: 0, lastError: null, lastSuccess: null };
  }

  get active() {
    return this.session !== null;
  }

  /**
   * Debut de session. Appele au lancement du jeu.
   *
   * @param {object} info  { uuid, name, version, server }
   */
  start(info) {
    if (!info || !info.uuid || !info.name) return false;
    if (!this.getEndpoint()) return false;   // fonction desactivee

    this.session = {
      uuid: String(info.uuid).toLowerCase(),
      name: String(info.name),
      version: String(info.version || ""),
      server: String(info.server || ""),
    };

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

    // Depart explicite : sans lui, la presence subsiste jusqu'a expiration et
    // le joueur reste affiche une minute et demie apres avoir quitte.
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

      const req = mod.request({
        method,
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        timeout: TIMEOUT_MS,
        headers: payload
          ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) }
          : {},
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
