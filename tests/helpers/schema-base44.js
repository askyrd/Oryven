"use strict";

/**
 * Contraintes du VRAI schema Base44, relevees sur l'application en ligne
 * (list_entity_schemas, 10/09/2026).
 *
 * Pourquoi ce fichier existe : le double de Base44 acceptait n'importe quelle
 * forme d'enregistrement. Une ecriture a laquelle il manque un champ requis,
 * ou qui porte une valeur hors enumeration, passait donc tous les tests — et
 * se faisait refuser en production. Or les ecritures de trace du relais sont
 * volontairement NON BLOQUANTES : un refus ne remonte nulle part. La donnee
 * disparaissait en silence, et les tests disaient que tout allait bien.
 *
 * Tenir ces contraintes a la main est une duplication, assumee : la seule
 * alternative serait d'interroger Base44 pendant les tests, ce qui les
 * rendrait dependants du reseau et d'un etat distant. La contrepartie est
 * qu'il faut mettre ce fichier a jour quand le schema change — c'est
 * precisement pour cela que chaque entree porte la date du releve.
 */
const SCHEMA = {
  LicenceJoueur: {
    requis: ["minecraft_uuid", "pseudo", "licence", "actif", "date_octroi"],
    enums: { statut: ["acceptee", "en_attente", "refusee"] },
  },
  DemandeAcces: {
    requis: ["minecraft_uuid", "pseudo"],
    enums: {},
  },
  JournalConnexion: {
    requis: ["minecraft_uuid", "pseudo", "horodatage", "resultat"],
    enums: { resultat: ["autorise", "refuse"] },
  },
  PlayerWallet: {
    requis: ["user_id"],
    enums: {},
  },
  CoinTransaction: {
    requis: ["user_id", "amount", "currency", "type"],
    enums: {
      currency: ["coins", "money"],
      type: ["purchase", "reward", "transfer", "refund", "admin_adjustment", "signup_bonus"],
    },
  },
  PlayerCosmetic: {
    requis: ["user_id", "cosmetic_id", "acquired_at"],
    enums: { source: ["achat", "octroi_admin", "recompense", "code_promo", "inconnue"] },
  },
  Friendship: {
    requis: ["requester_id", "addressee_id", "status"],
    enums: { status: ["pending", "accepted", "blocked"] },
  },
  AdminAction: {
    requis: ["cible_uuid", "domaine", "horodatage"],
    enums: {
      domaine: ["licence", "bannissement", "evercoins", "cosmetique", "relation", "compte"],
      origine: ["panneau_admin", "relais", "script", "inconnue"],
      resultat: ["succes", "echec"],
    },
  },
  LauncherVersion: {
    requis: ["version", "file_url"],
    enums: { channel: ["stable", "beta", "alpha"] },
  },
  ApiKey: {
    requis: ["name", "key"],
    enums: {},
  },
};

/**
 * Rend la liste des raisons pour lesquelles Base44 refuserait cet
 * enregistrement. Tableau vide = accepte.
 *
 * `partiel` sert aux mises a jour (PUT), qui ne portent qu'un sous-ensemble
 * des champs : exiger les champs requis y refuserait toute modification
 * ponctuelle, alors que Base44 les accepte.
 */
function refusDe(entite, record, partiel) {
  const regles = SCHEMA[entite];
  if (!regles) return [];                 // entite inconnue du releve : on n'invente pas
  const refus = [];

  if (!partiel) {
    for (const cle of regles.requis) {
      const v = record ? record[cle] : undefined;
      if (v === undefined || v === null || v === "") {
        refus.push("champ requis absent : " + cle);
      }
    }
  }

  for (const [cle, permises] of Object.entries(regles.enums)) {
    const v = record ? record[cle] : undefined;
    if (v === undefined || v === null || v === "") continue;   // absent = defaut
    if (!permises.includes(v)) {
      refus.push("valeur hors enumeration pour " + cle + " : "
        + JSON.stringify(v) + " (permis : " + permises.join(", ") + ")");
    }
  }

  return refus;
}

module.exports = { SCHEMA, refusDe };
