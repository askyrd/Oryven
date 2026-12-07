"use strict";

/* parseServerAddress remplace un simple address.split(":") dans l'IPC
   server-ping. La forme d'origine cassait toute adresse IPv6 : split(":")
   decoupe a chaque deux-points, pas seulement celui qui separe le port —
   « [::1]:25565 », la forme RFC 3986 qu'un joueur colle depuis une liste de
   serveurs, en ressortait avec un hote litteralement egal a « [". */

const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const fs = require("fs");
const { parseServerAddress, flatMotd, MOTD_PROFONDEUR_MAX } =
  require(ROOT + "/core/ServerAddress");
const { sansCommentaires } = require("./helpers/code-seul");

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

console.log("\n=== Le MOTD d'un serveur quelconque ===");
{
  /* Avec la reponse du relais, c'est l'une des deux seules donnees
     etrangeres que le launcher met en forme — a une adresse que le joueur a
     tapee. Les cas ordinaires d'abord. */
  ok(flatMotd("Un serveur") === "Un serveur", "une chaine nue passe telle quelle");
  ok(flatMotd({ text: "Bienvenue" }) === "Bienvenue", "un objet simple aussi");
  ok(flatMotd({ text: "Un ", extra: [{ text: "serveur" }, { text: " EverGreen" }] })
     === "Un serveur EverGreen", "et les morceaux se recollent dans l'ordre");

  /* Puis ce qui n'est pas un MOTD. Le contrat : TOUJOURS une chaine, parce
     que l'appelant enchaine sur `.replace(...)`. */
  for (const [quoi, desc] of [
    ["rien", undefined],
    ["nul", null],
    ["un nombre", 42],
    ["un tableau", []],
    ["un text objet", { text: {} }],
    ["un text numerique", { text: 7 }],
    ["un extra qui n'est pas un tableau", { text: "a", extra: "b" }],
    ["un extra de valeurs nues", { text: "a", extra: [null, 3, "b"] }],
  ]) {
    const r = flatMotd(desc);
    ok(typeof r === "string", quoi + " rend une chaine : " + JSON.stringify(r));
  }

  /* Le defaut exact : `desc.text || ""` rendait l'objet, et la suite levait. */
  let leve = null;
  try { flatMotd({ text: {} }).replace(/\u00a7./g, "").slice(0, 120); }
  catch (e) { leve = e; }
  ok(leve === null,
     "la mise en forme de l'appelant ne leve pas"
     + (leve ? " — " + leve.message : ""));
}

console.log("\n=== Une imbrication sans fond ne fait pas tomber la pile ===");
{
  /* `extra` porte des objets qui portent leur propre `extra`. Un serveur
     peut en renvoyer autant qu'il veut dans les 256 Kio que le ping accepte,
     et la descente n'etait pas bornee : RangeError, avalee par le `catch`
     volontaire du gestionnaire de donnees. */
  let profond = { text: "fond" };
  for (let i = 0; i < 20000; i++) profond = { text: "", extra: [profond] };

  let leve = null;
  let r;
  try { r = flatMotd(profond); } catch (e) { leve = e; }
  ok(leve === null,
     "vingt mille etages ne levent pas" + (leve ? " — " + leve.message : ""));
  ok(typeof r === "string", "et le resultat reste une chaine");

  /* La borne n'ampute pas un MOTD reel : ceux-ci tiennent en deux ou trois
     etages, et la descente en accepte seize. */
  let quinze = { text: "atteint" };
  for (let i = 0; i < MOTD_PROFONDEUR_MAX - 1; i++) quinze = { extra: [quinze] };
  ok(flatMotd(quinze) === "atteint",
     "le texte au quinzieme etage est toujours lu : "
     + JSON.stringify(flatMotd(quinze)));
}

