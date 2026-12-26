/**
 * Pont securise entre le processus principal et l'interface.
 * L'interface n'a AUCUN acces direct a Node : uniquement les fonctions ci-dessous.
 */
const { contextBridge, ipcRenderer: ipcBrut, webUtils } = require("electron");

/* Depot d'un fichier OptiFine sur la page Graphismes. Hors de la zone marquee, un fichier
   lache ne doit jamais faire naviguer la fenetre vers lui. */
let rappelDepotOptifine = null;
/* Seuls les FICHIERS sont concernes : glisser du texte dans un champ reste normal. */
const zoneDepot = (e) => (e.target && e.target.closest ? e.target.closest("[data-depot-optifine]") : null);
const porteFichiers = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files"));

/* Les tests chargent ce pont hors d'une page : sans document, rien a ecouter. */
if (typeof document !== "undefined") {
  document.addEventListener("dragover", (e) => {
    if (!porteFichiers(e)) return;
    e.preventDefault();
    const zone = zoneDepot(e);
    e.dataTransfer.dropEffect = zone ? "copy" : "none";
    if (zone) zone.classList.add("sur");
  });
  document.addEventListener("dragleave", (e) => {
    const zone = zoneDepot(e);
    if (zone) zone.classList.remove("sur");
  });
  document.addEventListener("drop", async (e) => {
    if (!porteFichiers(e)) return;
    e.preventDefault();
    const zone = zoneDepot(e);
    if (!zone) return;
    zone.classList.remove("sur");
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (!f || !rappelDepotOptifine) return;
    let chemin = "";
    try { chemin = webUtils.getPathForFile(f); } catch { chemin = ""; }
    let r;
    try { r = await ipcRenderer.invoke("optifine-depose", chemin); } catch { r = { ok: false, error: "Import impossible." }; }
    try { rappelDepotOptifine(r); } catch { /* l'interface a change de page */ }
  });
}

/* =========================================================================
   Cache des lectures
   =========================================================================

   Une page qui demande ses donnees en s'ouvrant s'affiche vide, puis se
   remplit une demi-seconde plus tard. Ici, les lectures lentes gardent leur
   derniere reponse et la rendent TOUT DE SUITE ; au-dela de leur duree de
   validite, la reponse ancienne est rendue et une neuve est demandee en
   arriere-plan. Si elle differe, `onDonnees` previent l'interface, qui
   repeint la page regardee.

   Une donnee n'est jamais servie apres avoir ete modifiee : un appel qui
   change quelque chose jette les lectures qu'il perime AVANT d'etre envoye
   et APRES sa reponse. Une reponse en erreur n'est jamais retenue.

   Chaque appel de l'interface rend sa propre copie (le pont clone) : une
   page qui trie la liste recue n'abime pas celle des autres.

   Le reste de ce fichier appelle `ipcRenderer` comme avant : c'est ici
   cette couche, pas l'objet brut. */
const VALIDITE_MS = {
  "java-status": 30000, "friends-list": 15000, "skin-profile": 60000,
  "shop-list": 20000, "shader-status": 20000, "fabric-status": 20000,
  "security-audit": 60000,
};

/* Ce que chaque appel qui modifie quelque chose perime. null = tout. */
const PERIME = {
  "friends-request": ["friends-list"], "friends-respond": ["friends-list"],
  "friends-remove": ["friends-list"],
  "skin-upload": ["skin-profile"], "skin-reset": ["skin-profile"], "cape-select": ["skin-profile"],
  "shop-buy": ["shop-list"], "cosmetic-equip": ["shop-list"], "cosmetic-unequip": ["shop-list"],
  "cosmetic-unequip-all": ["shop-list"], "promo-redeem": ["shop-list"],
  "bank-op": ["shop-list"],
  "invest-op": ["shop-list"],
  "shader-select": ["shader-status"], "shader-remove": ["shader-status"],
  "iris-install": ["shader-status"], "optifabric-install": ["shader-status"],
  "optifine-import": ["shader-status"], "optifine-depose": ["shader-status"],
  "fabric-install": ["fabric-status"],
  "cfg-set": ["java-status", "fabric-status", "security-audit", "shader-status"],
  "profil-set": ["java-status"],
  "profil-choisir": ["java-status", "fabric-status", "security-audit", "shader-status"],
  "profil-creer": ["java-status", "fabric-status", "security-audit"],
  "profil-supprimer": ["java-status", "fabric-status", "security-audit"],
  "mods-profil-appliquer": ["fabric-status", "security-audit"],
  "game-launch": ["java-status", "fabric-status", "security-audit"],
  "auth-login": null, "auth-logout": null,
  "comptes-ajouter": null, "comptes-retirer": null, "comptes-choisir": null,
};

