/* Pseudo hors-ligne.

   Avant : le launcher se connectait tout seul au demarrage sous « Joueur »,
   creait le compte, et plus rien ne permettait d'en changer. Le mode
   hors-ligne existait mais imposait un pseudo unique a tout le monde —
   inutilisable pour jouer sur une survie avec son propre pseudo.

   Ces tests executent le vrai code : la validation et le calcul d'UUID sont
   extraits de main.js par lecture du fichier, pas reecrits ici. Une copie
   qui derive de l'original testerait la copie. */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");
let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const mainSrc = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
const appSrc  = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8");
const htmlSrc = fs.readFileSync(path.join(ROOT, "renderer/index.html"), "utf8");
const preSrc  = fs.readFileSync(path.join(ROOT, "preload.js"), "utf8");

/* --- Extraction du vrai code depuis main.js ------------------------------ */

function extraire(nom) {
  const i = mainSrc.indexOf("function " + nom);
  if (i < 0) throw new Error("fonction introuvable dans main.js : " + nom);
  // Compte les accolades pour delimiter le corps.
  let prof = 0, debut = -1, j = i;
  for (; j < mainSrc.length; j++) {
    if (mainSrc[j] === "{") { if (prof === 0) debut = j; prof++; }
    else if (mainSrc[j] === "}") { prof--; if (prof === 0) { j++; break; } }
  }
  if (debut < 0) throw new Error("corps introuvable : " + nom);
  return mainSrc.slice(i, j);
}

const sandbox = { crypto };
new Function("crypto", extraire("pseudoInvalide") + "\nreturn pseudoInvalide;")
  .call(null, crypto);

const pseudoInvalide = new Function(
  "crypto",
  "const PSEUDO_RE = /^[A-Za-z0-9_]{3,16}$/;\n"
  + extraire("pseudoInvalide") + "\nreturn pseudoInvalide;"
)(crypto);

const uuidHorsLigne = new Function(
  "crypto", extraire("uuidHorsLigne") + "\nreturn uuidHorsLigne;"
)(crypto);

console.log("\n=== Validation du pseudo (regles Minecraft) ===");
{
  const accepte = ["OscarSonata", "abc", "A_1", "____", "SeizeCaracteres_"];
  for (const p of accepte) {
    ok(pseudoInvalide(p) === null, "accepte : " + p + " (" + p.length + " car.)");
  }

  const refuse = {
    "": "vide",
    "ab": "2 caracteres",
    "DixSeptCaracteres": "17 caracteres",
    "avec espace": "espace",
    "accentue-e": "tiret",
    "Pseudo!": "ponctuation",
    "éàü": "accents",
  };
  for (const [p, why] of Object.entries(refuse)) {
    const msg = pseudoInvalide(p);
    ok(typeof msg === "string" && msg.length > 0, "refuse (" + why + ")");
  }

  ok(pseudoInvalide(null) !== null, "refuse null sans lever");
  ok(pseudoInvalide(undefined) !== null, "refuse undefined sans lever");
  ok(pseudoInvalide(12345) !== null, "refuse un nombre sans lever");

  // Les messages doivent distinguer les causes, sinon l'utilisateur corrige
  // a l'aveugle.
  const court = pseudoInvalide("ab");
  const long  = pseudoInvalide("x".repeat(17));
  const carac = pseudoInvalide("mon pseudo");
  ok(court !== long && long !== carac && court !== carac,
     "trois causes, trois messages distincts");
}

console.log("\n=== UUID hors-ligne ===");
{
  const u = uuidHorsLigne("OscarSonata");
  ok(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(u),
     "forme d'UUID valide");
  ok(u[14] === "3", "version 3 (nom MD5), comme un serveur offline");
  ok("89ab".includes(u[19]), "variante RFC 4122");

  ok(uuidHorsLigne("OscarSonata") === u, "deterministe : meme pseudo, meme UUID");
  ok(uuidHorsLigne("AutreJoueur") !== u, "pseudos differents, UUID differents");
  ok(uuidHorsLigne("oscarsonata") !== u, "sensible a la casse, comme Minecraft");

  /* Reference : UUID hors-ligne calcule par un serveur Minecraft pour
     « Notch ». Si ce test tombe, notre UUID ne correspond plus a celui que
     le serveur attribuera, et l'inventaire ne suivra pas d'une session a
     l'autre. */
  const attendu = crypto.createHash("md5").update("OfflinePlayer:Notch").digest();
  attendu[6] = (attendu[6] & 0x0f) | 0x30;
  attendu[8] = (attendu[8] & 0x3f) | 0x80;
  const hx = attendu.toString("hex");
  const ref = hx.slice(0,8)+"-"+hx.slice(8,12)+"-"+hx.slice(12,16)+"-"+hx.slice(16,20)+"-"+hx.slice(20);
  ok(uuidHorsLigne("Notch") === ref, "identique au calcul serveur (OfflinePlayer:)");
}

