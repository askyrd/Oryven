"use strict";

/* Les quatre chaines du launcher, et ce qui arrive quand une seule cede.
 *
 * ------------------------------------------------------------------------
 * Le probleme
 * ------------------------------------------------------------------------
 *
 *   main.js       ipcMain.handle("x")    ce qui existe
 *   preload.js    invoke("x")            ce qui est expose
 *   app.js +      eg.y(...)              ce qui est appele
 *   locker-bridge
 *   index.html    id="z"                 ce qui est adresse
 *
 * Rien ne relie ces quatre fichiers. Une rupture est SILENCIEUSE a
 * l'ecriture et fatale a l'execution : `$("absent")` rend null, et la
 * premiere methode appelee dessus interrompt tout le script — donc toute
 * l'interface, pas seulement l'ecran concerne.
 *
 * ------------------------------------------------------------------------
 * Ce que cet audit a trouve en s'ecrivant
 * ------------------------------------------------------------------------
 *
 * Deux annonces que le launcher poussait vers une interface qui n'ecoutait
 * pas : `mods-changed` et `servers-changed`. Le commentaire de
 * `appliquerReglageMod` promettait pourtant, noir sur blanc, qu'« un mod
 * bascule en jeu doit se voir coche dans le launcher sans qu'on ait a le
 * rouvrir, sinon les deux ecrans se contredisent ». Le cablage manquait d'un
 * cote, et les deux ecrans se contredisaient.
 *
 * Plus deux routes exposees que personne n'appelait — de la surface offerte
 * au renderer pour rien.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const main = lire("main.js");
const preload = lire("preload.js");
const app = lire("renderer/app.js");
const html = lire("renderer/index.html");
const bridge = lire("renderer/locker-bridge.js");

const jeu = (re, src) => new Set([...src.matchAll(re)].map((m) => m[1]));
const manquants = (a, b) => [...a].filter((x) => !b.has(x));

console.log("\n=== Chaque invocation du pont a son handler ===");
{
  const servis = jeu(/ipcMain\.handle\(\s*"([^"]+)"/g, main);
  const demandes = jeu(/ipcRenderer\.invoke\(\s*"([^"]+)"/g, preload);

  const orphelines = manquants(demandes, servis);
  ok(orphelines.length === 0,
     orphelines.length ? "le pont invoque sans handler : " + orphelines.join(", ")
                       : demandes.size + " invocations, toutes servies");

  /* Et l'inverse : une route que personne n'invoque est de la surface
     offerte au renderer pour rien. Le renderer est notre propre code, mais
     une surface qu'on n'utilise pas est une surface qu'on ne defend pas. */
  const inutilisees = manquants(servis, demandes);
  ok(inutilisees.length === 0,
     inutilisees.length ? "routes servies que personne n'invoque : " + inutilisees.join(", ")
                        : servis.size + " routes, toutes appelees");
}

console.log("\n=== Chaque envoi sans reponse a son ecoute ===");
{
  const ecoutesMain = jeu(/ipcMain\.on\(\s*"([^"]+)"/g, main);
  const envoyes = jeu(/ipcRenderer\.send\(\s*"([^"]+)"/g, preload);

  const orphelins = manquants(envoyes, ecoutesMain);
  ok(orphelins.length === 0,
     orphelins.length ? "le pont envoie sans ecoute : " + orphelins.join(", ")
                      : envoyes.size + " envois, tous ecoutes");
}

console.log("\n=== Ce que le launcher POUSSE, l'interface l'entend ===");
{
  /* La rupture que cet audit a trouvee. Le launcher annoncait un mod
     bascule depuis le jeu et un serveur ajoute depuis la partie ; aucun pont
     ne portait ces canaux, donc l'interface ne pouvait pas les entendre. */
  const pousses = jeu(/webContents\.send\(\s*"([^"]+)"/g, main);
  const ecoutes = new Set([
    ...jeu(/\bon\(\s*"([^"]+)"/g, preload),
    ...jeu(/ipcRenderer\.on\(\s*"([^"]+)"/g, preload),
  ]);

  const sourds = manquants(pousses, ecoutes);
  ok(sourds.length === 0,
     sourds.length ? "canaux pousses que personne n'ecoute : " + sourds.join(", ")
                   : pousses.size + " canaux, tous ecoutes");

  const muets = manquants(ecoutes, pousses);
  ok(muets.length === 0,
     muets.length ? "canaux ecoutes que rien ne pousse : " + muets.join(", ")
                  : "et aucun ecouteur ne guette un canal mort");
}

