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

/* Au-dela, ce n'est plus un skin.
 *
 * La borne vient de la VERIFICATION, pas d'ici : `auth.verifierSkinPng`
 * refuse ce qui la depasse, et la reception s'arrete au meme endroit pour ne
 * pas lire cinq megaoctets avant de les jeter. Le commentaire d'origine
 * disait deja « meme borne que la verification de PNG » — il le disait d'un
 * litteral recopie, et deux copies d'une meme verite finissent par differer :
 * en-dessous, un skin legitime serait refuse pendant son telechargement avec
 * un motif qui ne parle pas de format ; au-dessus, la reception lirait pour
 * rien. */
const { TAILLE_SKIN_MAX: TAILLE_MAX } = require("../auth");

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
    /* Une seule sortie, pour que l'echeance globale soit toujours annulee :
       un minuteur oublie tiendrait la boucle d'evenements eveillee. */
    let echeance = null;
    const fini = () => { clearTimeout(echeance); echeance = null; };
    const reussi = (v) => { fini(); resolve(v); };
    const echoue = (e) => { fini(); reject(e); };

    let u;
    try {
      u = new URL(urlStr);
    } catch {
      return echoue(new Error("adresse illisible"));
    }
    if (u.protocol !== "https:") return echoue(new Error("adresse non https"));
    if (u.hostname !== HOTE_AUTORISE) {
      return echoue(new Error("hote refuse : " + u.hostname));
    }

    /* Port et identifiants sont REFUSES, pas ignores.
     *
     * `https.get` recoit l'hote et le chemin, jamais l'URL : un « :8443 »
     * glisse dans config.json disparaissait sans un mot et la requete partait
     * quand meme sur 443. Faire autre chose que ce qui est ecrit, en
     * silence, est precisement ce que la liste d'hotes cherche a eviter. */
    if (u.port && u.port !== "443") {
      return echoue(new Error("port refuse : " + u.port));
    }
    if (u.username || u.password) {
      return echoue(new Error("identifiants refuses dans l'adresse"));
    }

    const req = https.get(
      { hostname: u.hostname, path: u.pathname + u.search, headers: { Accept: "image/png" } },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return echoue(new Error("HTTP " + res.statusCode));
        }
        const morceaux = [];
        let total = 0;
        res.on("data", (c) => {
          total += c.length;
          /* Borne pendant la reception, pas apres : un corps sans fin
             remplirait la memoire avant qu'on ait de quoi le refuser. */
          if (total > TAILLE_MAX) {
            req.destroy();
            return echoue(new Error("fichier trop volumineux"));
          }
          morceaux.push(c);
        });
        res.on("end", () => reussi(Buffer.concat(morceaux)));
        res.on("error", echoue);
      }
    );
    req.on("error", echoue);

    /* Deux minuteurs, parce qu'ils ne mesurent pas la meme chose.
     *
     * `setTimeout` sur la requete surveille l'INACTIVITE, et se rearme a
     * chaque octet recu : un hote qui livre un octet toutes les neuf secondes
     * ne le declenche jamais. Or ce telechargement est ATTENDU par le
     * lancement — le site d'appel promet « dix secondes au pire » — et le jeu
     * ne demarrerait alors plus du tout. C'est la pire panne possible ici :
     * perdre un apercu est benin, ne pas pouvoir jouer ne l'est pas.
     *
     * L'echeance globale rend cette promesse vraie. */
    req.setTimeout(timeoutMs, () => req.destroy(new Error("delai depasse")));
    echeance = setTimeout(
      () => req.destroy(new Error("delai global depasse")), timeoutMs);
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
    const fiche = { nom, uuid, variante };

    /* Ce que le disque porte VRAIMENT.
     *
     * Le champ `source` sert de cache au lancement suivant, et il etait ecrit
     * avec l'adresse demandee AVANT le telechargement. Un reseau coupe au
     * moment precis d'un changement de skin laissait donc un profil qui
     * annoncait la nouvelle image et un fichier qui portait l'ancienne : au
     * lancement suivant le cache repondait « deja pose », le telechargement
     * n'etait plus jamais retente, et le joueur gardait son ancien skin dans
     * tous les ecrans EverGreen — jusqu'au changement de skin SUIVANT. Une
     * intention enregistree comme un fait.
     *
     * Il n'est donc ecrit qu'apres une pose reussie, et chaque chemin d'echec
     * reinscrit celui de l'image restee en place. */
    const ancienne = this._sourcePosee();

    if (!url) {
      /* Hors-ligne, ou profil sans skin : on retire l'image precedente.
         La laisser ferait porter a un joueur le skin du compte d'avant —
         le genre de detail dont on cherche longtemps l'explication. */
      this._oublierSkin();
      this._ecrireProfil({ ...fiche, source: "" });
      return { ok: true, pose: false };
    }

    /* Deja pose, et la source n'a pas change : rien a telecharger. Un skin
       ne change qu'a la demande du joueur, et le launcher relance la pose
       quand c'est le cas. */
    if (ancienne === url) {
      this._ecrireProfil({ ...fiche, source: url });
      return { ok: true, pose: true, cache: true };
    }

    /* Sans verification, on ne pose rien.
     *
     * Le controle etait facultatif : `this.verifier ? ... : { ok: true }`.
     * L'en-tete de ce fichier promet pourtant que le PNG est juge AVANT
     * d'etre ecrit, et le launcher injecte bien la fonction. Mais un defaut
     * de cablage — le genre que ce depot a deja rencontre cinq fois — aurait
     * fait ecrire n'importe quels octets sous le nom `active.png`, sans un
     * mot, en gardant l'air de fonctionner. Un controle qu'on peut oublier
     * d'installer n'est pas un controle. */
    if (typeof this.verifier !== "function") {
      this._ecrireProfil({ ...fiche, source: ancienne });
      this.log.warn("Skin non pose : aucune verification de PNG fournie.");
      return { ok: false, error: "verification indisponible" };
    }

    let donnees;
    try {
      donnees = await telecharger(url);
    } catch (e) {
      /* On GARDE l'image precedente : un reseau coupe ne doit pas effacer
         un apercu qui fonctionnait hier. Et on garde SA source avec elle,
         pour que le prochain lancement reessaie. */
      this.log.warn("Skin non telecharge (" + (e && e.message) + ") — "
                    + "l'apercu garde l'image precedente.");
      this._ecrireProfil({ ...fiche, source: ancienne });
      return { ok: false, error: e && e.message };
    }

    const controle = this.verifier(donnees);
    if (!controle.ok) {
      this.log.warn("Skin refuse : " + controle.motif);
      this._ecrireProfil({ ...fiche, source: ancienne });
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
      this._ecrireProfil({ ...fiche, source: ancienne });
      return { ok: false, error: "ecriture impossible : " + (e && e.message) };
    }

    /* L'image est en place : c'est MAINTENANT que la source devient vraie. */
    this._ecrireProfil({ ...fiche, source: url });

    this.log.log("Skin depose pour l'apercu hors partie ("
                 + controle.largeur + "x" + controle.hauteur + ", " + variante + ").");
    return { ok: true, pose: true, cache: false };
  }

  /**
   * L'adresse de l'image REELLEMENT posee, ou "" s'il n'y en a pas.
   *
   * Les deux conditions sont lues ensemble : un profil qui nomme une source
   * sans fichier a cote, ou un fichier sans profil, ne valent pas un cache.
   */
  _sourcePosee() {
    if (!fs.existsSync(this.fichierSkin)) return "";
    const source = this._profilPose().source;
    return typeof source === "string" ? source : "";
  }

  _ecrireProfil(objet) {
    try {
      /* L'horodatage est pose ICI : six chemins ecrivent ce fichier, et
         celui qui l'oublierait rendrait un profil different des autres. */
      const complet = { ...objet, horodatage: Date.now() };
      const temporaire = this.fichierProfil + ".tmp";
      fs.writeFileSync(temporaire, JSON.stringify(complet, null, 2), "utf8");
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
