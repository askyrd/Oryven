"use strict";

/* Comptes Minecraft, cache du pont, et ce qui garde la licence a sa place.
 *
 * ========================================================================
 * Ce que ce fichier tient
 * ========================================================================
 *
 * 1. Le gestionnaire de comptes (core/ComptesMc.js) : ajouter, lister SANS
 *    jeton, retirer, borner, survivre a un fichier illisible ou a un
 *    stockage qui echoue.
 *
 * 2. La licence ne se partage pas : le lancement avec un compte
 *    supplementaire verifie la licence de CE compte, avec SON jeton, et
 *    refuse avec le message « Licence requise » quand il n'en a pas.
 *
 * 3. Le cache du pont (preload.js) : une lecture repetee ne retourne pas au
 *    processus principal, un appel qui modifie jette ce qu'il perime, une
 *    reponse en erreur n'est jamais retenue, un changement en arriere-plan
 *    previent l'interface.
 *
 * 4. Les corrections d'interface : cliquer une version ne rouvre plus ses
 *    reglages (le pinceau seul le fait), la memoire d'Options et celle de la
 *    page de lancement ont la meme source.
 */

const fs = require("fs");
const path = require("path");
const Module = require("module");

const ROOT = path.join(__dirname, "..");
let echecs = 0;
const ok = (c, msg) => {
  if (c) console.log("  ok     " + msg);
  else { console.log("  ECHEC  " + msg); echecs++; }
};
const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

/* ====================================================================== */
console.log("\n=== Le gestionnaire de comptes ===");
{
  const { ComptesMc, MAX_COMPTES, normaliser } = require(ROOT + "/core/ComptesMc");

  let disque = null;
  const stockage = {
    lire: () => disque,
    ecrire: (t) => { disque = t; },
  };

  const profil = (n, uuid) => ({ name: n, uuid, skinUrl: "https://textures.minecraft.net/x", variante: "slim" });
  const U1 = "11111111-2222-3333-4444-555555555555";
  const U2 = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

  const c = new ComptesMc(stockage);
  ok(c.liste().length === 0, "au depart : aucun compte");

  ok(c.ajouter(profil("Test2", U1), "rt-secret-1").ok === true, "un compte s'ajoute");
  ok(c.ajouter(profil("Test3", U2), "rt-secret-2").ok === true, "un deuxieme aussi");
  ok(c.liste().length === 2, "la liste en compte deux");

  const l = c.liste();
  ok(!JSON.stringify(l).includes("rt-secret"), "la liste ne porte JAMAIS de jeton");
  ok(l[0].uuid === normaliser(U1) && l[0].name === "Test2",
     "les UUID sont normalises (sans tirets, minuscules)");

  ok(c.jeton(U1) === "rt-secret-1" && c.jeton(normaliser(U1)) === "rt-secret-1",
     "le jeton se retrouve avec ou sans tirets");
  ok(/rt-secret-1/.test(disque), "le stockage recoit les jetons (c'est lui qui chiffre)");

  const r = c.ajouter(profil("Test2bis", U1), "rt-secret-1b");
  ok(r.ok === true && r.ajoute === false && c.liste().length === 2,
     "re-ajouter le meme compte le met a jour, sans doublon");
  ok(c.trouver(U1).name === "Test2bis", "avec son nouveau nom");

  ok(c.majJeton(U1, "rt-neuf") && c.jeton(U1) === "rt-neuf",
     "Microsoft emet un jeton neuf a chaque usage : il se remplace");

  ok(c.ajouter({ name: "X", uuid: "pas-un-uuid" }, "rt").ok === false,
     "un identifiant invalide est refuse");
  ok(c.ajouter(profil("Y", "cccccccc-cccc-cccc-cccc-cccccccccccc"), "").ok === false,
     "sans jeton de reprise, rien n'est enregistre");

  /* Persistance : un autre exemplaire relit le meme stockage. */
  const relu = new ComptesMc(stockage);
  ok(relu.liste().length === 2 && relu.jeton(U1) === "rt-neuf",
     "un redemarrage retrouve les comptes et le jeton a jour");

  ok(c.retirer(U2) === true && c.liste().length === 1, "un compte se retire");
  ok(c.retirer(U2) === false, "retirer deux fois ne fait rien");
  ok(!/aaaaaaaa/.test(disque), "et son jeton quitte le stockage");

  /* Bornes. */
  const plein = new ComptesMc({ lire: () => null, ecrire: () => {} });
  for (let i = 0; i < MAX_COMPTES; i++) {
    plein.ajouter(profil("C" + i, i.toString(16).padStart(32, "0")), "rt" + i);
  }
  ok(plein.liste().length === MAX_COMPTES, "jusqu'a " + MAX_COMPTES + " comptes");
  ok(plein.ajouter(profil("En trop", "f".repeat(32)), "rt").ok === false,
     "le suivant est refuse");

  /* Un stockage qui echoue ne laisse pas un etat a moitie ecrit. */
  const casse = new ComptesMc({ lire: () => null, ecrire: () => { throw new Error("disque plein"); } });
  const e = casse.ajouter(profil("Z", U1), "rt");
  ok(e.ok === false && casse.liste().length === 0,
     "ecriture impossible : l'ajout echoue et la liste reste vide");

  /* Fichier illisible ou hostile. */
  ok(new ComptesMc({ lire: () => "pas du json", ecrire() {} }).liste().length === 0,
     "un fichier corrompu donne une liste vide, pas une exception");
  ok(new ComptesMc({ lire: () => JSON.stringify({ comptes: [null, 3, { uuid: U1 }, { uuid: U1, refresh: "r" }] }), ecrire() {} })
       .liste().length === 1,
     "les entrees malformees sont ecartees une a une");
  ok(new ComptesMc({ lire: () => { throw new Error("illisible"); }, ecrire() {} }).liste().length === 0,
     "un stockage qui leve ne bloque pas le demarrage");
}