console.log("\n=== Plus de repli silencieux sur « Joueur » ===");
{
  /* Le repli d'origine creait le compte avant que quiconque puisse choisir.
   *
   * La borne de fin etait la position de `let liveSession` — une DECLARATION,
   * donc une ancre qui bouge pour des raisons etrangeres a ce test. Elle a
   * bouge : la declaration a ete remontee en tete de main.js pour sortir ses
   * lecteurs d'une zone morte, `indexOf` l'a trouvee AVANT le debut de la
   * tranche, et `slice` a rendu une chaine VIDE.
   *
   * L'assertion d'absence ci-dessous a alors passe sur du neant — le defaut
   * exact que tests/tranches-sures.test.js nomme. C'est l'assertion de
   * PRESENCE qui suit, sur la meme tranche, qui a crie : la paire a tenu
   * precisement comme elle a ete concue pour tenir.
   *
   * La borne est donc structurelle : la fin du gestionnaire est le debut du
   * suivant. Rien d'autre que l'ajout d'un gestionnaire entre les deux ne
   * peut la deplacer, et cela se verrait. */
  const debut = mainSrc.indexOf('ipcMain.handle("auth-login"');
  const suivant = mainSrc.indexOf("ipcMain.handle(", debut + 1);
  const bloc = mainSrc.slice(debut, suivant === -1 ? undefined : suivant);

  ok(debut !== -1 && bloc.length > 200,
     "la tranche du gestionnaire auth-login fait " + bloc.length + " caracteres");
  ok(!/\|\|\s*"Joueur"/.test(bloc),
     "auth-login ne retombe plus sur « Joueur »");
  ok(/needName/.test(bloc),
     "auth-login signale a l'interface qu'un pseudo est requis");

  // Au demarrage, aucune connexion automatique en hors-ligne.
  const demarrage = appSrc.slice(appSrc.indexOf("authRestore"));
  ok(/openPseudoSheet\(\)/.test(demarrage),
     "le demarrage ouvre la saisie du pseudo au lieu de se connecter seul");
}

console.log("\n=== Cablage interface ===");
{
  for (const id of ["mOffline", "mPseudo", "mPseudoOk"]) {
    ok(htmlSrc.includes('id="' + id + '"'), "element present : " + id);
    ok(appSrc.includes('"' + id + '"'), "element utilise par app.js : " + id);
  }

  ok(/authLogin:\s*\(opts\)/.test(preSrc),
     "le pont transmet le pseudo (parametre opts)");
  ok(/invoke\("auth-login",\s*opts/.test(preSrc),
     "opts est bien passe a l'IPC");

  ok(/eg\.authLogin\(\{\s*name/.test(appSrc),
     "l'interface envoie le pseudo saisi");

  // La carte annonce « clic pour changer » : le clic doit vraiment ouvrir la
  // saisie, pas deconnecter. C'est le piege du mod fantome (promesse d'un
  // cote, rien de l'autre).
  ok(/clic pour changer/i.test(appSrc), "la carte annonce qu'on peut changer");
  const clic = appSrc.slice(appSrc.indexOf('$("acct").addEventListener'));
  const corps = clic.slice(0, clic.indexOf("});"));
  const posPseudo = corps.indexOf("openPseudoSheet");
  const posLogout = corps.indexOf("authLogout");
  ok(posPseudo >= 0 && (posLogout < 0 || posPseudo < posLogout),
     "en hors-ligne le clic ouvre la saisie AVANT toute deconnexion");

  ok(/keydown/.test(appSrc) && /Enter/.test(appSrc),
     "la touche Entree valide le pseudo");
  ok(/maxlength="16"/.test(htmlSrc), "champ borne a 16 caracteres");
}

console.log("\n=== Le pseudo atteint reellement le jeu ===");
{
  // sess doit etre construit depuis cfg.account, sinon le pseudo choisi
  // resterait decoratif dans le launcher.
  ok(/sess\s*=\s*\{\s*name:\s*cfg\.account\.name/.test(mainSrc),
     "la session de lancement utilise le pseudo du compte");
  ok(/uuid:\s*cfg\.account\.uuid/.test(mainSrc),
     "la session de lancement utilise l'UUID derive");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exit(fails ? 1 : 0);
