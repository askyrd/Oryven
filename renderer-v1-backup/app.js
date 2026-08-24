/* EverGreen Client - logique de l'interface.
   Aucun acces direct a Node : tout passe par window.eg (voir preload.js). */

"use strict";

let cfg = {};
let account = null;
let versions = [];
let selected = null;
let currentTab = "news";
let running = false;

/* ------------------------------------------------------------------ */
/* Utilitaires                                                         */
/* ------------------------------------------------------------------ */

const $ = (id) => document.getElementById(id);

/** Cree un element en texte pur : jamais d'innerHTML avec du contenu distant. */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function go(id) {
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("on"));
  const t = $(id);
  if (t) t.classList.add("on");
  if (id === "security") loadAudit();
  if (id === "mods") renderMods();
}

/* ------------------------------------------------------------------ */
/* Catalogue de mods                                                   */
/* ------------------------------------------------------------------ */

const MOD_CATALOG = [
  { cat: "Navigation", note: "Se reperer dans le monde", items: [
    { id: "waypoints",   n: "Waypoints",     star: true, d: "Marquer base, farms, coffres" },
    { id: "coords",      n: "Coordinates",   d: "Coordonnees, biome et direction" },
    { id: "dirhud",      n: "Direction HUD", d: "Boussole en haut de l'ecran" },
    { id: "lightlevel",  n: "Light Level",   d: "Niveau de lumiere au sol" },
  ]},
  { cat: "PvP", note: "Compteurs et retours visuels", items: [
    { id: "combo",       n: "Combo Counter", star: true, d: "Coups consecutifs" },
    { id: "cps",         n: "CPS Counter",   d: "Clics par seconde" },
    { id: "reach",       n: "Reach Display", d: "Distance de tes coups" },
    { id: "keystrokes",  n: "Keystrokes",    d: "Touches WASD et clics" },
    { id: "crosshair",   n: "Crosshair",     d: "Viseur personnalise" },
    { id: "potionfx",    n: "Potion Effects",d: "Effets actifs" },
    { id: "armorstatus", n: "Armor Status",  d: "Durabilite de l'armure" },
    { id: "itemcounter", n: "Item Counter",  d: "Blocs, fleches, nourriture" },
  ]},
  { cat: "Affichage", note: "Informations a l'ecran", items: [
    { id: "fps",         n: "FPS",           d: "Images par seconde" },
    { id: "ping",        n: "Ping",          d: "Latence vers le serveur" },
    { id: "clock",       n: "Clock",         d: "Heure locale" },
    { id: "playtime",    n: "Playtime",      d: "Temps de session" },
    { id: "memory",      n: "Memory Usage",  d: "RAM utilisee" },
    { id: "scoreboard",  n: "Scoreboard",    d: "Tableau de scores" },
    { id: "bossbar",     n: "Boss Bar",      d: "Barre de boss" },
    { id: "tabeditor",   n: "Tab Editor",    d: "Liste des joueurs" },
    { id: "itemphysics", n: "Item Physics",  d: "Objets au sol en 3D" },
  ]},
  { cat: "Jouabilite", note: "Confort de jeu", items: [
    { id: "togglesprint",n: "Toggle Sprint", star: true, d: "Course permanente" },
    { id: "togglesneak", n: "Toggle Sneak",  d: "Accroupissement permanent" },
    { id: "freelook",    n: "Freelook",      star: true, d: "Regarder sans tourner" },
    { id: "zoom",        n: "Zoom",          star: true, d: "Zoom optique" },
    { id: "hitcolor",    n: "Hit Color",     d: "Couleur des degats" },
    { id: "hitdelay",    n: "Hit Delay",     d: "Delai entre les coups" },
    { id: "damagetint",  n: "Damage Tint",   d: "Teinte a l'impact" },
    { id: "motionblur",  n: "Motion Blur",   d: "Flou de mouvement" },
  ]},
  { cat: "Interface", note: "Inventaire et chat", items: [
    { id: "invhud",      n: "Inventory HUD", d: "Inventaire a l'ecran" },
    { id: "potionhud",   n: "Potion HUD",    d: "Potions a l'ecran" },
    { id: "tooltip",     n: "Item Tooltip",  d: "Infobulles enrichies" },
    { id: "chat",        n: "Chat",          d: "Chat ameliore" },
    { id: "nametag",     n: "Nametag",       d: "Etiquettes des joueurs" },
  ]},
  { cat: "Utilitaires", note: "Captures et enregistrement", items: [
    { id: "screenshot",  n: "Screenshot Uploader", d: "Envoi rapide des captures" },
    { id: "replay",      n: "Replay Mod",          d: "Enregistrement de parties" },
  ]},
];

