"use strict";

/**
 * Client de la DGFO (Direction Generale des Fonds Oryven).
 *
 * Le serveur (site/plugins/oryven/src/Noyau/Dgfo.php) decide de TOUT :
 * permissions, limites, soldes, plafond, montant reellement retire. Ce module
 * ne verifie que la FORME des demandes et traduit les refus. Le masquer ou le
 * modifier n'ouvre donc rien : chaque route refuse un joueur sans permission.
 */

const { montant } = require("./Montants");
const { appel } = require("./Relais");

const CLE = /^[A-Za-z0-9_-]{16,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILTRES = ["tout", "banque", "achats", "virements", "cosmetiques", "investissements", "abonnements", "dgfo"];

/* operation => champs admis. Rien d'autre ne part vers le relais. */
const OPERATIONS = {
  etat: [],
  recherche: ["q"],
  compte: ["page"],
  journal: ["page"],
  joueur: ["joueur"],
  historique: ["joueur", "filtre", "page"],
  achats: ["joueur", "page"],
  abonnements: ["joueur"],
  virements: ["joueur", "sens", "page"],
  cosmetiques: ["joueur"],
  investissements: ["joueur"],
  retirer: ["joueur", "montant", "motif", "idempotency_key"],
  geler: ["joueur", "motif", "idempotency_key"],
  degeler: ["joueur", "motif", "idempotency_key"],
  "cosmetique-retirer": ["joueur", "cosmetique", "motif", "idempotency_key"],
};

/** Rend un message d'erreur de forme, ou null si la demande est bien formee. */
function verifier(op, d) {
  const champs = Object.prototype.hasOwnProperty.call(OPERATIONS, op) ? OPERATIONS[op] : null;
  if (!champs) return "Opération inconnue.";
  const o = d && typeof d === "object" ? d : {};
  if (champs.includes("joueur") && !UUID.test(String(o.joueur || ""))) return "Joueur invalide.";
  if (op === "recherche" && (typeof o.q !== "string" || !o.q.trim() || o.q.length > 80)) return "Saisis un pseudo ou un UUID.";
  if (o.page !== undefined && !(Number.isInteger(o.page) && o.page >= 0 && o.page < 10000)) return "Page invalide.";
  if (op === "historique" && o.filtre !== undefined && !FILTRES.includes(o.filtre)) return "Filtre inconnu.";
  if (op === "virements" && !["envoyes", "recus"].includes(o.sens)) return "Demande invalide.";
  if (op === "retirer" && !(Number.isSafeInteger(o.montant) && o.montant > 0)) return "Montant invalide : un nombre entier d'Ory Coins.";
  if (op === "cosmetique-retirer" && !UUID.test(String(o.cosmetique || ""))) return "Cosmétique invalide.";
  if (champs.includes("motif") && (typeof o.motif !== "string" || o.motif.trim().length < 3)) return "Le motif est obligatoire (3 caractères au moins).";
  if (champs.includes("idempotency_key") && !CLE.test(String(o.idempotency_key || ""))) return "Demande invalide (clé d'opération).";
  return null;
}

function nettoyer(op, o) {
  const r = {};
  for (const k of OPERATIONS[op] || []) if (o && k in o) r[k] = o[k];
  return r;
}

/** « 63 h 24 min » jusqu'a un instant, d'apres l'horloge du serveur. */
function dans(fin, maintenant) {
  const min = Math.max(0, Math.ceil((fin - maintenant) / 60000));
  const h = Math.floor(min / 60);
  return (h ? h + " h " : "") + (min % 60) + " min";
}

/** Les refus du serveur, en phrases. */
function message(code, r) {
  const d = r || {};
  const c = String(code || "");
  const l = d.limite || {};
  const m = {
    permission_refusee: "Tu n'as pas la permission nécessaire pour cette opération.",
    session_expiree: "Session expirée : reconnecte ton compte Microsoft.",
    non_authentifie: "La DGFO demande un compte Microsoft avec une licence Minecraft valide.",
    banni: "Ce compte est banni du launcher Oryven.",
    joueur_inconnu: "Aucun joueur Oryven ne correspond.",
    introuvable: "Aucun résultat : vérifie le pseudo ou l'UUID.",
    recherche_vide: "Saisis un pseudo ou un UUID.",
    recherche_invalide: "Recherche illisible : un pseudo, un UUID complet ou un numéro de carte.",
    compte_inexistant: "Ce joueur n'a pas encore de compte bancaire.",
    montant_invalide: "Montant invalide : un nombre entier d'Ory Coins.",
    motif_requis: "Le motif est obligatoire (3 caractères au moins).",
    cle_idempotence_invalide: "Demande invalide : recommence l'opération.",
    solde_insuffisant: "Opération refusée. Le joueur n'a que " + montant(d.solde || 0) + " Ory Coins sur son compte courant.",
    limite_agent: "Opération refusée. Il te reste " + montant(l.reste || 0) + " Ory Coins à retirer sur " + montant(l.max || 0) + ".",
    plafond_dgfo: "Opération refusée. Le compte DGFO a atteint sa capacité maximale."
      + (d.disponible ? " Il ne peut plus recevoir que " + montant(d.disponible) + " Ory Coins." : ""),
    deja_gele: "Ce compte est déjà gelé.",
    pas_gele: "Ce compte n'est pas gelé.",
    propre_compte: "Tu ne peux pas dégeler ton propre compte.",
    cosmetique_invalide: "Cosmétique invalide.",
    cosmetique_absent: "Le joueur ne possède plus ce cosmétique.",
    limite_cosmetiques: "Opération refusée. Tu as déjà retiré " + (l.utilise || 0) + " cosmétiques sur " + (l.max || 0) + ".",
    trop_de_requetes: "Trop de requêtes : patiente un peu.",
    verification_indisponible: "Mojang ne répond pas pour vérifier ton compte. Réessaie dans un instant.",
    backend_unreachable: "Le serveur Oryven est indisponible. Réessaie plus tard.",
    not_found: "La DGFO n'est pas encore installée sur le serveur Oryven.",
  }[c];
  if (m) return m;
  if (c.startsWith("service_indisponible")) return "Serveur Oryven injoignable : vérifie ta connexion.";
  return "Demande refusée (" + (c || "erreur inconnue") + ").";
}

function createDgfoClient(postJson, baseUrl) {
  const call = appel(postJson, baseUrl);
  return {
    async operation(op, donnees) {
      const faute = verifier(op, donnees);
      if (faute) return { ok: false, error: "forme", message: faute };
      const r = await call("/dgfo/" + op, nettoyer(op, donnees));
      if (!r || r.ok !== true) {
        let m = message(r && r.error, r);
        const lim = r && r.limite;
        if (lim && lim.prochaine && Number.isFinite(lim.prochaine)) m += " Prochaine réinitialisation : dans " + dans(lim.prochaine, Date.now()) + ".";
        return { ...(r || {}), ok: false, message: m };
      }
      return r;
    },
  };
}

module.exports = { createDgfoClient, verifier, nettoyer, message, dans, OPERATIONS, FILTRES };
