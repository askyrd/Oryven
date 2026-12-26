const { montant } = require("./core/Montants");
const { app, BrowserWindow, ipcMain, screen, shell, safeStorage, session, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const net = require("net");
const https = require("https");
const crypto = require("crypto");
const { IrisInstaller } = require("./core/IrisInstaller");

const auth = require("./auth.js");
const gameLauncher = require("./launcher.js");
/* Un fichier du jeu abime ou modifie : on le dit au joueur, puis on le retelecharge (launcher.js). */
const derniereIntegrite = { detecte: 0, retelechargement: 0 };
gameLauncher.surFichierCorrompu((etape, nom) => {
  /* Une bibliotheque abimee en entraine souvent des dizaines : un message toutes les 30 s suffit. */
  const t = Date.now();
  if (t - (derniereIntegrite[etape] || 0) < 30000) return;
  derniereIntegrite[etape] = t;
  try {
    if (etape === "detecte") notifs.ajouter("systeme", "Fichier corrompu detecte.", nom, "warn");
    else notifs.ajouter("systeme", "Telechargement a nouveau...", nom, "");
  } catch { /* notifs pas encore prete */ }
});

let win;
/* Les parties en cours : processus du jeu -> { gameDir, mods } (dossiers).
 *
 * Plusieurs instances peuvent tourner ensemble (deux versions, ou deux
 * comptes). Le temps de jeu, lui, ne compte qu'UNE fois tant qu'au moins une
 * partie est ouverte : deux fenetres ne doivent pas rapporter double. */
const parties = new Map();

/* Une partie fermee PAR le launcher parce que la licence a ete revoquee : la
   sortie du processus le sait ainsi et ne la traite pas comme un plantage. */
const partiesRevoquees = new WeakSet();

/** Arrete les parties, sur l'objet ChildProcess reel (jamais un pid nu).
 *  Avec un dossier de mods : seulement celles qui s'en servent. */
function tuerParties(modsDir) {
  let tuees = 0;
  for (const [proc, p] of [...parties]) {
    if (modsDir !== undefined && p.mods !== modsDir) continue;
    try { proc.kill(); tuees++; } catch { /* deja ferme */ }
    parties.delete(proc);
  }
  return tuees;
}
let cancelAuth = false;

/* ================================================================== */
/* Configuration                                                       */
/* ================================================================== */

const DATA_DIR = path.join(app.getPath("appData"), "EverGreenClient");

/* Le dossier ou Electron range SES propres donnees, et il en contient une
   qui ne se remplace pas : « Local State », ou vit la cle avec laquelle
   safeStorage chiffre le jeton Microsoft (session.bin, ci-dessous).
   Electron nomme ce dossier d'apres le produit. Le renommage « EverGreen
   Client » -> « Oryven Client » l'aurait donc deplace : nouvelle cle,
   session.bin indechiffrable, et chaque joueur deconnecte sans un mot.
   On le fixe a son nom d'origine, avant tout acces ; le nom AFFICHE, lui,
   a change. tests/renommage-oryven-client.test.js tient cette ligne. */
app.setPath("userData", path.join(app.getPath("appData"), "EverGreen Client"));

const CFG_FILE = path.join(DATA_DIR, "config.json");
const SECRET_FILE = path.join(DATA_DIR, "session.bin");
const STATE_FILE = path.join(DATA_DIR, "window.json");
const DEFAULT_GAME_DIR = path.join(DATA_DIR, "minecraft");

/**
 * Lit la configuration.
 *
 * Un fichier illisible n'est pas efface en silence : il est mis de cote sous
 * un nom horodate. Sans cela, une coupure de courant pendant une ecriture
 * faisait repartir l'utilisateur de zero — comptes, serveurs et reglages
 * perdus sans le moindre message, et sans aucun moyen de recuperer.
 */
function readCfg() {
  if (!fs.existsSync(CFG_FILE)) return {};

  try {
    const parsed = JSON.parse(fs.readFileSync(CFG_FILE, "utf8"));
    // Un JSON valide mais qui n'est pas un objet (un tableau, un nombre)
    // ferait echouer tous les acces plus loin, de facon obscure.
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("la configuration n'est pas un objet");
    }
    return parsed;
  } catch (e) {
    console.error("Configuration illisible — mise de cote.", e.message);
    try {
      const quarantine = CFG_FILE + "." + Date.now() + ".rejete";
      fs.renameSync(CFG_FILE, quarantine);
      console.warn("Ancienne configuration conservee sous " + path.basename(quarantine));
    } catch { /* la mise de cote est un plus, pas une obligation */ }
    return {};
  }
}

/**
 * Ecrit la configuration de facon atomique.
 *
 * On ecrit a cote puis on renomme : un writeFileSync direct interrompu
 * laisse un fichier tronque, donc une configuration perdue au prochain
 * demarrage. Le renommage, lui, est atomique sur tous les systemes vises.
 */
function writeCfg(cfg) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = CFG_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, CFG_FILE);
}
let cfg = readCfg();

/* Mode hors-ligne : desactive pour tous les joueurs (19/12/2026). Un launcher
   neuf ou ancien demarre TOUJOURS en compte Microsoft ; seul un administrateur
   verifie DANS CETTE SESSION peut rebasculer en hors-ligne (cfg-set), et le
   lancement hors-ligne reste controle dans game-launch. */
delete cfg.discordPresence; /* ancien reglage : ignore, la presence Discord est automatique */

/* Sans cecite : actif par defaut (19/12/2026). Sous la potion de Cecite on ne
   voyait plus rien ; le mod retire ce noir. Pose UNE fois : un joueur qui le
   desactive ensuite garde son choix (la cle existe alors, a false). */
if (!cfg.mods || typeof cfg.mods !== "object" || Array.isArray(cfg.mods)) cfg.mods = {};
/* HUD en cartes : d'anciennes positions enregistrees (6,6 / 6,151...) sortaient les mods de leur carte. Remises a zero UNE fois
   (marqueur a part, pour ne jamais effacer ce que le joueur place ensuite). */
try {
  const marqueHud = path.join(DATA_DIR, "hud-cartes-ok");
  if (!fs.existsSync(marqueHud)) {
    if (cfg.modsHud && typeof cfg.modsHud === "object" && !Array.isArray(cfg.modsHud)) {
      for (const id of ["fps", "playtime", "invhud", "memory", "mediaplayer", "tabeditor", "togglesprint", "togglesneak", "itemcounter", "potionhud"]) {
        delete cfg.modsHud[id];
      }
      writeCfg(cfg);
    }
    fs.writeFileSync(marqueHud, "1");
  }
  /* Second passage : changer une couleur ou l'echelle du HUD enregistrait la place de la colonne
     (x = 6) comme un choix. Ramenees au coin 6,6, que le jeu lit comme « non deplace » ; la
     couleur choisie est gardee. */
  if (fs.readFileSync(marqueHud, "utf8").trim() !== "3") {
    let change = false;
    /* Les profils enregistres portent une copie des positions : les appliquer ramenerait le defaut. */
    const profils = cfg.modsProfils && typeof cfg.modsProfils === "object" ? Object.values(cfg.modsProfils) : [];
    const huds = [cfg.modsHud, ...profils.map((p) => p && p.hud)];
    for (const id of ["fps", "playtime", "invhud", "memory", "mediaplayer", "tabeditor", "togglesprint", "togglesneak", "itemcounter", "potionhud"]) {
      for (const hud of huds) {
        const p = hud && typeof hud === "object" ? hud[id] : null;
        if (p && typeof p === "object" && Math.abs(p.x - 6) <= 3 && p.y !== 6) { p.x = 6; p.y = 6; change = true; }
      }
    }
    if (change) writeCfg(cfg);
    fs.writeFileSync(marqueHud, "3");
  }
} catch { /* sans gravite : la disposition automatique reste utilisee */ }
/* Boost FPS pour tout le monde : le Performance Engine est allume d'office (le profil PvP l'est deja). */
if (cfg.mods.perfengine === undefined) { cfg.mods.perfengine = true; try { writeCfg(cfg); } catch { /* ecrit au prochain enregistrement */ } }
/* Les reperes : allumes d'office, sans quoi les touches B et N ne repondent pas. */
if (cfg.mods.waypoints === undefined) { cfg.mods.waypoints = true; try { writeCfg(cfg); } catch { /* ecrit au prochain enregistrement */ } }
/* La souris lue au capteur, comme Lunar. Le joueur choisit « Vanilla » dans les reglages du mod, ou l'eteint. */
if (cfg.mods.souris === undefined) { cfg.mods.souris = true; try { writeCfg(cfg); } catch { /* ecrit au prochain enregistrement */ } }
if (cfg.mods.noblind === undefined) { cfg.mods.noblind = true; try { writeCfg(cfg); } catch { /* ecrit au prochain enregistrement */ } }
if (cfg.authMode !== "msa" && !(!app.isPackaged && process.env.EVERGREEN_DEV_OFFLINE === "1")) {
  cfg.authMode = "msa";
}

/* ------------------------------------------------------------------ */
/* Socle metier : monnaie, temps de jeu, boutique, codes               */
/* ------------------------------------------------------------------ */

const { SaveManager } = require("./core/SaveManager");
const { SurveillanceMods } = require("./core/SurveillanceMods");
const Integrite = require("./core/Integrite");
const { CurrencyManager, PlaytimeManager } = require("./core/CurrencyManager");
const { PromoCodeManager, LocalCodeSource } = require("./core/PromoCodeManager");
const { CosmeticManager, ShopManager, requeteSure } = require("./core/ShopManager");
const { ApiManager } = require("./core/ApiManager");
const { ShaderManager } = require("./core/ShaderManager");
const { FabricInstaller, comparerVersionsLoader } = require("./core/FabricInstaller");
const Profils = require("./core/Profils");
const { Notifications } = require("./core/Notifications");
const { Media } = require("./core/Media");
const DossiersJeu = require("./core/DossiersJeu");

/* --------------------------------------------------------------------
   Notifications
   --------------------------------------------------------------------

   Le relais n'annonce rien : ni licence accordee, ni bannissement leve, ni
   credit recu. Le launcher les DECOUVRE en comparant ce qu'il voit
   maintenant a ce qu'il voyait avant. Toute la comparaison vit dans
   core/Notifications ; ici on ne fait que lui donner a voir.

   `etatVu` accumule ce que les differents appels apprennent — la licence
   vient de license-status, le solde du portefeuille, les demandes d'ami de
   friends-list. Chacun n'en connait qu'un morceau, et une observation faite
   sur un etat partiel effacerait les deux autres du repere : on garde donc
   le dernier etat connu de chaque champ et on observe l'ensemble. */
require("./core/Relais").surRelaisIndisponible(() => {
  notifs.ajouter("systeme", "Connexion impossible",
    "Les serveurs Oryven sont actuellement inaccessibles. Verifiez votre connexion puis reessayez.", "warn");
});

/* Lecteur multimedia de Windows pour le mod « Media Player » : ne demarre rien
   tant que le jeu ne demande pas l'etat. */
const media = new Media(DATA_DIR);

const notifs = new Notifications(DATA_DIR, (n) => {
  if (win && !win.isDestroyed()) win.webContents.send("notif-nouvelle", n);
});

const etatVu = { licence: null, coins: null, source: null, demandes: [] };

/* Quand le solde bouge par le fait du joueur (achat, temps de jeu, code
   promo), le launcher le porte au repere SUR LE CHAMP. La synchronisation
   periodique releve le solde du serveur ; un releve parti AVANT ce mouvement
   et traite APRES lui verrait sinon une baisse ou une hausse que rien
   n'explique. Le moment du mouvement est retenu : un releve commence avant
   lui est ignore (voir wallet-get). */
let mouvementPropreA = 0;

/** Nouveau compte, ou plus de compte : les reperes du precedent ne valent plus. */
function oublierReperes() {
  etatVu.licence = null; etatVu.coins = null; etatVu.source = null; etatVu.demandes = [];
  try { notifs.oublier(); } catch (e) { console.warn("Notifications : " + (e && e.message)); }
}

function noterMouvementPropre(coins, source, origine) {
  mouvementPropreA = Date.now();
  observerNotifs({ coins, source, origine });
}

function observerNotifs(partiel) {
  try {
    if (partiel.licence !== undefined) etatVu.licence = partiel.licence;
    if (partiel.coins !== undefined) etatVu.coins = partiel.coins;
    if (partiel.source !== undefined) etatVu.source = partiel.source;
    if (partiel.demandes !== undefined) etatVu.demandes = partiel.demandes;
    /* L'origine ne vaut que pour CE releve : elle n'est pas gardee. */
    notifs.observer(Object.assign({}, etatVu, { origine: partiel.origine || null, baisse: partiel.baisse || null }));
  } catch (e) {
    /* Une notification ratee ne doit jamais faire echouer l'action qui
       l'a declenchee : on ne perd pas un achat parce que la pastille
       n'a pas su s'allumer. */
    console.warn("Notifications : " + (e && e.message));
  }
}
const OptionsJeu = require("./core/OptionsJeu");
const LunarReglages = require("./core/LunarReglages");
const ProfilsPerf = require("./core/ProfilsPerf");
const { CosmeticInstaller } = require("./core/CosmeticInstaller");
const modelesCompagnons = require("./core/ModelesCompagnons");
const { SkinInstaller } = require("./core/SkinInstaller");
const { LocalApi } = require("./core/LocalApi");
const { createFriendsClient } = require("./core/FriendsManager");
const { DiscordRpc, activite: activiteDiscord } = require("./core/DiscordRpc");
const { createWalletClient } = require("./core/WalletManager");
const { createBankClient, droitHorsLigne } = require("./core/Banque");
const { createInvestClient } = require("./core/Invest");
const { createDgfoClient, OPERATIONS: OPERATIONS_DGFO } = require("./core/Dgfo");
const { createSocialClient, ROUTES: ROUTES_SOCIAL } = require("./core/Social");
const MAJ = require("./core/Updater");
const { preparerMiseAJour } = require("./core/MajLanceur");
const CLE_MAJ = require("./core/CleMaj");
const { createCosmeticClient } = require("./core/CosmeticRelay");
const { parseServerAddress, flatMotd } = require("./core/ServerAddress");
/* L'origine du relais vit dans UN seul fichier : elle etait ecrite neuf fois,
   dont quatre ici. Voir core/Relais.js. */
const relais = require("./core/Relais");
const promoHashes = require("./core/promo-hashes.json");

/* Migration de `apiEndpoint` au chargement.
 *
 * Le lancement d'une partie recopie l'adresse effective dans config.json
 * (voir plus bas, « Le mod lit apiEndpoint ») : chez tous ceux qui ont joue
 * du temps du Worker Cloudflare, la valeur est restee figee sur un
 * *.workers.dev supprime depuis — et une valeur presente passe avant le
 * relais par defaut. On la remet a vide (= le relais) des qu'elle ne
 * designe ni notre relais en https, ni l'API locale en bouclage (seules
 * formes que cfg-set accepte). Revue du 07/12/2026, H1. */
function apiEndpointPerime(valeur) {
  if (valeur === undefined || valeur === null || valeur === "") return false;
  if (typeof valeur !== "string") return true;
  let u;
  try { u = new URL(valeur); } catch { return true; }
  if (/\.workers\.dev$/i.test(u.hostname)) return true;
  const bouclage = u.hostname === "127.0.0.1" || u.hostname === "localhost"
                || u.hostname === "[::1]" || u.hostname === "::1";
  if (u.protocol === "http:" && bouclage) return false;
  return !(u.protocol === "https:" && u.hostname === new URL(relais.ORIGINE).hostname);
}
if (apiEndpointPerime(cfg.apiEndpoint)) {
  console.warn("apiEndpoint perime (" + cfg.apiEndpoint + ") : retour au relais par defaut.");
  cfg.apiEndpoint = "";
  try { writeCfg(cfg); } catch (e) { console.warn("Migration d'apiEndpoint non ecrite : " + e.message); }
}

/* Session de relais en cours, ou null hors ligne.
 *
 * Declaree ICI, et non a cote des fonctions qui l'affectent — elle l'etait
 * mille cinq cents lignes plus bas. Trois fermetures enregistrees bien avant
 * la lisent : `shouldAward` du temps de jeu, l'auditeur de solde, et les
 * gestionnaires IPC. Une variable `let` a une zone morte : si l'une de ces
 * fermetures tournait pendant l'evaluation du module, elle levait une
 * ReferenceError au lieu de lire `null`.
 *
 * Personne ne les appelle si tot, et c'est precisement ce qui rend le piege
 * patient : il ne tient qu'a cet ordre, qu'une ligne ajoutee plus haut
 * suffirait a rompre. Le meme piege a deja ete ferme sur `SEUIL_CREDIT` dans
 * core/Notifications.js et dans renderer/app.js ; il restait celui-ci. */
let liveSession = null;

/* Generation de session : avancee a chaque deconnexion et a chaque
   connexion. Une reprise (au demarrage, ou au clic sur Jouer) la releve
   avant ses attentes reseau et n'ecrit RIEN si elle a change entre-temps :
   sans cela, une reprise lente rouvrait la session que le joueur venait de
   fermer (revue du 07/12/2026, H3). */
let generationSession = 0;

const saveMgr = new SaveManager(DATA_DIR, console);
saveMgr.load();

const currency = new CurrencyManager(saveMgr, console);
/* Le versement local ne vaut qu'en mode hors-ligne : connecte a Microsoft,
   c'est le relais qui verse, dans le portefeuille serveur. */
const playtime = new PlaytimeManager(saveMgr, currency, console, () => !liveSession);
const cosmetics = new CosmeticManager(saveMgr, console);
const shop = new ShopManager(cosmetics, currency, saveMgr, console);
const promo = new PromoCodeManager(
  new LocalCodeSource(promoHashes.entries), saveMgr, currency, console);

/* L'adresse est relue a chaque appel : un changement dans les options prend
   effet sans redemarrer le launcher. */
/* ------------------------------------------------------------------------
 * Jeton de l'API locale
 * ------------------------------------------------------------------------
 *
 * L'API locale n'authentifiait personne. C'etait defendable tant qu'elle ne
 * portait qu'un badge de presence decoratif ; ca cesse de l'etre des qu'elle
 * accepte de MODIFIER les reglages du launcher — activer un mod, et bientot
 * depenser des pieces.
 *
 * Une route d'ecriture ouverte sur la boucle locale n'est pas fermee parce
 * qu'elle est locale : n'importe quel programme de la machine y accede, et
 * une page web peut lui poster une requete simple sans jamais pouvoir lire
 * la reponse. Le controle d'hote (api/server.js) ferme la reliaison DNS ;
 * il ne ferme pas le reste.
 *
 * D'ou un jeton, frappe a chaque demarrage et depose dans config.json — le
 * seul canal qui existe entre le launcher et le mod, celui qui porte deja
 * le jeton de presence et le pseudo.
 *
 * Ce qu'il protege reellement, dit franchement : une page web, qui ne peut
 * pas lire un fichier du disque. Il ne protege PAS d'un programme local
 * malveillant, qui lirait config.json — mais celui-la peut de toute facon
 * editer config.json directement, sans passer par l'API. Le jeton ne
 * pretend donc pas a plus que ce qu'il fait : il empeche que la seule
 * surface joignable SANS acces au disque soit une surface d'ecriture.
 *
 * Il change a chaque demarrage : un jeton fige dans le fichier survivrait a
 * une fuite du fichier. */
const localToken = require("crypto").randomBytes(32).toString("hex");

/* API de presence locale, demarree avec le launcher.
   
   Elle etait auparavant a lancer a la main, et l'adresse a renseigner dans
   les options : personne ne le faisait, donc le badge ne s'affichait jamais.
   
   Une adresse renseignee dans les options a la priorite : c'est ainsi qu'on
   pointe vers une API partagee, seule facon de voir le badge des autres
   joueurs. */
const localApi = new LocalApi(console, {
  token: localToken,
  onReglage: (id, actif) => appliquerReglageMod(id, actif),

  /* Reglages du HUD : le joueur deplace un mod ou en change la couleur EN
     JEU, le launcher retient. Le geste n'a de sens que la-bas — on place un
     compteur, et on choisit sa teinte, en regardant l'ecran de jeu. */
  onHudPosition: (id, x, y, c, e, m) => appliquerPositionHud(id, x, y, c, e, m),
  onModOption: (id, k, v) => appliquerOptionMod(id, k, v),
  onServeur: (adresse) => appliquerAjoutServeur(adresse),
  onServeurRetrait: (adresse) => appliquerRetraitServeur(adresse),

  /* Shaders : le jeu consulte et choisit, le launcher ecrit. Le mod de
     shaders lit sa configuration au DEMARRAGE — le choix vaut donc pour
     la prochaine partie, et l'ecran en jeu le dit plutot que de laisser
     croire a un effet immediat. */
  /* `installed` : un moteur de shaders est-il en place ? Iris, ou OptiFine
     ET son pont OptiFabric (1.8.9). Sans ce champ, l ecran du jeu croyait
     toujours qu aucun mod de shaders n etait installe. */
  onShaders: () => {
    const st = shaderMgr().status();
    return Object.assign({}, st, {
      installed: !!(st.irisFound || (st.optifineFound && st.optifabricFound)),
    });
  },

  /* Profils de HUD depuis l'editeur en jeu : les memes que l'onglet Mods
     (ProfilsMods), lus et ecrits ici. Le jeu relit config.json ensuite. */
  onProfilsHud: () => {
    const l = ProfilsMods.liste(cfg);
    return { active: l.actif, profiles: l.profils.map((p) => p.nom) };
  },
  onProfilHud: (action, nom) => {
    const r = action === "apply" ? ProfilsMods.appliquer(cfg, nom)
            : action === "save" ? ProfilsMods.enregistrer(cfg, nom)
            : { ok: false, error: "action inconnue" };
    if (!r.ok) return r;
    writeCfg(cfg);
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send("mods-changed", { profil: r.nom });
    }
    return { ok: true, nom: r.nom };
  },

  /* Etat des serveurs ENREGISTRES, pour l ecran multijoueur du jeu. Le jeu
     ne choisit pas qui l on interroge : la liste vient de la configuration,
     bornee a seize entrees, et chaque ping a son propre delai. */
  onStatutServeurs: async () => {
    const liste = (Array.isArray(cfg.servers) ? cfg.servers : [])
      .filter((x) => typeof x === "string" && x.length > 0 && x.length < 260).slice(0, 16);
    return Promise.all(liste.map(async (adresse) => {
      try { return Object.assign({ address: adresse }, await pingServeur(adresse)); }
      catch { return { address: adresse, ok: false, error: "Injoignable" }; }
    }));
  },
  onShaderChoix: (pack) => shaderMgr().select(pack),

  /* Boutique en jeu.
   *
   * Hors ligne, l'achat passe par le ShopManager local — le meme code que
   * le bouton de l'onglet Boutique. En mode Microsoft il partira par le
   * relais, comme aujourd'hui. Dans les deux cas c'est le launcher qui
   * decide : le jeu demande, il ne debite rien lui-meme.
   *
   * On reutilise donc les memes fonctions, sans les dupliquer : deux
   * chemins d'achat divergeraient un jour sur le prix ou sur la garde. */
  onBoutique: async () => {
    /* Meme resynchronisation que l'onglet Boutique : sans elle, l'ecran en
       jeu affiche une possession perimee — une piece retiree cote serveur y
       resterait marquee comme acquise. */
    /* Le solde se lit EN MEME TEMPS que la resynchronisation, et celle-ci a
       un budget : enchainees, les deux allers-retours au relais depassaient
       ce que l'ecran en jeu attendait, et il annoncait « launcher
       injoignable » a un launcher bien ouvert. Passe le budget, on repond
       avec le coffre local ; la resynchronisation finit en arriere-plan. */
    const solde = portefeuille();
    solde.catch(() => {});   // rejet lu plus bas par l'await : pas de « rejet non traite » entre-temps
    if (liveSession) {
      await Promise.race([
        reconcileServerCosmetics(liveSession.uuid).catch(() => {}),
        new Promise((r) => setTimeout(r, 6000)),
      ]);
    }

    /* shop.list() rend deja un tableau enrichi — owned, equipped, affordable
       y sont calcules a partir du meme coffre et du meme solde que l'onglet
       Boutique. Les recalculer ici ferait diverger les deux vues le jour ou
       la regle changerait d'un cote. */
    const items = shop.list({ sort: "name" }).map((it) => ({
      id: it.id,
      name: it.name,
      price: it.price,
      rarity: it.rarity,
      owned: it.owned === true,
      equipped: it.equipped === true,
    }));

    /* Le solde vient de la source qui fait foi, pas du solde local : en mode
       Microsoft, l'ecran en jeu annoncait sinon un solde (local, fige a zero)
       different de celui du launcher, pour le meme joueur. */
    const { balance } = await solde;
    return { coins: balance, items };
  },
  /* Le solde seul, pour la pastille du menu en jeu.
   *
   * Elle lisait `equipped.json`, ecrit une fois juste avant le lancement :
   * un chiffre fige pour toute la partie, et fige sur le portefeuille LOCAL
   * par-dessus le marche. La boutique en jeu, elle, passait par `onBoutique`
   * et montrait le vrai. Meme client, deux nombres.
   *
   * Ce rappel-ci ne resynchronise rien et ne renvoie pas le catalogue : il
   * repond au menu ce qu'il demande, un nombre. */
  onPortefeuille: async () => (await portefeuille()).balance,

  /* Le jeu ramene le launcher au premier plan, sur une page precise.
   *
   * L'ecran de boutique en jeu existe et fonctionne, mais il ne peut pas
   * montrer trois cents pieces avec leur dessin sur une grille de texte : la
   * vraie boutique est celle du launcher. Plutot que de la reconstruire en
   * moins bien, le jeu y renvoie.
   *
   * `show()` puis `focus()` : sur Windows, une fenetre reduite reste reduite
   * si l'on ne fait que la focaliser, et le joueur clique sans rien voir
   * arriver. */
  onOuvrirLauncher: (vue) => {
    if (!VUES_OUVRABLES.has(vue)) return { ok: false, error: "page inconnue" };
    if (!win || win.isDestroyed()) return { ok: false, error: "launcher ferme" };

    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    win.webContents.send("aller-a", { vue });
    return { ok: true };
  },

  /* Meme confirmation que l'onglet Boutique : un achat fait en jeu
     n'apparaissait pas dans le centre de notifications. */
  onAchat: async (id) =>
    apresChangementCosmetique(noterAchat(await acheterPiece(id)), "achat en jeu"),
  onEquiper: (id) => (cosmetics.owns(id)
    ? apresChangementCosmetique(cosmetics.equip(id), "equipement en jeu")
    : { ok: false, error: "non_possede", message: "Tu ne possedes pas cette piece." }),

  /* Le jeu ne peut pas interroger le relais lui-meme : la liste d'amis
     exige le jeton Minecraft, que seul le launcher detient et qui n'est
     jamais ecrit dans un fichier. Il demande donc ici, et on relaie. */
  onAmis: () => {
    if (!liveSession) return { ok: false, error: "aucune session Microsoft" };
    return friends.list();
  },

  /* Gerer ses amis SANS quitter la partie.
   *
   * Le jeu designe une personne par son PSEUDO, jamais par l'identifiant
   * interne de l'amitie — c'est la meme regle que pour la liste, ou ces
   * identifiants sont deja retires avant d'etre transmis. Le launcher les
   * retrouve lui-meme a partir de sa propre liste.
   *
   * Ce n'est pas une precaution decorative : le jeton local vit dans un
   * fichier que tout programme de la machine peut lire. Accepter un
   * identifiant venu du jeu ferait de ces routes un « agis sur l'amitie de
   * ton choix » ; en l'obligeant a nommer quelqu'un qui figure REELLEMENT
   * dans la liste du joueur, le pire qu'un jeton vole permette est d'agir
   * sur ses propres relations. */
  onAmiDemande: (pseudo) => {
    if (!liveSession) return { ok: false, error: "aucune session Microsoft" };
    return friends.request(pseudo);
  },

  onAmiReponse: async (pseudo, action) => {
    if (!liveSession) return { ok: false, error: "aucune session Microsoft" };
    const id = await idAmitieParPseudo(pseudo, "incoming");
    if (!id) return { ok: false, error: "demande_introuvable" };
    return friends.respond(id, action);
  },

  onAmiRetrait: async (pseudo) => {
    if (!liveSession) return { ok: false, error: "aucune session Microsoft" };
    /* Une relation peut etre acceptee ou encore en attente de l'autre cote :
       retirer doit marcher dans les deux cas, sinon annuler une demande
       envoyee par erreur obligerait a passer par le launcher. */
    const id = await idAmitieParPseudo(pseudo, "friends")
            || await idAmitieParPseudo(pseudo, "outgoing")
            || await idAmitieParPseudo(pseudo, "incoming");
    if (!id) return { ok: false, error: "relation_introuvable" };
    return friends.remove(id);
  },

  onOuvrirDossier: (quoi) => ouvrirDossierJeu(quoi),

  /* Chat d'amis depuis le jeu : memes regles et meme client que le launcher
     (core/Social.js valide la forme, le relais applique les regles). Seules
     trois operations passent, voir api/server.js. */
  onSocial: async (op, donnees) => {
    if (!liveSession) return { ok: false, error: "compte_hors_ligne", message: "Connecte-toi avec un compte Microsoft." };
    const r = await social.operation(op, donnees || {});
    if (op === "unread" && r && r.ok === true) {
      try { notifs.observerMessages(r); } catch { /* une notification ratee ne bloque pas le chat */ }
    }
    return r;
  },
  onNotifs: (apres) => Object.assign(notifs.depuis(apres), { duree_s: dureeNotifs(), position: positionNotifs() }),
  onMedia: (quoi) => (quoi === "cover" ? media.pochette() : media.etat()),
  onMediaCmd: (cmd) => media.commande(cmd),
});

/** Duree d'affichage des notifications en jeu : 8 secondes, pour tout le monde (decision du 20/12/2026, le reglage est retire de l'interface). */
function dureeNotifs() {
  return 8;
}

/** Haut a droite par defaut, comme une notification systeme. */
function positionNotifs() {
  return cfg.notifsPosition === "gauche" || cfg.notifsPosition === "centre" ? cfg.notifsPosition : "droite";
}

/**
 * Ouvre un dossier du jeu dans l'explorateur, a la demande du jeu.
 *
 * Le mod nomme, le launcher resout. C'est ce qui evite d'exposer une route
 * « ouvre ce chemin » : les chemins sont construits ici, a partir du dossier
 * de jeu configure, et jamais recus.
 */
async function ouvrirDossierJeu(quoi, versionId) {
  const gameDir = gameDirPour(versionId || null);

  /* Liste fermee. Ajouter une entree ici est un choix explicite ; il n'y a
     pas de chemin generique a detourner. */
  const DOSSIERS = {
    captures: path.join(gameDir, "screenshots"),
    mods:     dossierMods(gameDir, versionId || cfg.lastVersion),
    /* Le dossier ou deposer un pack. L'ecran Shaders en jeu ne sait
       qu'activer ce qui est deja la ; sans porte vers ce dossier, il fallait
       quitter la partie pour en ajouter un. */
    shaders:  path.join(gameDir, "shaderpacks"),
    /* Les deux dossiers que le panneau de version inventorie. Ils entrent
       ici plutot que d'etre construits cote interface : le renderer NOMME un
       dossier, il n'en decrit jamais le chemin. */
    resourcepacks: path.join(gameDir, "resourcepacks"),
    saves:    path.join(gameDir, "saves"),
    jeu:      gameDir,
    /* Les journaux du JEU : c'est la que Minecraft ecrit latest.log et ses
       rapports de plantage, et c'est ce qu'on demande quand on cherche
       pourquoi une partie s'est fermee. */
    journaux: path.join(gameDir, "logs"),
  };

  const cible = DOSSIERS[quoi];
  if (!cible) return { ok: false, error: "dossier inconnu" };

  try {
    /* Le dossier des captures n'existe pas tant qu'aucune capture n'a ete
       prise : l'ouvrir sans le creer donnerait une erreur systeme opaque
       plutot qu'une fenetre vide, qui est la bonne reponse. */
    fs.mkdirSync(cible, { recursive: true });
    /* openPath ne leve pas : il rend une chaine, vide si tout va bien. */
    const erreur = await shell.openPath(cible);
    if (erreur) return { ok: false, error: "ouverture impossible" };
    return { ok: true, path: cible };
  } catch (e) {
    console.error("Ouverture de dossier impossible :", e.message);
    return { ok: false, error: "ouverture impossible" };
  }
}

/* Par defaut, le badge passe desormais par le relais EverGreen (meme Worker
   que la licence et les amis, protocole /v1/presence + /v1/check inchange —
   voir site/plugins/oryven/src/Noyau/Relais.php) : c'est ce qui permet de voir le
   badge des AUTRES joueurs, pas seulement le sien, sans que personne n'ait
   a renseigner quoi que ce soit dans les options. Une adresse saisie
   manuellement garde la priorite ; l'API purement locale reste un dernier
   recours si le relais est injoignable. */
const SHARED_PRESENCE_URL = relais.ORIGINE;


/* Le troisieme argument est lu a CHAQUE requete, jamais capture ici : le
   jeton de presence n'existe qu'apres la connexion Microsoft, donc bien
   apres cette ligne. Voir obtenirJetonPresence(). */
const api = new ApiManager(
  () => cfg.apiEndpoint || SHARED_PRESENCE_URL || localApi.endpoint || "", console,
  () => presenceToken);

/* Identifiants du catalogue des mods, construits au premier appel :
   MOD_CATALOG est declare plus bas dans ce fichier, et ces fonctions ne
   sont appelees qu'une fois le module entierement charge. Un Set, et non un
   objet : « __proto__ » ou « constructor » n'y sont jamais presents. */
let idsDuCatalogue = null;
function modDuCatalogue(id) {
  if (!idsDuCatalogue) {
    idsDuCatalogue = new Set();
    for (const groupe of MOD_CATALOG) {
      for (const m of (groupe && Array.isArray(groupe.items)) ? groupe.items : []) {
        if (m && typeof m.id === "string") idsDuCatalogue.add(m.id);
      }
    }
  }
  return typeof id === "string" && idsDuCatalogue.has(id);
}

/**
 * Applique un reglage de mod demande DEPUIS LE JEU.
 *
 * Le launcher reste seul ecrivain de config.json : le mod demande, on
 * applique. Deux ecrivains sur un fichier dont le launcher garde une copie
 * en memoire feraient perdre au joueur, sans le moindre message, ce qu'il
 * vient de regler dans l'autre.
 *
 * L'interface est prevenue dans la foulee : un mod bascule en jeu doit se
 * voir coche dans le launcher sans qu'on ait a le rouvrir, sinon les deux
 * ecrans se contredisent et on ne sait plus lequel dit vrai.
 *
 * Rend { ok } ou { ok: false, error } — la route de l'API locale recopie ce
 * refus tel quel.
 */
function appliquerReglageMod(id, actif) {
  /* Meme validation que cfg-set : la route a deja verifie la forme, mais
     elle n'est pas le seul appelant possible, et un garde qui depend de son
     appelant n'est pas un garde. */
  if (typeof id !== "string" || !id || id.length >= 64 || !/^[a-z0-9_]+$/.test(id)) {
    return { ok: false, error: "identifiant invalide" };
  }
  if (typeof actif !== "boolean") return { ok: false, error: "etat invalide" };

  const mods = (cfg.mods && typeof cfg.mods === "object" && !Array.isArray(cfg.mods))
    ? cfg.mods : {};

  /* Un identifiant inconnu du launcher est refuse plutot qu'ajoute : sans
     cela, le jeu pourrait faire grossir config.json indefiniment avec des
     cles que rien ne lit. La liste de reference est le CATALOGUE, pas
     cfg.mods : cfg.mods ne porte que les mods deja touches dans
     l'interface, si bien qu'un mod jamais bascule ne pouvait pas etre regle
     depuis le jeu (revue du 07/12/2026, G1). */
  if (!modDuCatalogue(id)) {
    return { ok: false, error: "mod inconnu du launcher" };
  }

  if (mods[id] === actif) return { ok: true };   // rien a ecrire

  mods[id] = actif;
  cfg.mods = mods;
  writeCfg(cfg);

  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send("mods-changed", { id, enabled: actif });
  }
  return { ok: true };
}