const RECOMMENDED = ["waypoints","coords","fps","ping","clock","togglesprint","zoom","freelook","crosshair","armorstatus","keystrokes","cps"];

function modCount() {
  return Object.values(cfg.mods || {}).filter(Boolean).length;
}

function renderMods() {
  const body = $("modsBody");
  body.textContent = "";
  cfg.mods = cfg.mods || {};

  MOD_CATALOG.forEach((group) => {
    const sec = el("div", "mcat");
    const h = el("h4");
    h.appendChild(el("span", null, group.cat));
    h.appendChild(el("span", "ct", group.note));
    sec.appendChild(h);

    const grid = el("div", "mgrid");
    group.items.forEach((m) => {
      const on = !!cfg.mods[m.id];
      const row = el("div", "mrow" + (on ? " on" : ""));
      row.appendChild(el("div", "sw"));

      const mid = el("div", "mn");
      const title = el("div", "mt");
      title.appendChild(el("span", null, m.n));
      if (m.star) title.appendChild(el("em", null, "recommande"));
      mid.appendChild(title);
      mid.appendChild(el("div", "md", m.d));
      row.appendChild(mid);

      row.addEventListener("click", async () => {
        cfg.mods[m.id] = !cfg.mods[m.id];
        row.classList.toggle("on", cfg.mods[m.id]);
        $("modCount").textContent = modCount() + " actif" + (modCount() > 1 ? "s" : "");
        await eg.cfgSet({ mods: cfg.mods });
      });

      grid.appendChild(row);
    });

    sec.appendChild(grid);
    body.appendChild(sec);
  });

  $("modCount").textContent = modCount() + " actif" + (modCount() > 1 ? "s" : "");
}

$("modsAllOff").addEventListener("click", async () => {
  cfg.mods = {};
  await eg.cfgSet({ mods: cfg.mods });
  renderMods();
});

$("modsReset").addEventListener("click", async () => {
  cfg.mods = {};
  RECOMMENDED.forEach((k) => { cfg.mods[k] = true; });
  await eg.cfgSet({ mods: cfg.mods });
  renderMods();
});

$("modsScan").addEventListener("click", async () => {
  const r = await eg.modsScan();
  const info = $("modsScanInfo");
  if (!r.ok) { info.textContent = "Analyse impossible."; return; }
  if (!r.jars.length) { info.textContent = "Dossier mods vide."; return; }
  info.textContent = r.jars.length + " jar(s), " + r.unknown.length + " non reconnu(s)";
});

/* ------------------------------------------------------------------ */
/* Fenetre                                                             */
/* ------------------------------------------------------------------ */

$("min").addEventListener("click", () => eg.winMin());
$("max").addEventListener("click", () => eg.winMax());
$("cls").addEventListener("click", () => eg.winClose());
$("quit").addEventListener("click", () => eg.winClose());

document.querySelector(".titlebar").addEventListener("dblclick", (e) => {
  if (e.target.closest(".tb-actions")) return;
  eg.winMax();
});

eg.onWinState((st) => {
  const ic = $("maxIc");
  if (st.fullscreen) { ic.textContent = "\u25A3"; $("max").title = "Quitter le plein ecran"; }
  else if (st.maximized) { ic.textContent = "\u2750"; $("max").title = "Restaurer"; }
  else { ic.textContent = "\u2610"; $("max").title = "Agrandir"; }
});

