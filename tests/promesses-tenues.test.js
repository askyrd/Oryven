"use strict";

/* Toute promesse finit par repondre.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ce fichier ferme
 * ------------------------------------------------------------------------
 *
 * Une promesse qui ne se resout ni ne se rejette ne produit ni erreur, ni
 * message, ni trace : elle reste simplement en suspens. L'interface, elle,
 * attend. Le joueur voit un chargement perpetuel et n'a rien a signaler
 * d'autre que « ca ne marche pas ».
 *
 * Le depot connait ce defaut et le dit noir sur blanc. Le commentaire de
 * `versions-list`, dans main.js, le decrit mot pour mot : « Sans minuteur,
 * une connexion acceptee puis laissee sans reponse ne declenche ni "end" ni
 * "error" : la promesse ne se resout jamais et l'appel IPC reste en attente
 * indefiniment cote interface, qui affiche un chargement perpetuel sans le
 * moindre message. »
 *
 * Et pourtant, un balayage de tous les `new Promise` du depot en a trouve
 * deux sans filet :
 *
 *   - le ping d'un serveur desarmait son minuteur AVANT de mettre en forme
 *     la reponse. Une `description` d'une forme inattendue, et la carte du
 *     serveur tournait sans fin ;
 *   - `getJson`, dans launcher.js, n'avait AUCUN minuteur — et il est attendu
 *     par le lancement. Un portail captif qui prend la connexion sans
 *     repondre laissait le launcher sur « Lancement... » pour toujours.
 *
 * ------------------------------------------------------------------------
 * Pourquoi un garde transversal plutot que deux assertions
 * ------------------------------------------------------------------------
 *
 * Les deux defauts sont corriges et chacun a sa garde propre, dans
 * `server-address` et ici. Mais c'est le TROISIEME site, celui que personne
 * n'a encore ecrit, qui compte : une promesse se cree en une ligne, et rien
 * ne rappelle au moment de l'ecrire qu'il lui faut une sortie garantie.
 *
 * Ce fichier enumere donc tous les `new Promise` du code livre et exige de
 * chacun soit un minuteur, soit une raison nommee de s'en passer. La liste
 * des exemptions est volontairement explicite : y ajouter une ligne demande
 * d'ecrire pourquoi, ce qui est tout l'objet.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { sansCommentaires } = require("./helpers/code-seul");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* Les assertions asynchrones s'inscrivent ICI.
 *
 * Deux blocs en portent, et le bilan s'imprimait dans le `then` du dernier :
 * rien ne garantissait que l'autre ait fini. L'ordre des micro-taches le
 * voulait bien aujourd'hui — mais un echec arrive apres le bilan ne serait
 * compte nulle part, et un test dont l'echec peut passer inapercu est
 * exactement le defaut que ce fichier traque ailleurs. */
const enAttente = [];

/* Le code livre, et lui seul : les scripts de tools/ tournent a la main,
   devant quelqu'un qui voit qu'ils ne rendent pas la main. */
function fichiersLivres() {
  const out = [];
  for (const d of ["core", "api", "renderer"]) {
    for (const f of fs.readdirSync(path.join(ROOT, d))) {
      if (f.endsWith(".js")) out.push(d + "/" + f);
    }
  }
  return out.concat(["main.js", "auth.js", "launcher.js", "preload.js"]);
}

/**
 * Les promesses dont la sortie est garantie par autre chose qu'un minuteur.
 *
 * Chaque entree porte sa raison. Ce n'est pas de la decoration : c'est la
 * seule chose qui distingue une exemption d'un oubli, et c'est ce qu'il
 * faudra ecrire pour en ajouter une.
 */
