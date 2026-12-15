"use strict";

/**
 * Client du chat prive et des groupes d'amis.
 *
 * Toute la regle vit sur le relais (site/plugins/oryven/src/Noyau/Social.php) :
 * amis acceptes seulement, 500 caracteres, plafond des groupes selon le
 * palier bancaire du createur. Ce module ne fait que verifier la FORME des
 * demandes avant de les envoyer, ne garder que les champs attendus, et
 * traduire les refus en phrases. Aucune identite n'est envoyee : le relais
 * la tire de la session prouvee, comme pour les amis (FriendsManager).
 */

const { appel } = require("./Relais");

const TEXTE_MAX = 500;
const NOM_MAX = 32;
/* Meme jeu que Social::ICONES, dans le meme ordre. */
const ICONES = ["etoile", "epee", "couronne", "diamant", "flamme", "feuille", "eclair", "drapeau"];
const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const ID = /^[1-9][0-9]{0,17}$/;

const ROUTES = {
  send: "/chat/send",
  thread: "/chat/thread",
  unread: "/chat/unread",
  groups: "/groups/list",
  create: "/groups/create",
  invite: "/groups/invite",
  respond: "/groups/respond",
  leave: "/groups/leave",
  manage: "/groups/manage",
};

const ACTIONS_GESTION = ["rename", "kick", "cancel_invite", "dissolve"];

const uuidOk = (v) => typeof v === "string" && UUID.test(v);
const idOk = (v) => typeof v === "string" && ID.test(v);
const longueur = (s) => [...String(s)].length;   // en caracteres, comme mb_strlen

function nomOk(v) {
  return typeof v === "string" && v.trim().length > 0 && longueur(v.trim()) <= NOM_MAX && !/[\r\n]/.test(v);
}

/** Rend un message d'erreur de forme, ou null si la demande est bien formee. */
function verifier(op, d) {
  const o = d && typeof d === "object" && !Array.isArray(d) ? d : null;
  if (!o) return "Demande invalide.";
  switch (op) {
    case "send":
      if (!uuidOk(o.to_uuid)) return "Destinataire invalide.";
      if (typeof o.text !== "string" || !o.text.trim()) return "Message vide.";
      if (longueur(o.text.trim()) > TEXTE_MAX) return "Message trop long (" + TEXTE_MAX + " caracteres max).";
      return null;
    case "thread":
      if (!uuidOk(o.with_uuid)) return "Conversation invalide.";
      if (o.after_id !== undefined && o.after_id !== null && !idOk(o.after_id)) return "Demande invalide.";
      if (o.before_id !== undefined && o.before_id !== null && !idOk(o.before_id)) return "Demande invalide.";
      return null;
    case "unread":
    case "groups":
      return null;
    case "create":
      if (!nomOk(o.name)) return "Nom invalide : 1 a " + NOM_MAX + " caracteres.";
      if (!ICONES.includes(o.icon)) return "Icone inconnue.";
      return null;
    case "invite":
      if (!idOk(o.group_id)) return "Groupe invalide.";
      if (!uuidOk(o.target_uuid)) return "Ami invalide.";
      return null;
    case "respond":
      if (!idOk(o.invitation_id)) return "Invitation invalide.";
      if (o.action !== "accept" && o.action !== "decline") return "Reponse inconnue.";
      return null;
    case "leave":
      return idOk(o.group_id) ? null : "Groupe invalide.";
    case "manage":
      if (!idOk(o.group_id)) return "Groupe invalide.";
      if (!ACTIONS_GESTION.includes(o.action)) return "Action inconnue.";
      if (o.action === "rename") {
        if (!nomOk(o.name)) return "Nom invalide : 1 a " + NOM_MAX + " caracteres.";
        if (o.icon !== undefined && !ICONES.includes(o.icon)) return "Icone inconnue.";
      }
      if (o.action === "kick" && !uuidOk(o.target_uuid)) return "Membre invalide.";
      if (o.action === "cancel_invite" && !idOk(o.invitation_id)) return "Invitation invalide.";
      return null;
    default:
      return "Operation inconnue.";
  }
}