document.querySelectorAll("[data-go]").forEach((e) => {
  e.addEventListener("click", () => go(e.dataset.go));
});

/* ------------------------------------------------------------------ */
/* Fond                                                               */
/* ------------------------------------------------------------------ */

async function applyBg() {
  const node = $("bgPhoto");
  // L'image est toujours affichée (pas de mode animé)
  const r = await eg.bgImage();
  if (r.ok) {
    node.style.backgroundImage = "url(" + r.data + ")";
    node.style.display = "block";
  } else {
    node.style.display = "none";
  }
}

/* ------------------------------------------------------------------ */
/* Compte                                                             */
/* ------------------------------------------------------------------ */

function renderAccount() {
  const on = !!account;
  const av = on ? (account.avatarUrl || account.skinUrl || "") : "";
  $("accName").textContent = on ? account.name : "Non connecte";
  $("accBtn").textContent = on ? "Se deconnecter" : "Se connecter";
  $("whoName").textContent = on ? account.name : "Non connecte";
  $("whoSt").textContent = on
    ? (account.mode === "msa" ? "Compte Microsoft" : "Mode hors-ligne")
    : "Hors ligne";
  $("av").style.backgroundImage = av ? "url(" + av + ")" : "";
  refreshPlay();
}

const ov = $("ov");
function openModal() {
  ov.classList.add("on");
  $("mBody").style.display = "none";
  $("mDone").style.display = "none";
  $("mTitle").textContent = "Connexion Microsoft";
  $("mSub").textContent = "Demande d'un code aupres de Microsoft...";
  setStatus("Contact des serveurs Microsoft...", "");
}
function closeModal() { ov.classList.remove("on"); }
function setStatus(text, cls) {
  const s = $("mStatus");
  s.className = "status" + (cls ? " " + cls : "");
  s.textContent = text;
}

let verifUri = "https://www.microsoft.com/link";

