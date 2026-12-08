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
  n.observer({ licence: "active", coins: 1000, source: "local", demandes: [] });

  /* Cinq pieces par heure : entre deux observations, la hausse est toujours
     petite. L'annoncer ferait sonner la pastille en permanence. Cela vaut
     pour le portefeuille LOCAL, dont rien ne reporte les gains au repere. */
  ok(n.observer({ licence: "active", coins: 1000 + SEUIL_CREDIT - 1, source: "local", demandes: [] }) === 0,
     "une petite hausse locale (temps de jeu) ne declenche rien");

  /* Sur le serveur, les gains du joueur sont reportes au repere : une hausse
     qui reste est un ajout d'administrateur, meme petit. */
  const s = neuf();
  s.observer({ licence: "active", coins: 1000, source: "serveur", demandes: [] });
  ok(s.observer({ licence: "active", coins: 1100, source: "serveur", demandes: [] }) === 1,
     "+100 Coins d'un administrateur sur le serveur sont annonces");
  s.observer({ coins: 1350, source: "serveur" });
  ok(s.observer({ licence: "active", coins: 1350, source: "serveur", demandes: [] }) === 0,
     "un gain deja reporte au repere (temps de jeu, code promo) ne l'est pas");

  n.observer({ licence: "active", coins: 1000, source: "serveur", demandes: [] });

  const base = n.etat().liste.length;
  n.observer({ licence: "active", coins: 50000, source: "serveur", demandes: [] });
  ok(n.etat().liste.length === base + 1, "un gros credit est annonce");
  ok(n.etat().liste[0].type === "coins", "et porte le type coins : " + n.etat().liste[0].titre);
}

console.log("\n=== Un changement de SOURCE n'est pas un gain ===");
{
  /* Le defaut signale par le proprietaire : la meme annonce de credit a
     chaque lancement, cinq fois de suite.

     Le launcher a DEUX portefeuilles — celui du serveur et un portefeuille
     local hors-ligne. Au demarrage, le premier releve tombe avant que la
     session relais existe et rend donc le local (28) ; le suivant rend le
     serveur (14 350). Compares l'un a l'autre, cela faisait un gain de
     14 322 pieces, annonce comme un credit d'administrateur. A chaque
     lancement, puisque chaque lancement rejoue la meme sequence. */
  const n = neuf();
  n.observer({ licence: "active", coins: 28, source: "local", demandes: [] });

  ok(n.observer({ licence: "active", coins: 14350, source: "serveur", demandes: [] }) === 0,
     "passer du portefeuille local au portefeuille serveur n'annonce rien");
  ok(n.etat().liste.length === 0, "et le journal reste vide");

  /* Mais un vrai credit, sur la MEME source, se dit toujours. */
  ok(n.observer({ licence: "active", coins: 60000, source: "serveur", demandes: [] }) === 1,
     "un credit reel sur la meme source est bien annonce");
}

console.log("\n=== Un solde sans source ne declenche rien ===");
{
  /* Faute de savoir d'ou vient le chiffre, on se tait : annoncer a tort
     apprend a ignorer la pastille. */
  const n = neuf();
  n.observer({ licence: "active", coins: 100, demandes: [] });
  ok(n.observer({ licence: "active", coins: 90000, demandes: [] }) === 0,
     "sans source declaree, aucune annonce de credit");
}

console.log("\n=== La meme notification n'apparait jamais deux fois ===");
{
  /* Le filet de securite, en plus des conditions propres a chaque
     evenement. Celles-ci PEUVENT se tromper — celle du solde s'est trompee. */
  const n = neuf();
  n.ajouter("coins", "14 322 Ory Coins recus", "Credit d'un administrateur.", "good");
  n.ajouter("coins", "14 322 Ory Coins recus", "Credit d'un administrateur.", "good");
  n.ajouter("coins", "14 322 Ory Coins recus", "Credit d'un administrateur.", "good");

  ok(n.etat().liste.length === 1, "trois ajouts identiques -> une seule entree");

  /* Un doublon separe par autre chose reste un doublon : le journal entier
     est balaye, pas seulement la derniere entree. */
  n.ajouter("ami", "Demande d'ami", "Bob veut t'ajouter.");
  n.ajouter("coins", "14 322 Ory Coins recus", "Credit d'un administrateur.", "good");
  ok(n.etat().liste.length === 2, "meme intercale, le doublon ne revient pas");

  /* Ce qui DIFFERE passe : deux montants distincts sont deux evenements. */
  n.ajouter("coins", "500 Ory Coins recus", "Credit d'un administrateur.", "good");
  ok(n.etat().liste.length === 3, "un montant different est bien un autre evenement");
}