console.log("\n=== Chaque eg.X() appele est expose ===");
{
  const exposes = jeu(/^\s{2}([A-Za-z_$][\w$]*)\s*:/gm, preload);

  /* Le renderer, c'est app.js ET locker-bridge.js.
   *
   * Ce controle ne lisait qu'app.js. Il a rougi le jour ou `petModel` est
   * apparu : la fonction est appelee depuis le pont — c'est lui qui tient
   * l'apercu 3D et qui a besoin du modele — et le test l'a declaree
   * « exposee sans appelant ».
   *
   * Le diagnostic etait faux, mais le reflexe etait bon : une route exposee
   * que personne n'appelle est de la surface offerte pour rien. Ce qu'il
   * fallait corriger, c'est la definition du renderer, pas le code. Les deux
   * fichiers tournent dans la meme fenetre et atteignent le meme `window.eg`. */
  const appeles = jeu(/\beg\.([A-Za-z_$][\w$]*)/g, app + "\n" + bridge + "\n" + lire("renderer/dgfo.js"));

  const absents = manquants(appeles, exposes);
  ok(absents.length === 0,
     absents.length ? "le renderer appelle ce que le pont n'expose pas : " + absents.join(", ")
                    : appeles.size + " fonctions appelees, toutes exposees");

  const inutiles = manquants(exposes, appeles);
  ok(inutiles.length === 0,
     inutiles.length ? "exposees sans appelant : " + inutiles.join(", ")
                     : "et rien n'est expose sans appelant");
}

console.log("\n=== Chaque element adresse existe dans le balisage ===");
{
  /* La rupture la plus brutale : `$("absent")` rend null, et la premiere
     methode appelee dessus interrompt le script entier. Ce n'est pas l'ecran
     concerne qui casse, c'est toute l'interface. */
  const ids = jeu(/\bid="([^"]+)"/g, html);

  /* Les elements crees a l'execution portent leur id en JavaScript. Ils sont
     donc legitimes sans figurer dans index.html. */
  const crees = new Set([...app.matchAll(/\.id\s*=\s*"([^"]+)"/g)].map((m) => m[1]));

  const adresses = jeu(/\$\(\s*"([^"]+)"\s*\)/g, app);
  const fantomes = [...adresses].filter((i) => !ids.has(i) && !crees.has(i));
  ok(fantomes.length === 0,
     fantomes.length ? "app.js adresse des elements absents : " + fantomes.join(", ")
                     : adresses.size + " elements adresses, tous presents");

  const directs = [];
  for (const [src, nom] of [[app, "app.js"], [bridge, "locker-bridge.js"]]) {
    for (const m of src.matchAll(/getElementById\(\s*"([^"]+)"\s*\)/g)) {
      if (!ids.has(m[1]) && !crees.has(m[1])) directs.push(nom + " -> #" + m[1]);
    }
  }
  ok(directs.length === 0,
     directs.length ? "getElementById sur des absents : " + directs.join(", ")
                    : "et getElementById ne cherche rien d'absent");
}

console.log("\n=== Le pont 3D pose ce que l'interface lui demande ===");
{
  const poses = jeu(/window\.([A-Za-z_$][\w$]*)\s*=/g, bridge);

  /* Seules les fonctions du viewer nous regardent : le reste de `window.`
     dans app.js designe des API du navigateur. */
  const attendues = [...app.matchAll(/window\.(locker[A-Za-z]*|skinViewer[A-Za-z]*)/g)]
    .map((m) => m[1]);

  const absentes = [...new Set(attendues)].filter((f) => !poses.has(f));
  ok(absentes.length === 0,
     absentes.length ? "app.js appelle des fonctions du viewer inexistantes : "
                       + absentes.join(", ")
                     : new Set(attendues).size + " fonctions du viewer, toutes posees");
}