eg.onAuthCode((dc) => {
  verifUri = dc.verificationUri || verifUri;
  $("mCode").textContent = dc.userCode;
  $("mUrl").textContent = verifUri.replace(/^https?:\/\//, "");
  $("mSub").textContent = "Ouvre la page et saisis ce code pour autoriser EverGreen Client.";
  $("mBody").style.display = "block";
  setStatus("En attente de ta validation dans le navigateur...", "");
});

eg.onAuthTick((t) => {
  const m = Math.floor(t.left / 60), s = String(t.left % 60).padStart(2, "0");
  setStatus("En attente de validation... expire dans " + m + ":" + s, "");
});

$("mCopy").addEventListener("click", () => {
  navigator.clipboard.writeText($("mCode").textContent.trim());
  const b = $("mCopy");
  b.textContent = "Copie";
  setTimeout(() => { b.textContent = "Copier"; }, 1400);
});
$("mOpen").addEventListener("click", () => eg.openExternal(verifUri));
$("mCancel").addEventListener("click", () => { eg.authCancel(); closeModal(); });
$("mClose").addEventListener("click", closeModal);

$("accBtn").addEventListener("click", async () => {
  if (account) {
    await eg.authLogout();
    account = null;
    renderAccount();
    return;
  }

  if ((cfg.authMode || "offline") === "msa") {
    openModal();
    const r = await eg.authLogin();
    if (r.ok) {
      account = r.account;
      renderAccount();
      $("mBody").style.display = "none";
      $("mDone").style.display = "block";
      $("mTitle").textContent = "Connecte";
      $("mSub").textContent = "Bienvenue " + account.name + ".";
      setStatus("UUID : " + account.uuid, "ok");
    } else {
      $("mBody").style.display = "none";
      $("mDone").style.display = "block";
      $("mTitle").textContent = "Connexion impossible";
      $("mSub").textContent = "";
      setStatus(r.error || "Erreur inconnue.", "err");
    }
  } else {
    const r = await eg.authLogin();
    if (r.ok) { account = r.account; renderAccount(); }
  }
});

/* ------------------------------------------------------------------ */
/* Versions                                                            */
/* ------------------------------------------------------------------ */

const ERA = [
  { k:"1.8",  n:"Bountiful Update",  d:"02/09/2014", c:["#7a8f3c","#3f5a1e"], f:["Bannieres personnalisables","Pierres polies (granite, diorite, andesite)","Elder Guardian","Version historique du PvP competitif"] },
  { k:"1.9",  n:"Combat Update",     d:"29/02/2016", c:["#7b5ea8","#3d2c5c"], f:["Refonte du combat (barre d'attaque)","Boucliers","Elytres","Fleches a effets"] },
  { k:"1.10", n:"Frostburn Update",  d:"08/06/2016", c:["#5b8fb0","#274a63"], f:["Ours polaires","Blocs de magma et d'os","Husk et Stray","Fossiles"] },
  { k:"1.11", n:"Exploration Update",d:"14/11/2016", c:["#b08a4a","#5f4522"], f:["Manoirs des bois","Cartes au tresor","Lamas et totems d'immortalite","Shulker boxes"] },
  { k:"1.12", n:"World of Color",    d:"07/06/2017", c:["#c26a9c","#6a2f4e"], f:["Nouvelle palette de couleurs","Livre de recettes","Perroquets","Beton et terre cuite glacee"] },
  { k:"1.13", n:"Update Aquatic",    d:"18/07/2018", c:["#3d8fa8","#1b4a5c"], f:["Refonte des oceans","Noyes, dauphins, tortues","Coraux et varech","Trident"] },
  { k:"1.14", n:"Village & Pillage", d:"23/04/2019", c:["#8a9a4a","#455224"], f:["Refonte des villages","Pillards et raids","Metiers des villageois","Metier a tisser, table de cartographie"] },
  { k:"1.15", n:"Buzzy Bees",        d:"10/12/2019", c:["#d1a52e","#6d5313"], f:["Abeilles, ruches et nids","Miel et blocs de miel","Optimisations de performances"] },
  { k:"1.16", n:"Nether Update",     d:"23/06/2020", c:["#b4472e","#5c1f13"], f:["Refonte du Nether (5 biomes)","Netherite","Piglins, hoglins, striders","Bastions et debris antiques"] },
  { k:"1.17", n:"Caves & Cliffs I",  d:"08/06/2021", c:["#4f8fa8","#234a5c"], f:["Amethystes et geodes","Cuivre et oxydation","Axolotls, chevres, luciolles","Paratonnerre"] },
  { k:"1.18", n:"Caves & Cliffs II", d:"30/11/2021", c:["#5d7a4a","#2c3c22"], f:["Generation du monde revue","Hauteur etendue (-64 a 320)","Grottes luxuriantes et profondes","Nouveaux biomes de montagne"] },
  { k:"1.19", n:"The Wild Update",   d:"07/06/2022", c:["#3f7a5c","#1c3a2b"], f:["Deep Dark et cites antiques","Warden","Mangroves","Allays et grenouilles"] },
  { k:"1.20", n:"Trails & Tales",    d:"07/06/2023", c:["#a8763c","#54391a"], f:["Archeologie et pinceau","Cerisiers en fleurs","Chameaux et sniffers","Panneaux suspendus"] },
  { k:"1.21", n:"Tricky Trials",     d:"13/06/2024", c:["#5c6ea8","#2a3358"], f:["Trial chambers","Breeze et bogged","Masse (arme lourde)","Cuivre taille et tuff"] },
];
const eraOf = (v) => ERA.find((e) => e.k === v) || null;

const NEWS = [
  { d: "30/07/2026", t: "Lancement reel du jeu : telechargement officiel Mojang, verification SHA-1 de chaque fichier, detection automatique de Java." },
  { d: "30/07/2026", t: "Ecran Mods : 36 modules de confort et d'affichage, aucun mod de triche." },
  { d: "30/07/2026", t: "Durcissement de securite : isolation du contexte, politique de securite du contenu, jeton de session chiffre par le systeme." },
  { d: "29/07/2026", t: "Fenetre redimensionnable, plein ecran (F11) et memorisation de la taille." },
];

function majorOf(id) { const m = id.match(/^(\d+\.\d+)/); return m ? m[1] : id; }

function tileArt(c, key) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "art");
  svg.setAttribute("viewBox", "0 0 100 56");
  svg.setAttribute("preserveAspectRatio", "none");

  const defs = document.createElementNS(ns, "defs");
  const lg = document.createElementNS(ns, "linearGradient");
  const gid = "g_" + key.replace(/\W/g, "_");
  lg.setAttribute("id", gid);
  lg.setAttribute("x1", "0"); lg.setAttribute("y1", "0");
  lg.setAttribute("x2", "0"); lg.setAttribute("y2", "1");
  [[0, c[0]], [1, c[1]]].forEach(([o, col]) => {
    const st = document.createElementNS(ns, "stop");
    st.setAttribute("offset", String(o));
    st.setAttribute("stop-color", col);
    lg.appendChild(st);
  });
  defs.appendChild(lg);
  svg.appendChild(defs);

  const bg = document.createElementNS(ns, "rect");
  bg.setAttribute("width", "100"); bg.setAttribute("height", "56");
  bg.setAttribute("fill", "url(#" + gid + ")");
  svg.appendChild(bg);

  [["0,56 22,30 40,44 62,22 82,40 100,26 100,56", "rgba(0,0,0,.28)"],
   ["0,56 30,40 52,50 74,34 100,46 100,56", "rgba(0,0,0,.42)"]].forEach(([pts, fill]) => {
    const p = document.createElementNS(ns, "polygon");
    p.setAttribute("points", pts); p.setAttribute("fill", fill);
    svg.appendChild(p);
  });

  return svg;
}

