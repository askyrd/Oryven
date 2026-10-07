/**
 * Depose le skin du joueur a cote de ses cosmetiques, pour que le jeu
 * puisse se le montrer HORS PARTIE.
 *
 * ------------------------------------------------------------------------
 * Le probleme qu'il resout
 * ------------------------------------------------------------------------
 *
 * Depuis l'ecran-titre, le jeu ne connait pas encore le joueur : il n'y a
 * ni monde, ni entite, et le gestionnaire de skins n'a rien telecharge —
 * il ne le fait qu'a l'entree en partie. Les ecrans EverGreen qui voulaient
 * montrer le joueur n'avaient donc rien a montrer, et affichaient
 * « Connecte-toi pour te voir » a quelqu'un qui VENAIT de se connecter.
 * Le message etait faux : ce n'est pas la connexion qui manquait, c'est le
 * monde.
 *
 * Le launcher, lui, connait le skin : il le tient du profil Mojang des
 * l'authentification, et l'affiche deja dans son propre apercu. Il le pose
 * donc sur le disque, exactement comme il pose deja les capes et les ailes,
 * et le jeu le lit par le meme chemin.
 *
 *     <gameDir>/evergreen/skin/active.png   le skin, 64x64 ou 64x32
 *     <gameDir>/evergreen/skin/profil.json  pseudo, uuid, variante, source
 *
 * ------------------------------------------------------------------------
 * Ce qui est telechargeable, et ce qui ne l'est pas
 * ------------------------------------------------------------------------
 *
 * UN SEUL hote est accepte : textures.minecraft.net, celui que Mojang
 * renvoie dans le profil. L'adresse vient de `config.json`, un fichier que
 * le joueur peut editer et qu'un programme tiers peut reecrire ; sans cette
 * liste, une adresse glissee la serait demandee a chaque lancement, depuis
 * le processus qui detient les jetons. Une liste d'un seul nom n'est pas une
 * precaution theorique : c'est la difference entre « le launcher va chercher
 * ton skin » et « le launcher va chercher ce qu'on lui dit ».
 *
 * Le fichier recu est verifie AVANT d'etre ecrit — signature PNG, dimensions
 * d'un skin, taille bornee — par la meme fonction qui garde le televersement
 * (auth.verifierSkinPng). Un PNG de huit mille pixels de cote, ou un fichier
 * qui n'en est pas un, n'atteint jamais le disque.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il ne fait pas
 * ------------------------------------------------------------------------
 *
 * Il ne bloque jamais le lancement. Reseau coupe, Mojang muet, disque plein :
 * on garde le skin de la fois precedente, et a defaut le jeu dessine la
 * silhouette par defaut. Perdre un apercu vaut mieux que ne pas jouer.
 */

const fs = require("fs");
const path = require("path");
const https = require("https");

/** Le seul hote dont on accepte de telecharger une image. */
const HOTE_AUTORISE = "textures.minecraft.net";

/** Au-dela, ce n'est plus un skin. Meme borne que la verification de PNG. */
const TAILLE_MAX = 512 * 1024;

/**
 * Telecharge un petit fichier, en refusant tout ce qui n'est pas attendu.
 *
 * Pas de redirection suivie : Mojang n'en emet pas sur ces adresses, et
 * suivre une redirection reviendrait a sortir de la liste d'hotes qu'on
 * vient d'imposer — l'autorisation porterait alors sur le premier saut
 * seulement.
 */
function telecharger(urlStr, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(urlStr);
    } catch {
      return reject(new Error("adresse illisible"));
    }
    if (u.protocol !== "https:") return reject(new Error("adresse non https"));
    if (u.hostname !== HOTE_AUTORISE) {
      return reject(new Error("hote refuse : " + u.hostname));
    }

    const req = https.get(
      { hostname: u.hostname, path: u.pathname + u.search, headers: { Accept: "image/png" } },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error("HTTP " + res.statusCode));
        }
        const morceaux = [];
        let total = 0;
        res.on("data", (c) => {
          total += c.length;
          /* Borne pendant la reception, pas apres : un corps sans fin
             remplirait la memoire avant qu'on ait de quoi le refuser. */
          if (total > TAILLE_MAX) {
            req.destroy();
            return reject(new Error("fichier trop volumineux"));
          }
          morceaux.push(c);
        });
        res.on("end", () => resolve(Buffer.concat(morceaux)));
        res.on("error", reject);
      }
    );
    req.on("error", reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error("delai depasse")));
  });
}

