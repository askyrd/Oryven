"use strict";

/* Le journal des notifications, et surtout ce qu'il ne doit PAS annoncer.
 *
 * Une notification ratee est un ennui. Une notification en trop est pire :
 * elle apprend au joueur a ignorer la pastille, et la fois ou elle comptera
 * vraiment, il ne la lira pas. Ce fichier verifie donc surtout les silences.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { Notifications, MAX, SEUIL_CREDIT } = require(ROOT + "/core/Notifications");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const dossier = () => fs.mkdtempSync(path.join(os.tmpdir(), "eg-notif-"));
const neuf = (d, cb) => new Notifications(d || dossier(), cb);

console.log("\n=== La premiere observation ne dit rien ===");
{
  /* Sans cette regle, le premier demarrage annoncerait la licence, le solde
     et toutes les demandes en attente d'un coup — des evenements parfois
     vieux de plusieurs semaines. */
  const n = neuf();
  const ajoutees = n.observer({ licence: "active", coins: 15000, demandes: ["Bob", "Alice"] });

  ok(ajoutees === 0, "aucune notification au premier passage");
  ok(n.etat().liste.length === 0, "et le journal reste vide");
}

console.log("\n=== Un changement de licence est annonce une seule fois ===");
{
  const n = neuf();
  n.observer({ licence: "pending", coins: 0, demandes: [] });

  ok(n.observer({ licence: "active", coins: 0, demandes: [] }) === 1,
     "le passage a « active » est annonce");
  ok(n.observer({ licence: "active", coins: 0, demandes: [] }) === 0,
     "et ne l'est pas une seconde fois pour le meme etat");

  const l = n.etat().liste;
  ok(l.length === 1 && l[0].type === "licence" && l[0].ton === "good",
     "la notification porte le bon type et le bon ton : " + l[0].titre);
}

console.log("\n=== Bannissement et levee ===");
{
  const n = neuf();
  n.observer({ licence: "active", coins: 0, demandes: [] });

  ok(n.observer({ licence: "banned", coins: 0, demandes: [] }) === 1, "le bannissement est annonce");
  ok(n.etat().liste[0].ton === "bad", "avec un ton negatif");

  /* La levee doit se dire meme si la licence n'est pas encore accordee :
     c'est une bonne nouvelle en soi. */
  ok(n.observer({ licence: "pending", coins: 0, demandes: [] }) === 1,
     "la levee du bannissement est annoncee meme sans licence");
  ok(n.etat().liste[0].ton === "good", "et avec un ton positif : " + n.etat().liste[0].note);
}

console.log("\n=== Le temps de jeu n'est pas annonce, un credit admin si ===");
{
  const n = neuf();
  n.observer({ licence: "active", coins: 1000, demandes: [] });

  /* Cinq pieces par heure : entre deux observations, la hausse est toujours
     petite. L'annoncer ferait sonner la pastille en permanence. */
  ok(n.observer({ licence: "active", coins: 1000 + SEUIL_CREDIT - 1, demandes: [] }) === 0,
     "une petite hausse (temps de jeu) ne declenche rien");

  const base = n.etat().liste.length;
  n.observer({ licence: "active", coins: 50000, demandes: [] });
  ok(n.etat().liste.length === base + 1, "un gros credit est annonce");
  ok(n.etat().liste[0].type === "coins", "et porte le type coins : " + n.etat().liste[0].titre);
}

console.log("\n=== Une BAISSE de solde n'annonce jamais un gain ===");
{
  /* Un achat fait baisser le solde. Si la comparaison etait faite en valeur
     absolue, chaque achat annoncerait un credit. */
  const n = neuf();
  n.observer({ licence: "active", coins: 50000, demandes: [] });
  ok(n.observer({ licence: "active", coins: 10000, demandes: [] }) === 0,
     "depenser 40 000 pieces n'annonce aucun credit");
}