function buildRail() {
  const rail = $("rail");
  rail.textContent = "";
  rail.appendChild(el("div", "rail-h", "Versions"));

  versions.forEach((v) => {
    const e = eraOf(v.major);
    const col = e ? e.c : ["#4a5a66", "#232c33"];
    const d = el("div", "vt" + (v.id === selected ? " sel" : ""));
    d.dataset.v = v.id;
    d.appendChild(tileArt(col, v.major));
    d.appendChild(el("span", "num", v.major));
    d.title = v.id + (e ? "  -  " + e.n : "");
    d.addEventListener("click", () => selectVersion(v.id));
    rail.appendChild(d);
  });
}

async function selectVersion(id) {
  selected = id;
  document.querySelectorAll(".vt").forEach((t) => t.classList.toggle("sel", t.dataset.v === id));
  $("selver").textContent = id;
  renderFeed(currentTab);
  refreshPlay();
  await eg.cfgSet({ lastVersion: id });
}

function refreshPlay() {
  $("playBtn").disabled = running || !(account && selected);
  $("playBtn").textContent = running ? "EN COURS" : "JOUER";
}

function renderFeed(tab) {
  currentTab = tab;
  const feed = $("feed");
  feed.textContent = "";

  if (tab === "news") {
    feed.appendChild(el("h3", "vhead", "Actualites EverGreen"));
    feed.appendChild(el("div", "vsub", "Nouveautes du launcher"));
    NEWS.forEach((n) => {
      const it = el("div", "item");
      it.appendChild(el("time", null, n.d));
      it.appendChild(el("p", null, n.t));
      feed.appendChild(it);
    });
    return;
  }

  const v = versions.find((x) => x.id === selected);
  if (!v) { feed.appendChild(el("p", "hint", "Selectionne une version dans le rail de gauche.")); return; }

  const e = eraOf(v.major);
  if (!e) {
    feed.appendChild(el("h3", "vhead", "Minecraft " + v.id));
    feed.appendChild(el("div", "vsub", "Version " + v.id));
    feed.appendChild(el("p", "hint", "Les notes de cette version ne sont pas encore integrees au launcher. Consulte le site officiel de Minecraft pour le detail des changements."));
    return;
  }

  feed.appendChild(el("h3", "vhead", e.n));
  feed.appendChild(el("div", "vsub", "Minecraft " + v.id + "  -  sortie le " + e.d));
  const ul = el("ul", "flist");
  e.f.forEach((x) => ul.appendChild(el("li", null, x)));
  feed.appendChild(ul);
}

