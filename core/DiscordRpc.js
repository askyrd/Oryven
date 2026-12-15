"use strict";

/**
 * Discord Rich Presence : « Oryven Client — Actif dans le launcher » ou
 * « Joue à un serveur ».
 *
 * ------------------------------------------------------------------------
 * Comment ca marche, sans dependance
 * ------------------------------------------------------------------------
 *
 * L'application Discord ouvre un tube local (`\\?\pipe\discord-ipc-0` a `-9`
 * sous Windows, un socket Unix ailleurs). Le protocole est minuscule : des
 * trames « code d'operation (4 octets) + longueur (4 octets) + JSON ». On le
 * parle directement avec `net`, ce qui evite d'embarquer une bibliotheque
 * dont les dependances grossiraient l'archive pour une trentaine de lignes
 * utiles.
 *
 * Tout est tolerant : Discord ferme, absent ou ferme en cours de route ne
 * doit JAMAIS gener le launcher. Chaque echec est avale, et la connexion se
 * retente a la mise a jour suivante.
 *
 * ------------------------------------------------------------------------
 * Ce que ca expose
 * ------------------------------------------------------------------------
 *
 * Rien de prive : un libelle fixe et le NOM du serveur rejoint — jamais le
 * pseudo, l'UUID ni un solde. Le joueur peut tout couper dans les Options
 * (reglage `discordPresence`).
 *
 * L'identifiant d'application (public) et le nom de l'image se trouvent dans
 * `assets/discord.json`. Sans identifiant, le module ne fait rien.
 */

const net = require("net");
const path = require("path");

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;

/** Une trame : opcode + longueur little-endian + JSON UTF-8. */
function encoder(op, charge) {
  const json = Buffer.from(JSON.stringify(charge), "utf8");
  const tete = Buffer.alloc(8);
  tete.writeInt32LE(op, 0);
  tete.writeInt32LE(json.length, 4);
  return Buffer.concat([tete, json]);
}

/**
 * Decoupe un flux en trames. Rend { trames, reste } : le reste est un debut
 * de trame a rejouer avec la suite des octets.
 */
function decoder(tampon) {
  const trames = [];
  let reste = tampon;
  while (reste.length >= 8) {
    const op = reste.readInt32LE(0);
    const len = reste.readInt32LE(4);
    /* Une longueur absurde = flux corrompu : on jette tout plutot que
       d'attendre indefiniment des octets qui ne viendront pas. */
    if (len < 0 || len > 1 << 20) return { trames, reste: Buffer.alloc(0), corrompu: true };
    if (reste.length < 8 + len) break;
    let charge = null;
    try { charge = JSON.parse(reste.subarray(8, 8 + len).toString("utf8")); } catch { /* ignoree */ }
    trames.push({ op, charge });
    reste = reste.subarray(8 + len);
  }
  return { trames, reste };
}

/** Chemins du tube, dans l'ordre d'essai. */
function chemins(plateforme = process.platform, env = process.env) {
  if (plateforme === "win32") {
    return Array.from({ length: 10 }, (_, i) => "\\\\?\\pipe\\discord-ipc-" + i);
  }
  const base = env.XDG_RUNTIME_DIR || env.TMPDIR || env.TMP || env.TEMP || "/tmp";
  return Array.from({ length: 10 }, (_, i) => path.join(base, "discord-ipc-" + i));
}

/** Le contenu de l'activite pour un etat du launcher. */
function activite(etat, { serveur = "", depuis = Date.now(), image = "logo" } = {}) {
  const base = {
    assets: { large_image: image, large_text: "Oryven Client" },
    timestamps: { start: Math.floor(depuis / 1000) },
  };
  if (etat === "jeu") {
    const nom = String(serveur || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 64);
    return { ...base, details: "Joue à un serveur", ...(nom ? { state: nom } : {}) };
  }
  return { ...base, details: "Actif dans le launcher" };
}