class SkinInstaller {
  /**
   * @param {string} gameDir  dossier .minecraft de CETTE partie
   * @param {function} verifier  auth.verifierSkinPng, injecte pour que ce
   *                             module reste testable sans reseau
   * @param {object} logger
   */
  constructor(gameDir, verifier, logger = console) {
    this.gameDir = gameDir;
    this.verifier = verifier;
    this.log = logger;
  }

  get dossier() {
    return path.join(this.gameDir, "evergreen", "skin");
  }

  get fichierSkin() {
    return path.join(this.dossier, "active.png");
  }

  get fichierProfil() {
    return path.join(this.dossier, "profil.json");
  }

  /** Ce que la derniere pose a retenu, ou un objet vide. */
  _profilPose() {
    try {
      const brut = fs.readFileSync(this.fichierProfil, "utf8");
      const o = JSON.parse(brut);
      return o && typeof o === "object" ? o : {};
    } catch {
      return {};
    }
  }

  /**
   * Pose le skin et le profil du compte donne.
   *
   * @param {object} compte  `cfg.account` : name, uuid, skinUrl, variante
   * @returns {Promise<{ok: boolean, pose?: boolean, cache?: boolean, error?: string}>}
   */
  async write(compte) {
    const nom = compte && typeof compte.name === "string" ? compte.name : "";
    const uuid = compte && typeof compte.uuid === "string" ? compte.uuid : "";
    const url = compte && typeof compte.skinUrl === "string" ? compte.skinUrl : "";
    const variante = compte && compte.variante === "slim" ? "slim" : "classic";

    try {
      fs.mkdirSync(this.dossier, { recursive: true });
    } catch (e) {
      return { ok: false, error: "dossier non creable : " + (e && e.message) };
    }

    /* Le profil part dans tous les cas, skin ou pas.
     *
     * C'est lui qui porte le pseudo, et le pseudo sert aux ecrans meme quand
     * l'image manque : un compte hors-ligne n'a pas de skin a telecharger,
     * et doit quand meme voir son nom. */
    const ancien = this._profilPose();
    this._ecrireProfil({ nom, uuid, variante, source: url, horodatage: Date.now() });

    if (!url) {
      /* Hors-ligne, ou profil sans skin : on retire l'image precedente.
         La laisser ferait porter a un joueur le skin du compte d'avant —
         le genre de detail dont on cherche longtemps l'explication. */
      this._oublierSkin();
      return { ok: true, pose: false };
    }

    /* Deja pose, et la source n'a pas change : rien a telecharger. Un skin
       ne change qu'a la demande du joueur, et le launcher relance la pose
       quand c'est le cas. */
    if (ancien.source === url && fs.existsSync(this.fichierSkin)) {
      return { ok: true, pose: true, cache: true };
    }

    let donnees;
    try {
      donnees = await telecharger(url);
    } catch (e) {
      /* On GARDE l'image precedente : un reseau coupe ne doit pas effacer
         un apercu qui fonctionnait hier. */
      this.log.warn("Skin non telecharge (" + (e && e.message) + ") — "
                    + "l'apercu garde l'image precedente.");
      return { ok: false, error: e && e.message };
    }

    const controle = this.verifier ? this.verifier(donnees) : { ok: true };
    if (!controle.ok) {
      this.log.warn("Skin refuse : " + controle.motif);
      return { ok: false, error: controle.motif };
    }

    try {
      /* Ecriture atomique, pour la meme raison qu'equipped.json : le jeu
         peut lire ce fichier au moment meme ou on le remplace, et un PNG
         tronque se verrait a l'ecran. */
      const temporaire = this.fichierSkin + ".tmp";
      fs.writeFileSync(temporaire, donnees);
      fs.renameSync(temporaire, this.fichierSkin);
    } catch (e) {
      return { ok: false, error: "ecriture impossible : " + (e && e.message) };
    }

    this.log.log("Skin depose pour l'apercu hors partie ("
                 + controle.largeur + "x" + controle.hauteur + ", " + variante + ").");
    return { ok: true, pose: true, cache: false };
  }

  _ecrireProfil(objet) {
    try {
      const temporaire = this.fichierProfil + ".tmp";
      fs.writeFileSync(temporaire, JSON.stringify(objet, null, 2), "utf8");
      fs.renameSync(temporaire, this.fichierProfil);
    } catch (e) {
      this.log.warn("Profil de skin non ecrit : " + (e && e.message));
    }
  }

  _oublierSkin() {
    try {
      if (fs.existsSync(this.fichierSkin)) fs.unlinkSync(this.fichierSkin);
    } catch {
      /* Un fichier qu'on ne peut pas retirer n'est pas une raison de ne
         pas lancer le jeu. */
    }
  }
}

module.exports = { SkinInstaller, HOTE_AUTORISE, TAILLE_MAX };