console.log("\n=== Les demandes d'ami : les nouvelles seulement ===");
{
  const n = neuf();
  n.observer({ licence: "active", coins: 0, demandes: ["Bob"] });

  ok(n.observer({ licence: "active", coins: 0, demandes: ["Bob"] }) === 0,
     "une demande deja connue ne resonne pas a chaque tour");

  ok(n.observer({ licence: "active", coins: 0, demandes: ["Bob", "Alice"] }) === 1,
     "une nouvelle demande est annoncee");
  ok(/Alice/.test(n.etat().liste[0].note),
     "et nomme le demandeur : " + n.etat().liste[0].note);

  /* Plusieurs d'un coup tiennent dans UNE notification : trois demandes ne
     doivent pas produire trois lignes identiques a lire une par une. */
  const avant = n.etat().liste.length;
  n.observer({ licence: "active", coins: 0, demandes: ["Bob", "Alice", "Eve", "Max", "Zoe"] });
  ok(n.etat().liste.length === avant + 1, "trois nouvelles demandes tiennent en une notification");
  ok(/3 demandes/.test(n.etat().liste[0].titre), "qui les compte : " + n.etat().liste[0].titre);

  /* Une demande RETIREE ne doit pas revenir comme nouvelle si elle
     reapparait plus tard... mais surtout, son retrait n'annonce rien. */
  ok(n.observer({ licence: "active", coins: 0, demandes: [] }) === 0,
     "retirer des demandes n'annonce rien");
}

console.log("\n=== Le repere survit au redemarrage ===");
{
  /* Sans cela, chaque demarrage serait un premier passage, et une licence
     accordee pendant que le launcher etait ferme ne serait jamais vue —
     or c'est exactement le moment ou elle a le plus de chances de l'etre. */
  const d = dossier();
  const a = neuf(d);
  a.observer({ licence: "pending", coins: 0, demandes: [] });

  const b = neuf(d);   // relance
  ok(b.observer({ licence: "pending", coins: 0, demandes: [] }) === 0,
     "le meme etat au redemarrage n'annonce rien");
  ok(b.observer({ licence: "active", coins: 0, demandes: [] }) === 1,
     "mais un changement survenu launcher ferme est bien vu");
}

console.log("\n=== Lecture, purge, et bornes ===");
{
  const d = dossier();
  const n = neuf(d);
  n.ajouter("achat", "Achat confirme", "Cape de feu");
  n.ajouter("achat", "Achat confirme", "Ailes");

  ok(n.etat().nonLues === 2, "deux non-lues");
  ok(n.etat().liste[0].note === "Ailes", "la plus recente vient en tete");

  ok(n.marquerLues() === true && n.etat().nonLues === 0, "marquer comme lues fonctionne");
  ok(n.marquerLues() === false, "et ne reecrit pas le fichier pour rien la seconde fois");

  /* Persistance de la lecture : rouvrir ne doit pas ressusciter la pastille. */
  ok(neuf(d).etat().nonLues === 0, "l'etat « lu » survit au redemarrage");

  ok(n.vider() === true && n.etat().liste.length === 0, "la purge vide le journal");
  ok(n.vider() === false, "et ne fait rien sur un journal deja vide");

  for (let i = 0; i < MAX + 25; i++) n.ajouter("systeme", "n" + i);
  ok(n.etat().liste.length === MAX, "le journal est borne a " + MAX + " entrees");
  ok(n.etat().liste[0].titre === "n" + (MAX + 24), "et garde les plus RECENTES");
}

console.log("\n=== Un type inconnu ne casse rien ===");
{
  const n = neuf();
  const x = n.ajouter("n_importe_quoi", "Titre");
  ok(x.type === "systeme", "un type inconnu retombe sur « systeme »");

  const long = n.ajouter("achat", "t".repeat(500), "n".repeat(900));
  ok(long.titre.length <= 120 && long.note.length <= 300,
     "titre et note sont bornes (" + long.titre.length + " / " + long.note.length + ")");
}

console.log("\n=== Un ecouteur qui leve ne perd pas la notification ===");
{
  /* Le rappel sert a pousser vers l'interface. S'il leve — fenetre fermee,
     pont coupe — la notification doit rester au journal. */
  const n = neuf(dossier(), () => { throw new Error("fenetre fermee"); });
  let leve = false;
  try { n.ajouter("systeme", "Malgre tout"); } catch { leve = true; }

  ok(!leve, "ajouter() ne propage pas l'erreur de l'ecouteur");
  ok(n.etat().liste.length === 1, "et la notification est bien au journal");
}

console.log("\n=== Un fichier illisible ne bloque pas le demarrage ===");
{
  const d = dossier();
  fs.writeFileSync(path.join(d, "notifications.json"), "{ ceci n'est pas du JSON");
  let n = null;
  try { n = neuf(d); } catch { /* interdit */ }

  ok(n !== null, "le module se construit malgre un journal corrompu");
  ok(n.etat().liste.length === 0, "et repart d'un journal vide");
  ok(n.observer({ licence: "active", coins: 0, demandes: [] }) === 0,
     "avec un premier passage muet, comme une installation neuve");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
