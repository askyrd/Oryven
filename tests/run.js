/* Banc de test : charge index.html + app.js dans un DOM simule avec un faux
   pont "eg", puis exerce chaque ecran pour detecter les erreurs d'execution. */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require("jsdom");

const DIR = ROOT + "/renderer";
const html = fs.readFileSync(path.join(DIR, "index.html"), "utf8");

const errors = [];
const logs = [];

/**
 * Une observation qui EXIGE son resultat.
 *
 * Ce banc n'echouait que sur une exception : tout le reste partait dans
 * `logs`, imprime et jamais juge. Une ligne « teinte appliquee : false » a
 * donc defile pendant des passes sans faire tomber personne — alors qu'elle
 * signalait que le scenario achetait un viseur en croyant acheter un fond.
 *
 * Toutes les lignes ne sont pas des attentes : « packs de shaders : 3 » est
 * une mesure, et la juger la rendrait fragile. Celles qui portent une attente
 * binaire passent par ici.
 */
const exige = (condition, libelle) => {
  logs.push(libelle + " : " + (condition ? "oui" : "NON"));
  if (!condition) errors.push("attente non tenue — " + libelle);
};

const cfgStore = {
  clientId: "", authMode: "offline", ramMin: "2G", ramMax: "4G",
  gameDir: "C:\\fake", winSize: "medium",
  lastVersion: "1.21.1", servers: ["mc.exemple.net", "jouer.test.fr"],
  mods: { fps: true, ping: true }, extraJvm: "", javaPath: "",
  blockUnknownMods: true, account: { name: "OscarSonata", mode: "offline", uuid: "x" },
  hasSecret: false, encryptionAvailable: true,
};

const handlers = {};
const fsx = require("fs"), osx = require("os"), pathx = require("path");
const { SaveManager } = require(ROOT + "/core/SaveManager");
const { CurrencyManager } = require(ROOT + "/core/CurrencyManager");
const { PromoCodeManager, LocalCodeSource, generateCode, hashCode } = require(ROOT + "/core/PromoCodeManager");
const { CosmeticManager, ShopManager } = require(ROOT + "/core/ShopManager");

const shopBridge = (() => {
  const dir = fsx.mkdtempSync(pathx.join(osx.tmpdir(), "egui-"));
  const quiet = { info(){}, warn(){}, error(){} };
  const save = new SaveManager(dir, quiet); save.load();
  const cur = new CurrencyManager(save, quiet);
  const cos = new CosmeticManager(save, quiet);
  const shp = new ShopManager(cos, cur, save, quiet);
  const testCode = generateCode(250);
  const promo = new PromoCodeManager(
    new LocalCodeSource([{ label: "T", hash: hashCode(testCode), coins: 25000 }]), save, cur, quiet);
  cur.credit(2000, "amorcage test");
  return {
    dir, testCode, onCoins: null,
    wallet: () => ({ balance: cur.balance, playtime: { totalMs: 0 }, collection: cos.stats() }),
    meta: () => shp.meta(),
    /* Le pont OUBLIAIT `icons`, et l'oubli ne se voyait pas : `initShop()`
       levait sur `eg.shopIcons is not a function`, son `catch` avalait tout,
       `shopMeta` restait nul — donc AUCUN filtre n'etait rempli. Le scenario
       croyait choisir la categorie « Fonds » et achetait un viseur, puisque
       `select.value = "backgrounds"` sur un select sans options rend "".
       Un double plus permissif que la realite, et des lignes de journal qui
       imprimaient `false` sans faire tomber personne. */
    icons: () => shp.icons(),
    list: (q) => shp.list(q || {}),
    buy: (id) => shp.buy(id),
    equip: (id) => cos.equip(id),
    unequip: (k) => cos.unequip(k),
    equippedAll: () => cos.equippedAll(),
    redeem: (c) => promo.redeem(c),
  };
})();

