/*
 * Discord Rich Presence : le protocole parle juste, le module ne leve jamais,
 * et il se tait sans identifiant d'application ou quand le joueur le coupe.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { EventEmitter } = require("events");
const { DiscordRpc, encoder, decoder, chemins, activite, OP_HANDSHAKE, OP_FRAME } = require("../core/DiscordRpc");

let echecs = 0;
const ok = (c, l) => { console.log((c ? "  ok    " : "  ECHEC ") + l); if (!c) echecs++; };

console.log("=== Trames ===");
{
  const t = encoder(OP_FRAME, { cmd: "X", n: 1 });
  ok(t.readInt32LE(0) === OP_FRAME, "l'opcode est en tete (little-endian)");
  ok(t.readInt32LE(4) === t.length - 8, "la longueur du JSON suit");
  const d = decoder(Buffer.concat([t, t.subarray(0, 5)]));
  ok(d.trames.length === 1 && d.trames[0].charge.cmd === "X", "une trame complete est lue");
  ok(d.reste.length === 5, "le debut de la suivante est garde pour plus tard");
  const c = Buffer.alloc(8); c.writeInt32LE(1, 0); c.writeInt32LE(2 ** 30, 4);
  ok(decoder(c).corrompu === true, "une longueur absurde est jetee, pas attendue");
}

console.log("\n=== Contenu de l'activite ===");
{
  const l = activite("launcher", { depuis: 5000 });
  ok(l.details === "Actif dans le launcher" && !("state" in l), "launcher : « Actif dans le launcher »");
  const j = activite("jeu", { serveur: "play.exemple.fr", depuis: 5000 });
  ok(j.details === "Joue à un serveur" && j.state === "play.exemple.fr", "jeu : serveur nomme");
  ok(!("state" in activite("jeu", { serveur: "" })), "jeu sans nom de serveur : pas de ligne vide");
  ok(activite("jeu", { serveur: "a\nb" }).state === "ab", "les caracteres de controle sont retires");
  const dump = JSON.stringify([l, j]);
  ok(!/uuid|pseudo|coins|solde/i.test(dump), "rien de prive dans l'activite");
}

console.log("\n=== Discord absent, ou coupe ===");
(async () => {
  const sans = new DiscordRpc({ appId: "" });
  ok(sans.actif === false && (await sans.definir({})) === false, "sans identifiant d'application : rien ne part");

  const faux = { createConnection: () => { const e = new EventEmitter(); setImmediate(() => e.emit("error", new Error("ENOENT"))); return e; } };
  const absent = new DiscordRpc({ appId: "123456789012345678", reseau: faux, tubes: ["a", "b"], log: { warn() {} } });
  ok((await absent.definir({})) === false, "Discord ferme : false, sans lever");

  console.log("\n=== Dialogue complet avec un faux Discord ===");
  const recu = [];
  const reseau = { createConnection: () => {
    const s = new EventEmitter();
    s.write = (buf) => {
      const { trames } = decoder(buf);
      for (const t of trames) {
        recu.push(t);
        if (t.op === OP_HANDSHAKE) setImmediate(() => s.emit("data", encoder(OP_FRAME, { cmd: "DISPATCH", evt: "READY" })));
      }
    };
    s.destroy = () => {};
    setImmediate(() => s.emit("connect"));
    return s;
  } };
  const rpc = new DiscordRpc({ appId: "123456789012345678", reseau, tubes: ["p"], pid: 4242 });
  ok((await rpc.definir(activite("launcher"))) === true, "poignee de main puis activite envoyees");
  ok(recu[0].op === OP_HANDSHAKE && recu[0].charge.client_id === "123456789012345678", "la poignee de main porte l'identifiant");
  const act = recu.find((t) => t.charge && t.charge.cmd === "SET_ACTIVITY");
  ok(act && act.charge.args.pid === 4242 && act.charge.args.activity.details === "Actif dans le launcher", "SET_ACTIVITY avec le pid et le libelle");
  const n = recu.length;
  await rpc.definir(activite("launcher"));
  ok(recu.length === n, "une activite inchangee n'est pas renvoyee");
  await rpc.effacer();
  ok(recu[recu.length - 1].charge.args.activity === undefined, "effacer envoie une activite vide");

  console.log("\n=== Branchement dans le launcher ===");
  const main = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
  ok(!/cfg\.discordPresence/.test(main.replace(/delete cfg\.discordPresence[^\n]*/, "")), "plus aucun reglage ne coupe la presence Discord");
  ok(/liveSession[\s\S]{0,200}ma-presence/.test(main), "le serveur est relu au relais, seulement connecte");
  ok(/discord\.fermer\(\)/.test(main), "la connexion est fermee a la sortie");
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "assets", "discord.json"), "utf8"));
  ok(cfg.invitation === "https://discord.gg/DGjNJHwVtD" && cfg.site === "https://oryven-client.com/", "liens officiels du widget Support");
  ok(typeof cfg.appId === "string", "identifiant d'application Discord (vide tant que non fourni)");
  const relais = fs.readFileSync(path.join(__dirname, "..", "site/plugins/oryven/src/Noyau/Relais.php"), "utf8");
  ok(/'\/v1\/ma-presence' => \['normal', true, \['POST' => 'maPresence'\]\]/.test(relais), "la route du relais existe, authentifiee");

  if (echecs) { console.log("\n" + echecs + " echec(s)"); process.exit(1); }
  console.log("\nTout est vert");
})();