const DISPENSES = [
  {
    ou: "core/LocalApi.js",
    quoi: "server.listen",
    pourquoi: "une liaison TCP locale repond toujours : `listen` rappelle en "
            + "cas de succes, `error` en cas de port occupe. Les deux "
            + "resolvent.",
  },
  {
    ou: "launcher.js",
    quoi: "createReadStream",
    pourquoi: "un flux de fichier local emet `end` ou `error`, jamais ni l'un "
            + "ni l'autre.",
  },
  {
    ou: "launcher.js",
    quoi: "execFile",
    pourquoi: "`execFile` porte son propre `timeout` dans ses options, et "
            + "rappelle avec une erreur quand il expire.",
  },
  {
    ou: "api/server.js",
    quoi: 'req.on\("close"',
    pourquoi: "une requete HTTP entrante repond toujours par l'un des trois : "
            + "`end` quand le corps arrive, `error` sur une panne, `close` "
            + "quand la socket s'en va — et `close` arrive dans TOUS les cas. "
            + "Un minuteur ici couperait un envoi lent et legitime.",
  },
  {
    ou: "api/server.js",
    quoi: "createServer",
    pourquoi: "meme raison que LocalApi : une liaison locale, ecoutee ou "
            + "refusee.",
  },
  {
    ou: "renderer/app.js",
    quoi: "askEnCours = resoudre",
    pourquoi: "une modale attend un humain, et un humain n'a pas d'echeance. "
            + "Ses quatre sorties — Valider, Annuler, le voile, Echap — "
            + "passent toutes par `askFermer`, qui resout toujours. Le bloc "
            + "« Les quatre sorties d'une modale » le verifie.",
  },
  {
    ou: "renderer/app.js",
    quoi: "askEnCours = (v) => resoudre",
    pourquoi: "meme modale, variante confirmation : `askFermer` resout, et "
            + "`null` devient `false`.",
  },
  {
    ou: "renderer/app.js",
    quoi: "engEnCours = (v) => resoudre",
    pourquoi: "boite de choix de la duree d'engagement : elle attend un "
            + "humain, sans echeance. Ses quatre sorties — Valider, Annuler, "
            + "le voile, Echap — passent toutes par `engFermer`, qui resout "
            + "toujours (mois choisi, ou null si l'on renonce).",
  },
  {
    ou: "renderer/locker-bridge.js",
    quoi: "TextureLoader",
    pourquoi: "three.js rappelle `onLoad` ou `onError`. Une image qui ne "
            + "repond jamais laisserait l'apercu de la boutique vide — c'est "
            + "un apercu, pas un lancement, et le minuteur du navigateur sur "
            + "la requete finit par declencher `onError`.",
  },
];

/**
 * Le corps d'une promesse : l'appel `new Promise( … )` tout entier.
 *
 * Par equilibrage de PARENTHESES, et non d'accolades. Ma premiere version
 * cherchait la premiere accolade apres `new Promise(` — ce qui marche pour
 * `(resolve) => { … }` et pas du tout pour `(r) => setTimeout(r, ms)`, qui
 * n'en a aucune : elle attrapait alors l'accolade de la fonction SUIVANTE et
 * rendait vingt-six lignes etrangeres. Le garde a signale `sleep`, qui est
 * pourtant un minuteur a lui tout seul, et c'est ainsi que l'erreur s'est
 * vue. Un garde mal calibre se fait desarmer.
 *
 * Le comptage se fait sur le code sans commentaires : ce depot cite du code
 * dans ses commentaires — `req.destroy()`, `{ ok: true }` — et chaque
 * parenthese citee decalerait le compte.
 */
function corpsDePromesse(code, depart) {
  let i = code.indexOf("(", depart);
  if (i < 0) return "";
  const debut = i;
  let prof = 0;
  for (; i < code.length; i++) {
    if (code[i] === "(") prof++;
    else if (code[i] === ")") { prof--; if (prof === 0) return code.slice(debut, i + 1); }
  }
  return code.slice(debut);
}

/**
 * De quoi nommer le site : la derniere declaration nommee avant lui.
 *
 * Approximatif par nature, et ce n'est pas grave — ce nom ne sert qu'a dire
 * OU regarder quand le garde rougit. Sa premiere version annoncait `getJson`
 * pour un site de `auth.js` qui s'appelle `request` : elle attrapait
 * n'importe quel appel de fonction, pas une declaration.
 */