const eg = {
  winMin(){}, winMax(){}, winClose(){}, winSize(){},
  onWinState(cb){ handlers.win = cb; },
  onModsAnomalie(cb){ handlers.modsAnomalie = cb; },
  onCosmetiquesResync(cb){ handlers.cosmetiquesResync = cb; },
  cfgGet: async () => JSON.parse(JSON.stringify(cfgStore)),
  /* Le vrai catalogue, pas un echantillon : l'ecran Mods est exerce sur
     les 44 entrees reelles, donc sur les vrais identifiants. */
  modCatalog: async () => require(ROOT + "/core/mod-catalog.json"),
  modsVersions: async () => require(ROOT + "/core/ModsParVersion").table(),
  /* Resolution de skin : le vrai appel sort du reseau, donc on rend une
     adresse plausible. Ce qui est exerce ici est le CHEMIN, pas Mojang. */
  skinUrl: async (p) => (/^[A-Za-z0-9_]{3,16}$/.test(p)
    ? { ok: true, url: "https://crafatar.com/skins/" + "0".repeat(32) }
    : { ok: false, error: "pseudo invalide" }),
  cfgSet: async (p) => { Object.assign(cfgStore, p); return { ok: true }; },
  authLogin: async () => ({ ok: true, account: cfgStore.account }),
  authRestore: async () => ({ ok: true, account: cfgStore.account }),
  authLogout: async () => { cfgStore.account = null; return { ok: true }; },
  authCancel(){},
  onAuthCode(cb){ handlers.code = cb; },
  onAuthTick(cb){ handlers.tick = cb; },
  versionsList: async () => ({ ok: true, versions: ["1.21.1","1.21","1.20.6","1.19.4","1.16.5","1.12.2","1.8.9","1.99.0"] }),
  gameLaunch: async () => ({ ok: false, error: "Java introuvable." }),
  gameKill: async () => ({ ok: true }),
  onGameProgress(cb){ handlers.prog = cb; },
  onGameLog(cb){ handlers.log = cb; },
  onGameExit(cb){ handlers.exit = cb; },
  /* Centre de notifications : app.js s'y abonne au chargement. */
  onNotifNouvelle(){},
  /* Cache du pont, comptes supplementaires et synchronisation : app.js s'y
     abonne ou les appelle au chargement. */
  onDonnees(){},
  async comptesListe(){ return { ok: true, msa: false, principal: null, autres: [], selectionne: null }; },
  async comptesVerifier(){ return { ok: false }; },
  async comptesAjouter(){ return { ok: false, error: "non teste" }; },
  async comptesRetirer(){ return { ok: false }; },
  async comptesChoisir(){ return { ok: true, selectionne: null }; },
  async synchroCadeaux(){ return { ok: true }; },
  async enLigne(){ return { ok: false }; },
  /* « Enregistrer » des options range aussi la memoire dans le profil de
     la version choisie : sans ce double, le clic levait dans le scenario. */
  async profilSet(){ return { ok: true }; },
  async sourisLunar(){ return { installe: true, sensibilite: 0.26056337, fov: 80, brut: true }; },
  async optionsMcLire(){ return { ok: true, valeurs: {}, existe: false }; },
  async optionsMcPoser(){ return { ok: true }; },
  async dossiersJeu(){ return { ok: true, existe: false, resourcepacks: [], shaderpacks: [], mondes: [], datapacks: [], captures: [] }; },
  async notifsEtat(){ return { liste: [], nonLues: 0 }; },
  async notifsLues(){ return { liste: [], nonLues: 0 }; },
  async notifsVider(){ return { liste: [], nonLues: 0 }; },
  serverPing: async (a) => a.startsWith("mc.")
    ? { ok: true, motd: "Serveur de test", online: 42, max: 200, ping: 38 }
    : { ok: false, error: "Injoignable" },
  walletGet: async () => shopBridge.wallet(),
  shopMeta: async () => shopBridge.meta(),
  shopIcons: async () => shopBridge.icons(),
  shopList: async (q) => shopBridge.list(q),
  shopBuy: async (id) => shopBridge.buy(id),
  cosmeticEquip: async (id) => shopBridge.equip(id),
  cosmeticUnequip: async (k) => shopBridge.unequip(k),
  cosmeticEquipped: async () => shopBridge.equippedAll(),
  promoRedeem: async (c) => shopBridge.redeem(c),
  onCoinsChanged: (fn) => { shopBridge.onCoins = fn; },
  fabricStatus: async (v) => ({
    mcVersion: v,
    loaderFlavour: v === "1.9.4" ? "legacy" : "fabric",
    modsWork: v === "1.8.9",
    readyForThisVersion: false,
    minMods: "1.8.9", minLegacy: "1.8",
  }),
  fabricInstall: async () => ({ ok: true, modsInstalled: true }),
  onFabricProgress: () => {},
  shaderStatus: async () => ({
    packs: [
      { name: "BSL.zip", label: "BSL", kind: "zip", size: 5 * 1024 * 1024 },
      { name: "Complementary.zip", label: "Complementary", kind: "zip", size: 3 * 1024 * 1024 },
    ],
    current: { enabled: true, pack: "BSL.zip" },
    missing: ["Sodium (recommande)"],
    detectionNote: "Detection basee sur les noms de fichiers du dossier mods.",
  }),
  shaderSelect: async () => ({ ok: true }),
  shaderRemove: async () => ({ ok: true }),
  shaderOpenFolder: async () => ({ ok: true }),
  javaStatus: async () => ({
    autoJava: true, manualPath: "",
    managed: [{ component: "java-runtime-delta", version: "21.0.7", bin: "C:\\x\\bin\\javaw.exe" }],
    bytes: 188 * 1024 * 1024,
    system: [{ major: 21, bin: "java" }, { major: 8, bin: "java8" }],
  }),
  securityAudit: async () => ({ checks: [
    { k: "Isolation du contexte", ok: true,  v: "activee" },
    { k: "Blocage des mods inconnus", ok: false, v: "desactive" },
  ]}),
  openExternal: async () => ({ ok: true }),
  appInfo: async () => ({ version: "1.2.0", electron: "27.0.0", node: "18", chrome: "118", platform: "win32", dataDir: "C:\\d" }),
  /* Le launcher previent le joueur quand sa version est depassee. Le
     stub rend « a jour » : ces tests portent sur autre chose, et un
     bandeau de mise a jour parasiterait leurs assertions de journal. */
  versionCheck: async () => ({ ok: true, courante: "1.2.0", aJour: true }),
  /* Session ADMIN : la page Securite n'est visible qu'aux administrateurs,
     et ce test de fumee exerce justement chaque ecran, Securite comprise.
     `admin: true` fait reveler l'onglet (majAccesAdmin) au demarrage. */
  licenseStatus: async () => ({ ok: true, applicable: true, licensed: true, status: "active", admin: true }),
};