console.log("\n=== La descente ne passe pas par map ===");
{
  /* `extra.map(flatMotd)` passe l'INDEX en deuxieme argument — c'est-a-dire
     en profondeur. Le piege se refermerait dans le correctif lui-meme : le
     deuxieme morceau d'un `extra` partirait avec une profondeur de 1, le
     dix-septieme serait coupe net quoi qu'il arrive. */
  const code = sansCommentaires(
    fs.readFileSync(ROOT + "/core/ServerAddress.js", "utf8"));
  ok(!/\.map\(flatMotd\)/.test(code), "aucun appel par map");

  /* Et la preuve par le comportement : dix-sept morceaux cote a cote, tous
     au premier etage, sont tous lus. */
  const large = { text: "", extra: [] };
  for (let i = 0; i < 17; i++) large.extra.push({ text: String(i % 10) });
  ok(flatMotd(large) === "01234567890123456",
     "dix-sept morceaux voisins sont tous lus : " + flatMotd(large));
}

console.log("\n=== Le filet n'est pas retire avant le saut ===");
{
  /* Le ping vit dans main.js, qui demande Electron : on verifie donc l'ORDRE
     sur le texte. C'est l'ordre qui porte le correctif — la reponse construite
     d'abord, le minuteur desarme ensuite — pour qu'une mise en forme qui
     echoue laisse le minuteur repondre « Reponse illisible » au lieu de
     laisser la promesse en suspens pour toujours. */
  const main = sansCommentaires(fs.readFileSync(ROOT + "/main.js", "utf8"));
  const bloc = main.slice(main.indexOf('ipcMain.handle("server-ping"'));
  const corps = bloc.slice(0, bloc.indexOf("sock.on(\"error\""));

  const iReponse = corps.indexOf("const reponse = {");
  const iClear = corps.indexOf("clearTimeout(to);", iReponse);
  const iResolve = corps.indexOf("resolve(reponse);");

  ok(iReponse !== -1, "la reponse est construite dans une variable");
  ok(iClear > iReponse, "le minuteur est desarme APRES");
  ok(iResolve > iClear, "et la promesse resolue en dernier");

  /* Le minuteur, lui, doit toujours savoir distinguer les deux echecs. */
  ok(/Reponse illisible/.test(corps) && /Delai depasse/.test(corps),
     "et il repond encore « illisible » ou « delai » selon ce qui est arrive");
}

console.log("\n=== Enregistrements SRV (revue du 07/12/2026, B3) ===");
{
  /* Sans port ecrit, le client Minecraft consulte _minecraft._tcp.<hote>.
     Le ping doit savoir si le port a ete ecrit pour faire de meme. */
  ok(parseServerAddress("mc.exemple.fr").portExplicite === false,
     "sans port : portExplicite faux");
  ok(parseServerAddress("mc.exemple.fr:25565").portExplicite === true,
     "port ecrit (meme 25565) : portExplicite vrai");
  ok(parseServerAddress("[::1]:25570").portExplicite === true
     && parseServerAddress("[::1]").portExplicite === false,
     "et de meme en IPv6");

  const main = sansCommentaires(fs.readFileSync(ROOT + "/main.js", "utf8"));
  const resol = main.slice(main.indexOf("async function resoudreCibleMinecraft"));
  ok(/resolveSrv\("_minecraft\._tcp\." \+ host\)/.test(resol.slice(0, 1500)),
     "le ping interroge _minecraft._tcp.<hote>");
  ok(/if \(portExplicite \|\| net\.isIP\(host\)\) return \{ host, port \};/.test(resol.slice(0, 400)),
     "mais seulement sans port ecrit, et jamais pour une adresse IP");
  ok(/return \{ host, port \};\s*\}/.test(resol.slice(0, 1500)),
     "toute absence ou erreur ramene a l'hote:25565");
  const ping = main.slice(main.indexOf('ipcMain.handle("server-ping"'));
  ok(/await resoudreCibleMinecraft\(parsed\)/.test(ping.slice(0, 400)),
     "server-ping se sert de la cible resolue");
}

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
process.exit(fails === 0 ? 0 : 1);
