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
 * @returns {{ok: true, host: string, port: number} | {ok: false, error: string}}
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
  if (portRaw !== undefined && portRaw !== "") {
    if (!/^\d+$/.test(portRaw)) return { ok: false, error: "Adresse invalide" };
    port = parseInt(portRaw, 10);
  }
  if (port < 1 || port > 65535) return { ok: false, error: "Adresse invalide" };

  return { ok: true, host, port };
}

module.exports = { parseServerAddress };