/**
 * Retient ou une information du HUD a ete posee en jeu.
 *
 * ------------------------------------------------------------------------
 * Pourquoi le launcher garde une position qu'il n'affiche pas
 * ------------------------------------------------------------------------
 *
 * Chaque mod d'affichage porte deja un x et un y, choisis a l'ecriture du
 * mod. Rien ne permettait de les changer : un compteur pose sur un element
 * de l'interface du serveur y restait pour toujours, et le seul recours
 * etait d'eteindre le mod.
 *
 * Le placement se fait EN JEU — on juge une position en regardant l'ecran,
 * pas une liste de reglages — mais le jeu ne peut rien retenir : il relit
 * config.json a chaque demarrage et ne l'ecrit jamais. Deux ecrivains sur
 * un fichier dont le launcher garde une copie en memoire feraient perdre au
 * joueur ce qu'il vient de regler dans l'autre.
 *
 * ------------------------------------------------------------------------
 * Les bornes, et pourquoi elles sont la
 * ------------------------------------------------------------------------
 *
 * Une coordonnee arrive du jeu, donc d'un processus qu'on ne controle pas
 * entierement. Sans borne, `modsHud` accepterait des milliers d'entrees
 * absurdes et ferait grossir config.json indefiniment. On borne donc a
 * l'ecran le plus grand qu'on puisse raisonnablement rencontrer, et on
 * refuse tout identifiant que le launcher ne connait pas — meme regle que
 * pour les bascules.
 */
const HUD_MAX = 8192;

/** Blanc pur exclu : une couleur est bornee a ce qu'un canal RGB peut dire. */
const COULEUR_MAX = 0xFFFFFF;

/* L echelle du HUD EverGreen, en POURCENTS, independante de celle du jeu.
 *
 * Le HUD du mod suivait l echelle d interface de Minecraft sans rien y
 * ajouter : sur un grand ecran en echelle 3 ou 4, les compteurs devenaient
 * enormes, se chevauchaient et mangeaient le chat. Baisser l echelle du jeu
 * aurait rapetisse AUSSI le chat, le tableau des scores et la barre d objets
 * — c est-a-dire tout ce que le joueur n a pas demande a changer.
 *
 * Cinquante pour cent est le plancher lisible, cent cinquante le plafond
 * au-dela duquel on retombe sur le probleme qu on vient de corriger. */
const ECHELLE_MIN = 50;
const ECHELLE_MAX = 150;

/* Et celle des ecrans EverGreen, qui n'est pas la meme chose : elle decide
   de la taille du texte dans les menus du client, pas de celle des compteurs
   poses sur le jeu. Memes bornes que cote jeu (voir Echelle.MIN / MAX). */
const MENUS_MIN = 60;
const MENUS_MAX = 150;

/* Plancher des positions : 0, sauf le scoreboard du jeu 1.8.9, que le mod
   range par ECART a sa place d origine et qui peut donc monter ou partir a
   gauche (ScoreboardMod.positionMin). */
function plancherHud(id) {
  return id === "scoreboard" ? -HUD_MAX : 0;
}

function appliquerPositionHud(id, x, y, couleur, echelle, echelleMenus) {
  if (typeof id !== "string" || !id || id.length >= 64 || !/^[a-z0-9_]+$/.test(id)) {
    return { ok: false, error: "identifiant invalide" };
  }
  if (!Number.isInteger(x) || !Number.isInteger(y)
      || x < plancherHud(id) || y < plancherHud(id) || x > HUD_MAX || y > HUD_MAX) {
    return { ok: false, error: "position invalide" };
  }

  /* La couleur est FACULTATIVE : un mod deplace sans qu'on touche a sa
     teinte n'a pas a en envoyer une, et lui en inventer une ici ecraserait
     celle que le mod s'est choisie a l'ecriture. */
  let c = null;
  if (couleur !== undefined && couleur !== null) {
    if (!Number.isInteger(couleur) || couleur < 0 || couleur > COULEUR_MAX) {
      return { ok: false, error: "couleur invalide" };
    }
    c = couleur;
  }

  /* L echelle est HUD-WIDE, pas propre a un mod : on l accepte sur la meme
     route parce que c est le meme geste — regler sa disposition — mais on la
     range a part dans la configuration, et un mod inconnu n empeche pas de
     la poser. */
  let e = null;
  if (echelle !== undefined && echelle !== null) {
    if (!Number.isInteger(echelle) || echelle < ECHELLE_MIN || echelle > ECHELLE_MAX) {
      return { ok: false, error: "echelle invalide" };
    }
    e = echelle;
  }

  /* L'echelle des MENUS EverGreen. Elle voyage par la meme route — c'est le
     meme geste, regler les tailles — mais elle se range a part : le HUD se
     superpose au jeu, les menus le remplacent, et une seule valeur pour les
     deux obligerait a choisir entre un HUD discret et des menus lisibles. */
  let m = null;
  if (echelleMenus !== undefined && echelleMenus !== null) {
    if (!Number.isInteger(echelleMenus)
        || echelleMenus < MENUS_MIN || echelleMenus > MENUS_MAX) {
      return { ok: false, error: "echelle de menus invalide" };
    }
    m = echelleMenus;
  }

  /* Le catalogue fait reference, pas cfg.mods (voir appliquerReglageMod). */
  if (!modDuCatalogue(id)) {
    return { ok: false, error: "mod inconnu du launcher" };
  }

  const hud = (cfg.modsHud && typeof cfg.modsHud === "object" && !Array.isArray(cfg.modsHud))
    ? cfg.modsHud : {};

  const avant = hud[id];
  const couleurAvant = avant && Number.isInteger(avant.c) ? avant.c : null;
  const couleurApres = c === null ? couleurAvant : c;

  /* Rien a ecrire — mais l'echelle compte dans ce calcul. Sans elle, un
     joueur qui change SEULEMENT l'echelle, sans deplacer le bloc, voyait son
     reglage accepte puis perdu au redemarrage : la position n'avait pas
     bouge, donc rien n'etait ecrit. */
  if (avant && avant.x === x && avant.y === y && couleurAvant === couleurApres
      && (e === null || cfg.modsHudEchelle === e)
      && (m === null || cfg.modsMenusEchelle === m)) {
    return { ok: true };
  }

  /* On ne pose la clef `c` que si une couleur a ete choisie un jour : une
     entree { x, y, c: null } ferait croire a un choix de couleur nul, et le
     jeu la lirait comme telle. */
  hud[id] = couleurApres === null ? { x, y } : { x, y, c: couleurApres };
  cfg.modsHud = hud;
  if (e !== null) cfg.modsHudEchelle = e;
  if (m !== null) cfg.modsMenusEchelle = m;
  writeCfg(cfg);
  return { ok: true };
}

/* Bornes des reglages internes des mods.
 *
 * ------------------------------------------------------------------------
 * Pourquoi le launcher ne valide pas le SENS
 * ------------------------------------------------------------------------
 *
 * Un reglage est declare par le mod, pas ici : c'est lui qui sait que
 * « cote » vaut gauche, droite ou les deux, et que « facteur » tient entre
 * deux et dix. Reproduire ces regles dans le launcher donnerait deux tables
 * a tenir a jour, dont une qui derive au premier mod ajoute — le genre de
 * duplication qui ne se remarque que le jour ou elle ment.
 *
 * Le launcher retient donc des paires de chaines, et le jeu refuse a la
 * lecture ce qu'aucun mod ne reconnait (voir ModManager.option). Mais il
 * borne la FORME, parce que ce fichier est relu a chaque demarrage : sans
 * plafond, `modsOptions` grossirait sans fin a coups de cles inventees,
 * et config.json finirait par couter plus cher a lire que tout le reste.
 */
/**
 * Vrai si la chaine ne porte aucun caractere de controle.
 *
 * Teste caractere par caractere plutot que par une expression reguliere a
 * echappements : une sequence d'echappement dans un litteral traverse plusieurs couches
 * d'outillage avant d'arriver dans le fichier, et il suffit qu'une seule le
 * resolve pour qu'un octet nul reel se retrouve dans le source — ce qui
 * s'est produit en ecrivant cette fonction la premiere fois. Une comparaison
 * de codes n'a rien a perdre en chemin.
 *
 * Ces valeurs finissent dans config.json, relu a chaque demarrage : un
 * caractere de controle n'y a aucun sens comme reglage, et beaucoup de sens
 * comme moyen de brouiller un fichier qu'on relit.
 */
function sansCaractereDeControle(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return false;
  }
  return true;
}

const OPTIONS_MAX_MODS = 128;
const OPTIONS_MAX_PAR_MOD = 24;
const OPTIONS_VALEUR_MAX = 64;

/**
 * Retient un reglage interne d'un mod, a la demande du jeu.
 *
 * Meme garde que les positions : l'identifiant doit etre un mod que le
 * launcher CONNAIT. Sans elle, n'importe quel nom passerait et config.json
 * accumulerait des entrees que plus rien ne lit jamais.
 */
function appliquerOptionMod(id, cle, valeur) {
  if (typeof id !== "string" || !id || id.length >= 64 || !/^[a-z0-9_]+$/.test(id)) {
    return { ok: false, error: "identifiant invalide" };
  }
  if (typeof cle !== "string" || !cle || cle.length > 32 || !/^[a-z0-9_]+$/.test(cle)) {
    return { ok: false, error: "cle invalide" };
  }
  if (typeof valeur !== "string" || valeur.length > OPTIONS_VALEUR_MAX
      || !sansCaractereDeControle(valeur)) {
    return { ok: false, error: "valeur invalide" };
  }

  /* Le catalogue fait reference, pas cfg.mods (voir appliquerReglageMod). */
  if (!modDuCatalogue(id)) {
    return { ok: false, error: "mod inconnu du launcher" };
  }

  const toutes = (cfg.modsOptions && typeof cfg.modsOptions === "object"
                  && !Array.isArray(cfg.modsOptions)) ? cfg.modsOptions : {};

  const existant = (toutes[id] && typeof toutes[id] === "object"
                    && !Array.isArray(toutes[id])) ? toutes[id] : {};

  /* Les plafonds ne s'appliquent qu'a la CREATION : changer un reglage deja
     pose doit rester possible meme a la limite, sinon le dernier mod regle
     deviendrait le seul a ne plus pouvoir l'etre. */
  if (!Object.prototype.hasOwnProperty.call(toutes, id)
      && Object.keys(toutes).length >= OPTIONS_MAX_MODS) {
    return { ok: false, error: "trop de mods regles" };
  }
  if (!Object.prototype.hasOwnProperty.call(existant, cle)
      && Object.keys(existant).length >= OPTIONS_MAX_PAR_MOD) {
    return { ok: false, error: "trop de reglages pour ce mod" };
  }

  if (existant[cle] === valeur) return { ok: true };

  existant[cle] = valeur;
  toutes[id] = existant;
  cfg.modsOptions = toutes;
  writeCfg(cfg);
  return { ok: true };
}

/** Nombre de serveurs qu'on accepte de garder dans config.json. Meme borne
    que cfg-set (100) : a 64, une liste remplie depuis l'onglet Serveurs
    refusait tout ajout fait en jeu, avec un « liste pleine » que l'onglet
    contredisait. */
const MAX_SERVEURS = 100;

/**
 * Ajoute un serveur a la liste du launcher, a la demande du jeu.
 *
 * Le joueur devait jusqu'ici quitter sa partie, ajouter l'adresse dans
 * l'onglet Serveurs, puis relancer : trois gestes et un aller-retour pour
 * une ligne de texte. L'ecran multijoueur en jeu peut desormais l'ecrire
 * directement, dans la MEME liste — il n'y a toujours qu'un seul
 * config.json, donc aucune synchronisation a tenir.
 *
 * Rend { ok } ou { ok: false, error }, que la route recopie tel quel.
 */
function appliquerAjoutServeur(adresse) {
  if (typeof adresse !== "string") return { ok: false, error: "adresse invalide" };
  const brut = adresse.trim();
  if (!brut || brut.length > 120) return { ok: false, error: "adresse invalide" };

  /* Meme validation que l'onglet Serveurs du launcher : une adresse venue du
     jeu n'a pas droit a un controle plus indulgent que celle tapee dans
     l'interface. */
  const parsed = parseServerAddress(brut);
  if (!parsed || parsed.ok === false) {
    return { ok: false, error: (parsed && parsed.error) || "adresse invalide" };
  }

  const liste = Array.isArray(cfg.servers) ? cfg.servers.slice() : [];

  /* Doublon : on repond ok. L'adresse EST dans la liste, ce que le joueur
     voulait ; renvoyer une erreur ferait passer un souhait deja exauce pour
     un echec. */
  if (liste.some((s) => String(s).trim().toLowerCase() === brut.toLowerCase())) {
    return { ok: true, deja: true };
  }

  /* Borne : sans elle, le jeu pourrait faire grossir config.json sans fin. */
  if (liste.length >= MAX_SERVEURS) {
    return { ok: false, error: "liste de serveurs pleine" };
  }

  liste.push(brut);
  cfg.servers = liste;
  writeCfg(cfg);

  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send("servers-changed", { servers: liste });
  }
  return { ok: true };
}

/**
 * Retire un serveur de la liste, a la demande de l'ecran multijoueur en jeu.
 *
 * Le jeu ne peut retirer QUE ce qui est deja dans la liste : il envoie une
 * adresse, on cherche la meme (sans tenir compte de la casse ni des espaces,
 * comme l'ajout pour les doublons), et rien d'autre ne bouge. Une adresse
 * absente est un refus explicite, pas un succes silencieux : l'ecran en jeu
 * afficherait sinon « retire » pour un serveur qui n'a jamais ete la.
 */
function appliquerRetraitServeur(adresse) {
  if (typeof adresse !== "string") return { ok: false, error: "adresse invalide" };
  const brut = adresse.trim().toLowerCase();
  if (!brut || brut.length > 120) return { ok: false, error: "adresse invalide" };

  const liste = Array.isArray(cfg.servers) ? cfg.servers.slice() : [];
  const reste = liste.filter((s) => String(s).trim().toLowerCase() !== brut);
  if (reste.length === liste.length) return { ok: false, error: "serveur absent de la liste" };

  cfg.servers = reste;
  writeCfg(cfg);

  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send("servers-changed", { servers: reste });
  }
  return { ok: true };
}

/**
 * Le jar de mods que CE launcher embarque, ou null.
 *
 * Les jars « -sources » et « -dev » produits par Loom a cote du jar final ne
 * doivent jamais etre installes : ils ne sont pas remappes et Fabric les
 * refuserait.
 */
/* Les pages que le JEU peut demander d'ouvrir.
 *
 * Fermee, et volontairement courte : elle ne contient que ce vers quoi un
 * ecran en jeu renvoie reellement. Une liste ouverte ferait de la route
 * `/v1/launcher` un « affiche ce que je veux », et le jeton local vit dans
 * un fichier que tout programme de la machine peut lire. */
const VUES_OUVRABLES = new Set(["shop", "skins", "friends", "shaders", "mods"]);

/**
 * Le jar de mods a poser pour CETTE version de Minecraft.
 *
 * Il prenait le dernier fichier par ordre alphabetique du dossier. Cela a
 * marche tant qu'il n'y en avait qu'un ; avec l'arrivee de la 1.21.11, deux
 * jars cohabitent et « evergreen-mods-mc1.21.11-1.0.0.jar » trie APRES
 * « evergreen-mods-1.0.0.jar ». Le jar de la 1.21 serait donc parti sur la
 * 1.8.9, ou aucun de ses mixins ne s'applique : le jeu n'aurait pas demarre,
 * et rien n'aurait dit pourquoi.
 *
 * Le nom vient desormais de la table de FabricInstaller, qui est le seul
 * endroit a savoir quelle version a quel jar.
 *
 * @param {string} mcVersion
 * @returns {string|null} chemin du jar, ou null si cette version n'en a pas
 */
function jarModsEmbarque(mcVersion) {
  const nom = FabricInstaller.jarPour(mcVersion);
  if (!nom) return null;

  const chemin = path.join(__dirname, "assets", "mods", nom);
  try {
    return fs.existsSync(chemin) ? chemin : null;
  } catch {
    return null;
  }
}

/**
 * Depose le fond anime des menus (assets/fond/menu.pack) dans le dossier
 * du jeu, ou le mod le lit : <jeu>/evergreen/fond/menu.pack.
 *
 * Un seul fichier pour les deux versions de Minecraft, hors des jars : les
 * images pesent plus de trente megaoctets, et les mettre dans chaque jar
 * doublerait le launcher. La copie n'a lieu que si l'empreinte a change ;
 * elle passe par un fichier temporaire, puis un renommage, pour que le jeu
 * ne lise jamais un fichier a moitie ecrit. Un echec ne bloque rien : le
 * menu retombe sur son fond dessine.
 */
let empreinteFondMenu = null;
async function installerFondMenu(versionId) {
  try {
    const source = path.join(__dirname, "assets", "fond", "menu.pack");
    if (!fs.existsSync(source)) return;
    if (!empreinteFondMenu) {
      empreinteFondMenu = crypto.createHash("sha256")
        .update(await fs.promises.readFile(source)).digest("hex");
    }
    const dossier = path.join(gameDirPour(versionId || null), "evergreen", "fond");
    const cible = path.join(dossier, "menu.pack");
    const marque = path.join(dossier, "menu.pack.sha256");
    let dejaLa = false;
    try {
      dejaLa = fs.existsSync(cible)
        && fs.readFileSync(marque, "utf8").trim() === empreinteFondMenu
        && fs.statSync(cible).size === fs.statSync(source).size;
    } catch { dejaLa = false; }
    if (dejaLa) return;
    await fs.promises.mkdir(dossier, { recursive: true });
    const tmp = cible + ".tmp";
    /* Lecture puis ecriture, pas copyFile : la source vit sous app.asar,
       et c est la lecture que l archive redirige vers app.asar.unpacked. */
    await fs.promises.writeFile(tmp, await fs.promises.readFile(source));
    await fs.promises.rename(tmp, cible);
    await fs.promises.writeFile(marque, empreinteFondMenu);
  } catch (e) {
    console.warn("Fond anime des menus non installe : " + (e && e.message));
  }
}

/**
 * Remplace un jar EverGreen qui n'est pas le notre par le notre.
 *
 * ------------------------------------------------------------------------
 * Pourquoi reparer plutot que bloquer
 * ------------------------------------------------------------------------
 *
 * Le controle refusait de lancer et renvoyait le joueur vers l'onglet Mods,
 * « reinstalle-le ». C'etait demander a la main un geste que le launcher
 * sait faire seul : il EMBARQUE ce jar, il en connait l'empreinte, et il
 * possede deja le code qui l'installe.
 *
 * Le cas normal est d'ailleurs le plus benin des deux : le launcher vient
 * d'etre mis a jour, le jar du dossier de jeu date de la version
 * precedente. Bloquer la partie pour cela revient a punir le joueur d'avoir
 * accepte une mise a jour.
 *
 * Et dans le cas malveillant — un killaura.jar renomme — ecraser est
 * exactement la bonne reaction : on ne fait pas confiance au fichier, on le
 * REMPLACE par le notre. La garantie ne faiblit donc pas ; c'est le refus
 * qui devient inutile.
 *
 * On le DIT quand meme. Remplacer en silence un fichier que quelqu'un a
 * pose serait surprenant, et l'information compte si le remplacement se
 * repete a chaque lancement — signe que quelque chose le repose.
 */
function reparerJarMods(gameDir, noms, mcVersion) {
  /* La version est indispensable : reposer le jar de la 1.8.9 dans une
     installation 1.21 (ou l'inverse) « reparerait » l'installation en la
     cassant plus surement encore. */
  const jar = jarModsEmbarque(mcVersion);
  if (!jar) {
    return { ok: false, motif: "aucun jar embarque dans assets/mods" };
  }

  const r = new FabricInstaller(gameDir, console).installMods(jar, mcVersion);
  if (!r.ok) return { ok: false, motif: r.error || "copie impossible" };

  console.warn("Jar de mods remplace (" + noms.join(", ") + ") par "
               + path.basename(jar));
  return { ok: true, jar: path.basename(jar), remplaces: noms };
}

/* Construit a la demande : le dossier de jeu est modifiable dans les
   options, et un gestionnaire garde en cache un chemin qui pourrait ne plus
   etre le bon. */
/**
 * Le dossier de jeu REELLEMENT employe, pour une version donnee.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ceci repare
 * ------------------------------------------------------------------------
 *
 * Les profils ont rendu le dossier de jeu propre a chaque version. Mais
 * cinq endroits ont continue de lire le dossier GLOBAL, alors que
 * `lancerPartie` lance le jeu dans celui du profil. Des qu'une version
 * recevait son propre dossier — ce que les profils existent precisement
 * pour permettre — le launcher ecrivait d'un cote et le jeu lisait de
 * l'autre.
 *
 * Les consequences allaient du gene au fatal :
 *
 *   - les cosmetiques (equipped.json, capes/active.png) partaient dans un
 *     dossier que le jeu ne lisait jamais : cape equipee, cape invisible,
 *     et aucun message nulle part ;
 *   - LegacyFabric et le jar de mods s'installaient au meme mauvais
 *     endroit, si bien que le jeu demarrait en VANILLA — ni menu EverGreen,
 *     ni badge de presence, ni aucun mod ;
 *   - « ouvrir le dossier » montrait un dossier sans rapport, et l'audit de
 *     securite analysait les mods d'une autre installation.
 *
 * Tout cela sans une seule erreur : les deux chemins existent, les deux
 * ecritures reussissent, elles ne parlent simplement pas du meme endroit.
 *
 * Un seul point de resolution, donc, et il prend la version en argument.
 * Sans version — un ecran qui n'en vise aucune — on retombe sur la version
 * choisie, puis sur le reglage global.
 */
function gameDirPour(versionId) {
  const v = versionId || cfg.lastVersion || null;
  if (v) {
    try {
      const r = Profils.reglages(cfg, v);
      if (r && r.gameDir) return r.gameDir;
    } catch { /* profil illisible : le reglage global fera l'affaire */ }
  }
  return cfg.gameDir || DEFAULT_GAME_DIR;
}

function cosmeticInst(gameDir) {
  return new CosmeticInstaller(
    gameDir || gameDirPour(null),
    path.join(__dirname, "assets", "cosmetics"), cosmetics, console, currency);
}

/* -------------------------------------------------------------------------
   Les cosmetiques, PENDANT la partie
   ------------------------------------------------------------------------- */

/**
 * Le dossier de jeu de la partie en cours, ou null s'il n'y en a pas.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ceci repare
 * ------------------------------------------------------------------------
 *
 * `equipped.json`, les trois `active.png` et `catalogue.json` etaient ecrits
 * UNE fois, juste avant le lancement. Apres cela le launcher tenait sa
 * sauvegarde a jour et laissait ces fichiers tels quels : le jeu lisait des
 * fichiers que plus personne ne mettait a jour.
 *
 * Consequence observable : on equipe une cape — en jeu par la boutique, ou
 * dans le launcher en basculant pendant la partie — l'ecran confirme, la
 * sauvegarde est juste, et le personnage porte toujours l'ancienne jusqu'au
 * prochain lancement. La confirmation etait exacte et le resultat invisible,
 * ce qui est la forme de defaut la plus couteuse.
 *
 * Le commentaire du lancement documente deja ce meme defaut dans sa version
 * SPATIALE — « les passer au dossier global ecrivait la cape dans un endroit
 * que le jeu ne regardait jamais ». Il revenait ici dans sa version
 * TEMPORELLE : le bon dossier, mais une seule fois.
 */
const dossiersCosmetiquesEnJeu = new Set();

/**
 * Reecrit ce que le jeu lit, pour qu'un changement prenne effet tout de
 * suite.
 *
 * Ne fait rien hors partie : le lancement ecrira ces fichiers de toute
 * facon, et les ecrire d'avance dans un dossier qu'on s'apprete peut-etre a
 * changer n'apporterait rien.
 *
 * L'ecriture est atomique du cote de l'installateur (fichier temporaire puis
 * renommage), donc sans risque pour un jeu qui lirait au meme instant — le
 * mod y verra soit l'ancien contenu, soit le nouveau, jamais un fichier a
 * moitie ecrit. Il regarde la date du fichier une fois par seconde et relit
 * de lui-meme : rien a lui signaler.
 */
async function rafraichirCosmetiquesEnJeu(quoi) {
  if (!dossiersCosmetiquesEnJeu.size) return;

  /* Le MEME solde que celui qu'ecrit le lancement.
   *
   * `write()` sans solde retombe sur le portefeuille local, et reecrire le
   * fichier aurait alors remplace le solde du relais par le local : un achat
   * en jeu aurait fait BAISSER le nombre affiche vers une valeur figee. */
  let solde = null;
  try {
    solde = (await portefeuille()).balance;
  } catch (e) {
    /* Relais muet : l'installateur retombe sur le solde local, exactement
       comme au lancement dans le meme cas. */
  }

  try {
    for (const dossier of dossiersCosmetiquesEnJeu) cosmeticInst(dossier).write(solde);
    console.log("Cosmetiques reecrits pour la partie en cours (" + quoi + ").");
  } catch (e) {
    /* Un echec d'ecriture ne doit pas faire echouer l'action : la piece EST
       equipee du point de vue du launcher, et le prochain lancement la
       posera. Seul l'effet immediat est perdu. */
    console.warn("Cosmetiques non reecrits (" + quoi + ") : " + (e && e.message));
  }
}

/**
 * A envelopper autour de TOUTE action qui change l'equipement.
 *
 * Quatre chemins le changent — la boutique du launcher, l'equipement et le
 * retrait dans l'interface, et la boutique en jeu — et c'est quatre
 * occasions d'oublier. Les envelopper tous donne une forme reconnaissable,
 * qu'un test peut reclamer a chaque nouveau chemin.
 */
function apresChangementCosmetique(resultat, quoi) {
  if (resultat && resultat.ok === true) {
    /* SANS attendre. La reponse au joueur ne doit pas dependre d'un
       aller-retour vers le relais : il a clique sur « equiper », pas sur
       « consulter mon solde ». Le mod regarde la date du fichier une fois
       par seconde et le verra de lui-meme. */
    rafraichirCosmetiquesEnJeu(quoi).catch((e) =>
      console.warn("Cosmetiques non reecrits (" + quoi + ") : " + (e && e.message)));
  }
  return resultat;
}

/* Le solde change aussi tout seul, au fil du temps de jeu. L'interface doit
   l'apprendre sans avoir a interroger en boucle. */
currency.onChange((balance, delta, reason) => {
  /* Le portefeuille LOCAL ne fait foi qu'hors ligne.
   *
   * En mode Microsoft, la pastille montre le solde SERVEUR — c'est tout
   * l'objet de `portefeuille()` et d'`annoncerSolde()`. Pousser le solde
   * local ici l'ecraserait : vingt-huit coins a la place de quinze mille,
   * exactement le defaut que ces deux fonctions existent pour fermer.
   *
   * Le cas ne se presentait pas : hors ligne, `PlaytimeManager` verse en
   * local et la condition est vraie ; en ligne il ne verse plus rien, et les
   * codes promo passent par le relais. Le premier credit local a session
   * vivante est le remboursement d'un achat hors ligne efface par la
   * reconciliation (voir `shop.retirer`) — il serait arrive droit sur la
   * pastille.
   *
   * On se tait, et ce silence est le bon : ce qui a change est le
   * portefeuille hors ligne, qui n'est pas a l'ecran. L'interface l'apprend
   * par le message de resynchronisation, qui dit le montant rendu. */
  if (liveSession) return;

  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send("coins-changed", { balance, delta, reason });
  }
});

/* --- Jeton de rafraichissement chiffre par l'OS (DPAPI / Keychain) --- */
function saveSecret(refreshToken) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (safeStorage.isEncryptionAvailable()) {
      fs.writeFileSync(SECRET_FILE, safeStorage.encryptString(refreshToken), { mode: 0o600 });
      cfg.secretEncrypted = true;
    } else {
      // Pas de chiffrement OS disponible : on refuse d'ecrire en clair.
      cfg.secretEncrypted = false;
      if (fs.existsSync(SECRET_FILE)) fs.unlinkSync(SECRET_FILE);
    }
    writeCfg(cfg);
  } catch (e) { console.error("Sauvegarde du jeton impossible :", e.message); }
}
/* Trois raisons tres differentes de ne pas rendre de jeton, longtemps
   confondues dans un meme `catch { return null }` : fichier absent (jamais
   connecte), chiffrement du systeme indisponible, ou dechiffrement refuse
   (fichier ecrit par une autre installation, profil Windows change,
   fichier tronque). Seule la troisieme est une anomalie, et c'est
   precisement celle qui ne laissait aucune trace — le launcher affichait
   « Session Microsoft absente » sans autre explication. */
function loadSecret() {
  if (!fs.existsSync(SECRET_FILE)) return null;
  if (!safeStorage.isEncryptionAvailable()) {
    console.error("Reprise de session : chiffrement du systeme indisponible.");
    return null;
  }
  try {
    return safeStorage.decryptString(fs.readFileSync(SECRET_FILE));
  } catch (e) {
    console.error("Reprise de session : jeton illisible — " + e.message);
    return null;
  }
}
/**
 * Efface le jeton de rafraichissement du disque. Rend `false` si le fichier
 * est toujours la.
 *
 * L'echec etait avale en silence. Or ce jeton est ce qui permet de reprendre
 * la session sans mot de passe : quand un joueur demande a se deconnecter —
 * sur une machine partagee, typiquement — et que la suppression echoue
 * (fichier verrouille par un antivirus, droits refuses), le launcher
 * affichait « deconnecte » avec le jeton toujours en place.
 *
 * Il reste chiffre par safeStorage, et le compte est retire de config.json
 * donc il ne sert a rien en l'etat. Mais « je t'ai obei » quand on n'a pas
 * obei n'est pas une reponse acceptable : on le dit.
 */
function clearSecret() {
  try {
    if (fs.existsSync(SECRET_FILE)) fs.unlinkSync(SECRET_FILE);
    return true;
  } catch (e) {
    console.error("Suppression du jeton de session impossible :", e.message);
    return false;
  }
}

/* ================================================================== */
/* Fenetre                                                             */
/* ================================================================== */

function loadState() { try { return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")); } catch { return null; } }
function saveState() {
  if (!win || win.isDestroyed()) return;
  try {
    const full = win.isFullScreen(), max = win.isMaximized();
    const b = (full || max) ? win.getNormalBounds() : win.getBounds();
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: max, fullscreen: full }));
  } catch {
    /* Volontairement muet, et c est le seul endroit du launcher ou ce soit
       vrai sans l ecrire.

       Cette fonction tourne a chaque redimensionnement, amortie a 400 ms, et
       une fois de plus a la fermeture. Journaliser un disque plein y
       remplirait le fichier de log pendant qu on etire la fenetre, pour une
       consequence qui tient en une phrase : au prochain lancement, la fenetre
       reprend sa taille par defaut. Rien de ce que le joueur a fait n est
       perdu. */
  }
}
function isOnScreen(st) {
  if (!st || st.x === undefined) return false;
  return screen.getAllDisplays().some((d) => {
    const w = d.workArea;
    return st.x < w.x + w.width && st.x + st.width > w.x && st.y < w.y + w.height && st.y + st.height > w.y;
  });
}

/* ------------------------------------------------------------------ */
/* Fenetre de chargement                                               */
/* ------------------------------------------------------------------ */

/*
 * Le launcher s'ouvrait aussitot, puis passait trois ou quatre secondes a
 * remplir ses cases : solde, version, joueurs en ligne, compte. Il avait
 * l'air pret et ne l'etait pas.
 *
 * Une petite fenetre « Chargement / Verification des mises a jour »
 * s'affiche desormais d'abord. Ce n'est PAS un delai : pendant qu'elle est
 * la, la reprise de session, la version publiee et le compteur en ligne sont
 * deja en route (lancerRepriseDuDemarrage, precharger), et la page principale
 * se construit, cachee. Elle disparait des que l'interface annonce qu'elle a
 * ses donnees.
 *
 * Une seule borne, un maximum, pour qu'un reseau mort n'enferme jamais le
 * joueur derriere
 *    l'ecran de chargement. Passe ce delai, le launcher s'ouvre avec ce
 *    qu'il a, et finit de charger sous ses yeux comme avant.
 */
/* Il y avait aussi un MINIMUM de 700 ms : la fenetre prete restait cachee
   pour ne pas « clignoter ». C'etait un delai invente — le joueur attendait
   une page deja chargee. Retire : elle s'affiche des qu'elle est prete. */
const CHARGEMENT_MAX_MS = 8000;

let fenetreChargement = null;
let etatInitial = null;
let principaleAffichee = false;

function creerFenetreChargement() {
  fenetreChargement = new BrowserWindow({
    width: 380, height: 210,
    frame: false, resizable: false, maximizable: false, minimizable: false,
    fullscreenable: false, movable: true, center: true, show: false,
    skipTaskbar: false, alwaysOnTop: false,
    title: "Oryven Client",
    backgroundColor: "#0D0D0E",
    webPreferences: {
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      webviewTag: false, spellcheck: false,
    },
  });
  fenetreChargement.loadFile(path.join(__dirname, "renderer", "chargement.html"));
  fenetreChargement.once("ready-to-show", () => {
    if (fenetreChargement && !fenetreChargement.isDestroyed() && !principaleAffichee) {
      fenetreChargement.show();
    }
  });
  fenetreChargement.webContents.on("will-navigate", (e) => e.preventDefault());
  fenetreChargement.on("closed", () => {
    fenetreChargement = null;
    /* Fermee par le joueur (Alt+F4) avant la fin : on n'abandonne pas le
       lancement, on montre le launcher tel qu'il est. */
    if (!principaleAffichee) afficherPrincipale();
  });

  setTimeout(() => afficherPrincipale(), CHARGEMENT_MAX_MS);
}

/** Montre la fenetre principale et retire celle de chargement. Une seule fois. */
function afficherPrincipale() {
  if (principaleAffichee || !win || win.isDestroyed()) return;
  principaleAffichee = true;

  const st = etatInitial;
  if (st && st.fullscreen) win.setFullScreen(true);
  else if (st && st.maximized) win.maximize();
  win.show();
  win.focus();

  if (fenetreChargement && !fenetreChargement.isDestroyed()) fenetreChargement.destroy();
  fenetreChargement = null;
}

ipcMain.on("interface-prete", (e) => {
  if (!win || win.isDestroyed() || e.sender !== win.webContents) return;
  afficherPrincipale();
});