const memoire = new Map();      // cle -> { texte, t }
const enVol = new Map();        // cle -> Promise
/* Generation de chaque canal, avancee par jeter(). Une lecture partie AVANT
   une modification et revenue APRES ne doit ni etre retenue, ni etre resservie
   a un appel fait apres la modification. */
const generations = new Map();  // canal -> nombre
let generationTout = 0;
const generationDe = (canal) => generationTout + ":" + (generations.get(canal) || 0);
const ecouteursDonnees = [];
let dernierSolde = null;

const cleDe = (canal, args) => canal + "|" + JSON.stringify(args);

function jeter(canaux) {
  const vise = (cle) => {
    const canal = cle.slice(0, cle.indexOf("|"));
    return !canaux || canaux.includes(canal);
  };
  for (const cle of [...memoire.keys()]) if (vise(cle)) memoire.delete(cle);
  for (const cle of [...enVol.keys()]) if (vise(cle)) enVol.delete(cle);
  if (!canaux) generationTout++;
  else for (const c of canaux) generations.set(c, (generations.get(c) || 0) + 1);
}

function prevenir(canal) {
  for (const f of ecouteursDonnees) { try { f({ canal }); } catch { /* un ecouteur qui leve ne tait pas les autres */ } }
}

function reponseRetenable(v) {
  return v !== undefined && v !== null && v.ok !== false && !v.error;
}

function relire(canal, args, cle) {
  if (enVol.has(cle)) return enVol.get(cle);
  const gen = generationDe(canal);
  const p = ipcBrut.invoke(canal, ...args).then((val) => {
    if (gen !== generationDe(canal)) return val;   // perimee en route : rendue, jamais retenue
    if (reponseRetenable(val)) {
      const texte = JSON.stringify(val);
      const avant = memoire.get(cle);
      memoire.set(cle, { texte, t: Date.now() });
      if (avant && avant.texte !== texte) prevenir(canal);
    } else {
      memoire.delete(cle);
    }
    return val;
  }).finally(() => { if (enVol.get(cle) === p) enVol.delete(cle); });
  enVol.set(cle, p);
  return p;
}

function lireEnCache(canal, args) {
  const cle = cleDe(canal, args);
  const e = memoire.get(cle);
  if (!e) return relire(canal, args, cle);
  if (Date.now() - e.t > VALIDITE_MS[canal]) relire(canal, args, cle).catch(() => {});
  return Promise.resolve(JSON.parse(e.texte));
}

/* Le solde ou le coffre changent ce qui est abordable : la boutique en cache
   est perimee, que le changement vienne du serveur ou d'un achat. */
ipcBrut.on("coins-changed", () => jeter(["shop-list"]));
ipcBrut.on("cosmetiques-resync", () => jeter(["shop-list"]));

const ipcRenderer = {
    invoke(canal, ...args) {
      if (VALIDITE_MS[canal]) return lireEnCache(canal, args);

      if (canal === "wallet-get") {
        return ipcBrut.invoke(canal, ...args).then((r) => {
          const solde = r && Number.isFinite(r.balance) ? r.balance : null;
          if (solde !== null) {
            if (dernierSolde !== null && solde !== dernierSolde) {
              jeter(["shop-list"]);
              prevenir("shop-list");
            }
            dernierSolde = solde;
          }
          return r;
        });
      }

      if (Object.prototype.hasOwnProperty.call(PERIME, canal)) {
        const deps = PERIME[canal];
        jeter(deps);
        return ipcBrut.invoke(canal, ...args).finally(() => jeter(deps));
      }
      return ipcBrut.invoke(canal, ...args);
    },
    send: (...a) => ipcBrut.send(...a),
    on: (...a) => ipcBrut.on(...a),
};