function nomDuSite(code, depart) {
  const avant = code.slice(Math.max(0, depart - 1200), depart);
  const noms = [...avant.matchAll(
    /function\s+([A-Za-z_$][\w$]*)|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=|handle\(\s*["']([^"']+)["']|^\s{0,4}(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/gm)];
  const d = noms[noms.length - 1];
  return d ? (d[1] || d[2] || d[3] || d[4]) : "?";
}

console.log("\n=== Chaque promesse a un filet, ou une raison nommee ===");
{
  let sites = 0;
  let avecMinuteur = 0;
  const nus = [];

  for (const f of fichiersLivres()) {
    const code = sansCommentaires(fs.readFileSync(path.join(ROOT, f), "utf8"));
    let i = 0;
    for (;;) {
      i = code.indexOf("new Promise(", i);
      if (i < 0) break;
      const corps = corpsDePromesse(code, i);
      i += 12;

      /* Une promesse d'attente pure — `new Promise((r) => setTimeout(r, n))` —
         EST son propre minuteur. */
      sites++;

      const minuteur = /setTimeout\s*\(|timeout\s*:/.test(corps);
      if (minuteur) { avecMinuteur++; continue; }

      const dispense = DISPENSES.find((d) => d.ou === f
        && new RegExp(d.quoi.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).test(corps));
      if (dispense) continue;

      nus.push(f + " — " + nomDuSite(code, i - 12)
               + " (" + corps.split("\n").length + " lignes)");
    }
  }

  ok(sites >= 15, sites + " promesses enumerees dans le code livre");
  ok(avecMinuteur >= 8, avecMinuteur + " portent un minuteur");

  ok(nus.length === 0,
     nus.length === 0
       ? "aucune promesse sans filet ni raison"
       : nus.length + " promesse(s) SANS filet ni raison nommee :\n         "
         + nus.join("\n         ")
         + "\n         Ajoutez un minuteur, ou une entree dans DISPENSES "
         + "avec sa raison.");

  /* Les dispenses doivent CORRESPONDRE a quelque chose. Une entree qui ne
     vise plus rien est un commentaire qui survit a son code, et elle
     dispenserait silencieusement un site qui n'existe plus — tandis que le
     vrai site, deplace, repasserait inapercu. */
  for (const d of DISPENSES) {
    const code = sansCommentaires(fs.readFileSync(path.join(ROOT, d.ou), "utf8"));
    ok(code.includes(d.quoi),
       "la dispense « " + d.ou + " / " + d.quoi + " » vise encore du code");
    ok(d.pourquoi.length > 40,
       "  et elle porte une raison ecrite (" + d.pourquoi.length + " signes)");
  }
}

console.log("\n=== Les quatre sorties d'une modale ===");
{
  /* La dispense accordee aux deux modales repose sur un invariant, et un
     invariant qu'on affirme sans le verifier n'est qu'un espoir : TOUTE
     fermeture passe par `askFermer`, et `askFermer` resout toujours. Si une
     cinquieme facon de fermer apparaissait sans passer par la — un bouton de
     plus, un `hidden = true` pose ailleurs — la promesse resterait en
     suspens et l'ecran paraitrait simplement ne plus repondre. */
  const app = sansCommentaires(
    fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8"));

  const ferme = app.slice(app.indexOf("function askFermer"));
  const corpsFerme = ferme.slice(0, ferme.indexOf("\n}") + 2);
  ok(/resoudre\(valeur\)/.test(corpsFerme),
     "askFermer resout la promesse en attente");
  ok(/askEnCours = null/.test(corpsFerme),
     "et oublie le resolveur, pour qu'un second appel ne rejoue rien");

  /* Les quatre sorties, chacune par son evenement. */
  for (const [quoi, motif] of [
    ["le bouton Valider", /\$\("askOui"\)\.addEventListener\("click", \(\) => \{\s*askFermer\(/],
    ["le bouton Annuler", /\$\("askNon"\)\.addEventListener\("click", \(\) => askFermer\(null\)\)/],
    ["le clic sur le voile", /e\.target === \$\("askModal"\)\) askFermer\(null\)/],
    ["la touche Echap", /"Escape" && askEnCours\) askFermer\(null\)/],
  ]) {
    ok(motif.test(app), quoi + " passe par askFermer");
  }

  /* Et le resolveur n'est pose QUE par les deux demandes : une troisieme
     affectation serait une modale qui ne se referme pas par le meme chemin. */
  const poses = (app.match(/askEnCours = (?!null)/g) || []).length;
  ok(poses === 2,
     "deux demandes posent le resolveur, pas plus (" + poses + ")");
}

console.log("\n=== Une requete interrompue libere son gestionnaire ===");
{
  /* `end` n'arrive pas si le client se tait apres ses en-tetes, et detruire
     la socket n'emet pas forcement `error`. `close`, lui, arrive toujours. */
  const code = sansCommentaires(
    fs.readFileSync(path.join(ROOT, "api/server.js"), "utf8"));
  const corps = corpsDePromesse(code, code.indexOf("new Promise(",
                                code.indexOf("function readBody")));

  ok(/req\.on\("close"/.test(corps),
     "readBody ecoute la fermeture de la requete");
  ok(/req\.on\("end"/.test(corps) && /req\.on\("error"/.test(corps),
     "sans perdre les deux autres sorties");

  /* Eprouve pour de vrai : une fausse requete qui se tait. */
  const { EventEmitter } = require("events");
  const faux = new EventEmitter();
  faux.resume = () => {};

  const S = require(ROOT + "/api/server.js");
  ok(typeof S.readBody === "function",
     "readBody est exportee, donc eprouvable");

  const p = S.readBody(faux).then(
    () => "tenue",
    (e) => "rejetee : " + e.message);
  faux.emit("close");
  enAttente.push(p.then((issue) => {
    ok(issue === "rejetee : requete interrompue",
       "une requete qui se tait puis se ferme rend la main : " + issue);
  }));
}

console.log("\n=== getJson ne peut plus rester en suspens ===");
{
  /* Le site qui n'avait aucun minuteur, et qui est attendu par le lancement.
   *
   * Verifie sur le code et non sur une requete lente : eprouver le vrai
   * comportement demanderait un hote qui goutte, donc un hote local, donc une
   * liste blanche contournable — on affaiblirait la garde de launcher.js pour
   * tester celle-ci. */
  const code = sansCommentaires(fs.readFileSync(path.join(ROOT, "launcher.js"), "utf8"));
  const corps = corpsDePromesse(code, code.indexOf("new Promise(",
                                code.indexOf("function getJson")));

  ok(/req\.setTimeout\(JSON_DELAI_MS/.test(corps),
     "le delai d'inactivite est pose");
  ok(/echeance = setTimeout\(/.test(corps),
     "et une echeance globale, qui ne se rearme pas a chaque octet");
  ok(/clearTimeout\(echeance\)/.test(corps),
     "annulee par la sortie unique");

  const sorties = (corps.match(/\bresolve\(|\breject\(/g) || []).length;
  ok(sorties === 2,
     "resolve et reject ne sont appeles qu'au travers des deux sorties ("
     + sorties + ")");

  ok(/d\.length > JSON_MAX/.test(corps),
     "le corps est borne PENDANT la reception, comme ailleurs dans le depot");
}

console.log("\n=== Le refus d'hote est une rejection, pas une exception ===");
{
  /* La fonction annonce une promesse. Elle appelait `assertHost` avant de la
     creer, donc pouvait lever a la place : un appelant en `.then().catch()`
     recevrait une exception que son `catch` ne verrait pas. */
  const L = require(ROOT + "/launcher.js");

  ok(typeof L.getJson === "function", "getJson est exportee, donc eprouvable");

  const essais = [
    ["un hote hors liste", "https://exemple.invalide/x.json", /Domaine non autorise/],
    ["du http", "http://launchermeta.mojang.com/x.json", /non securisee/],
    ["une adresse illisible", "pas une adresse", /./],
  ];

  enAttente.push(Promise.all(essais.map(([quoi, url, motif]) => {
    let synchrone = null;
    let p;
    try { p = L.getJson(url); } catch (e) { synchrone = e; }

    ok(synchrone === null,
       quoi + " : aucune exception synchrone"
       + (synchrone ? " — " + synchrone.message : ""));
    if (!p) return Promise.resolve();

    return p.then(
      () => ok(false, "  " + quoi + " aurait du etre refuse"),
      (e) => ok(motif.test(e.message), "  rejete : " + e.message));
  })));
}

/* Le bilan n'est imprime qu'une fois TOUTES les attentes tenues. */
Promise.all(enAttente).then(() => {
  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
});