console.log("\n=== Le refus du doublon survit au redemarrage ===");
{
  /* Le point exact du defaut signale : c'est en RELANCANT le launcher que
     l'annonce revenait. Un dedoublonnage qui ne vivrait qu'en memoire ne
     reparerait donc rien. */
  const d = dossier();
  const a = neuf(d);
  a.ajouter("coins", "14 322 Ory Coins recus", "Credit d'un administrateur.", "good");

  const b = neuf(d);
  b.ajouter("coins", "14 322 Ory Coins recus", "Credit d'un administrateur.", "good");
  ok(b.etat().liste.length === 1,
     "relancer le launcher ne fait pas revenir la meme annonce");
}

console.log("\n=== Une BAISSE de solde n'annonce jamais un gain ===");
{
  /* Un achat fait baisser le solde. Si la comparaison etait faite en valeur
     absolue, chaque achat annoncerait un credit. */
  const n = neuf();
  n.observer({ licence: "active", coins: 50000, source: "serveur", demandes: [] });
  n.observer({ licence: "active", coins: 10000, source: "serveur", demandes: [] });
  ok(!n.etat().liste.some((x) => /recus/.test(x.titre)),
     "depenser 40 000 pieces n'annonce aucun credit");
}

console.log("\n=== Un retrait que rien n'explique est annonce ===");
{
  /* Un administrateur retire des Coins dans la base : le solde baisse sans
     achat. Le joueur doit le lire, pas le decouvrir a la boutique. */
  const n = neuf();
  n.observer({ licence: "active", coins: 1500000, source: "serveur", demandes: [] });
  ok(n.observer({ licence: "active", coins: 1000000, source: "serveur", demandes: [] }) === 1,
     "une baisse inexpliquee cree une notification");
  const t = n.etat().liste[0];
  ok(/retires/.test(t.titre) && t.ton === "bad" && t.type === "coins",
     "elle dit que des Coins ont ete retires : " + t.titre);

  /* Un achat, lui, porte son solde au repere AVANT que la synchronisation
     ne regarde : la baisse n'a alors plus rien d'inexplique. */
  const m = neuf();
  m.observer({ licence: "active", coins: 5000, source: "serveur", demandes: [] });
  m.observer({ coins: 3500, source: "serveur" });
  ok(m.observer({ licence: "active", coins: 3500, source: "serveur", demandes: [] }) === 0,
     "un achat deja reporte n'est pas annonce comme un retrait");

  /* Un changement de SOURCE n'est pas un retrait : le portefeuille local et
     celui du serveur n'ont rien en commun. */
  const k = neuf();
  k.observer({ licence: "active", coins: 15000, source: "serveur", demandes: [] });
  ok(k.observer({ licence: "active", coins: 28, source: "local", demandes: [] }) === 0,
     "passer du serveur au local n'annonce rien");
}

console.log("\n=== Les cadeaux : un cosmetique offert est annonce ===");
{
  const d = dossier();
  const n = neuf(d);
  ok(n.observerCosmetiques(["cape_a", "cape_b"]) === 0,
     "le premier releve pose le repere sans rien annoncer");

  const noms = { cape_c: "Cape EverGreen" };
  ok(n.observerCosmetiques(["cape_a", "cape_b", "cape_c"], (id) => noms[id]) === 1,
     "une piece nouvelle est un cadeau");
  const g = n.etat().liste[0];
  ok(g.type === "cadeau" && g.titre === "Nouveau cadeau"
     && g.note.includes("Cape EverGreen") && g.ton === "good",
     "le message nomme la piece : " + g.note);

  ok(n.observerCosmetiques(["cape_a", "cape_b", "cape_c"]) === 0,
     "le meme releve ne le dit pas deux fois");

  /* Un achat du joueur n'est pas un cadeau. */
  n.reconnaitreCosmetique("cape_d");
  ok(n.observerCosmetiques(["cape_a", "cape_b", "cape_c", "cape_d"]) === 0,
     "une piece achetee n'est pas annoncee comme un cadeau");

  /* Le repere survit au redemarrage : un cadeau offert launcher ferme est
     annonce a l'ouverture, et ce qui etait deja connu ne l'est pas. */
  const apres = neuf(d);
  ok(apres.observerCosmetiques(["cape_a", "cape_b", "cape_c", "cape_d", "cape_e"]) === 1,
     "apres relance, seule la piece offerte entre-temps est annoncee");
}

