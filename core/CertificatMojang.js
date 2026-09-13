"use strict";

/**
 * Preuve d'identite Minecraft SANS appeler Mojang.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe
 * ------------------------------------------------------------------------
 *
 * Le relais etablissait l'identite d'un joueur en presentant son jeton a
 * `api.minecraftservices.com`. Le 13/09/2026 cette voie s'est fermee : un
 * pare-feu en facade de Mojang rend 403 et une page HTML aux requetes venues
 * d'un Worker Cloudflare, la ou la meme requete depuis la machine du joueur
 * rend 401 et du JSON. Sonde a l'appui (`/v1/joignable`), TOUTES les API
 * d'authentification sont concernees — profil, sessionserver, api.mojang,
 * jusqu'aux cles publiques. Seul le CDN de fichiers statiques repond.
 *
 * Cela condamne les deux reprises evidentes : le protocole join/hasJoined
 * des serveurs Minecraft, qui exige que le relais appelle sessionserver, et
 * le telechargement des cles de verification, qui passe par un hote bloque.
 *
 * ------------------------------------------------------------------------
 * Le principe
 * ------------------------------------------------------------------------
 *
 * Mojang delivre a chaque joueur un certificat : une paire de cles, plus sa
 * propre signature attestant « cette cle publique appartient a l'UUID X
 * jusqu'a telle date ». Le launcher, lui, joint Mojang sans difficulte.
 *
 *   1. le launcher recupere son certificat aupres de Mojang ;
 *   2. il signe avec sa cle PRIVEE un defi que le relais lui a donne ;
 *   3. le relais verifie la signature de MOJANG sur le certificat, avec des
 *      cles publiques embarquees en dur — donc sans aucun appel sortant ;
 *   4. puis la signature du defi avec la cle publique ainsi authentifiee.
 *
 * Les deux ensemble prouvent la possession du compte. Un launcher modifie
 * ne peut rien forger : il lui faudrait la signature de Mojang sur un UUID
 * qu'il ne possede pas, ou la cle privee correspondante.
 *
 * ------------------------------------------------------------------------
 * Le format, determine par l'experience et non par la documentation
 * ------------------------------------------------------------------------
 *
 * La charge couverte par `publicKeySignatureV2` a ete retrouvee en essayant
 * plusieurs constructions contre une vraie signature, le 13/09/2026 :
 *
 *     UUID (16 octets) ++ expiration en millisecondes (8 octets, gros-boutien)
 *     ++ cle publique du joueur au format DER SubjectPublicKeyInfo
 *
 * signee en RSASSA-PKCS1-v1_5 / SHA-1. C'est bien la v2 qu'il faut employer
 * et non la v1 : seule la v2 couvre l'UUID, et c'est precisement le lien
 * qu'on veut prouver. La v1 ne signe que l'expiration et la cle — elle
 * laisserait n'importe qui reclamer la cle d'autrui sous son propre UUID.
 *
 * SHA-1 n'est pas un choix : c'est ce que Mojang signe. Il n'affaiblit rien
 * ici, la signature etant produite par Mojang et verifiee telle quelle.
 *
 * Piege rencontre, et qui fait perdre du temps : Mojang etiquette la cle du
 * joueur « BEGIN RSA PUBLIC KEY », en-tete PKCS#1, alors que le contenu est
 * du SPKI/X.509. Un analyseur qui croit l'etiquette echoue sur « wrong
 * tag ». On ignore donc l'etiquette et on ne lit que le corps base64.
 */

/* Marge d'horloge. Un certificat tout juste expire cote relais alors qu'il
   est encore valide cote joueur produirait un refus incomprehensible ; le
   sens inverse n'ouvre rien, la signature de Mojang restant exigee. */
const TOLERANCE_MS = 60 * 1000;

/** Retire l'en-tete PEM — quel qu'il annonce — et rend les octets DER. */
function derDepuisPem(pem) {
  const corps = String(pem || "")
    .replace(/-----(BEGIN|END)[^-]*-----/g, "")
    .replace(/\s+/g, "");
  if (!corps) throw new Error("cle vide");
  return base64EnOctets(corps);
}