/** Ne garde que les champs attendus : rien d'autre ne part vers le relais. */
function nettoyer(op, o) {
  const garder = {
    send: ["to_uuid", "text"],
    thread: ["with_uuid", "after_id", "before_id"],
    create: ["name", "icon"],
    invite: ["group_id", "target_uuid"],
    respond: ["invitation_id", "action"],
    leave: ["group_id"],
    manage: ["group_id", "action", "name", "icon", "target_uuid", "invitation_id"],
  }[op] || [];
  const r = {};
  for (const k of garder) if (o && o[k] !== undefined && o[k] !== null) r[k] = o[k];
  if (typeof r.text === "string") r.text = r.text.trim();
  if (typeof r.name === "string") r.name = r.name.trim();
  return r;
}

/** Les refus du relais, en phrases. */
function message(code, r) {
  const d = r || {};
  return {
    pas_ami: "Vous n'etes plus amis : la conversation est fermee.",
    destinataire_invalide: "Destinataire invalide.",
    texte_invalide: "Message vide ou trop long (" + (d.max || TEXTE_MAX) + " caracteres max).",
    trop_de_messages: "Trop de messages en une minute : patiente un peu.",
    requete_invalide: "Demande invalide.",
    nom_invalide: "Nom invalide : 1 a " + (d.max || NOM_MAX) + " caracteres.",
    icone_invalide: "Icone inconnue.",
    trop_de_groupes_crees: "Tu as deja cree " + (d.max || 5) + " groupes : c'est le maximum.",
    trop_de_groupes: "Tu fais deja partie de " + (d.max || 20) + " groupes : c'est le maximum.",
    groupe_introuvable: "Ce groupe n'existe plus.",
    pas_membre: "Tu ne fais pas (ou plus) partie de ce groupe.",
    deja_membre: "Cet ami fait deja partie du groupe.",
    deja_invite: "Cet ami est deja invite.",
    trop_d_invitations: "Cet ami a trop d'invitations en attente.",
    groupe_plein: "Groupe complet : " + (d.max || "?") + " membres au plus avec le compte du createur"
      + " (Basic 10, Gold 25, Black 50).",
    invitation_introuvable: "Cette invitation n'existe plus.",
    non_autorise: "Action non autorisee.",
    reserve_createur: "Seul le createur du groupe peut faire cela.",
    action_inconnue: "Action inconnue.",
    session_expiree: "Session expiree : reconnecte ton compte Microsoft.",
    non_authentifie: "Le chat est reserve aux comptes Microsoft avec une licence Minecraft valide.",
    banni: "Ce compte est banni du launcher Oryven.",
    trop_de_requetes: "Trop de requetes : patiente un peu.",
    verification_indisponible: "Mojang ne repond pas pour verifier ton compte. Reessaie dans un instant.",
    backend_unreachable: "Le serveur Oryven est indisponible. Reessaie plus tard.",
    bad_json: "Demande illisible par le serveur.",
    not_found: "Le chat et les groupes arrivent avec la prochaine mise a jour du site Oryven.",
  }[String(code || "")] || null;
}

function createSocialClient(postJson, baseUrl) {
  const call = appel(postJson, baseUrl);

  async function operation(op, donnees) {
    if (!Object.prototype.hasOwnProperty.call(ROUTES, op)) return { ok: false, error: "forme", message: "Operation inconnue." };
    const faute = verifier(op, donnees || {});
    if (faute) return { ok: false, error: "forme", message: faute };
    let r;
    try { r = await call(ROUTES[op], nettoyer(op, donnees || {})); }
    catch (e) { r = { ok: false, error: "backend_unreachable" }; }
    if (!r || r.ok !== true) {
      const code = r && r.error;
      return Object.assign({}, r || {}, {
        ok: false,
        message: message(code, r) || (r && r.message) || "Le serveur n'a pas repondu.",
      });
    }
    return r;
  }

  return { operation };
}

module.exports = { createSocialClient, verifier, nettoyer, message, ROUTES, ICONES, TEXTE_MAX, NOM_MAX };