document.querySelectorAll(".tab").forEach((t) => {
  t.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((x) => x.classList.remove("on"));
    t.classList.add("on");
    renderFeed(t.dataset.tab);
  });
});

async function loadVersions() {
  const r = await eg.versionsList();
  const list = r.versions && r.versions.length ? r.versions
    : ["1.21.1","1.20.6","1.19.4","1.18.2","1.17.1","1.16.5","1.15.2","1.14.4","1.13.2","1.12.2","1.11.2","1.10.2","1.9.4","1.8.9"];

  const seen = new Set();
  versions = [];
  list.forEach((id) => {
    const maj = majorOf(id);
    const minor = parseFloat(maj.split(".")[1] || "0");
    if (minor < 8 || seen.has(maj)) return;
    seen.add(maj);
    versions.push({ id, major: maj });
  });
  versions.sort((a, b) => parseFloat(b.major.split(".")[1]) - parseFloat(a.major.split(".")[1]));

  if (cfg.lastVersion && versions.some((v) => v.id === cfg.lastVersion)) selected = cfg.lastVersion;
  else selected = versions.length ? versions[0].id : null;

  buildRail();
  $("selver").textContent = selected || "--";
  renderFeed(currentTab);
  refreshPlay();
}

/* ------------------------------------------------------------------ */
/* Lancement                                                          */
/* ------------------------------------------------------------------ */

const logLines = [];
function pushLog(line) {
  logLines.push(line);
  if (logLines.length > 600) logLines.shift();
  const box = $("logBox");
  box.textContent = logLines.join("\n");
  box.scrollTop = box.scrollHeight;
}

eg.onGameProgress((p) => {
  $("fill").style.width = (p.pct || 0) + "%";
  $("plabel").textContent = p.label || "";
});

eg.onGameLog((l) => pushLog(l));

eg.onGameExit((e) => {
  running = false;
  refreshPlay();
  $("fill").style.width = "0%";
  $("plabel").textContent = "Minecraft s'est ferme (code " + e.code + ").";
  pushLog("[EverGreen] Processus termine, code " + e.code);
});

$("playBtn").addEventListener("click", async () => {
  if (!account || !selected || running) return;
  running = true;
  refreshPlay();
  $("fill").style.width = "0%";
  $("plabel").textContent = "Preparation...";
  pushLog("[EverGreen] Lancement de " + selected);

  const r = await eg.gameLaunch(selected);

  if (!r.ok) {
    running = false;
    refreshPlay();
    $("fill").style.width = "0%";
    $("plabel").textContent = r.error || "Lancement impossible.";
    pushLog("[EverGreen] Echec : " + (r.error || "erreur inconnue"));
    if (r.blocked) go("security");
    return;
  }

  $("plabel").textContent = "Minecraft demarre (Java " + r.java + ").";
  pushLog("[EverGreen] PID " + r.pid + ", Java " + r.java);
  if (r.rejectedJvm && r.rejectedJvm.length) {
    pushLog("[EverGreen] Arguments JVM refuses : " + r.rejectedJvm.join(" "));
  }
});

$("logClear").addEventListener("click", () => { logLines.length = 0; $("logBox").textContent = ""; });
$("gameKill").addEventListener("click", async () => {
  const r = await eg.gameKill();
  pushLog(r.ok ? "[EverGreen] Fermeture forcee du jeu." : "[EverGreen] Aucun processus a fermer.");
});

/* ------------------------------------------------------------------ */
/* Serveurs                                                            */
/* ------------------------------------------------------------------ */

