"use strict";

/*
 * Le parcours d'une mise a jour, de la demande au relais jusqu'aux fichiers
 * prets dans le dossier de preparation. Aucune dependance a Electron : main.js
 * lui donne ce qui est propre au launcher (relais, dossier, progression), et
 * les tests le font tourner contre un faux relais.
 *
 * Ce module ne remplace RIEN dans le dossier d'installation : il prepare. C'est
 * l'appel suivant (Updater.lancerApplication, apres fermeture du launcher) qui
 * fait l'echange.
 *
 * Ce que le reseau n'a pas le droit de decider :
 *   - la version : le manifeste est signe, et on refuse toute version qui n'est
 *     pas STRICTEMENT plus recente que la notre (pas de retour en arriere : une
 *     vieille mise a jour authentique mais trouee ne doit pas pouvoir etre rejouee) ;
 *   - les fichiers : chaque bloc est verifie par son empreinte, puis chaque
 *     fichier entier, avant que pret.json n'existe.
 * Le lien donne par le relais n'est qu'un « ou aller chercher » : s'il est
 * faux, la signature ou une empreinte echoue et rien n'est installe.
 */

const U = require("./Updater");

const NOMS = ["manifeste", "signature", "charge"];
const RENOUVELLEMENT_LIEN_MS = 4 * 60 * 1000; // les liens GitHub signes durent quelques minutes

/**
 * @param {object} p
 * @param {string}   p.dossier         dossier d'installation (celui de l'exe)
 * @param {string}   p.versionCourante
 * @param {string}   p.cle             cle publique Ed25519 (hex)
 * @param {string}   p.staging         dossier de preparation
 * @param {function} p.lien            async (nom) -> { version, url }   (appel au relais)
 * @param {function} [p.progres]       voir Updater.preparer
 * @param {function} [p.annule]
 * @param {boolean}  [p.autoriserLocal] tests : http://127.0.0.1 accepte
 * @param {number}   [p.groupeMax]
 * @returns {Promise<{version:string, plan:object, telecharge:number, supprimes:string[]}>}
 */
async function preparerMiseAJour(p) {
  if (!U.dossierModifiable(p.dossier)) {
    throw new U.ErreurMaj("dossier_protege", "Le launcher est installe dans un dossier protege : la mise a jour automatique n'y est pas possible.");
  }
  const opts = { autoriserLocal: p.autoriserLocal === true };

  const liens = {};
  const obtenir = async (nom) => {
    const r = await p.lien(nom);
    if (!r || typeof r.url !== "string" || typeof r.version !== "string") {
      throw new U.ErreurMaj("relais", "Le relais n'a pas donne de lien de mise a jour.");
    }
    liens[nom] = { ...r, a: Date.now() };
    return liens[nom];
  };

  const m = await obtenir("manifeste");
  const octets = await U.telechargerPetit(m.url, U.MAX_MANIFESTE, opts);
  const s = await obtenir("signature");
  const sig = (await U.telechargerPetit(s.url, 4096, opts)).toString("utf8").trim();

  const manifeste = U.lireManifeste(octets, sig, p.cle);

  if (U.comparerVersions(manifeste.version, p.versionCourante) <= 0) {
    throw new U.ErreurMaj("pas_plus_recente", "Le serveur ne propose pas de version plus recente que la v" + p.versionCourante + ".");
  }
  if (manifeste.minimum && U.comparerVersions(p.versionCourante, manifeste.minimum) < 0) {
    throw new U.ErreurMaj("trop_ancienne", "Cette version est trop ancienne pour se mettre a jour seule : telecharge l'installeur sur le site.");
  }
  /* Le relais annonce la version de CHAQUE lien : si une publication tombe entre
     deux demandes, manifeste et charge ne vont plus ensemble. On repart de zero. */
  if (m.version !== manifeste.version || s.version !== manifeste.version) {
    throw new U.ErreurMaj("publication_en_cours", "Une publication est en cours : reessaie dans quelques minutes.");
  }

  const plan = await U.planifier(p.dossier, manifeste);

  /* Le lien de la charge expire pendant un long telechargement : on le renouvelle
     toutes les quelques minutes, et une fois de plus si une requete echoue. */
  const fournisseur = {
    async lire(debut, longueur) {
      const frais = () => liens.charge && Date.now() - liens.charge.a < RENOUVELLEMENT_LIEN_MS;
      let l = frais() ? liens.charge : await obtenir("charge");
      if (l.version !== manifeste.version) throw new U.ErreurMaj("publication_en_cours", "La version publiee a change pendant le telechargement.");
      try {
        return await U.fournisseurHttp(l.url, opts).lire(debut, longueur);
      } catch (e) {
        if (!(e instanceof U.ErreurMaj) || e.code !== "reseau") throw e;
        l = await obtenir("charge");
        if (l.version !== manifeste.version) throw new U.ErreurMaj("publication_en_cours", "La version publiee a change pendant le telechargement.");
        return U.fournisseurHttp(l.url, opts).lire(debut, longueur);
      }
    },
  };

  const pret = await U.preparer(plan, octets, p.staging, {
    fournisseur,
    progres: p.progres,
    annule: p.annule,
    groupeMax: p.groupeMax,
  });

  return {
    version: manifeste.version,
    plan,
    pret,
    supprimes: U.fichiersSupprimes(U.lireManifesteInstalle(p.dossier), manifeste),
  };
}

module.exports = { preparerMiseAJour, NOMS };