/* ====================================================================== */
console.log("\n=== La licence ne se partage pas entre comptes ===");
{
  const main = lire("main.js").replace(/\r\n/g, "\n");

  const debut = main.indexOf("async function lancerPartie");
  const corps = main.slice(debut, debut + 6000);

  ok(/const choisi = cfg\.account\.mode === "msa" \? compteJeuValide\(\) : null/.test(corps),
     "le lancement regarde si un compte supplementaire est choisi");
  ok(/sessionCompteMc\(choisi\)/.test(corps),
     "il ouvre la session de CE compte, avec son jeton");
  ok(/if \(!lic\.licensed\)[\s\S]{0,300}licenceRequise: true/.test(corps),
     "sans licence : refus marque licenceRequise");
  ok(/Licence requise\. Ce compte Minecraft n'est pas autorise a utiliser votre licence actuelle/.test(corps),
     "le message est celui demande");
  ok(/Seul le compte autorise par votre licence peut lancer le jeu/.test(corps),
     "et il dit que seul le compte autorise joue");

  /* La session du compte supplementaire n'emprunte rien au compte du
     launcher : ni son jeton Minecraft, ni son jeton de relais. */
  const sc = main.slice(main.indexOf("async function sessionCompteMc"),
                        main.indexOf("const verifications = new Map()"));
  ok(/auth\.refresh\(clientIdActif\(\), rt\)/.test(sc) && /comptesMc\.jeton\(uuid\)/.test(sc),
     "sa session vient du jeton de reprise de ce compte");
  ok(/licencePourJeton\(r\.mcToken, r\.profile\.uuid\)/.test(sc),
     "sa licence est demandee avec son propre jeton Minecraft");
  ok(!/liveSession|jetonRelais\(\)/.test(sc),
     "sans toucher a la session du launcher");
  ok(/normaliserUuid\(r\.profile\.uuid\) !== normaliserUuid\(uuid\)/.test(sc),
     "et un jeton qui ne correspond plus au compte est refuse");

  /* Rien ne sort du processus principal avec un jeton. */
  const liste = main.slice(main.indexOf('ipcMain.handle("comptes-liste"'),
                           main.indexOf('ipcMain.handle("comptes-verifier"'));
  ok(!/refresh|jeton|token/i.test(liste),
     "comptes-liste ne manipule aucun jeton");

  /* Le compte choisi doit exister, et n'est jamais le compte du launcher. */
  const valide = main.slice(main.indexOf("function compteJeuValide"),
                            main.indexOf("/** Licence d'un compte a partir"));
  ok(/comptesMc\.existe\(id\)/.test(valide) && /cfg\.account\.uuid/.test(valide),
     "le compte choisi existe, et n'est pas le principal");

  /* Se deconnecter efface aussi les comptes supplementaires. */
  const sortie = main.slice(main.indexOf('ipcMain.handle("auth-logout"'),
                            main.indexOf('ipcMain.handle("auth-logout"') + 1500);
  ok(/comptesMc\.retirer/.test(sortie) && /delete cfg\.compteJeu/.test(sortie),
     "la deconnexion explicite efface les autres jetons et le choix");

  /* Les jetons ne sont jamais ecrits en clair. */
  ok(/safeStorage\.encryptString\(texte\)/.test(main)
     && /chiffrement du systeme indisponible/.test(main),
     "le fichier des comptes est chiffre, et refuse d'etre ecrit sans chiffrement");
}