/* ====================================================================== */
console.log("\n=== Ce que cfg-set RETIENT, l'interface doit le relire ===");
{
  /* Le defaut.
   *
   * `cfg-set` ne se contente pas d'enregistrer : il FILTRE. Une adresse de
   * serveur de 260 caracteres ou plus est ecartee, la liste est tronquee a
   * cent entrees, l'etat des mods n'accepte que des booleens sous des noms
   * de moins de soixante-quatre caracteres, et au plus deux cents. Ce qui
   * est refuse l'est en silence — `continue`, pas d'erreur.
   *
   * Le handler renvoie `publicCfg()`, c'est-a-dire l'etat REEL apres
   * filtrage. Il suffisait de le lire. L'interface le jetait et
   * reaffichait sa propre liste : le joueur ajoutait un serveur, le voyait
   * apparaitre, et le retrouvait absent au lancement suivant sans un mot.
   *
   * Meme forme que « Echelle du HUD : 120 % » cote jeu, a la quarantieme
   * passe : une interface qui affirme que tout va bien.
   *
   * ----------------------------------------------------------------
   * Ce qu'on mesure
   * ----------------------------------------------------------------
   *
   * Tout appel a `eg.cfgSet` portant une cle que le main peut filtrer doit
   * etre en position d'EXPRESSION — son resultat affecte a quelque chose —
   * et non en position d'instruction.
   *
   * Les autres cles ne sont pas concernees : `lastVersion` ou `winSize`
   * sont des valeurs simples que le main garde telles quelles. Exiger le
   * recalage partout rendrait la regle penible sans rien protoger de plus,
   * et une regle penible finit contournee. */

  const FILTREES = ["servers", "mods"];

  const app = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8");
  const code = app.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");

  ok(code.length > 50000, "renderer/app.js est bien lu (" + code.length + " caracteres)");

  /* Le main filtre-t-il vraiment ces cles ? Si la reponse est non, la regle
     ci-dessous garde une porte qui n'existe plus, et il faut le savoir. */
  const principal = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
  for (const cle of FILTREES) {
    ok(new RegExp("k === \"" + cle + "\"").test(principal),
       "main.js filtre bien « " + cle + " » dans cfg-set");
  }

  const jetes = [];
  for (const cle of FILTREES) {
    /* En position d'instruction : la ligne commence par l'appel (eventuel
       `await`) et finit par « ; ». Rien ne recoit la reponse. */
    const motif = new RegExp(
      "(^|[;{}])\\s*(?:await\\s+)?eg\\.cfgSet\\(\\s*\\{\\s*" + cle + "\\b[^;]*\\)\\s*;", "gm");
    const n = (code.match(motif) || []).length;
    if (n > 0) jetes.push(cle + " (" + n + " appel(s))");
  }

  ok(jetes.length === 0,
     jetes.length === 0
       ? "les cles filtrees sont toutes relues apres enregistrement"
       : "reponse de cfg-set jetee pour : " + jetes.join(", ")
         + " — l'ecran affichera un etat que le disque ne porte pas");

  /* Et l'inverse : au moins un appel existe, sinon la regle ci-dessus ne
     garde rien du tout. */
  for (const cle of FILTREES) {
    const tous = new RegExp("eg\\.cfgSet\\(\\s*\\{\\s*" + cle + "\\b", "g");
    const n = (code.match(tous) || []).length;
    ok(n > 0, "« " + cle + " » est bien enregistre quelque part (" + n + " appel(s))");
  }
}