function base64EnOctets(b64) {
  const binaire = atob(String(b64).replace(/\s+/g, ""));
  const out = new Uint8Array(binaire.length);
  for (let i = 0; i < binaire.length; i++) out[i] = binaire.charCodeAt(i);
  return out;
}

/** UUID canonique -> 16 octets. Rend null si la forme n'est pas celle-la. */
function uuidEnOctets(uuid) {
  const hex = String(uuid || "").replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) return null;
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

/** Entier 64 bits gros-boutien, comme l'ecrit Java. */
function long64BE(n) {
  const out = new Uint8Array(8);
  let v = BigInt(n);
  for (let i = 7; i >= 0; i--) { out[i] = Number(v & 0xffn); v >>= 8n; }
  return out;
}

function concat(...morceaux) {
  let taille = 0;
  for (const m of morceaux) taille += m.length;
  const out = new Uint8Array(taille);
  let d = 0;
  for (const m of morceaux) { out.set(m, d); d += m.length; }
  return out;
}

/**
 * Reconstruit exactement ce que Mojang a signe.
 * Exporte pour que le test puisse fabriquer un certificat synthetique avec
 * la meme construction — sinon le test validerait sa propre idee du format.
 */
function chargeSigneeV2(uuid, expireMs, derCle) {
  const octetsUuid = uuidEnOctets(uuid);
  if (!octetsUuid) throw new Error("uuid invalide");
  return concat(octetsUuid, long64BE(expireMs), derCle);
}

async function importerVerificateur(subtle, derSpki, hash) {
  return subtle.importKey(
    "spki",
    derSpki,
    { name: "RSASSA-PKCS1-v1_5", hash },
    false,
    ["verify"]
  );
}

/**
 * Verifie qu'une preuve etablit bien la possession du compte annonce.
 *
 * @param {object} preuve      { uuid, expiresAt, publicKey, signatureMojang,
 *                               defi, signatureDefi }
 * @param {string[]} clesMojang  cles publiques de Mojang, base64 SPKI
 * @param {object} options     { maintenant, subtle }
 * @returns {Promise<{ok:boolean, uuid?:string, motif?:string}>}
 *
 * Rend toujours un motif en cas d'echec, et un motif DISTINCT par cause :
 * confondre « certificat expire » et « signature invalide » est exactement
 * l'erreur qui a rendu la panne precedente indiagnostiquable.
 */
async function verifierPreuve(preuve, clesMojang, options = {}) {
  const maintenant = options.maintenant || Date.now();
  const subtle = options.subtle
    || (typeof crypto !== "undefined" && crypto.subtle);
  if (!subtle) return { ok: false, motif: "webcrypto_absent" };

  const p = preuve || {};
  if (!p.uuid || !p.publicKey || !p.signatureMojang || !p.defi || !p.signatureDefi) {
    return { ok: false, motif: "preuve_incomplete" };
  }
  if (!uuidEnOctets(p.uuid)) return { ok: false, motif: "uuid_invalide" };

  const expireMs = Date.parse(p.expiresAt);
  if (!Number.isFinite(expireMs)) return { ok: false, motif: "expiration_illisible" };
  if (expireMs + TOLERANCE_MS < maintenant) return { ok: false, motif: "certificat_expire" };

  let derCle;
  try { derCle = derDepuisPem(p.publicKey); }
  catch { return { ok: false, motif: "cle_illisible" }; }

  /* 1. Mojang a-t-il bien atteste que cette cle appartient a cet UUID ?
        Les deux cles publiques sont essayees : Mojang les fait tourner, et
        n'en accepter qu'une casserait le jour de la rotation. */
  const charge = chargeSigneeV2(p.uuid, expireMs, derCle);
  const signatureMojang = base64EnOctets(p.signatureMojang);

  let attestee = false;
  for (const cleB64 of clesMojang) {
    try {
      const cle = await importerVerificateur(subtle, base64EnOctets(cleB64), "SHA-1");
      if (await subtle.verify("RSASSA-PKCS1-v1_5", cle, signatureMojang, charge)) {
        attestee = true;
        break;
      }
    } catch { /* cle inexploitable : on essaie la suivante */ }
  }
  if (!attestee) return { ok: false, motif: "signature_mojang_invalide" };

  /* 2. Le demandeur possede-t-il la cle privee correspondante ? Sans cette
        seconde verification, n'importe qui pourrait rejouer le certificat
        d'autrui — il est transmis en clair a chaque preuve. */
  let cleJoueur;
  try { cleJoueur = await importerVerificateur(subtle, derCle, "SHA-256"); }
  catch { return { ok: false, motif: "cle_joueur_inexploitable" }; }

  let possede = false;
  try {
    possede = await subtle.verify(
      "RSASSA-PKCS1-v1_5", cleJoueur,
      base64EnOctets(p.signatureDefi),
      new TextEncoder().encode(String(p.defi))
    );
  } catch { possede = false; }

  if (!possede) return { ok: false, motif: "defi_mal_signe" };

  return { ok: true, uuid: String(p.uuid).toLowerCase() };
}