class DiscordRpc {
  /**
   * @param {object}   o
   * @param {string}   o.appId       identifiant d'application Discord (public)
   * @param {object}   [o.log]
   * @param {object}   [o.reseau]    `net`, remplacable par un faux dans les tests
   * @param {string[]} [o.tubes]     chemins a essayer
   * @param {number}   [o.pid]
   */
  constructor({ appId, log = console, reseau = net, tubes = chemins(), pid = process.pid } = {}) {
    this.appId = String(appId || "").trim();
    this.log = log;
    this.reseau = reseau;
    this.tubes = tubes;
    this.pid = pid;
    this.socket = null;
    this.pret = false;
    this.connexion = null;
    this.derniere = "";
    this.nonce = 0;
  }

  get actif() { return /^\d{15,25}$/.test(this.appId); }

  /** Essaie chaque tube jusqu'a un qui accepte. */
  _ouvrir() {
    if (this.connexion) return this.connexion;
    this.connexion = (async () => {
      for (const chemin of this.tubes) {
        const s = await new Promise((resolve) => {
          const c = this.reseau.createConnection(chemin);
          /* Un tube qui n'accepte ni ne refuse ne doit pas suspendre la mise
             a jour : trois secondes, puis on passe au suivant. */
          const fin = setTimeout(() => { try { c.destroy(); } catch { /* ferme */ } resolve(null); }, 3000);
          c.once("connect", () => { clearTimeout(fin); resolve(c); });
          c.once("error", () => { clearTimeout(fin); resolve(null); });
        });
        if (!s) continue;
        const ok = await this._poignee(s);
        if (ok) { this.socket = s; this.pret = true; return true; }
        try { s.destroy(); } catch { /* deja ferme */ }
      }
      return false;
    })().finally(() => { this.connexion = null; });
    return this.connexion;
  }

  _poignee(s) {
    return new Promise((resolve) => {
      let tampon = Buffer.alloc(0);
      const fin = setTimeout(() => resolve(false), 4000);
      const sortir = (v) => { clearTimeout(fin); resolve(v); };
      s.on("data", (d) => {
        const r = decoder(Buffer.concat([tampon, d]));
        tampon = r.reste;
        for (const t of r.trames) {
          if (t.op === OP_FRAME && t.charge && t.charge.evt === "READY") sortir(true);
          if (t.op === OP_CLOSE) sortir(false);
        }
      });
      s.on("error", () => { this._perdu(s); sortir(false); });
      s.on("close", () => { this._perdu(s); sortir(false); });
      s.write(encoder(OP_HANDSHAKE, { v: 1, client_id: this.appId }));
    });
  }

  _perdu(s) {
    if (this.socket === s) { this.socket = null; this.pret = false; this.derniere = ""; }
  }

  /** Pose l'activite. Rend true si Discord l'a recue. Ne leve jamais. */
  async definir(act) {
    if (!this.actif) return false;
    try {
      /* Inchangee : rien a renvoyer. Discord limite les mises a jour, et les
         renvoyer identiques n'apporte rien. */
      const cle = JSON.stringify(act);
      if (this.pret && cle === this.derniere) return true;
      if (!this.pret && !(await this._ouvrir())) return false;
      this.socket.write(encoder(OP_FRAME, {
        cmd: "SET_ACTIVITY",
        args: { pid: this.pid, activity: act },
        nonce: String(++this.nonce),
      }));
      this.derniere = cle;
      return true;
    } catch (e) {
      this.log.warn && this.log.warn("Discord Rich Presence : " + e.message);
      this.pret = false;
      return false;
    }
  }

  /** Efface l'activite (le joueur coupe l'option, ou le launcher se ferme). */
  async effacer() {
    if (!this.pret || !this.socket) return;
    try {
      this.socket.write(encoder(OP_FRAME, {
        cmd: "SET_ACTIVITY", args: { pid: this.pid }, nonce: String(++this.nonce),
      }));
      this.derniere = "";
    } catch { /* tube deja ferme */ }
  }

  fermer() {
    try { if (this.socket) this.socket.destroy(); } catch { /* idem */ }
    this.socket = null;
    this.pret = false;
    this.derniere = "";
  }
}

module.exports = { DiscordRpc, encoder, decoder, chemins, activite, OP_HANDSHAKE, OP_FRAME, OP_CLOSE };
