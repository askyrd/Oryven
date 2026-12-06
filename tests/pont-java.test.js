"use strict";

/* Ce que le Java lit sur une reponse HTTP, contre ce que la route rend.
 *
 * ------------------------------------------------------------------------
 * Le troisieme pont
 * ------------------------------------------------------------------------
 *
 * tests/champs-fantomes.test.js pose cette question dans un meme fichier.
 * tests/formes-ipc.test.js la pose de part et d'autre du pont Electron.
 * Ici, le pont CHANGE DE LANGUE : des mods Java appellent des routes
 * ecrites en JavaScript — l'API locale du launcher (api/server.js) et le
 * relais Cloudflare (tests/helpers/relais-reference.mjs).
 *
 * C'est l'endroit ou ce defaut vit le plus longtemps. Dans un meme fichier,
 * on finit par voir les deux lignes ensemble. De part et d'autre d'un pont,
 * jamais. Et quand les deux cotes ne sont meme plus dans le meme langage,
 * aucun outil du monde ne regarde les deux a la fois.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier a trouve en naissant
 * ------------------------------------------------------------------------
 *
 * Trois defauts, tous dans mods-source-1.21/EverGreenPresence.java, tous
 * muets, et tous absents de l'arbre 1.8.9 qui fait la meme chose
 * correctement depuis le debut :
 *
 *   - il lisait `cos` sur la reponse de /v1/check, qui s'appelle
 *     `cosmetics`. `cos` est le nom du champ qu'on ENVOIE. Resultat : aucun
 *     cosmetique d'un autre joueur ne s'affichait jamais en 1.21, et le
 *     commentaire juste au-dessus affirmait le contraire ;
 *
 *   - il n'envoyait pas l'en-tete `X-EverGreen-Presence`, que le relais
 *     EXIGE pour s'annoncer. Chaque annonce repondait 401 : un joueur en
 *     1.21 n'etait present pour personne ;
 *
 *   - il n'envoyait pas le champ `cos` : meme avec le jeton, ce qu'il
 *     portait n'aurait jamais ete redistribue.
 *
 * Et par-dessus : le code de reponse etait JETE. Un 401 comptait comme un
 * succes, le mode degrade ne s'armait jamais, rien n'entrait dans le
 * journal. Une chaine cassee d'un bout a l'autre se presentait en bonne
 * sante.
 *
 * ------------------------------------------------------------------------
 * Pourquoi la 1.8.9 ne pouvait pas avoir ce defaut-la
 * ------------------------------------------------------------------------
 *
 * Les deux arbres n'emploient pas le meme client HTTP, et cela decide de la
 * discretion de la panne :
 *
 *   1.8.9 — HttpURLConnection. `getInputStream()` LEVE sur un 4xx. Un refus
 *           se fait donc entendre, meme si personne ne lit le code.
 *   1.21  — java.net.http. `send(..., discarding())` rend normalement sur un
 *           401. Le refus est un objet qu'il faut penser a regarder.
 *
 * Le second est plus moderne et plus silencieux. D'ou la quatrieme section.
 *
 * ------------------------------------------------------------------------
 * Comment les deux cotes sont lus
 * ------------------------------------------------------------------------
 *
 * Toutes les lectures passent par `sansCommentaires()` du depot : il faut
 * les CHAINES (chemins de route, noms de cle, noms d'en-tete) et pas la
 * prose. Un commentaire qui decrit un en-tete ne doit pas valoir l'en-tete.
 *
 * Ce lexeur est ecrit pour JavaScript et sert ici sur du Java. Ce n'est pas
 * une approximation admise sans preuve : les quatre extractions de ce
 * fichier ont ete comparees, sur les 215 fichiers Java des deux arbres, a
 * celles d'un retrait de commentaires ecrit pour Java — 860 comparaisons,
 * ZERO ecart. Java n'a pas de litteral d'expression reguliere, qui est la
 * seule heuristique de ce lexeur. Tenir un second lexeur aurait cree une
 * deuxieme verite, qui aurait derive (voir l'en-tete de
 * helpers/formes-de-retour.js).
 */

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const { sansCommentaires } = require("./helpers/code-seul");
const { bloc, parens, cles } = require("./helpers/formes-de-retour");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const lire = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const code = (f) => sansCommentaires(lire(f));

/* ====================================================================== */
/* Cote JavaScript : ce que chaque route rend, et ce qu'elle exige        */
/* ====================================================================== */