function createWindow() {
  const st = loadState();
  const work = screen.getPrimaryDisplay().workAreaSize;

  const opts = {
    width: st ? st.width : Math.min(1240, work.width - 120),
    height: st ? st.height : Math.min(760, work.height - 120),
    minWidth: 900, minHeight: 560,
    resizable: true, maximizable: true, fullscreenable: true,
    // La couleur que la fenetre peint AVANT la page : le --bg de style.css,
    // sinon un eclair d'une autre teinte a chaque ouverture et a chaque
    // redimensionnement. tests/palette-commune.test.js compare les deux.
    frame: false, backgroundColor: "#0D0D0E", show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,      // interface isolee du contexte Node
      nodeIntegration: false,      // aucun require() cote interface

      /* Bac a sable du systeme d'exploitation, pas seulement d'Electron.
       *
       * Il etait a false, avec pour justification « requis pour le preload
       * avec require ». C'etait faux : un preload sous bac a sable a bien
       * acces a require("electron"), et preload.js ne demande rien d'autre
       * — ni fs, ni path, ni process. La contrainte invoquee n'existait
       * pas ; seul le cout de la verifier l'avait fait accepter.
       *
       * Ce que cela change : contextIsolation et nodeIntegration:false
       * empechent l'interface d'ATTEINDRE Node. Le bac a sable, lui,
       * suppose qu'elle y arrive quand meme — par une faille du moteur de
       * rendu, seule voie serieuse restante — et l'enferme alors dans un
       * processus prive de syscalls. C'est la difference entre « on a
       * ferme toutes les portes » et « meme entre, on ne fait rien ».
       *
       * Rien ici ne s'y oppose : tout ce que fait l'interface passe deja
       * par des messages IPC valides cote principal. */
      sandbox: true,
      webviewTag: false,
      enableBlinkFeatures: "",
      spellcheck: false,
    },
  };
  if (isOnScreen(st)) { opts.x = st.x; opts.y = st.y; }

  win = new BrowserWindow(opts);
  win.loadFile(path.join(__dirname, "renderer", "index.html"));

  /* La fenetre principale reste cachee tant que l'interface n'a pas dit
     qu'elle etait prete (`interface-prete`), c'est-a-dire tant que compte,
     solde, licence, version et joueurs en ligne ne sont pas charges. La
     fenetre de chargement occupe l'ecran pendant ce temps. */
  etatInitial = st;

  const notify = () => win && !win.isDestroyed() &&
    win.webContents.send("win-state", { maximized: win.isMaximized(), fullscreen: win.isFullScreen() });
  ["maximize", "unmaximize", "enter-full-screen", "leave-full-screen"].forEach((e) => win.on(e, notify));

  let t = null;
  const deb = () => { clearTimeout(t); t = setTimeout(saveState, 400); };
  win.on("resize", deb); win.on("move", deb); win.on("close", saveState);

  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F11") { win.setFullScreen(!win.isFullScreen()); event.preventDefault(); }
    if (input.key === "Escape" && win.isFullScreen()) { win.setFullScreen(false); event.preventDefault(); }
  });

  /* --- Verrous de navigation : l'interface ne peut pas partir ailleurs --- */
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-attach-webview", (e) => e.preventDefault());
}

/* ================================================================== */
/* Filet de securite du processus principal                            */
/* ================================================================== */

/*
 * Ce que fait Node quand personne n'attrape.
 *
 * Depuis Node 15, une promesse rejetee que personne ne rattrape TERMINE le
 * processus. Dans un launcher Electron, cela veut dire : la fenetre
 * disparait, d'un coup, sans message, sans journal, au milieu de ce que le
 * joueur etait en train de faire. Du point de vue de l'utilisateur, le
 * programme n'a pas plante — il s'est evapore. Et il n'y a rien a nous
 * envoyer pour comprendre.
 *
 * Chaque tache de fond a bien son propre catch aujourd'hui : l'annonce de
 * presence, la sauvegarde, l'API locale. Ce filet ne les remplace pas et
 * n'excuse pas de s'en passer. Il couvre le chemin qu'on aura oublie —
 * celui qui n'existe pas encore, ou celui qu'une future modification
 * decouvrira.
 *
 * Les deux cas ne se traitent pas pareil :
 *
 *  - un REJET non rattrape laisse le processus dans un etat parfaitement
 *    sain. Rien ne justifie de tuer le launcher : on note et on continue.
 *
 *  - une EXCEPTION non rattrapee, elle, interrompt une pile au milieu de
 *    son travail. Ce qu'elle laisse derriere n'est pas fiable. On note, on
 *    tente d'enregistrer ce qui peut l'etre, et on s'arrete : continuer
 *    risquerait d'ecrire des donnees a moitie modifiees.
 */

const CRASH_LOG = path.join(DATA_DIR, "erreurs.log");

/** Taille au-dela de laquelle le journal repart de zero. */
const CRASH_LOG_MAX = 256 * 1024;

function noterIncident(genre, erreur) {
  const quand = new Date().toISOString();
  const detail = (erreur && (erreur.stack || erreur.message)) || String(erreur);
  const ligne = "[" + quand + "] " + genre + "\n" + detail + "\n\n";

  // La console d'abord : c'est le seul canal qui marche a coup sur, y
  // compris si le disque est plein ou le dossier illisible.
  console.error(genre + " —", detail);

  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    /* Journal borne. Sans borne, une erreur qui se repete en boucle — un
       minuteur qui echoue toutes les quelques secondes, typiquement —
       remplit le disque du joueur en une nuit. */
    try {
      if (fs.statSync(CRASH_LOG).size > CRASH_LOG_MAX) fs.unlinkSync(CRASH_LOG);
    } catch { /* pas encore de journal : rien a faire */ }
    fs.appendFileSync(CRASH_LOG, ligne);
  } catch {
    /* Le filet de securite ne doit jamais etre lui-meme une source de
       panne : si on ne peut pas ecrire, la console a deja recu le message. */
  }

  // Et dans le journal visible du launcher, si une fenetre existe encore.
  try {
    if (win && !win.isDestroyed()) {
      win.webContents.send("game-log", "[Oryven] " + genre + " : " + detail.split("\n")[0]);
    }
  } catch { /* fenetre en cours de destruction */ }
}

process.on("unhandledRejection", (raison) => {
  noterIncident("Promesse rejetee sans rattrapage", raison);
});

process.on("uncaughtException", (e) => {
  noterIncident("Exception non rattrapee", e);

  /* Ce qui peut encore etre sauve, avant de partir. Chacun sous son
     propre try : un enregistrement qui echoue ne doit pas empecher les
     suivants — c'est le dernier moment ou ils peuvent s'executer. */
  try { playtime.stop(); } catch { /* les dernieres minutes de jeu, pas la partie */ }
  try { saveMgr.flush(); } catch { /* l ecriture differee ; le disque garde l avant-derniere */ }
  try { tuerParties(); } catch { /* le jeu survit au launcher : genant, pas destructeur */ }

  app.exit(1);
});

/* ================================================================== */
/* Durcissement global                                                 */
/* ================================================================== */

app.whenReady().then(async () => {
  /* Une seconde instance ne fait RIEN. app.quit() ne l'arrete pas sur le
     champ : sans ce retour, elle demarrait sa propre API locale et ecrivait
     SON jeton dans config.json — la partie lancee par la premiere instance
     recevait alors des 401 (boutique vide, amis vides) jusqu'au prochain
     lancement. */
  if (!instanceUnique) return;
  /* Sans attendre : si l'API tarde ou echoue, le launcher s'ouvre quand
     meme. Le badge est une decoration, il ne conditionne rien.

     Le `await` qui se trouvait ici disait le contraire de ce commentaire :
     tant que l'API n'avait pas repondu, createWindow() n'etait jamais
     atteint. Une API qui ne rend jamais la main donnait donc un launcher
     sans la moindre fenetre, ni le moindre message — le processus tournait,
     l'utilisateur ne voyait rien. L'adresse est relue a chaque appel, un
     demarrage plus tardif est donc sans consequence. */
  Promise.resolve()
    .then(() => localApi.start())
    .then(() => {
      /* L'adresse et le jeton sont ecrits DES que l'API ecoute, et plus
         seulement a la preparation d'une partie.
       *
       * Le jeton change a chaque demarrage du launcher. Tant qu'il n'etait
       * pose qu'au lancement d'une partie, la configuration gardait celui
       * d'une session precedente : tout ce qui la lisait — le jeu, un outil
       * de diagnostic — frappait une porte fermee et recevait 401. Or les
       * ecrans en jeu traduisent ce 401 en « vide », si bien qu'une boutique
       * sans articles et un launcher qui ne reconnait plus personne se
       * ressemblent trait pour trait.
       *
       * Ecrire ici coute une comparaison et supprime la fenetre pendant
       * laquelle le fichier ment. */
      if (!localApi.endpoint) return;
      if (cfg.localApi === localApi.endpoint && cfg.localToken === localToken) return;
      cfg.localApi = localApi.endpoint;
      cfg.localToken = localToken;
      writeCfg(cfg);
    })
    .catch(() => { /* signale par LocalApi */ });

  /* Politique de securite du contenu : aucun script distant, aucune eval.

     Doit rester identique a la balise <meta> de renderer/index.html. Les deux
     s'appliquent ensemble et le navigateur retient leur INTERSECTION : une
     source autorisee ici mais absente de la balise reste bloquee. C'est ce
     qui privait le viseur 3D du skin du joueur — `blob:` et `worker-src`
     manquaient ici, les domaines de skins manquaient la-bas. */
  session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
    cb({
      responseHeaders: Object.assign({}, details.responseHeaders, {
        "Content-Security-Policy": [
          "default-src 'none';",
          "script-src 'self';",
          "style-src 'self';",
          "font-src 'self';",
          "img-src 'self' data: blob: https://crafatar.com https://mc-heads.net https://textures.minecraft.net;",
          "media-src 'self';",
          "worker-src blob:;",
          "connect-src 'none';",
          "form-action 'none';",
          "frame-ancestors 'none';",
          "base-uri 'none';",
        ].join(" "),
      }),
    });
  });

  /* Aucune permission navigateur accordee (camera, micro, geoloc, notifications...) */
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  /* D'abord la petite fenetre, puis tout ce qui prend du temps EN MEME
     TEMPS : reprise de session, version publiee, joueurs en ligne, et la
     page principale qui se construit cachee. */
  creerFenetreChargement();
  lancerRepriseDuDemarrage();
  precharger("version-check", verifierVersion);
  precharger("en-ligne", lireEnLigne);
  createWindow();
});

app.on("web-contents-created", (_e, contents) => {
  contents.on("will-navigate", (e) => e.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
});

app.on("window-all-closed", () => {
  /* Sur macOS, fermer la fenetre ne quitte pas l'application : before-quit
     ne se declenche donc pas, et la progression de la session en cours
     serait perdue si l'utilisateur ne quitte jamais explicitement.
     On enregistre ici aussi — flush() ne fait rien s'il n'y a rien a ecrire. */
  playtime.stop();
  api.stop();
  saveMgr.flush();

  if (process.platform !== "darwin") app.quit();
});
app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    principaleAffichee = false;
    createWindow();
    /* Plus de fenetre de chargement a ce stade : on montre des que la page
       est peinte, comme avant. */
    win.once("ready-to-show", () => afficherPrincipale());
  }
});
app.on("before-quit", () => {
  try { media.arreter(); } catch { /* rien a arreter */ }
  /* .kill() sur l'objet ChildProcess lui-meme, pas process.kill(pid) : Node
     sait deja si ce processus precis s'est termine (son gestionnaire interne
     devient nul) et n'envoie alors aucun signal a personne. Un pid nu, lui,
     reste un numero — rien ne garantit qu'il designe encore CE processus au
     moment ou ce code s'execute. */
  try { tuerParties(); } catch { /* idem : le jeu reste ouvert seul */ }
  // Le temps de jeu est enregistre par lots pour epargner le disque ; sans
  // cette ecriture finale, la derniere poignee de minutes serait perdue.
  playtime.stop();
  api.stop();
  localApi.stop();
  try { discord.fermer(); } catch { /* idem */ }
  saveMgr.flush();
});

/* Une seule instance */
const instanceUnique = app.requestSingleInstanceLock();
if (!instanceUnique) app.quit();
app.on("second-instance", () => {
  /* Pendant le chargement, la fenetre principale est encore cachee :
     c'est la fenetre de chargement qu'on ramene devant. */
  if (!principaleAffichee && fenetreChargement && !fenetreChargement.isDestroyed()) {
    fenetreChargement.focus();
    return;
  }
  if (win) { win.restore(); win.focus(); }
});

/* ================================================================== */
/* IPC : fenetre                                                       */
/* ================================================================== */

ipcMain.on("win-min", () => win && win.minimize());
ipcMain.on("win-close", () => win && win.close());
ipcMain.on("win-max", () => {
  if (!win) return;
  if (win.isFullScreen()) return win.setFullScreen(false);
  win.isMaximized() ? win.unmaximize() : win.maximize();
});
ipcMain.on("win-size", (_e, preset) => {
  if (!win) return;
  if (typeof preset !== "string") return;
  if (win.isFullScreen()) win.setFullScreen(false);
  if (win.isMaximized()) win.unmaximize();
  if (preset === "maximized") return win.maximize();
  if (preset === "fullscreen") return win.setFullScreen(true);
  const work = screen.getPrimaryDisplay().workAreaSize;
  const sizes = { small: [1000, 640], medium: [1240, 760], large: [1500, 900] };
  const s = sizes[preset] || sizes.medium;
  win.setSize(Math.min(s[0], work.width - 40), Math.min(s[1], work.height - 40));
  win.center();
});

/* ================================================================== */
/* IPC : configuration (liste blanche de cles)                          */
/* ================================================================== */

/* Ce que le renderer a le droit d ecrire dans config.json.
 *
 * Cette liste est une PROMESSE : une clef qui y figure peut etre ecrite,
 * sera validee, et sera relue. Elle ne promet pas qu une clef soit LUE par
 * quelque chose — et c est la ou elle mentait. « bgMode » y figurait,
 * publicCfg la renvoyait a l interface avec « photo » par defaut, et RIEN,
 * dans tout le depot, ne la consommait : ni main.js, ni les modules, ni
 * l interface, ni aucun des deux arbres de mods. Un seul fond existe
 * (#bgChamp), il n y a pas de second mode vers lequel basculer.
 *
 * Elle a ete retiree plutot que cablee : inventer ici un choix de fond
 * serait une decision d interface, pas une correction. Voir
 * tests/pont-config.test.js, qui refuse desormais toute clef sans consommateur. */
const ALLOWED_KEYS = new Set([
  "clientId", "authMode", "ramMin", "ramMax", "gameDir",
  "winSize", "lastVersion", "servers", "mods", "extraJvm", "javaPath",
  "autoJava", "apiEndpoint", "langue", "notifsDuree", "notifsPosition",
  "statutPresence", "largeurJeu", "hauteurJeu", "pleinEcran",
  "profils", "profilActif", "clientVersion", "bankTheme", "bankObjectifs", "perfProfil",
]);

/* Themes de la page Banque. « oryven » est le defaut (tous les comptes) ;
   « emeraude » et « ornoir » sont des habillages reserves au forfait Black —
   le renderer ne les applique que si le compte est Black a l'instant du rendu
   (un compte qui perd le Black repasse au theme par defaut). */
const THEMES_BANQUE = new Set(["oryven", "classique", "patrimoine", "disp1", "disp2"]);

/* Objectifs d'epargne : de simples cibles que le joueur se fixe (aucun argent
   ne bouge). Six au plus, nom court, cible entiere ; tout le reste est jete. */
function nettoyerObjectifs(v) {
  if (!Array.isArray(v)) return [];
  const vus = new Set();
  const out = [];
  for (const o of v) {
    if (!o || typeof o !== "object") continue;
    const id = typeof o.id === "string" && /^[a-z0-9]{6,24}$/.test(o.id) ? o.id : null;
    const nom = typeof o.nom === "string" ? o.nom.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 32) : "";
    const cible = Number(o.cible);
    if (!id || vus.has(id) || !nom || !Number.isInteger(cible) || cible < 1 || cible > 1e12) continue;
    vus.add(id);
    out.push({ id, nom, cible });
    if (out.length >= 6) break;
  }
  return out;
}

/* Statuts possibles.
 *
 * « Invisible » n'est pas decoratif : il EMPECHE l'annonce de presence.
 * C'est le seul des deux qui change quelque chose, et c'est voulu — un
 * statut qui ne ferait qu'afficher une pastille de couleur demanderait au
 * protocole de presence de transporter un champ de plus, au mod de le
 * rendre, et au relais de le valider. Trois fichiers pour une couleur.
 *
 * Ici, le contrat est verifiable : en ligne, le badge existe ; invisible,
 * rien n'est publie et personne ne peut savoir qu'on joue. */
const STATUTS_PRESENCE = new Set(["en_ligne", "invisible"]);

/* Tailles de fenetre acceptees.
 *
 * Meme patron que STATUTS_PRESENCE, et pour la meme raison : « winSize »
 * figure dans ALLOWED_KEYS, donc n'IMPORTE QUELLE chaine pouvait y etre
 * ecrite et relue. La garde existante — `cfg.winSize || "medium"` — ne
 * rattrape que le vide, pas une valeur inconnue.
 *
 * Ce que cela donnait, avec par exemple une valeur heritee d'un ancien
 * format ou un fichier retouche a la main :
 *
 *   1. la valeur traverse cfgSet sans objection ;
 *   2. l'ecran Options fait `$("optWin").value = cfg.winSize`, et comme
 *      elle ne correspond a aucune <option>, la liste deroulante s'affiche
 *      VIDE — un controle blanc, sans explication ;
 *   3. le joueur clique « Enregistrer », et la valeur du select vide — la
 *      chaine vide — est ecrite par-dessus son reglage.
 *
 * La fin etait rattrapee (`|| "medium"` au moment de creer la fenetre),
 * mais le joueur avait vu un controle blanc et perdu son choix en
 * silence. Les valeurs sont celles qu'offre le select de l'ecran Options ;
 * « fullscreen » n'en fait pas partie, F11 s'en charge. */
const TAILLES_FENETRE = new Set(["small", "medium", "large", "maximized"]);

/**
 * Identifiant de l'application Azure d'EverGreen.
 *
 * ------------------------------------------------------------------------
 * Le defaut qu'il repare
 * ------------------------------------------------------------------------
 *
 * Il etait lu depuis la configuration, et UNIQUEMENT depuis elle. L'ancienne
 * interface avait un champ pour le saisir (`$("clientId")`, voir
 * renderer-v1-backup/app.js) ; la reecriture l'a perdu et ne l'a jamais
 * remplace. Sur une installation NEUVE, `cfg.clientId` valait donc la chaine
 * vide, `auth.login()` refuse en dessous de dix caracteres, et la connexion
 * Microsoft etait impossible — sans qu'aucun ecran ne permette d'y remedier.
 *
 * Invisible sur une machine de developpement : le config.json y garde la
 * valeur posee par l'ancienne interface. Le defaut n'apparaissait que chez
 * quelqu'un qui installait pour la premiere fois.
 *
 * ------------------------------------------------------------------------
 * Pourquoi embarquer plutot que remettre un champ
 * ------------------------------------------------------------------------
 *
 * Tous les utilisateurs de CE launcher passent par la MEME application —
 * celle que Mojang a approuvee le 13/09/2026. C'est le launcher qui a une
 * identite, pas le joueur ; lui demander de coller un identifiant Azure
 * reviendrait a lui faire declarer l'identite du logiciel qu'il vient
 * d'installer.
 *
 * Un identifiant d'application PUBLIQUE n'est pas confidentiel : il voyage
 * en clair dans chaque demande de code d'appareil, et ne donne aucun pouvoir
 * a lui seul — le flux exige que le joueur s'authentifie lui-meme chez
 * Microsoft. Il ne se traite donc pas comme BASE44_API_KEY ou SERVER_KEY,
 * qui, eux, ne sont nulle part dans ce depot.
 *
 * `cfg.clientId` reste prioritaire : qui veut pointer sa propre application
 * Azure le peut toujours, en editant config.json.
 */
const CLIENT_ID_EVERGREEN = "4f39d714-ebc4-4a9d-a021-5440c76d5c5e";

/* Identifiants qui ne doivent JAMAIS l'emporter sur le notre. Jusqu'a la
   1.26.1, l'identifiant integre portait une coquille (ebcd au lieu de ebc4),
   et publicCfg() le renvoyait a l'interface, qui le reecrivait dans
   config.json a chaque « Enregistrer ». Ce config.json survit a la
   reinstallation : sans ce filtre, la correction ne parvenait jamais aux
   joueurs qui avaient deja ouvert les options une fois. */
const CLIENT_IDS_PERIMES = new Set([
  "4f39d714-ebcd-4a9d-a021-5440c76d5c5e",
]);

/** L'identifiant reellement utilise : celui du joueur, sinon le notre. */
function clientIdActif() {
  const perso = String((cfg && cfg.clientId) || "").trim();
  if (CLIENT_IDS_PERIMES.has(perso.toLowerCase())) return CLIENT_ID_EVERGREEN;
  return perso.length >= 10 ? perso : CLIENT_ID_EVERGREEN;
}

/** Ce qui merite d'etre ecrit dans config.json : rien si c'est le notre
    ou un perime, pour que le defaut integre continue de suivre les mises a
    jour au lieu d'etre fige dans les reglages du joueur. */
function clientIdAEnregistrer(v) {
  const id = String(v || "").trim();
  if (!id || id === CLIENT_ID_EVERGREEN || CLIENT_IDS_PERIMES.has(id.toLowerCase())) return "";
  return id;
}

function publicCfg() {
  return {
    clientId: clientIdActif(),
    authMode: cfg.authMode || "msa",
    ramMin: cfg.ramMin || "2G",
    ramMax: cfg.ramMax || "4G",
    gameDir: cfg.gameDir || DEFAULT_GAME_DIR,
    statutPresence: STATUTS_PRESENCE.has(cfg.statutPresence)
      ? cfg.statutPresence : "en_ligne",
    largeurJeu: Number(cfg.largeurJeu) || 854,
    hauteurJeu: Number(cfg.hauteurJeu) || 480,
    pleinEcran: cfg.pleinEcran === true,
    profils: Array.isArray(cfg.profils) ? cfg.profils : [],
    profilActif: cfg.profilActif || null,
    winSize: TAILLES_FENETRE.has(cfg.winSize) ? cfg.winSize : "medium",
    bankTheme: THEMES_BANQUE.has(cfg.bankTheme) ? cfg.bankTheme : "oryven",
    bankObjectifs: nettoyerObjectifs(cfg.bankObjectifs),
    perfProfil: (cfg.perfProfil === "manuel" || ProfilsPerf.PROFILS.includes(cfg.perfProfil)) ? cfg.perfProfil : "pvp",
    lastVersion: cfg.lastVersion || null,
    servers: Array.isArray(cfg.servers) ? cfg.servers : [],
    mods: cfg.mods || {},
    extraJvm: cfg.extraJvm || "",
    javaPath: cfg.javaPath || "",
    autoJava: cfg.autoJava !== false,
    langue: cfg.langue === "en" ? "en" : "fr",
    notifsDuree: dureeNotifs(),
    notifsPosition: positionNotifs(),
    account: cfg.account || null,
    compteJeu: cfg.account && cfg.account.mode === "msa" ? compteJeuValide() : null,

    /* La RAM physique de la machine, en gigaoctets.
     *
     * L'avertissement « au-dela de la moitie de ta RAM physique, le jeu
     * devient souvent moins stable » etait une phrase fixe : elle
     * s'affichait a l'identique qu'on demande 4 Go sur 32, ou 27 sur 8. Une
     * mise en garde qui ne regarde pas la situation ne se lit plus au bout
     * de la deuxieme fois.
     *
     * Le renderer n'a pas acces a `os` (contextIsolation, et c'est tres
     * bien) : la valeur passe donc par le pont, en lecture seule. */
    ramPhysiqueGo: Math.round(require("os").totalmem() / (1024 ** 3)),

    hasSecret: fs.existsSync(SECRET_FILE),
    encryptionAvailable: safeStorage.isEncryptionAvailable(),
  };
}

/* Catalogue des mods : une seule liste pour les deux ecrans.
 *
 * L'interface du launcher et l'ecran Mods du menu EN JEU affichent les memes
 * mods. La liste vivait dans renderer/app.js ; l'ecran en jeu est en Java.
 * Deux listes dans deux langages, sans rien pour signaler leur divergence,
 * finissent par afficher deux noms differents pour le meme mod — ou par en
 * oublier un d'un seul cote.
 *
 * `require` d'un .json : Node l'analyse et le met en cache, donc le fichier
 * n'est lu qu'une fois. Un JSON malforme ferait echouer le demarrage
 * bruyamment, ce qui est le bon moment pour l'apprendre. */
const MOD_CATALOG = require("./core/mod-catalog.json");

ipcMain.handle("mod-catalog", () => MOD_CATALOG);

/* Ce que chaque version porte, mod par mod.
 *
 * Le catalogue ci-dessus est unique ; les arbres de mods sont deux. Sans
 * cette table, l'interface presentait les memes cases quelle que soit la
 * version — y compris celles que l'autre version force, ou ne porte pas du
 * tout. Voir core/ModsParVersion.js pour le detail des ecarts. */
const ModsParVersion = require("./core/ModsParVersion");
const RangementMods = require("./core/RangementMods");
const { dossierMods, assurer: assurerMods } = require("./core/DossierMods");

ipcMain.handle("mods-versions", () => ModsParVersion.table());

/* Profils de mods : des jeux de reglages nommes.
 *
 * On ne joue pas en PvP comme en survie, et les reglages de mods sont
 * uniques : changer de facon de jouer demandait de recocher une quinzaine de
 * cases et de redeplacer autant de blocs, dans les deux sens. Ce qui revient
 * a ne pas le faire.
 *
 * La logique vit dans core/ProfilsMods.js — elle ne touche ni au disque ni a
 * Electron, ce qui la rend testable telle quelle. Ici, on ecrit et on
 * previent. */
const ProfilsMods = require("./core/ProfilsMods");

ipcMain.handle("mods-profils", () => ProfilsMods.liste(cfg));

ipcMain.handle("mods-profil-enregistrer", (_e, nom) => {
  const r = ProfilsMods.enregistrer(cfg, nom);
  if (r.ok) writeCfg(cfg);
  return r;
});

ipcMain.handle("mods-profil-appliquer", (_e, nom) => {
  const r = ProfilsMods.appliquer(cfg, nom);
  if (!r.ok) return r;

  writeCfg(cfg);

  /* L'interface doit se repeindre : un profil applique change des cases a
     cocher qu'elle affiche deja. Sans ce signal, l'ecran garderait l'ancien
     etat jusqu'au prochain changement de vue — et le joueur croirait que
     rien ne s'est passe. */
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send("mods-changed", { profil: r.nom });
  }
  return r;
});

ipcMain.handle("mods-profil-supprimer", (_e, nom) => {
  const r = ProfilsMods.supprimer(cfg, nom);
  if (r.ok) writeCfg(cfg);
  return r;
});

/* ------------------------------------------------------------------------
 * Skins de reference pour l'apercu de la boutique
 * ------------------------------------------------------------------------
 *
 * Essayer une piece sur SON propre skin ne dit pas comment elle rend : on
 * connait deja son skin par coeur, et l'oeil ne voit plus que lui. Un skin
 * de reference sert de fond neutre, comme un mannequin.
 *
 * Pourquoi pas NameMC, qui etait la piste evoquee : c'est un SITE, pas une
 * interface de programmation. Il n'expose aucun point d'acces stable, ses
 * pages changent, et le lire par extraction reviendrait a construire une
 * fonctionnalite sur quelque chose que personne ne s'est engage a
 * maintenir. Mojang publie la correspondance pseudo -> identifiant, et
 * Crafatar rend la texture a partir de cet identifiant : ce sont les deux
 * sources que NameMC lui-meme emploie.
 *
 * Pourquoi ici et pas dans l'interface : la politique de securite du
 * contenu interdit a l'interface toute requete sortante (`connect-src
 * 'none'`). Elle peut AFFICHER une image de Crafatar — `img-src` l'autorise
 * — mais pas interroger Mojang. Le processus principal, lui, le peut.
 */
const MOJANG_PROFIL = "https://api.mojang.com/users/profiles/minecraft/";

/* Correspondances deja resolues, pour la duree de la session. Un pseudo ne
   change pas d'identifiant, et le catalogue se rouvre souvent. */
const uuidsParPseudo = new Map();

ipcMain.handle("skin-url", async (_e, pseudo) => {
  /* Un pseudo Minecraft, et rien d'autre : cette valeur part dans une URL.
     La borne n'est pas defensive au sens large — elle empeche qu'un pseudo
     invente puisse ajouter un segment de chemin a la requete. */
  if (typeof pseudo !== "string" || !/^[A-Za-z0-9_]{3,16}$/.test(pseudo)) {
    return { ok: false, error: "pseudo invalide" };
  }

  const connu = uuidsParPseudo.get(pseudo.toLowerCase());
  if (connu) return { ok: true, url: crafatarSkin(connu), uuid: connu, cache: true };

  try {
    const r = await auth.getJson(MOJANG_PROFIL + encodeURIComponent(pseudo));
    const brut = r && typeof r.id === "string" ? r.id : "";
    if (!/^[0-9a-f]{32}$/i.test(brut)) {
      return { ok: false, error: "pseudo introuvable" };
    }
    uuidsParPseudo.set(pseudo.toLowerCase(), brut);
    return { ok: true, url: crafatarSkin(brut), uuid: brut };
  } catch (e) {
    /* Mojang injoignable n'est pas « ce pseudo n'existe pas » : les deux se
       reglent differemment, et confondre les deux envoie l'utilisateur
       corriger une orthographe correcte. */
    console.error("Resolution de skin impossible :", e.message);
    return { ok: false, error: "service indisponible" };
  }
});

/* Le VRAI skin d'un joueur, pour la page Amis.
 *
 * Les amis affichaient Alex : la tete venait de Crafatar, qui rend le skin par
 * defaut (Steve ou Alex, selon l'UUID) des qu'il ne connait pas le compte ou
 * que son cache est vide. On lit donc la texture chez Mojang (serveur de
 * sessions), dont l'adresse pointe sur textures.minecraft.net, et l'interface
 * en dessine la tete. Cache de 10 minutes : un joueur qui change de skin le
 * voit apparaitre au plus tard a ce delai, sans marteler Mojang (limite de
 * debit). Un echec se retient 2 minutes, pour la meme raison. */
const SESSION_PROFIL = "https://sessionserver.mojang.com/session/minecraft/profile/";
const SKINS_AMIS_TTL_MS = 10 * 60 * 1000;
const SKINS_AMIS_ECHEC_MS = 2 * 60 * 1000;
const skinsAmis = new Map();

ipcMain.handle("skin-ami", async (_e, uuid) => {
  const brut = String(uuid || "").replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(brut)) return { ok: false, error: "uuid invalide" };
  const memo = skinsAmis.get(brut);
  if (memo && Date.now() < memo.expire) return memo.valeur;
  let valeur;
  try {
    const r = await auth.getJson(SESSION_PROFIL + brut);
    const prop = r && Array.isArray(r.properties) ? r.properties.find((p) => p && p.name === "textures") : null;
    const tex = prop && typeof prop.value === "string"
      ? JSON.parse(Buffer.from(prop.value, "base64").toString("utf8")) : null;
    const url = tex && tex.textures && tex.textures.SKIN && tex.textures.SKIN.url;
    if (typeof url === "string" && /^https?:\/\/textures\.minecraft\.net\//.test(url)) {
      const variante = tex.textures.SKIN.metadata && tex.textures.SKIN.metadata.model === "slim" ? "slim" : "classic";
      valeur = { ok: true, url: url.replace(/^http:/, "https:"), variante };
    } else {
      /* Compte sans skin personnalise : le skin par defaut est le bon. */
      valeur = { ok: false, error: "aucun skin personnalise", defaut: true };
    }
  } catch (e) {
    valeur = { ok: false, error: "service indisponible" };
  }
  skinsAmis.set(brut, { valeur, expire: Date.now() + (valeur.ok || valeur.defaut ? SKINS_AMIS_TTL_MS : SKINS_AMIS_ECHEC_MS) });
  if (skinsAmis.size > 500) skinsAmis.delete(skinsAmis.keys().next().value);
  return valeur;
});

function crafatarSkin(uuid) {
  /* `default=MHF_Steve` plutot qu'une erreur : un compte sans skin
     personnalise doit rendre la silhouette par defaut, pas casser
     l'apercu. */
  return "https://crafatar.com/skins/" + uuid + "?default=MHF_Steve";
}

ipcMain.handle("cfg-get", () => publicCfg());