/* ====================================================================== */
console.log("\n=== Le cache du pont ===");
async function testPont() {
  /* On charge le VRAI preload.js avec un faux module `electron`. */
  const appels = [];
  const handlers = new Map();
  const evenements = new Map();
  let reponses = new Map();

  const faux = {
    contextBridge: { exposeInMainWorld: (nom, obj) => { faux.eg = obj; } },
    ipcRenderer: {
      invoke: async (canal, ...args) => {
        appels.push(canal + "|" + JSON.stringify(args));
        const r = reponses.get(canal);
        return typeof r === "function" ? r(...args) : r;
      },
      send() {},
      on: (canal, fn) => {
        if (!evenements.has(canal)) evenements.set(canal, []);
        evenements.get(canal).push(fn);
      },
    },
  };

  const origine = Module._load;
  Module._load = function (req, ...reste) {
    if (req === "electron") return faux;
    return origine.call(this, req, ...reste);
  };
  delete require.cache[require.resolve(ROOT + "/preload.js")];
  try { require(ROOT + "/preload.js"); } finally { Module._load = origine; }
  const eg = faux.eg;

  const nb = (canal) => appels.filter((a) => a.startsWith(canal + "|")).length;
  const pause = () => new Promise((r) => setTimeout(r, 5));

  ok(typeof eg.onDonnees === "function", "le pont expose onDonnees");

  /* Premiere lecture : elle va au processus principal. */
  reponses.set("java-status", { managed: [{ component: "java-runtime-gamma" }], bytes: 10 });
  const a = await eg.javaStatus();
  ok(a.bytes === 10 && nb("java-status") === 1, "la premiere lecture interroge le processus principal");

  /* La deuxieme est servie par le cache, sans aller-retour. */
  const b = await eg.javaStatus();
  ok(b.bytes === 10 && nb("java-status") === 1, "la deuxieme est servie par le cache : aucun aller-retour");

  /* Chaque appel recoit sa propre copie. */
  b.bytes = 999;
  const c = await eg.javaStatus();
  ok(c.bytes === 10, "modifier la reponse recue n'abime pas le cache");

  /* Une cle par argument. */
  reponses.set("fabric-status", (v) => ({ version: v }));
  await eg.fabricStatus("1.8.9");
  await eg.fabricStatus("1.21.11");
  await eg.fabricStatus("1.8.9");
  ok(nb("fabric-status") === 2, "une entree par argument : 1.8.9 et 1.21.11, la premiere servie du cache");

  /* Une reponse en erreur n'est jamais retenue. */
  reponses.set("friends-list", { ok: false, error: "Connecte-toi" });
  await eg.friendsList();
  await eg.friendsList();
  ok(nb("friends-list") === 2, "une reponse ok:false n'est pas retenue : elle est redemandee");

  /* Un appel qui modifie jette ce qu'il perime. */
  reponses.set("friends-list", { ok: true, friends: [] });
  await eg.friendsList();
  await eg.friendsList();
  const avant = nb("friends-list");
  reponses.set("friends-request", { ok: true });
  await eg.friendsRequest("Bob");
  reponses.set("friends-list", { ok: true, friends: [{ other_pseudo: "Bob" }] });
  const apres = await eg.friendsList();
  ok(nb("friends-list") === avant + 1 && apres.friends.length === 1,
     "ajouter un ami : la liste en cache est jetee, la suivante est fraiche");

  /* Un appel qui ne perime pas une lecture la laisse intacte. */
  const j = nb("java-status");
  await eg.skinReset().catch(() => {});
  await eg.javaStatus();
  ok(nb("java-status") === j, "changer de skin ne jette pas l'etat de Java");

  /* Se connecter / deconnecter jette tout. */
  reponses.set("auth-logout", { ok: true });
  await eg.authLogout();
  const f = nb("fabric-status");
  await eg.fabricStatus("1.8.9");
  ok(nb("fabric-status") === f + 1, "la deconnexion jette tout le cache");

  /* Un changement en arriere-plan previent l'interface. */
  const prevenus = [];
  eg.onDonnees((d) => prevenus.push(d.canal));
  reponses.set("shader-status", { packs: ["a"] });
  await eg.shaderStatus();
  reponses.set("shader-status", { packs: ["a", "b"] });
  /* On vieillit l'entree : au-dela de sa duree de validite, la reponse
     ancienne est rendue et une neuve est demandee derriere. */
  const reel = Date.now;
  Date.now = () => reel() + 60 * 1000;
  try {
    const ancien = await eg.shaderStatus();
    ok(ancien.packs.length === 1, "au-dela de sa validite, l'ancienne reponse est rendue tout de suite");
    await pause();
  } finally { Date.now = reel; }
  ok(prevenus.includes("shader-status"),
     "et quand la reponse neuve differe, l'interface est prevenue : " + JSON.stringify(prevenus));
  const neuf = await eg.shaderStatus();
  ok(neuf.packs.length === 2, "la lecture suivante rend la donnee a jour");

  /* Pas de prevenance quand rien n'a change. */
  prevenus.length = 0;
  Date.now = () => reel() + 3 * 60 * 1000;
  try { await eg.shaderStatus(); await pause(); } finally { Date.now = reel; }
  ok(!prevenus.includes("shader-status"), "une reponse identique ne repeint rien");

  /* Le solde qui bouge jette la boutique en cache. */
  reponses.set("shop-list", [{ id: "a", affordable: true }]);
  await eg.shopList({});
  reponses.set("wallet-get", { balance: 1000 });
  await eg.walletGet();
  const s1 = nb("shop-list");
  await eg.shopList({});
  ok(nb("shop-list") === s1, "boutique servie du cache tant que le solde est le meme");
  reponses.set("wallet-get", { balance: 400 });
  prevenus.length = 0;
  await eg.walletGet();
  ok(prevenus.includes("shop-list"), "un solde modifie en base previent la boutique");
  await eg.shopList({});
  ok(nb("shop-list") === s1 + 1, "et la liste de la boutique est relue (ce qui est abordable a change)");

  /* Un evenement du processus principal jette aussi la boutique. */
  await eg.shopList({});
  const s2 = nb("shop-list");
  for (const fn of evenements.get("cosmetiques-resync") || []) fn({}, {});
  await eg.shopList({});
  ok(nb("shop-list") === s2 + 1, "un cadeau (resync du coffre) jette la boutique en cache");

  /* Une lecture partie AVANT une modification et revenue APRES n'est ni
     resservie a l'appel suivant, ni retenue. */
  reponses.set("auth-logout", { ok: true });
  await eg.authLogout();
  let liberer;
  reponses.set("friends-list", () => new Promise((r) => {
    liberer = () => r({ ok: true, friends: [{ other_pseudo: "Retire" }] });
  }));
  const enRoute = eg.friendsList();
  reponses.set("friends-remove", { ok: true });
  await eg.friendsRemove("Retire");
  reponses.set("friends-list", { ok: true, friends: [] });
  const frais = await eg.friendsList();
  ok(frais.friends.length === 0, "apres un retrait, la liste n'est pas la lecture d'avant encore en route");
  liberer();
  await enRoute;
  const ensuite = await eg.friendsList();
  ok(ensuite.friends.length === 0, "et la lecture perimee, revenue apres coup, n'est pas retenue");

  /* Les lectures non cachees passent toujours. */
  reponses.set("wallet-get", { balance: 400 });
  const w = nb("wallet-get");
  await eg.walletGet();
  await eg.walletGet();
  ok(nb("wallet-get") === w + 2, "le solde n'est jamais servi du cache");
}

