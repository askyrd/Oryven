"use strict";

/**
 * Client de la Banque Oryven.
 *
 * TOUTE la logique d'argent vit sur le serveur
 * (site/plugins/oryven/src/Noyau/Banque.php) : soldes, plafonds, interets,
 * quotas, abonnements. Ce module ne fait qu'envoyer des demandes deja
 * verifiees en FORME (types, bornes), et traduire les refus en phrases.
 *
 * Aucune identite n'est envoyee : le relais la tire de la session prouvee
 * (certificat Mojang), jamais d'un UUID ou d'un pseudo du corps.
 */

const { appel } = require("./Relais");

const PSEUDO = /^[A-Za-z0-9_]{3,16}$/;
const CLE = /^[A-Za-z0-9_-]{16,64}$/;
const COSMETIQUE = /^[a-z0-9._-]{1,64}$/;
const MONTANT_MAX = 1000000;
const NIVEAUX = ["gold", "black"];
/* Modules cumulables. Le relais seul fixe prix et effet (config/banque.php) ;
   ici on ne verifie que la forme de la cle. */
const MODULES = ["extra", "business", "trader"];
/* Durees d'engagement, en mois. Le relais seul fixe le PRIX de chaque duree
   (voir config/banque.php) ; ici on ne verifie que la forme. */
const MOIS_ENGAGEMENT = [1, 3, 6, 12];

/* mois absent => 1 (un mois), pour rester compatible avec un ancien client. */
function moisValide(v) {
  return v === undefined || MOIS_ENGAGEMENT.includes(v);
}

function montantValide(v) {
  return Number.isInteger(v) && v > 0 && v <= MONTANT_MAX;
}

/** Rend un message d'erreur de forme, ou null si la demande est bien formee. */
function verifier(op, d) {
  const o = d && typeof d === "object" ? d : {};
  const cle = () => (CLE.test(String(o.idempotency_key || "")) ? null : "Demande invalide (cle d'operation).");
  switch (op) {
    case "transfer":
      if (!PSEUDO.test(String(o.to || ""))) return "Pseudo invalide : 3 a 16 lettres, chiffres ou _.";
      if (!montantValide(o.amount)) return "Montant invalide : un nombre entier entre 1 et 1 000 000.";
      return cle();
    case "gift":
      if (!PSEUDO.test(String(o.to || ""))) return "Pseudo invalide : 3 a 16 lettres, chiffres ou _.";
      if (!COSMETIQUE.test(String(o.cosmetic_id || ""))) return "Cosmetique invalide.";
      return cle();
    case "savings":
      if (o.action !== "deposit" && o.action !== "withdraw") return "Operation d'epargne inconnue.";
      if (!montantValide(o.amount)) return "Montant invalide : un nombre entier entre 1 et 1 000 000.";
      return cle();
    case "tier":
      if (!NIVEAUX.includes(o.tier)) return "Niveau de compte inconnu.";
      if (!moisValide(o.mois)) return "Duree d'engagement invalide.";
      return cle();
    case "plus":
      if (!moisValide(o.mois)) return "Duree d'engagement invalide.";
      return cle();
    case "plus_cancel":
      return cle();
    case "module":
      if (!MODULES.includes(o.module)) return "Module inconnu.";
      if (!moisValide(o.mois)) return "Duree d'engagement invalide.";
      return cle();
    case "module_cancel":
      if (!MODULES.includes(o.module)) return "Module inconnu.";
      return cle();
    case "settings": {
      const champs = ["auto_renew", "plus_auto_renew"].filter((k) => k in o);
      if (champs.some((k) => typeof o[k] !== "boolean")) return "Reglage invalide.";
      const aModules = o.modules && typeof o.modules === "object" && !Array.isArray(o.modules);
      if (o.modules !== undefined && !aModules) return "Reglage invalide.";
      if (aModules) {
        for (const [k, v] of Object.entries(o.modules)) {
          if (!MODULES.includes(k) || typeof v !== "boolean") return "Reglage invalide.";
        }
      }
      if (!champs.length && !(aModules && Object.keys(o.modules).length)) return "Reglage invalide.";
      return null;
    }
    default:
      return "Operation inconnue.";
  }
}

/** Ne garde que les champs attendus : rien d'autre ne part vers le relais. */
function nettoyer(op, o) {
  const garder = {
    transfer: ["to", "amount", "idempotency_key"],
    gift: ["to", "cosmetic_id", "idempotency_key"],
    savings: ["action", "amount", "idempotency_key"],
    tier: ["tier", "mois", "idempotency_key"],
    plus: ["mois", "idempotency_key"],
    plus_cancel: ["idempotency_key"],
    module: ["module", "mois", "idempotency_key"],
    module_cancel: ["module", "idempotency_key"],
    settings: ["auto_renew", "plus_auto_renew", "modules"],
  }[op] || [];
  const r = {};
  for (const k of garder) if (k in o) r[k] = o[k];
  return r;
}

const ROUTES = {
  state: "/bank/state",
  transfer: "/bank/transfer",
  gift: "/bank/gift",
  savings: "/bank/savings",
  tier: "/bank/tier",
  plus: "/bank/plus",
  plus_cancel: "/bank/plus-cancel",
  module: "/bank/module",
  module_cancel: "/bank/module-cancel",
  settings: "/bank/settings",
};

