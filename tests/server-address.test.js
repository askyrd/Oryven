"use strict";

/* parseServerAddress remplace un simple address.split(":") dans l'IPC
   server-ping. La forme d'origine cassait toute adresse IPv6 : split(":")
   decoupe a chaque deux-points, pas seulement celui qui separe le port —
   « [::1]:25565 », la forme RFC 3986 qu'un joueur colle depuis une liste de
   serveurs, en ressortait avec un hote litteralement egal a « [". */

const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { parseServerAddress } = require(ROOT + "/core/ServerAddress");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

console.log("\n=== Formes ordinaires (hostname / IPv4) ===");
{
  let r = parseServerAddress("mc.hypixel.net");
  ok(r.ok && r.host === "mc.hypixel.net" && r.port === 25565,
     "hote seul, port par defaut : " + JSON.stringify(r));

  r = parseServerAddress("play.example.com:19132");
  ok(r.ok && r.host === "play.example.com" && r.port === 19132,
     "hote et port : " + JSON.stringify(r));

  r = parseServerAddress("192.168.1.50:25566");
  ok(r.ok && r.host === "192.168.1.50" && r.port === 25566,
     "IPv4 et port : " + JSON.stringify(r));

  r = parseServerAddress("127.0.0.1");
  ok(r.ok && r.host === "127.0.0.1" && r.port === 25565, "IPv4 seul");
}

console.log("\n=== IPv6, forme RFC 3986 avec crochets ===");
{
  let r = parseServerAddress("[::1]:25565");
  ok(r.ok && r.host === "::1" && r.port === 25565,
     "loopback IPv6 avec port : " + JSON.stringify(r));

  r = parseServerAddress("[::1]");
  ok(r.ok && r.host === "::1" && r.port === 25565,
     "loopback IPv6 sans port, defaut applique : " + JSON.stringify(r));

  r = parseServerAddress("[2001:db8:85a3::8a2e:370:7334]:19132");
  ok(r.ok && r.host === "2001:db8:85a3::8a2e:370:7334" && r.port === 19132,
     "adresse IPv6 complete avec port : " + JSON.stringify(r));

  // C'est exactement le cas que l'ancien decoupage cassait.
  r = parseServerAddress("[::1]:25565");
  ok(r.host !== "[", "l'hote n'est plus jamais le caractere '[' seul");
}

console.log("\n=== IPv6 sans crochets : port non extractible, l'adresse entiere est l'hote ===");
{
  let r = parseServerAddress("::1");
  ok(r.ok && r.host === "::1" && r.port === 25565,
     "loopback nu, port par defaut : " + JSON.stringify(r));

  r = parseServerAddress("2001:db8:85a3::8a2e:370:7334");
  ok(r.ok && r.host === "2001:db8:85a3::8a2e:370:7334" && r.port === 25565,
     "adresse complete nue, port par defaut : " + JSON.stringify(r));
}

console.log("\n=== Rejets ===");
{
  const invalides = [
    "", "   ", null, undefined, 42,
    ":25565",              // hote vide
    "hote:abc",            // port non numerique
    "hote:0",              // port hors plage
    "hote:70000",          // port hors plage
    "[]:25565",            // interieur de crochets vide
    "[abc",                // crochet ouvrant sans fermeture correcte
    "hote;drop table",     // caractere hors liste blanche
    "a".repeat(261),       // trop long
  ];
  for (const v of invalides) {
    const r = parseServerAddress(v);
    ok(r.ok === false, "refuse : " + JSON.stringify(v));
  }

  // Un deux-points final sans rien apres est toleree : le port par defaut
  // s'applique, comme pour une adresse sans deux-points du tout. Un rejet
  // ici serait plus strict que necessaire pour une simple faute de frappe.
  const tolere = parseServerAddress("hote:");
  ok(tolere.ok && tolere.host === "hote" && tolere.port === 25565,
     "deux-points final sans port : toleree, port par defaut : " + JSON.stringify(tolere));
}

console.log("\n=== L'ancienne forme naive aurait echoue exactement ici ===");
{
  // Documente la regression corrigee : demontre que le decoupage naif
  // produisait un hote inutilisable pour ce cas precis.
  const naif = "[::1]:25565".split(":");
  ok(naif[0] === "[", "reproduction du bug : ancien decoupage -> hote '" + naif[0] + "'");

  const r = parseServerAddress("[::1]:25565");
  ok(r.ok && r.host === "::1", "nouvelle analyse : hote correct '" + r.host + "'");
}

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
process.exit(fails === 0 ? 0 : 1);