/* ====================================================================== */
console.log("\n=== Un canal qui sait echouer, et un appel qui l'ignore ===");
{
  /* Le defaut.
   *
   * Trente-huit canaux de main.js savent repondre « ok: false ». Quand
   * l'appelant jette la reponse, l'echec n'arrive jamais jusqu'au joueur :
   * il clique, rien ne se passe, et rien ne le dit.
   *
   * Deux trouves ici :
   *
   *   `game-kill` rend { ok: false } quand il n'y a aucun processus, et
   *   quand .kill() leve. Le journal ecrivait « Arret force demande » dans
   *   tous les cas — y compris quand le jeu continuait de tourner.
   *
   *   `versions-list` etait ATTENDU au chargement et sa reponse jetee. Le
   *   commentaire de VERSIONS promettait pourtant qu'il servait « ne
   *   serait-ce qu'a verifier que Mojang repond » : il ne verifiait rien, et
   *   hors ligne il retardait l'affichage de vingt secondes — le minuteur du
   *   handler — pour une reponse dont personne ne faisait rien.
   *
   * ----------------------------------------------------------------
   * Pourquoi une analyse de parentheses et pas une expression reguliere
   * ----------------------------------------------------------------
   *
   * La premiere version de ce balayage cherchait « debut de ligne, appel,
   * point-virgule » avec une regex. Elle rendait trois faux positifs, tous
   * de la meme forme : un appel PASSE EN ARGUMENT a un helper qui, lui, lit
   * la reponse —
   *
   *     frAgir(() => eg.friendsRemove(f.id), "Ami retire");
   *
   * La regex voyait « eg.friendsRemove( … ); » parce que son joker traversait
   * la parenthese fermante. On equilibre donc les parentheses, et on regarde
   * ce qui suit VRAIMENT la fin de l'appel. */

  /**
   * Les appels de `eg.<nom>` dont la reponse est jetee.
   *
   * Un appel est « jete » quand sa parenthese fermante est suivie d'un
   * point-virgule et que rien ne le precede sur sa ligne — ni affectation,
   * ni `return`, ni `(` d'un appel englobant. Un `.then(`, un `.catch(` ou
   * un `.finally(` qui suit comptent comme une lecture : la reponse est
   * traitee, meme sans variable.
   */
  function appelsJetes(code, nom) {
    const marque = "eg." + nom + "(";
    let jetes = 0, total = 0, i = 0;

    while ((i = code.indexOf(marque, i)) !== -1) {
      total++;
      let j = i + marque.length - 1, n = 0, fin = -1;
      for (; j < code.length; j++) {
        if (code[j] === "(") n++;
        else if (code[j] === ")") { n--; if (n === 0) { fin = j; break; } }
      }
      i += marque.length;
      if (fin < 0) continue;

      const apres = code.slice(fin + 1).match(/^\s*([;.])/);
      if (!apres || apres[1] !== ";") continue;   // chaine, ou argument

      /* Ce qui precede l'appel sur sa ligne. Un `await` seul ne compte pas
         comme une lecture : attendre n'est pas lire. */
      const debutLigne = code.lastIndexOf("\n", i) + 1;
      const avant = code.slice(debutLigne, code.indexOf(marque, debutLigne))
        .replace(/\bawait\b/, "").trim();
      if (avant === "") jetes++;
    }
    return { jetes, total };
  }

  const principal = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
  const preload = fs.readFileSync(path.join(ROOT, "preload.js"), "utf8");
  const app = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");

  /* Le corps d'un handler, par equilibrage lui aussi. */
  function corpsHandler(src, depuis) {
    const debut = src.indexOf("{", depuis);
    if (debut < 0) return "";
    let n = 0;
    for (let j = debut; j < src.length; j++) {
      if (src[j] === "{") n++;
      else if (src[j] === "}") { n--; if (n === 0) return src.slice(debut, j); }
    }
    return "";
  }

  const faillibles = [];
  for (const m of principal.matchAll(/ipcMain\.handle\(\s*["']([\w-]+)["']/g)) {
    if (/ok:\s*false/.test(corpsHandler(principal, m.index + m[0].length))) {
      faillibles.push(m[1]);
    }
  }

  /* Un balayage qui ne trouve aucun canal faillible passerait tout. */
  ok(faillibles.length > 20,
     faillibles.length + " canaux peuvent repondre ok:false");

  const expose = {};
  for (const m of preload.matchAll(
      /(\w+)\s*:\s*\([^)]*\)\s*=>\s*ipcRenderer\.invoke\(\s*["']([\w-]+)["']/g)) {
    expose[m[2]] = m[1];
  }

  const ignores = [];
  let surveilles = 0;

  for (const canal of faillibles.sort()) {
    const nom = expose[canal];
    if (!nom) continue;
    const { jetes, total } = appelsJetes(app, nom);
    if (total === 0) continue;
    surveilles++;
    if (jetes > 0) ignores.push(canal + " (" + jetes + "/" + total + ")");
  }

  ok(surveilles > 10,
     surveilles + " canal(aux) faillible(s) effectivement appele(s) par l'interface");

  ok(ignores.length === 0,
     ignores.length === 0
       ? "aucun echec de canal n'est ignore par l'interface"
       : ignores.length + " canal(aux) dont l'interface jette l'echec — le joueur "
         + "cliquera sans rien voir : " + ignores.join(", "));
}
console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