/** Cles de premier niveau de tous les `json(...)` d'un texte. */
function clesDesJson(txt) {
  const out = new Set();
  let n = 0;
  for (const m of txt.matchAll(/\bjson\(/g)) {
    const args = parens(txt, m.index + m[0].length - 1);
    if (args === null) continue;
    const i = args.indexOf("{");
    if (i < 0) continue;
    const lit = bloc(args, i);
    if (!lit) continue;
    for (const k of cles(lit).champs) out.add(k);
    n++;
  }
  return { champs: out, nombre: n };
}

const rend = new Map();     // route -> Set(cles rendues)
const exigeEntete = new Map(); // route -> en-tete obligatoire
const ajouter = (route, champs) => {
  const s = rend.get(route) || new Set();
  for (const k of champs) s.add(k);
  rend.set(route, s);
};

/* --- le relais : table ROUTES -> gestionnaire nomme --- */
const worker = code("tests/helpers/relais-reference.mjs");
const tableWorker = bloc(worker, worker.indexOf("{", worker.indexOf("const ROUTES = {")));
let routesWorker = 0, gestionnairesVus = 0;
for (const m of (tableWorker || "").matchAll(/"(\/[^"]+)":\s*\{([^}]*)\}/g)) {
  routesWorker++;
  for (const x of m[2].matchAll(/\b(?:GET|POST|DELETE|PUT|PATCH):\s*([A-Za-z_$][\w$]*)/g)) {
    const i = worker.search(new RegExp("\\basync function " + x[1] + "\\s*\\("));
    if (i < 0) continue;
    const corps = bloc(worker, worker.indexOf("{", i));
    if (!corps) continue;
    gestionnairesVus++;
    ajouter(m[1], clesDesJson(corps).champs);
    /* L'identite de presence est verifiee DANS le gestionnaire, pas dans la
       table : une route qui l'appelle repond 401 sans l'en-tete. */
    if (/identitePresence\s*\(/.test(corps)) {
      exigeEntete.set(m[1], "X-EverGreen-Presence");
    }
  }
}

/* --- l'API locale : un seul gestionnaire, des branches par pathname ---
 *
 * Les marques sont regroupees jusqu'a ce que le texte porte une reponse :
 * trois routes peuvent partager une branche (`A || B || C`), et decouper
 * entre deux marques donnerait alors une tranche vide — dont l'absence de
 * cle se lirait comme « cette route ne rend rien ». */
const srv = code("api/server.js");
const marques = [...srv.matchAll(/url\.pathname\s*===\s*"(\/[^"]+)"/g)];
let groupes = 0;
{
  let i = 0;
  while (i < marques.length) {
    let j = i, txt = "";
    while (j < marques.length) {
      const fin = j + 1 < marques.length ? marques[j + 1].index : srv.length;
      txt += srv.slice(marques[j].index, fin);
      if (/\bjson\(/.test(txt)) break;
      j++;
    }
    const r = clesDesJson(txt);
    const besoinJeton = /jetonValide\s*\(/.test(txt);
    for (let k = i; k <= Math.min(j, marques.length - 1); k++) {
      ajouter(marques[k][1], r.champs);
      if (besoinJeton) exigeEntete.set(marques[k][1], "X-EverGreen-Local");
    }
    groupes++;
    i = j + 1;
  }
}

/* ====================================================================== */
/* Cote Java : qui appelle quoi, avec quel en-tete, en lisant quelles cles */
/* ====================================================================== */

/**
 * Les clients HTTP des deux arbres.
 *
 * Un fichier Java est retenu s'il cite une route /v1 et ne lit AUCUN
 * fichier. L'exclusion vise ModManager.java, qui lit config.json : ses
 * `root.has(...)` portent sur la configuration, pas sur une reponse, et les
 * melanger ferait croire a des fantomes partout. Le decompte ci-dessous
 * verifie que cette regle n'a pas tout exclu.
 */
function clientsHttp(arbre) {
  return execSync("git ls-files " + arbre, { cwd: ROOT, encoding: "utf8" })
    .split("\n").map((s) => s.trim()).filter((f) => /\.java$/.test(f))
    .filter((f) => {
      const b = lire(f);
      return /\/v1\//.test(b)
          && !/Files\.readString|Files\.readAllBytes|configPath\(\)/.test(b);
    });
}

const ARBRES = ["mods-source", "mods-source-1.21"];
const fiches = [];
for (const arbre of ARBRES) {
  for (const f of clientsHttp(arbre)) {
    const src = code(f);
    const routes = [...new Set([...src.matchAll(/"(\/v1\/[A-Za-z0-9/_-]*)"/g)].map((m) => m[1]))];
    if (!routes.length) continue;

    const entetes = new Set([...src.matchAll(/"(X-EverGreen-[A-Za-z]+)"/g)].map((m) => m[1]));

    /* Les variables qui portent la RACINE d'une reponse analysee. On ne
       compte que les lectures faites sur elles : `p.get("name")` sur un
       element d'un tableau porte sur une forme imbriquee, que ce fichier ne
       pretend pas connaitre. */
    const racines = [...new Set([...src.matchAll(
      /JsonObject\s+([A-Za-z_$][\w$]*)\s*=\s*(?:new\s+JsonParser\(\)\s*\.parse|JsonParser\s*\.parseString)/g)]
      .map((m) => m[1]))];
    const lues = [];
    for (const v of racines) {
      for (const m of src.matchAll(new RegExp(
          "\\b" + v + "\\.(?:has|get|getAsJsonObject|getAsJsonArray)\\(\"([A-Za-z_][\\w]*)\"\\)", "g"))) {
        if (!lues.includes(m[1])) lues.push(m[1]);
      }
    }

    fiches.push({ arbre, f, nom: path.basename(f), routes, entetes, racines, lues, src });
  }
}

/* ====================================================================== */
console.log("\n=== Les deux cotes du pont sont lus ===");
{
  ok(routesWorker >= 18, routesWorker + " routes dans la table du relais, "
     + gestionnairesVus + " gestionnaires retrouves par leur nom");
  ok(marques.length >= 20, marques.length + " branches de route dans api/server.js, "
     + "en " + groupes + " groupes");

  const connues = [...rend].filter(([, s]) => s.size).length;
  ok(connues >= 30, connues + " routes dont on connait les cles rendues, sur "
     + rend.size + " vues");

  ok(fiches.length >= 8, fiches.length + " clients HTTP Java (" + ARBRES.map((a) =>
     fiches.filter((x) => x.arbre === a).length + " en " + a).join(", ") + ")");

  const citees = new Set(fiches.flatMap((x) => x.routes));
  ok(citees.size >= 12, citees.size + " routes /v1 citees par du Java");

  /* Le filet qui rend l'absence signifiante : une route citee dont on ne
     connait aucune cle ne peut rien contredire, et son silence se lirait
     comme un accord. */
  const muettes = [...citees].filter((r) => !(rend.get(r) || new Set()).size);
  ok(muettes.length === 0,
     muettes.length === 0
       ? "et chacune a des cles connues cote JavaScript"
       : "routes citees sans forme connue : " + muettes.join(" ")
         + " — le releve ne vaut plus rien pour elles");

  const totalLues = fiches.reduce((n, x) => n + x.lues.length, 0);
  ok(totalLues >= 14, totalLues + " lectures de cle sur la racine d'une reponse");
}

/* ====================================================================== */
console.log("\n=== Toute route authentifiee est appelee avec son en-tete ===");
{
  ok(exigeEntete.size >= 14, exigeEntete.size + " routes exigent un en-tete "
     + "(" + [...new Set(exigeEntete.values())].sort().join(", ") + ")");
  ok(exigeEntete.get("/v1/presence") === "X-EverGreen-Presence",
     "/v1/presence exige le jeton de presence cote relais");

  const manques = [];
  for (const x of fiches) {
    for (const r of x.routes) {
      const h = exigeEntete.get(r);
      if (h && !x.entetes.has(h)) manques.push(x.f + " appelle " + r + " sans " + h);
    }
  }
  ok(manques.length === 0,
     manques.length === 0
       ? "les " + fiches.length + " clients posent l'en-tete que leurs routes exigent"
       : manques.join(" | "));
}

/* ====================================================================== */
console.log("\n=== Aucune cle lue n'est absente de ce que la route rend ===");
{
  const fantomes = [];
  let examinees = 0, ecartees = 0;
  for (const x of fiches) {
    const connues = new Set();
    for (const r of x.routes) for (const k of (rend.get(r) || [])) connues.add(k);
    /* Aucune forme connue : on se TAIT au lieu de declarer tout fantome.
       Sans cela, un cote JavaScript devenu illisible produisait vingt-trois
       fausses accusations — et un garde qui crie a tort est supprime au bout
       de trois semaines. La section precedente, elle, echoue : c'est a elle
       de dire que le releve ne vaut plus rien. */
    if (!connues.size) { ecartees += x.lues.length; continue; }
    examinees += x.lues.length;
    for (const k of x.lues) {
      if (!connues.has(k)) {
        fantomes.push(x.f + " lit « " + k + " », qu'aucune de ses routes ne rend ("
          + x.routes.join(" ") + ")");
      }
    }
  }
  ok(fantomes.length === 0,
     fantomes.length === 0
       ? "les " + examinees + " lectures portent toutes sur une cle rendue"
         + (ecartees ? " (" + ecartees + " ecartees faute de forme sure)" : "")
       : fantomes.join(" | "));
}

/* ====================================================================== */
console.log("\n=== Aucun code de reponse n'est jete ===");
{
  /* Le defaut, en une ligne : `http.send(req, discarding());` sans rien a
     gauche. La reponse est construite, le statut est dedans, et personne ne
     le regarde. Avec HttpURLConnection (arbre 1.8.9) un 4xx leve de
     lui-meme ; avec java.net.http, non. */
  let appels = 0;
  const jetes = [];
  for (const x of fiches) {
    for (const m of x.src.matchAll(/\bsend\s*\(/g)) {
      appels++;
      const avant = x.src.slice(Math.max(0, m.index - 160), m.index);
      const garde = /=\s*(?:[A-Za-z_$][\w$]*\s*\.\s*)?$/.test(avant)
                 || /\breturn\s*(?:[A-Za-z_$][\w$]*\s*\.\s*)?$/.test(avant);
      if (!garde) {
        jetes.push(x.f + ":~" + x.src.slice(0, m.index).split("\n").length);
      }
    }
  }
  ok(appels >= 6, appels + " appels send( examines dans les clients java.net.http");
  ok(jetes.length === 0,
     jetes.length === 0
       ? "aucun n'abandonne sa reponse"
       : "reponse jetee : " + jetes.join(" ") + " — un 401 y passerait pour un succes");

  /* Et l'autre arbre : HttpURLConnection leve sur un 4xx, mais seulement si
     l'on va jusqu'a lire le flux. Chaque fichier qui ouvre une connexion
     doit donc consulter le code lui-meme. */
  const sansCode = fiches
    .filter((x) => /openConnection\s*\(/.test(x.src))
    .filter((x) => !/getResponseCode\s*\(/.test(x.src))
    .map((x) => x.f);
  ok(sansCode.length === 0,
     sansCode.length === 0
       ? "et les clients HttpURLConnection consultent tous getResponseCode()"
       : "sans getResponseCode() : " + sansCode.join(" "));
}

/* ====================================================================== */
console.log("\n=== Les trois defauts d'origine, nommes ===");
{
  /* Le releve ci-dessus les reverrait s'ils revenaient a l'identique. Il ne
     verrait pas une ligne SUPPRIMEE : plus d'envoi, plus de lecture, plus de
     fantome — et le silence d'origine, sans sa trace. */
  const p = code("mods-source-1.21/src/main/java/fr/evergreen/mods/EverGreenPresence.java");

  ok(/root\.has\("cosmetics"\)/.test(p) && !/root\.has\("cos"\)/.test(p),
     "1.21 lit « cosmetics » sur la reponse, pas « cos » qui est le nom de l'aller");

  ok(/"X-EverGreen-Presence"/.test(p) && /ModManager\.presenceToken\(\)/.test(p),
     "1.21 pose le jeton de presence, pris sur ModManager");

  ok(/\\"cos\\":/.test(p) && /CosmeticState\.equippedIds\(\)/.test(p),
     "1.21 annonce « cos » depuis ce que le joueur porte reellement");

  const mm = code("mods-source-1.21/src/main/java/fr/evergreen/mods/ModManager.java");
  ok(/root\.has\("presenceToken"\)/.test(mm) && /public static String presenceToken\(\)/.test(mm),
     "et ModManager 1.21 lit ce jeton dans config.json, ce qu'il ne faisait pas");

  /* Les deux arbres annoncent la meme chose : c'est l'ecart entre eux qui a
     laisse passer tout cela pendant des mois. */
  const a = code("mods-source/src/main/java/fr/evergreen/mods/EverGreenPresence.java");
  for (const champ of ["uuid", "name", "version", "server", "cos"]) {
    const re = new RegExp('\\\\"' + champ + '\\\\":');
    ok(re.test(a) && re.test(p), "les deux arbres annoncent « " + champ + " »");
  }
}

console.log(fails === 0 ? "\npont-java : tout est vert."
                        : "\n" + fails + " echec(s)");
process.exit(fails ? 1 : 0);