ipcMain.handle("cfg-set", (_e, patch) => {
  if (!patch || typeof patch !== "object") return publicCfg();
  /* Les chemins refuses etaient ignores en silence : le joueur croyait son
     dossier enregistre. Chaque refus est maintenant rendu a l'interface dans
     `refus` ([{ cle, error }]), en plus de la configuration reelle. */
  const refus = [];
  for (const [k, v] of Object.entries(patch)) {
    if (!ALLOWED_KEYS.has(k)) continue;
    const refuser = (error) => refus.push({ cle: k, error });
    /* L'interface renvoie l'identifiant qu'elle a recu de publicCfg() :
       c'est le notre dans l'immense majorite des cas, et l'ecrire le
       figerait dans config.json. Voir clientIdAEnregistrer(). */
    /* Le hors-ligne n est accorde qu a un administrateur verifie. */
    if (k === "authMode") {
      if (v === "msa") { cfg.authMode = "msa"; continue; }
      if (v === "offline" && droitHorsLigne({ admin: adminVerifie })) { cfg.authMode = "offline"; continue; }
      refuser("Le mode hors-ligne est reserve aux administrateurs.");
      continue;
    }
    if (k === "clientId") {
      if (typeof v !== "string" || v.length > 100) continue;
      cfg.clientId = clientIdAEnregistrer(v);
      continue;
    }
    if (k === "servers") {
      if (!Array.isArray(v)) continue;
      cfg.servers = v.filter((x) => typeof x === "string" && x.length < 260).slice(0, 100);
      continue;
    }
    /* Etat d'activation des mods : un objet de booleens, rien d'autre.
       Il etait accepte tel quel — n'importe quelle forme, n'importe quelle
       taille, n'importe quelle profondeur — puis ecrit dans config.json et
       reanalyse a chaque demarrage. Un objet volumineux ou profondement
       imbrique s'y installait durablement. */
    if (k === "mods") {
      if (!v || typeof v !== "object" || Array.isArray(v)) continue;
      const propres = {};
      for (const nom of Object.keys(v).slice(0, 200)) {
        if (typeof nom === "string" && nom.length < 64 && typeof v[nom] === "boolean") {
          propres[nom] = v[nom];
        }
      }
      cfg.mods = propres;
      continue;
    }

    /* Chemin du binaire Java.
     *
     * Il etait accepte sur sa seule longueur, puis EXECUTE au lancement.
     * Le renderer n'est pas la menace ici — c'est notre propre code, sous
     * CSP stricte. Le vecteur est local : tout processus capable d'ecrire
     * dans config.json obtenait l'execution d'un binaire de son choix au
     * prochain lancement, sous l'identite du joueur et a l'abri derriere un
     * demarrage de jeu parfaitement legitime.
     *
     * On exige donc un chemin absolu, sans metacaracteres d'interpreteur,
     * dont le nom de fichier est bien celui d'un Java. Cela n'arrete pas
     * quelqu'un qui deposerait son binaire sous le nom « java.exe » — rien
     * cote client ne le peut — mais cela ferme le detournement en une ligne
     * de config, qui etait la vraie facilite. */
    if (k === "javaPath") {
      /* Une valeur qui n'est pas une chaine est IGNOREE, pas traitee comme
         une chaine vide : effacer le reglage du joueur parce qu'on lui a
         envoye un nombre serait une facon discrete de lui faire perdre sa
         configuration. Seule une chaine vide veut dire « efface ». */
      if (typeof v !== "string") continue;
      const brut = v.trim();
      if (brut === "") { cfg.javaPath = ""; continue; }
      if (brut.length > 512) { refuser("chemin trop long"); continue; }
      /* ' et & permis (« O'Brien », « Jeux & Co ») : aucun shell en aval,
         execFile et spawn sans shell dans launcher.js. */
      if (/[;|`$\n\r<>"]/.test(brut)) { refuser("caractere interdit dans le chemin"); continue; }
      if (!path.isAbsolute(brut)) { refuser("chemin absolu exige"); continue; }
      /* Un chemin RESEAU (\\hote\partage\java.exe, ou WebDAV via
         \\hote@SSL\...) passait : absolu, bon nom de fichier. Le binaire
         n'avait alors meme pas besoin d'exister sur cette machine, et la
         sonde « java -version » l'executait des le clic sur Jouer. On exige
         un fichier LOCAL et present. */
      if (cheminReseau(brut)) { refuser("chemin reseau refuse"); continue; }
      const base = path.basename(brut).toLowerCase();
      if (base !== "java" && base !== "java.exe" && base !== "javaw.exe") {
        refuser("le fichier doit etre java, java.exe ou javaw.exe"); continue;
      }
      let fichier = false;
      try { fichier = fs.statSync(brut).isFile(); } catch { fichier = false; }
      if (!fichier) { refuser("fichier introuvable"); continue; }
      cfg.javaPath = brut;
      continue;
    }

    /* Dossier de jeu : absolu, sans traversee. Il sert de racine a tout ce
       que le launcher ecrit — versions, bibliotheques, mods, sauvegardes. */
    if (k === "gameDir") {
      if (typeof v !== "string") continue;
      const brut = v.trim();
      if (brut === "") { cfg.gameDir = ""; continue; }
      if (brut.length > 512) { refuser("chemin trop long"); continue; }
      /* ' et & acceptes : meme raison que javaPath, aucun shell en aval. */
      if (/[;|`$\n\r<>"]/.test(brut)) { refuser("caractere interdit dans le chemin"); continue; }
      if (!path.isAbsolute(brut)) { refuser("chemin absolu exige"); continue; }
      /* Le « .. » se cherche dans le chemin TEL QU'ECRIT, jamais apres
         normalisation : normalize() resout justement les traversees, si
         bien que « /home/x/../../etc » lui ressort « /etc » — plus aucun
         « .. » a trouver, et le controle ne controlait rien. Ce qu'on veut
         refuser, c'est l'intention d'echapper, pas seulement son resultat. */
      if (brut.split(/[/\\]/).includes("..")) { refuser("« .. » interdit dans le chemin"); continue; }
      /* Un dossier de jeu sur le partage d'un tiers lui donnerait les
         profils de version, lus sans empreinte : la classe principale et
         les bibliotheques seraient les siennes. */
      if (cheminReseau(brut)) { refuser("chemin reseau refuse"); continue; }
      cfg.gameDir = brut;
      continue;
    }
    /* Liste blanche des jars du dossier mods. Elle etait lue en trois
       endroits mais absente de cette liste et ecrite nulle part : elle valait
       donc toujours undefined, et le controle « bloquer les mods inconnus »
       refusait tout, y compris le jar du launcher lui-meme. */
    /* modsAllowlist et blockUnknownMods ne sont plus reglables depuis
       l'interface : la liste blanche n'est ecrite que par le launcher
       (autoriserMods), et le blocage des mods inconnus ne s'eteint plus. */
    /* L'adresse de l'API n'est pas un reglage comme un autre : elle est
       recopiee dans config.json, que le mod Java lit en jeu pour y envoyer
       l'UUID, le pseudo et l'adresse du serveur courant (voir
       EverGreenPresence). Une valeur acceptee sans controle, c'est cette
       identite expediee en clair sur un « http:// » — trivialement lisible
       sur un reseau partage — ou vers l'hote de quiconque a souffle
       l'adresse au joueur.

       Le bouclage garde le droit au http : l'API locale du launcher
       (core/LocalApi.js) ecoute en http sur 127.0.0.1, et le trafic ne
       quitte jamais la machine. Partout ailleurs, https exige. */
    if (k === "apiEndpoint") {
      const raw = typeof v === "string" ? v.trim() : "";
      if (raw === "") { cfg.apiEndpoint = ""; continue; }
      if (raw.length > 2000) continue;

      let u;
      try { u = new URL(raw); } catch { continue; }   // valeur gardee telle quelle

      const loopback = u.hostname === "127.0.0.1"
                    || u.hostname === "localhost"
                    || u.hostname === "[::1]"
                    || u.hostname === "::1";

      /* https, mais seulement vers NOTRE relais : le jeton de presence, l'UUID
         et le serveur courant partent a cette adresse. N'importe quel hote
         en https les aurait recus. Revue de securite du 06/12/2026. */
      const notreHote = u.hostname === new URL(relais.ORIGINE).hostname;
      if ((u.protocol === "https:" && notreHote) || (u.protocol === "http:" && loopback)) {
        cfg.apiEndpoint = raw;
      }
      // Sinon : rejet silencieux cote modele. L'interface signale le refus,
      // c'est elle qui a le contexte pour l'expliquer au joueur.
      continue;
    }
    /* Memoire allouee : « 4G », « 512M », rien d'autre.
     *
     * Ces deux valeurs partent telles quelles dans `-Xms` et `-Xmx` (voir
     * launcher.js). Elles tombaient jusqu'ici dans le fourre-tout ci-dessous,
     * qui ne verifie qu'une longueur : n'importe quelle chaine de moins de
     * deux mille caracteres etait acceptee, ecrite dans config.json, et
     * presentee a la JVM au lancement suivant.
     *
     * Le resultat n'est pas une execution de code — chaque argument est un
     * element de tableau distinct, jamais une ligne de shell — mais un jeu
     * qui refuse de demarrer sur « Invalid maximum heap size », message que
     * personne ne relie a un reglage saisi des semaines plus tot. Une
     * configuration abimee doit etre refusee a l'entree, pas produire une
     * panne a retardement.
     *
     * Le plafond de 64 Go n'est pas une recommandation : c'est la limite
     * au-dela de laquelle la valeur ne peut plus venir que d'une erreur ou
     * d'un fichier trafique. */
    /* Les profils sont assainis par leur propre module : un profil est une
       entree de configuration comme une autre, et le fait qu'il vienne d'un
       fichier plutot que de l'interface ne le rend pas plus digne de
       confiance. */
    if (k === "profils") {
      cfg.profils = Profils.assainir(v);
      continue;
    }
    if (k === "profilActif") {
      if (typeof v !== "string" || !/^[a-z0-9]{1,16}$/.test(v)) continue;
      cfg.profilActif = v;
      continue;
    }

    /* Resolution de la fenetre de jeu.
     *
     * `launcher.js` acceptait deja `width`/`height` — et personne ne les lui
     * passait : le jeu demarrait donc toujours en 854x480, la valeur de
     * repli, quelle que soit la machine. Le reglage existait a moitie.
     *
     * Bornes : en dessous de 640x480 l'interface de Minecraft ne tient plus,
     * au-dessus de 7680x4320 la valeur ne peut venir que d'une erreur. */
    if (k === "largeurJeu" || k === "hauteurJeu") {
      const n = Math.round(Number(v));
      if (!Number.isFinite(n)) continue;
      const min = k === "largeurJeu" ? 640 : 480;
      const max = k === "largeurJeu" ? 7680 : 4320;
      if (n < min || n > max) continue;
      cfg[k] = n;
      continue;
    }
    if (k === "pleinEcran") {
      if (typeof v !== "boolean") continue;
      cfg.pleinEcran = v;
      continue;
    }

    /* Statut de presence : deux valeurs connues, rien d'autre. */
    if (k === "statutPresence") {
      if (typeof v !== "string" || !STATUTS_PRESENCE.has(v)) continue;
      const change = cfg.statutPresence !== v;
      cfg.statutPresence = v;
      /* Effet immediat : passer Invisible retire l'annonce tout de suite,
         revenir En ligne la republie, sans attendre le prochain lancement. */
      if (change) setImmediate(majPresence);
      continue;
    }

    /* Coin des notifications en jeu : trois valeurs, rien d'autre. */
    if (k === "notifsPosition") {
      if (v === "droite" || v === "centre" || v === "gauche") cfg.notifsPosition = v;
      continue;
    }

    /* Duree des notifications en jeu : un entier de 3 a 15 secondes. */
    if (k === "notifsDuree") {
      if (Number.isInteger(v) && v >= 3 && v <= 15) cfg.notifsDuree = v;
      continue;
    }

    /* Profil de performance : une valeur connue, rien d'autre. */
    if (k === "perfProfil") {
      if (v === "manuel" || ProfilsPerf.PROFILS.includes(v)) cfg.perfProfil = v;
      continue;
    }

    /* Langue du launcher : deux valeurs, rien d'autre. */
    if (k === "langue") {
      if (v === "fr" || v === "en") cfg.langue = v;
      continue;
    }

    /* Theme de la page Banque : une valeur connue, rien d'autre. Le droit d'en
       choisir un autre qu'« oryven » (reserve Black) se verifie cote renderer. */
    if (k === "bankTheme") {
      if (typeof v === "string" && THEMES_BANQUE.has(v)) cfg.bankTheme = v;
      continue;
    }
    if (k === "bankObjectifs") {
      cfg.bankObjectifs = nettoyerObjectifs(v);
      continue;
    }

    if (k === "ramMin" || k === "ramMax") {
      if (typeof v !== "string") continue;
      const m = /^(\d{1,6})([MG])$/.exec(v.trim().toUpperCase());
      if (!m) continue;
      const mo = m[2] === "G" ? Number(m[1]) * 1024 : Number(m[1]);
      if (mo < 512 || mo > 64 * 1024) continue;
      cfg[k] = m[1] + m[2];
      continue;
    }

    /* Le fourre-tout ne garde que des chaines bornees et des booleens.
       Toutes les cles qui portent un objet ont leur branchement ci-dessus ;
       ici, un objet ou un tableau (clientId, lastVersion, extraJvm...) etait
       ecrit SANS borne de taille ni de profondeur dans config.json, que le
       mod Java relit. Revue d'attaque du 07/12/2026. */
    if (typeof v !== "string" && typeof v !== "boolean") continue;
    if (typeof v === "string" && v.length > 2000) continue;
    cfg[k] = v;
  }
  writeCfg(cfg);
  if (!refus.length) return publicCfg();
  return Object.assign(publicCfg(), {
    ok: false,
    error: refus.map((r) => r.cle + " : " + r.error).join(" ; "),
    refus,
  });
});

/* Etat des runtimes Java installes par le launcher. */
ipcMain.handle("java-status", async () => {
  const rt = gameLauncher.runtime;
  let system = [];
  try {
    const found = await gameLauncher.findJava(null);
    system = (found || []).map((j) => ({ major: j.major, bin: j.bin }));
  } catch { system = []; }

  return {
    autoJava: cfg.autoJava !== false,
    manualPath: cfg.javaPath || "",
    managed: rt.listInstalled(DATA_DIR),
    bytes: rt.diskUsage(DATA_DIR),
    system,
  };
});

/* ------------------------------------------------------------------ */
/* Boutique, monnaie, codes                                            */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Shaders                                                             */
/* ------------------------------------------------------------------ */

/* Construit a la demande plutot qu'une fois pour toutes : le dossier de jeu
   est modifiable dans les options, et un gestionnaire garde en cache un
   chemin qui pourrait ne plus etre le bon. */
function shaderMgr(versionId) {
  return new ShaderManager(gameDirPour(versionId), console, versionId || cfg.lastVersion || null);
}

/* ------------------------------------------------------------------ */
/* Fabric et mods                                                      */
/* ------------------------------------------------------------------ */

function fabricInst(versionId) {
  return new FabricInstaller(gameDirPour(versionId), console);
}

ipcMain.handle("fabric-status", (_e, mcVersion) => {
  if (typeof mcVersion !== "string" || mcVersion.length > 40) {
    return { error: "version invalide" };
  }
  try { return fabricInst(mcVersion).status(mcVersion); }
  catch (e) { return { error: String(e && e.message || e) }; }
});

/* Installations Fabric en cours, par dossier de jeu et version. Un double
   clic lancait deux installations concurrentes qui ecrivaient les memes
   fichiers (profil, bibliotheques, jar de mods) en meme temps : le second
   appel recoit desormais la promesse du premier (revue du 07/12/2026, A11). */
const installationsFabric = new Map();

ipcMain.handle("fabric-install", (_e, mcVersion) => {
  if (typeof mcVersion !== "string" || mcVersion.length > 40) {
    return { ok: false, error: "version invalide" };
  }
  const cle = gameDirPour(mcVersion) + "|" + mcVersion;
  const enCours = installationsFabric.get(cle);
  if (enCours) return enCours;
  const p = installerFabric(mcVersion)
    .finally(() => { installationsFabric.delete(cle); });
  installationsFabric.set(cle, p);
  return p;
});

async function installerFabric(mcVersion) {
  const inst = fabricInst(mcVersion);
  try {
    const r = await inst.install(mcVersion,
      (p) => win && win.webContents.send("fabric-progress", p));

    /* Le jar des mods est copie dans la foulee, mais seulement s'il existe
       et si la version peut le faire tourner. Copier un jar cible 1.21 dans
       une installation 1.9 empecherait Fabric de demarrer. */
    if (FabricInstaller.modsWorkOn(mcVersion)) {
      /* Le jar est choisi par VERSION, jamais par motif. Chercher
         « evergreen-mods*.jar » et prendre le dernier marchait tant qu'il
         n'y en avait qu'un ; avec la 1.21.11, celui de la 1.21 trie apres
         celui de la 1.8.9 et serait parti sur la mauvaise version. */
      const jar = jarModsEmbarque(mcVersion);

      if (jar) {
        const m = inst.installMods(jar, mcVersion);
        r.modsInstalled = m.ok;
        r.modsJar = path.basename(jar);
      } else {
        r.modsInstalled = false;
        r.modsReason = "aucun jar dans assets/mods — construis-le avec "
                     + "./gradlew build dans mods-source, puis copie "
                     + "build/libs/evergreen-mods-*.jar ici";
      }
    } else {
      r.modsInstalled = false;
      r.modsReason = "les mods Oryven demandent Minecraft 1.20 ou plus recent";
    }
    return r;
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

ipcMain.handle("shader-status", () => {
  try {
    const st = shaderMgr().status();
    /* La version reglee, et si Iris existe pour elle : l'onglet propose
       l'installation, ou dit honnetement qu'elle n'existe pas (1.8.9). */
    const v = cfg.lastVersion || null;
    const optifinePossible = IrisInstaller.optifinePossible(v);
    /* En 1.8.9, ce qui manque n'est pas Iris (il n'y existe pas) mais
       OptiFine et le pont qui le charge sous Legacy Fabric. */
    if (optifinePossible) {
      const manque = (st.missing || []).filter((m) => !/Iris|Sodium/.test(m));
      if (!st.optifabricFound) manque.push("OptiFabric");
      if (!st.optifineFound) manque.push("OptiFine");
      st.missing = manque;
    }
    return Object.assign({}, st, { version: v, irisPossible: IrisInstaller.compatible(v), optifinePossible });
  }
  catch (e) { return { error: String(e && e.message || e), packs: [], missing: [] }; }
});

/* Installe (ou met a jour) Sodium puis Iris pour la version reglee, et
   les ajoute a la liste blanche des mods : c'est un choix explicite du
   joueur, qui vient de cliquer. */
let irisEnCours = false;

/* Les jars que le joueur vient d'installer d'un clic entrent dans la liste
   blanche des mods : c'est son choix explicite. */
/* Sceau de la liste blanche.
 *
 * config.json est un fichier texte : y coller l'empreinte d'un client de
 * triche l'aurait fait accepter. La liste est donc scellee par un HMAC dont
 * la cle est chiffree par Windows (safeStorage, comme le jeton Microsoft).
 * Une liste modifiee a la main perd son sceau et ne vaut plus rien : seuls
 * les jars Oryven et la Fabric API livree restent acceptes. */
const SCEAU_MODS_FILE = path.join(DATA_DIR, "mods-sceau.bin");
let _cleSceauMods = null;
function cleSceauMods() {
  if (_cleSceauMods) return _cleSceauMods;
  if (!safeStorage.isEncryptionAvailable()) return null;
  try {
    if (fs.existsSync(SCEAU_MODS_FILE)) {
      const k = Buffer.from(safeStorage.decryptString(fs.readFileSync(SCEAU_MODS_FILE)), "hex");
      if (k.length === 32) { _cleSceauMods = k; return k; }
    }
  } catch { /* cle illisible : on en refait une, l'ancienne liste tombe */ }
  const k = crypto.randomBytes(32);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SCEAU_MODS_FILE, safeStorage.encryptString(k.toString("hex")), { mode: 0o600 });
  } catch { return null; }
  _cleSceauMods = k;
  return k;
}
function sceauMods(liste) {
  const k = cleSceauMods();
  if (!k) return null;
  const canon = JSON.stringify(Object.keys(liste).sort().map((n) => [n, liste[n]]));
  return crypto.createHmac("sha256", k).update(canon).digest("hex");
}
/** La liste blanche, seulement si son sceau est intact. */
function modsAutorises() {
  const l = cfg.modsAllowlist;
  if (!l || typeof l !== "object" || Array.isArray(l) || !Object.keys(l).length) return {};
  const s = sceauMods(l);
  if (s && typeof cfg.modsAllowlistSceau === "string" && s.length === cfg.modsAllowlistSceau.length
      && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(cfg.modsAllowlistSceau))) return l;
  console.warn("Liste blanche des mods ignoree : sceau absent ou invalide.");
  return {};
}

function autoriserMods(fichiers) {
  /* On retient l'EMPREINTE du fichier pose, pas son nom : un jar renomme
     ou remplace apres coup redevient inconnu. Les entrees d'un autre
     format (anciennes « nom: true ») sont abandonnees au passage. */
  const modsDir = dossierMods(gameDirPour(cfg.lastVersion || null), cfg.lastVersion);
  const liste = {};
  for (const [nom, h] of Object.entries(modsAutorises())) {
    if (typeof h === "string" && /^[0-9a-f]{64}$/.test(h)) liste[nom] = h;
  }
  for (const f of fichiers || []) {
    const nom = path.basename(String(f));
    try {
      liste[nom] = crypto.createHash("sha256")
        .update(fs.readFileSync(path.join(modsDir, nom))).digest("hex");
    } catch { delete liste[nom]; }
  }
  cfg.modsAllowlist = liste;
  cfg.modsAllowlistSceau = sceauMods(liste) || undefined;
  saveState();
}
ipcMain.handle("iris-install", async () => {
  if (irisEnCours) return { ok: false, error: "Installation deja en cours." };
  const v = cfg.lastVersion || null;
  if (!IrisInstaller.compatible(v)) {
    return { ok: false, error: "Iris n'existe pas pour Minecraft " + (v || "?") + "." };
  }
  irisEnCours = true;
  try {
    const r = await new IrisInstaller(gameDirPour(v), console).installer(v, (etape) => {
      if (win && !win.isDestroyed()) win.webContents.send("iris-progress", etape);
    });
    if (r.ok) autoriserMods(r.fichiers);
    return r;
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  } finally {
    irisEnCours = false;
  }
});

/* 1.8.9 : le pont Legacy OptiFabric, depuis Modrinth (verifie au SHA-512). */
ipcMain.handle("optifabric-install", async () => {
  if (irisEnCours) return { ok: false, error: "Installation deja en cours." };
  const v = cfg.lastVersion || null;
  if (!IrisInstaller.optifinePossible(v)) {
    return { ok: false, error: "OptiFine ne s'installe pas ici pour Minecraft " + (v || "?") + "." };
  }
  irisEnCours = true;
  try {
    const r = await new IrisInstaller(gameDirPour(v), console).installerOptiFabric(v, (etape) => {
      if (win && !win.isDestroyed()) win.webContents.send("iris-progress", etape);
    });
    if (r.ok) autoriserMods(r.fichiers);
    return r;
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  } finally {
    irisEnCours = false;
  }
});

/* 1.8.9 : OptiFine, que le joueur a telecharge lui-meme sur optifine.net
   (sa licence interdit de le redistribuer). Il le choisit dans une boite
   de dialogue ; le launcher verifie et le range dans mods/. */
ipcMain.handle("optifine-import", async () => {
  const v = cfg.lastVersion || null;
  if (!IrisInstaller.optifinePossible(v)) {
    return { ok: false, error: "OptiFine ne s'installe pas ici pour Minecraft " + (v || "?") + "." };
  }
  const choix = await dialog.showOpenDialog(win, {
    title: "Choisis le fichier OptiFine " + v,
    filters: [{ name: "OptiFine", extensions: ["jar"] }],
    properties: ["openFile"],
  });
  if (choix.canceled || !choix.filePaths || !choix.filePaths[0]) return { ok: false, annule: true };
  const r = new IrisInstaller(gameDirPour(v), console).importerOptiFine(choix.filePaths[0], v);
  if (r.ok) autoriserMods(r.fichiers);
  return r;
});

/* Meme rangement, pour un fichier GLISSE sur la page Graphismes. Le chemin vient de
   l'interface : on ne lit que s'il s'agit d'un jar de ce nom, tout le reste est refuse
   par importerOptiFine (nom officiel, version, archive, installeur present). */
ipcMain.handle("optifine-depose", (_e, chemin) => {
  const v = cfg.lastVersion || null;
  if (!IrisInstaller.optifinePossible(v)) {
    return { ok: false, error: "OptiFine ne s'installe pas ici pour Minecraft " + (v || "?") + "." };
  }
  if (typeof chemin !== "string" || !chemin || chemin.length > 600 || !path.isAbsolute(chemin)) {
    return { ok: false, error: "Depose le fichier OptiFine (un .jar)." };
  }
  const r = new IrisInstaller(gameDirPour(v), console).importerOptiFine(chemin, v);
  if (r.ok) autoriserMods(r.fichiers);
  return r;
});

/* La page officielle d'OptiFine, et elle seule. */
ipcMain.handle("optifine-site", () => {
  shell.openExternal(IrisInstaller.pageOptifine(cfg.lastVersion || null));
  return { ok: true };
});

ipcMain.handle("shader-select", (_e, name) => {
  if (name !== null && (typeof name !== "string" || name.length > 260)) {
    return { ok: false, error: "requete invalide" };
  }
  return shaderMgr().select(name);
});

ipcMain.handle("shader-remove", (_e, name) => {
  if (typeof name !== "string" || name.length > 260) {
    return { ok: false, error: "requete invalide" };
  }
  return shaderMgr().remove(name);
});

/* Ouvrir un dossier du jeu depuis l'INTERFACE.
 *
 * `ouvrirDossierJeu` existait deja pour le jeu (API locale) ; le launcher
 * n'avait aucun moyen d'en faire autant, alors qu'il en a le meme besoin —
 * « Captures d'ecran » dans le menu du compte.
 *
 * Meme fonction, donc meme liste fermee : le renderer NOMME un dossier, il
 * n'en decrit jamais le chemin. Une route « ouvre ce chemin » serait une
 * porte ouverte sur toute la machine, et le renderer n'a pas a en disposer
 * meme si c'est notre propre code qui y tourne. */
/**
 * Choisit le dossier de jeu dans l'explorateur du systeme.
 *
 * Le champ etait a saisir a la main. `cfg-set` refuse — a juste titre — tout
 * ce qui n'est pas un chemin absolu sans metacaracteres, si bien qu'une
 * frappe approximative etait rejetee EN SILENCE : le champ revenait a son
 * ancienne valeur sans rien expliquer.
 *
 * Le selecteur du systeme ne peut produire qu'un chemin existant et absolu.
 * La validation de `cfg-set` reste en place — elle protege d'un config.json
 * trafique, pas de l'utilisateur.
 */
ipcMain.handle("pick-game-dir", async () => {
  const r = await dialog.showOpenDialog(win, {
    title: "Dossier du jeu",
    defaultPath: cfg.gameDir || DEFAULT_GAME_DIR,
    properties: ["openDirectory", "createDirectory"],
  });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, annule: true };
  return { ok: true, path: r.filePaths[0] };
});

/** Ce que la machine peut offrir, pour que le curseur de memoire le dise. */
ipcMain.handle("machine-memoire", () => {
  const os = require("os");
  return {
    totalGo: Math.round(os.totalmem() / (1024 ** 3)),
    /* `freemem` est la memoire REELLEMENT libre a cet instant. Elle bouge
       sans arret et c'est tres bien : le joueur veut savoir ce qu'il peut
       donner MAINTENANT, pas en moyenne. */
    libreGo: Math.round((os.freemem() / (1024 ** 3)) * 10) / 10,
  };
});

ipcMain.handle("open-folder", (_e, quoi, version) => {
  if (typeof quoi !== "string" || !/^[a-z]{1,20}$/.test(quoi)) {
    return { ok: false, error: "dossier invalide" };
  }
  /* Facultative : sans elle, la version choisie (comme avant). Bornee comme
     dossiers-jeu, elle ne sert qu'a trouver un PROFIL, jamais un chemin. */
  const v = typeof version === "string" && version.length <= 64 ? version : null;
  return ouvrirDossierJeu(quoi, v);
});

ipcMain.handle("shader-open-folder", async () => {
  const mgr = shaderMgr();
  mgr.ensurePacksDir();
  try {
    const erreur = await shell.openPath(mgr.packsDir);   // rend une chaine, ne leve pas
    if (erreur) return { ok: false, error: erreur };
    return { ok: true, path: mgr.packsDir };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
});

/* ------------------------------------------------------------------ */
/* Boutique : un seul chemin, deux entrees                             */
/* ------------------------------------------------------------------ */
/*
 * La boutique a deux portes : l'onglet du launcher (IPC) et l'ecran en jeu
 * (API locale, core/LocalApi.js). Elles doivent debiter le MEME portefeuille
 * et emprunter le MEME chemin d'achat.
 *
 * Elles ne le faisaient pas. `onAchat` appelait `shop.buy()` sans condition,
 * alors que l'IPC bascule sur le relais des qu'une session Microsoft existe.
 * En mode Microsoft, acheter depuis le jeu debitait donc le solde LOCAL —
 * celui-la meme que `PlaytimeManager` cesse d'alimenter dans ce mode (voir
 * `shouldAward`). Deux issues, toutes deux fausses : « solde insuffisant »
 * alors que le portefeuille serveur est plein, ou bien, s'il restait des
 * coins d'une periode hors ligne, un achat qui reussit en local puis se fait
 * REVOQUER par `reconcileServerCosmetics` — le serveur ne connait pas cette
 * piece. Coins debites, piece reprise, aucun message.
 *
 * Le commentaire de `onAchat` annoncait pourtant le bon comportement, et
 * celui de `onBoutique` la bonne regle : « deux chemins d'achat divergeraient
 * un jour sur le prix ou sur la garde ». C'est exactement ce qui s'est
 * produit. Les deux portes passent desormais par les fonctions ci-dessous.
 */

/* Avis administratifs (DGFO) : montres une fois, puis confirmes au relais au
   releve suivant. Un avis que le relais n'a pas encore su lu ne se remontre pas. */
const avisMontres = new Set();
let avisAConfirmer = [];
function montrerAvis(liste) {
  for (const a of Array.isArray(liste) ? liste : []) {
    if (!a || typeof a.uid !== "string" || typeof a.texte !== "string") continue;
    if (!avisMontres.has(a.uid)) {
      avisMontres.add(a.uid);
      notifs.ajouter("banque", "ORYVEN BANQUE", a.texte);
    }
    if (!avisAConfirmer.includes(a.uid)) avisAConfirmer.push(a.uid);
  }
}

/** Solde et codes consommes, de la source qui fait foi dans le mode courant. */
async function portefeuille() {
  if (!liveSession) {
    /* Plus de session : le solde serveur retenu ne vaut plus rien, et le
       garder ferait afficher apres deconnexion le portefeuille d'un compte
       auquel on n'a plus acces. */
    shop.soldeServeur = null;
    return { balance: currency.balance, redeemedCodes: promo.redeemedCount(),
             source: "local", dgfo: false };
  }

  const lus = avisAConfirmer.slice(0, 10);
  const w = await walletRelay.get(lus);
  if (w.ok) {
    avisAConfirmer = avisAConfirmer.filter((u) => !lus.includes(u));
    montrerAvis(w.avis);
    /* Retenu pour la boutique : c'est sur ce solde-la qu'elle decide ce qui
       est abordable, et non sur `currency` qui ne bouge plus dans ce mode. */
    shop.soldeServeur = w.coins;
    // Les codes sont consommes par compte cote relais, plus par
    // installation : c'est ce compteur-la qui fait foi ici.
    return { balance: w.coins, redeemedCodes: w.redeemed_codes || 0,
             source: "serveur", origine: w.dernier_gain || null,
             baisse: w.derniere_baisse || null, dgfo: w.dgfo === true };
  }

  /* Relais muet, mais session bien vivante.
   *
   * Retomber sur `currency` afficherait le portefeuille hors-ligne — fige a
   * la valeur qu'il avait le jour de la connexion, vingt-huit chez le
   * proprietaire — a la place d'un portefeuille serveur a quinze mille. Une
   * coupure de deux secondes suffisait a faire clignoter le mauvais chiffre.
   *
   * Le dernier solde connu du serveur est certes peut-etre perime ; il reste
   * le bon ordre de grandeur, et il vient du bon portefeuille. */
  if (shop.soldeServeur != null) {
    /* Perime peut-etre, mais c'est bien le portefeuille du SERVEUR : le
       comparer au releve serveur suivant est legitime. */
    return { balance: shop.soldeServeur, redeemedCodes: promo.redeemedCount(),
             source: "serveur" };
  }

  return { balance: currency.balance, redeemedCodes: promo.redeemedCount(),
           source: "local" };
}

/**
 * Relit le solde qui fait foi et l'annonce a l'interface.
 *
 * La pastille du launcher etait peinte une seule fois, au chargement de la
 * page — donc AVANT que la session Microsoft soit retablie. Elle montrait
 * alors le portefeuille local, et plus rien ne la detrompait : ni la
 * reprise de session, ni la connexion, ni la deconnexion. Vingt-huit coins,
 * pour toute la duree du launcher.
 *
 * `currency.onChange` couvrait deja le mode hors-ligne. Il ne pouvait pas
 * couvrir l'autre : en mode Microsoft, `currency` ne change justement plus.
 */
async function annoncerSolde(raison) {
  let balance;
  try {
    ({ balance } = await portefeuille());
  } catch (e) {
    /* Ne rien annoncer vaut mieux qu'annoncer zero : l'interface garde le
       dernier chiffre connu, qui est au pire perime, jamais faux. */
    console.error("Solde non annonce (" + raison + ") : " + (e && e.message));
    return;
  }

  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) {
      w.webContents.send("coins-changed", { balance, delta: 0, reason: raison });
    }
  }
}

/* Achats en route vers le relais, et fin du dernier. Une reconciliation dont
   la liste a ete lue AVANT un achat et qui revient APRES lui ne connait pas
   la piece achetee : elle la retirait du coffre (« retiree par
   l'administration ») jusqu'au releve suivant. Elle n'agit donc pas si un
   achat a eu lieu pendant qu'elle lisait (voir reconcileServerCosmetics). */
let achatsServeurEnCours = 0;
let achatServeurFiniA = 0;

/** Achete une piece, par le relais en mode Microsoft, en local sinon. */
async function acheterPiece(id) {
  if (!liveSession) {
    const local = shop.buy(id);
    if (local && local.ok === true) noterMouvementPropre(currency.balance, "local");
    return local;
  }

  achatsServeurEnCours++;
  let r;
  try {
    r = await cosmeticRelay.buy(id);
  } finally {
    achatsServeurEnCours--;
    achatServeurFiniA = Date.now();
  }
  if (!r.ok) {
    const message = {
      deja_possede: "Tu possèdes déjà cette pièce.",
      piece_inconnue: "Cette pièce n'existe pas.",
      solde_insuffisant: r.missing != null
        ? `Il te manque ${montant(r.missing)} Ory Coins.`
        : "Solde insuffisant.",
    }[r.error] || "L'achat a échoué.";
    return { ok: false, error: r.error, missing: r.missing, message };
  }

  // Miroir local : l'achat est deja paye et attribue cote serveur, grant()
  // ne fait ici que mettre a jour le coffre local pour que le reste de
  // l'interface (owns/equip) n'ait pas a distinguer les deux modes.
  if (!cosmetics.owns(id)) cosmetics.grant(id);
  /* Reporte au repere : la synchronisation periodique ne doit voir ni une
     baisse de solde, ni un cadeau, dans ce que le joueur vient de payer. */
  notifs.reconnaitreCosmetique(id);
  if (Number.isFinite(r.coins)) noterMouvementPropre(r.coins, "serveur");
  /* Le nom vient du relais, a defaut du catalogue local : une reponse sans
     `item` levait ICI, apres le paiement, et le joueur lisait « erreur ». */
  const piece = r.item || cosmetics.get(id) || {};
  return { ok: true, item: piece, balance: r.coins,
           message: (piece.name || "Piece") + " acquis" };
}

/* En mode Microsoft, le solde affiche est celui du serveur : c'est ce qui
   rend l'achat (plus bas) fiable a afficher, plutot qu'un solde local qui
   ne bougerait pas au meme rythme que ce qui est reellement debite. En mode
   hors-ligne, rien ne change : il n'y a pas d'identite verifiee a associer
   a un portefeuille serveur. */
ipcMain.handle("wallet-get", async () => {
  const depart = Date.now();
  const { balance, redeemedCodes, source, origine, baisse, dgfo } = await portefeuille();
  /* La SOURCE compte autant que le chiffre. Le launcher a deux
     portefeuilles, et au demarrage le premier releve tombe avant que la
     session relais existe : il rend le local, le suivant rend le serveur.
     Sans la source, cet ecart se lisait comme un credit de quatorze mille
     pieces, annonce a CHAQUE lancement. */
  if (depart > mouvementPropreA) {
    observerNotifs({
      coins: Number.isFinite(balance) ? balance : undefined,
      source,
      origine: origine || null,
      baisse: baisse || null,
    });
  }
  return {
    balance,
    playtime: playtime.summary(),
    collection: cosmetics.stats(),
    redeemedCodes,
    totalCodes: promoHashes.entries.length,
    /* undefined quand le relais n'a pas repondu : l'interface garde ce qu'elle sait. */
    dgfo,
  };
});

/* --------------------------------------------------------------------
   Notifications : lecture, marquage, purge
   -------------------------------------------------------------------- */

/* La synchronisation periodique des cadeaux. Meme reconciliation que la
   boutique, mais forcee : le delai de soixante secondes de la reconciliation
   normale est fait pour les ouvertures de la boutique, pas pour un releve
   toutes les vingt secondes qui veut voir un cadeau arriver. */
ipcMain.handle("synchro-cadeaux", async () => {
  if (!liveSession) return { ok: true, ignore: "hors session" };
  try {
    const r = await reconcileServerCosmetics(liveSession.uuid, true);
    return { ok: r.ok === true };
  } catch (e) {
    return { ok: false, error: e && e.message };
  }
});

ipcMain.handle("notifs-etat", () => notifs.etat());

ipcMain.handle("notifs-lues", () => {
  notifs.marquerLues();
  return notifs.etat();
});

ipcMain.handle("notifs-vider", () => {
  notifs.vider();
  return notifs.etat();
});

ipcMain.handle("shop-meta", () => shop.meta());

/* Les icones voyagent une seule fois.
 *
 * Elles ne dependent d'aucun filtre et ne changent pas de la session : les
 * renvoyer avec chaque liste les faisait traverser le pont a chaque frappe
 * dans la recherche. Depuis les capes illustrees, dont l'icone porte le
 * dessin complet, elles pesaient 97 % du transfert. */
ipcMain.handle("shop-icons", () => shop.icons());

/* Le modele voxel d'un compagnon, pour l'apercu 3D.
 *
 * Il ne part pas avec `shop-icons` : les quarante-huit modeles pesent plus
 * que tout le reste du catalogue, et l'apercu n'en affiche qu'un a la fois —
 * celui de l'article que le joueur vient de selectionner. On le lit donc a
 * la demande.
 *
 * L'identifiant vient du renderer : `lire` ne le concatene jamais dans un
 * chemin sans l'avoir decompose en « pets.<style> » et retrouve le style
 * dans sa table. Un « pets.../../.. » ne designe aucun style connu et
 * ressort en refus, pas en lecture hors du dossier. */
