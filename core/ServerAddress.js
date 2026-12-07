"use strict";

/**
 * Analyse une adresse de serveur Minecraft saisie par le joueur, telle
 * qu'elle arrive depuis le renderer vers l'IPC server-ping (main.js).
 *
 * Extrait dans son propre fichier pour rester testable sans Electron : ce
 * qui suit est de l'analyse de texte pure, rien d'autre.
 *
 * ------------------------------------------------------------------------
 * Pourquoi pas un simple address.split(":")
 * ------------------------------------------------------------------------
 *
 * C'etait la forme d'origine, et elle casse toute adresse IPv6 : split(":")
 * la decoupe a CHAQUE deux-points, pas seulement celui qui separe le port.
 * « [::1]:25565 » — la forme correcte, RFC 3986, celle qu'un joueur colle
 * depuis une liste de serveurs — devenait ["[", "", "1]", "25565"], avec un
 * hote litteralement egal a "[". L'echec etait silencieux : la connexion
 * paraissait juste injoignable, sans indice sur la vraie cause.
 */

const IPV6_INNER_RE = /^[0-9a-fA-F:]+$/;

/**
 * @param {string} address
 * @returns {{ok: true, host: string, port: number, portExplicite: boolean} | {ok: false, error: string}}
 */
function parseServerAddress(address) {
  if (typeof address !== "string" || !address || address.length > 260) {
    return { ok: false, error: "Adresse invalide" };
  }
  if (/[^\w.\-:\[\]]/.test(address)) {
    return { ok: false, error: "Adresse invalide" };
  }

  let host, portRaw;

  const bracketed = /^\[([0-9a-fA-F:]+)\](?::(\d*))?$/.exec(address);
  if (bracketed) {
    // Forme RFC 3986 : [ipv6] ou [ipv6]:port. C'est la seule forme non
    // ambigue pour porter un port a cote d'une adresse IPv6.
    host = bracketed[1];
    portRaw = bracketed[2];
  } else if (address.includes("[") || address.includes("]")) {
    // Un crochet present sans correspondre exactement a la forme RFC 3986
    // ci-dessus — crochets vides, mal fermes, ou contenu non hexadecimal —
    // n'est jamais un hote valide. Sans ce garde-fou, "[]:25565" tombait
    // dans la branche ordinaire ci-dessous avec pour hote la chaine "[]".
    return { ok: false, error: "Adresse invalide" };
  } else {
    const colons = (address.match(/:/g) || []).length;
    if (colons > 1) {
      // Plus d'un deux-points, sans crochets : ne peut etre qu'une adresse
      // IPv6 litterale ecrite telle quelle. Aucun port n'est extractible
      // sans ambiguite dans cette forme — c'est justement pour l'eviter que
      // la forme avec crochets existe. L'adresse entiere est l'hote.
      if (!IPV6_INNER_RE.test(address)) return { ok: false, error: "Adresse invalide" };
      host = address;
      portRaw = undefined;
    } else if (colons === 1) {
      // Forme ordinaire : hote-ou-IPv4 : port.
      const i = address.indexOf(":");
      host = address.slice(0, i);
      portRaw = address.slice(i + 1);
    } else {
      host = address;
      portRaw = undefined;
    }
  }

  if (!host) return { ok: false, error: "Adresse invalide" };

  let port = 25565;
  /* Vrai seulement si le joueur a ecrit un port. Sans port, le client
     Minecraft consulte d'abord l'enregistrement SRV _minecraft._tcp.<hote> :
     le ping doit pouvoir faire de meme (voir server-ping dans main.js). */
  let portExplicite = false;
  if (portRaw !== undefined && portRaw !== "") {
    if (!/^\d+$/.test(portRaw)) return { ok: false, error: "Adresse invalide" };
    port = parseInt(portRaw, 10);
    portExplicite = true;
  }
  if (port < 1 || port > 65535) return { ok: false, error: "Adresse invalide" };

  return { ok: true, host, port, portExplicite };
}

/** Au-dela, on arrete de descendre : un MOTD n'a pas seize etages. */
const MOTD_PROFONDEUR_MAX = 16;

/**
 * Aplatit la `description` d'une reponse de serveur en une ligne de texte.
 *
 * ------------------------------------------------------------------------
 * Pourquoi elle vit ici
 * ------------------------------------------------------------------------
 *
 * Meme raison que l'analyse d'adresse au-dessus : c'est du traitement de
 * texte pur, et il etait enferme dans `main.js`, donc intestable sans
 * Electron. Or ce texte vient d'un serveur QUELCONQUE, a une adresse que le
 * joueur a tapee. C'est, avec la reponse du relais, l'une des deux seules
 * donnees etrangeres que le launcher met en forme — elle merite d'etre
 * eprouvee.
 *
 * ------------------------------------------------------------------------
 * Les deux reponses qui faisaient tourner la carte du serveur sans fin
 * ------------------------------------------------------------------------
 *
 * `desc.text || ""` rendait l'objet tel quel quand `text` en etait un, et
 * l'appelant enchaine sur `.replace(...)` : `{"description":{"text":{}}}`
 * faisait lever TypeError. Et la descente n'etait pas bornee : un `extra`
 * imbrique vingt mille fois epuisait la pile.
 *
 * Dans les deux cas l'exception partait dans le `catch` volontaire du
 * gestionnaire de donnees, le minuteur venait d'etre desarme, et la promesse
 * ne se resolvait JAMAIS. Le joueur voyait une carte qui tourne indefiniment,
 * sans message et sans fin.
 *
 * La descente se fait donc en BOUCLE et non par `map` : `extra.map(flatMotd)`
 * passe l'index comme deuxieme argument, c'est-a-dire comme profondeur — le
 * piege se referme dans le correctif lui-meme.
 */
function flatMotd(desc, profondeur = 0) {
  if (typeof desc === "string") return desc;
  if (!desc || typeof desc !== "object") return "";

  let out = typeof desc.text === "string" ? desc.text : "";

  if (Array.isArray(desc.extra) && profondeur < MOTD_PROFONDEUR_MAX) {
    for (const part of desc.extra) out += flatMotd(part, profondeur + 1);
  }
  return out;
}

module.exports = { parseServerAddress, flatMotd, MOTD_PROFONDEUR_MAX };