/* ====================================================================== */
function testInterface() {
  console.log("\n=== L'interface ===");
  const app = lire("renderer/app.js");

  const sel = app.slice(app.indexOf("async function selectVersion"),
                        app.indexOf("   Reglages d'une version"));
  ok(sel.length > 300 && /cfgSet\(\{ lastVersion: id \}\)/.test(sel),
     "la tranche examinee est bien selectVersion (" + sel.length + " caracteres)");
  ok(!/ouvrirReglagesVersion\(/.test(sel),
     "choisir une version n'ouvre plus ses reglages");

  const grille = app.slice(app.indexOf("function buildVersionGrid"),
                           app.indexOf("function renderVersionInfo"));
  ok(/gear\.addEventListener\("click"[\s\S]*?ouvrirReglagesVersion\(entry\.latest\)/.test(grille),
     "le pinceau ouvre les reglages");
  ok(/tile\.addEventListener\("click", \(\) => selectVersion\(entry\.latest\)\)/.test(grille),
     "la carte se contente de choisir la version");
  ok(/e\.stopPropagation\(\)/.test(grille), "et le clic du pinceau ne traverse pas jusqu'a la carte");

  ok(/function synchroniserRamOptions\(\)[\s\S]{0,200}champ\.value = String\(ramVersGo\(ramDuProfilChoisi\(\)\)\)/.test(app)
     && /function fillOptions\(\) \{\s*synchroniserRamOptions\(\)/.test(app),
     "la memoire d'Options lit le profil de la version choisie, comme la page de lancement");
  ok(/if \(picked\) await eg\.profilSet\(\{ ramMax: patch\.ramMax \}\)/.test(app),
     "et l'enregistrer l'ecrit dans ce profil, que le lancement lit");

  ok(/setInterval\(synchroniser, SYNCHRO_MS\)/.test(app) && /const SYNCHRO_MS = 20 \* 1000/.test(app),
     "une synchronisation toutes les vingt secondes");
  ok(/document\.hidden/.test(app.slice(app.indexOf("async function synchroniser"),
                                       app.indexOf("async function synchroniser") + 200)),
     "elle ne tourne pas fenetre cachee");
  ok(/cadeau:/.test(app), "les cadeaux ont leur icone");
  ok(/checkLicenceGate\(true\)/.test(app) && /if \(arriere && r\.ok === false/.test(app),
     "le releve periodique ne rouvre pas le calque pour une panne du relais");

  const html = lire("renderer/index.html");
  ok(/id="comptesBoard"/.test(html) && /id="compteAjout"/.test(html), "la page Options porte le gestionnaire de comptes");
}

(async () => {
  await testPont();
  testInterface();
  console.log(echecs ? "\n" + echecs + " test(s) en echec" : "\nTous les tests passent");
  process.exit(echecs ? 1 : 0);
})();