/* Les images d'une cape animee, pour l'apercu 3D. A la demande, pour la
   meme raison que le modele d'un compagnon : une cape animee en pese douze. */
ipcMain.handle("shop-frames", (_e, id) => {
  if (typeof id !== "string" || id.length > 64) return { ok: false, error: "identifiant invalide" };
  return shop.frames(id);
});

ipcMain.handle("pet-model", (_e, id) => {
  if (typeof id !== "string" || id.length > 64) {
    return { ok: false, error: "identifiant invalide" };
  }
  return modelesCompagnons.lire(id);
});

ipcMain.handle("shop-list", async (_e, query) => {
  if (liveSession) await reconcileServerCosmetics(liveSession.uuid);

  /* Les entrees viennent du renderer : on ne garde que les champs connus,
     pour qu'un objet inattendu ne se propage pas dans la couche metier.
     La liste de ces champs est tenue par `requeteSure` dans ShopManager,
     et non recopiee ici : elle l'etait, il en manquait deux — `effet` et
     `affordable` — et les deux filtres correspondants etaient inertes chez
     le joueur alors que l'interface, le coeur et les tests les portaient.
     Voir le commentaire de `requeteSure`. */
  return shop.list(requeteSure(query));
});

/* L'aperçu « abordable » de shop-list reste calcule sur le solde local :
   sans consequence sur la securite (l'achat lui-meme est toujours revalide
   ci-dessous, cote serveur en mode Microsoft), seulement une estimation qui
   peut retarder d'un cran par rapport au vrai solde. */
ipcMain.handle("shop-buy", async (_e, id) => {
  if (typeof id !== "string" || id.length > 80) return { ok: false, message: "Requete invalide." };
  const r = await acheterPiece(id);

  /* Confirmation d'achat. Notee ICI plutot que deduite d'une variation de
     solde : l'achat est le seul evenement dont le launcher soit la source,
     donc le seul qu'il puisse nommer avec certitude. Le deduire du solde
     donnerait « credit recu » pour une depense.

     Le solde qui suit est aussi porte au repere, sinon la baisse serait
     comparee au tour suivant contre un solde d'avant l'achat.

     Ce report-la ne se faisait pas : la ligne lisait `r.coins`, et
     `acheterPiece` nomme ce champ `balance` — `coins` est le nom que le
     RELAIS emploie, et la traduction a lieu dans `acheterPiece`. La
     condition etait donc fausse pour toujours, le repere restait au solde
     d'avant l'achat, et l'intention ci-dessus n'etait qu'une intention.

     Ce que cela coutait au joueur : les hausses sont comparees au repere,
     et seules celles d'au moins SEUIL_CREDIT (200) sont annoncees. Apres
     l'achat d'une piece a mille cinq cents coins, un credit
     d'administrateur de mille passait sous un repere trop haut — solde
     reel plus bas qu'avant, donc aucune hausse vue, donc aucune
     annonce — et le repere se realignait en silence. Le cadeau n'etait
     jamais dit. */
  /* Un achat peut equiper la piece dans la foulee : il compte donc parmi
     les chemins qui changent l'equipement. */
  return apresChangementCosmetique(noterAchat(r), "achat");
});

/** La confirmation d'un achat reussi, pour les deux portes de la boutique. */
function noterAchat(r) {
  if (r && r.ok === true) {
    try {
      const nom = (r.item && (r.item.name || r.item.id)) || "Cosmetique";
      notifs.ajouter("achat", "Achat confirme", nom, "good");
      if (Number.isFinite(r.balance)) observerNotifs({ coins: r.balance });
    } catch (e) { console.warn("Notifications : " + (e && e.message)); }
  }
  return r;
}

ipcMain.handle("cosmetic-equip", (_e, id) => {
  if (typeof id !== "string" || id.length > 80) return { ok: false, error: "requete invalide" };
  return apresChangementCosmetique(cosmetics.equip(id), "equipement");
});

ipcMain.handle("cosmetic-unequip", (_e, key) => {
  if (typeof key !== "string" || key.length > 80) return { ok: false, error: "requete invalide" };
  return apresChangementCosmetique(cosmetics.unequip(key), "retrait");
});

/* Retirer tout d'un geste.
 *
 * `ShopManager.unequipAll()` existait, complete et correcte, sans un seul
 * appelant — ni interface, ni canal. Treize emplacements se vidaient donc un
 * par un, treize clics, alors que le code pour le faire d'un coup etait la.
 * C'est la meme forme de defaut que partout ailleurs dans cette passe : une
 * chaine cablee d'un seul cote. */
ipcMain.handle("cosmetic-unequip-all", () =>
  apresChangementCosmetique(cosmetics.unequipAll(), "retrait total"));

ipcMain.handle("cosmetic-equipped", () => cosmetics.equippedAll());

/* En mode Microsoft, le code est valide et credite par le relais : c'est le
   portefeuille serveur qui compte, et c'est le seul que la boutique sache
   debiter. Le crediter localement, comme on le faisait, marquait le code
   comme consomme et versait des coins dans un solde que l'interface
   n'affichait meme pas — le joueur perdait le code sans rien recevoir. */
ipcMain.handle("promo-redeem", async (_e, code) => {
  if (typeof code !== "string" || code.length > 4000) {
    return { ok: false, code: "format", message: "Code invalide." };
  }

  if (liveSession) {
    const r = await walletRelay.redeemPromo(code);
    if (!r.ok) {
      const message = {
        code_invalide: "Code invalide.",
        deja_utilise: "Ce code a deja ete utilise sur ce compte.",
        session_expiree: "Session Microsoft expiree, reconnecte-toi.",
        trop_de_requetes: "Trop de tentatives. Patiente une minute.",
        /* Le relais refuse un code qui ferait depasser le plafond du compte
           courant : le code reste utilisable plus tard, ce n'est pas une panne. */
        compte_plein: "Ton compte courant est plein : depose des Ory Coins en epargne, puis reessaie. Le code reste valable.",
      }[r.error] || "Verification impossible pour l'instant.";
      return { ok: false, code: r.error, message };
    }
    if (Number.isFinite(r.coins)) noterMouvementPropre(r.coins, "serveur");
    return {
      ok: true,
      coins: r.credited,
      balance: r.coins,
      message: `+${montant(r.credited)} Ory Coins`,
    };
  }

  const local = await promo.redeem(code);
  /* Le portefeuille local aussi : un code de plus de deux cents pieces
     s'annoncait sinon comme un credit d'administrateur. */
  if (local && local.ok === true) noterMouvementPropre(currency.balance, "local");
  return local;
});

/* --------------------------------------------------------------------
   Joueurs en ligne
   --------------------------------------------------------------------

   Le relais enumere ses cles de presence et rend un nombre. La route porte
   deja un cache d'isolat de deux minutes, dimensionne sur le quota LIST du
   plan gratuit ; le launcher n'a donc pas a se retenir d'appeler, mais il
   n'y gagnerait rien non plus a le faire souvent — d'ou le rythme calme
   cote interface.

   Une panne rend `ok:false` et l'interface masque simplement le compteur.
   Afficher « 0 en ligne » serait une AFFIRMATION, et une panne n'en est
   pas une. */
const EN_LIGNE_URL = relais.url("/v1/en-ligne");

/* Ce que le demarrage demande d'avance.
 *
 * Version publiee et joueurs en ligne sont lus des le lancement, pendant que
 * la fenetre de chargement s'affiche, au lieu d'attendre que l'interface
 * soit construite pour les demander. Le premier appel de l'interface recoit
 * la reponse deja en route ; les suivants interrogent a nouveau. */
const prechargement = new Map();

function precharger(nom, fn) {
  prechargement.set(nom, Promise.resolve().then(fn));
}

function premierAppel(nom, fn) {
  const p = prechargement.get(nom);
  if (p) { prechargement.delete(nom); return p; }
  return fn();
}

ipcMain.handle("en-ligne", () => premierAppel("en-ligne", lireEnLigne));

async function lireEnLigne() {
  try {
    const r = await auth.getJson(EN_LIGNE_URL);
    if (!r || r.ok !== true || !Number.isFinite(r.enLigne)) {
      return { ok: false };
    }
    return { ok: true, enLigne: r.enLigne, complet: r.complet !== false };
  } catch (e) {
    console.warn("Joueurs en ligne indisponible : " + (e && e.message));
    return { ok: false };
  }
}

ipcMain.handle("app-info", () => ({
  version: app.getVersion(),
  electron: process.versions.electron,
  node: process.versions.node,
  chrome: process.versions.chrome,
  platform: process.platform,
  dataDir: DATA_DIR,
}));


/* ================================================================== */
/* Mise a jour du launcher                                             */
/* ================================================================== */

/*
 * Differentielle (seuls les blocs qui changent sont telecharges), verifiee
 * (manifeste signe Ed25519 + empreintes), et reversible (l'echange journalise
 * ses pas et remet l'ancienne version au moindre echec). Voir core/Updater.js.
 *
 * Deroule : le joueur clique « Mettre a jour » -> preparation dans un dossier
 * a part pendant que le launcher reste utilisable -> « Redemarrer » -> le
 * launcher se ferme, un script detache echange les fichiers et relance.
 * Rien n'est jamais installe sans ce clic, et jamais pendant une partie.
 */
const MAJ_STAGING = path.join(app.getPath("userData"), "maj");
const MAJ_RESULTAT = path.join(app.getPath("userData"), "maj-resultat.txt");
const MAJ_URL_LIEN = relais.url("/v1/maj/lien");

let majEtat = { phase: "inactif" };
let majAnnule = false;
let majEnCours = null;
let majEchangeLance = false;

function majDiffuser() {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send("maj-etat", majEtat);
  }
}
function majPoser(e) { majEtat = e; majDiffuser(); }

/** Le message montre au joueur : jamais un chemin ni une trace. */
function majMessage(e) {
  const code = e && e.code;
  const t = {
    dossier_protege: "Le launcher est installe dans un dossier protege : reinstalle-le depuis le site.",
    trop_ancienne: "Cette version est trop ancienne pour se mettre a jour seule : reinstalle-la depuis le site.",
    pas_plus_recente: "Tu as deja la derniere version.",
    publication_en_cours: "Une publication est en cours : reessaie dans quelques minutes.",
    signature_invalide: "La mise a jour n'a pas pu etre authentifiee : elle est refusee.",
    hash_incorrect: "Un fichier telecharge est corrompu : reessaie.",
    annule: "Mise a jour annulee.",
    reseau: "Le serveur de mises a jour ne repond pas : reessaie plus tard.",
    relais: "Le serveur de mises a jour ne repond pas : reessaie plus tard.",
  };
  if (t[code]) return t[code];
  if (code === "ENOSPC") return "Le disque est plein : libere de la place, puis reessaie.";
  if (["EPERM", "EACCES", "EBUSY"].includes(code)) return "Un fichier de la mise a jour est bloque, souvent par l'antivirus : attends un instant, puis reessaie.";
  /* Un message systeme porte le chemin, donc le nom de session du joueur : seul
     le code est montre, le detail reste dans le journal. */
  const detail = e instanceof MAJ.ErreurMaj ? e.message : (code || "erreur inconnue");
  return "La mise a jour a echoue : " + String(detail).slice(0, 160);
}

function majInstallable() {
  if (!app.isPackaged) return { ok: false, error: "dev", message: "Mise a jour automatique indisponible hors version installee." };
  if (process.platform !== "win32") return { ok: false, error: "plateforme", message: "Mise a jour automatique disponible sous Windows." };
  if (!liveSession) return { ok: false, error: "compte_hors_ligne", message: "Connecte-toi avec un compte Microsoft pour mettre a jour." };
  return null;
}

async function majLien(nom) {
  const r = await relayPost(MAJ_URL_LIEN, { nom });
  if (!r || r.status !== 200 || !r.body || r.body.ok !== true) {
    throw new MAJ.ErreurMaj("relais", "Lien de mise a jour refuse (HTTP " + (r && r.status) + ").");
  }
  return { version: String(r.body.version || ""), url: String(r.body.url || "") };
}

ipcMain.handle("maj-etat", () => {
  /* Au demarrage qui suit un echange : le script a laisse son compte rendu. On
     le rend une fois, puis on libere le dossier de preparation (le script y
     vivait jusqu'a la fin). */
  const res = MAJ.lireResultat(MAJ_RESULTAT);
  /* Par MAJ.nettoyer et jamais par le `fs` d'ici : voir l'en-tete d'Updater.js. */
  if (!majEnCours && !majEchangeLance && (res || MAJ.aNettoyer(MAJ_STAGING))) MAJ.nettoyer(MAJ_STAGING);
  if (res) {
    majEtat = res.ok
      ? { phase: "termine", version: res.version }
      : { phase: "echec", message: "La mise a jour n'a pas pu etre installee (" + String(res.raison).slice(0, 120) + "). Ta version precedente a ete remise en place." };
  }
  return majEtat;
});

ipcMain.handle("maj-installer", async () => {
  const non = majInstallable();
  if (non) return non;
  if (majEnCours || majEchangeLance) return { ok: true, deja: true };
  majAnnule = false;
  majPoser({ phase: "preparation", octets: 0, total: 0, vitesse: 0, reste: null, fichiers: 0, totalFichiers: 0, etape: "verification" });

  const debut = Date.now();
  let dernier = 0;
  majEnCours = (async () => {
    try {
      const r = await preparerMiseAJour({
        dossier: path.dirname(process.execPath),
        versionCourante: app.getVersion(),
        cle: CLE_MAJ,
        staging: MAJ_STAGING,
        lien: majLien,
        annule: () => majAnnule,
        progres: (p) => {
          const maintenant = Date.now();
          if (p.phase === "telechargement" && maintenant - dernier < 150) return; // 6 a 7 fois par seconde suffisent
          dernier = maintenant;
          const ecoule = Math.max(1, maintenant - debut) / 1000;
          const vitesse = p.octets / ecoule;
          majPoser({
            phase: "preparation", etape: p.phase,
            octets: p.octets, total: p.total, vitesse,
            reste: vitesse > 0 && p.total > p.octets ? Math.round((p.total - p.octets) / vitesse) : null,
            fichiers: p.fichiers, totalFichiers: p.totalFichiers,
          });
        },
      });
      majPoser({ phase: "pret", version: r.version, supprimes: r.supprimes });
    } catch (e) {
      if (e && e.code === "annule") majPoser({ phase: "inactif" });
      else {
        console.warn("Mise a jour : " + (e && e.stack || e));
        majPoser({ phase: "erreur", message: majMessage(e) });
      }
    } finally {
      majEnCours = null;
    }
  })();
  return { ok: true };
});

ipcMain.handle("maj-annuler", () => {
  majAnnule = true;
  if (!majEnCours) majPoser({ phase: "inactif" });
  return { ok: true };
});

ipcMain.handle("maj-redemarrer", () => {
  /* Un second clic lancerait un second script, qui effacerait la sauvegarde du premier. */
  if (majEchangeLance) return { ok: true, deja: true };
  if (majEtat.phase !== "pret") return { ok: false, error: "pas_prete", message: "Aucune mise a jour n'est prete." };
  if (parties.size > 0) {
    return { ok: false, error: "partie_en_cours", message: "Une partie est ouverte : ferme-la, puis redemarre." };
  }
  try {
    MAJ.lancerApplication({
      dossier: path.dirname(process.execPath),
      staging: MAJ_STAGING,
      exe: path.basename(process.execPath),
      pid: process.pid,
      version: majEtat.version,
      resultat: MAJ_RESULTAT,
      supprimes: majEtat.supprimes || [],
    });
    majEchangeLance = true;
  } catch (e) {
    console.warn("Mise a jour : " + (e && e.stack || e));
    majPoser({ phase: "erreur", message: majMessage(e) });
    return { ok: false, error: "echec", message: majEtat.message };
  }
  /* Laisse la reponse partir, puis ferme : c'est la fermeture qui libere l'exe. */
  setTimeout(() => app.quit(), 150);
  return { ok: true };
});

/* ================================================================== */
/* IPC : version publiee                                               */
/* ================================================================== */

/*
 * Le launcher n'avait aucun moyen de savoir qu'il etait perime, ni le
 * joueur de l'apprendre. Chaque exemplaire installe restait fige sur sa
 * version pour toujours.
 *
 * Cette verification INFORME seulement. L'installation (plus bas, « Mise a
 * jour du launcher ») ne part que sur un geste du joueur, et ne fait confiance
 * a rien de ce que le reseau designe : tout vient d'un manifeste signe par une
 * cle dont la partie publique est gravee dans le launcher (core/CleMaj.js).
 */

const VERSION_URL = relais.url("/v1/version");
const RetardVersion = require("./core/RetardVersion");