const dom = new JSDOM(html, {
  runScripts: "outside-only",
  pretendToBeVisual: true,
  url: "http://localhost/",
  beforeParse(w) {
    w.eg = eg;
    w.navigator.clipboard = { writeText: async () => {} };
    w.onerror = (m) => errors.push("onerror: " + m);
  },
});

const w = dom.window;
w.addEventListener("error", (e) => errors.push("error event: " + e.message));
w.console.error = (...a) => errors.push("console.error: " + a.join(" "));

/* jsdom n'implemente pas matchMedia. On le fournit pour que le code teste
   s'execute dans les memes conditions qu'un navigateur reel, plutot que de
   contourner son absence dans le code de production. */
if (typeof w.matchMedia !== "function") {
  w.matchMedia = (query) => ({
    media: query,
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });
}

process.on("unhandledRejection", (r) => errors.push("promesse rejetee: " + (r && r.stack || r)));

/* La traduction se charge avant app.js, comme dans index.html. ORYVEN_LANG=en rejoue
   tout le banc en anglais : les erreurs d'execution de la traduction y apparaissent. */
try {
  if (process.env.ORYVEN_LANG === "en") w.localStorage.setItem("oryven.langue", "en");
  w.eval(fs.readFileSync(path.join(DIR, "i18n-en.js"), "utf8"));
  w.eval(fs.readFileSync(path.join(DIR, "i18n.js"), "utf8"));
} catch (e) {
  errors.push("chargement i18n: " + e.stack);
}

