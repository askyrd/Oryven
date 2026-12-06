/**
 * Pont securise entre le processus principal et l'interface.
 * L'interface n'a AUCUN acces direct a Node : uniquement les fonctions ci-dessous.
 */
const { contextBridge, ipcRenderer } = require("electron");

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
  cfgSet:        (patch) => ipcRenderer.invoke("cfg-set", patch),

  /* Authentification */
  authLogin:     (opts)  => ipcRenderer.invoke("auth-login", opts || {}),
  authRestore:   ()      => ipcRenderer.invoke("auth-restore"),
  authLogout:    ()      => ipcRenderer.invoke("auth-logout"),
  authCancel:    ()      => ipcRenderer.send("auth-cancel"),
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
  /* Le renderer NOMME un dossier (« captures », « mods », « jeu »), il n'en
     decrit jamais le chemin — voir le rappel cote main. */
  ouvrirDossier: (quoi)  => ipcRenderer.invoke("open-folder", quoi),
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

  /* Divers */
  openExternal:  (u)     => ipcRenderer.invoke("open-external", u),
  appInfo:       ()      => ipcRenderer.invoke("app-info"),
  versionCheck:  ()      => ipcRenderer.invoke("version-check"),

  /* Demarrage : les donnees sont la, la fenetre de chargement peut partir. */
  interfacePrete: ()     => ipcRenderer.send("interface-prete"),
});
