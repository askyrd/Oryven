"use strict";

/**
 * Client d'Invest, la bourse virtuelle d'Oryven.
 *
 * TOUTE la logique d'argent et de prix vit sur le serveur
 * (site/plugins/oryven/src/Noyau/Invest.php) : prix, frais, soldes, limite de
 * trois actifs, droit de creer un actif. Ce module ne fait qu'envoyer des
 * demandes deja verifiees en FORME (types, bornes) et traduire les refus en
 * phrases. Le launcher peut AFFICHER une estimation ; il ne decide de rien.
 *
 * Aucune identite n'est envoyee : le relais la tire de la session prouvee.
 */

const { appel } = require("./Relais");

const CLE = /^[A-Za-z0-9_-]{16,64}$/;
const SYMBOLE = /^[A-Z]{3,6}$/;
const PERIODES = ["1h", "24h", "7j", "30j", "1an", "tout"];
const ACTIONS_GESTION = ["modifier", "suspendre", "reprendre", "supprimer"];
/* Bornes de FORME seulement : les vraies bornes (config/banque.php) sont
   appliquees par le relais, qui peut les resserrer. */
const QUANTITE_MAX = 100000;
const ACTIONS_TOTAL_MAX = 10000000;
const PRIX_INITIAL_MAX = 100000;

function entierDans(v, min, max) {
  return Number.isInteger(v) && v >= min && v <= max;
}

function texte(v, max, vide = false) {
  return typeof v === "string" && v.length <= max && (vide || v.trim().length > 0);
}

/** Rend un message d'erreur de forme, ou null si la demande est bien formee. */
function verifier(op, d) {
  const o = d && typeof d === "object" ? d : {};
  const cle = () => (CLE.test(String(o.idempotency_key || "")) ? null : "Demande invalide (cle d'operation).");
  const actif = () => (entierDans(o.actif_id, 1, Number.MAX_SAFE_INTEGER) ? null : "Actif invalide.");
  switch (op) {
    case "asset":
      if (actif()) return actif();
      if (o.periode !== undefined && !PERIODES.includes(o.periode)) return "Periode inconnue.";
      return null;
    case "buy":
    case "sell":
      if (actif()) return actif();
      if (!entierDans(o.actions, 1, QUANTITE_MAX)) return "Quantite invalide : un nombre entier d'actions entre 1 et 100 000.";
      if (o.partiel !== undefined && typeof o.partiel !== "boolean") return "Demande invalide.";
      return cle();
    case "create":
      if (!SYMBOLE.test(String(o.symbole || ""))) return "Symbole invalide : 3 a 6 lettres majuscules (ex. ORY).";
      if (!texte(o.nom, 48)) return "Nom invalide : 1 a 48 caracteres.";
      if (o.description !== undefined && !texte(o.description, 255, true)) return "Description trop longue (255 caracteres max).";
      if (o.logo !== undefined && !texte(o.logo, 16, true)) return "Logo trop long (16 caracteres max).";
      if (!entierDans(o.actions_total, 1, ACTIONS_TOTAL_MAX)) return "Nombre d'actions invalide.";
      if (!entierDans(o.prix_initial, 1, PRIX_INITIAL_MAX)) return "Prix initial invalide.";
      return null;
    case "manage":
      if (actif()) return actif();
      if (!ACTIONS_GESTION.includes(o.action)) return "Action de gestion inconnue.";
      if (o.action === "modifier") {
        if (o.nom !== undefined && !texte(o.nom, 48)) return "Nom invalide : 1 a 48 caracteres.";
        if (o.description !== undefined && !texte(o.description, 255, true)) return "Description trop longue (255 caracteres max).";
        if (o.logo !== undefined && !texte(o.logo, 16, true)) return "Logo trop long (16 caracteres max).";
        if (o.nom === undefined && o.description === undefined && o.logo === undefined) return "Rien a modifier.";
      }
      return null;
    default:
      return "Operation inconnue.";
  }
}

/** Ne garde que les champs attendus : rien d'autre ne part vers le relais. */
function nettoyer(op, o) {
  const garder = {
    asset: ["actif_id", "periode"],
    buy: ["actif_id", "actions", "partiel", "idempotency_key"],
    sell: ["actif_id", "actions", "partiel", "idempotency_key"],
    create: ["symbole", "nom", "description", "logo", "actions_total", "prix_initial"],
    manage: ["actif_id", "action", "nom", "description", "logo"],
  }[op] || [];
  const r = {};
  for (const k of garder) if (k in o) r[k] = o[k];
  return r;
}