const on = (chan, cb) => {
  ipcRenderer.on(chan, (_e, data) => cb(data));
};

contextBridge.exposeInMainWorld("eg", {
  /* Fenetre */
  winMin:        ()      => ipcRenderer.send("win-min"),
  winMax:        ()      => ipcRenderer.send("win-max"),
  winClose:      ()      => ipcRenderer.send("win-close"),
  winSize:       (p)     => ipcRenderer.send("win-size", p),
  onWinState:    (cb)    => on("win-state", cb),

  /* Configuration */
  cfgGet:        ()      => ipcRenderer.invoke("cfg-get"),
  modCatalog:    ()      => ipcRenderer.invoke("mod-catalog"),
  modsVersions:  ()      => ipcRenderer.invoke("mods-versions"),

  /* Profils de mods : des jeux de reglages nommes, qu'on applique d'un clic. */
  modsProfils:       ()     => ipcRenderer.invoke("mods-profils"),
  modsProfilSave:    (nom)  => ipcRenderer.invoke("mods-profil-enregistrer", nom),
  modsProfilApply:   (nom)  => ipcRenderer.invoke("mods-profil-appliquer", nom),
  modsProfilDelete:  (nom)  => ipcRenderer.invoke("mods-profil-supprimer", nom),
  skinUrl:       (p)     => ipcRenderer.invoke("skin-url", p),
  skinAmi:       (u)     => ipcRenderer.invoke("skin-ami", u),
  cfgSet:        (patch) => ipcRenderer.invoke("cfg-set", patch),

  /* Authentification */
  authLogin:     (opts)  => ipcRenderer.invoke("auth-login", opts || {}),
  authRestore:   ()      => ipcRenderer.invoke("auth-restore"),
  authLogout:    ()      => ipcRenderer.invoke("auth-logout"),
  authCancel:    ()      => ipcRenderer.send("auth-cancel"),
  /* Une lecture en cache vient de changer de contenu : repeindre la page regardee. */
  onDonnees:     (cb)    => { ecouteursDonnees.push(cb); },

  /* Comptes Minecraft supplementaires : jamais de jeton ici, seulement des
     noms, des UUID et l'etat de la licence de chacun. */
  comptesListe:    ()     => ipcRenderer.invoke("comptes-liste"),
  comptesVerifier: (uuid) => ipcRenderer.invoke("comptes-verifier", uuid),
  comptesAjouter:  ()     => ipcRenderer.invoke("comptes-ajouter"),
  comptesRetirer:  (uuid) => ipcRenderer.invoke("comptes-retirer", uuid),
  comptesChoisir:  (uuid) => ipcRenderer.invoke("comptes-choisir", uuid),
  synchroCadeaux:  ()     => ipcRenderer.invoke("synchro-cadeaux"),
  onAuthCode:    (cb)    => on("auth-code", cb),
  onAuthTick:    (cb)    => on("auth-tick", cb),

  /* Versions */
  versionsList:  ()      => ipcRenderer.invoke("versions-list"),

  /* Jeu */
  gameLaunch:    (v)     => ipcRenderer.invoke("game-launch", v),
  gameKill:      ()      => ipcRenderer.invoke("game-kill"),
  onGameProgress:(cb)    => on("game-progress", cb),
  onGameLog:     (cb)    => on("game-log", cb),
  onGameExit:    (cb)    => on("game-exit", cb),
  onModsAnomalie:(cb)    => on("mods-anomalie", cb),
  /* Le coffre a change parce que le SERVEUR l'a dit — pas parce que le joueur
     a clique. Sans ce canal, l'interface continuait d'afficher une piece que
     l'administration venait de retirer. */
  onCosmetiquesResync:(cb) => on("cosmetiques-resync", cb),

  /* Serveurs */
  serverPing:    (a)     => ipcRenderer.invoke("server-ping", a),

  /* Java */
  javaStatus:    ()      => ipcRenderer.invoke("java-status"),

  /* Boutique et monnaie */
  walletGet:     ()      => ipcRenderer.invoke("wallet-get"),

  /* Banque : jamais en cache, l'argent se relit toujours au serveur. */
  bankState:     ()      => ipcRenderer.invoke("bank-state"),
  bankOp:        (op, d) => ipcRenderer.invoke("bank-op", op, d),
  onBankChanged: (cb)    => on("bank-changed", cb),

  /* Invest : jamais en cache non plus, prix et soldes se relisent au serveur. */
  investState:   ()      => ipcRenderer.invoke("invest-state"),
  investOp:      (op, d) => ipcRenderer.invoke("invest-op", op, d),

  /* DGFO : jamais en cache. Le relais verifie la permission a chaque appel. */
  dgfoOp:        (op, d) => ipcRenderer.invoke("dgfo-op", op, d),

  /* Combien de joueurs utilisent le launcher, la maintenant. */
  enLigne:       ()      => ipcRenderer.invoke("en-ligne"),

  /* Notifications : le journal se lit, se marque lu, se vide. Les nouvelles
     arrivent en plus par `onNotifNouvelle`, parce qu'une notification qui
     n'apparait qu'au prochain rafraichissement manuel n'en est pas une. */
  notifsEtat:    ()      => ipcRenderer.invoke("notifs-etat"),
  notifsLues:    ()      => ipcRenderer.invoke("notifs-lues"),
  notifsVider:   ()      => ipcRenderer.invoke("notifs-vider"),
  shopMeta:      ()      => ipcRenderer.invoke("shop-meta"),
  shopList:      (q)     => ipcRenderer.invoke("shop-list", q),
  shopIcons:     ()      => ipcRenderer.invoke("shop-icons"),
  petModel:      (id)    => ipcRenderer.invoke("pet-model", id),
  shopFrames:    (id)    => ipcRenderer.invoke("shop-frames", id),
  shopBuy:       (id)    => ipcRenderer.invoke("shop-buy", id),
  cosmeticEquip: (id)    => ipcRenderer.invoke("cosmetic-equip", id),
  cosmeticUnequip:(k)    => ipcRenderer.invoke("cosmetic-unequip", k),
  cosmeticUnequipAll:()  => ipcRenderer.invoke("cosmetic-unequip-all"),
  cosmeticEquipped:()    => ipcRenderer.invoke("cosmetic-equipped"),
  promoRedeem:   (code)  => ipcRenderer.invoke("promo-redeem", code),

  /* Fabric */
  fabricStatus:  (v)     => ipcRenderer.invoke("fabric-status", v),
  fabricInstall: (v)     => ipcRenderer.invoke("fabric-install", v),
  onFabricProgress: (fn) => ipcRenderer.on("fabric-progress", (_e, d) => fn(d)),

  /* Shaders */
  shaderStatus:  ()      => ipcRenderer.invoke("shader-status"),
  shaderSelect:  (n)     => ipcRenderer.invoke("shader-select", n),
  shaderRemove:  (n)     => ipcRenderer.invoke("shader-remove", n),
  shaderOpenFolder: ()   => ipcRenderer.invoke("shader-open-folder"),
  irisInstall:   ()      => ipcRenderer.invoke("iris-install"),
  optifabricInstall: ()  => ipcRenderer.invoke("optifabric-install"),
  optifineImport: ()     => ipcRenderer.invoke("optifine-import"),
  optifineSite:  ()      => ipcRenderer.invoke("optifine-site"),
  /* La zone « glisse OptiFine ici » : le chemin du fichier depose n'est lisible que
     d'ici (webUtils) ; l'interface recoit seulement le resultat du rangement. */
  surDepotOptifine: (fn) => { rappelDepotOptifine = typeof fn === "function" ? fn : null; },
  onIrisProgress: (fn)   => ipcRenderer.on("iris-progress", (_e, d) => fn(typeof d === "string" ? d : "")),
  /* Le renderer NOMME un dossier (« captures », « mods », « jeu »), il n'en
     decrit jamais le chemin — voir le rappel cote main. */
  /* La version du panneau voyage avec le nom : elle se perdait ici, et le
     dossier ouvert etait celui de la version CHOISIE, pas celle reglee. */
  ouvrirDossier: (quoi, version) => ipcRenderer.invoke("open-folder", quoi, version),
  choisirDossierJeu: ()  => ipcRenderer.invoke("pick-game-dir"),
  machineMemoire: ()     => ipcRenderer.invoke("machine-memoire"),
  onCoinsChanged:(fn)    => ipcRenderer.on("coins-changed", (_e, d) => fn(d)),

  /* Securite */
  securityAudit: ()      => ipcRenderer.invoke("security-audit"),

  /* Le jeu demande une page : le launcher s'y rend. */
  onAllerA:      (cb)    => on("aller-a", cb),

  /* Ce que le JEU a change, et que l'interface doit refleter.
   *
   * Les deux canaux existaient cote launcher — il les poussait a chaque
   * bascule de mod et a chaque serveur ajoute depuis la partie — mais aucun
   * pont ne les portait. L'interface ne pouvait donc pas les entendre, et
   * l'ecran Mods contredisait l'ecran en jeu jusqu'au prochain redemarrage.
   * L'intention etait ecrite noir sur blanc dans le commentaire du
   * launcher ; c'est le cablage qui manquait d'un cote. */
  onNotifNouvelle: (cb)  => on("notif-nouvelle", cb),
  onModsChanged:   (cb)  => on("mods-changed", cb),
  onServersChanged:(cb)  => on("servers-changed", cb),

  /* Packs, mondes, data packs et captures du dossier de CETTE version. */
  dossiersJeu:   (v)     => ipcRenderer.invoke("dossiers-jeu", v),

  /* Profils de jeu : un jeu de reglages par version */
  profilsList:   (v)     => ipcRenderer.invoke("profils-list", v),
  profilSet:     (p)     => ipcRenderer.invoke("profil-set", p),
  profilCreer:   (o)     => ipcRenderer.invoke("profil-creer", o),
  profilChoisir: (id)    => ipcRenderer.invoke("profil-choisir", id),
  profilRenommer:(o)     => ipcRenderer.invoke("profil-renommer", o),
  profilSupprimer:(id)   => ipcRenderer.invoke("profil-supprimer", id),

  /* Skin et cape du compte Minecraft */
  skinProfile:   ()      => ipcRenderer.invoke("skin-profile"),
  skinUpload:    (v)     => ipcRenderer.invoke("skin-upload", v),
  skinReset:     ()      => ipcRenderer.invoke("skin-reset"),
  capeSelect:    (id)    => ipcRenderer.invoke("cape-select", id),

  /* Amis */
  licenseStatus: ()      => ipcRenderer.invoke("license-status"),
  friendsList:   ()      => ipcRenderer.invoke("friends-list"),
  friendsRequest:(p)     => ipcRenderer.invoke("friends-request", p),
  friendsRespond:(o)     => ipcRenderer.invoke("friends-respond", o),
  friendsRemove: (id)    => ipcRenderer.invoke("friends-remove", id),
  /* Chat prive et groupes : op = send, thread, unread, groups, create,
     invite, respond, leave, manage (voir core/Social.js). */
  socialOp:      (op, d) => ipcRenderer.invoke("social-op", op, d),

  /* Divers */
  openExternal:  (u)     => ipcRenderer.invoke("open-external", u),
  liensSupport:  ()      => ipcRenderer.invoke("liens-support"),
  appInfo:       ()      => ipcRenderer.invoke("app-info"),
  versionCheck:  ()      => ipcRenderer.invoke("version-check"),

  /* Mise a jour du launcher (voir main.js, « Mise a jour du launcher »). */
  optionsMcLire:  (v)    => ipcRenderer.invoke("options-mc-lire", v),
  sourisLunar:    ()     => ipcRenderer.invoke("souris-lunar"),
  optionsMcPoser: (v, p) => ipcRenderer.invoke("options-mc-poser", v, p),
  majEtat:       ()      => ipcRenderer.invoke("maj-etat"),
  majInstaller:  ()      => ipcRenderer.invoke("maj-installer"),
  majAnnuler:    ()      => ipcRenderer.invoke("maj-annuler"),
  majRedemarrer: ()      => ipcRenderer.invoke("maj-redemarrer"),
  onMajEtat:     (cb)    => on("maj-etat", cb),
  onLicenceRevoquee: (cb) => on("licence-revoquee", cb),

  /* Demarrage : les donnees sont la, la fenetre de chargement peut partir. */
  interfacePrete: ()     => ipcRenderer.send("interface-prete"),
});