console.log("\n=== Un achat croise par une synchronisation n'est pas un cadeau ===");
{
  const n = neuf();
  n.observerCosmetiques(["a"]);
  /* L'achat de « b » est reconnu, puis arrive une reconciliation lue AVANT
     l'achat (sans « b »), puis la suivante (avec « b »). */
  n.reconnaitreCosmetique("b");
  ok(n.observerCosmetiques(["a"]) === 0, "le releve d'avant l'achat n'annonce rien");
  ok(n.observerCosmetiques(["a", "b"]) === 0,
     "et le suivant ne prend pas la piece achetee pour un cadeau");
  /* L'inverse : le releve voit la piece avant que l'achat soit reconnu. */
  const m = neuf();
  m.observerCosmetiques(["a"]);
  m.reconnaitreCosmetique("c");
  ok(m.observerCosmetiques(["a", "c"]) === 0, "une piece reconnue avant le releve n'est pas un cadeau");
}

console.log("\n=== Changer de compte : les reperes du precedent sont oublies ===");
{
  const d = dossier();
  const n = neuf(d);
  n.observer({ licence: "active", coins: 15000, source: "serveur", demandes: [] });
  n.observerCosmetiques(["x"]);
  n.oublier();
  ok(n.observer({ licence: "active", coins: 200, source: "serveur", demandes: [] }) === 0,
     "le solde du compte suivant n'est pas compare a celui du precedent");
  ok(n.observerCosmetiques(["y", "z"]) === 0, "ses pieces non plus");
  const relu = new Notifications(d);
  ok(relu.repere.coins === 200 && relu.cosmetiquesVus.join() === "y,z",
     "l'oubli est ecrit sur le disque : " + JSON.stringify(relu.repere));
  fs.rmSync(d, { recursive: true, force: true });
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

console.log("\n=== Le filet anti-doublon est borne dans le TEMPS ===");
{
  /* Le filet existe pour une rafale : une condition d'observation qui se
   * trompe et reannonce la meme chose a chaque relance. C'est arrive — cinq
   * annonces de credit identiques en relancant cinq fois.
   *
   * Il balayait le journal ENTIER, donc il supprimait aussi les vrais
   * retours d'evenement. Les plus facheux :
   *
   *   - banni, debanni, banni a nouveau : le second bannissement muet ;
   *   - quelqu'un demande en ami, on refuse, il redemande : la note etant
   *     « <pseudo> veut t'ajouter. », la seconde demande n'apparaissait
   *     jamais.
   *
   * Ce sont les annonces qui comptent le plus. Un bannissement qu'on ne voit
   * pas vaut moins qu'un doublon qu'on voit. */
  const d = dossier();
  const n = neuf(d);

  const a = n.ajouter("bannissement", "Compte banni", "Contacte un admin.", "bad");
  const b = n.ajouter("bannissement", "Compte banni", "Contacte un admin.", "bad");

  ok(a.id === b.id, "deux annonces identiques coup sur coup n'en font qu'une");
  ok(n.etat().liste.length === 1, "le journal n'en porte qu'une");

  /* On VIEILLIT l'entree plutot que d'attendre dix minutes : le test doit
     rester instantane, et c'est la date qui decide, pas l'attente. */
  n.liste[0].date = new Date(Date.now() - 11 * 60 * 1000).toISOString();

  const c = n.ajouter("bannissement", "Compte banni", "Contacte un admin.", "bad");
  ok(c.id !== a.id, "la meme annonce onze minutes plus tard est un evenement neuf");
  ok(n.etat().liste.length === 2, "et elle figure au journal");

  /* Le cas de la demande renvoyee, qui est le plus facile a produire. */
  const d2 = dossier();
  const m = neuf(d2);
  m.ajouter("ami", "Demande d'ami", "Mehdi veut t'ajouter.");
  m.liste[0].date = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  m.ajouter("ami", "Demande d'ami", "Mehdi veut t'ajouter.");
  ok(m.etat().liste.length === 2,
     "une demande d'ami renvoyee apres un refus est annoncee");

  /* Une date illisible ne doit pas faire passer l'entree pour eternellement
     recente : dans le doute on annonce, ce qui est le defaut le moins
     couteux. */
  const d3 = dossier();
  const o = neuf(d3);
  o.ajouter("systeme", "Message", "Un detail.");
  o.liste[0].date = "pas une date";
  o.ajouter("systeme", "Message", "Un detail.");
  ok(o.etat().liste.length === 2, "une date illisible fait annoncer, pas taire");

  for (const r of [d, d2, d3]) fs.rmSync(r, { recursive: true, force: true });
}

/* ====================================================================== */
console.log("\n=== observer() compte ce qu'il a REELLEMENT ajoute ===");
{
  /* Il comptait ses propres appels a `ajouter`, un par un, alors que
     `ajouter` en filtre certains comme doublons et ne cree alors rien. Le
     retour pouvait donc annoncer une notification quand zero avaient ete
     posees.

     Personne ne lisait ce retour, et c'est ce qui rendait l'ecart
     invisible : la documentation promettait une chose, le code en faisait
     une autre, et aucun appelant ne les confrontait. */
  const d = dossier();
  const n = neuf(d);

  const base = { licence: "pending", coins: 100, source: "serveur", demandes: [] };
  ok(n.observer(base) === 0, "la premiere observation pose le repere et se tait");

  const accordee = n.observer({ ...base, licence: "active" });
  ok(accordee === 1, "une licence accordee compte pour une : " + accordee);
  ok(n.etat().liste.length === 1, "et le journal en porte une");

  /* Retour a « pending » puis « active » dans la fenetre anti-doublon :
     `ajouter` filtre, donc rien n'est cree, donc le compte doit valoir
     zero. C'est exactement le cas que l'ancien code comptait pour un. */
  n.observer({ ...base, licence: "pending" });
  const reaccordee = n.observer({ ...base, licence: "active" });
  ok(reaccordee === 0,
     "une annonce filtree comme doublon ne compte pas : " + reaccordee);
  ok(n.etat().liste.length === 1,
     "et le journal n'a pas grossi : " + n.etat().liste.length);

  /* Plusieurs evenements d'un coup : le compte doit suivre le journal. */
  const d2 = dossier();
  const m = neuf(d2);
  m.observer({ licence: "pending", coins: 100, source: "serveur", demandes: [] });
  const avant = m.etat().liste.length;
  const combien = m.observer({
    licence: "active", coins: 100 + SEUIL_CREDIT, source: "serveur",
    demandes: ["Alex", "Mehdi"],
  });
  const apres = m.etat().liste.length;
  ok(combien === apres - avant,
     "le compte rendu egale ce que le journal a gagne : "
     + combien + " annonce(s), " + (apres - avant) + " ajoutee(s)");
  ok(combien === 3,
     "licence, credit et demandes d'ami : " + combien);

  for (const r of [d, d2]) fs.rmSync(r, { recursive: true, force: true });
}

/* ====================================================================== */
console.log("\n=== Le message de debannissement ne ment pas ===");
{
  /* Il portait `vu.licence === "active" ? "Ta licence est active." : …`,
     une branche que rien ne pouvait atteindre : le passage de « banned » a
     « active » est capte plus haut par « Licence accordee ». Une condition
     morte dans une expression ne leve rien et se relit comme une intention
     tenue. */
  /* Les commentaires sont RETIRES avant la recherche.
   *
   * Sans cela, ce controle rougissait sur un code corrige : le commentaire
   * qui explique la suppression cite l'expression supprimee, et la chercher
   * telle quelle la retrouvait la. C'est le piege que ce depot corrige
   * ailleurs — mesurer une orthographe plutot qu'une propriete — et il
   * attrape aussi bien les tests que le code. */
  const src = fs.readFileSync(path.join(ROOT, "core/Notifications.js"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
  const bloc = src.slice(src.indexOf('avant.licence === "banned"'));
  const message = bloc.slice(0, bloc.indexOf('"good"'));

  /* La tranche n'est pas vide, et on le PROUVE avant d'affirmer ce qui n'y
     est pas.
   *
     « cette expression n'est pas dans ce texte » est trivialement vrai d'un
     texte vide — et les deux `indexOf` ci-dessus peuvent rendre -1 si le
     code change de forme, auquel cas le controle passerait au vert en ne
     regardant rien. `tranches-sures.test.js` exige cette preuve pour toute
     assertion d'absence, et il a rougi ici : le garde du depot a attrape le
     test que j'ecrivais pour garder le depot. */
  ok(message.includes("Bannissement leve"),
     "la tranche examinee contient bien le message de debannissement ("
     + message.length + " caracteres)");
  ok(!/vu\.licence === "active"/.test(message),
     "la branche inatteignable a disparu du message de debannissement");

  const d = dossier();
  const n = neuf(d);
  n.observer({ licence: "banned", coins: 0, source: "serveur", demandes: [] });

  /* banned -> active : c'est « Licence accordee » qui doit parler, et elle
     seule. */
  n.observer({ licence: "active", coins: 0, source: "serveur", demandes: [] });
  const titres = n.etat().liste.map((x) => x.titre);
  ok(titres.length === 1 && /accordee/i.test(titres[0]),
     "banned -> active annonce la licence, pas le debannissement : "
     + titres.join(" | "));

  /* banned -> pending : la, le debannissement est la seule bonne nouvelle. */
  const d2 = dossier();
  const m = neuf(d2);
  m.observer({ licence: "banned", coins: 0, source: "serveur", demandes: [] });
  m.observer({ licence: "pending", coins: 0, source: "serveur", demandes: [] });
  const t2 = m.etat().liste.map((x) => x.titre + " / " + x.note);
  ok(t2.length === 1 && /Bannissement leve/.test(t2[0]) && /reste a accorder/.test(t2[0]),
     "banned -> pending annonce le debannissement, sans promettre de licence : "
     + t2.join(" | "));

  for (const r of [d, d2]) fs.rmSync(r, { recursive: true, force: true });
}

/* ====================================================================== */
console.log("\n=== Le titre range est celui qui a servi a comparer ===");
{
  /* Les deux etaient calcules separement — une fois pour le filet
     anti-doublon, une fois pour l'objet range. Tant qu'ils donnent le meme
     resultat, rien ne se voit ; le jour ou l'un des deux change, le filet
     compare autre chose que ce qui est stocke et cesse de filtrer. */
  const d = dossier();
  const n = neuf(d);
  const long = "t".repeat(500);
  const a = n.ajouter("systeme", long, "n".repeat(900));
  const b = n.ajouter("systeme", long, "n".repeat(900));
  ok(a === b, "deux annonces identiques et TRONQUEES restent un doublon");
  ok(n.etat().liste.length === 1,
     "le journal n'en porte qu'une : " + n.etat().liste.length);
  ok(a.titre.length === 120 && a.note.length === 300,
     "et la troncature est bien appliquee : " + a.titre.length + " / " + a.note.length);
  fs.rmSync(d, { recursive: true, force: true });
}

console.log("\n=== Un releve incomplet n'efface pas le repere ===");
{
  /* Le repere etait remplace en bloc : un releve sans `demandes` y mettait
     [], et le releve complet suivant reannoncait toutes les demandes en
     attente ; sans `licence`, il y mettait null. */
  const d = dossier();
  const n = neuf(d);
  n.observer({ licence: "pending", coins: 100, source: "serveur", demandes: ["Bob"] });
  ok(n.observer({}) === 0, "un releve vide n'annonce rien");
  ok(n.repere.licence === "pending" && n.repere.coins === 100
     && n.repere.source === "serveur" && n.repere.demandes.join() === "Bob",
     "et le repere garde chaque champ : " + JSON.stringify(n.repere));
  ok(n.observer({ licence: "pending", coins: 100, source: "serveur", demandes: ["Bob"] }) === 0,
     "Bob n'est pas reannonce apres un releve sans demandes");
  n.observer({ coins: 100, source: "serveur" });
  ok(n.observer({ licence: "active" }) === 1,
     "la transition de licence survit a un releve qui ne la portait pas");
  const relu = new Notifications(d);
  ok(relu.repere.demandes.join() === "Bob" && relu.repere.licence === "active",
     "la fusion est bien celle ecrite sur le disque");
  fs.rmSync(d, { recursive: true, force: true });
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