/** Les refus du serveur, en phrases precises. */
const MESSAGES = {
  session_expiree: "Session expiree : reconnecte ton compte Microsoft.",
  non_authentifie: "La Banque est reservee aux comptes Microsoft avec une licence Minecraft valide.",
  compte_hors_ligne: "La Banque est reservee aux comptes Microsoft avec une licence Minecraft valide.",
  banni: "Ce compte est banni du launcher Oryven.",
  montant_invalide: "Montant invalide : un nombre entier entre 1 et 1 000 000.",
  cle_idempotence_invalide: "Demande invalide : recommence l'operation.",
  pseudo_invalide: "Pseudo invalide : 3 a 16 lettres, chiffres ou _.",
  soi_meme: "Tu ne peux pas t'envoyer quelque chose a toi-meme.",
  destinataire_inconnu: "Aucun compte Minecraft ne porte ce pseudo.",
  destinataire_sans_oryven: "Ce joueur n'utilise pas Oryven : il doit s'y connecter une premiere fois.",
  destinataire_indisponible: "Ce joueur ne peut rien recevoir pour le moment.",
  resolution_pseudo_indisponible: "Impossible de verifier ce pseudo aupres de Mojang. Reessaie dans un instant.",
  solde_insuffisant: "Solde du compte courant insuffisant. L'epargne ne sert ni aux achats ni aux envois.",
  destinataire_plein: "Le destinataire a atteint son solde maximum : transfert refuse en entier.",
  destinataire_limite_reception: "Le destinataire a atteint sa limite de reception : transfert refuse en entier.",
  piece_inconnue: "Ce cosmetique n'existe pas dans le catalogue.",
  cosmetique_non_possede: "Tu ne possedes pas ce cosmetique.",
  cosmetique_equipe: "Ce cosmetique est equipe : retire-le avant de l'envoyer.",
  destinataire_possede_deja: "Le destinataire possede deja ce cosmetique.",
  quota_envoi_atteint: "Tu as atteint ton quota d'envois de cosmetiques sur 30 jours.",
  destinataire_quota_reception: "Le destinataire a atteint son quota de cosmetiques recus sur 30 jours.",
  action_invalide: "Operation d'epargne inconnue.",
  epargne_pleine: "Ce depot depasserait le plafond de ton epargne.",
  epargne_insuffisante: "Ton epargne ne contient pas autant.",
  courant_plein: "Ce retrait depasserait le solde maximum de ton compte courant.",
  niveau_invalide: "Niveau de compte inconnu.",
  plus_deja_actif: "Ta licence Oryven+ est deja active : active le renouvellement pour la prolonger.",
  plus_inactif: "Tu n'as pas de licence Oryven+ active a annuler.",
  module_invalide: "Module inconnu.",
  module_inactif: "Ce module n'est pas actif.",
  module_reserve: "Ce module est reserve aux forfaits Gold et Black.",
  compte_gele: "Ton compte en banque est gele : contacte un administrateur.",
  reglage_invalide: "Reglage invalide.",
  trop_d_operations: "Trop d'operations en une minute : patiente un peu.",
  trop_de_requetes: "Trop de requetes : patiente un peu.",
  verification_indisponible: "Mojang ne repond pas pour verifier ton compte. Reessaie dans un instant.",
  backend_unreachable: "Le serveur de la Banque est indisponible. Reessaie plus tard.",
  bad_json: "Demande illisible par le serveur.",
  /* Le relais ne repond not_found que pour une ROUTE inconnue : le site n'a
     pas encore recu le code de la Banque. */
  not_found: "La Banque n'est pas encore installee sur le serveur Oryven. Elle sera disponible apres la mise a jour du site.",
};

function message(code) {
  const c = String(code || "");
  if (MESSAGES[c]) return MESSAGES[c];
  if (c.startsWith("service_indisponible")) return "Serveur de la Banque injoignable : verifie ta connexion.";
  return "Operation refusee par la Banque (" + (c || "erreur inconnue") + ").";
}

function createBankClient(postJson, baseUrl) {
  const call = appel(postJson, baseUrl);
  async function envoyer(op, donnees) {
    if (op !== "state") {
      const faute = verifier(op, donnees);
      if (faute) return { ok: false, error: "forme", message: faute };
    }
    const r = await call(ROUTES[op], op === "state" ? {} : nettoyer(op, donnees));
    if (!r || r.ok !== true) return { ...(r || {}), ok: false, message: message(r && r.error) };
    return r;
  }
  return {
    etat: () => envoyer("state"),
    operation: (op, donnees) => (ROUTES[op] && op !== "state"
      ? envoyer(op, donnees)
      : Promise.resolve({ ok: false, error: "forme", message: "Operation inconnue." })),
  };
}

/**
 * Le droit de LANCER un compte hors-ligne.
 *
 * Administrateur verifie, echappatoire de developpement, ou Licence Oryven+
 * active — son echeance vient du serveur, lue pendant CETTE session du
 * launcher avec le compte Microsoft (jamais d'un fichier modifiable a la
 * main). Expiree : les comptes restent enregistres, seul le lancement est
 * refuse ; renouvelee : ils redeviennent lancables.
 */
function droitHorsLigne({ admin = false, dev = false, plusJusqua = 0, maintenant = Date.now() } = {}) {
  if (admin || dev) return true;
  return Number.isFinite(plusJusqua) && plusJusqua > maintenant;
}

module.exports = { createBankClient, verifier, nettoyer, message, droitHorsLigne, ROUTES, MONTANT_MAX };