const ROUTES = {
  state: "/invest/state",
  asset: "/invest/asset",
  buy: "/invest/buy",
  sell: "/invest/sell",
  create: "/invest/create",
  manage: "/invest/manage",
};

function oc(n) {
  return Number(n || 0).toLocaleString("fr-FR") + " OC";
}

/** Les refus du serveur, en phrases precises. `r` porte les details utiles. */
function message(code, r) {
  const d = r || {};
  const c = String(code || "");
  const m = {
    session_expiree: "Session expiree : reconnecte ton compte Microsoft.",
    non_authentifie: "Invest est reserve aux comptes Microsoft avec une licence Minecraft valide.",
    banni: "Ce compte est banni du launcher Oryven.",
    compte_gele: "Ton compte en banque est gele : contacte un administrateur.",
    cle_idempotence_invalide: "Demande invalide : recommence l'operation.",
    quantite_invalide: "Quantite invalide : un nombre entier d'actions entre 1 et 100 000.",
    actif_invalide: "Actif invalide.",
    actif_inconnu: "Cet actif n'existe plus sur le marche.",
    actif_suspendu: "Cet actif est suspendu par son createur : aucun achat pour le moment.",
    liquidite_insuffisante: "Pas assez d'actions disponibles sur le marche"
      + (d.disponible !== undefined ? " (" + Number(d.disponible).toLocaleString("fr-FR") + " au plus)." : "."),
    portefeuille_plein: "Limite atteinte : ton portefeuille detient deja " + (d.max || 3)
      + " actifs differents. Vends-en un pour en acheter un nouveau.",
    solde_insuffisant: "Solde insuffisant" + (d.manque ? " — il te manque " + oc(d.manque) + "." : "."),
    rien_a_vendre: "Tu ne detiens aucune action de cet actif.",
    actions_insuffisantes: "Tu ne detiens que " + Number(d.detenu || 0).toLocaleString("fr-FR") + " actions de cet actif.",
    symbole_invalide: "Symbole invalide : 3 a 6 lettres majuscules (ex. ORY).",
    nom_invalide: "Nom invalide : 1 a 48 caracteres.",
    champ_trop_long: "Un champ est trop long.",
    actions_invalides: "Nombre d'actions hors des bornes autorisees.",
    prix_invalide: "Prix initial hors des bornes autorisees.",
    creation_reservee: "Creer un actif est reserve aux comptes Gold et Black.",
    creation_limite: "Tu as deja cree ton actif : un seul par joueur.",
    symbole_pris: "Ce symbole est deja utilise par un autre actif.",
    pas_proprietaire: "Seul le createur de cet actif peut le gerer.",
    rien_a_modifier: "Rien a modifier.",
    actif_detenu: "Impossible de supprimer : des joueurs detiennent encore des actions de cet actif.",
    action_inconnue: "Action de gestion inconnue.",
    trop_d_operations: "Trop d'ordres en une minute : patiente un peu.",
    trop_de_requetes: "Trop de requetes : patiente un peu.",
    verification_indisponible: "Mojang ne repond pas pour verifier ton compte. Reessaie dans un instant.",
    backend_unreachable: "Le serveur d'Invest est indisponible. Reessaie plus tard.",
    bad_json: "Demande illisible par le serveur.",
    not_found: "Invest n'est pas encore installe sur le serveur Oryven. Il sera disponible apres la mise a jour du site.",
  }[c];
  if (m) return m;
  if (c.startsWith("service_indisponible")) return "Serveur d'Invest injoignable : verifie ta connexion.";
  return "Ordre refuse par Invest (" + (c || "erreur inconnue") + ").";
}

function createInvestClient(postJson, baseUrl) {
  const call = appel(postJson, baseUrl);
  async function envoyer(op, donnees) {
    if (op !== "state") {
      const faute = verifier(op, donnees);
      if (faute) return { ok: false, error: "forme", message: faute };
    }
    const r = await call(ROUTES[op], op === "state" ? {} : nettoyer(op, donnees));
    if (!r || r.ok !== true) return { ...(r || {}), ok: false, message: message(r && r.error, r) };
    return r;
  }
  return {
    etat: () => envoyer("state"),
    operation: (op, donnees) => (ROUTES[op] && op !== "state"
      ? envoyer(op, donnees)
      : Promise.resolve({ ok: false, error: "forme", message: "Operation inconnue." })),
  };
}

module.exports = { createInvestClient, verifier, nettoyer, message, ROUTES, PERIODES };
