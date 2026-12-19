"use strict";

/* Trois defauts signales par le joueur le 19/12/2026. */

const fs = require("fs");
const path = require("path");
const { Notifications } = require("../core/Notifications");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const lire = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

console.log("\n=== Origine d'un gain d'Ory Coins ===");
const o = Notifications.origineDuGain;
ok(o({ type: "reward", description: "temps de jeu" }) === "Recompense temps de jeu (Ory Coins gagnes en jouant).", "temps de jeu");
ok(o({ type: "admin", description: "geste" }) === "Votre solde a ete modifie par un administrateur.", "administrateur");
ok(o({ type: "transfer", description: "recu de Bob" }) === "Vous avez recu un virement en votre faveur.", "virement");
ok(o({ type: "reward", description: "temps de jeu (Trader)" }).startsWith("Gain Trader"), "gain Trader");
const b = Notifications.origineDeLaBaisse;
ok(b({ type: "purchase", description: "compte gold 12m" }) === "Ton solde a ete modifie suite a un achat.", "baisse : achat d'abonnement");
ok(b({ type: "purchase", description: "achat cape" }) === "Ton solde a ete modifie suite a un achat.", "baisse : achat cosmetique");
ok(b({ type: "admin", description: "x" }) === "Votre solde a ete modifie par un administrateur.", "baisse : administrateur");
ok(b(null) === "Ton solde a baisse.", "baisse inconnue : jamais « administrateur » par defaut");
ok(/'derniere_baisse' =>/.test(lire("site/plugins/oryven/src/Noyau/Relais.php")), "le relais dit l'origine de la baisse");
ok(o({ type: "invest", description: "x" }) === "Gain d'investissement.", "investissement");
ok(o(null) === "Ton solde a augmente.", "origine inconnue : rien d'invente (plus « administrateur » par defaut)");

console.log("\n=== Le relais dit l'origine ===");
const relais = lire("site/plugins/oryven/src/Noyau/Relais.php");
ok(/'dernier_gain' =>/.test(relais) && /montant > 0 ORDER BY id DESC LIMIT 1/.test(relais), "wallet/get renvoie le dernier gain");
const main = lire("main.js");
ok(/origine: w\.dernier_gain/.test(main) && /origine: origine \|\| null/.test(main), "main.js le transmet aux notifications");

console.log("\n=== Croix du bandeau de mise a jour ===");
const app = lire("renderer/app.js");
const iFonction = app.indexOf("function afficherBandeauMaj(");
const finFonction = app.indexOf("\n}\n", iFonction) >= 0 ? app.indexOf("\n}", iFonction) : -1;
const branchements = [...app.matchAll(/\$\("majFermer"\)/g)].map((m) => m.index);
ok(branchements.some((i) => i < iFonction || i > finFonction), "la croix est branchee hors de afficherBandeauMaj (bandeau « terminee » compris)");

console.log("\n=== Langue ===");
ok(/majWidgetLangue\(false\);/.test(app), "au chargement, la langue memorisee n'est pas corrigee avant la configuration");
ok(/eg\.cfgGet\(\)\.then\(\(c\) => \{\s*\n?\s*if \(c && \(c\.langue === "en"/.test(app), "la configuration est attendue avant toute correction");
ok(!/\n majWidgetLangue\(\);\s*$/m.test(app.replace(/\r\n/g, "\n").split("majWidgetLangue(false);")[0].slice(-200)), "plus d'appel nu au chargement");

console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