function serverRow(addr, info) {
  const row = el("div", "srv");
  const left = el("div");
  left.appendChild(el("div", "n", info && info.ok && info.motd ? info.motd : addr));
  const sub = addr + (info && info.ok && info.online !== null ? "  -  " + info.online + "/" + info.max + " joueurs" : "");
  left.appendChild(el("div", "a", info ? (info.ok ? sub : "Injoignable") : "Connexion..."));
  row.appendChild(left);
  const p = el("div", "p" + (info && !info.ok ? " off" : ""), info ? (info.ok ? info.ping + " ms" : "hors ligne") : "...");
  row.appendChild(p);
  return row;
}

async function renderServers() {
  const list = $("srvList");
  list.textContent = "";
  const servers = cfg.servers || [];
  if (!servers.length) {
    list.appendChild(el("p", "hint", "Aucun serveur. Ajoute une adresse ci-dessus."));
    return;
  }
  servers.forEach(async (addr) => {
    const row = serverRow(addr, null);
    list.appendChild(row);
    const info = await eg.serverPing(addr);
    row.replaceWith(serverRow(addr, info));
  });
}

$("srvAdd").addEventListener("click", async () => {
  const inp = $("srvIn");
  const v = inp.value.trim();
  if (!v) return;
  cfg.servers = cfg.servers || [];
  if (!cfg.servers.includes(v)) cfg.servers.push(v);
  cfg = await eg.cfgSet({ servers: cfg.servers });
  inp.value = "";
  renderServers();
});
$("srvIn").addEventListener("keydown", (e) => { if (e.key === "Enter") $("srvAdd").click(); });

/* ------------------------------------------------------------------ */
/* Skins                                                              */
/* ------------------------------------------------------------------ */

$("openSkins").addEventListener("click", () => {
  eg.openExternal("https://www.minecraft.net/fr-fr/msaprofile/mygames/editskin");
});

/* ------------------------------------------------------------------ */
/* Audit de securite                                                   */
/* ------------------------------------------------------------------ */

async function loadAudit() {
  const r = await eg.securityAudit();
  const box = $("auditList");
  box.textContent = "";
  r.checks.forEach((c) => {
    const row = el("div", "arow " + (c.ok ? "pass" : "fail"));
    row.appendChild(el("div", "dot"));
    row.appendChild(el("div", "ak", c.k));
    row.appendChild(el("div", "av", c.v));
    box.appendChild(row);
  });
  $("blockUnknown").value = cfg.blockUnknownMods === false ? "no" : "yes";
  $("extraJvm").value = cfg.extraJvm || "";
}

$("secSave").addEventListener("click", async () => {
  cfg = await eg.cfgSet({
    blockUnknownMods: $("blockUnknown").value === "yes",
    extraJvm: $("extraJvm").value.trim(),
  });
  loadAudit();
});

/* ------------------------------------------------------------------ */
/* Options                                                            */
/* ------------------------------------------------------------------ */

$("winSize").addEventListener("change", () => eg.winSize($("winSize").value));

$("saveSet").addEventListener("click", async () => {
  cfg = await eg.cfgSet({
    ramMin: $("ramMin").value,
    ramMax: $("ramMax").value,

    winSize: $("winSize").value,
    clientId: $("clientId").value.trim(),
    authMode: $("authMode").value,
    javaPath: $("javaPath").value.trim(),
  });
  applyBg();
  go("hub");
});

/* ------------------------------------------------------------------ */
/* Demarrage                                                          */
/* ------------------------------------------------------------------ */

(async function init() {
  cfg = await eg.cfgGet();

  $("ramMin").value = cfg.ramMin;
  $("ramMax").value = cfg.ramMax;
  $("gameDir").value = cfg.gameDir;

  $("winSize").value = cfg.winSize;
  $("clientId").value = cfg.clientId;
  $("authMode").value = cfg.authMode;
  $("javaPath").value = cfg.javaPath || "";

  await applyBg();
  await loadVersions();
  renderServers();

  if (cfg.account) { account = cfg.account; renderAccount(); }
  else renderAccount();

  const r = await eg.authRestore();
  if (r.ok) { account = r.account; renderAccount(); }
})();