/** Compare deux versions « x.y.z ». Rend <0, 0 ou >0. */
function comparerVersions(a, b) {
  const na = String(a || "").split(".").map((n) => parseInt(n, 10) || 0);
  const nb = String(b || "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(na.length, nb.length); i++) {
    const d = (na[i] || 0) - (nb[i] || 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

ipcMain.handle("version-check", () => premierAppel("version-check", verifierVersion));

async function verifierVersion() {
  const courante = app.getVersion();
  try {
    const r = await auth.getJson(VERSION_URL);
    if (!r || r.ok !== true || !r.version) {
      return { ok: true, courante, aJour: true, indisponible: true };
    }

    const retard = comparerVersions(courante, r.version) < 0;
    /* Une version minimale posee au-dessus de la notre veut dire que
       celle-ci a ete retiree : c'est le seul levier pour couper d'un coup
       une version dont on decouvre qu'elle est dangereuse. */
    const obsolete = !!r.minimum && comparerVersions(courante, r.minimum) < 0;
    /* Deux versions de retard ou plus : le jeu ne se lance plus (hors admin). */
    const obligatoire = RetardVersion.miseAJourObligatoire(courante, r.version);

    return {
      ok: true,
      courante,
      derniere: r.version,
      aJour: !retard,
      obsolete,
      obligatoire,
      /* L'adresse n'est transmise que si elle est https et sur un domaine
         qu'on ouvrirait de toute facon : elle finit dans openExternal, qui
         la revalide, mais mieux vaut ne pas promener une adresse qu'on
         sait deja mauvaise jusque dans l'interface. */
      url: typeof r.url === "string" && /^https:\/\//.test(r.url) ? r.url : "",
      notes: typeof r.notes === "string" ? r.notes.slice(0, 2000) : "",
    };
  } catch (e) {
    /* Une verification qui echoue ne doit jamais empecher de jouer : le
       relais peut etre injoignable pour mille raisons qui ne regardent pas
       le joueur. */
    return { ok: true, courante, aJour: true, indisponible: true, error: e.message };
  }
}
/* ================================================================== */
/* IPC : authentification                                              */
/* ================================================================== */

ipcMain.on("auth-cancel", () => { cancelAuth = true; });

/**
 * Regles de pseudo appliquees par Minecraft en mode hors-ligne :
 * 3 a 16 caracteres, lettres/chiffres/underscore uniquement.
 *
 * On les applique ici plutot que de laisser passer : un pseudo invalide
 * n'est pas refuse par le launcher mais par le serveur, au moment de la
 * connexion, avec un message obscur. Autant le dire tout de suite.
 */
const PSEUDO_RE = /^[A-Za-z0-9_]{3,16}$/;

function pseudoInvalide(nom) {
  if (typeof nom !== "string") return "Pseudo manquant.";
  const n = nom.trim();
  if (n.length === 0) return "Choisis un pseudo.";
  if (n.length < 3) return "Trop court : 3 caracteres minimum.";
  if (n.length > 16) return "Trop long : 16 caracteres maximum.";
  if (!PSEUDO_RE.test(n)) return "Lettres, chiffres et _ uniquement.";
  return null;
}

/** UUID hors-ligne deterministe, calcule comme le fait un serveur offline. */
function uuidHorsLigne(nom) {
  const h = crypto.createHash("md5").update("OfflinePlayer:" + nom).digest();
  h[6] = (h[6] & 0x0f) | 0x30;
  h[8] = (h[8] & 0x3f) | 0x80;
  const hex = h.toString("hex");
  return hex.slice(0,8)+"-"+hex.slice(8,12)+"-"+hex.slice(12,16)+"-"+hex.slice(16,20)+"-"+hex.slice(20);
}

/* =========================================================================
   Comptes Minecraft supplementaires
   =========================================================================

   Le compte du LAUNCHER (cfg.account, session.bin) porte la licence Oryven,
   le portefeuille et les amis. Les comptes d'ici sont une liste a part, de
   comptes Minecraft qu'on peut choisir pour LANCER le jeu — sans jamais
   deconnecter le launcher.

   Enregistrer un compte ne lui donne aucun droit : sa licence est verifiee
   par le relais, a partir du jeton de CE compte, a chaque lancement. Une
   licence ne se partage pas entre comptes. */
const { ComptesMc, normaliser: normaliserUuid } = require("./core/ComptesMc");
const COMPTES_FILE = path.join(DATA_DIR, "comptes-mc.bin");

const comptesMc = new ComptesMc({
  lire() {
    if (!fs.existsSync(COMPTES_FILE) || !safeStorage.isEncryptionAvailable()) return null;
    try { return safeStorage.decryptString(fs.readFileSync(COMPTES_FILE)); }
    catch (e) { console.error("Comptes Minecraft : fichier illisible — " + e.message); return null; }
  },
  ecrire(texte) {
    /* Jamais en clair : ce fichier porte des jetons de reprise Microsoft. */
    if (!safeStorage.isEncryptionAvailable()) throw new Error("chiffrement du systeme indisponible");
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(COMPTES_FILE, safeStorage.encryptString(texte), { mode: 0o600 });
  },
});

/* Derniere licence connue de chaque compte, en memoire : ce qu'affiche le
   gestionnaire pendant qu'une verification repart en arriere-plan. */
const licencesMc = new Map();
let licencePrincipale = null;

function resumeLicence(lic) {
  if (!lic || lic.ok === false) return null;   // panne : on ne sait pas, on ne conclut pas
  return {
    licensed: lic.licensed === true,
    status: lic.status || (lic.licensed ? "active" : "pending"),
    motif: lic.motif || null,
  };
}

/** Le compte choisi pour jouer : un compte supplementaire, ou null = le principal. */
function compteJeuValide() {
  const id = normaliserUuid(cfg.compteJeu);
  if (!id || !comptesMc.existe(id)) return null;
  if (cfg.account && normaliserUuid(cfg.account.uuid) === id) return null;
  return id;
}

/** Licence d'un compte a partir d'un jeton Minecraft DEJA obtenu. */
async function licencePourJeton(mcToken, uuid) {
  const s = await auth.obtenirSessionRelais(mcToken, uuid);
  return auth.checkLicense(s.token);
}

/**
 * Ouvre une session pour un compte supplementaire : rafraichit son jeton,
 * l'enregistre (Microsoft en emet un nouveau a chaque usage) et verifie SA
 * licence aupres du relais.
 */
async function sessionCompteMc(uuid) {
  const rt = comptesMc.jeton(uuid);
  if (!rt) throw new Error("compte inconnu");

  const r = await auth.refresh(clientIdActif(), rt);
  if (normaliserUuid(r.profile.uuid) !== normaliserUuid(uuid)) {
    throw new Error("ce jeton ne correspond plus au compte enregistre");
  }
  if (r.refreshToken) comptesMc.majJeton(uuid, r.refreshToken);

  const lic = await licencePourJeton(r.mcToken, r.profile.uuid);
  const resume = resumeLicence(lic);
  if (resume) licencesMc.set(normaliserUuid(uuid), resume);
  return { r, lic };
}

const verifications = new Map();

ipcMain.handle("comptes-liste", () => {
  const msa = (cfg.authMode || "msa") === "msa";
  const a = cfg.account && cfg.account.mode === "msa" ? cfg.account : null;
  return {
    ok: true,
    msa,
    principal: a ? {
      uuid: normaliserUuid(a.uuid), name: a.name, skinUrl: a.skinUrl || "",
      licence: licencePrincipale,
    } : null,
    autres: comptesMc.liste().map((c) => ({
      uuid: c.uuid, name: c.name, skinUrl: c.skinUrl,
      licence: licencesMc.get(c.uuid) || null,
    })),
    selectionne: compteJeuValide(),
  };
});

ipcMain.handle("comptes-verifier", async (_e, uuid) => {
  const id = normaliserUuid(uuid);
  if (!id) return { ok: false, error: "compte invalide" };
  if (verifications.has(id)) return verifications.get(id);

  const p = (async () => {
    try {
      if (cfg.account && normaliserUuid(cfg.account.uuid) === id) {
        if (!liveSession) return { ok: false, error: "session absente" };
        const lic = await auth.checkLicense(await jetonRelais(), jetonRelaisApresRefus);
        licencePrincipale = resumeLicence(lic) || licencePrincipale;
        return { ok: lic.ok !== false, licence: licencePrincipale, error: lic.error || null };
      }
      if (!comptesMc.existe(id)) return { ok: false, error: "compte inconnu" };
      const { lic } = await sessionCompteMc(id);
      return { ok: lic.ok !== false, licence: licencesMc.get(id) || null, error: lic.error || null };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  })().finally(() => verifications.delete(id));

  verifications.set(id, p);
  return p;
});

let ajoutCompteEnCours = false;

ipcMain.handle("comptes-ajouter", async () => {
  if (!cfg.account || cfg.account.mode !== "msa") {
    return { ok: false, error: "Connecte-toi d'abord avec ton compte Microsoft." };
  }
  if (ajoutCompteEnCours) return { ok: false, error: "Un ajout est deja en cours." };
  ajoutCompteEnCours = true;
  cancelAuth = false;
  try {
    const r = await auth.login(clientIdActif(), {
      onCode: (dc) => win && win.webContents.send("auth-code", {
        userCode: dc.userCode, verificationUri: dc.verificationUri, expiresIn: dc.expiresIn,
      }),
      onTick: (left) => win && win.webContents.send("auth-tick", { left }),
      shouldCancel: () => cancelAuth,
    });

    const id = normaliserUuid(r.profile.uuid);
    if (id === normaliserUuid(cfg.account.uuid)) {
      return { ok: false, error: "C'est deja le compte de ton launcher." };
    }
    if (!r.refreshToken) {
      return { ok: false, error: "Microsoft n'a pas delivre de jeton de reprise." };
    }

    const e = comptesMc.ajouter(r.profile, r.refreshToken);
    if (!e.ok) return e;

    /* La licence de CE compte, avec son propre jeton. Une panne n'annule
       pas l'ajout : le compte est enregistre, son statut reste inconnu. */
    try {
      const resume = resumeLicence(await licencePourJeton(r.mcToken, r.profile.uuid));
      if (resume) licencesMc.set(id, resume);
    } catch (err) {
      console.warn("Licence du compte ajoute non verifiee : " + err.message);
    }
    return { ok: true, ajoute: e.ajoute, name: r.profile.name, uuid: id };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    ajoutCompteEnCours = false;
  }
});

ipcMain.handle("comptes-retirer", (_e, uuid) => {
  const id = normaliserUuid(uuid);
  if (!id || !comptesMc.retirer(id)) return { ok: false, error: "compte introuvable" };
  licencesMc.delete(id);
  if (normaliserUuid(cfg.compteJeu) === id) {
    delete cfg.compteJeu;
    writeCfg(cfg);
  }
  return { ok: true };
});

ipcMain.handle("comptes-choisir", (_e, uuid) => {
  const id = normaliserUuid(uuid);
  const principal = cfg.account ? normaliserUuid(cfg.account.uuid) : "";
  if (!id || id === principal) {
    delete cfg.compteJeu;
  } else if (comptesMc.existe(id)) {
    cfg.compteJeu = id;
  } else {
    return { ok: false, error: "compte introuvable" };
  }
  writeCfg(cfg);
  return { ok: true, selectionne: compteJeuValide() };
});

ipcMain.handle("auth-login", async (_e, opts) => {
  const mode = cfg.authMode || "msa";

  if (mode === "offline") {
    // Pseudo fourni par l'interface, sinon celui deja enregistre.
    // Plus de repli silencieux sur « Joueur » : sans pseudo on le demande.
    const brut = (opts && typeof opts.name === "string" && opts.name.trim())
      || (cfg.account && cfg.account.name)
      || "";

    const probleme = pseudoInvalide(brut);
    if (probleme) return { ok: false, needName: true, error: probleme };

    const name = brut.trim();
    cfg.account = { name, uuid: uuidHorsLigne(name), mode: "offline" };
    writeCfg(cfg);
    return { ok: true, account: cfg.account };
  }

  cancelAuth = false;
  try {
    const r = await auth.login(clientIdActif(), {
      onCode: (dc) => win && win.webContents.send("auth-code", {
        userCode: dc.userCode, verificationUri: dc.verificationUri, expiresIn: dc.expiresIn,
      }),
      onTick: (left) => win && win.webContents.send("auth-tick", { left }),
      shouldCancel: () => cancelAuth,
    });

    /* Une reprise encore en vol ne doit pas ecraser ce compte-ci. */
    generationSession++;
    cfg.account = {
      name: r.profile.name,
      uuid: r.profile.uuid,
      avatarUrl: r.profile.avatarUrl,
      skinUrl: r.profile.skinUrl,
      /* La largeur des bras, dite par Mojang. Deduite de l'UUID — ce que
         fait le jeu faute de mieux — elle est fausse une fois sur deux, et
         l'apercu hors partie dessine alors un bras de trop. */
      variante: r.profile.variante,
      mode: "msa",
    };
    writeCfg(cfg);
    if (r.refreshToken) saveSecret(r.refreshToken);
    liveSession = { name: r.profile.name, uuid: r.profile.uuid, accessToken: r.mcToken, type: "msa",
                    mcExpiresAt: r.mcExpiresAt };
    /* Un compte devenu le compte du launcher n'a plus rien a faire dans la
       liste des comptes supplementaires. */
    comptesMc.retirer(r.profile.uuid);
    licencesMc.delete(normaliserUuid(r.profile.uuid));
    if (normaliserUuid(cfg.compteJeu) === normaliserUuid(r.profile.uuid)) delete cfg.compteJeu;
    licencePrincipale = null;
    oublierReperes();
    /* Le droit admin appartenait au compte PRECEDENT : un nouveau compte le
       reprouve par sa propre licence (meme regle que la deconnexion). */
    adminVerifie = false;
    await poserSessionRelais(r);
    /* Sans attendre : le jeton de presence ne sert qu'au badge, et une
       connexion reussie ne doit pas se faire retarder par lui. */
    obtenirJetonPresence().catch(() => {});
    /* Le portefeuille change de source en meme temps que la session : sans
       cette annonce, la pastille garde le solde hors-ligne jusqu'au premier
       achat. */
    annoncerSolde("connexion").catch(() => {});
    return { ok: true, account: cfg.account, encrypted: !!cfg.secretEncrypted };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

/* `liveSession` est declaree en tete du fichier, avant les fermetures qui la
   lisent — voir le commentaire qui l'accompagne. */

/**
 * Obtient une session de relais par preuve de certificat, sans bloquer.
 *
 * Un echec ici n'annule pas la connexion : le joueur est bel et bien
 * authentifie aupres de Microsoft et de Mojang, et le jeu se lance. Seules
 * les fonctions en ligne resteront muettes, et le barrage de licence le dit
 * desormais honnetement. Faire echouer la connexion entiere pour une panne
 * de NOTRE service serait la reaction disproportionnee que ce projet a
 * deja payee une fois.
 *
 * La cause est journalisee : c'est ce qui manquait le 13/09/2026, ou trois
 * `catch` muets d'affilee ont fait accuser tour a tour le compte du joueur,
 * l'approbation de Mojang et le jeton de reprise.
 */
async function poserSessionRelais(r) {
  const visee = liveSession;
  try {
    const sess = await auth.obtenirSessionRelais(r.mcToken, r.profile.uuid);
    /* Seulement sur la session pour laquelle on l'a demandee : une
       deconnexion ou un changement de compte pendant la preuve ne doit pas
       recevoir le jeton d'un autre. */
    if (liveSession && liveSession === visee) {
      liveSession.relayToken = sess.token;
      /* Le relais donne la duree de vie (12 h) : on la retient pour
         renouveler AVANT l'expiration plutot qu'apres un 401. */
      const ttl = Number(sess.ttl);
      liveSession.relayExpiresAt = Number.isFinite(ttl) && ttl > 0
        ? Date.now() + ttl * 1000 : 0;
    }
  } catch (e) {
    console.error("Session de relais indisponible : " + e.message);
  }
}

/* ------------------------------------------------------------------ */
/* Temps de jeu verse au portefeuille serveur                          */
/* ------------------------------------------------------------------ */

/**
 * En mode Microsoft, le temps de jeu doit alimenter le portefeuille SERVEUR :
 * c'est celui que la boutique debite. Tant que seul le portefeuille local
 * etait credite, le joueur connecte a Microsoft avait zero coin a vie et
 * chaque achat echouait sur « solde insuffisant » — la boutique etait
 * inutilisable dans le seul mode ou licence, amis et cosmetiques existent.
 *
 * Le launcher annonce la duree jouee depuis le dernier versement ; le relais
 * la plafonne par sa propre horloge. Un client modifie qui annoncerait des
 * heures n'obtiendrait donc rien de plus que le temps reellement ecoule.
 */
const PLAYTIME_CLAIM_INTERVAL_MS = 5 * 60 * 1000;
let claimTimer = null;
let lastClaimedMs = 0;

async function claimPlaytime(reason) {
  if (!liveSession) return;

  const total = playtime.totalMs;
  const delta = total - lastClaimedMs;
  if (delta <= 0) return;

  /* On avance le repere AVANT l'appel : si deux versements se chevauchaient,
     le second annoncerait a nouveau la meme duree. Le relais la plafonnerait
     de toute facon, mais autant ne pas la reclamer deux fois. */
  lastClaimedMs = total;

  const r = await walletRelay.claimPlaytime(delta);
  if (!r.ok) {
    // Echec : la duree redevient reclamable au prochain passage.
    lastClaimedMs = total - delta;
    console.warn("Temps de jeu non verse (" + reason + ") :", r.error);
    return;
  }

  /* Le temps de jeu verse est un gain que le joueur connait : on le porte
     au repere pour que la synchronisation ne l'annonce pas comme un credit. */
  if (Number.isFinite(r.coins)) {
    noterMouvementPropre(r.coins, "serveur", { type: "reward", description: "temps de jeu" });
  }
  if (r.credited > 0) {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) {
        w.webContents.send("coins-changed",
          { balance: r.coins, delta: r.credited, reason: "temps de jeu" });
      }
    }
  }
}

function startPlaytimeClaims() {
  if (claimTimer || !liveSession) return;
  lastClaimedMs = playtime.totalMs;
  claimTimer = setInterval(() => { claimPlaytime("en cours").catch(() => {}); },
                           PLAYTIME_CLAIM_INTERVAL_MS);
}

function stopPlaytimeClaims() {
  if (claimTimer) { clearInterval(claimTimer); claimTimer = null; }
  claimPlaytime("fin de partie").catch(() => {});
}

/* Reprise lancee des le demarrage, AVANT que l'interface soit chargee.
 *
 * La chaine Microsoft -> Xbox -> Mojang -> relais est la plus longue attente
 * du lancement. L'interface la demandait une fois peinte, si bien que le
 * joueur voyait un launcher ouvert mais vide pendant plusieurs secondes.
 * Lancee ici, elle avance pendant que la fenetre de chargement s'affiche et
 * que la page se construit ; le premier `auth-restore` recoit cette promesse
 * deja entamee au lieu d'en commencer une. Une seule fois : les suivants
 * (reconnexion, bouton) refont une reprise fraiche. */
let repriseDuDemarrage = null;

function lancerRepriseDuDemarrage() {
  if ((cfg.authMode || "msa") !== "msa" || !fs.existsSync(SECRET_FILE)) return;
  repriseDuDemarrage = reprendreSession().catch((e) => ({ ok: false, error: e && e.message }));
}

ipcMain.handle("auth-restore", async () => {
  if (repriseDuDemarrage) {
    const p = repriseDuDemarrage;
    repriseDuDemarrage = null;
    return p;
  }
  return reprendreSession();
});

async function reprendreSession() {
  if (cfg.account && cfg.account.mode === "offline") return { ok: true, account: cfg.account };
  const rt = loadSecret();
  if (!rt) {
    /* Rendre `{ ok: false }` nu laissait l'interface sans rien a dire.
       L'identifiant d'application ne peut plus manquer — il est embarque —
       donc il ne reste qu'une cause, et le message la nomme. Le renvoi « se
       repare dans les Options » designait de toute facon un champ que
       l'interface actuelle n'a pas. */
    return {
      ok: false,
      error: "jeton de reprise illisible (chiffrement du systeme indisponible, "
        + "ou fichier ecrit par une autre installation)",
    };
  }
  const generation = generationSession;
  try {
    const r = await auth.refresh(clientIdActif(), rt);
    /* Deconnexion (ou autre connexion) pendant le rafraichissement : on
       n'ecrit rien, sinon le compte ferme reapparaitrait (H3). */
    if (generation !== generationSession) {
      return { ok: false, annulee: true, error: "reprise annulee : la session a change entre-temps" };
    }
    cfg.account = {
      name: r.profile.name, uuid: r.profile.uuid,
      avatarUrl: r.profile.avatarUrl, skinUrl: r.profile.skinUrl,
      variante: r.profile.variante, mode: "msa",
    };
    writeCfg(cfg);
    if (r.refreshToken) saveSecret(r.refreshToken);
    liveSession = { name: r.profile.name, uuid: r.profile.uuid, accessToken: r.mcToken, type: "msa",
                    mcExpiresAt: r.mcExpiresAt };
    await poserSessionRelais(r);
    if (generation !== generationSession) {
      return { ok: false, annulee: true, error: "reprise annulee : la session a change entre-temps" };
    }
    obtenirJetonPresence().catch(() => {});
    /* Cas le plus courant, et celui qui manquait : au demarrage, la page est
       peinte avant la reprise de session. */
    annoncerSolde("reprise").catch(() => {});
    return { ok: true, account: cfg.account };
  } catch (e) {
    /* Journalise en plus de rendre : le message part dans le panneau du
       launcher, que personne ne peut relire apres coup. Sur la sortie
       d'erreur, il reste consultable — c'est ce qui manquait pour
       diagnostiquer une reprise qui echoue au demarrage. */
    console.error("Reprise de session : rafraichissement refuse — " + e.message);
    return { ok: false, error: e.message };
  }
}

ipcMain.handle("auth-logout", () => {
  /* Toute reprise encore en vol devient caduque (H3). */
  generationSession++;
  repriseDuDemarrage = null;
  delete cfg.account;
  /* Se deconnecter efface aussi les comptes supplementaires : sur une machine
     partagee, laisser leurs jetons derriere n'aurait aucun sens. */
  for (const c of comptesMc.liste()) comptesMc.retirer(c.uuid);
  oublierReperes();   // le prochain compte repart d'un repere neuf : ni faux cadeaux, ni faux credits
  licencesMc.clear();
  licencePrincipale = null;
  delete cfg.compteJeu;
  cfg.secretEncrypted = false;
  writeCfg(cfg);
  const secretEfface = clearSecret();
  liveSession = null;

  /* Le droit au mode hors-ligne meurt avec la session qui l'a prouve.
   *
   * Il ne mourait pas. `adminVerifie` passe a vrai des qu'une licence
   * `admin` est verifiee — puis restait vrai pour toute la duree du
   * processus. Il suffisait donc de se connecter une fois avec le compte
   * administrateur, de se DECONNECTER, de basculer en hors-ligne avec le
   * pseudo de son choix, et de jouer : le drapeau parlait encore au nom
   * d'un compte auquel le launcher n'avait plus acces.
   *
   * Le commentaire de sa declaration disait « remis a faux a chaque
   * demarrage, par construction » — vrai, et insuffisant : ce qui le
   * justifiait pouvait disparaitre sans que lui disparaisse. C'est la meme
   * famille que le solde serveur garde apres deconnexion, corrige juste
   * au-dessus. */
  adminVerifie = false;

  /* Et dans l'autre sens : la pastille doit revenir au portefeuille local,
     sans quoi elle continue d'afficher le solde d'un compte deconnecte. */
  annoncerSolde("deconnexion").catch(() => {});

  /* L'annonce de presence porte l'UUID et le pseudo du compte. Se
     deconnecter sans l'arreter laissait ces informations publiees a l'API
     jusqu'a expiration — et renouvelees toutes les quarante-cinq secondes
     tant que le launcher restait ouvert. Se deconnecter doit cesser de
     publier, immediatement. */
  api.stop();
  /* Le jeton de presence survivrait sinon a la deconnexion, dans config.json
     comme en memoire : il resterait utilisable pour annoncer au nom du
     compte qu'on vient de quitter. */
  oublierJetonPresence();

  /* La deconnexion a bien eu lieu — compte retire, presence arretee — meme
     si le fichier n'a pas pu etre efface. On rend `ok`, en signalant ce qui
     n'a pas ete fait plutot qu'en le passant sous silence. */
  return secretEfface
    ? { ok: true }
    : { ok: true, avertissement:
        "Le fichier de session n'a pas pu etre supprime (verrouille ou droits "
        + "refuses). Le compte est deconnecte ; supprime-le a la main si cette "
        + "machine est partagee." };
});

/* ================================================================== */
/* IPC : versions                                                      */
/* ================================================================== */

ipcMain.handle("versions-list", async () => {
  return new Promise((resolve) => {
    /* Sans minuteur, une connexion acceptee puis laissee sans reponse ne
       declenche ni "end" ni "error" : la promesse ne se resout jamais et
       l'appel IPC reste en attente indefiniment cote interface, qui affiche
       un chargement perpetuel sans le moindre message. */
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };

    const req = https.get("https://launchermeta.mojang.com/mc/game/version_manifest.json", (res) => {
      let d = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (d += c));
      res.on("end", () => {
        try {
          const j = JSON.parse(d);
          finish({ ok: true, versions: j.versions.filter((v) => v.type === "release").map((v) => v.id) });
        } catch { finish({ ok: false, versions: [] }); }
      });
    });
    req.on("error", () => finish({ ok: false, versions: [] }));
    req.setTimeout(20000, () => { req.destroy(); finish({ ok: false, versions: [] }); });
  });
});

/* ================================================================== */
/* IPC : lancement du jeu                                              */
/* ================================================================== */

/* Verrou de lancement.
 *
 * `if (child) return` etait cense empecher deux parties simultanees, et ne
 * l'empechait pas : `child` n'est affecte qu'a la toute fin, apres le
 * telechargement et l'installation complets — plusieurs minutes au premier
 * lancement. Pendant tout ce temps `child` vaut null, et un second
 * « game-launch » franchissait le garde.
 *
 * Le garde du rendu (`running`) couvrait le cas courant, mais il vit dans la
 * fenetre : un simple rechargement de l'interface (Ctrl+R, le menu Electron
 * par defaut n'est pas neutralise) le remet a false pendant que le processus
 * principal, lui, installe encore. Deux installations concurrentes ecrivent
 * alors le meme fichier « .part » et se marchent dessus ; l'empreinte SHA-1
 * verifiee apres coup transforme cela en « fichier corrompu » incomprehensible.
 *
 * Le verrou est donc pose ici, AVANT le premier await, et libere quoi qu'il
 * arrive. */
let lancementEnCours = false;

ipcMain.handle("game-launch", async (_e, versionId) => {
  if (lancementEnCours) return { ok: false, error: "Un lancement est deja en cours." };
  lancementEnCours = true;
  try {
    return await lancerPartie(versionId);
  } finally {
    lancementEnCours = false;
  }
});

/**
 * Autocontrole d'integrite, calcule une fois et retenu.
 *
 * Seulement sur un launcher empaquete : en developpement (sources, pas de
 * manifeste), on ne verifie rien, sinon la moindre edition de travail
 * bloquerait le lancement. Empaquete sans manifeste vaut rompu : c'est le
 * cas « on a supprime integrite.json pour contourner le controle ».
 */
let _integrite = null;
function verifierIntegrite() {
  if (_integrite !== null) return _integrite;
  if (!app.isPackaged) {
    _integrite = { ok: true, modifies: [], manquants: [], ajoutes: [] };
    return _integrite;
  }
  const manifestePath = path.join(__dirname, "integrite.json");
  let manifeste = null;
  try {
    manifeste = JSON.parse(fs.readFileSync(manifestePath, "utf8"));
  } catch {
    _integrite = { ok: false, modifies: [], manquants: ["integrite.json"], ajoutes: [] };
    return _integrite;
  }
  try {
    _integrite = Integrite.verifier(__dirname, manifeste);
  } catch (e) {
    console.error("Controle d'integrite impossible :", e.message);
    _integrite = { ok: false, modifies: [], manquants: [], ajoutes: [] };
  }
  if (!_integrite.ok) {
    console.error("INTEGRITE ROMPUE — fichiers touches :",
      [].concat(_integrite.modifies, _integrite.manquants, _integrite.ajoutes).join(", "));
  }
  return _integrite;
}

/*
 * Combien de parties peuvent tourner EN MEME TEMPS, selon le forfait du
 * compte : Basic une seule, Gold deux, Black six. C'est un AVANTAGE du
 * forfait, pas un verrou de securite — le joueur reste maitre de sa machine
 * et peut toujours lancer Minecraft sans nous. Aussi : si le palier n'est pas
 * lisible (relais injoignable), on ne bloque JAMAIS de jouer.
 *
 * La valeur de verite est la config du relais (`instances_max` par niveau,
 * exposee par bank.etat().tiers) ; cette table n'est qu'un repli hors ligne.
 */
const INSTANCES_SIMULTANEES = { basic: 1, gold: 3, black: 7 };   // comme config/banque.php

async function instancesDuForfait() {
  try {
    const e = await bank.etat();
    const tier = e && ["basic", "gold", "black"].includes(e.tier) ? e.tier : null;
    if (tier) {
      const t = (Array.isArray(e.tiers) ? e.tiers : []).find((n) => n && n.id === tier) || {};
      const max = Number.isInteger(t.instances_max) ? t.instances_max : INSTANCES_SIMULTANEES[tier];
      return { max: max > 0 ? max : 1, nom: t.nom || tier };
    }
  } catch (_) { /* relais muet : palier inconnu, on laisse jouer */ }
  return { max: Infinity, nom: "" };
}

async function lancerPartie(versionId) {
  /* Launcher modifie : on refuse de lancer le jeu. Un fichier du launcher a
     ete change (triche glissee dans le code). On ne bloque pas le launcher
     entier — un faux positif ne doit pas interdire de se connecter ou de
     lire ses messages — mais le jeu ne part pas tant qu'il est altere. */
  const integre = verifierIntegrite();
  if (!integre.ok) {
    return {
      ok: false,
      blocked: true,
      integrite: true,
      error: "Lancement bloque : le launcher a ete modifie (fichiers du "
           + "launcher alteres). Reinstalle Oryven Client depuis le site "
           + "officiel pour retrouver une version intacte.",
    };
  }

  /* Les reglages de la PARTIE viennent du profil de cette version.
   *
   * Ils etaient globaux : changer la memoire pour la 1.8.9 la changeait
   * aussi pour la 1.21.11, et rien ne permettait de garder deux dossiers de
   * jeu separes. Le repli sur le global reste, pour une configuration
   * ecrite avant les profils. */
  /* « .. » refuse en plus : la classe de caracteres admet le point, et
     l'identifiant sert a construire versions/<id>/<id>.json. */
  if (typeof versionId !== "string" || !/^[\w.\-+]{1,64}$/.test(versionId)
      || versionId.includes("..")) {
    return { ok: false, error: "Identifiant de version invalide." };
  }
  /* Plusieurs parties peuvent tourner ensemble : seul le LANCEMENT est
     exclusif (voir lancementEnCours), pas le jeu. */
  if (!cfg.account) return { ok: false, error: "Aucun compte connecte." };

  /* Limite d'instances simultanees du forfait. On ne la consulte qu'a partir
     de la 2e partie : la premiere part toujours, et on evite un appel au
     relais sur le cas de loin le plus frequent. */
  if (parties.size > 0) {
    const { max, nom } = await instancesDuForfait();
    if (parties.size >= max) {
      return { ok: false, error: max === 1
        ? "Forfait " + (nom || "Basic") + " : une seule partie a la fois. Passe en Gold ("
          + INSTANCES_SIMULTANEES.gold + " parties) ou Black (" + INSTANCES_SIMULTANEES.black + ") pour en lancer plusieurs en meme temps."
        : "Forfait " + nom + " : jusqu'a " + max + " parties en meme temps, et " + parties.size + " sont deja ouvertes." };
    }
  }

  const reglages = Profils.reglages(cfg, versionId);
  const gameDir = reglages.gameDir || DEFAULT_GAME_DIR;

  /* Un compte supplementaire choisi pour jouer. Sa licence est verifiee avec
     SON jeton : celle du compte du launcher ne lui sert a rien. */
  const choisi = cfg.account.mode === "msa" ? compteJeuValide() : null;

  let sess;
  let compteQuiJoue = cfg.account;
  if (choisi) {
    const fiche = comptesMc.trouver(choisi);
    try {
      const { r, lic } = await sessionCompteMc(choisi);
      if (lic.ok === false) {
        /* Le relais n'a pas repondu : ce n'est pas un refus, et le dire
           « non autorise » serait faux. */
        return { ok: false, error: "Licence du compte " + (fiche ? fiche.name : "")
          + " non verifiable : " + (lic.error || "le service de licence ne repond pas.") };
      }
      if (!lic.licensed) {
        return {
          ok: false,
          licenceRequise: true,
          compte: fiche ? fiche.name : "",
          error: "Licence requise. Ce compte Minecraft n'est pas autorise a utiliser votre licence actuelle. "
              + "Seul le compte autorise par votre licence peut lancer le jeu.",
        };
      }
      sess = { name: r.profile.name, uuid: r.profile.uuid, accessToken: r.mcToken, type: "msa",
               mcExpiresAt: r.mcExpiresAt };
      /* Le skin que le jeu affiche dans ses menus : celui du compte qui joue,
         pas celui du compte du launcher. */
      compteQuiJoue = {
        name: r.profile.name, uuid: r.profile.uuid,
        skinUrl: r.profile.skinUrl, variante: r.profile.variante, mode: "msa",
      };
    } catch (err) {
      return { ok: false, error: "Compte " + (fiche ? fiche.name : "") + " : " + err.message };
    }
  } else if (cfg.account.mode === "msa") {
    if (!liveSession) {
      const rt = loadSecret();
      if (!rt) return { ok: false, error: "Session expiree, reconnecte-toi." };
      const generation = generationSession;
      try {
        const r = await auth.refresh(clientIdActif(), rt);
        /* Deconnexion pendant le rafraichissement : ne pas rouvrir (H3). */
        if (generation !== generationSession) {
          return { ok: false, error: "Session fermee pendant la reconnexion." };
        }
        if (r.refreshToken) saveSecret(r.refreshToken);
        liveSession = { name: r.profile.name, uuid: r.profile.uuid, accessToken: r.mcToken, type: "msa",
                        mcExpiresAt: r.mcExpiresAt };
        await poserSessionRelais(r);
      } catch (err) { return { ok: false, error: "Session expiree : " + err.message }; }
    }
    /* Le jeton Minecraft vit 24 h : un launcher reste ouvert plus longtemps
       lancait le jeu avec un jeton mort (H2). */
    await assurerJetonMcFrais();
    if (!liveSession) return { ok: false, error: "Session expiree, reconnecte-toi." };
    sess = liveSession;

    const lic = await auth.checkLicense(await jetonRelais(), jetonRelaisApresRefus);
    adminVerifie = lic.licensed === true && lic.admin === true;

    if (!lic.licensed) {
      return {
        ok: false,
        error: lic.error || messageRefus(lic),
      };
    }
  } else {
    /* --- Hors-ligne : reserve aux comptes administrateurs ---
     *
     * Ce mode ne verifie aucune licence — c'est sa raison d'etre, et
     * c'etait donc jusqu'ici un contournement complet du controle : il
     * suffisait de basculer le reglage dans les Options pour jouer sans
     * licence.
     *
     * Il faut desormais avoir prouve, DANS CETTE SESSION du launcher,
     * qu'on detient une licence marquee `admin`. Le drapeau vit en memoire
     * et jamais dans config.json : un fichier se modifie, pas l'etat d'un
     * processus.
     *
     * Limite a garder en tete : aucun controle cote client n'arrete
     * quelqu'un qui modifie le launcher lui-meme. Ceci ferme le
     * contournement a portee de reglage, pas celui a portee d'editeur de
     * code. Le seul controle qui tienne vraiment est cote serveur
     * Minecraft (liste blanche), pas ici. */
    if (!droitHorsLigne({ admin: adminVerifie, dev: devHorsLigne })) {
      return {
        ok: false,
        error: "Les comptes hors-ligne sont reserves aux administrateurs. "
             + "Connecte-toi avec ton compte Microsoft : ton compte hors-ligne reste enregistre.",
      };
    }
    sess = { name: cfg.account.name, uuid: cfg.account.uuid, accessToken: "0", type: "legacy" };
  }

  /* --- Mise a jour obligatoire ---
     Au moins deux versions de retard : pas de partie, quel que soit le mode
     (le hors-ligne ne la contourne pas). Seul un administrateur verifie dans
     cette session peut tester une ancienne version. Une panne du relais ne
     bloque personne : `indisponible` laisse passer. */
  if (!adminVerifie) {
    const v = await verifierVersion();
    if (v && v.obligatoire) {
      return {
        ok: false,
        majObligatoire: true,
        courante: v.courante,
        derniere: v.derniere,
        url: v.url || "",
        error: "Mise a jour obligatoire : ta version du launcher (v" + v.courante
          + ") est trop ancienne. Installe la v" + v.derniere + " pour continuer.",
      };
    }
  }

  /* --- Controle des mods avant lancement --- */
  const allow = modsAutorises();
  /* Cree le dossier de mods de CETTE version, avec ce que le joueur y avait. */
  const modsDir = dossierMods(gameDir, versionId);
  try { assurerMods(gameDir, versionId); }
  catch (e) { console.warn("Dossier de mods non prepare : " + (e && e.message)); }
  const scan = gameLauncher.scanModsFolder(gameDir, allow, undefined, versionId);

  /* Un jar qui porte le NOM du mod EverGreen sans en avoir le contenu.
   *
   * Bloque MEME si le joueur a desactive le blocage des mods inconnus : ce
   * reglage dit « je choisis moi-meme mes mods », pas « accepte qu'un
   * fichier se fasse passer pour le tien ». Les deux sont differents, et
   * confondre les deux etait precisement le contournement — renommer
   * killaura.jar en evergreen-mods-killaura.jar suffisait a passer.
   *
   * Le message distingue les deux causes possibles, parce qu'elles
   * appellent des gestes opposes : un jar perime se reinstalle, un
   * usurpateur se supprime. */
  let jarRepare = null;
  if (scan.usurpateurs && scan.usurpateurs.length) {
    /* On repare, on ne renvoie pas le joueur le faire a la main. Voir
       reparerJarMods() pour pourquoi ecraser est la bonne reaction dans les
       DEUX cas — jar perime comme jar substitue. */
    const rep = reparerJarMods(gameDir, scan.usurpateurs, versionId);

    if (!rep.ok) {
      return {
        ok: false,
        blocked: true,
        usurpateurs: scan.usurpateurs,
        dir: modsDir,
        error: "Lancement bloque : " + scan.usurpateurs.join(", ")
             + " porte le nom du mod Oryven mais n'est pas celui que ce "
             + "launcher installe, et le remplacer a echoue (" + rep.motif
             + "). Dossier : " + modsDir,
      };
    }

    /* Re-controle apres reparation : on ne se fie pas au fait d'avoir
       copie, on verifie que le dossier est redevenu propre. Un jar verrouille
       par un autre processus se serait laisse « copier » sans changer. */
    const apres = gameLauncher.scanModsFolder(gameDir, allow, undefined, versionId);
    if (apres.usurpateurs && apres.usurpateurs.length) {
      return {
        ok: false,
        blocked: true,
        usurpateurs: apres.usurpateurs,
        dir: modsDir,
        error: "Lancement bloque : " + apres.usurpateurs.join(", ")
             + " porte le nom du mod Oryven sans en avoir le contenu, et "
             + "resiste au remplacement. Ferme le jeu s'il tourne, ou retire "
             + "le fichier a la main. Dossier : " + modsDir,
      };
    }

    jarRepare = rep;
    scan.usurpateurs = [];
  }

  /* Decision du 20/12/2026 : un jar que le joueur a lui-meme pose dans mods/
     (OptiFine, un mod telecharge) ne bloque plus le lancement. Il est signale
     dans le journal par le launcher (voir launcher.js). Les usurpateurs, eux,
     bloquent toujours : un faux jar EverGreen n'est pas un mod du joueur. */

  const extraJvm = String(cfg.extraJvm || "").split(/\s+/).filter(Boolean);

  /* Le mod lit `apiEndpoint` dans config.json pour joindre l'API de
     presence. On y ecrit donc l'adresse effectivement utilisee : celle des
     options si elle existe, sinon le relais partage, sinon l'API locale du
     launcher. La preference de l'utilisateur n'est pas ecrasee, elle est
     seulement completee quand elle est absente. */
  const effectiveApi = cfg.apiEndpoint || SHARED_PRESENCE_URL || localApi.endpoint || "";
  let cfgAEcrire = false;
  if (effectiveApi && cfg.apiEndpoint !== effectiveApi) {
    cfg.apiEndpoint = effectiveApi;
    cfgAEcrire = true;
  }

  /* Le jeton de presence part dans config.json, seul canal entre le launcher
     et le mod. Il est frappe a la connexion ; s'il manque — session restauree
     avant l'ajout de cette fonction, relais injoignable a ce moment-la — on
     retente maintenant, tant qu'a lancer une partie.

     La cle est retiree quand il n'y a pas de jeton : un jeton perime laisse
     dans le fichier ferait echouer chaque annonce du mod en 401, sans que
     personne comprenne pourquoi. */
  if (liveSession && !presenceToken) await obtenirJetonPresence();
  if (cfg.presenceToken !== (presenceToken || undefined)) {
    if (presenceToken) cfg.presenceToken = presenceToken;
    else delete cfg.presenceToken;
    cfgAEcrire = true;
  }

  /* Adresse et jeton de l'API LOCALE, pour les reglages en jeu.
   *
   * Distincts d'`apiEndpoint` a dessein : celui-la peut pointer vers le
   * relais partage (c'est meme le defaut, seule facon de voir le badge des
   * autres joueurs). Les reglages, eux, ne s'adressent qu'au launcher de
   * CETTE machine — les envoyer au relais n'aurait aucun sens, et lui
   * confier le jeton local encore moins.
   *
   * Ecrits juste avant le lancement plutot qu'au demarrage : c'est le seul
   * moment ou l'on sait quel port l'API a reellement obtenu (8787 peut etre
   * pris par une autre instance) et ou le jeu va relire le fichier. */
  /* Ce que l'ecran de reglages EN JEU sait des mods.
   *
   * Il n'a longtemps recu que les NOMS — une carte plate identifiant -> nom
   * — au motif que « le mod n'a besoin ni des descriptions ni des
   * categories ». C'etait vrai d'une liste plate de quarante-cinq entrees.
   *
   * Elle n'est plus tenable : quarante-cinq lignes sans regroupement ni
   * explication se parcourent une par une, la ou le launcher, lui, les
   * range en six sections et dit ce que chacune fait. Deux ecrans pour les
   * memes mods, dont un seul renseigne.
   *
   * On envoie donc les trois, et toujours depuis la MEME source : les noms
   * pour compatibilite avec un jar plus ancien, les sections pour l'ordre et
   * les titres, les descriptions pour la ligne du dessous. Cela ajoute
   * environ trois kilo-octets a config.json. */
  const noms = {};
  const desc = {};
  const sections = [];
  for (const groupe of MOD_CATALOG) {
    const ids = [];
    for (const m of groupe.items) {
      noms[m.id] = m.n;
      if (m.d) desc[m.id] = m.d;
      ids.push(m.id);
    }
    sections.push({ c: groupe.cat, n: groupe.note, ids });
  }

  if (JSON.stringify(cfg.modsCatalog) !== JSON.stringify(noms)) {
    cfg.modsCatalog = noms;
    cfgAEcrire = true;
  }
  if (JSON.stringify(cfg.modsSections) !== JSON.stringify(sections)) {
    cfg.modsSections = sections;
    cfgAEcrire = true;
  }
  if (JSON.stringify(cfg.modsDesc) !== JSON.stringify(desc)) {
    cfg.modsDesc = desc;
    cfgAEcrire = true;
  }

  const adresseLocale = localApi.endpoint;
  if (adresseLocale) {
    if (cfg.localApi !== adresseLocale) { cfg.localApi = adresseLocale; cfgAEcrire = true; }
    if (cfg.localToken !== localToken)  { cfg.localToken = localToken;  cfgAEcrire = true; }
  } else {
    /* L'API n'a pas demarre : on retire le couple plutot que de laisser le
       jeu frapper une adresse morte a chaque bascule, et echouer sans que
       personne comprenne pourquoi. */
    if (cfg.localApi !== undefined)   { delete cfg.localApi;   cfgAEcrire = true; }
    if (cfg.localToken !== undefined) { delete cfg.localToken; cfgAEcrire = true; }
  }

  /* Le mod annonce la marque du client aux serveurs, et il lui faut notre
     version pour cela. Il ne peut pas la deduire : la sienne est celle du
     jar, et les deux avancent separement. config.json est le seul canal qui
     existe entre eux. */
  const version = app.getVersion();
  if (cfg.clientVersion !== version) {
    cfg.clientVersion = version;
    cfgAEcrire = true;
  }

  if (cfgAEcrire) writeCfg(cfg);

  /* Les cosmetiques equipes sont ecrits juste avant le lancement, et non a
     l'achat : le joueur peut avoir change d'equipement depuis la derniere
     partie, et un fichier perime afficherait l'ancienne cape.
     
     Un echec ici n'empeche pas de jouer — on perd les cosmetiques, pas la
     partie. */
  /* Le plein ecran passe par options.txt : la 1.8.9 n'a pas d'argument de
   * ligne de commande pour cela.
   *
   * La case existait, la valeur etait validee, rangee dans le profil et
   * affichee — et elle n'allait nulle part. Un reglage qu'on peut poser et
   * que personne ne lit donne l'illusion d'avoir agi, ce qui est pire qu'un
   * reglage absent.
   *
   * Un echec ici n'empeche pas de jouer : on perd le plein ecran, pas la
   * partie. Il est journalise, parce qu'un fichier d'options en lecture
   * seule est une cause qu'on ne devine pas. */
  try {
    const r = OptionsJeu.poserPleinEcran(gameDir, reglages.pleinEcran === true);
    if (!r.ok) console.warn("Plein ecran non applique : " + r.error);
  } catch (e) {
    console.warn("Plein ecran non applique : " + (e && e.message));
  }

  /* Echelle d'interface 4 -> 3 (grand ecran), une seule fois par instance (voir OptionsJeu.poserEchelleInterface). */
  try {
    /* Electron rend des pixels LOGIQUES : en 1080p avec Windows a 125 %, 864. Minecraft compte en pixels reels. */
    const ecran = screen.getPrimaryDisplay();
    const hauteur = Math.round(ecran.size.height * (ecran.scaleFactor || 1));
    const r = OptionsJeu.poserEchelleInterface(gameDir, hauteur);
    if (!r.ok) console.warn("Echelle d'interface non appliquee : " + r.error);
  } catch (e) {
    console.warn("Echelle d'interface non appliquee : " + (e && e.message));
  }

  /* Profil de performance (Qualite / Equilibre / PvP / Ultra) : applique une fois par changement de profil. */
  try {
    /* Seulement en 1.8.x : les cles d'options (ao, particles, mipmapLevels...) n'ont pas le meme format apres. */
    const est18 = /(^|-)1\.8(\.\d+)?$/.test(String(versionId || ""));
    const est121 = /(^|-)1\.21(\.\d+)?$/.test(String(versionId || ""));
    /* Le mod « Mode PvP » allume = graphismes au minimum (profil Ultra), quel que soit le profil choisi. */
    const modePvp = !!(cfg.mods && cfg.mods.pvpmode === true);
    const choisi = modePvp ? "ultra"
      : (ProfilsPerf.PROFILS.includes(cfg.perfProfil) ? cfg.perfProfil : (cfg.perfProfil === "manuel" ? "manuel" : "pvp"));
    const r = est18 ? ProfilsPerf.appliquer(gameDir, choisi)
      : est121 ? ProfilsPerf.appliquer121(gameDir, choisi)
      : { ok: true, change: false };
    if (!r.ok) console.warn("Profil de performance non applique : " + r.error);
  } catch (e) {
    console.warn("Profil de performance non applique : " + (e && e.message));
  }

  let cosmeticResult = null;
  try {
    /* Le solde part avec les cosmetiques.
     *
     * C'est le chiffre que le menu en jeu montre AVANT d'avoir pu interroger
     * le launcher. Il valait le portefeuille local — vingt-huit — pendant
     * que la boutique du meme client en lisait quinze mille.
     *
     * Un relais muet ne doit pas empecher de jouer : en cas d'echec, le
     * fichier part avec le solde local, comme avant. */
    let soldeDepart = null;
    try { soldeDepart = (await portefeuille()).balance; }
    catch (e) { console.warn("Solde de depart inconnu : " + (e && e.message)); }

    /* Le dossier de CETTE partie, pas le reglage global : c'est la que le
       jeu ira lire equipped.json et capes/active.png. Les passer au dossier
       global ecrivait la cape dans un endroit que le jeu ne regardait
       jamais — equipee dans le launcher, absente en jeu, sans un mot. */
    cosmeticResult = cosmeticInst(gameDir).write(soldeDepart);

    /* On RETIENT ce dossier : c'est celui que le jeu lira pendant toute la
       partie, et donc celui qu'il faut reecrire si l'equipement change. Le
       reglage global ne ferait pas l'affaire — il peut viser un autre
       dossier que celui de cette version. */
    dossiersCosmetiquesEnJeu.add(gameDir);
  } catch (e) {
    console.error("Cosmetiques non transmis au jeu.", e);
  }

  /* Le skin, a cote des cosmetiques et pour la meme raison.
   *
   * Le jeu ne telecharge le skin du joueur qu'a l'entree en partie : depuis
   * l'ecran-titre il n'a rien a montrer, et les ecrans EverGreen affichaient
   * donc un cadre vide a quelqu'un qui venait de se connecter. Le launcher,
   * lui, tient le skin du profil Mojang depuis l'authentification.
   *
   * `await`, contrairement aux cosmetiques : c'est un telechargement, et le
   * jeu lit ce fichier des son premier ecran. Dix secondes au pire, une fois
   * par changement de skin — ensuite c'est le cache qui repond. Un echec
   * n'interrompt rien : la silhouette par defaut reste. */
  try {
    await new SkinInstaller(gameDir, auth.verifierSkinPng, console).write(compteQuiJoue);
  } catch (e) {
    console.warn("Skin non depose : " + (e && e.message));
  }

  /* Lancer le PROFIL Fabric, pas la version nue.
   *
   * Le launcher savait installer LegacyFabric et y copier le jar de mods,
   * mais lancait ensuite « 1.8.9 » tel quel — c'est-a-dire Minecraft vanilla,
   * sans chargeur. Aucun mod EverGreen ne demarrait donc jamais, quel que
   * soit ce que montrait l'ecran Mods : le journal du jeu ne contenait pas
   * une seule ligne Fabric. L'ecran annoncait « installe : oui » en toute
   * bonne foi — il decrivait l'installation, que personne n'utilisait.
   *
   * On ne bascule que si le profil existe vraiment sur le disque : un profil
   * absent ferait echouer le lancement, alors que la version nue, elle,
   * demarre toujours. Perdre les mods vaut mieux que ne pas jouer. */
  await installerFondMenu(versionId);
  let versionLancee = versionId;
  try {
    /* Poser le chargeur s'il manque, plutot que de partir en vanilla.
     *
     * La detection ci-dessous savait deja dire « aucun profil Fabric pour
     * cette version », et s'en tenait la : elle l'ecrivait dans un journal
     * que personne ne lit, puis lancait le jeu nu. Resultat observe sur la
     * 1.21.11 — les mods et Fabric API etaient bien copies dans mods/, mais
     * versions/ ne portait aucun fabric-loader-*-1.21.11, donc le jeu
     * ignorait le dossier entier et affichait le menu vanilla. Le joueur
     * voyait un launcher qui annonce des mods et un jeu qui n'en a aucun,
     * sans rien qui explique l'ecart.
     *
     * On n'installe que pour les versions dont on a les mods : ailleurs, le
     * chargeur n'apporterait rien et ce serait un telechargement impose pour
     * rien. Et un echec ne bloque PAS le lancement — la version nue demarre
     * toujours, et ne pas jouer serait pire que jouer sans les mods. */
    if (FabricInstaller.modsWorkOn(versionId)) {
      const avant = fabricInst(versionId).status(versionId);
      const dejaLa = (avant.installedProfiles || [])
        .some((p) => p.mcVersion === versionId);

      /* Le chargeur peut etre la et le JAR perime.
       *
       * C'est arrive : une correction de mixin livree dans un nouveau jar, et
       * le joueur continuant de lancer l'ancien — donc de subir le meme
       * plantage apres la mise a jour censee le corriger. Les deux fichiers
       * portent le meme nom, rien ne le signalait. */
      const jarLivre = jarModsEmbarque(versionId);
      if (dejaLa && jarLivre && !fabricInst(versionId).modsAJour(jarLivre, versionId)) {
        console.log("Jar de mods perime pour " + versionId + " — remplacement.");
        try {
          fabricInst(versionId).installMods(jarLivre, versionId);
        } catch (e) {
          console.warn("Jar de mods non remplace : " + (e && e.message));
        }
      }

      if (!dejaLa) {
        console.log("Chargeur de mods absent pour " + versionId + " — installation.");
        if (win && !win.isDestroyed()) {
          win.webContents.send("game-progress",
            { etape: "Installation du chargeur de mods", pct: 0 });
        }
        try {
          const inst = await fabricInst(versionId).install(versionId,
            (p) => win && !win.isDestroyed() && win.webContents.send("fabric-progress", p));

          if (inst && inst.ok) {
            const jar = jarModsEmbarque(versionId);
            if (jar) fabricInst(versionId).installMods(jar, versionId);
          } else {
            console.warn("Chargeur non installe : "
                       + ((inst && inst.error) || "cause inconnue"));
          }
        } catch (e) {
          console.warn("Chargeur non installe : " + (e && e.message));
        }
      }
    }

    /* Un seul dossier mods/ sert a toutes les versions : OptiFabric, pose
       pour les shaders de la 1.8.9, faisait refuser le demarrage de la
       1.21.11 par Fabric. Ce qui ne va pas avec la version jouee est mis de
       cote (jamais supprime) et revient au lancement d'une version qui lui
       va. Voir core/RangementMods.js. */
    try {
      /* Jamais pendant qu'une partie s'en sert : deplacer un jar la ferait
         fermer par la surveillance. Et rien a ranger pour une version lancee
         sans chargeur, ni pour une version qui a son propre dossier. */
      const occupe = [...parties.values()].some((p) => p.mods === modsDir);
      if (!occupe && FabricInstaller.modsWorkOn(versionId) && path.basename(modsDir) === "mods") {
        RangementMods.ranger(gameDir, versionId, console);
      }
    } catch (e) {
      console.warn("Rangement des mods impossible : " + (e && e.message));
    }

    const st = fabricInst(versionId).status(versionId);
    const profil = (st.installedProfiles || [])
      .filter((p) => p.mcVersion === versionId)
      /* Ordre NUMERIQUE, pas lexical : localeCompare classait « 0.19.3 »
         avant « 0.9.0 » (le caractere « 1 » precede « 9 »), donc .pop()
         retenait le chargeur le plus ancien en croyant prendre le plus
         recent. Voir comparerVersionsLoader. */
      .sort((a, b) => comparerVersionsLoader(a.loaderVersion, b.loaderVersion))
      .pop();

    if (profil && profil.profile && st.modsWork) {
      versionLancee = profil.profile;
      console.log("Lancement via le chargeur de mods : " + versionLancee);
    } else if (!profil) {
      console.log("Aucun profil Fabric pour " + versionId
                + " — lancement sans chargeur, les mods Oryven resteront inactifs.");
    }
  } catch (e) {
    // Le lancement doit rester possible meme si cette detection echoue.
    console.error("Detection du profil Fabric impossible.", e);
  }

  /* `proc` est connu au retour de launch() ; `fini` dit si le jeu s'est
     deja ferme avant (plantage immediat) : il n'est alors pas enregistre. */
  let proc = null;
  let fini = false;
  try {
    const r = await gameLauncher.launch({
      gameDir, versionId: versionLancee, session: sess,
      /* Le profil lance n'est pas ce que le joueur a choisi : il attend
         « 1.8.9 », pas « fabric-loader-0.19.3-1.8.9 ». */
      versionAffichee: versionId,
      ramMin: cfg.ramMin || "2G", ramMax: reglages.ramMax || cfg.ramMax || "4G",
      javaPath: cfg.javaPath || null,
      /* Transmise pour de bon. `launch()` les acceptait depuis toujours ;
         personne ne les lui passait, donc le jeu demarrait en 854x480 quoi
         qu'affiche le launcher. */
      width: Number(reglages.largeurJeu) || null,
      height: Number(reglages.hauteurJeu) || null,
      extraJvm,
      modsAllowlist: allow,
      dataDir: DATA_DIR,
      autoJava: cfg.autoJava !== false,
    },
    (p) => win && win.webContents.send("game-progress", p),
    (l) => win && win.webContents.send("game-log", String(l).slice(0, 4000)),
    (code) => {
      fini = true;
      if (proc) parties.delete(proc);
      finDePartie(gameDir, modsDir);
      win && win.webContents.send("game-exit", { code, restantes: parties.size });
    });

    /* L'objet ChildProcess reel, pas seulement son pid : c'est ce qui
       permet a game-kill et before-quit de s'arreter sur LE processus
       lance ici, jamais sur un autre qui aurait herite du meme pid apres
       coup — voir le commentaire dans launcher.js sur ce point. */
    proc = r.process;
    if (fini) {
      /* Le jeu s'est deja ferme : rien a suivre. */
      return { ok: false, error: "Le jeu s'est ferme des son demarrage. Voir le Journal." };
    }
    const premiere = parties.size === 0;
    parties.set(proc, { gameDir, mods: modsDir });
    if (premiere) {
      playtime.start();
      startPlaytimeClaims();
    }

    /* Surveillance du dossier mods pendant la partie.
     *
     * Le controle avant lancement ne regarde qu'une fois, et il regarde des
     * noms de fichiers : un jar depose apres le demarrage n'etait jamais vu,
     * et un jar renomme passait. Celle-ci travaille sur l'EMPREINTE du
     * contenu et tourne toutes les quatre secondes.
     *
     * Elle ne rend rien impenetrable — le joueur reste administrateur de sa
     * machine et peut lancer Minecraft sans nous. Elle gene serieusement
     * l'opportuniste, et c'est ce qu'on peut honnetement en attendre. */
    demarrerSurveillance(modsDir);

    /* « Invisible » coupe l'annonce a la source.
     *
     * Ne pas AFFICHER le badge cote client n'aurait rien cache : la presence
     * est publiee sur un service que d'autres launchers interrogent. Le seul
     * moyen honnete de rendre un joueur invisible est de ne rien publier du
     * tout — ce que ce test fait, avant `api.start()` et non apres. */
    if (cfg.account && cfg.account.uuid && cfg.statutPresence !== "invisible") {
      api.start({
        uuid: cfg.account.uuid,
        name: cfg.account.name,
        version: versionId,
        server: "",   // le mod en jeu precisera le serveur rejoint
        state: "jeu",
      });
    }
    /* OptiFabric sans OptiFine : le jeu demarre, mais son journal porte une erreur
       « Failed to setup OptiFine » a chaque lancement. On l'explique au lieu de la laisser deroutante. */
    try {
      const st = shaderMgr().status();
      if (IrisInstaller.optifinePossible(versionId) && st.optifabricFound && !st.optifineFound) {
        notifs.ajouter("systeme", "OptiFine manquant",
          "OptiFabric est installe sans OptiFine : l'erreur « Failed to setup OptiFine » du journal est normale. Ajoute OptiFine dans Graphismes, ou retire OptiFabric.", "warn");
      }
    } catch { /* le diagnostic ne doit jamais empecher de jouer */ }
    cfg.lastVersion = versionId;
    writeCfg(cfg);
    return { ok: true, pid: r.pid, java: r.java.major, rejectedJvm: r.rejectedJvm,
             cosmetics: cosmeticResult, jarRepare };
  } catch (err) {
    /* Le lancement a echoue APRES l'ecriture des cosmetiques : le dossier a
       ete retenu pour une partie qui n'existera pas. */
    if (proc) parties.delete(proc);
    finDePartie(gameDir, modsDir);
    return { ok: false, error: err.message };
  }
}

/**
 * Une partie s'est fermee (ou n'a pas demarre). Ce qui appartenait a son
 * dossier s'arrete si plus aucune partie ne l'utilise ; le temps de jeu et
 * la presence « en jeu » s'arretent avec la DERNIERE partie.
 */
function finDePartie(gameDir, modsDir) {
  const enCours = [...parties.values()];
  /* Plus de partie dans ce dossier : plus rien a y reecrire. */
  if (!enCours.some((p) => p.gameDir === gameDir)) {
    dossiersCosmetiquesEnJeu.delete(gameDir);
  }
  if (!enCours.some((p) => p.mods === modsDir)) arreterSurveillance(modsDir);
  if (parties.size === 0) {
    // Le temps de jeu ne se compte que pendant que Minecraft tourne :
    // laisser le launcher ouvert la nuit ne doit rien rapporter.
    playtime.stop();
    stopPlaytimeClaims();
    /* Le jeu est ferme, le launcher reste : on repasse « En ligne ». */
    majPresence();
  }
}

/* ------------------------------------------------------------------------
 * Surveillance anti-triche pendant la partie
 * ------------------------------------------------------------------------ */

/* Une surveillance par dossier de mods : chaque version a le sien. */
const surveillances = new Map();

function demarrerSurveillance(modsDir) {
  if (surveillances.has(modsDir)) return;   // deja surveille par une autre partie

  const surveillance = new SurveillanceMods(
    modsDir,
    (detail) => reagirAnomalie(detail, modsDir),
    console);
  surveillances.set(modsDir, surveillance);
  surveillance.demarrer();
}

/** Arrete la surveillance d'un dossier, ou de tous sans argument. */
function arreterSurveillance(modsDir) {
  for (const [dossier, surveillance] of surveillances) {
    if (modsDir !== undefined && dossier !== modsDir) continue;
    surveillance.arreter();
    surveillances.delete(dossier);
  }
}

/**
 * Ce qui se passe quand le dossier mods change en pleine partie.
 *
 * On arrete le jeu, et on DIT pourquoi. Fermer sans explication laisserait
 * le joueur devant un plantage apparent — y compris quand la cause est
 * innocente, comme un antivirus qui met un jar en quarantaine ou un
 * gestionnaire de mods lance a cote.
 */
function reagirAnomalie(detail, modsDir) {
  console.warn("Arret du jeu — " + detail.resume);

  /* Les parties de CE dossier. Une autre version, qui a le sien, continue. */
  const dossiers = [...parties.values()].filter((p) => p.mods === modsDir).map((p) => p.gameDir);
  try {
    tuerParties(modsDir);
  } catch (e) {
    console.error("Arret du jeu impossible :", e.message);
  }
  arreterSurveillance(modsDir);
  for (const g of new Set(dossiers)) finDePartie(g, modsDir);

  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) {
      w.webContents.send("mods-anomalie", {
        resume: detail.resume,
        ajoutes: detail.ajoutes,
        modifies: detail.modifies,
        retires: detail.retires,
      });
    }
  }
}

ipcMain.handle("game-kill", () => {
  if (!parties.size) return { ok: false };
  // Meme raison que before-quit : .kill() sur l'objet reel, jamais sur un
  // pid nu qui pourrait entre-temps avoir ete redonne a un autre processus.
  // Chaque processus tue declenche sa propre sortie (finDePartie).
  let tuees = 0;
  for (const proc of [...parties.keys()]) {
    try { proc.kill(); tuees++; } catch { /* deja ferme */ }
  }
  return tuees > 0 ? { ok: true, tuees } : { ok: false, error: "aucune partie n'a pu etre arretee" };
});

/* ================================================================== */
/* IPC : amis                                                          */
/* ================================================================== */

/* Comme la licence, la liste d'amis n'existe qu'en mode Microsoft : c'est
   le seul mode ou l'UUID du joueur est verifie, pas juste declare. */
/**
 * Envoi authentifie vers le relais.
 *
 * Le jeton Minecraft de la session en cours voyage dans l'en-tete
 * Authorization ; le relais le fait valider par Mojang et en tire l'UUID.
 * C'est la seule identite que le relais accepte desormais — plus aucun appel
 * ne declare son propre UUID.
 *
 * Le jeton est relu a chaque appel plutot que capture une fois : une session
 * rafraichie remplace `liveSession`, et un jeton fige serait perime.
 */
async function relayPost(url, body) {
  if (!liveSession) return { status: 401, body: { ok: false, error: "non_authentifie" } };
  const j = await jetonRelais();
  const r = await auth.postJson(url, body, auth.bearer(j));
  /* 401 : la session du relais a expire (12 h) ou a ete revoquee. Elle
     restait pourtant en memoire, et chaque appel suivant echouait de meme
     jusqu'au redemarrage. On l'oublie, on refait la preuve UNE fois, et on
     rejoue la requete (revue du 07/12/2026, H2). */
  if (r.status !== 401 || !j || !liveSession) return r;
  const neuf = await jetonRelaisApresRefus(j);
  if (!neuf || neuf === j) return r;
  return auth.postJson(url, body, auth.bearer(neuf));
}

/**
 * Ce que le relais accepte comme identite.
 *
 * Le jeton de relais d'abord : il vient de la preuve par certificat, la
 * seule voie qui marche depuis que Mojang ferme sa porte aux Workers
 * Cloudflare. A defaut, le jeton Minecraft, qui reste la bonne reponse le
 * jour ou Mojang rouvrira — le relais sait lire les deux.
 *
 * Relu a chaque appel, jamais capture : une session rafraichie remplace
 * `liveSession`, et un jeton fige serait perime.
 */
/**
 * Retrouve l'identifiant d'une amitie a partir d'un pseudo.
 *
 * Le jeu ne connait que des pseudos — voir le commentaire de `onAmiDemande`.
 * La correspondance se fait sur la liste du joueur lui-meme : un pseudo qui
 * n'y figure pas ne donne rien, ce qui est exactement la garantie voulue.
 *
 * Comparaison insensible a la casse : Minecraft preserve la casse du pseudo
 * mais n'autorise pas deux comptes qui n'en differeraient que par elle, et
 * personne ne retape « AskyRD » comme il l'a lu.
 */
async function idAmitieParPseudo(pseudo, ou) {
  const cible = String(pseudo || "").trim().toLowerCase();
  if (!cible) return null;

  const r = await friends.list();
  if (!r || r.ok !== true) return null;

  const liste = Array.isArray(r[ou]) ? r[ou] : [];
  const trouve = liste.find((f) => String(f.other_pseudo || "").toLowerCase() === cible);
  return trouve ? trouve.id || trouve.friendship_id || null : null;
}

/**
 * Le jeton presente au relais : TOUJOURS la session du relais (ss1).
 *
 * Il y avait un repli sur le jeton Minecraft quand la preuve par
 * certificat avait echoue. Ce jeton ouvre le compte Mojang lui-meme (skin,
 * cape, pseudo) : l'envoyer a notre site, c'etait faire d'une intrusion sur
 * l'hebergement un vol de comptes. Revue de securite du 06/12/2026.
 *
 * A la place, on retente la preuve une fois (au plus toutes les 30 s) ; si
 * elle echoue encore, les fonctions en ligne repondent « non connecte »
 * plutot que de confier le compte a un tiers.
 */
let derniereTentativeRelais = 0;
let preuveRelaisEnCours = null;
async function jetonRelais() {
  if (!liveSession) return "";
  /* Une session de relais vit 12 h : passee son echeance (a une minute
     pres), on la remplace plutot que d'attendre le 401 (H2). */
  if (liveSession.relayToken && liveSession.relayExpiresAt
      && Date.now() > liveSession.relayExpiresAt - 60000) {
    liveSession.relayToken = null;
    liveSession.relayExpiresAt = 0;
    derniereTentativeRelais = 0;
  }
  if (liveSession.relayToken) return liveSession.relayToken;
  if (liveSession.type !== "msa") return "";
  /* Une seule preuve a la fois : plusieurs appels refuses ensemble ne
     doivent pas en lancer chacun une. */
  if (preuveRelaisEnCours) {
    await preuveRelaisEnCours;
    return (liveSession && liveSession.relayToken) || "";
  }
  const maintenant = Date.now();
  if (maintenant - derniereTentativeRelais < 30000) return "";
  derniereTentativeRelais = maintenant;
  preuveRelaisEnCours = (async () => {
    /* La preuve exige un jeton Minecraft valide (24 h) : on le renouvelle
       d'abord s'il est perime. */
    await assurerJetonMcFrais();
    const s = liveSession;
    if (!s || !s.accessToken) return;
    await poserSessionRelais({ mcToken: s.accessToken, profile: { uuid: s.uuid } });
  })().finally(() => { preuveRelaisEnCours = null; });
  await preuveRelaisEnCours;
  return (liveSession && liveSession.relayToken) || "";
}

/**
 * Jeton a presenter apres un 401 du relais : oublie celui qui vient d'etre
 * refuse, et en obtient un neuf sans attendre la pause de 30 s. Rend "" si
 * la preuve echoue — l'appelant garde alors la reponse 401 d'origine.
 */
async function jetonRelaisApresRefus(refuse) {
  if (!liveSession) return "";
  if (refuse && liveSession.relayToken === refuse) {
    liveSession.relayToken = null;
    liveSession.relayExpiresAt = 0;
    derniereTentativeRelais = 0;
  }
  return jetonRelais();
}

/**
 * Renouvelle le jeton Minecraft de la session s'il est expire (ou le sera
 * dans cinq minutes), par le rafraichissement Microsoft deja utilise a la
 * reprise. Sans effet hors session Microsoft. Une seule tentative a la
 * fois, et pas plus d'une toutes les 30 s en cas d'echec.
 */
let renouvellementMc = null;
let derniereTentativeMc = 0;
function assurerJetonMcFrais() {
  const s = liveSession;
  if (!s || s.type !== "msa" || !s.mcExpiresAt) return Promise.resolve();
  if (Date.now() < s.mcExpiresAt - 5 * 60 * 1000) return Promise.resolve();
  if (renouvellementMc) return renouvellementMc;
  if (Date.now() - derniereTentativeMc < 30000) return Promise.resolve();
  derniereTentativeMc = Date.now();
  const generation = generationSession;
  renouvellementMc = (async () => {
    const rt = loadSecret();
    if (!rt) return;
    try {
      const r = await auth.refresh(clientIdActif(), rt);
      /* Deconnexion ou autre compte entre-temps : on n'ecrit rien (H3). */
      if (generation !== generationSession || liveSession !== s) return;
      if (r.refreshToken) saveSecret(r.refreshToken);
      s.accessToken = r.mcToken;
      s.mcExpiresAt = r.mcExpiresAt;
    } catch (e) {
      console.error("Renouvellement du jeton Minecraft impossible : " + e.message);
    }
  })().finally(() => { renouvellementMc = null; });
  return renouvellementMc;
}

/* Chemin reseau ou de peripherique Windows : \\hote\..., //hote/...,
   \\?\..., \\.\... Un reglage qui designe un executable ou une racine de
   fichiers n'a aucune raison legitime d'en etre un. */
function cheminReseau(p) {
  return /^[\\/]{2}/.test(String(p || ""));
}

/* `auth.getJson` en troisieme argument : le launcher resout lui-meme le
   pseudo cible d'une demande d'ami. Mojang refuse ces appels au Worker
   (403 et une page HTML) mais repond normalement a cette machine. */
const friends = createFriendsClient(relayPost, undefined, auth.getJson);

/* ================================================================== */
/* Discord Rich Presence                                               */
/* ================================================================== */

/* « Actif dans le launcher » ou « Joue a un serveur : <nom> ». Le nom du
   serveur n'est connu que du mod : il l'annonce au relais, et on relit CETTE
   annonce (route /v1/ma-presence). Un relais plus ancien n'a pas la route :
   on affiche alors « Joue a un serveur » sans le nom. Coupable dans les
   Options (retire le 19/12/2026). Ne leve jamais : Discord absent est normal. */
const liensDiscord = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, "assets", "discord.json"), "utf8")); }
  catch { return {}; }
})();
const discord = new DiscordRpc({ appId: liensDiscord.appId, log: console });
const debutSession = Date.now();
let debutJeu = 0;