// Charge app.js dans la fenetre
try {
  w.eval(fs.readFileSync(path.join(DIR, "app.js"), "utf8"));
} catch (e) {
  errors.push("chargement app.js: " + e.stack);
}

const $ = (id) => w.document.getElementById(id);
const click = (id) => { const n = $(id); if (!n) { errors.push("clic sur #" + id + " : element absent"); return; } n.dispatchEvent(new w.MouseEvent("click", { bubbles: true })); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  try {
  await wait(260); // laisse le demarrage asynchrone se terminer

  logs.push("version retenue        : " + $("vcNum").textContent + " / " + $("vcName").textContent);
  logs.push("sous-titre du bouton   : " + $("launchSub").textContent);
  logs.push("bouton lancer actif    : " + (!$("launchBtn").disabled));
  logs.push("compte affiche         : " + $("acctName").textContent + " (" + $("acctState").textContent + ")");
  logs.push("lignes du tableau etat : " + $("board").childElementCount);
  logs.push("tuiles de version      : " + $("verGrid").childElementCount);
  logs.push("actualites             : " + $("news").childElementCount);
  logs.push("cartes de mods (44)     : " + $("modBody").querySelectorAll(".mod").length);
  logs.push("compteur de mods       : " + $("modTally").textContent);

  // La barre de progression doit etre masquee au repos
  logs.push("progression masquee    : " + $("prog").hasAttribute("hidden"));

  /* La page Securite est reservee aux admins. On force un controle de licence
     par un vrai chemin d'UI — le bouton « Reverifier » du cache de licence,
     qui appelle checkLicenceGate() — pour que la session passe admin (mock
     `admin: true`) et que l'onglet Securite soit revele avant d'etre exerce. */
  { const b = $("licGateRetry"); if (b) b.dispatchEvent(new w.MouseEvent("click", { bubbles: true })); }
  await wait(60);

  // Navigation sur chaque ecran
  for (const id of ["versions","mods","servers","skins","journal","options","security","home"]) {
    const nav = w.document.querySelector('[data-go="' + id + '"]');
    if (nav) nav.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    else if (id === "versions") click("verChip");   // atteint par la pastille du hero
    else if (id !== "home") errors.push("aucun declencheur vers #" + id);
    await wait(40);
    if (!$(id) || !$(id).classList.contains("on")) {
      if (id !== "home") errors.push("l'ecran #" + id + " ne s'affiche pas");
    }
  }
  await wait(160);
  logs.push("controles de securite  : " + $("audit").childElementCount);
  logs.push("lignes serveurs        : " + $("srvList").querySelectorAll(".srv").length);

  // Selection conseillee
  click("modReco");
  await wait(80);
  logs.push("apres selection        : " + $("modTally").textContent);

  /* La grille ne montre QUE les versions declarees dans app.js, pas le
     catalogue de Mojang : `versionsList()` est appele pour verifier que
     Mojang repond, jamais pour peupler le choix.
   *
   * Le test exigeait une seule tuile, ce qui figeait une valeur plutot
   * qu'une garantie : ajouter la 1.21.11 l'a fait tomber alors que rien ne
   * s'etait casse. Ce qui compte est que la liste reste COURTE et connue —
   * trois cents versions dont une seule porte les mods ne serait pas un
   * choix, mais une liste. */
  const tiles = [...$("verGrid").children];
  const majeures = tiles.map((t) => t.dataset.major);
  if (tiles.length === 0 || tiles.length > 4) {
    errors.push("grille de version : liste courte attendue, trouve " + tiles.length);
  } else if (!majeures.includes("1.8")) {
    errors.push("la version qui porte les mods manque : " + majeures.join(", "));
  } else {
    logs.push("grille de versions     : " + majeures.join(", "));
  }

  click("launchBtn");
  await wait(120);
  logs.push("erreur de lancement    : " + $("progLabel").textContent);
  logs.push("bouton reactive        : " + (!$("launchBtn").disabled));

  // Flux de progression puis sortie du jeu
  handlers.prog && handlers.prog({ pct: 55, label: "Telechargement des librairies..." });
  handlers.log && handlers.log("[main/INFO] Setting user: OscarSonata");
  handlers.log && handlers.log("java.lang.Exception: test");
  handlers.exit && handlers.exit({ code: 1 });
  await wait(60);
  logs.push("lignes de journal      : " + $("console").childElementCount);
  logs.push("lignes en erreur       : " + $("console").querySelectorAll(".log.err").length);

  // Modale de connexion
  click("acct");
  await wait(80);
  handlers.code && handlers.code({ userCode: "ABCD-1234", verificationUri: "https://microsoft.com/link", expiresIn: 900 });
  handlers.tick && handlers.tick({ left: 754 });
  await wait(40);
  logs.push("code affiche           : " + $("mCode").textContent + " / " + $("mStatus").textContent);

  // Serveurs : ajout
  $("srvIn").value = "mc.nouveau.net";
  click("srvAdd");
  await wait(200);
  logs.push("serveurs apres ajout   : " + $("srvList").querySelectorAll(".srv").length);

  // Options : enregistrement
  const nav = w.document.querySelector('[data-go="options"]');
  nav.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  /* Curseur continu (2 a 12 Go) : la valeur est un nombre de Go, plus
     une chaine « 6G ». L'identifiant Azure n'est plus expose ici. */
  $("optRamMax").value = "7";
  click("optSave");
  await wait(120);
  logs.push("ram enregistree        : " + cfgStore.ramMax);
  logs.push("auto-java enregistre   : " + cfgStore.autoJava);
  await wait(120);
  logs.push("lignes du bloc Java    : " + $("javaBoard").childElementCount);
  logs.push("bloc Java, 1re ligne   : " + $("javaBoard").children[0].textContent);
  // --- Boutique ---
  const shopNav = w.document.querySelector('[data-go="shop"]');
  shopNav.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await wait(300);
  logs.push("cartes boutique        : " + $("shopGrid").childElementCount);
  logs.push("solde affiche          : " + $("coinsN").textContent);
  logs.push("compteur collection    : " + $("shopTally").textContent);

  $("shopCat").value = "capes"; $("shopCat").dispatchEvent(new w.Event("change"));
  await wait(200);
  logs.push("filtre capes           : " + $("shopGrid").childElementCount);

  $("shopSearch").value = "emeraude"; $("shopSearch").dispatchEvent(new w.Event("input"));
  await wait(320);
  logs.push("recherche + filtre     : " + $("shopGrid").childElementCount);

  $("shopCat").value = ""; $("shopCat").dispatchEvent(new w.Event("change"));
  $("shopSearch").value = ""; $("shopSearch").dispatchEvent(new w.Event("input"));
  $("shopSort").value = "price"; $("shopSort").dispatchEvent(new w.Event("change"));
  await wait(320);

  const first = $("shopGrid").querySelector(".piece");
  logs.push("1re carte (prix bas)   : " + first.querySelector(".piece-name").textContent
            + " / " + first.querySelector(".piece-price").textContent);

  first.querySelector(".piece-act").click();
  await wait(320);
  logs.push("apres achat, solde     : " + $("coinsN").textContent);
  logs.push("notification affichee  : " + ($("toasts").childElementCount > 0));
  const c0 = $("shopGrid").querySelector(".piece");
  logs.push("bouton devenu          : " + c0.querySelector(".piece-act").textContent);

  c0.querySelector(".piece-act").click();
  await wait(300);
  logs.push("apres equipement       : " + $("shopGrid").querySelector(".piece").querySelector(".piece-act").textContent);

  // --- Panneau Locker : sans le module 3D (non charge dans ce banc), la
  // boutique doit rester utilisable sans planter, et la selection doit
  // fonctionner en degrade. ---
  logs.push("panneau initial        : " + $("lockerName").textContent);

  const firstCard = $("shopGrid").querySelector(".piece");
  firstCard.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await wait(150);
  logs.push("piece selectionnee     : " + $("lockerName").textContent);
  logs.push("prix ou action visible : " + $("lockerAction").textContent);
  logs.push("aucune erreur post-clic: " + (errors.length === 0));

  // Selection d'une piece non possedee : le bouton doit proposer l'achat.
  const unowned = [...w.document.querySelectorAll(".piece")]
    .find((c) => !c.classList.contains("owned") && !c.classList.contains("on"));
  if (unowned) {
    unowned.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    await wait(150);
    logs.push("piece non possedee     : " + $("lockerAction").textContent);
  }

  /* --- Code promo ---
   *
   * Le bouton « Reclamer un code » a quitte la barre de la boutique : il
   * occupait une place permanente pour un geste qu'on fait deux fois par
   * an. La fonction, elle, est intacte — elle se rejoint par la recherche.
   * Ce banc suit donc le meme chemin qu'un joueur : ouvrir la palette,
   * taper, cliquer la proposition. */
  $("palBtn").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await wait(120);
  $("palInput").value = "code";
  $("palInput").dispatchEvent(new w.Event("input", { bubbles: true }));
  await wait(120);
  const palCode = w.document.querySelector(".pal-item");
  if (palCode) palCode.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await wait(250);
  logs.push("modale code ouverte    : " + (!$("claimModal").hidden));

  $("claimInput").value = "codebidon123456789012345";
  $("claimGo").click();
  await wait(750);
  logs.push("code invalide          : " + $("claimState").textContent);

  $("claimInput").value = shopBridge.testCode;
  $("claimGo").click();
  await wait(750);
  logs.push("code valide            : " + $("claimState").textContent);
  logs.push("solde apres code       : " + $("coinsN").textContent);

  // --- Seules les capes sont visibles (voir CosmeticCatalog.pieceVisible) ---
  //
  // Un fond equipe donnait jadis son theme a la boutique (teinte + rail). Les
  // fonds — comme tout cosmetique hors cape — sont desormais masques partout :
  // la categorie « Fonds » n'est plus proposee, et la boutique ne liste que des
  // capes. On verifie ce masquage, qu'on ne peut plus declencher autrement, au
  // lieu d'un theme devenu inatteignable depuis l'interface.
  $("shopCat").value = ""; $("shopCat").dispatchEvent(new w.Event("change"));
  await wait(200);
  const cats = [...$("shopCat").options].map((o) => o.value).filter(Boolean);
  exige(cats.length > 0, "la boutique propose au moins une categorie");
  exige(cats.every((c) => c === "capes" || c === "capesart" || c === "capesanim"),
        "la boutique ne liste que des categories de capes : " + cats.join(", "));
  exige(!cats.includes("backgrounds"), "la categorie « Fonds » n'est plus proposee");
  exige($("shopGrid").children.length > 0, "la boutique montre des pieces");

  /* --- Ce que l'interface transmet a l'apercu 3D ---
   *
   * L'apercu ne retrouve l'article que si `selectLockerPiece` lui passe
   * l'IDENTIFIANT en plus de son emplacement. L'icone, elle, ne suffit plus.
   *
   * Autrefois on l'eprouvait sur un compagnon, premier cosmetique a modele.
   * Depuis que seules les capes sont visibles (voir CosmeticCatalog.pieceVisible),
   * la grille n'en montre plus : on verifie donc la meme couture sur une cape
   * illustree, qui a elle aussi un visuel a transmettre.
   *
   * Ce banc n'a pas de WebGL : on ne peut pas construire le rendu ici. Mais on
   * peut verifier la couture, et c'est la qu'une rupture serait muette —
   * `lockerShowCosmetic` est appelee dans un `try/catch` qui avale tout,
   * exactement comme le faisait `initShop` avant qu'on ne regarde.
   *
   * On pose donc un double a la place du module 3D, et on lit ce qu'il recoit.
   * Sans le troisieme argument, le launcher afficherait une icone plate sur un
   * article qui a un visuel, sans que rien ne le signale. */
  const vus = [];
  w.lockerShowCosmetic = async (icone, slot, id) => { vus.push({ icone, slot, id }); };

  $("shopCat").value = "capesart"; $("shopCat").dispatchEvent(new w.Event("change"));
  await wait(320);
  const capeArt = $("shopGrid").querySelector(".piece");
  exige(!!capeArt, "la grille filtree sur les capes illustrees n'est pas vide");
  if (capeArt) {
    exige((capeArt.querySelector(".piece-name").textContent || "").trim().length > 0,
          "la grille montre bien une cape");
    capeArt.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    await wait(200);
    const dernier = vus[vus.length - 1];
    exige(!!dernier, "l'apercu a bien ete sollicite");
    if (dernier) {
      exige(dernier.slot === "cape", "l'emplacement transmis est « cape » : " + dernier.slot);
      exige(/^capesart\.[a-z0-9]+$/.test(String(dernier.id)),
            "l'identifiant de l'article est transmis : " + dernier.id);
    }
  }
  delete w.lockerShowCosmetic;

  // --- Etat du chargeur de mods sur l'ecran Mods ---
  const modNav = w.document.querySelector('[data-go="mods"]');
  modNav.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await wait(250);
  const fs_ = $("fabricState").textContent;
  logs.push("chargeur annonce      : " + (fs_.includes("Fabric") ? "oui" : "non"));
  logs.push("compatibilite mods    : " + (fs_.includes("compatibles") ? "affichee" : "absente"));
  logs.push("bouton d'installation : " + ($("fabricAct").querySelector("button") !== null));

  // --- Ecran Shaders ---
  const shNav = w.document.querySelector('[data-go="shaders"]');
  shNav.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await wait(250);
  logs.push("packs de shaders       : " + w.document.querySelectorAll(".shader").length);
  logs.push("pack actif marque      : " + (w.document.querySelector(".shader.on") !== null));
  logs.push("pre-requis manquant    : " + ($("shaderState").textContent.includes("Sodium")));

  logs.push("champ de fond present  : " + (w.document.getElementById("bgChamp") !== null));
  logs.push("ecran de lecture       : " + (w.document.getElementById("bgScrim") !== null));
  logs.push("bloc Java, espace      : " + [...$("javaBoard").children].map(n=>n.textContent).find(t=>t.includes("Mo")));

  } catch (e) {
    // Sans cette capture, une exception dans le corps du test faisait sortir
    // le script en silence, code de retour 0 : aucune sortie, aucun echec
    // signale. Le pire comportement possible pour un banc de test.
    errors.push("scenario interrompu: " + (e && e.stack || e));
  }

  /* ORYVEN_I18N_RESTE=1 : liste ce qui est reste en francais a l'ecran apres le scenario. */
  if (process.env.ORYVEN_I18N_RESTE) {
    const vus = new Set();
    const marche = w.document.createTreeWalker(w.document.body, 4);
    for (let n = marche.nextNode(); n; n = marche.nextNode()) {
      const v = n.nodeValue.replace(/\s+/g, " ").trim();
      if (v.length > 3 && /[A-Za-z]{3}/.test(v)) vus.add(v);
    }
    fs.writeFileSync(process.env.ORYVEN_I18N_RESTE, [...vus].join("\n"));
  }

  console.log("\n--- Etat de l'interface ---");
  logs.forEach((l) => console.log("  " + l));
  console.log("\n--- Erreurs ---");
  if (errors.length) { errors.forEach((e) => console.log("  ! " + e)); process.exitCode = 1; }
  else console.log("  aucune");
})();