/**
 * Authentifie le PSEUDO, que le certificat ne couvre pas.
 *
 * Le certificat prouve la possession d'un UUID, rien de plus. Or le relais
 * se sert du pseudo partout — portefeuille, badge de presence, demandes
 * d'ami, journal — et le laisser declarer par le client rouvrirait
 * l'usurpation : il suffirait d'annoncer le pseudo d'un autre pour
 * apparaitre sous son nom aupres des joueurs.
 *
 * Mojang signe la propriete « textures » de chaque profil, et cette
 * signature couvre un document qui contient `profileId` ET `profileName`.
 * On la verifie avec les cles `profilePropertyKeys`, en RSASSA-PKCS1-v1_5 /
 * SHA-1, la signature portant sur la chaine base64 telle quelle.
 *
 * Ce document est PUBLIC — n'importe qui peut recuperer celui d'autrui. Il
 * n'est donc pas une preuve de possession, et ne vaut ici que parce que
 * l'UUID a deja ete prouve par le certificat : on refuse le profil si son
 * `profileId` n'est pas celui qu'on vient d'etablir. Pris seul, il ne
 * prouverait rien.
 *
 * @returns {Promise<{ok:boolean, name?:string, motif?:string}>}
 */
async function verifierProfilSigne(profil, uuidProuve, clesProfil, options = {}) {
  const subtle = options.subtle
    || (typeof crypto !== "undefined" && crypto.subtle);
  if (!subtle) return { ok: false, motif: "webcrypto_absent" };

  const p = profil || {};
  if (!p.value || !p.signature) return { ok: false, motif: "profil_incomplet" };

  let valide = false;
  for (const cleB64 of clesProfil) {
    try {
      const cle = await importerVerificateur(subtle, base64EnOctets(cleB64), "SHA-1");
      if (await subtle.verify("RSASSA-PKCS1-v1_5", cle,
                              base64EnOctets(p.signature),
                              new TextEncoder().encode(String(p.value)))) {
        valide = true;
        break;
      }
    } catch { /* cle suivante */ }
  }
  if (!valide) return { ok: false, motif: "signature_profil_invalide" };

  let document;
  try { document = JSON.parse(new TextDecoder().decode(base64EnOctets(p.value))); }
  catch { return { ok: false, motif: "profil_illisible" }; }

  const idProfil = String(document.profileId || "").replace(/-/g, "").toLowerCase();
  const idProuve = String(uuidProuve || "").replace(/-/g, "").toLowerCase();
  if (!idProfil || idProfil !== idProuve) {
    /* Le profil signe de quelqu'un d'AUTRE, presente avec sa propre preuve :
       la signature serait valide et le pseudo usurpe. C'est le seul controle
       qui l'empeche. */
    return { ok: false, motif: "profil_d_un_autre_compte" };
  }

  const nom = String(document.profileName || "").slice(0, 32);
  if (!nom) return { ok: false, motif: "pseudo_absent" };

  return { ok: true, name: nom };
}

module.exports = {
  verifierPreuve,
  verifierProfilSigne,
  chargeSigneeV2,
  derDepuisPem,
  uuidEnOctets,
  long64BE,
  TOLERANCE_MS,
};