async function majDiscord() {
  try {
    /* Toujours actif : plus aucun reglage ne le coupe (19/12/2026). */
    if (!discord.actif) {
      if (discord.pret) await discord.effacer();
      return;
    }
    const enJeu = parties.size > 0;
    let serveur = "";
    if (enJeu) {
      if (!debutJeu) debutJeu = Date.now();
      if (liveSession) {
        const r = await relayPost(relais.url("/v1/ma-presence"), {}).catch(() => null);
        if (r && r.status === 200 && r.body && r.body.ok === true) serveur = String(r.body.server || "");
      }
    } else {
      debutJeu = 0;
    }
    await discord.definir(activiteDiscord(enJeu ? "jeu" : "launcher", {
      serveur, depuis: enJeu ? debutJeu : debutSession, image: liensDiscord.image || "logo",
    }));
  } catch { /* jamais bloquant */ }
}

app.whenReady().then(() => {
  setTimeout(majDiscord, 5000);
  setInterval(majDiscord, 20000).unref();
});

/* Liens du widget Support : un seul endroit pour les changer. */
ipcMain.handle("liens-support", () => ({
  discord: typeof liensDiscord.invitation === "string" ? liensDiscord.invitation : "",
  site: typeof liensDiscord.site === "string" ? liensDiscord.site : "",
}));
const walletRelay = createWalletClient(relayPost);
const bank = createBankClient(relayPost);

/* ================================================================== */
/* IPC : Banque                                                        */
/* ================================================================== */

/* La Banque n'existe que pour un compte Microsoft avec Minecraft : un compte
   hors-ligne n'a aucune identite que le serveur puisse verifier. */
function banqueFermee() {
  if ((cfg.authMode || "msa") !== "msa" || !liveSession || liveSession.type !== "msa") {
    return { ok: false, error: "compte_hors_ligne",
      message: "La Banque est reservee aux comptes Microsoft avec une licence Minecraft valide." };
  }
  return null;
}

ipcMain.handle("bank-state", async () => {
  const ferme = banqueFermee();
  if (ferme) return ferme;
  return await bank.etat();
});

const OPERATIONS_BANQUE = new Set(["transfer", "gift", "savings", "tier", "plus", "plus_cancel", "module", "module_cancel", "settings"]);
ipcMain.handle("bank-op", async (_e, op, donnees) => {
  if (typeof op !== "string" || !OPERATIONS_BANQUE.has(op)) {
    return { ok: false, error: "forme", message: "Operation inconnue." };
  }
  if (!donnees || typeof donnees !== "object" || Array.isArray(donnees)) {
    return { ok: false, error: "forme", message: "Demande invalide." };
  }
  const ferme = banqueFermee();
  if (ferme) return ferme;
  /* Un cosmetique equipe ne part pas : le serveur le verifie aussi (par la
     presence), mais le launcher le sait avant lui. */
  if (op === "gift") {
    const equipes = Object.values(cosmetics.equippedAll() || {});
    if (equipes.includes(donnees.cosmetic_id)) {
      return { ok: false, error: "cosmetique_equipe",
        message: "Ce cosmetique est equipe : retire-le avant de l'envoyer." };
    }
  }
  const r = await bank.operation(op, donnees);
  if (r && r.ok === true) {
    if (op === "gift" && liveSession) {
      reconcileServerCosmetics(liveSession.uuid, true).catch((e) => console.error("Cosmetiques : " + e.message));
    }
    /* La pastille de solde suit le compte courant. */
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send("bank-changed");
    }
  }
  return r;
});

/* Invest, la bourse virtuelle : memes conditions que la Banque (compte
   Microsoft avec licence), meme regle (le serveur decide de tout, prix
   compris ; le launcher n'envoie que des demandes de forme verifiee). */
const invest = createInvestClient(relayPost);
function investFerme() {
  const f = banqueFermee();
  return f && { ...f, message: "Invest est reserve aux comptes Microsoft avec une licence Minecraft valide." };
}
ipcMain.handle("invest-state", async () => {
  const ferme = investFerme();
  if (ferme) return ferme;
  return await invest.etat();
});

const OPERATIONS_INVEST = new Set(["asset", "buy", "sell", "create", "manage"]);
ipcMain.handle("invest-op", async (_e, op, donnees) => {
  if (typeof op !== "string" || !OPERATIONS_INVEST.has(op)) {
    return { ok: false, error: "forme", message: "Operation inconnue." };
  }
  if (!donnees || typeof donnees !== "object" || Array.isArray(donnees)) {
    return { ok: false, error: "forme", message: "Demande invalide." };
  }
  const ferme = investFerme();
  if (ferme) return ferme;
  const r = await invest.operation(op, donnees);
  /* Un achat ou une vente a bouge le compte courant : la pastille de solde
     et la Banque doivent le relire. */
  if (r && r.ok === true && (op === "buy" || op === "sell")) {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send("bank-changed");
    }
  }
  return r;
});

/* DGFO : le relais verifie permission, limites et soldes a chaque appel. Le
   launcher n'envoie que des demandes de forme verifiee (core/Dgfo.js). */
const dgfo = createDgfoClient(relayPost);
ipcMain.handle("dgfo-op", async (_e, op, donnees) => {
  if (typeof op !== "string" || !Object.prototype.hasOwnProperty.call(OPERATIONS_DGFO, op)) {
    return { ok: false, error: "forme", message: "Opération inconnue." };
  }
  if (!donnees || typeof donnees !== "object" || Array.isArray(donnees)) {
    return { ok: false, error: "forme", message: "Demande invalide." };
  }
  const ferme = banqueFermee();
  if (ferme) return { ...ferme, message: "La DGFO demande un compte Microsoft avec une licence Minecraft valide." };
  return await dgfo.operation(op, donnees);
});

/* ================================================================== */
/* IPC : chat prive et groupes d'amis                                  */
/* ================================================================== */

/* Memes conditions que la liste d'amis : une session Microsoft, seule
   identite que le relais sache verifier. Toute la regle (amis acceptes,
   500 caracteres, plafond des groupes selon le palier du createur) est
   appliquee par le relais (Noyau/Social.php) ; core/Social ne verifie que la
   forme. Le releve des non-lus nourrit les notifications : c'est le seul
   moyen de savoir qu'un message est arrive, le relais n'annonce rien. */
const social = createSocialClient(relayPost);
const OPERATIONS_SOCIAL = new Set(Object.keys(ROUTES_SOCIAL));
ipcMain.handle("social-op", async (_e, op, donnees) => {
  if (typeof op !== "string" || !OPERATIONS_SOCIAL.has(op)) {
    return { ok: false, error: "forme", message: "Operation inconnue." };
  }
  if (donnees !== undefined && (!donnees || typeof donnees !== "object" || Array.isArray(donnees))) {
    return { ok: false, error: "forme", message: "Demande invalide." };
  }
  if (!liveSession) {
    return { ok: false, error: "compte_hors_ligne", message: "Connecte-toi avec un compte Microsoft." };
  }
  const r = await social.operation(op, donnees || {});
  if (op === "unread" && r && r.ok === true) {
    try { notifs.observerMessages(r); } catch (e) { console.warn("Notifications : " + (e && e.message)); }
  }
  return r;
});

/* Pendant qu'une partie tourne, le launcher n'est plus regarde : sa fenetre
   peut etre reduite, et son propre releve dependait de ce qu'elle affiche. Or
   les notifications du jeu naissent ici. On releve donc nous-memes, a un
   rythme doux (le relais limite les appels) et seulement en jeu. */
let releveJeuTic = 0;
setInterval(async () => {
  if (parties.size === 0 || !liveSession) return;
  releveJeuTic++;
  try {
    const r = await social.operation("unread", {});
    if (r && r.ok === true) notifs.observerMessages(r);
    if (releveJeuTic % 4 === 0) {
      const res = await friends.list();
      if (res && res.ok === true && Array.isArray(res.friends)) {
        observerNotifs({
          demandes: (res.incoming || [])
            .map((d) => String((d && (d.requester_pseudo || d.other_pseudo)) || ""))
            .filter(Boolean),
        });
      }
    }
  } catch (e) {
    console.warn("Releve en jeu : " + (e && e.message));
  }
}, 10000).unref();

/* Licence revoquee PENDANT une partie.
 *
 * La licence n'etait verifiee qu'au lancement : un compte banni depuis le
 * panneau d'administration continuait donc de jouer jusqu'a la fermeture du
 * jeu. Tant qu'une partie tourne, on interroge le relais toutes les minutes ;
 * s'il REPOND que la licence n'est plus valable (banni, expiree, refusee), on
 * ferme les parties et on previent le joueur. Une panne du relais n'est pas
 * une revocation : sans reponse, on ne coupe rien. */
const LICENCE_EN_JEU_MS = 60 * 1000;
let verifLicenceEnCours = false;
async function surveillerLicenceEnJeu() {
  if (verifLicenceEnCours || parties.size === 0 || !liveSession) return;
  if ((cfg.authMode || "msa") !== "msa") return;
  verifLicenceEnCours = true;
  try {
    const lic = await auth.checkLicense(await jetonRelais(), jetonRelaisApresRefus);
    if (lic.ok === false || lic.licensed !== false) return;
    adminVerifie = false;
    for (const proc of parties.keys()) partiesRevoquees.add(proc);
    const tuees = tuerParties();
    const message = messageRefus(lic);
    console.warn("Licence revoquee en jeu (" + (lic.status || "?") + ") : " + tuees + " partie(s) fermee(s).");
    observerNotifs({ licence: lic.status || "banned" });
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) {
        w.webContents.send("licence-revoquee", { status: lic.status || "banned", motif: lic.motif || null, message });
      }
    }
  } catch (e) {
    console.warn("Surveillance de licence : " + (e && e.message));
  } finally {
    verifLicenceEnCours = false;
  }
}
setInterval(surveillerLicenceEnJeu, LICENCE_EN_JEU_MS).unref();

const cosmeticRelay = createCosmeticClient(relayPost);

/* ------------------------------------------------------------------ */
/* Jeton de presence                                                   */
/* ------------------------------------------------------------------ */

/*
 * L'annonce de presence n'exigeait rien : n'importe qui pouvait annoncer
 * l'UUID de n'importe qui, et surtout consommer le quota d'ecritures KV du
 * relais sans meme avoir de compte. Le relais frappe desormais un jeton lie
 * a l'identite deja prouvee par Mojang.
 *
 * Ce jeton n'a rien a voir avec le jeton Minecraft, et c'est voulu : il est
 * ecrit dans config.json, que le mod Java lit en jeu. Le jeton Minecraft,
 * lui, n'a rien a faire dans un fichier — il donne acces au compte entier,
 * quand celui-ci ne permet que d'annoncer une presence.
 *
 * Il vit en memoire pour le launcher, et sur disque pour le mod. Un echec
 * de frappe n'empeche rien : on perd le badge, pas la partie.
 */
let presenceToken = null;

const PRESENCE_TOKEN_URL = relais.url("/v1/presence-token");

async function obtenirJetonPresence() {
  if (!liveSession) return null;
  try {
    const r = await relayPost(PRESENCE_TOKEN_URL, {});
    if (r.status !== 200 || !r.body || !r.body.token) return null;
    presenceToken = r.body.token;
    /* Le jeton arrive apres la connexion : c'est le premier moment ou
       l'annonce « En ligne » peut partir. */
    majPresence();
    return presenceToken;
  } catch (e) {
    console.warn("Jeton de presence non obtenu — le badge restera invisible.", e.message);
    return null;
  }
}

/**
 * Accorde l'annonce de presence a l'etat reel du launcher.
 *
 * Trois etats vus par les amis : « En ligne » (launcher ouvert, jeu ferme),
 * « En jeu » (Minecraft tourne), « Hors ligne » (rien d'annonce : launcher
 * ferme, deconnecte, ou statut Invisible). Appelee sur evenement — jeton
 * obtenu, jeu ferme, statut change — jamais sur minuterie : le seul
 * battement est le renouvellement de l'annonce elle-meme (ApiManager).
 */
function majPresence() {
  const compte = cfg.account;
  if (!liveSession || !compte || !compte.uuid || !compte.name
      || cfg.statutPresence === "invisible") {
    api.stop();
    return;
  }
  if (parties.size) {
    /* Le jeu tourne : l'annonce « jeu » part de game-launch. On ne la
       relance que si un passage par Invisible l'avait coupee. */
    if (!api.active) {
      api.start({ uuid: compte.uuid, name: compte.name,
                  version: cfg.lastVersion || "", server: "", state: "jeu" });
    }
    return;
  }
  if (api.etat === "launcher") return;
  api.start({ uuid: compte.uuid, name: compte.name, version: "", server: "", state: "launcher" });
}

function oublierJetonPresence() {
  presenceToken = null;
  if (cfg.presenceToken) {
    delete cfg.presenceToken;
    try { writeCfg(cfg); } catch { /* sans consequence */ }
  }
}

/* Reconciliation ponctuelle : au premier acces boutique d'une session
   Microsoft, on rapatrie les pieces possedees cote serveur (achetees depuis
   un autre appareil, ou avant une reinstallation) vers le coffre local, pour
   que owns()/equip() n'aient besoin de connaitre qu'un seul systeme. Jamais
   l'inverse : une piece locale n'est jamais retiree. */
/* Reconciliation du coffre avec le serveur.
 *
 * Elle n'ajoutait que. Une piece RETIREE par un administrateur restait donc
 * possedee par le launcher pour toujours : elle disparaissait de la base,
 * l'interface continuait a l'afficher comme acquise, et le joueur continuait
 * a l'equiper. En mode Microsoft, le serveur fait foi ; le coffre local n'en
 * est qu'un miroir, et un miroir qui ne sait pas effacer n'est pas un miroir.
 *
 * Trois garde-fous, parce que retirer est irreversible la ou ajouter ne
 * l'etait pas :
 *
 *  - `res.ok` d'abord : une reponse en echec ne prouve RIEN sur ce que le
 *    joueur possede. Retirer sur une panne reseau viderait le coffre de
 *    quelqu'un dont le seul tort est d'avoir une connexion instable.
 *  - `Array.isArray(res.owned)` : une reponse malformee n'est pas une liste
 *    vide. Confondre les deux est exactement la facon dont on efface des
 *    donnees sur un changement d'API.
 *  - chaque retrait est JOURNALISE et remonte a l'interface. Une divergence
 *    silencieuse entre le serveur et le launcher est precisement ce qu'on
 *    cherche a rendre impossible : si le serveur se trompe, on veut le voir
 *    dans le journal, pas le decouvrir par un joueur mecontent.
 *
 * Le verrou n'est plus definitif mais temporise : fige pour la session, une
 * modification faite par un administrateur pendant que le launcher tourne
 * n'arrivait jamais. C'est le cas d'usage normal de l'administration.
 */
const RECONCILIATION_COOLDOWN_MS = 60 * 1000;
let reconciliation = { uuid: null, a: 0 };
/* Derniere liste de pieces annoncees par le serveur et absentes du catalogue,
   pour ne pas repeter le meme avertissement a chaque releve. */
let dernieresInconnues = "";

async function reconcileServerCosmetics(uuid, forcer) {
  const maintenant = Date.now();
  if (!forcer
      && reconciliation.uuid === uuid
      && maintenant - reconciliation.a < RECONCILIATION_COOLDOWN_MS) {
    return { ok: true, ignore: "trop recent" };
  }

  const depart = Date.now();
  const res = await cosmeticRelay.owned();
  /* Un achat a eu lieu pendant la lecture : la liste ne le connait peut-etre
     pas. On ne touche a rien, et la prochaine occasion relira. */
  if (achatsServeurEnCours > 0 || depart <= achatServeurFiniA) {
    return { ok: true, ignore: "achat en cours" };
  }
  if (!res.ok || !Array.isArray(res.owned)) {
    /* On ne touche a rien. Et on ne marque pas la reconciliation comme
       faite : la prochaine occasion doit reessayer. */
    console.warn("Reconciliation des cosmetiques abandonnee :",
                 res.error || "reponse inattendue du relais");
    return { ok: false, error: res.error || "reponse inattendue" };
  }

  reconciliation = { uuid, a: maintenant };

  const duServeur = new Set(res.owned);
  /* Les pieces nouvelles depuis le dernier releve sont des cadeaux : les
     achats du joueur sont deja reportes au repere (voir acheterPiece). */
  try {
    notifs.observerCosmetiques([...duServeur], (cid) => {
      const it = cosmetics.get(cid);
      return it && (it.name || it.id);
    });
  } catch (e) {
    console.warn("Cadeaux non annonces : " + (e && e.message));
  }
  const ajoutees = [];
  const retirees = [];
  /* Les achats hors ligne effaces, avec ce qui a ete rendu pour chacun. Tenus
     a part des retraits d'administration : ce ne sont pas les memes faits, et
     c'est l'interface qui en parle au joueur. */
  const horsLigne = [];
  const inconnues = [];

  for (const id of duServeur) {
    if (cosmetics.owns(id)) continue;
    if (cosmetics.grant(id).ok) { ajoutees.push(id); continue; }
    /* `grant()` n'a qu'une raison d'echouer ici : le catalogue embarque ne
       connait pas cette piece. Le serveur dit que le joueur la possede, le
       launcher ne sait pas quoi en faire — et ne le disait PAS. Cela arrive
       quand une categorie quitte le catalogue (les seize capes unies) ou
       quand le serveur en propose une que cette version du launcher n'a pas
       encore. La boucle de retrait ci-dessous ne la verra pas non plus,
       puisqu'elle n'est pas dans le coffre local : la piece disparaissait
       entre deux listes sans qu'une ligne en garde trace. */
    inconnues.push(id);
  }

  /* Le sens qui manquait. ownedIds() rend deja une copie : le retrait modifie
     le tableau d'origine pendant qu'on le parcourt.

     DEUX causes, pas une. Une piece absente du serveur a ete soit retiree
     par l'administration, soit achetee hors ligne et jamais connue du
     serveur. Les deux se ressemblaient trait pour trait dans `owned`, et
     l'interface annoncait la premiere dans les deux cas : le launcher
     accusait un tiers innocent d'un changement de mode, et gardait les
     coins. `shop.retirer` lit l'origine notee a l'achat, et rend les coins
     LOCAUX d'un achat local — voir core/ShopManager.js. */
  for (const id of cosmetics.ownedIds()) {
    if (duServeur.has(id)) continue;
    const r = shop.retirer(id);
    if (!r.ok) continue;
    if (r.local) horsLigne.push({ id, rembourse: r.rembourse });
    else retirees.push(id);
  }

  /* Dit une fois par liste, pas a chaque releve : la reconciliation repasse
     toutes les soixante secondes et le journal se remplirait du meme
     paragraphe. */
  const signature = inconnues.slice().sort().join(",");
  if (inconnues.length && signature !== dernieresInconnues) {
    dernieresInconnues = signature;
    console.warn("Le serveur annonce " + inconnues.length
      + " piece(s) que le catalogue embarque ne propose pas : "
      + inconnues.join(", ")
      + " — possedees cote compte, invisibles dans ce launcher.");
  }

  if (ajoutees.length || retirees.length || horsLigne.length) {
    const rendu = horsLigne.reduce((s, x) => s + x.rembourse, 0);
    console.log("Coffre resynchronise depuis le serveur — "
      + ajoutees.length + " ajoutee(s), " + retirees.length + " retiree(s)"
      + (retirees.length ? " : " + retirees.join(", ") : "")
      + (horsLigne.length
          ? " ; " + horsLigne.length + " achat(s) hors ligne efface(s) : "
            + horsLigne.map((x) => x.id).join(", ")
            + " — " + rendu + " OC rendus au portefeuille local"
          : ""));
    saveMgr.flush();

    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) {
        w.webContents.send("cosmetiques-resync", { ajoutees, retirees, horsLigne });
      }
    }
  }

  return { ok: true, ajoutees, retirees, horsLigne, inconnues };
}

