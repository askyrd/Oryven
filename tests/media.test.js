"use strict";

/* Lecteur multimedia : lecture des lignes du processus, nettoyage des textes, liste fermee de commandes. */

const os = require("os");
const { Media, COMMANDES } = require("../core/Media");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

console.log("\n=== Media (lecteur de Windows) ===");
const m = new Media(os.tmpdir());

ok(m.commande("rm -rf") .ok === false && m.commande("") .ok === false && m.commande("toggle; calc").ok === false,
   "une commande hors liste est refusee");
ok([...COMMANDES].sort().join() === "next,pause,play,prev,repeat,shuffle,toggle", "la liste de commandes est fermee : " + [...COMMANDES].sort().join());

m._lire(JSON.stringify({ actif: true, app: "Spotify.exe", titre: "Titre\u00a7c\nligne", artiste: "A".repeat(500), lecture: true, pos: 12.5, duree: 200, id: "Titre|A", cover: "QUJD" }));
ok(m.etatCourant.actif === true && !/[\u00a7\n]/.test(m.etatCourant.titre), "les codes § et retours a la ligne sont retires du titre");
ok(m.etatCourant.artiste.length === 120, "les textes sont plafonnes");
ok(m.etatCourant.cover_id === "Titre|A" && m.pochette().image === "QUJD", "la pochette est servie avec son identifiant");

m._lire(JSON.stringify({ actif: true, titre: "x", artiste: "y", pos: -5, duree: "abc", id: "x|y", cover: "<script>" }));
ok(m.etatCourant.pos === 0 && m.etatCourant.duree === 0, "position negative et duree illisible ramenees a 0");
ok(m.pochette().image === "", "une pochette qui n'est pas du base64 est refusee");

m._lire("pas du json");
ok(m.etatCourant.titre === "x", "une ligne illisible est ignoree");
m._lire(JSON.stringify({ actif: false }));
ok(m.etatCourant.actif === false, "rien en cours : etat inactif");

if (fails) { console.log("\n" + fails + " echec(s)"); process.exit(1); }
console.log("\nmedia : ok");