/**
 * Etat de la licence du compte connecte.
 *
 * Existe pour que l'interface puisse poser la question des la connexion, au
 * lieu d'attendre le clic sur Jouer. Un joueur sans licence apprenait
 * jusqu'ici son sort au moment precis ou il croyait lancer sa partie ; il
 * peut desormais le savoir en arrivant, avec la marche a suivre.
 *
 * Le blocage reel reste dans `game-launch` : celui-ci est une consultation,
 * pas une autorisation. Un controle d'interface ne protege rien — il
 * informe.
 */
/* Droit d'employer le mode hors-ligne, gagne en prouvant une licence
   `admin` pendant CETTE session du launcher. En memoire seulement : un
   drapeau ecrit dans config.json se modifierait a la main, ce qui rendrait
   le controle decoratif.

   Remis a faux a chaque demarrage par construction, ET a la deconnexion —
   voir `auth-logout`. La seconde manquait : le drapeau survivait au compte
   qui l'avait justifie. */
let adminVerifie = false;

/* Echappatoire de DEVELOPPEMENT pour le mode hors-ligne.
 *
 * Le controle ci-dessus a un angle mort : le droit au hors-ligne ne
 * s'obtient qu'en prouvant une licence `admin` par une connexion Microsoft.
 * Qui n'a pas d'identifiants Azure — le cas quand on developpe le launcher
 * lui-meme — ne peut donc JAMAIS lancer le jeu, dans aucun mode. Le controle
 * ne bloque plus seulement le contournement, il bloque le travail.
 *
 * Deux verrous, cumulatifs, pour que cette sortie n'affaiblisse rien :
 *
 *  - `!app.isPackaged` : vrai uniquement lorsque le launcher tourne depuis
 *    les sources (`npm start`). Dans le .exe remis aux joueurs, isPackaged
 *    vaut true et cette branche est morte — elle ne leur sert a rien, meme
 *    en posant la variable.
 *  - `EVERGREEN_DEV_OFFLINE=1` : rien ne s'ouvre par accident au seul motif
 *    qu'on travaille depuis les sources ; il faut le demander.
 *
 * Ce qui protege reellement reste inchange : la liste blanche du serveur
 * Minecraft. Aucun controle cote client n'arrete qui modifie le client. */
const devHorsLigne =
  !app.isPackaged && process.env.EVERGREEN_DEV_OFFLINE === "1";

if (devHorsLigne) {
  console.warn(
    "[dev] EVERGREEN_DEV_OFFLINE=1 — mode hors-ligne autorise sans licence "
    + "admin. Execution depuis les sources uniquement ; sans effet une fois "
    + "empaquete.");
}

/** Message de refus adapte au motif, plutot qu'un « non » indifferencie. */
function messageRefus(lic) {
  if (lic.status === "banned") {
    return "Ce compte est banni du launcher Oryven."
         + (lic.motif ? " Motif : " + lic.motif : "");
  }
  if (lic.status === "expired") {
    return "La licence Oryven de ce compte a expire. "
         + "Demande un renouvellement a un administrateur.";
  }
  return "Ce compte Microsoft n'a pas de licence Oryven. "
       + "Ta demande a ete enregistree : un administrateur doit l'accepter.";
}

ipcMain.handle("license-status", async () => {
  if ((cfg.authMode || "msa") !== "msa") {
    // Le hors-ligne n'a pas d'identite verifiable : rien a verifier, et
    // c'est le mode qui sert a tester sans dependre du relais.
    return { ok: true, applicable: false, licensed: true, status: "offline" };
  }
  if (!liveSession) {
    return { ok: false, applicable: true, licensed: false, status: "signed_out" };
  }
  const lic = await auth.checkLicense(await jetonRelais(), jetonRelaisApresRefus);
  // Le droit au hors-ligne se gagne ici aussi : c'est le premier controle
  // de la session, bien avant que le joueur clique sur Jouer.
  adminVerifie = lic.licensed === true && lic.admin === true;
  licencePrincipale = resumeLicence(lic) || licencePrincipale;

  /* Uniquement si le relais a REPONDU. Une panne rend `status` absent, et
     l'observer comme un changement annoncerait « licence refusee » a un
     joueur dont la licence est parfaitement valable — le relais n'ayant
     simplement rien dit. */
  if (lic.ok !== false && lic.status) observerNotifs({ licence: lic.status });

  return {
    ok: lic.ok !== false,
    applicable: true,
    licensed: !!lic.licensed,
    status: lic.status || (lic.licensed ? "active" : "pending"),
    licence: lic.licence || null,
    motif: lic.motif || null,
    admin: lic.admin === true,
    error: lic.error || null,
  };
});

/**
 * Liste d'amis, enrichie de qui joue en ce moment.
 *
 * La liste venait de Base44 et ne disait rien de la presence : tous les amis
 * s'affichaient de la meme facon, qu'ils soient en partie ou absents depuis
 * trois semaines. C'est pourtant la premiere chose qu'on regarde dans une
 * liste d'amis.
 *
 * `/v1/check` sait deja repondre — c'est la route du badge EverGreen, en
 * place et deployee. Elle prend des UUID et rend ceux qui sont vus.
 *
 * La presence est un PLUS : si la route ne repond pas, la liste part sans
 * elle. Faire echouer la liste entiere parce qu'on ne sait pas qui est en
 * ligne serait echanger une information contre toutes les autres.
 */
/* ================================================================== */
/* IPC : skin et cape du compte Minecraft                              */
/* ================================================================== */
/*
 * Ces routes modifient le PROFIL REEL du joueur chez Mojang, pas un reglage
 * du launcher : ce qui part se voit sur tous les serveurs et remplace ce qui
 * s'y trouvait. Elles exigent donc une session Microsoft vivante, et le
 * jeton MINECRAFT — jamais le jeton de relais, qui ne vaut que chez nous.
 */

/* ================================================================== */
/* IPC : profils de jeu                                                */
/* ================================================================== */
/*
 * Un profil porte le dossier de jeu, la memoire et la resolution — les
 * reglages qui parlent de la PARTIE. Le reste (chemin Java, blocage des
 * mods, mode d'authentification) reste global : il parle de la machine, et
 * le dupliquer obligerait a le corriger autant de fois qu'on a de profils.
 */

/** Les profils d'une version, avec celui qui est actif. */
/* Ce que contient le dossier de jeu d'une version : packs, mondes,
   captures. Le dossier vient du PROFIL, jamais du reglage global — c'est
   la distinction qui a fait disparaitre la cape, voir gameDirPour. */
ipcMain.handle("dossiers-jeu", (_e, versionId) => {
  const v = typeof versionId === "string" && versionId.length <= 64 ? versionId : null;
  return DossiersJeu.inventaire(gameDirPour(v));
});

/* Le panneau « Options Minecraft » : lit et ecrit options.txt du dossier de
   jeu de CETTE version (celui du profil, pas le reglage global). Voir
   core/OptionsJeu.js. Ecrire pendant une partie ne servirait a rien : le jeu
   reecrit le fichier en se fermant. */
ipcMain.handle("options-mc-lire", (_e, version) => {
  const v = typeof version === "string" && version.length <= 64 ? version : null;
  return OptionsJeu.lireOptions(gameDirPour(v));
});
/* La souris de Lunar Client sur ce PC, en lecture seule : la page des options montre l'ecart. */
ipcMain.handle("souris-lunar", () => LunarReglages.lireLunar());
ipcMain.handle("options-mc-poser", (_e, version, patch) => {
  const v = typeof version === "string" && version.length <= 64 ? version : null;
  if (parties.size > 0) {
    return { ok: false, error: "partie_en_cours", message: "Ferme le jeu pour changer ses options : il les reecrit en se fermant." };
  }
  const r = OptionsJeu.poserOptions(gameDirPour(v), patch);
  return r.ok ? r : { ok: false, error: "refuse", message: r.error };
});

ipcMain.handle("profils-list", (_e, version) => {
  const v = typeof version === "string" ? version : (cfg.lastVersion || "");
  const { profils, actif, cree } = Profils.assurerProfil(cfg, v);

  /* Un profil fabrique a la volee est ECRIT : sinon il serait recree a
     chaque appel, et le premier reglage qu'on y poserait irait dans un objet
     que personne ne relira. */
  if (cree) {
    cfg.profils = profils;
    cfg.profilActif = actif.id;
    writeCfg(cfg);
  }

  return {
    ok: true,
    version: v,
    actif: actif.id,
    profils: Profils.pourVersion(profils, v),
  };
});

/** Ecrit dans le profil ACTIF de la version courante. */
ipcMain.handle("profil-set", (_e, patch) => {
  if (!patch || typeof patch !== "object") return { ok: false, error: "requete invalide" };

  const v = cfg.lastVersion || "";
  const { profils, actif } = Profils.assurerProfil(cfg, v);

  const fusion = Object.assign({}, actif, patch, {
    id: actif.id, version: actif.version,
  });

  /* On repasse par l'assainisseur plutot que de faire confiance au patch :
     c'est le meme controle que pour un profil venu du disque, et il n'y a
     aucune raison d'en avoir deux. */
  const propres = Profils.assainir(profils.map((p) => (p.id === actif.id ? fusion : p)));
  const garde = propres.find((p) => p.id === actif.id);
  if (!garde) return { ok: false, error: "reglage refuse" };

  cfg.profils = propres;
  cfg.profilActif = actif.id;
  writeCfg(cfg);

  return { ok: true, profil: garde };
});

/** Cree un profil pour une version, a partir des reglages en place. */
ipcMain.handle("profil-creer", (_e, opts) => {
  const o = (opts && typeof opts === "object") ? opts : {};
  const v = typeof o.version === "string" ? o.version : (cfg.lastVersion || "");

  const { profils, actif } = Profils.assurerProfil(cfg, v);
  if (profils.length >= Profils.MAX_PROFILS) {
    return { ok: false, error: "trop de profils" };
  }

  /* On part du profil COURANT, pas de valeurs par defaut : « nouveau
     profil » sert presque toujours a varier d'un reglage, pas a tout
     reprendre a zero. */
  const neuf = Profils.profilNeuf(v, actif, profils);
  neuf.nom = Profils.nomPropre(o.nom, "Profil " + (Profils.pourVersion(profils, v).length + 1));

  const propres = Profils.assainir(profils.concat([neuf]));
  cfg.profils = propres;
  cfg.profilActif = neuf.id;
  writeCfg(cfg);

  return { ok: true, actif: neuf.id, profils: Profils.pourVersion(propres, v) };
});

/** Choisit le profil actif. */
ipcMain.handle("profil-choisir", (_e, id) => {
  if (typeof id !== "string" || !/^[a-z0-9]{1,16}$/.test(id)) {
    return { ok: false, error: "profil invalide" };
  }
  const existe = (cfg.profils || []).some((p) => p.id === id);
  if (!existe) return { ok: false, error: "profil inconnu" };

  cfg.profilActif = id;
  writeCfg(cfg);
  return { ok: true, actif: id };
});

ipcMain.handle("profil-renommer", (_e, opts) => {
  const o = (opts && typeof opts === "object") ? opts : {};
  const profils = Array.isArray(cfg.profils) ? cfg.profils : [];
  const vise = profils.find((p) => p.id === o.id);
  if (!vise) return { ok: false, error: "profil inconnu" };

  vise.nom = Profils.nomPropre(o.nom, vise.nom);
  cfg.profils = Profils.assainir(profils);
  writeCfg(cfg);
  return { ok: true, profils: Profils.pourVersion(cfg.profils, vise.version) };
});

ipcMain.handle("profil-supprimer", (_e, id) => {
  const profils = Array.isArray(cfg.profils) ? cfg.profils : [];
  const vise = profils.find((p) => p.id === id);
  if (!vise) return { ok: false, error: "profil inconnu" };

  /* Le dernier profil d'une version ne se supprime pas : il serait recree
     au prochain regard, vide, et le joueur aurait perdu ses reglages pour
     rien. */
  if (Profils.pourVersion(profils, vise.version).length <= 1) {
    return { ok: false, error: "c'est le seul profil de cette version" };
  }

  cfg.profils = profils.filter((p) => p.id !== id);
  const restants = Profils.pourVersion(cfg.profils, vise.version);
  if (cfg.profilActif === id) cfg.profilActif = restants[0].id;
  writeCfg(cfg);

  return { ok: true, actif: cfg.profilActif, profils: restants };
});

ipcMain.handle("skin-profile", async () => {
  if (!liveSession) return { ok: false, error: "Connecte-toi avec un compte Microsoft." };
  try {
    const p = await auth.profilMinecraft(liveSession.accessToken);
    return Object.assign({ ok: true }, p);
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
});

/**
 * Choisit un PNG et le televerse comme skin.
 *
 * Le fichier est lu ICI, dans le processus principal : le renderer n'a
 * aucun acces au disque, et c'est tres bien ainsi. Il nomme une variante,
 * il ne decrit jamais un chemin.
 */
ipcMain.handle("skin-upload", async (_e, variante) => {
  if (!liveSession) return { ok: false, error: "Connecte-toi avec un compte Microsoft." };

  const r = await dialog.showOpenDialog(win, {
    title: "Choisir un skin",
    filters: [{ name: "Images PNG", extensions: ["png"] }],
    properties: ["openFile"],
  });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, annule: true };

  let donnees;
  try {
    donnees = fs.readFileSync(r.filePaths[0]);
  } catch (e) {
    return { ok: false, error: "Fichier illisible : " + String(e && e.message || e) };
  }

  const res = await auth.televerserSkin(liveSession.accessToken, donnees,
                                        variante === "slim" ? "slim" : "classic");
  if (!res.ok) return res;

  /* Le profil est relu plutot que devine : Mojang renvoie une URL neuve, et
     c'est elle qui doit alimenter l'apercu. Supposer que le skin televerse
     est celui qui s'affiche desormais, c'est croire une requete sur parole. */
  try {
    const p = await auth.profilMinecraft(liveSession.accessToken);
    majSkinDuCompte(p);
    return Object.assign({ ok: true }, p);
  } catch {
    return { ok: true };
  }
});

ipcMain.handle("skin-reset", async () => {
  if (!liveSession) return { ok: false, error: "Connecte-toi avec un compte Microsoft." };

  const res = await auth.reinitialiserSkin(liveSession.accessToken);
  if (!res.ok) return res;

  try {
    const p = await auth.profilMinecraft(liveSession.accessToken);
    majSkinDuCompte(p);
    return Object.assign({ ok: true }, p);
  } catch {
    return { ok: true };
  }
});

ipcMain.handle("cape-select", async (_e, capeId) => {
  if (!liveSession) return { ok: false, error: "Connecte-toi avec un compte Microsoft." };
  if (capeId !== null && (typeof capeId !== "string" || capeId.length > 80)) {
    return { ok: false, error: "Cape invalide." };
  }

  const res = await auth.choisirCape(liveSession.accessToken, capeId);
  if (!res.ok) return res;

  try {
    const p = await auth.profilMinecraft(liveSession.accessToken);
    return Object.assign({ ok: true }, p);
  } catch {
    return { ok: true };
  }
});

/**
 * Range la nouvelle URL de skin dans la configuration.
 *
 * Sans cela, l'apercu 3D du Locker garderait l'ancien skin jusqu'a la
 * prochaine connexion — le joueur vient d'en changer, et le launcher lui
 * montrerait encore le precedent.
 */
function majSkinDuCompte(profil) {
  if (!profil || !profil.skinUrl || !cfg.account) return;
  cfg.account.skinUrl = profil.skinUrl;
  writeCfg(cfg);
}

ipcMain.handle("friends-list", async () => {
  if (!liveSession) return { ok: false, error: "Connecte-toi avec un compte Microsoft." };

  const res = await friends.list();
  if (!res || res.ok !== true || !Array.isArray(res.friends)) return res;

  /* Les demandes RECUES, par pseudo du demandeur. On n'observe que si le
     relais a repondu : une liste vide pour cause de panne ferait croire que
     toutes les demandes ont disparu, et la prochaine reponse valide les
     reannoncerait toutes comme neuves. */
  observerNotifs({
    demandes: (res.incoming || [])
      .map((d) => String((d && (d.requester_pseudo || d.other_pseudo)) || ""))
      .filter(Boolean),
  });

  /* Presence a trois etats, fournie par le relais avec la liste elle-meme
     (champ `presence`, amis acceptes seulement) : « launcher » = En ligne,
     « jeu » = En jeu, null = Hors ligne. Un relais plus ancien ne l'envoie
     pas : on retombe alors sur /v1/check, qui ne sait dire que « en jeu ». */
  if (res.friends.some((f) => f && Object.prototype.hasOwnProperty.call(f, "presence"))) {
    for (const f of res.friends) {
      const p = f && f.presence && typeof f.presence === "object" ? f.presence : null;
      const etat = p && (p.state === "launcher" || p.state === "jeu") ? p.state : "hors_ligne";
      f.etat = etat;
      f.online = etat !== "hors_ligne";
      f.version = etat === "jeu" && typeof p.version === "string" ? p.version.slice(0, 24) : "";
      f.serveur = etat === "jeu" && typeof p.server === "string" ? p.server.slice(0, 255) : "";
      f.depuis = p && Number.isSafeInteger(p.since) && p.since > 0 ? p.since : null;
      delete f.presence;
    }
    return res;
  }

  const uuids = res.friends.map((f) => f.other_uuid).filter(Boolean);
  if (!uuids.length) return res;

  try {
    const vus = await presenceEnLigne(uuids);
    for (const f of res.friends) {
      f.online = vus.has(String(f.other_uuid || "").toLowerCase());
      f.etat = f.online ? "jeu" : "hors_ligne";
    }
  } catch (e) {
    /* Journalise : une liste sans pastille verte ressemble a « personne ne
       joue », ce qui est une conclusion, pas une absence d'information. */
    console.warn("Presence des amis indisponible : " + (e && e.message));
  }

  return res;
});

/**
 * Qui, parmi ces UUID, est vu en jeu.
 *
 * Route publique et non authentifiee : elle ne rend qu'un booleen par UUID
 * deja connu de l'appelant, et c'est ce qui permet au badge de fonctionner
 * entre porteurs d'EverGreen sans plugin de serveur.
 */
async function presenceEnLigne(uuids) {
  const base = cfg.apiEndpoint || SHARED_PRESENCE_URL || localApi.endpoint || "";
  if (!base) return new Set();

  /* Le relais ne lit que 100 identifiants par appel (PRESENCE_CHECK_MAX),
     et un joueur peut avoir jusqu'a 300 amis : au-dela du centieme, tous
     paraissaient hors ligne. On decoupe en lots. */
  const vus = new Set();
  for (let debut = 0; debut < uuids.length; debut += 100) {
    const res = await fetch(base.replace(/\/+$/, "") + "/v1/check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ uuids: uuids.slice(debut, debut + 100) }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);

    const body = await res.json();
    const lot = Array.isArray(body && body.users) ? body.users : [];
    for (const u of lot) vus.add(String(u).toLowerCase());
  }
  return vus;
}

ipcMain.handle("friends-request", (_e, targetPseudo) => {
  if (!liveSession) return { ok: false, error: "Connecte-toi avec un compte Microsoft." };
  if (typeof targetPseudo !== "string" || !targetPseudo.trim()) {
    return { ok: false, error: "Pseudo requis." };
  }
  return friends.request(targetPseudo.trim());
});

ipcMain.handle("friends-respond", (_e, opts) => {
  if (!liveSession) return { ok: false, error: "Connecte-toi avec un compte Microsoft." };
  const friendshipId = opts && opts.friendshipId;
  const action = opts && opts.action;
  if (typeof friendshipId !== "string" || !["accept", "decline", "block"].includes(action)) {
    return { ok: false, error: "Requete invalide." };
  }
  return friends.respond(friendshipId, action);
});

ipcMain.handle("friends-remove", (_e, friendshipId) => {
  if (!liveSession) return { ok: false, error: "Connecte-toi avec un compte Microsoft." };
  if (typeof friendshipId !== "string" || !friendshipId) {
    return { ok: false, error: "Requete invalide." };
  }
  return friends.remove(friendshipId);
});

/* ================================================================== */
/* IPC : mods                                                          */
/* ================================================================== */

/* ================================================================== */
/* IPC : audit de securite                                             */
/* ================================================================== */

ipcMain.handle("security-audit", () => {
  const wc = win ? win.webContents.getLastWebPreferences() : {};
  const gameDir = gameDirPour(null);
  const scan = gameLauncher.scanModsFolder(gameDir, modsAutorises(), undefined, cfg.lastVersion);
  const extra = String(cfg.extraJvm || "").split(/\s+/).filter(Boolean);
  const screened = gameLauncher.screenJvmArgs(extra);

  /* Les fusibles ne se lisent pas depuis l'application : ils sont graves
     dans l'executable, et le code qui tourne a l'interieur n'a aucun moyen
     fiable de verifier son propre binaire — un binaire modifie mentirait
     de toute facon. Le tableau distingue donc simplement la livraison
     (fusibles graves par tools/build-exe.js) du mode developpement, ou ils
     sont absents et ou c'est normal.

     Annoncer « actif » en dur serait pire que ne rien dire : cela
     rassurerait a l'identique sur une version construite sans
     durcissement. */
  const packaged = app.isPackaged;

  return {
    checks: [
      { k: "Version d'Electron", ok: true, v: process.versions.electron },
      { k: "Durcissement de l'executable",
        ok: packaged,
        v: packaged
          ? "fusibles graves (Node brut, --inspect et NODE_OPTIONS fermes)"
          : "mode developpement — fusibles absents, normal hors livraison" },
      { k: "Integrite de l'archive",
        ok: packaged,
        v: packaged
          ? "app.asar verifie au demarrage"
          : "sans objet hors livraison" },
      { k: "Isolation du contexte", ok: wc.contextIsolation !== false, v: wc.contextIsolation !== false ? "activee" : "desactivee" },
      { k: "Integration Node dans l'interface", ok: !wc.nodeIntegration, v: wc.nodeIntegration ? "activee (risque)" : "desactivee" },
      { k: "Balise webview", ok: !wc.webviewTag, v: wc.webviewTag ? "autorisee" : "interdite" },
      { k: "Politique de securite du contenu", ok: true, v: "script-src 'self'" },
      { k: "Navigation externe", ok: true, v: "bloquee" },
      { k: "Chiffrement du jeton de session", ok: safeStorage.isEncryptionAvailable(), v: safeStorage.isEncryptionAvailable() ? "chiffre par l'OS" : "indisponible (jeton non conserve)" },
      { k: "Verification SHA-1 des fichiers du jeu", ok: true, v: "chaque fichier verifie" },
      { k: "Domaines de telechargement", ok: true, v: "liste blanche Mojang" },
      { k: "Runtime Java", ok: true, v: (() => {
          const list = gameLauncher.runtime.listInstalled(DATA_DIR);
          if (cfg.javaPath) return "chemin impose par l'utilisateur";
          if (!list.length) return "aucun runtime gere installe";
          return list.length + " runtime(s) Mojang, chaque fichier verifie par SHA-1";
        })() },
      { k: "Filtrage des agents Java", ok: screened.rejected.length === 0, v: screened.rejected.length ? "arguments refuses : " + screened.rejected.join(" ") : "aucun argument suspect" },
      { k: "Protection Log4Shell", ok: true, v: "active (configuration dediee avant log4j 2.10)" },
      { k: "Blocage des mods inconnus", ok: true, v: "toujours actif" },
      { k: "Jars poses par le joueur dans mods/", ok: true, v: scan.unknown.length ? scan.unknown.join(", ") : "aucun" },
      { k: "Integrite du launcher", ok: verifierIntegrite().ok, v: (() => {
          if (!app.isPackaged) return "developpement (non verifiee)";
          const i = verifierIntegrite();
          const touches = [].concat(i.modifies, i.manquants, i.ajoutes);
          return i.ok ? "fichiers intacts" : "MODIFIE : " + touches.slice(0, 5).join(", ");
        })() },
    ],
  };
});

/* ================================================================== */
/* IPC : ping serveur                                                  */
/* ================================================================== */

function varInt(v) { const b = []; do { let t = v & 0x7f; v >>>= 7; if (v !== 0) t |= 0x80; b.push(t); } while (v !== 0); return Buffer.from(b); }
function pk(id, d) { const body = Buffer.concat([varInt(id), d]); return Buffer.concat([varInt(body.length), body]); }
function pstr(s) { const b = Buffer.from(s, "utf8"); return Buffer.concat([varInt(b.length), b]); }

/* Lit un VarInt a partir de `pos`. Rend { v, n } (valeur, octets lus), ou
   null s'il manque des octets ; leve sur un VarInt de plus de 5 octets. */
function lireVarInt(buf, pos) {
  let v = 0;
  for (let i = 0; i < 5; i++) {
    if (pos + i >= buf.length) return null;
    const o = buf[pos + i];
    v |= (o & 0x7f) << (7 * i);
    if (!(o & 0x80)) return { v: v >>> 0, n: i + 1 };
  }
  throw new Error("VarInt trop long");
}

/* Le JSON de la reponse « status » : longueur du paquet, identifiant, puis
   chaine prefixee de sa longueur. Rend null tant que le paquet n'est pas
   complet.

   On cherchait auparavant le premier « { » du tampon. Mais l'en-tete est fait
   de VarInt, et le dernier octet d'un VarInt peut valoir 0x7B : une reponse
   d'environ 15,7 Ko (icone comprise, chose courante) commencait alors sur un
   faux « { », l'analyse echouait a chaque morceau, et le serveur s'affichait
   « Reponse illisible » a chaque fois. */
function jsonStatut(buf) {
  const lg = lireVarInt(buf, 0);
  if (!lg) return null;
  if (buf.length < lg.n + lg.v) return null;
  const id = lireVarInt(buf, lg.n);
  if (!id) throw new Error("paquet tronque");
  const ls = lireVarInt(buf, lg.n + id.n);
  if (!ls) throw new Error("paquet tronque");
  const debut = lg.n + id.n + ls.n;
  if (debut + ls.v > lg.n + lg.v) throw new Error("chaine hors du paquet");
  return buf.slice(debut, debut + ls.v).toString("utf8");
}

/**
 * Hote et port reellement a joindre pour une adresse saisie.
 *
 * Sans port ecrit, le client Minecraft consulte l'enregistrement SRV
 * _minecraft._tcp.<hote> avant de se rabattre sur <hote>:25565. Le ping ne
 * le faisait pas : un serveur publie par SRV sur un autre port paraissait
 * « injoignable » dans le launcher et marchait pourtant en jeu (revue du
 * 07/12/2026, B3). Toute erreur ou absence de SRV ramene au repli habituel.
 */
async function resoudreCibleMinecraft(parsed) {
  const { host, port, portExplicite } = parsed;
  if (portExplicite || net.isIP(host)) return { host, port };
  let minuteur = null;
  try {
    const srv = await Promise.race([
      require("dns").promises.resolveSrv("_minecraft._tcp." + host),
      new Promise((_r, rejeter) => {
        minuteur = setTimeout(() => rejeter(new Error("delai SRV")), 3000);
      }),
    ]);
    /* La cible vient du DNS, donc d'un tiers : meme forme qu'une adresse
       saisie, port borne. */
    const valides = (Array.isArray(srv) ? srv : []).filter((e) => e
      && typeof e.name === "string" && /^[\w.\-]{1,253}$/.test(e.name)
      && Number.isInteger(e.port) && e.port >= 1 && e.port <= 65535);
    if (valides.length) {
      valides.sort((a, b) => (a.priority - b.priority) || (b.weight - a.weight));
      return { host: valides[0].name.replace(/\.$/, ""), port: valides[0].port };
    }
  } catch { /* pas d'enregistrement SRV : repli sur l'hote et le port par defaut */ }
  finally { if (minuteur) clearTimeout(minuteur); }
  return { host, port };
}

/**
 * Interroge un serveur Minecraft (protocole « status ») : MOTD, joueurs,
 * latence. Sert l onglet Serveurs du launcher ET l ecran multijoueur du
 * jeu, par l API locale : une seule implementation, une seule garde.
 */
/** L'icone envoyee par un serveur : un PNG en base64 et rien d'autre, borne
    (c'est un tiers qui la fournit). Certains serveurs coupent le base64 par
    des retours a la ligne : on les retire avant de verifier. */
function iconeServeur(brut) {
  if (typeof brut !== "string" || brut.length > 70000) return null;
  const f = brut.replace(/[\r\n]/g, "");
  return f.length <= 65536 && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(f) ? f : null;
}

async function pingServeur(address) {
  const parsed = parseServerAddress(address);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const { host, port } = await resoudreCibleMinecraft(parsed);

  return new Promise((resolve) => {
    const sock = new net.Socket();
    let buf = Buffer.alloc(0);
    const t0 = Date.now();

    /* « Delai depasse » n'etait pas toujours vrai.
     *
     * Le `catch` du gestionnaire de donnees ci-dessous est volontaire : le
     * JSON d'un serveur arrive en plusieurs morceaux, et echouer a l'analyser
     * signifie le plus souvent « pas encore tout recu, attends la suite ».
     *
     * Mais si la reponse est complete et illisible — un serveur qui repond
     * autre chose que le protocole, un portail captif, un pare-feu qui
     * renvoie une page — on attendait les cinq secondes entieres puis on
     * annoncait un delai depasse. Le serveur avait repondu, et tout de
     * suite. Le joueur cherchait alors du cote de sa connexion un probleme
     * qui n'y etait pas.
     *
     * On distingue donc les deux : rien recu, c'est un delai ; quelque chose
     * recu qu'on n'a pas su lire, c'est une reponse illisible. */
    const to = setTimeout(() => {
      sock.destroy();
      resolve(buf.length > 0
        ? { ok: false, error: "Reponse illisible" }
        : { ok: false, error: "Delai depasse" });
    }, 5000);

    sock.connect(port, host, () => {
      sock.write(pk(0, Buffer.concat([varInt(760), pstr(host), Buffer.from([(port >> 8) & 0xff, port & 0xff]), varInt(1)])));
      sock.write(pk(0, Buffer.alloc(0)));
    });

    sock.on("data", (ch) => {
      buf = Buffer.concat([buf, ch]);
      if (buf.length > 262144) { sock.destroy(); return resolve({ ok: false, error: "Reponse trop volumineuse" }); }
      try {
        const str = jsonStatut(buf);
        if (str === null) return;   // paquet incomplet : attendre la suite
        const j = JSON.parse(str);

        /* La reponse est construite AVANT de desarmer le minuteur.
         *
         * `clearTimeout` venait d'abord : si la mise en forme levait — une
         * `description` d'une forme inattendue, une imbrication qui epuise la
         * pile — le `catch` volontaire ci-dessous avalait l'exception avec le
         * filet deja retire, et la promesse ne se resolvait JAMAIS. La carte
         * du serveur tournait sans fin et sans message.
         *
         * Dans cet ordre, une mise en forme qui echoue laisse le minuteur
         * faire son travail : il repondra « Reponse illisible », puisque
         * quelque chose a bien ete recu. C'est exactement ce que le
         * commentaire ci-dessus annonce. */
        const reponse = {
          ok: true,
          motd: flatMotd(j.description).replace(/\u00a7./g, "").split("\n")[0].slice(0, 120),
          /* Des NOMBRES, ou rien. Le serveur pinge est un tiers : il
             renvoyait jusqu'a 256 Ko de texte libre a la place du compte de
             joueurs, affiche tel quel sous son adresse — de quoi y ecrire
             n'importe quel message au nom du launcher. Attaque du
             07/12/2026, voir tests/renderer-hostile.test.js. */
          online: j.players && Number.isSafeInteger(j.players.online) ? j.players.online : null,
          max: j.players && Number.isSafeInteger(j.players.max) ? j.players.max : null,
          ping: Date.now() - t0,
          /* L'icone du serveur (64x64), telle qu'il l'envoie. Un PNG en base64
             et rien d'autre, borne : c'est un tiers qui la fournit. */
          favicon: iconeServeur(j.favicon),
        };

        /* Et rien entre le desarmement et la reponse.

           `sock.destroy()` se tenait au milieu. Il ne leve pas en pratique,
           mais le raisonnement ci-dessus ne tient que si RIEN ne peut lever
           une fois le filet retire : une exception la laisserait la promesse
           pendante pour toujours, minuteur deja annule. On resout d abord,
           on ferme ensuite. */
        clearTimeout(to);
        resolve(reponse);
        sock.destroy();
      } catch {
        /* Volontaire, et sans danger depuis que la reponse se construit avant
           le desarmement : le minuteur est encore arme, il repondra
           « Reponse illisible ». Voir le commentaire ci-dessus. */
      }
    });
    sock.on("error", () => { clearTimeout(to); resolve({ ok: false, error: "Injoignable" }); });
  });
}

ipcMain.handle("server-ping", (_e, address) => pingServeur(address));

/* ================================================================== */
/* IPC : divers                                                        */
/* ================================================================== */

const EXTERNAL_ALLOW = [
  "microsoft.com", "login.microsoftonline.com", "minecraft.net",
  "xbox.com", "aka.ms", "portal.azure.com", "adoptium.net",
  /* Le widget Support : serveur Discord officiel. */
  "discord.gg",
  /* La page de telechargement : le bandeau de mise a jour l'ouvre. */
  "oryven-client.com",
];

ipcMain.handle("open-external", (_e, url) => {
  try {
    if (typeof url !== "string") return { ok: false };
    const u = new URL(url);
    if (u.protocol !== "https:") return { ok: false, error: "Seul HTTPS est autorise." };
    const ok = EXTERNAL_ALLOW.some((d) => u.hostname === d || u.hostname.endsWith("." + d));
    if (!ok) return { ok: false, error: "Domaine non autorise : " + u.hostname };
    shell.openExternal(u.toString());
    return { ok: true };
  } catch { return { ok: false, error: "URL invalide" }; }
});

/* Le handler "bg-image" a ete retire : le rendu charge desormais l'image
   directement depuis le disque via CSS. L'encoder en base64 pour la faire
   traverser le pont gardait huit megaoctets de chaine en memoire pour rien. */
