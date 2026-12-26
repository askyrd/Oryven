/* ==========================================================================
   Oryven — interface.
   Aucun acces a Node : tout passe par le pont "eg" defini dans preload.js.
   Tout contenu venant du reseau est insere via textContent, jamais innerHTML.
   ========================================================================== */

"use strict";

const $ = (id) => document.getElementById(id);

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

let cfg = {};
let info = {};
let allVersions = [];
let picked = null;
/* `running` : un LANCEMENT est en route (installation, demarrage). Les
   parties deja ouvertes se comptent a part : on peut en ouvrir une autre. */
let running = false;
let partiesOuvertes = 0;
let verifUri = "https://microsoft.com/link";

/* =========================================================================
   Donnees en cache
   =========================================================================

   Avant : chaque page demandait ses donnees EN S'OUVRANT. Elle s'affichait
   vide, puis la reponse arrivait une demi-seconde plus tard et la page se
   remplissait — d'ou l'effet de chargement a chaque changement de page.

   Maintenant : le pont (preload.js) garde la derniere reponse de chaque
   lecture et la rend TOUT DE SUITE ; il ne retourne au processus principal
   que si elle est vieille, en arriere-plan. Les appels qui modifient quelque
   chose jettent les lectures concernees avant d'etre servis. Le demarrage
   remplit ce cache avant que la premiere page ne s'ouvre.

   Quand une lecture revient DIFFERENTE de la precedente, le pont previent
   ici, et la page regardee se repeint — seulement elle, seulement si elle a
   change. */
eg.onDonnees((d) => {
  const v = currentView();
  switch (d && d.canal) {
    case "java-status":    if (v === "options") renderJava(); break;
    case "friends-list":
      if (v === "friends") renderFriends(true);
      if (v === "home") renderHomeFriends();
      break;
    case "skin-profile":   if (v === "skins") renderSkins(); break;
    case "shader-status":  if (v === "shaders") renderShaders(); break;
    case "fabric-status":  if (v === "mods") renderFabric(); break;
    case "security-audit": if (v === "security") loadAudit(); break;
    case "shop-list":      if (v === "shop") renderShop(); break;
    default: break;
  }
});

/* Le dernier ping connu de chaque serveur : une ligne s'affiche avec ce
   qu'on sait deja au lieu d'attendre la reponse. */
const pingVu = new Map();

/* -------------------------------------------------------------------------
   Donnees de reference
   ------------------------------------------------------------------------- */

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

/* Les actualites : une DATE, une CATEGORIE, un TITRE, une phrase.
 *
 * Elles n'avaient qu'une date et un paragraphe, dans le desordre (un article
 * de juillet entre deux de novembre) : on ne pouvait ni les survoler ni
 * savoir laquelle etait la derniere. renderNews() les trie par date, la plus
 * recente en tete, et montre la premiere en entier, les autres en lignes. */
const NEWS = [
  { d: "06/12/2026", c: "Launcher", titre: "Oryven Client",
    t: "Nouveau nom, nouvelle interface : l'image du jeu en grand, tout ce qu'il faut pour partir sur une seule barre, les mods en tableau avec recherche et filtres. La monnaie s'appelle desormais Ory Coins." },
  { d: "04/11/2026", c: "Mise a jour", titre: "Deux versions : 1.8.9 et 1.21.11",
    t: "1.8.9 sous LegacyFabric, 1.21.11 sous Fabric. Chaque arbre de mods est compile separement, et un mod absent d'une version y est grise avec sa raison." },
  { d: "04/11/2026", c: "Mods", titre: "45 mods en 1.8.9, 46 en 1.21.11",
    t: "Cape, badge, menu-titre et chat ne sont plus grises : ils fonctionnent. Seul replay reste sans effet, faute d'enregistrement pour la relecture." },
  { d: "30/07/2026", c: "Lancement", titre: "Lancement reel du jeu",
    t: "Telechargement officiel Mojang, verification SHA-1 de chaque fichier, detection automatique de Java." },
  { d: "29/07/2026", c: "Fenetre", titre: "Fenetre redimensionnable",
    t: "Plein ecran par F11, taille memorisee entre les sessions." },
];

/* Catalogue des mods.
 *
 * Il etait ecrit ici, en dur. Il est desormais lu depuis
 * core/mod-catalog.json, pour une raison qui n'apparait qu'avec les
 * reglages en jeu : l'ecran Mods du MENU EN JEU a besoin des memes noms,
 * et il est ecrit en Java. Deux listes a tenir d'accord, dans deux
 * langages, sans que rien ne signale leur divergence — c'est exactement le
 * genre de doublon qui finit par afficher deux noms differents pour le
 * meme mod, ou par en oublier un des deux cotes.
 *
 * Une seule liste, donc, que le launcher lit et transmet au jeu par
 * config.json — le meme canal que les serveurs et le pseudo, pour la meme
 * raison (voir ModManager). */
let MOD_CATALOG = [];

/* Ce que porte la version choisie : mods presents, forces, sans effet.
 *
 * ------------------------------------------------------------------------
 * Il y avait ici DEUX listes ecrites en dur
 * ------------------------------------------------------------------------
 *
 * `ALWAYS_ON` et `UNAVAILABLE`, et toutes deux affirmaient la meme chose
 * pour toutes les versions. C'etait vrai tant qu'il n'y en avait qu'une.
 *
 * Depuis la 1.21.11, c'est faux de deux facons. Cinq cosmetiques y sont
 * FORCES — cape, effets, viseur, effet d'elimination, joueurs proches — et
 * la liste ne le savait pas : le joueur decochait une case qui ne faisait
 * rien. Et « hitdelay », grise partout, fonctionne pourtant en 1.21 ; c'est
 * la 1.8.9 qui n'a pas de delai d'attaque a montrer, la notion datant de la
 * 1.9.
 *
 * La table vient maintenant du coeur (core/ModsParVersion.js), qu'un test
 * confronte aux deux ModManager.java — ceux qui tournent vraiment dans le
 * jeu. Recopier ici ce qu'ils disent etait exactement la facon dont l'ecart
 * s'est installe sans bruit. */
let MODS_VERSIONS = {};

/** L'etat des mods pour la version selectionnee. */
function modsDeLaVersion() {
  const t = MODS_VERSIONS[picked];
  return t || { connue: false, mods: [], permanents: [], sansEffet: [], reglables: [] };
}

function estPermanent(id) {
  return modsDeLaVersion().permanents.includes(id);
}

function estSansEffet(id) {
  return modsDeLaVersion().sansEffet.includes(id);
}

function estAbsent(id) {
  const t = modsDeLaVersion();
  return t.connue && !t.mods.includes(id);
}

const RECOMMENDED = ["waypoints","coords","fps","ping","clock","togglesprint","zoom","freelook","crosshair","armorstatus","keystrokes","cps"];

const eraOf = (v) => ERA.find((e) => e.k === v) || null;
const majorOf = (id) => { const m = String(id).match(/^(\d+\.\d+)/); return m ? m[1] : String(id); };

/* -------------------------------------------------------------------------
   Navigation
   ------------------------------------------------------------------------- */

/* La page Securite (audit d'integrite) est reservee aux administrateurs : un
   joueur lambda ne voit pas l'onglet et ne peut pas l'atteindre. Le droit vit
   cote main (adminVerifie) ; ici on ne fait que refleter ce qu'il annonce. */
let estAdmin = false;
function majAccesAdmin(v) {
  estAdmin = !!v;
  /* Le choix du mode de connexion (hors-ligne) n existe que pour les admins. */
  const champMode = $("optMode") && $("optMode").closest(".field");
  if (champMode) champMode.hidden = !estAdmin;
  const btn = document.querySelector('.nav[data-go="security"]');
  if (btn) btn.hidden = !estAdmin;
  if (!estAdmin && currentView() === "security") go("home");
}

/* La section DGFO n'existe que pour qui a une permission, accordee depuis le
   panneau du site. Ceci n'est que l'affichage : le relais verifie la
   permission a chaque demande. */
let accesDgfo = false;
function majAccesDgfo(v) {
  accesDgfo = !!v;
  const btn = document.querySelector('.nav[data-go="dgfo"]');
  if (btn) btn.hidden = !accesDgfo;
  if (!accesDgfo && currentView() === "dgfo") go("home");
}

function go(id) {
  if (id === "dgfo" && !accesDgfo) id = "home";
  /* Acces direct interdit aux non-admins, meme par un data-go ou une vue
     restauree au demarrage. */
  if (id === "security" && !estAdmin) id = "home";
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("on", v.id === id));
  document.querySelectorAll(".nav").forEach((n) => n.classList.toggle("on", n.dataset.go === id));
  const v = $(id);
  if (v) v.scrollTop = 0;
  if (id === "security") loadAudit();
  if (id === "servers") renderServers();
  if (id === "options") { synchroniserRamOptions(); renderJava(); rafraichirComptes(); peindreGraphismes(); }
  if (id === "shop") { initShop().then(renderShop); ensureLockerViewer(); }
  if (id === "shaders") renderShaders();
  if (id === "mods") renderFabric();
  if (id === "friends") renderFriends();
  if (id === "bank") { bkFermerPanneau(); renderBank(); }
  if (id === "invest") renderInvest();
  if (id === "dgfo") renderDgfo();
  if (id === "skins") renderSkins();
  if (id === "home") renderHomeFriends();
  majVideoAccueil();
  /* Le journal n'est pas repeint tant qu'on ne le regarde pas. */
  if (id === "journal") peindreJournal();
}

/* Le fond anime de l accueil ne joue que si on le voit : sur l accueil,
   fenetre visible, et sans demande systeme de reduire les animations
   (Windows : « Effets d animation » coupes). Ailleurs il est en pause ;
   il ne coute alors rien. */
const mqMoinsDeMouvement = typeof window.matchMedia === "function"
  ? window.matchMedia("(prefers-reduced-motion: reduce)")
  : null;
function videoAccueilDoitJouer() {
  const accueil = $("home");
  return !!(accueil && accueil.classList.contains("on"))
    && !document.hidden
    && partiesOuvertes === 0     // mode leger : pas de video pendant qu'une partie tourne
    && !(mqMoinsDeMouvement && mqMoinsDeMouvement.matches);
}
function majVideoAccueil() {
  const v = $("homeVideo");
  if (!v) return;
  if (videoAccueilDoitJouer()) {
    /* play() rend une promesse qui echoue si la lecture est refusee ou
       interrompue : l affiche reste, rien d autre a faire. */
    const p = v.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } else if (!v.paused) {
    v.pause();
  }
}
document.addEventListener("visibilitychange", majVideoAccueil);
/* L attribut autoplay peut lancer la lecture APRES ce script : on la
   rattrape ici si elle n a pas lieu d etre. */
if ($("homeVideo")) $("homeVideo").addEventListener("play", () => {
  if (!videoAccueilDoitJouer()) $("homeVideo").pause();
});
if (mqMoinsDeMouvement && typeof mqMoinsDeMouvement.addEventListener === "function") {
  mqMoinsDeMouvement.addEventListener("change", majVideoAccueil);
}
majVideoAccueil();

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-go]");
  if (t) go(t.dataset.go);
});

/* --------------------------------------------------------------------
   Palette de navigation (Ctrl+K)
   --------------------------------------------------------------------

   Dix vues, et des reglages caches a l'interieur de trois d'entre elles. La
   barre laterale montre les vues ; elle ne dit rien de l'endroit ou se
   regle la memoire ou le plein ecran. Chercher le mot et y arriver d'une
   touche epargne d'avoir a se rappeler la page.

   Les vues ne sont PAS recopiees ici. Elles se lisent dans le balisage, ou
   chaque bouton .nav porte deja `data-go` et `data-label` : une vue ajoutee
   demain entre dans la recherche sans qu'on y pense, et une vue supprimee
   en sort. Recopier la liste aurait garanti qu'elle finisse fausse.

   Seules les DESTINATIONS PROFONDES sont ecrites — un reglage n'a pas de
   bouton de navigation d'ou le deduire. */

const PAL_PROFONDES = [
  { label: "Memoire allouee",      vue: "options", mots: "ram memoire gigaoctet go allocation java" },
  { label: "Plein ecran",          vue: "options", mots: "fullscreen plein ecran fenetre" },
  { label: "Resolution du jeu",    vue: "options", mots: "resolution largeur hauteur taille fenetre" },
  { label: "Dossier de jeu",       vue: "options", mots: "dossier repertoire gamedir minecraft chemin" },
  { label: "Environnement Java",   vue: "options", mots: "java jdk jre runtime chemin binaire" },
  { label: "Mode de connexion",    vue: "options", mots: "microsoft hors-ligne offline compte auth mode" },
  { label: "Profils de version",   vue: "versions", mots: "profil profils reglages version" },
  /* Seul chemin vers les codes depuis que le bouton a quitte la barre de
     la boutique. Une entree qui menerait seulement a la page laisserait le
     joueur devant un ecran sans rien a cliquer. */
  { label: "Reclamer un code",     vue: "shop",    mots: "code promo reclamer coins cadeau",
    action: () => openClaim() },
  { label: "Mes cosmetiques",      vue: "shop",    mots: "cosmetique cape ailes chapeau possede collection" },
  { label: "Demandes d'ami",       vue: "friends", mots: "demande ami invitation ajouter" },
  { label: "Changer de skin",      vue: "skins",   mots: "skin cape peau apparence televerser" },
  { label: "Audit de securite",    vue: "security", mots: "securite audit verification integrite" },
];

let palItems = [];      // ce que la recherche courante propose
let palIndex = 0;       // la ligne surlignee

/** Toutes les destinations : les vues, lues du balisage, plus les profondes. */
function palDestinations() {
  const vues = [...document.querySelectorAll(".nav[data-go]")]
    .filter((n) => !n.hidden)   // un onglet masque (Securite hors admin) n'est pas proposable
    .map((n) => ({
      label: n.dataset.label || n.dataset.go,
      vue: n.dataset.go,
      mots: (n.dataset.label || "") + " " + n.dataset.go,
      page: true,
    }));
  /* Les entrees profondes vers une vue reservee disparaissent avec elle. */
  const profondes = PAL_PROFONDES.filter((d) => !(d.vue === "security" && !estAdmin));
  return vues.concat(profondes);
}

/** Sans accents et en minuscules : « Memoire » doit repondre a « memoire ». */
function palPlat(s) {
  return String(s || "").toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function palChercher(q) {
  const t = palPlat(q).trim();
  const tout = palDestinations();
  if (!t) return tout.slice(0, 10);

  /* Un score plutot qu'un filtre : « ser » doit proposer Serveurs avant
     « Mes cosmetiques », qui ne contient le motif qu'au milieu d'un mot. */
  return tout
    .map((d) => {
      const lab = palPlat(d.label);
      const mots = palPlat(d.mots);
      let score = 0;
      if (lab === t) score = 100;
      else if (lab.startsWith(t)) score = 80;
      else if (lab.includes(t)) score = 60;
      else if (new RegExp("(^| )" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).test(mots)) score = 40;
      else if (mots.includes(t)) score = 20;
      return { d, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((x) => x.d);
}

function palPeindre() {
  const box = $("palList");
  box.textContent = "";

  if (!palItems.length) {
    box.appendChild(el("div", "pal-vide", "Aucun resultat"));
    return;
  }

  palItems.forEach((d, i) => {
    const ligne = el("div", "pal-item" + (i === palIndex ? " on" : ""));
    ligne.setAttribute("role", "option");
    ligne.setAttribute("aria-selected", String(i === palIndex));
    ligne.appendChild(el("span", "pal-lab", d.label));
    if (!d.page) ligne.appendChild(el("span", "pal-ou", "dans " + palNomVue(d.vue)));
    ligne.addEventListener("click", () => palOuvrir(i));
    box.appendChild(ligne);
  });

  /* La ligne surlignee doit rester visible quand on descend au clavier. */
  const on = box.querySelector(".pal-item.on");
  if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest" });
}

/* Le nom lisible d'une vue, pour le « dans ... » des destinations profondes.
   Deux sources, dans l'ordre : le libelle du bouton de navigation, puis le
   titre de la vue elle-meme. La seconde n'est pas un luxe — « Versions » n'a
   PAS de bouton dans la barre laterale (on y arrive par la tuile d'accueil),
   et sans elle la palette affichait « dans versions », en minuscules et sans
   accent. Aucune des deux n'est recopiee : les deux se lisent du balisage. */
function palNomVue(vue) {
  const n = document.querySelector('.nav[data-go="' + vue + '"]');
  if (n && n.dataset.label) return n.dataset.label;

  const titre = document.querySelector("#" + vue + " .head h1, #" + vue + " h1");
  if (titre && titre.textContent.trim()) return titre.textContent.trim();

  return vue;
}

function palOuvrir(i) {
  const d = palItems[i];
  if (!d) return;
  palFermer();
  go(d.vue);

  /* Certaines destinations ne sont pas une PAGE mais un geste : ouvrir la
     modale des codes promotionnels, par exemple. On s'y rend d'abord — la
     modale doit s'ouvrir par-dessus le bon ecran — puis on le declenche. */
  if (typeof d.action === "function") {
    try { d.action(); } catch { /* un geste fautif ne doit pas figer la palette */ }
  }
}

function palFermer() {
  $("palModal").hidden = true;
}

function palLancer() {
  $("palModal").hidden = false;
  const champ = $("palInput");
  champ.value = "";
  palItems = palChercher("");
  palIndex = 0;
  palPeindre();
  champ.focus();
}

$("palInput").addEventListener("input", () => {
  palItems = palChercher($("palInput").value);
  palIndex = 0;
  palPeindre();
});

$("palInput").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") {
    e.preventDefault();
    palIndex = palItems.length ? (palIndex + 1) % palItems.length : 0;
    palPeindre();
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    palIndex = palItems.length ? (palIndex - 1 + palItems.length) % palItems.length : 0;
    palPeindre();
  } else if (e.key === "Enter") {
    e.preventDefault();
    palOuvrir(palIndex);
  } else if (e.key === "Escape") {
    /* Arretee ici : sinon le document, la palette deja fermee, fermerait
       aussi la couche en dessous. */
    e.stopPropagation();
    palFermer();
  }
});

$("palModal").addEventListener("click", (e) => {
  if (e.target === $("palModal")) palFermer();
});

document.addEventListener("keydown", (e) => {
  /* Ctrl+K, la combinaison que tout le monde a deja dans les doigts.
     On ne la capte PAS quand une saisie est en cours ailleurs : l'ecrire
     dans un champ de recherche de mods doit rester possible. */
  const dansUnChamp = e.target
    && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA");
  if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
    e.preventDefault();
    if ($("palModal").hidden) palLancer(); else palFermer();
    return;
  }
  /* Echap : voir le gestionnaire unique, apres la boite de saisie. */
  /* La barre oblique ouvre aussi, comme dans beaucoup d'outils — mais
     jamais pendant qu'on tape ailleurs. */
  if (e.key === "/" && !dansUnChamp && $("palModal").hidden
      && $("askModal").hidden) {
    e.preventDefault();
    palLancer();
  }
});

$("palBtn").addEventListener("click", palLancer);

/* --------------------------------------------------------------------
   Joueurs en ligne
   --------------------------------------------------------------------

   Le relais compte ses cles de presence. Sa route porte deja un cache de
   deux minutes dimensionne sur le quota d'enumeration du plan gratuit, donc
   interroger plus souvent ne rendrait pas le chiffre plus frais : on suit le
   meme rythme plutot que de marteler pour rien.

   En panne, le compteur DISPARAIT au lieu d'afficher zero. « Personne en
   ligne » est une affirmation ; « je ne sais pas » n'en est pas une, et les
   confondre ferait croire le launcher desert a chaque hoquet du reseau. */

/* Releve toutes les vingt secondes par synchroniser() (voir plus bas), et
 * sur ce qui arrive deja : l'ouverture, le retour au premier plan, un
 * changement de vue. Le relais compte maintenant en direct, sans cache : le
 * garde de fraicheur de quinze secondes evite seulement de marteler. */
const EN_LIGNE_MS = 15 * 1000;
let enLigneVu = 0;

async function rafraichirEnLigne(force) {
  const maintenant = Date.now();
  if (!force && maintenant - enLigneVu < EN_LIGNE_MS) return;
  enLigneVu = maintenant;

  try {
    const r = await eg.enLigne();
    const boite = $("enLigne");
    if (!r || r.ok !== true) { boite.hidden = true; return; }

    $("enLigneN").textContent = r.enLigne.toLocaleString("fr-FR")
                              + (r.complet === false ? "+" : "");
    boite.hidden = false;
  } catch {
    $("enLigne").hidden = true;
  }
}

/* Gardee : le demarrage attend ce premier releve avant de montrer la
   fenetre (voir start()). */
const premierEnLigne = rafraichirEnLigne(true);
window.addEventListener("focus", () => rafraichirEnLigne(false));
document.addEventListener("click", (e) => {
  /* Un changement de vue est le moment ou le joueur regarde l'en-tete. */
  if (e.target.closest("[data-go]")) rafraichirEnLigne(false);
});


/* --------------------------------------------------------------------
   Synchronisation en arriere-plan
   --------------------------------------------------------------------

   Les Coins, les joueurs en ligne, les amis et les cadeaux changent sans
   que le joueur fasse quoi que ce soit : un administrateur modifie un solde,
   offre une piece, un ami se connecte. Le launcher n'en savait rien avant
   un redemarrage.

   Un releve toutes les vingt secondes, fenetre visible seulement, et au
   retour au premier plan. Rien ne recharge la page : chaque donnee se
   repeint en place, et seulement si elle a change. */
const SYNCHRO_MS = 20 * 1000;
let synchroEnCours = false;
let synchroTour = 0;

/** Les pages qui dependent du compte se remplissent d'avance, des que la session existe. */
function prechargerSession() {
  Promise.resolve(eg.friendsList()).catch(() => {});
  Promise.resolve(eg.skinProfile()).catch(() => {});
  initShop().then(() => eg.shopList(shopQuery())).catch(() => {});
  rafraichirComptes().catch(() => {});
}

async function synchroniser() {
  if (synchroEnCours || document.hidden) return;
  /* Mode leger : en partie, un releve sur trois (une minute) au lieu de toutes les vingt secondes ;
     le jeu a son propre releve (main.js) et le launcher surveille la licence lui-meme. */
  if (partiesOuvertes > 0 && synchroTour % 3 !== 0) { synchroTour++; return; }
  synchroEnCours = true;
  try {
    synchroTour++;
    const connecte = (cfg.authMode || "msa") === "msa" && cfg.account && cfg.account.name;
    const taches = [rafraichirEnLigne(true)];
    if (connecte) {
      taches.push(refreshWallet());
      taches.push(Promise.resolve(eg.friendsList()).catch(() => {}));
      taches.push(Promise.resolve(eg.synchroCadeaux()).catch(() => {}));
      /* Une licence retiree ou un bannissement pendant que le launcher est
         ouvert : on le voit dans la minute, pas au prochain lancement. */
      if (synchroTour % 3 === 0) taches.push(checkLicenceGate(true));
    }
    await Promise.allSettled(taches);
  } finally {
    synchroEnCours = false;
  }
}

/* Pas de minuteur sous jsdom : il retiendrait la boucle des tests, qui ne
   rendraient alors jamais la main. */
if (!/jsdom/i.test((typeof navigator !== "undefined" && navigator.userAgent) || "")) {
  setInterval(synchroniser, SYNCHRO_MS);
}
window.addEventListener("focus", () => { synchroniser(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) synchroniser(); });

/* Le jeu peut demander une page. Le processus principal a deja ramene la
   fenetre au premier plan ; il ne reste qu'a s'y rendre. */
if (eg.onAllerA) {
  eg.onAllerA((d) => {
    if (d && typeof d.vue === "string") go(d.vue);
  });
}

/* Ce que le JEU a change pendant qu'on jouait.
 *
 * Un mod bascule depuis l'ecran en jeu, un serveur ajoute depuis la liste :
 * le launcher l'applique et l'annonce. Personne n'ecoutait, si bien que
 * l'ecran Mods du launcher contredisait celui du jeu jusqu'au prochain
 * redemarrage — et on ne savait plus lequel disait vrai. C'est exactement ce
 * que le commentaire de `appliquerReglageMod` promettait d'eviter.
 *
 * On ne redessine que si la vue concernee est A L'ECRAN : repeindre un
 * ecran que personne ne regarde coute du travail pour rien, et `cfg` suffit
 * a ce qu'il soit juste quand on y reviendra. */
if (eg.onModsChanged) {
  eg.onModsChanged(async (d) => {
    /* Un PROFIL applique en jeu change toute la liste. Sans la relire, la
       bascule suivante renvoyait l'ancienne et effacait le profil. */
    if (d && typeof d.profil === "string") {
      const lu = await Promise.resolve(eg.cfgGet()).catch(() => null);
      if (!lu || typeof lu !== "object") return;
      if (lu.mods && typeof lu.mods === "object") cfg.mods = lu.mods;
      if (currentView() === "mods") renderMods();
      renderBoard();
      return;
    }
    if (!d || typeof d.id !== "string") return;
    if (!cfg.mods || typeof cfg.mods !== "object") cfg.mods = {};
    cfg.mods[d.id] = d.enabled === true;

    if (currentView() === "mods") renderMods();
    renderBoard();
  });
}

if (eg.onServersChanged) {
  eg.onServersChanged((d) => {
    if (!d || !Array.isArray(d.servers)) return;
    cfg.servers = d.servers;

    if (currentView() === "servers") renderServers();
  });
}

/* Commandes de fenetre */
$("wMin").addEventListener("click", () => eg.winMin());
$("wMax").addEventListener("click", () => eg.winMax());
$("wCls").addEventListener("click", () => eg.winClose());
eg.onWinState((s) => { $("wMaxIc").textContent = s && s.maximized ? "\u2750" : "\u25A1"; });

/* -------------------------------------------------------------------------
   Fond
   ------------------------------------------------------------------------- */

/**
 * Parallaxe au pointeur.
 *
 * L'image est desormais posee par le CSS et ne transite plus par le pont IPC.
 * Elle etait encodee en base64 et envoyee au rendu : un JPEG de six
 * megaoctets devenait une chaine de huit, conservee en memoire pendant toute
 * la session sans aucun benefice.
 *
 * Le deplacement est applique dans un requestAnimationFrame et non dans le
 * gestionnaire d'evenement : la souris emet bien plus d'evenements que
 * l'ecran n'affiche d'images, et ecrire le style a chaque evenement fait
 * travailler le moteur de rendu pour des images qui ne seront jamais vues.
 */
function startPointerParallax() {
  // matchMedia manque dans certains environnements embarques. Son absence ne
  // doit pas interrompre le demarrage de l'interface pour une animation
  // decorative : on considere alors qu'aucune preference n'est exprimee.
  const mq = typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;
  if (mq && mq.matches) return;

  const layer = $("bgChamp");
  if (!layer) return;

  const AMP = 14;
  let tx = 0, ty = 0, cx = 0, cy = 0, queued = false;

  const frame = () => {
    queued = false;
    /* Interpolation : le plan rattrape la cible au lieu de la suivre
       instantanement. Sans ce lissage, le fond saute avec la souris. */
    cx += (tx - cx) * 0.06;
    cy += (ty - cy) * 0.06;

    layer.style.setProperty("--px", (cx * AMP).toFixed(2) + "px");
    layer.style.setProperty("--py", (cy * AMP).toFixed(2) + "px");

    if (Math.abs(tx - cx) > 0.001 || Math.abs(ty - cy) > 0.001) {
      queued = true;
      requestAnimationFrame(frame);
    }
  };

  window.addEventListener("pointermove", (e) => {
    tx = (e.clientX / window.innerWidth  - 0.5) * -2;
    ty = (e.clientY / window.innerHeight - 0.5) * -2;
    if (!queued) { queued = true; requestAnimationFrame(frame); }
  }, { passive: true });
}

/* -------------------------------------------------------------------------
   Compte
   ------------------------------------------------------------------------- */

function renderAccount() {
  const a = cfg.account;
  const horsLigne = (cfg.authMode || "msa") !== "msa";
  if (a && a.name) {
    $("acctName").textContent = a.name;
    // En hors-ligne, la carte sert a changer de pseudo : on le dit, sinon
    // rien n'indique que c'est modifiable.
    $("acctState").textContent = a.mode === "msa"
      ? "Compte Microsoft"
      : "Hors-ligne — clic pour changer";
  } else {
    $("acctName").textContent = horsLigne ? "Pseudo non defini" : "Non connecte";
    $("acctState").textContent = horsLigne
      ? "Clic pour choisir ton pseudo"
      : "Connexion requise";
  }
  /* « Session · Askyrd », et non « Session de Askyrd » : le pseudo est
     arbitraire, et un « de » colle devant une voyelle donnait « de Askyrd »
     a l'ecran. Elider demanderait de deviner la premiere lettre — voyelle,
     h muet, chiffre — pour un gain nul ; le point mediane est deja la
     ponctuation de la maison (« Pret · 1.8.9 ») et ne se trompe jamais. */
  $("heroEyebrow").textContent = a && a.name
    ? "Session · " + (nomCompteJeu() || a.name) : "Aucune session";
  peindreTete();
}

/**
 * Pose la tete du skin dans la pastille du compte.
 *
 * Le carre etait vide — une bordure et rien dedans. La tete est pourtant
 * deja sur le disque de Mojang, a une adresse que le launcher connait.
 *
 * On la decoupe A MEME la planche de skin, en CSS, plutot que de passer par
 * un service de vignettes comme Crafatar. Deux raisons, dans cet ordre :
 * aucune requete de plus, et surtout aucun tiers a qui l'on annonce quel
 * joueur est connecte, a quelle heure, depuis quelle adresse. Le skin, lui,
 * on le telechargeait de toute facon pour l'apercu 3D.
 *
 * Le patron : sur une planche 64x64, la face avant de la tete occupe le
 * carre (8,8)-(16,16), et le CHAPEAU — la couche posee par-dessus — le carre
 * (40,8)-(48,16). Les deux sont empiles, le chapeau au-dessus : beaucoup de
 * skins ne dessinent leurs cheveux que la.
 */
const TETE_PX = 36;      // la pastille, en pixels — voir .acct-face

/* Une adresse placee dans un url() CSS, entre guillemets et echappee : une
   adresse venue du reseau ne doit pas pouvoir fermer la parenthese et
   ajouter ses propres declarations. Revue de securite du 06/12/2026. */
function urlCss(u) {
  return "url(\"" + String(u).replace(/[\\"]/g, "\\$&").replace(/[\n\r\f]/g, "") + "\")";
}

function peindreTete() {
  const face = $("acctFace");
  if (!face) return;

  const brut = cfg.account && cfg.account.skinUrl;
  if (!brut) {
    /* Hors ligne, ou pas encore connecte : le carre reste nu plutot que de
       montrer la tete de quelqu'un d'autre. */
    face.style.backgroundImage = "";
    face.style.backgroundSize = "";
    face.style.backgroundPosition = "";
    return;
  }

  /* https impose : la politique de securite de la page refuse le http pour
     ce domaine, et Mojang rend ses adresses en http. */
  const url = String(brut).replace(/^http:\/\//i, "https://");

  /* La planche fait 64 pixels de large ; on veut en montrer 8. La planche
     affichee mesure donc huit fois la pastille, et chaque region se place a
     un multiple de sa taille. */
  const k = TETE_PX;
  const planche = k * 8;

  face.style.backgroundImage = urlCss(url) + ", " + urlCss(url);
  face.style.backgroundSize = planche + "px " + planche + "px, "
                            + planche + "px " + planche + "px";
  /* Le chapeau d'abord : en CSS, la premiere image est celle du dessus. */
  face.style.backgroundPosition = (-5 * k) + "px " + (-1 * k) + "px, "
                                + (-1 * k) + "px " + (-1 * k) + "px";
}

/* -------------------------------------------------------------------------
   Barrage de licence

   Pose la question des la connexion plutot qu'au clic sur Jouer. Le blocage
   reel reste dans game-launch, cote processus principal : ce qui suit
   informe, il ne protege pas. Contourner ce barrage par les outils de
   developpement ne donne acces a rien — le lancement redemande la licence.
   ------------------------------------------------------------------------- */

const LIC_MESSAGES = {
  pending: (n) =>
    `Le compte ${n} n'a pas de licence Oryven. Ta tentative a ete `
    + `enregistree : un administrateur doit maintenant t'accorder une licence. `
    + `Transmets-lui les identifiants ci-dessous, puis reverifie.`,
  expired: (n) =>
    `La licence du compte ${n} a expire. Demande un renouvellement a un `
    + `administrateur, puis reverifie.`,
  /* « Refusee » et « en attente » rendaient le meme message, donc le meme
     conseil : patienter. Un joueur dont la demande a ete EXAMINEE puis
     rejetee attendait alors indefiniment quelque chose qui n'arrivera pas. */
  refused: (n, motif) =>
    `La demande de licence du compte ${n} a ete examinee et refusee.`
    + (motif ? ` Motif : ${motif}` : "")
    + ` Reverifier n'y changera rien : contacte un administrateur si tu veux `
    + `contester.`,
  banned: (n, motif) =>
    `Le compte ${n} est banni du launcher Oryven.`
    + (motif ? ` Motif : ${motif}` : "")
    + ` Si tu penses qu'il s'agit d'une erreur, contacte un administrateur.`,
  signed_out: () =>
    "Session Microsoft absente. Reconnecte-toi pour verifier ta licence.",
};

function closeLicGate() { $("licGate").classList.remove("on", "outage"); }

/**
 * Consulte la licence et affiche le barrage si besoin.
 *
 * Une panne du relais n'est PAS un refus : bloquer le launcher parce que
 * notre propre service ne repond pas serait la pire reaction possible. Le
 * message le dit, le liseré change de couleur, et l'ecran reste refermable.
 */
async function checkLicenceGate(arriere) {
  let r;
  try {
    r = await eg.licenseStatus();
  } catch (e) {
    return;   // IPC indisponible : on ne bloque pas sur notre propre panne
  }

  /* Le droit admin suit chaque verification : accorde quand le relais
     confirme une licence `admin`, retire des qu'il ne la confirme plus. */
  majAccesAdmin(!!(r && r.admin));

  if (!r || r.applicable === false || r.licensed) { closeLicGate(); return; }

  /* Le releve periodique ne rouvre pas le calque pour une PANNE du relais :
     le joueur a pu choisir « Continuer », et le lui reimposer chaque minute
     le bloquerait pour notre propre faute. Un refus ou un bannissement, si. */
  if (arriere && r.ok === false && r.status !== "signed_out") return;

  const gate = $("licGate");
  const nom = (cfg.account && cfg.account.name) || "ce compte";

  if (r.ok === false && r.status !== "signed_out") {
    // Relais injoignable : on informe sans condamner.
    gate.classList.add("outage");
    $("licGateTitle").textContent = "Verification impossible";
    $("licGateMsg").textContent =
      (r.error || "Le service de licence ne repond pas.")
      + " Tu peux reessayer, ou continuer et jouer hors-ligne en attendant.";
    $("licGateId").hidden = true;
    /* La sortie que le message promettait sans la fournir : l'ecran est un
       calque plein ecran a deux boutons, Quitter et Reverifier. Un joueur
       pris dans une panne de NOTRE service n'avait donc aucun moyen
       d'atteindre le reste du launcher — ni de choisir le hors-ligne qu'on
       lui conseillait. */
    $("licGateContinuer").hidden = false;
  } else {
    gate.classList.remove("outage");
    /* Sur un refus de licence, aucune sortie : c'est le contournement en un
       clic que ce bouton avait justement coute la premiere fois. */
    $("licGateContinuer").hidden = true;
    const TITRES = {
      expired: "Licence expiree",
      refused: "Licence refusee",
      banned: "Compte banni",
      signed_out: "Session absente",
    };
    $("licGateTitle").textContent = TITRES[r.status] || "Aucune licence Oryven";
    /* Changer de compte reste toujours possible : c'est la seule issue
       quand la session a disparu, et la bonne quand ce compte-ci n'a pas
       de licence. La licence du compte suivant sera verifiee pareil. */
    $("licGateDeconnexion").hidden = !(cfg.account && cfg.account.name);
    $("licGateConnexion").textContent = r.status === "signed_out"
      ? "Se connecter avec Microsoft" : "Changer de compte";

    const msg = LIC_MESSAGES[r.status] || LIC_MESSAGES.pending;
    $("licGateMsg").textContent = msg(nom, r.motif);

    // Les identifiants a transmettre. Sans eux, « contacte un
    // administrateur » ne dit pas quoi lui donner.
    const uuid = cfg.account && cfg.account.uuid;
    $("licGateId").hidden = !uuid;
    if (uuid) {
      $("licGatePseudo").textContent = nom;
      $("licGateUuid").textContent = uuid;
    }
  }

  gate.classList.add("on");
}

$("licGateRetry").addEventListener("click", async () => {
  const b = $("licGateRetry");
  b.disabled = true;
  b.textContent = "Verification...";
  await checkLicenceGate();
  b.disabled = false;
  b.textContent = "Reverifier";
});

/* Il n'y a volontairement pas de sortie vers le hors-ligne : celui-ci est
   reserve aux comptes administrateurs (voir game-launch), et un bouton
   proposant de le rejoindre ici ne ferait qu'annoncer un contournement qui
   n'existe plus. Reste donc quitter, ou reverifier apres avoir obtenu une
   licence. */
$("licGateQuit").addEventListener("click", () => eg.winClose());

$("licGateDeconnexion").addEventListener("click", async () => {
  const b = $("licGateDeconnexion");
  b.disabled = true;
  try {
    await deconnecter({ silencieux: false });
  } catch (e) {
    notify("Deconnexion impossible", String(e && e.message ? e.message : e), "bad");
  }
  b.disabled = false;
  await checkLicenceGate();
});

/* La feuille de connexion s'ouvre SOUS le calque : on referme celui-ci
   d'abord. connexionMicrosoft() reverifie la licence une fois connecte ;
   une connexion abandonnee laisse le releve periodique rouvrir le calque. */
$("licGateConnexion").addEventListener("click", () => {
  closeLicGate();
  connexionMicrosoft();
});

/* Fermer le calque, rien de plus. Aucun droit n'est accorde ici : le
   hors-ligne reste soumis au controle de game-launch. */
$("licGateContinuer").addEventListener("click", () => {
  closeLicGate();
  pushLog("Verification de licence reportee. Les fonctions en ligne — amis, "
    + "portefeuille serveur, presence — resteront muettes tant qu'elle n'a "
    + "pas abouti.", "sys");
});

const ov = $("ov");
function openSheet() {
  ov.classList.add("on");
  $("mBody").hidden = true;
  $("mDone").hidden = true;
  $("mOffline").hidden = true;
  $("mSub").textContent = "Preparation de la connexion...";
  setSheetStatus("", "");
}

/**
 * Feuille de choix du pseudo hors-ligne.
 *
 * Le pseudo determine l'UUID hors-ligne : deux joueurs avec le meme pseudo
 * sont le meme joueur pour un serveur en mode offline. C'est ce qui permet
 * de retrouver son inventaire d'une session a l'autre sur une survie.
 */
function openPseudoSheet() {
  ov.classList.add("on");
  $("mBody").hidden = true;
  $("mDone").hidden = true;
  $("mOffline").hidden = false;
  $("mEyebrow").textContent = "Compte";
  $("mTitle").textContent = "Choisis ton pseudo";
  $("mSub").textContent =
    "Mode hors-ligne : ce pseudo sera le tien en jeu et sur les serveurs.";
  setSheetStatus("", "");

  const champ = $("mPseudo");
  champ.value = (cfg.account && cfg.account.name) || "";
  setTimeout(() => champ.focus(), 30);
}

/** Valide la saisie et enregistre le pseudo. Retourne true si accepte. */
async function validerPseudo() {
  const nom = $("mPseudo").value.trim();
  const r = await eg.authLogin({ name: nom });

  if (!r || !r.ok) {
    setSheetStatus((r && r.error) || "Pseudo refuse.", "bad");
    $("mPseudo").focus();
    return false;
  }

  cfg = await eg.cfgGet();
  renderAccount();
  refreshLaunch();
  renderBoard();

  $("mOffline").hidden = true;
  $("mDone").hidden = false;
  $("mTitle").textContent = "Pseudo enregistre";
  $("mSub").textContent = "Tu joueras sous le pseudo " + cfg.account.name + ".";
  setSheetStatus("Pret a jouer.", "good");
  pushLog("Pseudo hors-ligne : " + cfg.account.name, "sys");
  return true;
}
function closeSheet() { ov.classList.remove("on"); }

function setSheetStatus(text, cls) {
  const n = $("mStatus");
  n.textContent = text;
  n.className = "sheet-status" + (cls ? " " + cls : "");
}

eg.onAuthCode((dc) => {
  verifUri = dc.verificationUri || verifUri;
  $("mCode").textContent = dc.userCode;
  $("mUrl").textContent = verifUri.replace(/^https?:\/\//, "");
  $("mSub").textContent = "Ouvre la page et saisis ce code pour autoriser Oryven.";
  $("mBody").hidden = false;
  setSheetStatus("En attente de ta validation dans le navigateur...", "");
});

eg.onAuthTick((t) => {
  const m = Math.floor(t.left / 60);
  const s = String(t.left % 60).padStart(2, "0");
  setSheetStatus("En attente de validation. Le code expire dans " + m + ":" + s, "");
});

$("mCopy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("mCode").textContent);
    $("mCopy").textContent = "Copie";
    setTimeout(() => { $("mCopy").textContent = "Copier"; }, 1400);
  } catch {
    setSheetStatus("Copie impossible. Note le code a la main.", "warn");
  }
});

$("mOpen").addEventListener("click", () => eg.openExternal(verifUri));
/* Vrai pendant l'ajout d'un compte Minecraft : fermer la feuille l'annule,
   sinon l'attente Microsoft continuait un quart d'heure et bloquait le
   bouton « Ajouter » (« un ajout est deja en cours »). */
let ajoutCompteActif = false;
function fermerFeuille() {
  if (ajoutCompteActif) eg.authCancel();
  closeSheet();
}
$("mCancel").addEventListener("click", () => { eg.authCancel(); closeSheet(); });
$("mClose").addEventListener("click", fermerFeuille);
ov.addEventListener("click", (e) => { if (e.target === ov) fermerFeuille(); });

$("mPseudoOk").addEventListener("click", () => { validerPseudo(); });
$("mPseudo").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); validerPseudo(); }
});

/* =========================================================================
   Menu du compte
   =========================================================================

   Le clic sur la pastille DECONNECTAIT, sans rien demander et sans retour
   possible : un geste irreversible au premier clic, a deux pixels du bouton
   « agrandir la fenetre ». Il ouvre desormais un menu, ou la deconnexion est
   une ligne parmi d'autres, tout en bas et separee du reste.

   Le mode hors-ligne garde son comportement propre : la pastille y sert a
   choisir un pseudo, et il n'y a ni statut, ni compte a quitter. */

let menuOuvert = false;

function fermerMenuCompte() {
  if (!menuOuvert) return;
  menuOuvert = false;
  $("acctMenu").hidden = true;
  $("acct").setAttribute("aria-expanded", "false");
}

function ouvrirMenuCompte() {
  if (menuOuvert) return;
  majMenuCompte();
  menuOuvert = true;
  $("acctMenu").hidden = false;
  $("acct").setAttribute("aria-expanded", "true");
}

/** Accorde le menu a l'etat reel du compte. */
function majMenuCompte() {
  const connecte = (cfg.authMode || "msa") === "msa"
                && !!(cfg.account && cfg.account.name);

  const invisible = cfg.statutPresence === "invisible";
  $("amDot").classList.toggle("invisible", invisible);
  $("amStatutVal").textContent = invisible ? "Invisible" : "En ligne";

  /* Ce qui n'a pas de sens hors ligne est GRISE, pas cache : une entree qui
     disparait laisse croire a un bogue, une entree grisee se comprend. */
  for (const id of ["amStatut", "amCompte", "amOut"]) {
    $(id).disabled = !connecte;
  }
}

$("acct").addEventListener("click", (e) => {
  e.stopPropagation();

  /* Hors-ligne : la pastille sert a choisir OU changer le pseudo. Il n'y a
     ni session a fermer, ni statut a publier — un menu n'aurait qu'une
     entree utile. */
  if ((cfg.authMode || "msa") !== "msa") {
    fermerMenuCompte();
    openPseudoSheet();
    return;
  }

  /* Pas encore connecte : le clic lance la connexion, comme avant. */
  if (!(cfg.account && cfg.account.name)) {
    fermerMenuCompte();
    connexionMicrosoft();
    return;
  }

  menuOuvert ? fermerMenuCompte() : ouvrirMenuCompte();
});

/* Un clic ailleurs, ou Echap, referme. Sans cela le menu reste ouvert
   derriere la vue qu'on vient d'atteindre par son propre bouton. */
document.addEventListener("click", (e) => {
  if (menuOuvert && !e.target.closest(".acct-wrap")) fermerMenuCompte();
});
/* Echap : voir le gestionnaire unique, apres la boite de saisie. */

/* --- Les entrees --- */

$("amStatut").addEventListener("click", async () => {
  /* Deux etats seulement, et le second fait vraiment quelque chose :
     « invisible » n'annonce AUCUNE presence. Ne pas afficher le badge chez
     soi n'aurait rien cache — la presence est publiee sur un service que
     d'autres launchers interrogent. */
  const invisible = cfg.statutPresence === "invisible";
  cfg = await eg.cfgSet({ statutPresence: invisible ? "en_ligne" : "invisible" });
  majMenuCompte();
  notify(invisible ? "Statut : en ligne" : "Statut : invisible",
         invisible
           ? "Ton badge Oryven sera visible des autres joueurs."
           : "Plus aucune presence n'est publiee. Prend effet au prochain lancement.");
});

$("amCompte").addEventListener("click", () => {
  /* Changer de compte Minecraft ne deconnecte plus le launcher : on ouvre le
     gestionnaire de comptes, dans les Options. */
  fermerMenuCompte();
  go("options");
  const zone = $("optComptes");
  if (zone && typeof zone.scrollIntoView === "function") zone.scrollIntoView({ block: "start" });
});

$("amSkin").addEventListener("click", () => {
  fermerMenuCompte();
  go("shop");
});

$("amShots").addEventListener("click", async () => {
  fermerMenuCompte();
  const r = await eg.ouvrirDossier("captures");
  if (!r || !r.ok) {
    notify("Dossier introuvable",
           (r && r.error) || "Le dossier des captures n'existe pas encore.", "bad");
  }
});

$("amParams").addEventListener("click", () => {
  fermerMenuCompte();
  go("options");
});

$("amOut").addEventListener("click", async () => {
  fermerMenuCompte();
  await deconnecter({ silencieux: false });
});

/**
 * Ouvre la feuille de connexion et mene la connexion Microsoft.
 *
 * Ce corps vivait DANS le gestionnaire de clic de la pastille, ou il
 * cohabitait avec le choix du pseudo hors-ligne et avec la deconnexion — le
 * meme clic faisait donc trois choses selon l'etat. Le menu appelle
 * maintenant la bonne, et « changer de compte » peut l'enchainer apres une
 * deconnexion sans dupliquer quoi que ce soit.
 */
async function connexionMicrosoft() {
  openSheet();
  try {
    const r = await eg.authLogin();
    if (r.ok) {
      cfg = await eg.cfgGet();
      renderAccount();
      refreshLaunch();
      renderBoard();
      $("mBody").hidden = true;
      $("mDone").hidden = false;
      $("mTitle").textContent = "Compte connecte";
      $("mSub").textContent = "Connecte en tant que " + cfg.account.name + ".";
      setSheetStatus("Session active.", "good");
      // La licence se verifie ici, juste apres la connexion : c'est le
      // moment ou le joueur regarde l'ecran et ou la reponse a du sens.
      checkLicenceGate();
      prechargerFinance();
      syncLockerSkin();
      /* Le portefeuille change de source avec le compte : hors ligne c'est
         le solde local, connecte c'est celui du serveur. Le launcher
         l'annonce de son cote ; on le relit aussi ici pour la collection et
         le compteur de codes, que l'annonce ne porte pas. */
      refreshWallet();
      /* Les amis de l'accueil dependent du compte : sans ce repeint, ils
         gardaient « Liste indisponible » jusqu'a la visite suivante. */
      renderHomeFriends();
      prechargerSession();
    } else {
      setSheetStatus(r.error || "Connexion impossible.", "bad");
    }
  } catch (err) {
    setSheetStatus(String(err && err.message ? err.message : err), "bad");
  }
}

/**
 * Ferme la session Microsoft.
 *
 * @param {object} opts  silencieux : ne pas annoncer la deconnexion — le cas
 *                       de « changer de compte », ou la notification serait
 *                       suivie d'une fenetre de connexion, ce qui se lit
 *                       comme un echec.
 */
/* Lit la banque et le marche en arriere-plan des que le compte est connu :
   quand le joueur ouvre ces pages, leur contenu est deja la. Rien n'est peint
   ici ; en cas d'echec on ne garde rien et la page se chargera a l'ouverture. */
function prechargerFinance() {
  if (!(cfg && cfg.account && cfg.account.mode === "msa")) return;
  eg.bankState().then((r) => { if (r && r.ok === true && !bankEtat) bankEtat = r; }).catch(() => {});
  eg.investState().then((r) => { if (r && r.ok === true && !invEtat) invEtat = r; }).catch(() => {});
}

async function deconnecter({ silencieux }) {
  /* Le solde et les positions d'un compte ne doivent jamais s'afficher sous
     un autre : on oublie les deux, la page suivante repartira de zero. */
  bankEtat = null;
  invEtat = null;
  const sortie = await eg.authLogout();

  /* La deconnexion aboutit meme si le fichier de session resiste. Le taire
     laisserait croire que tout a ete efface. */
  if (sortie && sortie.avertissement) {
    notify("Deconnecte, avec une reserve", sortie.avertissement, "bad");
    pushLog(sortie.avertissement, "bad");
  } else if (!silencieux) {
    notify("Deconnecte", "Ta session Microsoft a ete fermee.");
  }

  cfg = await eg.cfgGet();
  renderAccount();
  refreshLaunch();
  renderBoard();
  /* Sinon l'accueil montre encore les amis du compte qu'on vient de fermer. */
  renderHomeFriends();
}

/* -------------------------------------------------------------------------
   Actualites
   ------------------------------------------------------------------------- */

/* "jj/mm/aaaa" -> nombre comparable aaaammjj. */
function cleDate(d) {
  const m = String(d).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? Number(m[3] + m[2] + m[1]) : 0;
}

function renderNews() {
  const box = $("news");
  box.textContent = "";
  const triees = NEWS.slice().sort((a, b) => cleDate(b.d) - cleDate(a.d));
  triees.forEach((n, i) => {
    /* La premiere est l'article : titre en grand, phrase entiere. Les
       suivantes sont des lignes — titre puis debut de phrase — qu'on
       parcourt d'un coup d'oeil. */
    const row = el("div", "news-item" + (i === 0 ? " une" : ""));
    const quand = el("div", "news-date");
    if (i === 0) quand.appendChild(el("span", "news-cat", n.c));
    quand.appendChild(el("span", null, n.d));
    row.appendChild(quand);
    const corps = el("div", "news-body");
    corps.appendChild(el(i === 0 ? "h3" : "h4", "news-title", n.titre));
    corps.appendChild(el("p", "news-text", n.t));
    row.appendChild(corps);
    box.appendChild(row);
  });
}

/* -------------------------------------------------------------------------
   Amis, sur l'accueil : qui est la, sans ouvrir l'onglet.
   La meme source que l'onglet Amis (eg.friendsList), en lecture seule ;
   les demandes et les actions restent dans l'onglet.
   ------------------------------------------------------------------------- */

let homeAmisEssais = 0;
let homeAmisRelance = null;

async function renderHomeFriends() {
  const box = $("homeAmis");
  const compte = $("homeAmisN");
  if (!box) return;
  /* Appelee a l'ouverture de l'accueil ET apres connexion/deconnexion : la
     reponse la plus ancienne ne doit pas ecraser la plus recente. */
  const encoreMoi = nouvelleDemande("homeAmis");
  let res = null;
  try { res = await eg.friendsList(); } catch { res = null; }
  if (!encoreMoi()) return;
  box.textContent = "";
  if (!res || res.ok !== true) {
    compte.textContent = "";
    box.appendChild(el("p", "home-fr-vide", "Chargement de la liste..."));
    /* Au demarrage la session ou le relais n'est pas encore pret : on reessaie tout seul (3 s, 6 s, 10 s...)
       au lieu d'attendre que le joueur passe par l'onglet Amis. */
    if (homeAmisEssais < 8) {
      homeAmisEssais++;
      clearTimeout(homeAmisRelance);
      homeAmisRelance = setTimeout(renderHomeFriends, Math.min(10000, 1500 + homeAmisEssais * 1500));
    } else {
      box.textContent = "";
      box.appendChild(el("p", "home-fr-vide", "Liste indisponible pour l'instant."));
    }
    return;
  }
  homeAmisEssais = 0;
  chatRelancer();
  const amis = (res.friends || []).slice()
    .sort((a, b) => frRang(a) - frRang(b)
      || String(a.other_pseudo || "").localeCompare(String(b.other_pseudo || "")));
  const enLigne = amis.filter((f) => frEtat(f) !== "hors_ligne").length;
  compte.textContent = amis.length ? enLigne + " / " + amis.length + " en ligne" : "";
  if (!amis.length) {
    box.appendChild(el("p", "home-fr-vide", "Aucun ami pour l'instant. Ajoute un pseudo depuis l'onglet Amis."));
    return;
  }
  amis.slice(0, 6).forEach((f) => {
    const row = el("div", "home-fr" + (frEtat(f) === "hors_ligne" ? " off" : ""));
    row.appendChild(frFace(f));
    const t = el("div", "home-fr-t");
    t.appendChild(el("span", "home-fr-nom", f.other_pseudo || "?"));
    const detail = frDetail(f);
    t.appendChild(el("span", "home-fr-etat " + frClasse(f), frLibelle(f)));
    if (detail) t.title = detail;
    row.appendChild(t);
    box.appendChild(row);
  });
}

/* -------------------------------------------------------------------------
   Tableau d'etat — element signature de l'interface.
   Uniquement des donnees locales reelles : rien d'invente, rien de distant.
   ------------------------------------------------------------------------- */

/**
 * Nombre de mods reellement actifs en jeu.
 *
 * Les mods permanents comptent, meme absents de la configuration : ils
 * tournent quoi qu'il arrive. Ne compter que `cfg.mods` afficherait
 * « 0 actif » alors que sept modules fonctionnent — exactement le genre
 * d'ecart qui fait conclure a une panne.
 */
function modCount() {
  /* Un mod coche dans la configuration ne tourne pas forcement SUR CETTE
     VERSION : il peut y etre force (donc deja compte), sans effet, ou
     simplement absent de son arbre. Le compter quand meme donnerait un
     total superieur au nombre de modules qui tournent vraiment — et ce
     total change avec la version choisie, sans que rien ne soit coche ni
     decoche. */
  const t = modsDeLaVersion();
  const fromConfig = Object.keys(cfg.mods || {})
    .filter((k) => cfg.mods[k] && t.reglables.includes(k)).length;
  return fromConfig + t.permanents.length;
}

/** Nombre total de mods au catalogue, calcule plutot que code en dur. */
function totalMods() {
  return MOD_CATALOG.reduce((n, g) => n + g.items.length, 0);
}

/**
 * Nombre de mods reellement activables sur cette version.
 *
 * Utilise comme denominateur du tableau d'etat plutot que totalMods() :
 * afficher « 12 / 44 » suggererait qu'atteindre 44 est une question de
 * cocher des cases, alors que certains sont forces, d'autres inertes, et
 * d'autres absents de l'arbre de cette version.
 */
function availableMods() {
  const t = modsDeLaVersion();
  /* Le numerateur (modCount) compte les mods permanents : ils tournent. Le
     denominateur doit donc les compter aussi, sinon on affichait « 42 / 38 »
     — plus de mods actifs qu'il n'en existe. */
  return t.connue ? t.reglables.length + t.permanents.length : totalMods();
}

/**
 * La memoire que recevra la version choisie : celle de son profil actif.
 *
 * Le tableau lisait `cfg.ramMax`, le reglage GLOBAL, alors que la memoire
 * se regle par profil depuis le panneau de version : on y mettait 8 Go, le
 * tableau continuait d'afficher 4. Meme resolution que le coeur
 * (Profils.assurerProfil) : profil actif de la version, sinon le premier,
 * sinon le global.
 */
function ramDuProfilChoisi() {
  const v = picked || cfg.lastVersion || "";
  const liste = (Array.isArray(cfg.profils) ? cfg.profils : [])
    .filter((p) => p && p.version === v);
  const actif = liste.find((p) => p.id === cfg.profilActif) || liste[0];
  return (actif && actif.ramMax) || cfg.ramMax || "4G";
}

function renderBoard() {
  const box = $("board");
  box.textContent = "";

  /* Version et Compte ont quitte cette liste en meme temps que le panneau
     est entre dans la carte de lancement. Ils n'ont pas disparu : ils sont
     le TITRE de cette carte et son surtitre, a trente pixels d'ici. Les
     redire sous une autre forme, c'etait tenir la meme verite a deux
     endroits — et un jour l'un des deux aurait eu tort.

     Mode, Java et Jeton en etaient sortis plus tot, a la demande du
     proprietaire : le mode d'authentification se lit dans Parametres, le
     chemin Java dans les reglages de version, et l'etat du chiffrement du
     jeton reste rapporte par l'audit de securite. Ce panneau est un coup
     d'oeil, pas l'inventaire. */
  const rows = [
    { k: "Mods actifs", v: modCount() + " / " + availableMods(), s: "good" },
    { k: "Memoire", v: ramDuProfilChoisi().replace("G", " Go") },
    { k: "Client",  v: "v" + (info.version || "?") },
  ];

  /* La VALEUR passe avant la CLE dans le document comme a l'ecran : c'est
     le chiffre qu'on vient chercher, le libelle ne fait que le nommer. */
  rows.forEach((r) => {
    const row = el("div", "stat");
    row.appendChild(el("span", "stat-val" + (r.s ? " " + r.s : ""), r.v));
    row.appendChild(el("span", "stat-key", r.k));
    box.appendChild(row);
  });
}

/* -------------------------------------------------------------------------
   Versions
   ------------------------------------------------------------------------- */

function buildVersionGrid() {
  const grid = $("verGrid");
  grid.textContent = "";

  const majors = [];
  allVersions.forEach((id) => {
    const m = majorOf(id);
    if (!majors.some((x) => x.m === m)) majors.push({ m, latest: id });
  });

  majors.forEach((entry) => {
    const era = eraOf(entry.m);
    const tile = el("button", "vertile" + (majorOf(picked || "") === entry.m ? " on" : ""));
    tile.dataset.major = entry.m;
    tile.dataset.id = entry.latest;

    /* Une image par version majeure, choisie par le proprietaire et rangee
       dans assets/versions. La classe porte l'image (la CSP interdit les
       styles en ligne venus du HTML, pas ceux de la feuille) ; une version
       sans image garde la couleur de son epoque. */
    const IMAGES_VERSIONS = { "1.8": "v-1-8", "1.21": "v-1-21" };   // memes classes sur .vc-ic
    const wash = el("div", "vertile-wash");
    if (IMAGES_VERSIONS[entry.m]) {
      wash.classList.add("vertile-img", IMAGES_VERSIONS[entry.m]);
    } else if (era) {
      wash.style.background = "linear-gradient(150deg," + era.c[0] + "," + era.c[1] + ")";
    } else {
      wash.style.background = "linear-gradient(150deg,#3a4a44,#1d2724)";
    }
    tile.appendChild(wash);
    tile.appendChild(el("span", "vertile-num", entry.m));
    tile.appendChild(el("span", "vertile-sub", entry.latest));

    /* Le crayon, pour qui a deja choisi sa version et veut seulement la
       regler : sans lui, il faudrait la deselectionner puis la reprendre. */
    const gear = el("button", "vertile-gear", "\u270E");
    gear.title = "Reglages de cette version";
    gear.addEventListener("click", (e) => {
      e.stopPropagation();
      /* Le crayon d'une version NON choisie la choisit d'abord (ce qui ouvre
         son panneau). Le coeur ecrit `profil-set` et ouvre `open-folder` dans
         la version choisie : regler la 1.21 pendant que la 1.8.9 etait
         choisie modifiait en silence le profil de la 1.8.9. */
      if (picked !== entry.latest) selectVersion(entry.latest).then(() => ouvrirReglagesVersion(entry.latest));
      else ouvrirReglagesVersion(entry.latest);
    });
    tile.appendChild(gear);

    tile.addEventListener("click", () => selectVersion(entry.latest));
    grid.appendChild(tile);
  });
}

function renderVersionInfo() {
  const box = $("verInfo");
  box.textContent = "";
  if (!picked) {
    box.appendChild(el("p", "vi-empty", "Choisis une version dans la grille pour voir ce qu'elle apporte."));
    return;
  }

  const era = eraOf(majorOf(picked));
  box.appendChild(el("h3", null, era ? era.n : "Minecraft " + majorOf(picked)));
  box.appendChild(el("p", "vi-date", era ? "Sortie le " + era.d + " \u2014 " + picked : picked));

  if (era) {
    const ul = el("ul");
    era.f.forEach((f) => ul.appendChild(el("li", null, f)));
    box.appendChild(ul);
  } else {
    box.appendChild(el("p", "vi-empty",
      "Cette version est plus recente que les notes embarquees dans le launcher. Le detail des changements est publie sur minecraft.net."));
  }

  const b = el("button", "btn solid", "Jouer en " + picked);
  b.addEventListener("click", () => { go("home"); });
  box.appendChild(b);
}

async function selectVersion(id) {
  picked = id;
  const rep = await eg.cfgSet({ lastVersion: id });
  if (rep && rep.ok === false) notify("Version non retenue", rep.error || "", "bad");
  buildVersionGrid();
  renderVersionInfo();
  refreshLaunch();
  /* Les mods ne sont pas les memes d'une version a l'autre : forces ici,
     reglables la, absents ailleurs. Laisser l'ecran tel quel apres un
     changement afficherait les cases de la version precedente. */
  renderMods();
  renderBoard();
  synchroniserRamOptions();

  /* Choisir une version ne modifie rien d'autre : ses reglages (dossier,
   * memoire, resolution) s'ouvrent par le crayon de sa carte, et par lui
   * seul. */
}

/* =========================================================================
   Reglages d'une version
   =========================================================================

   Le dossier du jeu, la memoire et la resolution vivaient dans l'onglet
   Options, melanges a ce qui concerne le launcher lui-meme — la taille de sa
   fenetre, son fond d'ecran, son mode d'authentification. Ces trois-la ne
   parlent pourtant que de la PARTIE qu'on va lancer.

   La resolution, elle, n'existait meme pas : `launcher.js` acceptait
   `width`/`height` depuis toujours et personne ne les lui passait. Le jeu
   demarrait donc invariablement en 854x480. */

/* --------------------------------------------------------------------
   Demander quelque chose au joueur
   --------------------------------------------------------------------

   `window.prompt()` N'EXISTE PAS dans Electron. Ce n'est pas un bogue de
   cette application : Electron a choisi de ne jamais l'implementer, et
   l'appel leve « prompt() is and will not be supported ».

   La consequence etait invisible et totale. Le gestionnaire de clic mourait
   sur l'exception, donc le bouton ne faisait rien — pas de message, pas
   d'erreur a l'ecran, rien a quoi se raccrocher. « Nouveau » et « Renommer »
   etaient inertes, et « Supprimer » desactive a vie : il ne s'active qu'a
   partir de deux profils, et le seul moyen d'en creer un second passait par
   le bouton casse. Un seul defaut, trois boutons morts.

   Aucun test ne pouvait le voir : sous JSDOM comme dans un navigateur,
   `prompt` existe. C'est le RUNTIME qui differe, pas le code.

   On rend donc une promesse plutot que de bloquer, ce qui evite au passage
   le gel du rendu que provoque `confirm()` natif. */

let askEnCours = null;

function askFermer(valeur) {
  if (!askEnCours) return;
  const resoudre = askEnCours;
  askEnCours = null;
  $("askModal").hidden = true;
  resoudre(valeur);
}

/**
 * Demande une ligne de texte. Rend la chaine saisie, ou null si annule.
 * @param {string} titre
 * @param {string} lead    explication courte, peut etre vide
 * @param {string} defaut  valeur pre-remplie et pre-selectionnee
 */
function demanderTexte(titre, lead, defaut) {
  askFermer(null);                       // une demande deja ouverte est abandonnee
  return new Promise((resoudre) => {
    askEnCours = resoudre;
    $("askTitre").textContent = titre;
    $("askLead").textContent = lead || "";
    $("askLead").hidden = !lead;
    const champ = $("askInput");
    champ.hidden = false;
    champ.value = defaut == null ? "" : String(defaut);
    $("askOui").textContent = "Valider";
    $("askModal").hidden = false;
    champ.focus();
    champ.select();
  });
}

/** Demande une confirmation. Rend true ou false, sans figer le rendu. */
function demanderConfirmation(titre, lead, motBouton) {
  askFermer(null);
  return new Promise((resoudre) => {
    askEnCours = (v) => resoudre(v !== null);
    $("askTitre").textContent = titre;
    $("askLead").textContent = lead || "";
    $("askLead").hidden = !lead;
    $("askInput").hidden = true;
    $("askOui").textContent = motBouton || "Confirmer";
    $("askModal").hidden = false;
    $("askOui").focus();
  });
}

$("askOui").addEventListener("click", () => {
  askFermer($("askInput").hidden ? "" : $("askInput").value);
});
$("askNon").addEventListener("click", () => askFermer(null));
$("askModal").addEventListener("click", (e) => {
  /* Le clic sur le voile ferme ; celui sur la carte ne doit pas. */
  if (e.target === $("askModal")) askFermer(null);
});
$("askInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") askFermer($("askInput").value);
});

/* -------------------------------------------------------------------------
 * Choix d'une duree d'engagement (1, 3, 6, 12 mois).
 *
 * Les prix et les reductions viennent du relais (bankEtat), jamais calcules
 * ici. Rend le nombre de mois choisi, ou null si l'on annule.
 * ------------------------------------------------------------------------- */
let engEnCours = null;
let engMois = null;

function engFermer(valeur) {
  $("engModal").hidden = true;
  const f = engEnCours;
  engEnCours = null;
  if (f) f(valeur);
}

/**
 * @param titre   titre de la boite
 * @param lead    phrase d'introduction
 * @param options [{ mois, prix, reduction_pm }] fournies par le serveur
 * @param avert   message d'avertissement (prorata) ou "" / null
 * @param motBouton texte du bouton de validation
 */
function choisirEngagement(titre, lead, options, avert, motBouton, moisDefaut) {
  askFermer(null);
  engMois = Array.isArray(options) && options.length ? options[0].mois : 1;
  if (Array.isArray(options) && options.some((o) => o.mois === moisDefaut)) engMois = moisDefaut;
  $("engTitre").textContent = titre;
  $("engLead").textContent = lead || "";
  $("engLead").hidden = !lead;
  $("engAvert").textContent = avert || "";
  $("engAvert").hidden = !avert;
  $("engOui").textContent = motBouton || "Valider";

  const grille = $("engOptions");
  grille.replaceChildren();
  for (const o of (options || [])) {
    const b = el("button", "eng-opt", "");
    b.type = "button";
    b.setAttribute("role", "radio");
    const titreMois = o.mois === 1 ? "1 mois" : o.mois + " mois";
    const reduc = o.reduction_pm > 0 ? "-" + (o.reduction_pm / 10).toLocaleString("fr-FR") + " %" : "Sans reduction";
    b.append(
      el("span", "eng-opt-duree", titreMois),
      el("span", "eng-opt-prix", fmtCoins(o.prix) + " Ory Coins"),
      el("span", "eng-opt-reduc" + (o.reduction_pm > 0 ? " good" : ""), reduc));
    const choisir = () => {
      engMois = o.mois;
      for (const autre of grille.children) autre.setAttribute("aria-checked", autre === b ? "true" : "false");
    };
    b.setAttribute("aria-checked", o.mois === engMois ? "true" : "false");
    b.addEventListener("click", choisir);
    grille.append(b);
  }
  $("engModal").hidden = false;
  $("engOui").focus();
  return new Promise((resoudre) => { engEnCours = (v) => resoudre(v); });
}

$("engOui").addEventListener("click", () => engFermer(engMois));
$("engNon").addEventListener("click", () => engFermer(null));
$("engModal").addEventListener("click", (e) => {
  if (e.target === $("engModal")) engFermer(null);
});
/* Echap ferme UNE couche : celle du dessus.
 *
 * Chaque couche avait son propre ecouteur sur le document, et tous
 * recevaient la meme touche : Echap dans la boite « Renommer le profil »
 * fermait la boite, le panneau de version dessous et le menu du compte d'un
 * coup. Un seul gestionnaire, dans l'ordre d'empilement. */
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && engEnCours) engFermer(null);
  else if (e.key === "Escape" && askEnCours) askFermer(null);
  else if (e.key !== "Escape") return;
  else if (invOrdreOuvert()) invFermerOrdre();
  else if (!$("palModal").hidden) palFermer();
  else if (!$("claimModal").hidden) closeClaim();
  else if (ov.classList.contains("on")) closeSheet();
  else if (!$("verSet").hidden) fermerReglagesVersion();
  else if (!menuOuvert && currentView() === "bank" && bkPanneauOuvert()) bkFermerPanneau();
  else fermerMenuCompte();
});

let vsMachine = null;   // { totalGo, libreGo }, relu a chaque ouverture
let vsVersion = null;   // la version dont le panneau montre les reglages
let vsProfil = null;    // le profil actif pour cette version

async function ouvrirReglagesVersion(id) {
  vsVersion = id;
  $("vsTitre").textContent = "Minecraft " + id;
  $("verSet").hidden = false;
  vsOnglet("fichiers");
  const encoreMoi = nouvelleDemande("reglagesVersion");
  $("vsSaved").textContent = "";

  cfg = await eg.cfgGet();
  if (!encoreMoi()) return;
  await chargerProfils(id);
  if (!encoreMoi()) return;

  /* La memoire libre bouge sans arret, et c'est bien ce qu'on veut savoir :
     ce qu'on peut donner MAINTENANT. On la relit donc a chaque ouverture. */
  try { vsMachine = await eg.machineMemoire(); }
  catch { vsMachine = null; }

  remplirChamps();

  const board = $("vsVersions");
  board.textContent = "";
  const ligne = (k, v, cls) => {
    const r = el("div", "board-row");
    r.appendChild(el("span", "board-key", k));
    r.appendChild(el("span", "board-val" + (cls ? " " + cls : ""), v));
    board.appendChild(r);
  };
  ligne("Version", id);

  /* Ce que la version emporte, dit franchement.
   *
   * La ligne affirmait « compiles pour <id> » quelle que soit la version —
   * vrai tant qu'il n'y en avait qu'une, faux des la seconde. Une ligne
   * d'etat qui se contente de recopier ce qu'on lui donne n'est pas un
   * etat : c'est un echo. */
  const avecMods = modsSurVersion(id);

  /* Trois etats, pas deux. « indisponibles » sur une version dont on ne sait
     rien — parce que la table n'a pas traverse le pont — serait une
     affirmation qu'on n'est pas en mesure de faire. */
  const t = MODS_VERSIONS[id];
  ligne("Mods Oryven",
        avecMods === null ? "etat inconnu"
          : avecMods ? "actifs · " + t.mods.length + " portes"
          : "indisponibles",
        avecMods ? "good" : "warn");
  /* La note est RETIREE avant d'etre reposee.
   *
   * Elle est soeur du tableau, que `textContent = ""` ne touche donc pas :
   * l'inserer sans retirer la precedente en empile une par ouverture du
   * panneau. C'est exactement ce que faisait le pave « Presence EverGreen »,
   * qui ajoutait un paragraphe a chaque visite de l'onglet Options. */
  const ancienne = $("vsVersionsNote");
  if (ancienne) ancienne.remove();

  if (avecMods === false) {
    const note = el("p", "hint");
    note.id = "vsVersionsNote";
    note.textContent = "Aucun jar de mods n'est construit pour la " + id
      + " : le jeu demarrera en vanilla — ni cosmetiques en jeu, ni menu "
      + "Oryven, ni badge de presence.";
    board.parentNode.insertBefore(note, board.nextSibling);
  }
}

/**
 * Un reglage du panneau, profil d'abord puis configuration globale.
 *
 * Le repli n'est pas decoratif : un profil ne porte pas forcement tous les
 * champs — il vient peut-etre d'une version anterieure du launcher — et un
 * champ absent doit valoir ce qu'il valait avant, pas « undefined ».
 */
function valeurProfil(champ, defaut) {
  if (vsProfil && vsProfil[champ] !== undefined) return vsProfil[champ];
  return cfg[champ] !== undefined && cfg[champ] !== "" ? cfg[champ] : defaut;
}

function remplirChamps() {
  $("vsDir").textContent = valeurProfil("gameDir", "") || "—";
  $("vsRam").value = String(ramVersGo(valeurProfil("ramMax", "4G")));
  $("vsW").value = String(valeurProfil("largeurJeu", 854));
  $("vsH").value = String(valeurProfil("hauteurJeu", 480));
  $("vsFull").checked = valeurProfil("pleinEcran", false) === true;
  vsMajRam();
}

/** Relit la liste des profils de la version et repeint le selecteur. */
async function chargerProfils(version) {
  const r = await eg.profilsList(version);
  const liste = (r && r.ok && Array.isArray(r.profils)) ? r.profils : [];

  vsProfil = liste.find((p) => p.id === (r && r.actif)) || liste[0] || null;

  const sel = $("vsProfil");
  sel.textContent = "";
  for (const p of liste) {
    const o = el("option", null, p.nom);
    o.setAttribute("data-no-i18n", "");
    o.value = p.id;
    sel.appendChild(o);
  }
  if (vsProfil) sel.value = vsProfil.id;

  /* Le dernier profil d'une version ne se supprime pas : il serait recree au
     prochain regard, vide, et le joueur aurait perdu ses reglages pour rien.
     On grise plutot que de laisser cliquer pour rien. */
  $("vsProfSuppr").disabled = liste.length <= 1;
}

$("vsProfil").addEventListener("change", async () => {
  const r = await eg.profilChoisir($("vsProfil").value);
  if (!r || r.ok !== true) {
    notify("Profil indisponible", (r && r.error) || "", "bad");
    return;
  }
  cfg = await eg.cfgGet();   // le tableau lit le profil actif dans cfg
  await chargerProfils(vsVersion);
  remplirChamps();
  refreshLaunch();
  renderBoard();
});

$("vsProfNouveau").addEventListener("click", async () => {
  const nom = await demanderTexte(
    "Nouveau profil",
    "Il part des reglages courants de cette version.",
    "Profil " + ($("vsProfil").length + 1));
  if (nom === null || !nom.trim()) return;

  const r = await eg.profilCreer({ version: vsVersion, nom });
  if (!r || r.ok !== true) {
    notify("Creation impossible", (r && r.error) || "", "bad");
    return;
  }
  cfg = await eg.cfgGet();
  await chargerProfils(vsVersion);
  remplirChamps();
  renderBoard();
  notify("Profil cree", "Il part des reglages courants.");
});

$("vsProfRenommer").addEventListener("click", async () => {
  if (!vsProfil) return;
  const nom = await demanderTexte("Renommer le profil", "", vsProfil.nom);
  if (nom === null || !nom.trim()) return;

  const r = await eg.profilRenommer({ id: vsProfil.id, nom });
  if (!r || r.ok !== true) {
    notify("Renommage impossible", (r && r.error) || "", "bad");
    return;
  }
  await chargerProfils(vsVersion);
});

$("vsProfSuppr").addEventListener("click", async () => {
  if (!vsProfil) return;
  const oui = await demanderConfirmation(
    "Supprimer ce profil ?",
    "« " + vsProfil.nom + " » et ses reglages seront perdus.", "Supprimer");
  if (!oui) return;

  const r = await eg.profilSupprimer(vsProfil.id);
  if (!r || r.ok !== true) {
    notify("Suppression impossible", (r && r.error) || "", "bad");
    return;
  }
  cfg = await eg.cfgGet();
  await chargerProfils(vsVersion);
  remplirChamps();
  refreshLaunch();
  renderBoard();
  notify("Profil supprime", "");
});

function fermerReglagesVersion() {
  $("verSet").hidden = true;
}

/* Les onglets qui montrent le CONTENU du dossier, par opposition a ceux qui
   reglent la partie. Ils partagent un seul inventaire : six allers-retours
   feraient clignoter les onglets l'un apres l'autre. */
const VS_CONTENU = new Set(["packs", "shaderpacks", "mondes", "datapacks", "galerie"]);

function vsOnglet(nom) {
  document.querySelectorAll(".vs-tab").forEach((t) =>
    t.classList.toggle("on", t.dataset.vs === nom));
  document.querySelectorAll(".vs-page").forEach((p) =>
    p.classList.toggle("on", p.dataset.vspage === nom));

  /* Relu a chaque ouverture d'onglet, jamais mis en cache : le joueur depose
     ses packs par l'explorateur, souvent PENDANT que ce panneau est ouvert.
     Un inventaire garde en memoire serait faux au moment precis ou il
     compte. */
  if (VS_CONTENU.has(nom)) peindreDossiers();
  if (nom === "serveurs") peindreVsServeurs();
  if (nom === "options") peindreOptionsMc();
}

/* --------------------------------------------------------------------
   Options Minecraft (options.txt de la version du panneau)
   -------------------------------------------------------------------- */

/** La sensibilite comme le jeu l'affiche : x 200, tronquee. 0.5 s'y lit « 100 % ». */
const pourcentSouris = (v) => Math.floor(v * 200 + 1e-6) + " %";

/* La valeur affichee tant que le fichier n'a pas la cle : celle du jeu, pas la
   notre. Rien n'est ecrit tant que le joueur ne touche pas au reglage. */
const OPTIONS_MC = [
  { cle: "renderDistance", nom: "Distance d'affichage", type: "plage", min: 2, max: 32, pas: 1, def: 12, fmt: (v) => v + " chunks" },
  /* Une liste de paliers plutot qu'un curseur : on voit tout de suite qu'on peut
     aller au-dela de 120, jusqu'a « Illimite » (260 pour le jeu). */
  { cle: "maxFps", nom: "Images par seconde max.", type: "choix", def: 120,
    choix: [[30, "30 FPS"], [60, "60 FPS"], [90, "90 FPS"], [120, "120 FPS"], [144, "144 FPS"], [165, "165 FPS"],
            [180, "180 FPS"], [200, "200 FPS"], [240, "240 FPS"], [260, "Illimite"]] },
  { cle: "enableVsync", nom: "Synchronisation verticale (plafonne les FPS au taux de ton ecran : decoche-la pour depasser)", type: "case", def: true },
  { cle: "fov", nom: "Champ de vision", type: "plage", min: 30, max: 110, pas: 1, def: 70, fmt: (v) => v + "°" },
  { cle: "guiScale", nom: "Taille de l'interface", type: "plage", min: 0, max: 4, pas: 1, def: 0, fmt: (v) => (v === 0 ? "Auto" : String(v)) },
  { cle: "gamma", nom: "Luminosite", type: "plage", min: 0, max: 1, pas: 0.05, def: 0.5, fmt: (v) => Math.round(v * 100) + " %" },
  { cle: "mouseSensitivity", nom: "Sensibilite de la souris", type: "plage", min: 0, max: 1, pas: 0.005, def: 0.5, fmt: pourcentSouris },
  { cle: "soundCategory_master", nom: "Volume principal", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, fmt: (v) => Math.round(v * 100) + " %" },
  { cle: "particles", nom: "Particules", type: "plage", min: 0, max: 2, pas: 1, def: 0, fmt: (v) => ["Toutes", "Reduites", "Minimales"][v] },
  { cle: "bobView", nom: "Balancement de la vue", type: "case", def: true },
  { cle: "entityShadows", nom: "Ombres des entites", type: "case", def: true },
  { cle: "showSubtitles", nom: "Sous-titres", type: "case", def: false, depuis: 9 },
];

/* Tout ce que le jeu propose dans ses menus et que options.txt porte, par
   rubrique. `depuis` / `jusqua` : version 1.x ou le reglage existe (une cle
   inconnue d'une version est ignoree par le jeu : on ne montre que ce qui agit).
   `def` : la valeur du jeu tant que le fichier n'a pas la cle. */
const pourcent = (v) => Math.round(v * 100) + " %";
const OPTIONS_MC_RUBRIQUES = [
  { titre: "Video", options: [
    { cle: "fullscreen", nom: "Plein ecran", type: "case", def: false },
    { cle: "simulationDistance", nom: "Distance de simulation", type: "plage", min: 5, max: 32, pas: 1, def: 12, depuis: 18, fmt: (v) => v + " chunks" },
    { cle: "renderClouds", nom: "Nuages", type: "nuages", def: "true" },
    { cle: "graphicsMode", nom: "Graphismes", type: "choix", def: 1, depuis: 16, choix: [[0, "Rapides"], [1, "Detailles"], [2, "Fabuleux"]] },
    { cle: "fancyGraphics", nom: "Graphismes detailles", type: "case", def: true, jusqua: 15 },
    { cle: "ao", nom: "Eclairage doux", type: "ao", def: true },
    { cle: "mipmapLevels", nom: "Niveaux de mipmap", type: "plage", min: 0, max: 4, pas: 1, def: 4, fmt: (v) => String(v) },
    { cle: "biomeBlendRadius", nom: "Fondu des biomes", type: "plage", min: 0, max: 7, pas: 1, def: 2, depuis: 15, fmt: (v) => v + " blocs" },
    { cle: "entityDistanceScaling", nom: "Distance des entites", type: "plage", min: 0.5, max: 5, pas: 0.25, def: 1, depuis: 16, fmt: pourcent },
    { cle: "attackIndicator", nom: "Indicateur d'attaque", type: "choix", def: 1, depuis: 9, choix: [[0, "Desactive"], [1, "Viseur"], [2, "Barre d'objets"]] },
  ] },
  { titre: "Son", options: [
    { cle: "soundCategory_music", nom: "Musique", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, fmt: pourcent },
    { cle: "soundCategory_record", nom: "Jukebox et blocs musicaux", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, fmt: pourcent },
    { cle: "soundCategory_weather", nom: "Meteo", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, fmt: pourcent },
    { cle: "soundCategory_block", nom: "Blocs", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, fmt: pourcent },
    { cle: "soundCategory_hostile", nom: "Creatures hostiles", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, fmt: pourcent },
    { cle: "soundCategory_neutral", nom: "Creatures amicales", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, fmt: pourcent },
    { cle: "soundCategory_player", nom: "Joueurs", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, fmt: pourcent },
    { cle: "soundCategory_ambient", nom: "Ambiance", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, fmt: pourcent },
    { cle: "soundCategory_voice", nom: "Voix", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, depuis: 17, fmt: pourcent },
  ] },
  { titre: "Controles", options: [
    { cle: "invertYMouse", nom: "Inverser la souris", type: "case", def: false },
    { cle: "mouseWheelSensitivity", nom: "Sensibilite de la molette", type: "plage", min: 0.25, max: 10, pas: 0.25, def: 1, depuis: 13, fmt: (v) => v.toFixed(2) },
    { cle: "rawMouseInput", nom: "Souris brute", type: "case", def: true, depuis: 13 },
    { cle: "discrete_mouse_scroll", nom: "Defilement par crans", type: "case", def: false, depuis: 13 },
    { cle: "touchscreen", nom: "Mode ecran tactile", type: "case", def: false },
    { cle: "autoJump", nom: "Saut automatique", type: "case", def: true, depuis: 12 },
    { cle: "toggleCrouch", nom: "Accroupi : maintenir ou basculer", type: "case", def: false, depuis: 15 },
    { cle: "toggleSprint", nom: "Sprint : maintenir ou basculer", type: "case", def: false, depuis: 15 },
  ] },
  { titre: "Chat", options: [
    { cle: "chatVisibility", nom: "Affichage du chat", type: "choix", def: 0, choix: [[0, "Affiche"], [1, "Commandes seulement"], [2, "Masque"]] },
    { cle: "chatColors", nom: "Couleurs du chat", type: "case", def: true },
    { cle: "chatLinks", nom: "Liens cliquables", type: "case", def: true },
    { cle: "chatLinksPrompt", nom: "Confirmer l'ouverture d'un lien", type: "case", def: true },
    { cle: "autoSuggestions", nom: "Suggestions de commandes", type: "case", def: true, depuis: 13 },
    { cle: "chatOpacity", nom: "Opacite du chat", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, fmt: pourcent },
    { cle: "textBackgroundOpacity", nom: "Opacite du fond du texte", type: "plage", min: 0, max: 1, pas: 0.05, def: 0.5, depuis: 16, fmt: pourcent },
    { cle: "chatScale", nom: "Taille du texte du chat", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, fmt: pourcent },
    { cle: "chatWidth", nom: "Largeur du chat", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, fmt: pourcent },
    { cle: "chatHeightFocused", nom: "Hauteur du chat (ouvert)", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, fmt: pourcent },
    { cle: "chatHeightUnfocused", nom: "Hauteur du chat (ferme)", type: "plage", min: 0, max: 1, pas: 0.05, def: 0.44, fmt: pourcent },
  ] },
  { titre: "Accessibilite", options: [
    { cle: "narrator", nom: "Narrateur", type: "choix", def: 0, depuis: 12, choix: [[0, "Desactive"], [1, "Tout"], [2, "Chat"], [3, "Systeme"]] },
    { cle: "highContrast", nom: "Contraste eleve", type: "case", def: false, depuis: 20 },
    { cle: "hideLightningFlashes", nom: "Masquer les eclairs", type: "case", def: false, depuis: 16 },
    { cle: "darkMojangStudiosBackground", nom: "Fond sombre du chargement", type: "case", def: false, depuis: 16 },
    { cle: "screenEffectScale", nom: "Effets de distorsion", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, depuis: 18, fmt: pourcent },
    { cle: "fovEffectScale", nom: "Effets du champ de vision", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, depuis: 18, fmt: pourcent },
    { cle: "panoramaScrollSpeed", nom: "Vitesse du panorama", type: "plage", min: 0, max: 1, pas: 0.05, def: 1, depuis: 20, fmt: pourcent },
    { cle: "glintStrength", nom: "Brillance des enchantements", type: "plage", min: 0, max: 1, pas: 0.05, def: 0.75, depuis: 21, fmt: pourcent },
    { cle: "glintSpeed", nom: "Vitesse de la brillance", type: "plage", min: 0, max: 1, pas: 0.05, def: 0.5, depuis: 21, fmt: pourcent },
  ] },
  { titre: "Interface et divers", options: [
    { cle: "lang", nom: "Langue du jeu", type: "langue", def: "fr" },
    { cle: "heldItemTooltips", nom: "Nom de l'objet en main", type: "case", def: true },
    { cle: "advancedItemTooltips", nom: "Infos avancees des objets (F3+H)", type: "case", def: false },
    { cle: "reducedDebugInfo", nom: "Infos de debogage reduites", type: "case", def: false },
    { cle: "pauseOnLostFocus", nom: "Pause quand la fenetre perd le focus", type: "case", def: true },
    { cle: "forceUnicodeFont", nom: "Police Unicode", type: "case", def: false },
    { cle: "realmsNotifications", nom: "Notifications Realms", type: "case", def: true, depuis: 14 },
  ] },
];

/* Les langues proposees : [code, nom]. Le jeu ecrit « fr_FR » avant la 1.11,
   « fr_fr » ensuite ; on ecrit la forme que la version attend. */
const LANGUES_MC = [["fr", "FR", "Francais"], ["en", "US", "English"], ["de", "DE", "Deutsch"], ["es", "ES", "Espanol"],
  ["it", "IT", "Italiano"], ["pt", "BR", "Portugues (Brasil)"], ["nl", "NL", "Nederlands"], ["pl", "PL", "Polski"],
  ["ru", "RU", "Russkij"], ["tr", "TR", "Turkce"], ["ja", "JP", "Nihongo"], ["ko", "KR", "Hangugeo"], ["zh", "CN", "Zhongwen"]];

/** Le numero 1.x d'une version (« 1.21.1 » -> 21, « 1.8.9 » -> 8, profil Fabric inclus). */
function mineurMc(version) {
  const m = /1\.(\d{1,2})(?:\.|\b|$)/.exec(String(version || ""));
  return m ? Number(m[1]) : 21;
}


/** Les cles « graphiques » : celles de la section Graphismes des Options. */
const CLES_GRAPHISMES = new Set(["graphicsMode", "fancyGraphics", "renderDistance", "simulationDistance", "entityDistanceScaling",
  "gamma", "fov", "particles", "renderClouds", "mipmapLevels", "ao", "biomeBlendRadius", "enableVsync", "maxFps",
  "fullscreen", "entityShadows", "bobView", "guiScale"]);

/** Ce que le profil PvP pose : FPS d'abord, sans toucher au champ de vision ni a la luminosite. */
const PROFIL_PVP = {
  renderDistance: 8, simulationDistance: 8, maxFps: 260, enableVsync: false, particles: 2,
  graphicsMode: 0, fancyGraphics: false, ao: 0, entityShadows: false, biomeBlendRadius: 0,
  entityDistanceScaling: 0.75, renderClouds: "false",
};

async function peindreOptionsMc(cible) {
  const zone = (cible && cible.zone) || $("vsOptions"), etat = (cible && cible.etat) || $("vsOptionsEtat");
  const version = (cible && cible.version) || vsVersion;
  if (!zone) return;
  const seq = zone._seq = (zone._seq || 0) + 1;
  const r = await eg.optionsMcLire(version).catch(() => null);
  if (seq !== zone._seq) return;              // un autre appel plus recent a repris la main
  zone.textContent = "";
  if (!r || r.ok !== true) { etat.textContent = "Impossible de lire options.txt de cette version."; return; }
  etat.textContent = r.existe
    ? "" : "Pas encore de options.txt : le jeu le creera au premier lancement ; tes choix y seront deja.";

  const poser = async (cle, valeur, libelle) => {
    const x = await eg.optionsMcPoser(version, { [cle]: valeur }).catch(() => null);
    if (x && x.ok) { etat.textContent = libelle + " : enregistre."; return true; }
    etat.textContent = (x && x.message) || "Reglage refuse.";
    peindreOptionsMc(cible);                   // remet l'affichage sur ce que le fichier dit vraiment
    return false;
  };

  const mineur = mineurMc(version);
  const visible = (o) => (!o.depuis || mineur >= o.depuis) && (!o.jusqua || mineur <= o.jusqua);
  const tout = [{ titre: "", options: OPTIONS_MC }].concat(OPTIONS_MC_RUBRIQUES);
  let rubriques = tout;
  if (cible && cible.graphismes) {
    /* Section Graphismes : toutes les options graphiques, en une seule liste. */
    const vues = new Set();
    const g = [];
    for (const rub of tout) for (const o of rub.options) if (CLES_GRAPHISMES.has(o.cle) && !vues.has(o.cle + o.nom)) { vues.add(o.cle + o.nom); g.push(o); }
    rubriques = [{ titre: "", options: g }];
  } else if (!cible) {
    /* Le panneau d'une version garde tout, sauf ce qui est deja dans Graphismes (les deux se lisent dans le meme fichier). */
    rubriques = tout;
  }
  for (const rub of rubriques) {
    const liste = rub.options.filter(visible);
    if (!liste.length) continue;
    if (rub.titre) zone.appendChild(el("h4", "vs-opt-titre", rub.titre));
    for (const o of liste) {
      peindreOptionMc(zone, o, r, poser, mineur);
      if (o.cle === "mouseSensitivity") peindreSourisLunar(zone, o, r, poser, cible);
    }
  }
}

/** Degres tournes pour un compte de la souris : la formule du jeu, la meme en 1.8.9 et en 1.21. */
const degresParCompte = (s) => 8 * Math.pow(s * 0.6 + 0.2, 3) * 0.15;

/** Sous la sensibilite : celle de Lunar sur ce PC, l'ecart reel, et de quoi la reprendre a l'identique. */
function peindreSourisLunar(zone, o, r, poser, cible) {
  const ligne = el("div", "vs-opt vs-opt-lunar");
  ligne.hidden = true;
  zone.appendChild(ligne);
  eg.sourisLunar().then((l) => {
    if (!l || !l.installe || typeof l.sensibilite !== "number") return;
    const ici = Number(r.valeurs[o.cle] !== undefined ? r.valeurs[o.cle] : o.def);
    const memes = Math.fround(ici) === Math.fround(l.sensibilite);
    const ecart = Math.round((degresParCompte(ici) / degresParCompte(l.sensibilite) - 1) * 100);
    ligne.appendChild(el("span", "vs-opt-nom", "Dans Lunar Client"));
    ligne.appendChild(el("span", "vs-opt-lunar-txt", pourcentSouris(l.sensibilite) + " (" + l.sensibilite + "). "
      + (memes ? "Meme valeur ici." : ecart === 0 ? "Ecart infime avec la tienne."
        : "Ici, la vue tourne " + Math.abs(ecart) + " % " + (ecart > 0 ? "plus" : "moins") + " pour le meme geste.")));
    if (!memes) {
      const b = el("button", "btn ghost tight", "Reprendre");
      b.type = "button";
      b.addEventListener("click", async () => {
        if (await poser(o.cle, l.sensibilite, "Sensibilite de Lunar")) peindreOptionsMc(cible);
      });
      ligne.appendChild(b);
    }
    ligne.hidden = false;
  }).catch(() => { /* Lunar absent ou illisible : rien a comparer */ });
}

function peindreOptionMc(zone, o, r, poser, mineur) {
  {
    const actuel = r.valeurs[o.cle] !== undefined ? r.valeurs[o.cle] : o.def;
    const ligne = el("label", "vs-opt");
    ligne.appendChild(el("span", "vs-opt-nom", o.nom));
    if (o.type === "choix") {
      const s = document.createElement("select");
      for (const [v, nom] of o.choix) {
        const op = document.createElement("option");
        op.value = String(v); op.textContent = nom;
        if (Number(actuel) === v) op.selected = true;
        s.appendChild(op);
      }
      s.addEventListener("change", () => poser(o.cle, Number(s.value), o.nom));
      ligne.appendChild(s);
    } else if (o.type === "ao") {
      /* Un entier 0-2 avant la 1.14, un simple interrupteur ensuite. */
      if (mineur >= 14) {
        const c = document.createElement("input");
        c.type = "checkbox"; c.checked = actuel === true || actuel === 1 || actuel === 2;
        c.addEventListener("change", () => poser(o.cle, c.checked, o.nom));
        ligne.appendChild(c);
      } else {
        const s = document.createElement("select");
        [[0, "Desactive"], [1, "Minimum"], [2, "Maximum"]].forEach(([v, nom]) => {
          const op = document.createElement("option");
          op.value = String(v); op.textContent = nom;
          if (Number(actuel === true ? 2 : actuel === false ? 0 : actuel) === v) op.selected = true;
          s.appendChild(op);
        });
        s.addEventListener("change", () => poser(o.cle, Number(s.value), o.nom));
        ligne.appendChild(s);
      }
    } else if (o.type === "nuages") {
      /* « true », « fast », « false » ; entre guillemets depuis la 1.19. En 1.8 : une case. */
      const courant = String(actuel).replace(/"/g, "");
      if (mineur < 9) {
        const c = document.createElement("input");
        c.type = "checkbox"; c.checked = courant !== "false";
        c.addEventListener("change", () => poser(o.cle, c.checked ? "true" : "false", o.nom));
        ligne.appendChild(c);
        zone.appendChild(ligne);
        return;
      }
      const s = document.createElement("select");
      [["true", "Detailles"], ["fast", "Rapides"], ["false", "Desactives"]].forEach(([v, nom]) => {
        const op = document.createElement("option");
        op.value = v; op.textContent = nom;
        if (courant === v) op.selected = true;
        s.appendChild(op);
      });
      s.addEventListener("change", () => poser(o.cle, mineur >= 19 ? '"' + s.value + '"' : s.value, o.nom));
      ligne.appendChild(s);
    } else if (o.type === "langue") {
      const s = document.createElement("select");
      const casse = mineur >= 11;
      const courant = String(actuel).toLowerCase();
      let trouve = false;
      for (const [l, pays, nom] of LANGUES_MC) {
        const code = casse ? l + "_" + pays.toLowerCase() : l + "_" + pays;
        const op = document.createElement("option");
        op.value = code; op.textContent = nom;
        if (code.toLowerCase() === courant || (courant === o.def && l === o.def)) { op.selected = true; trouve = true; }
        s.appendChild(op);
      }
      if (!trouve && courant && courant !== o.def) {
        const op = document.createElement("option");
        op.value = String(actuel); op.textContent = String(actuel); op.selected = true;
        s.appendChild(op);
      }
      s.addEventListener("change", () => poser(o.cle, s.value, o.nom));
      ligne.appendChild(s);
    } else if (o.type === "case") {
      const c = document.createElement("input");
      c.type = "checkbox"; c.checked = actuel === true;
      c.addEventListener("change", () => poser(o.cle, c.checked, o.nom));
      ligne.appendChild(c);
    } else {
      const s = document.createElement("input");
      s.type = "range"; s.min = o.min; s.max = o.max; s.step = o.pas; s.value = actuel;
      const val = el("span", "vs-opt-val", o.fmt(Number(actuel)));
      s.addEventListener("input", () => { val.textContent = o.fmt(Number(s.value)); });
      s.addEventListener("change", () => poser(o.cle, Number(s.value), o.nom));
      ligne.appendChild(s);
      ligne.appendChild(val);
    }
    zone.appendChild(ligne);
  }
}

/* --------------------------------------------------------------------
   Le contenu du dossier de jeu de cette version
   -------------------------------------------------------------------- */

function vsVide(texte) {
  return el("div", "vs-vide", texte);
}

/** Une ligne « nom ... detail », commune aux packs et aux mondes. */
function vsLigne(nom, detail, sourNote) {
  const l = el("div", "vs-item");
  const g = el("div", "vs-item-g");
  g.appendChild(el("div", "vs-item-n", nom));
  if (sourNote) g.appendChild(el("div", "vs-item-s", sourNote));
  l.appendChild(g);
  if (detail) l.appendChild(el("span", "vs-item-d", detail));
  return l;
}

/**
 * Une taille, et le fait qu'elle soit APPROCHEE.
 *
 * Le coeur borne son parcours a quelques milliers d'entrees pour que
 * l'inventaire reste instantane. Un monde plus gros est donc sous-compte, et
 * le chiffre s'affichait tel quel : quelques dizaines de megaoctets la ou il
 * y en a plusieurs gigaoctets, et l'on en conclut que la partie est presque
 * vide.
 *
 * Le signe « au moins » coute un caractere et rend le chiffre honnete.
 */
/**
 * Dit ce que la liste a laisse de cote, ou rien.
 *
 * Le coeur plafonne chaque liste a quatre cents entrees — « une liste que
 * personne ne peut parcourir ne sert pas », et c'est juste. Mais elle ne le
 * disait a personne : un joueur avec quatre cent cinquante mondes en voyait
 * quatre cents, sans un indice, et cherchait ailleurs une partie qui etait
 * bien la.
 */
function vsResteNonListe(boite, inv, clef) {
  const n = inv && inv.tronque ? inv.tronque[clef] : 0;
  if (!Number.isFinite(n) || n <= 0) return;

  const l = el("div", "vs-item");
  l.appendChild(el("div", "vs-groupe",
    n === 1 ? "1 autre non liste" : n + " autres non listes"));
  boite.appendChild(l);
}

function vsTaille(octets, exacte) {
  if (!Number.isFinite(octets) || octets <= 0) return "";
  const prefixe = exacte === false ? "≥ " : "";
  return prefixe + vsTailleBrute(octets);
}

function vsTailleBrute(octets) {
  if (octets < 1024) return octets + " o";
  if (octets < 1024 * 1024) return Math.round(octets / 1024) + " Ko";
  if (octets < 1024 * 1024 * 1024) return (octets / (1024 * 1024)).toFixed(1) + " Mo";
  return (octets / (1024 * 1024 * 1024)).toFixed(2) + " Go";
}

function vsDate(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  return new Date(t).toLocaleDateString("fr-FR",
    { day: "numeric", month: "short", year: "numeric" });
}

async function peindreDossiers() {
  /* Changer vite d'onglet ou de version lance plusieurs lectures : seule la
     derniere peint, sinon l'inventaire d'une autre version s'affichait. */
  const encoreMoi = nouvelleDemande("dossiersJeu");
  let inv;
  try { inv = await eg.dossiersJeu(vsVersion); }
  catch { inv = null; }
  if (!encoreMoi()) return;

  const boites = {
    vsPacks: $("vsPacks"), vsShaderpacks: $("vsShaderpacks"),
    vsMondes: $("vsMondes"), vsDatapacks: $("vsDatapacks"),
    vsGalerie: $("vsGalerie"),
  };
  for (const b of Object.values(boites)) b.textContent = "";

  if (!inv || inv.ok !== true) {
    for (const b of Object.values(boites)) b.appendChild(vsVide("Dossier illisible"));
    return;
  }

  /* Un dossier qui n'existe pas encore n'est pas une panne : c'est l'etat
     normal avant la premiere partie. Le dire ainsi evite de chercher un
     probleme qui n'existe pas. */
  const rienEncore = inv.existe === false
    ? "Ce dossier de jeu n'a pas encore servi."
    : null;

  for (const [boite, liste, clef] of [
        [boites.vsPacks, inv.resourcepacks, "resourcepacks"],
        [boites.vsShaderpacks, inv.shaderpacks, "shaderpacks"]]) {
    if (!liste.length) { boite.appendChild(vsVide(rienEncore || "Aucun pack ici.")); continue; }
    for (const p of liste) {
      boite.appendChild(vsLigne(p.nom, vsTaille(p.taille, p.tailleExacte),
        p.dossier ? "dossier" : "archive"));
    }
    vsResteNonListe(boite, inv, clef);
  }

  if (!inv.mondes.length) {
    boites.vsMondes.appendChild(vsVide(rienEncore || "Aucune partie sauvegardee."));
  } else {
    for (const m of inv.mondes) {
      /* Un dossier sans level.dat est montre mais signale : le cacher
         ferait chercher pourquoi le jeu ne le propose pas. */
      const note = m.valide
        ? (m.joue ? "joue le " + vsDate(m.joue) : "")
        : "sans level.dat — le jeu ne le proposera pas";
      const l = vsLigne(m.nom, vsTaille(m.taille, m.tailleExacte), note);
      if (!m.valide) l.classList.add("bad");
      boites.vsMondes.appendChild(l);
    }
    vsResteNonListe(boites.vsMondes, inv, "mondes");
  }

  if (!inv.datapacks.length) {
    boites.vsDatapacks.appendChild(vsVide(
      rienEncore || "Aucun data pack dans les mondes de cette version."));
  } else {
    for (const g of inv.datapacks) {
      boites.vsDatapacks.appendChild(el("div", "vs-groupe", g.monde));
      for (const p of g.packs) {
        boites.vsDatapacks.appendChild(vsLigne(p.nom, vsTaille(p.taille)));
      }
    }
  }

  if (!inv.captures.length) {
    boites.vsGalerie.appendChild(vsVide(rienEncore || "Aucune capture."));
  } else {
    for (const c of inv.captures.slice(0, 60)) {
      const fig = el("figure", "vs-shot");
      const img = document.createElement("img");
      /* `file://` sur un chemin local : la CSP autorise img-src 'self' et
         les schemas locaux. On encode, un nom de capture pouvant contenir
         des caracteres a echapper. */
      img.src = "file:///" + String(c.chemin).replace(/\\/g, "/")
        .split("/").map(encodeURIComponent).join("/");
      img.alt = c.nom;
      img.loading = "lazy";
      fig.appendChild(img);
      fig.appendChild(el("figcaption", "", vsDate(c.prise)));
      boites.vsGalerie.appendChild(fig);
    }

    /* La galerie est tronquee DEUX fois : a quatre cents par le coeur, puis a
     * soixante ici — soixante vignettes suffisent a se reperer, et en poser
     * quatre cents ferait un mur. Ni l'une ni l'autre ne le disait, si bien
     * qu'un joueur avec mille captures en voyait soixante et pouvait croire
     * les autres perdues.
     *
     * On additionne les deux coupes : ce qui compte pour lui est le nombre
     * total qui n'est pas la, pas la facon dont il a ete retire. */
    const ici = Math.max(0, inv.captures.length - 60);
    const auCoeur = (inv.tronque && Number.isFinite(inv.tronque.captures))
      ? inv.tronque.captures : 0;
    const caches = ici + auCoeur;

    if (caches > 0) {
      boites.vsGalerie.appendChild(el("div", "vs-groupe",
        caches === 1 ? "1 autre capture non affichee"
                     : caches + " autres captures non affichees"));
    }
  }
}

/** Les serveurs que le launcher transmet au jeu. */
function peindreVsServeurs() {
  const boite = $("vsServeurs");
  boite.textContent = "";
  const liste = Array.isArray(cfg.servers) ? cfg.servers : [];
  if (!liste.length) {
    boite.appendChild(vsVide("Aucun serveur enregistre."));
    return;
  }
  for (const s of liste) boite.appendChild(vsLigne(s, ""));
}

/* Les boutons « ouvrir le dossier » du panneau. Le renderer NOMME un
   dossier ; le chemin se construit cote launcher, jamais ici. */
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-dossier]");
  /* La version du PANNEAU, jamais la selection globale. */
  if (b) eg.ouvrirDossier(b.dataset.dossier, vsVersion);
});

/** L'etiquette de memoire, et l'avertissement qui compte des gigaoctets. */
function vsMajRam() {
  const go = ramVersGo($("vsRam").value);
  $("vsRamVal").textContent = go + " Go";

  const hint = $("vsRamHint");
  const total = (vsMachine && vsMachine.totalGo) || Number(cfg.ramPhysiqueGo) || 0;
  const libre = vsMachine && vsMachine.libreGo;

  if (!total) {
    hint.textContent = "Au-dela de la moitie de ta RAM physique, le jeu devient"
                     + " souvent moins stable.";
    hint.classList.remove("warn");
    return;
  }

  const dispo = libre != null
    ? "Tu as " + total + " Go, dont " + libre + " Go libres a allouer."
    : "Tu as " + total + " Go.";

  /* Minecraft n'est pas seul sur la machine. Laisser moins de quatre
     gigaoctets au systeme, c'est le faire paginer — et un systeme qui pagine
     donne un jeu qui saccade, ce qu'on attribuera au jeu. */
  if (total - go < 4) {
    hint.textContent = dispo + " En allouer " + go + " n'en laisse que "
      + Math.max(0, total - go) + " a Windows et au launcher.";
    hint.classList.add("warn");
  } else if (go > total / 2) {
    hint.textContent = dispo + " Au-dela de la moitie (" + Math.floor(total / 2)
      + " Go), le ramasse-miettes travaille par a-coups plus longs.";
    hint.classList.add("warn");
  } else {
    hint.textContent = dispo;
    hint.classList.remove("warn");
  }
}

/**
 * Enregistre un reglage dans le PROFIL actif, et le dit brievement.
 *
 * Ces reglages allaient dans la configuration globale : changer la memoire
 * pour la 1.8.9 la changeait aussi pour la 1.21.11, et rien ne permettait
 * de garder deux dossiers de jeu separes. Ils appartiennent a la partie, pas
 * au launcher.
 */
async function vsEnregistrer(patch) {
  /* La version du PANNEAU accompagne le reglage : c'est elle qu'on regle,
     pas forcement la version choisie. */
  const r = await eg.profilSet(Object.assign({}, patch, { version: vsVersion }));
  if (r && r.ok && r.profil) vsProfil = r.profil;
  cfg = await eg.cfgGet();

  /* Le main refuse un chemin qu'il juge dangereux : par une reponse
     { ok:false, error }, ou en ecartant le champ en silence. Les deux se
     disent au joueur, au lieu d'un « Enregistre » qui serait faux. */
  const ecartes = (r && r.ok && r.profil)
    ? Object.keys(patch).filter((k) => patch[k] !== "" && r.profil[k] !== patch[k])
    : [];
  if (!r || r.ok !== true || ecartes.length) {
    remplirChamps();
    notify("Reglage refuse",
           (r && r.error) || (ecartes.includes("gameDir")
             ? "ce dossier de jeu n'est pas accepte" : "valeur refusee"),
           "bad");
    $("vsSaved").textContent = "";
    refreshLaunch();
    renderBoard();
    return;
  }
  synchroniserRamOptions();
  $("vsSaved").textContent = "Enregistre";
  clearTimeout(vsEnregistrer._t);
  vsEnregistrer._t = setTimeout(() => { $("vsSaved").textContent = ""; }, 1600);
  refreshLaunch();
  renderBoard();
}

document.querySelectorAll(".vs-tab").forEach((t) =>
  t.addEventListener("click", () => vsOnglet(t.dataset.vs)));

$("vsFermer").addEventListener("click", fermerReglagesVersion);
$("vsOk").addEventListener("click", fermerReglagesVersion);

/* Un clic sur le voile ferme aussi : c'est le geste attendu d'une boite
   modale, et son absence donne l'impression d'etre coince. */
$("verSet").addEventListener("click", (e) => {
  if (e.target === $("verSet")) fermerReglagesVersion();
});
/* Echap : voir le gestionnaire unique, apres la boite de saisie. */

$("vsDirPick").addEventListener("click", async () => {
  /* Le champ etait a saisir a la main, et `cfg-set` refusait en SILENCE tout
     ce qui n'etait pas un chemin absolu propre. Le selecteur du systeme ne
     peut produire qu'un chemin valide. */
  const r = await eg.choisirDossierJeu();
  if (!r || !r.ok) return;
  await vsEnregistrer({ gameDir: r.path });
  /* Ce que le profil a RETENU, jamais le chemin choisi : s'il a ete
     refuse, l'afficher ferait croire qu'il est en place. */
  $("vsDir").textContent = valeurProfil("gameDir", "") || "—";
});

$("vsDirReset").addEventListener("click", async () => {
  await vsEnregistrer({ gameDir: "" });
  $("vsDir").textContent = valeurProfil("gameDir", "") || "—";
});

$("vsDirOpen").addEventListener("click", async () => {
  const r = await eg.ouvrirDossier("jeu", vsVersion);
  if (!r || !r.ok) notify("Dossier introuvable", (r && r.error) || "", "bad");
});

$("vsRam").addEventListener("input", vsMajRam);
$("vsRam").addEventListener("change", () =>
  vsEnregistrer({ ramMax: ramVersGo($("vsRam").value) + "G" }));

const vsResolution = () => vsEnregistrer({
  largeurJeu: Number($("vsW").value),
  hauteurJeu: Number($("vsH").value),
});
$("vsW").addEventListener("change", vsResolution);
$("vsH").addEventListener("change", vsResolution);

$("vsPreset").addEventListener("change", () => {
  const v = $("vsPreset").value;
  if (!v) return;
  const [w, h] = v.split("x");
  $("vsW").value = w;
  $("vsH").value = h;
  $("vsPreset").value = "";
  vsResolution();
});

$("vsFull").addEventListener("change", () =>
  vsEnregistrer({ pleinEcran: $("vsFull").checked }));

/**
 * Les versions proposees, et ce qu'elles emportent.
 *
 * Le choix etait VERROUILLE sur la 1.8.9. Le motif etait bon : les mods
 * Oryven sont compiles et remappes contre les mappings de cette seule
 * version, et proposer tout le catalogue Mojang remettait a l'utilisateur
 * des versions ou les mods ne se chargent pas — ou pire, ou un mixin echoue
 * au demarrage du jeu plutot qu'a l'affichage d'un badge.
 *
 * Mais « ne pas proposer » n'etait pas la seule reponse possible. Une
 * version peut etre proposee ET annoncer ce qu'elle n'a pas : c'est ce que
 * fait `mods` ci-dessous, lu par l'ecran de version et par le tableau
 * d'etat. Le joueur choisit en connaissance de cause au lieu de se demander
 * pourquoi il n'y a qu'une case.
 *
 * `versionsList()` reste appele — pour verifier que Mojang repond — mais
 * son resultat ne peuple toujours pas le choix : trois cents versions dont
 * une seule porte les mods n'est pas un choix, c'est une liste.
 *
 * Cette phrase a longtemps ete fausse sur les deux points qui comptent.
 * L'appel etait bien fait, mais sa reponse etait JETEE : il ne verifiait
 * donc rien du tout. Et il etait ATTENDU, alors que son resultat ne servait
 * a rien — hors ligne, le minuteur du handler est de vingt secondes, et la
 * grille des versions restait vide pendant tout ce temps au demarrage.
 *
 * Voir `loadVersions`, qui le lance sans l'attendre et lit enfin ce qu'il
 * repond.
 */
const VERSIONS = [
  { id: "1.8.9" },
  { id: "1.21.11" },
];

const LOCKED_VERSION = VERSIONS[0].id;

/**
 * Les mods Oryven fonctionnent-ils sur cette version ?
 *
 * Chaque entree ci-dessus portait un champ `mods`, ecrit a la main. Celui de
 * la 1.21.11 valait false, avec un commentaire expliquant que le jar cible
 * les mappings de la 1.8.9 et ne se chargerait pas. C'etait vrai — jusqu'a
 * ce qu'un jar 1.21.11 soit construit, livre et installe. Personne n'est
 * revenu corriger le champ : le tableau d'etat a donc continue d'annoncer
 * « Mods EverGreen : indisponibles » sur une version ou ils tournaient, avec
 * une note d'explication devenue fausse.
 *
 * La reponse vient desormais de la table du coeur, celle-la meme qui dit
 * quels mods chaque version porte. Une version absente de la table n'a pas
 * nos mods ; une table vide — le pont a echoue — ne permet de conclure ni
 * dans un sens ni dans l'autre, d'ou `null` plutot qu'un `false` qui
 * mentirait aussi surement que l'ancien champ.
 */
function modsSurVersion(id) {
  if (!MODS_VERSIONS || Object.keys(MODS_VERSIONS).length === 0) return null;
  const t = MODS_VERSIONS[id];
  return !!(t && t.connue);
}

async function loadVersions() {
  /* Lance, PAS attendu.

     Son resultat ne peuple pas la grille — celle-ci est en dur, et pour de
     bonnes raisons (voir VERSIONS). L'attendre ne retardait donc que
     l'affichage, jusqu'a vingt secondes quand Mojang ne repond pas : le
     minuteur du handler. Vingt secondes d'ecran vide pour une reponse dont
     on ne fait rien.

     Mais on en fait quelque chose, desormais : savoir que Mojang est
     injoignable AVANT de cliquer sur Jouer vaut mieux que de l'apprendre au
     milieu d'un telechargement. C'est ce que le commentaire de VERSIONS
     promettait depuis le debut, sans que personne ne lise la reponse. */
  eg.versionsList()
    .then((r) => {
      if (r && r.ok === true) return;
      notify("Mojang injoignable",
             "La liste officielle des versions n'a pas repondu. Le jeu peut "
             + "refuser de se telecharger ; les versions deja installees "
             + "restent jouables.",
             "bad");
    })
    .catch(() => { /* deja signale par le then ; rien a ajouter ici */ });

  allVersions = VERSIONS.map((v) => v.id);

  /* On garde le choix precedent s'il est encore propose ; sinon on retombe
     sur celle qui porte les mods, qui est le mode nominal du client. */
  const connu = allVersions.includes(cfg.lastVersion) ? cfg.lastVersion : LOCKED_VERSION;
  picked = connu;
  if (cfg.lastVersion !== connu) await eg.cfgSet({ lastVersion: connu });

  buildVersionGrid();
  renderVersionInfo();
  refreshLaunch();

  /* L'ecran Mods depend de la version : il a ete peint une premiere fois au
     demarrage, avant que `picked` ne soit connue, donc sans filtre. Sans ce
     second passage il garderait cet etat neutre jusqu'au premier changement
     de version — c'est-a-dire, pour la plupart des joueurs, toujours. */
  renderMods();
  renderBoard();
}

/* -------------------------------------------------------------------------
   Lancement
   ------------------------------------------------------------------------- */

/** Mode leger : tant qu'une partie tourne, le launcher ne dessine plus d'animation de fond et releve moins souvent. */
function majModeLeger() {
  document.body.classList.toggle("en-jeu", partiesOuvertes > 0);
  majVideoAccueil();
}

function refreshLaunch() {
  majModeLeger();
  const era = picked ? eraOf(majorOf(picked)) : null;

  /* Le TITRE de la carte est la version entiere, pas son numero majeur.
     Il affichait \u00ab 1.8 \u00bb en grand et \u00ab Nostalgie \u00b7 1.8.9 \u00bb en petit a
     cote : le chiffre qui decide \u2014 le 9 \u2014 etait dans la ligne discrete,
     et celui qui ne decide de rien occupait toute la carte. */
  $("vcNum").textContent = picked ? "Minecraft " + picked : "Aucune version";

  /* La pastille porte l'EPOQUE, qui est ce que le numero ne dit pas.
     Sans version retenue elle redevient l'invitation a en choisir une. */
  $("vcName").textContent = picked
    ? picked + (era ? " · " + era.n : "")
    : "Choisir une version";

  /* Le carre de la pastille montre l'image de la version, la meme que sur
     sa carte ; sans image connue, il reste le bloc d'herbe. */
  const ic = document.querySelector("#verChip .vc-ic");
  if (ic) {
    const m = picked ? majorOf(picked) : "";
    ic.classList.toggle("v-1-8", m === "1.8");
    ic.classList.toggle("v-1-21", m === "1.21");
  }

  const btn = $("launchBtn");
  const hasAccount = !!(cfg.account && cfg.account.name);

  if (running) {
    btn.disabled = true;
    $("launchSub").textContent = "Lancement en cours";
  } else if (!picked) {
    btn.disabled = true;
    $("launchSub").textContent = "Selectionne une version";
  } else if (!hasAccount) {
    btn.disabled = true;
    $("launchSub").textContent = "Connecte un compte pour jouer";
  } else {
    btn.disabled = false;
    $("launchSub").textContent = partiesOuvertes > 0
      ? (partiesOuvertes === 1 ? "1 partie ouverte" : partiesOuvertes + " parties ouvertes")
        + " \u00b7 en lancer une autre"
      : "Pret \u00b7 " + picked;
  }

  /* Le nombre de mods actifs a eu sa pastille ici, a cote du bouton. Elle
     a ete retiree pour deux raisons, et la seconde a failli co\u00fbter cher :

     1. la bande d'etat de la carte le dit deja, AVEC son denominateur
        (\u00ab 9 / 42 \u00bb plutot que \u00ab 9 mods actifs \u00bb) ;
     2. pour l'ecrire, il fallait appeler `modCount()`, qui lit le catalogue
        et la table des versions \u2014 deux valeurs qui viennent du pont. Une
        table incomplete le faisait lever ICI, au milieu de `refreshLaunch`,
        AVANT la ligne qui reactive le bouton : la carte annoncait
        \u00ab Minecraft 1.8.9 \u00bb pendant que le bouton restait grise sur
        \u00ab Selectionne une version \u00bb. Une pastille rendait le jeu
        injouable.

     `renderBoard` appelle le meme compteur, mais lui ne touche a aucune
     commande : s'il echoue, une bande reste vide et le jeu part quand
     meme. Ce qui decore n'a pas a passer avant ce qui lance. */
}

$("verChip").addEventListener("click", () => go("versions"));

/* Licence revoquee pendant la partie : le processus principal a ferme le jeu.
   On le dit, et on remonte le barrage de licence qui interdit de relancer. */
if (eg.onLicenceRevoquee) {
  eg.onLicenceRevoquee((d) => {
    running = false;
    partiesOuvertes = 0;
    refreshLaunch();
    $("killBtn").hidden = true;
    notify("Licence invalide", (d && d.message) || "Ta licence n'est plus valide : la partie a ete fermee.", "bad");
    pushLog((d && d.message) || "Licence revoquee : la partie a ete fermee.", "err");
    checkLicenceGate();
  });
}

/* Mise a jour obligatoire (deux versions de retard ou plus) : le bouton Jouer
   est refuse par le processus principal ; on explique et on propose de mettre
   a jour, sans autre issue. */
function afficherMajObligatoire(r) {
  notify("Mise a jour obligatoire",
    "Votre version du launcher est trop ancienne. Veuillez installer la derniere version pour continuer.", "bad");
  afficherBandeauMaj({
    courante: r.courante, derniere: r.derniere, obsolete: true, aJour: false,
    url: r.url || "", notes: "",
  });
  const b = $("majBandeau");
  if (b) b.hidden = false;
}

$("launchBtn").addEventListener("click", async () => {
  if (!picked || running) return;

  running = true;
  refreshLaunch();
  $("prog").hidden = false;
  $("killBtn").hidden = false;
  setProgress(0, "Preparation...");
  pushLog("Lancement de Minecraft " + picked + "…", "sys");

  /* Un appel qui LEVE (pont rompu, handler qui jette) laissait `running` a
     vrai : le bouton restait grise sur « Partie en cours » jusqu'au
     redemarrage du launcher. Il passe desormais par la meme sortie qu'un
     refus. */
  let r;
  try { r = await eg.gameLaunch(picked); }
  catch (e) { r = { ok: false, error: "Lancement impossible : " + ((e && e.message) || e) }; }
  if (r && r.licenceRequise) {
    notify("Licence requise",
      "Ce compte Minecraft n'est pas autorise a utiliser votre licence actuelle. "
      + "Seul le compte autorise par votre licence peut lancer le jeu.", "bad");
  }
  running = false;
  if (r && r.integrite) {
    notify("Launcher modifie",
      "Des fichiers du launcher ont ete modifies. Pour des raisons de "
      + "securite, le jeu ne peut pas demarrer. Reinstalle Oryven Client "
      + "depuis le site officiel.", "bad");
  }
  if (r && r.majObligatoire) afficherMajObligatoire(r);
  if (!r || !r.ok) {
    refreshLaunch();
    $("killBtn").hidden = partiesOuvertes === 0;
    setProgress(0, r && r.error ? r.error : "Lancement impossible.");
    pushLog(r && r.error ? r.error : "Lancement impossible.", "err");
    return;
  }
  /* Le jeu tourne : le bouton se rouvre pour une autre instance. */
  partiesOuvertes++;
  refreshLaunch();
});

$("killBtn").addEventListener("click", async () => {
  /* La reponse dit si le processus a VRAIMENT ete tue : le handler rend
     { ok: false } quand il n'y a aucun processus, et quand .kill() leve.
     Le journal annoncait « Arret force demande » dans tous les cas — y
     compris quand le jeu continuait de tourner. */
  const r = await eg.gameKill().catch((e) => ({ ok: false, error: String(e) }));
  if (r && r.ok === true) {
    pushLog("Arret force demande.", "sys");
  } else {
    pushLog("Arret force IMPOSSIBLE" + ((r && r.error) ? " : " + r.error
            : " — aucun processus de jeu en cours."), "err");
  }
});

function setProgress(pct, label) {
  $("progFill").style.width = Math.max(0, Math.min(100, pct)) + "%";
  $("progLabel").textContent = label || "";
}

eg.onGameProgress((p) => {
  setProgress(p.pct || 0, p.label || "");
  if (p.label) pushLog(p.label, "sys");
});

eg.onGameLog((line) => pushLog(line, /error|exception|severe/i.test(line) ? "err" : ""));

eg.onGameExit((e) => {
  /* Le launcher dit combien il en reste ; a defaut, on decompte. */
  partiesOuvertes = e && Number.isInteger(e.restantes) ? e.restantes : Math.max(0, partiesOuvertes - 1);
  refreshLaunch();
  $("killBtn").hidden = partiesOuvertes === 0 && !running;
  const code = e && typeof e.code === "number" ? e.code : "?";
  setProgress(0, code === 0 ? "Partie terminee." : "Le jeu s'est ferme (code " + code + ").");
  pushLog("Fin de la partie. Code de sortie : " + code, code === 0 ? "sys" : "err");
});

/* Le jeu a ete arrete parce que le dossier mods a change en cours de partie.
 *
 * Ce message compte autant que l'arret lui-meme : sans lui, le joueur voit
 * un plantage. Et la cause est souvent innocente — un antivirus qui met un
 * jar en quarantaine, un gestionnaire de mods lance a cote — donc le
 * message nomme les fichiers plutot que d'accuser. */
eg.onModsAnomalie((d) => {
  partiesOuvertes = 0;
  refreshLaunch();
  $("killBtn").hidden = true;
  setProgress(0, "Partie arretee : le dossier mods a change.");

  pushLog("SECURITE — le dossier mods a change pendant la partie, le jeu a ete arrete.", "err");
  if (d && d.resume) pushLog("  " + d.resume, "err");
  pushLog("  Si tu n'as rien fait, verifie ton antivirus ou un gestionnaire de mods "
          + "ouvert a cote.", "sys");

  notify("Partie arretee",
         "Le dossier mods a change pendant la partie. Detail dans le Journal.", "bad");
});

/* Resynchronisation du coffre decidee par le serveur.
 *
 * Une piece retiree par l'administration disparaissait de la base sans que
 * l'interface en sache rien : elle restait affichee comme acquise, et
 * equipable. On previent, et on redessine ce qui est visible.
 *
 * On ne previent QUE pour les retraits : un ajout est une bonne nouvelle qui
 * se voit d'elle-meme dans la boutique, alors qu'une disparition sans
 * explication passe pour un bogue.
 *
 * DEUX causes, et il a longtemps fallu qu'une seule serve pour les deux.
 * Ce message disait « retiree de ton coffre par l'administration » pour
 * toute piece absente du serveur — y compris pour une piece achetee HORS
 * LIGNE, que le serveur n'a jamais connue et que personne n'a retiree. Le
 * launcher accusait un tiers innocent d'un changement de mode, devant le
 * joueur. Les deux cas arrivent desormais separes, et chacun est dit pour
 * ce qu'il est. */
eg.onCosmetiquesResync((d) => {
  const retirees = (d && d.retirees) || [];
  if (retirees.length) {
    notify("Coffre mis a jour",
      retirees.length + (retirees.length > 1 ? " pieces ont" : " piece a")
      + " ete retiree" + (retirees.length > 1 ? "s" : "")
      + " de ton coffre par l'administration.", "bad");
    pushLog("Coffre resynchronise : " + retirees.length + " retrait(s) — "
      + retirees.join(", "), "bad");
  }

  /* Achats hors ligne effaces par la premiere synchronisation du compte.
   *
   * Ce n'est pas une sanction et ce n'est la faute de personne : le compte
   * fait foi, et ces pieces n'y ont jamais ete inscrites. On le dit, et on
   * dit aussi que les coins ont ete rendus — sans quoi le joueur compte la
   * perte deux fois. */
  const horsLigne = (d && d.horsLigne) || [];
  if (horsLigne.length) {
    const rendu = horsLigne.reduce((s, x) => s + ((x && x.rembourse) || 0), 0);
    notify("Coffre aligne sur ton compte",
      horsLigne.length + (horsLigne.length > 1 ? " pieces achetees" : " piece achetee")
      + " hors ligne " + (horsLigne.length > 1 ? "ne sont" : "n'est")
      + " pas rattachee" + (horsLigne.length > 1 ? "s" : "") + " a ton compte."
      + (rendu > 0 ? " " + fmtCoins(rendu)
                     + " Ory Coins rendus a ton portefeuille hors ligne." : ""));
    pushLog("Achats hors ligne non rattaches au compte : "
      + horsLigne.map((x) => x && x.id).join(", ")
      + " — " + rendu + " OC rendus au portefeuille hors ligne.", "sys");
  }

  /* Redessiner seulement l'ecran regarde : refaire la boutique alors que le
     joueur est sur le Journal ne sert a rien et coute 380 cartes. */
  const vue = currentView();
  if (vue === "shop") renderShop();
  if (typeof ensureLockerViewer === "function" && vue === "shop") ensureLockerViewer();
});

/* -------------------------------------------------------------------------
   Journal
   ------------------------------------------------------------------------- */

const LOG_MAX = 500;

/* =========================================================================
   Journal
   =========================================================================

   Les lignes vivent desormais dans un TABLEAU, et le document n'en montre
   qu'une vue.

   Elles etaient ecrites directement dans le document, ce qui rendait tout le
   reste impossible : on ne peut pas filtrer, chercher ni recompter ce qu'on
   n'a pas garde. Le mur de lignes n'avait aucune prise — et c'est pourtant
   le seul endroit ou regarder quand quelque chose se passe mal.

   Le modele est borne a LOG_MAX : un telechargement y ecrit deux mille
   lignes en une minute, et garder tout ferait grossir la page sans fin. */

const lignes = [];

/* Les trois familles, et ce qui les distingue :
     err   ce qui a echoue — toujours visible par defaut
     game  la sortie brute du jeu, de loin la plus volumineuse
     sys   ce que le launcher dit de lui-meme */
const filtres = { sys: true, game: true, err: true };
let recherche = "";

/** La famille d'une ligne, a partir de sa classe d'affichage. */
function familleDe(kind) {
  if (kind === "err" || kind === "bad") return "err";
  if (kind === "sys") return "sys";
  return "game";
}

function pushLog(line, kind) {
  const t = new Date();
  lignes.push({
    t: String(t.getHours()).padStart(2, "0") + ":"
     + String(t.getMinutes()).padStart(2, "0") + ":"
     + String(t.getSeconds()).padStart(2, "0"),
    m: String(line),
    kind: kind || "",
    famille: familleDe(kind),
  });
  while (lignes.length > LOG_MAX) lignes.shift();

  planifierJournal();
}

/* Un repeint par image, et seulement quand le Journal est regarde.
 *
 * Chaque ligne recue repeignait les cinq cents dernieres : au lancement, le
 * jeu en ecrit des centaines par seconde, et l'interface saccadait pour
 * redessiner un ecran que personne ne regardait. Les lignes s'accumulent
 * dans le modele ; `go("journal")` repeint a l'ouverture. */
let journalPlanifie = 0;

function planifierJournal() {
  if (journalPlanifie) return;
  if (currentView() !== "journal") return;
  journalPlanifie = requestAnimationFrame(() => {
    journalPlanifie = 0;
    peindreJournal();
  });
}

/** Vrai si la ligne passe les filtres et la recherche. */
function ligneVisible(l) {
  if (!filtres[l.famille]) return false;
  if (!recherche) return true;
  return l.m.toLowerCase().includes(recherche);
}

/**
 * Pose la ligne, en surlignant ce qui correspond a la recherche.
 *
 * Le texte est decoupe et repose par morceaux plutot qu'injecte en HTML :
 * une ligne de journal contient ce que le jeu a bien voulu ecrire, y compris
 * des chevrons, et la passer en innerHTML ferait de cette page un endroit ou
 * du contenu exterieur s'execute.
 */
function poserTexte(cible, texte) {
  if (!recherche) {
    cible.textContent = texte;
    return;
  }

  const bas = texte.toLowerCase();
  let i = 0, j;
  while ((j = bas.indexOf(recherche, i)) !== -1) {
    if (j > i) cible.appendChild(document.createTextNode(texte.slice(i, j)));
    cible.appendChild(el("mark", "log-hit", texte.slice(j, j + recherche.length)));
    i = j + recherche.length;
  }
  if (i < texte.length) cible.appendChild(document.createTextNode(texte.slice(i)));
}

function peindreJournal() {
  const box = $("console");
  if (!box) return;

  /* Suivre le flux TANT QU'ON EST EN BAS. Descendre de force pendant qu'on
     lit une trace plus haut arracherait la page des mains. */
  const enBas = box.scrollHeight - box.scrollTop - box.clientHeight < 40;

  box.textContent = "";
  const visibles = lignes.filter(ligneVisible);

  for (const l of visibles) {
    const row = el("div", "log" + (l.kind ? " " + l.kind : ""));
    row.appendChild(el("span", "log-t", l.t));
    const m = el("span", "log-m");
    poserTexte(m, l.m);
    row.appendChild(m);
    box.appendChild(row);
  }

  if (!visibles.length) {
    const vide = el("p", "jr-vide");
    vide.textContent = lignes.length
      ? "Aucune ligne ne correspond. " + lignes.length + " masquee(s) par les filtres."
      : "Rien pour l'instant. Le journal se remplit au lancement du jeu.";
    box.appendChild(vide);
  }

  const c = $("logCount");
  if (c) {
    c.textContent = visibles.length === lignes.length
      ? lignes.length + (lignes.length > 1 ? " lignes" : " ligne")
      : visibles.length + " sur " + lignes.length;
  }

  const live = $("logLive");
  if (live) live.classList.toggle("off", !enBas);

  if (enBas) box.scrollTop = box.scrollHeight;
}

/* --- La barre --- */

$("logSearch").addEventListener("input", () => {
  recherche = $("logSearch").value.trim().toLowerCase();
  $("logSearchClear").hidden = recherche.length === 0;
  peindreJournal();
});

$("logSearchClear").addEventListener("click", () => {
  $("logSearch").value = "";
  recherche = "";
  $("logSearchClear").hidden = true;
  peindreJournal();
  $("logSearch").focus();
});

document.querySelectorAll(".jr-lvl").forEach((b) => {
  b.addEventListener("click", () => {
    const n = b.dataset.niveau;
    filtres[n] = !filtres[n];
    b.classList.toggle("on", filtres[n]);
    peindreJournal();
  });
});

$("logDense").addEventListener("click", () => {
  const on = $("console").classList.toggle("dense");
  $("logDense").classList.toggle("on", on);
});

$("logWrap").addEventListener("click", () => {
  const on = $("console").classList.toggle("wrap");
  $("logWrap").classList.toggle("on", on);
});

$("logCopy").addEventListener("click", async () => {
  /* Ce qui est AFFICHE, filtres compris : on copie pour coller ailleurs, et
     recopier deux mille lignes quand on en regarde douze n'aide personne. */
  const texte = lignes.filter(ligneVisible).map((l) => l.t + "  " + l.m).join("\n");
  if (!texte) { notify("Rien a copier", "Le journal est vide.", "bad"); return; }
  try {
    await navigator.clipboard.writeText(texte);
    notify("Journal copie", texte.split("\n").length + " ligne(s).");
  } catch {
    notify("Copie impossible", "Le presse-papiers a refuse.", "bad");
  }
});

$("logFolder").addEventListener("click", async () => {
  const r = await eg.ouvrirDossier("journaux");
  if (!r || !r.ok) {
    notify("Dossier introuvable",
           (r && r.error) || "Le dossier des journaux n'existe pas encore.", "bad");
  }
});

$("logClear").addEventListener("click", () => {
  lignes.length = 0;
  peindreJournal();
});

/* Le compteur et l'etat vide sont justes des le premier affichage, sans
   attendre la premiere ligne. */
peindreJournal();

/* -------------------------------------------------------------------------
   Mods
   ------------------------------------------------------------------------- */

/**
 * La barre de profils de mods.
 *
 * Un profil est une PHOTO des reglages : les bascules et la disposition,
 * rien d'autre. Ni le compte, ni la version, ni le dossier de jeu — ce sont
 * des reglages du launcher, pas une facon de jouer, et les emporter ferait
 * qu'appliquer « PvP » changerait de compte.
 *
 * Le compte affiche est celui des mods ACTIFS, pas le nombre de clefs : une
 * carte peut porter quarante entrees dont deux a true, et annoncer « 40 »
 * serait un chiffre faux au moment precis ou il sert a choisir.
 */
/**
 * Numerote les demandes de rendu, pour qu'une reponse perimee n'ecrive pas.
 *
 * Le defaut qu'il ferme : un rendu qui vide sa boite AVANT d'attendre ne se
 * protege de rien. Deux appels rapproches vident chacun la boite, puis
 * ajoutent chacun leurs elements dans la meme boite deja videe — et
 * l'affichage double. `renderProfilsMods` montrait six pastilles pour deux
 * profils.
 *
 * Le vidage reste ou il est : il donne au joueur le signe immediat que
 * quelque chose se recharge. C'est l'ECRITURE qui est gardee.
 *
 * Une seule implementation pour toutes les vues : cinq copies d'un meme
 * compteur seraient cinq occasions de diverger, et c'est exactement la
 * lecon des neuf viseurs.
 *
 *     const encoreMoi = nouvelleDemande("java");
 *     const st = await lireQuelqueChose();
 *     if (!encoreMoi()) return;        // une demande plus recente a pris la main
 */
const _demandes = new Map();
function nouvelleDemande(cle) {
  const n = (_demandes.get(cle) || 0) + 1;
  _demandes.set(cle, n);
  return () => _demandes.get(cle) === n;
}
/* Numero de la derniere demande de rendu des profils.

   Le vidage avait lieu AVANT l'attente, ce qui ne protege de rien : deux
   appels rapproches vidaient chacun la boite, puis ajoutaient chacun leurs
   pastilles dans la meme boite deja videe — six pastilles pour deux
   profils. Le defaut etait latent, il suffisait que deux rendus se
   croisent ; il est devenu systematique au demarrage le jour ou
   `loadVersions` a cesse d'attendre Mojang, parce que la sequence
   d'initialisation s'est resserree.

   On numerote donc les demandes : seule la derniere a le droit d'ecrire. */
let generationProfilsMods = 0;

async function renderProfilsMods() {
  const box = $("modProfils");
  if (!box) return;

  const moi = ++generationProfilsMods;

  let etat;
  try {
    etat = await eg.modsProfils();
  } catch {
    /* Le pont a echoue : pas de barre, plutot qu'une barre vide qu'on
       prendrait pour « aucun profil ». */
    if (moi === generationProfilsMods) box.textContent = "";
    return;
  }

  /* Une demande plus recente est partie pendant l'attente : c'est elle qui
     a raison, et ecrire ici reviendrait a afficher une reponse perimee
     par-dessus — ou a cote de — la bonne. */
  if (moi !== generationProfilsMods) return;

  box.textContent = "";
  if (!etat || !Array.isArray(etat.profils)) return;

  const lead = el("span", "modprofils-lead", "Profils");
  box.appendChild(lead);

  etat.profils.forEach((p) => {
    const actif = p.nom === etat.actif;
    const chip = el("button", "profil" + (actif ? " on" : ""));
    chip.appendChild(el("span", "profil-nom", p.nom));
    chip.appendChild(el("span", "profil-n", String(p.actifs)));
    chip.title = p.actifs + " mod(s) actif(s), " + p.places + " bloc(s) places";

    chip.addEventListener("click", async () => {
      const r = await eg.modsProfilApply(p.nom);
      if (!r || !r.ok) {
        notify("Profil", (r && r.error) || "Application impossible.", "bad");
        return;
      }
      /* La configuration a change cote launcher : on la relit plutot que de
         deviner ce qu'elle contient. Deviner, c'est afficher un etat qui
         n'est pas celui du fichier. */
      cfg = await eg.cfgGet();
      renderMods();
      renderBoard();
      notify("Profil applique", p.nom + " · " + p.actifs + " mod(s) actif(s)");
    });

    /* Le clic droit supprime : un bouton de suppression par profil
       encombrerait une barre qu'on parcourt du regard, et supprimer est un
       geste rare. */
    chip.addEventListener("contextmenu", async (e) => {
      e.preventDefault();
      const oui = await demanderConfirmation("Supprimer le profil",
        "« " + p.nom + " » sera oublie. Les reglages en cours ne changent pas.");
      if (!oui) return;
      const r = await eg.modsProfilDelete(p.nom);
      if (r && r.ok) renderProfilsMods();
    });

    box.appendChild(chip);
  });

  const ajout = el("button", "profil ghost", "+ Enregistrer");
  ajout.title = "Enregistre les reglages actuels sous un nom";
  ajout.addEventListener("click", async () => {
    const nom = await demanderTexte("Nom du profil",
      "Les mods coches et la disposition du HUD sont enregistres.", etat.actif || "");
    if (!nom) return;
    const r = await eg.modsProfilSave(nom);
    if (!r || !r.ok) {
      notify("Profil", (r && r.error) || "Enregistrement impossible.", "bad");
      return;
    }
    renderProfilsMods();
    notify("Profil enregistre", r.nom);
  });
  box.appendChild(ajout);
}

function renderMods() {
  const box = $("modBody");
  box.textContent = "";

  /* La barre de profils se repeint avec la liste : appliquer un profil
     change les cases, et une barre qui garderait l'ancien actif contredirait
     ce qu'on voit juste en dessous. */
  renderProfilsMods();

  /* Dire de QUELLE version on parle.
   *
   * Les cartes changent d'une version a l'autre — forcees ici, absentes la.
   * Sans cette ligne, la page se reorganisait en silence apres un changement
   * de version, ce qui ressemble a un bug bien plus qu'a une explication. */
  const etat = modsDeLaVersion();
  const lead = $("modLead");
  if (lead) {
    lead.textContent = etat.connue
      ? "Modules de confort et d'affichage pour la " + picked + " · "
        + etat.reglables.length + " reglables, " + etat.permanents.length
        + " toujours actifs. Aucun mod de triche."
      : "Modules de confort et d'affichage. Aucun mod de triche.";
  }

  /* UNE TABLE, plus des cartes par categorie.
   *
   * Les mods etaient des cartes rangees sous des titres de groupe : on les
   * regardait, on ne les gerait pas. Ce sont maintenant des lignes, avec la
   * categorie et les versions de Minecraft ou le mod tourne en colonnes, et
   * une recherche et quatre filtres au-dessus. Chaque ligne reste un
   * button.mod : l'interrupteur se clique sur toute la ligne, au clavier
   * comme a la souris.
   *
   * Les mods forces sur CETTE version n'apparaissent pas du tout, plutot
   * qu'une ligne verrouillee qu'on pourrait confondre avec un reglage. */
  const lignes = [];
  MOD_CATALOG.forEach((group) => {
    group.items.filter((m) => !estPermanent(m.id)).forEach((m) => {
      /* DEUX raisons de ne pas etre reglable, et le joueur doit savoir
         laquelle : un mod inerte le restera sur toutes les versions, un mod
         absent de cet arbre-ci marche peut-etre sur l'autre. */
      const absent = estAbsent(m.id);
      const unavailable = absent || estSansEffet(m.id);
      const on = !unavailable && !!(cfg.mods && cfg.mods[m.id]);
      lignes.push({ m, cat: group.cat, absent, unavailable, on });
    });
  });

  const compte = {
    tous: lignes.length,
    actifs: lignes.filter((l) => l.on).length,
    inactifs: lignes.filter((l) => !l.on && !l.unavailable).length,
    indispo: lignes.filter((l) => l.unavailable).length,
  };
  $("modNTous").textContent = compte.tous;
  $("modNActifs").textContent = compte.actifs;
  $("modNInactifs").textContent = compte.inactifs;
  $("modNIndispo").textContent = compte.indispo;
  document.querySelectorAll("#modFiltre [data-filtre]").forEach((b) =>
    b.classList.toggle("on", b.dataset.filtre === modFiltre));

  const q = sansAccents(modRecherche);
  const montrees = lignes.filter((l) => {
    if (modFiltre === "actifs" && !l.on) return false;
    if (modFiltre === "inactifs" && (l.on || l.unavailable)) return false;
    if (modFiltre === "indispo" && !l.unavailable) return false;
    if (!q) return true;
    return sansAccents(l.m.n + " " + l.m.d + " " + l.cat).includes(q);
  });

  if (!montrees.length) {
    box.appendChild(el("p", "mod-vide", q
      ? "Aucun mod ne correspond a \u00AB " + modRecherche + " \u00BB."
      : "Aucun mod dans ce filtre."));
  }

  montrees.forEach(({ m, cat, absent, unavailable, on }) => {
    const card = el("button", "mod" + (on ? " on" : "") + (unavailable ? " unavailable" : ""));
    card.appendChild(el("span", "mod-box"));

    const body = el("span", "mod-main");
    const name = el("span", "mod-name");
    name.appendChild(el("span", null, m.n));
    if (m.star) name.appendChild(el("span", "mod-star", "\u25C6"));
    body.appendChild(name);
    body.appendChild(el("span", "mod-desc", m.d));
    card.appendChild(body);

    card.appendChild(el("span", "mod-cat", cat));

    /* La colonne Minecraft dit OU le mod tourne, version par version, et
       pourquoi il ne tourne pas ici quand c'est le cas. */
    const mc = el("span", "mod-mc");
    if (unavailable) {
      mc.appendChild(el("span", "mod-unavailable",
        absent ? "Pas disponible en " + picked
               : "Sans effet : ce mod ne fait rien pour l'instant"));
    } else {
      const ou = versionsDuMod(m.id);
      mc.textContent = ou.length ? ou.join(" \u00B7 ") : "\u2014";
    }
    card.appendChild(mc);

    if (unavailable) {
      // Un mod indisponible n'a rien a activer : une ligne cliquable
      // sans effet est pire qu'une ligne inerte qui dit pourquoi.
      card.disabled = true;
    } else {
      card.addEventListener("click", async () => {
        cfg.mods = cfg.mods || {};
        cfg.mods[m.id] = !cfg.mods[m.id];
        card.classList.toggle("on", cfg.mods[m.id]);
        await enregistrerMods();
        updateTally();
        renderBoard();
        /* Sous un filtre Actifs ou Inactifs, la ligne vient de changer de
           camp : on repeint pour qu'elle quitte la liste et que les
           compteurs suivent. */
        if (modFiltre !== "tous") renderMods();
        else majComptesMods();
      });
    }

    box.appendChild(card);
  });

  updateTally();
}

let modFiltre = "tous";
let modRecherche = "";

function sansAccents(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036F]/g, "").toLowerCase().trim();
}

/** Les versions de Minecraft ou ce mod tourne vraiment (ni absent, ni inerte). */
function versionsDuMod(id) {
  return Object.keys(MODS_VERSIONS)
    .filter((v) => {
      const t = MODS_VERSIONS[v];
      return t && Array.isArray(t.mods) && t.mods.includes(id)
        && !(t.sansEffet || []).includes(id);
    })
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/* Apres un clic sous le filtre Tous : seuls les compteurs changent. */
function majComptesMods() {
  const boutons = [...document.querySelectorAll("#modBody .mod")];
  const actifs = boutons.filter((b) => b.classList.contains("on")).length;
  const indispo = boutons.filter((b) => b.classList.contains("unavailable")).length;
  $("modNActifs").textContent = actifs;
  $("modNInactifs").textContent = boutons.length - actifs - indispo;
}

$("modSearch").addEventListener("input", (e) => {
  modRecherche = e.target.value.slice(0, 40);
  renderMods();
});
$("modFiltre").addEventListener("click", (e) => {
  const b = e.target.closest("[data-filtre]");
  if (!b) return;
  modFiltre = b.dataset.filtre;
  renderMods();
});

function updateTally() {
  $("modTally").textContent = modCount() + " actif" + (modCount() > 1 ? "s" : "");
}

/**
 * Enregistre l etat des mods et SE RECALE sur ce que le main a retenu.
 *
 * `cfg-set` filtre en silence : il ne garde que des booleens, des noms de
 * moins de 64 caracteres, et au plus deux cents entrees. La reponse porte
 * l etat reel — la jeter laissait l ecran afficher un etat que le disque
 * ne portait pas.
 *
 * Les trois boutons passent par ici plutot que de recopier la meme ligne :
 * trois copies d un meme geste sont trois occasions de diverger.
 */
async function enregistrerMods() {
  const apres = await eg.cfgSet({ mods: cfg.mods });
  if (apres && apres.mods && typeof apres.mods === "object") cfg.mods = apres.mods;
}
$("modReco").addEventListener("click", async () => {
  cfg.mods = cfg.mods || {};
  RECOMMENDED.forEach((k) => { cfg.mods[k] = true; });
  await enregistrerMods();
  renderMods();
  renderBoard();
});

$("modOff").addEventListener("click", async () => {
  cfg.mods = {};
  await enregistrerMods();
  renderMods();
  renderBoard();
});

/* -------------------------------------------------------------------------
   Serveurs
   ------------------------------------------------------------------------- */

function serverRow(addr, res) {
  const row = el("div", "srv");

  const left = el("div");
  left.appendChild(el("div", "srv-addr", addr));
  left.appendChild(el("div", "srv-motd", res && res.ok ? (res.motd || "\u2014") : (res ? res.error : "Mesure...")));
  row.appendChild(left);

  const mid = el("div");
  if (res && res.ok) {
    const ms = res.ping;
    const cls = ms < 60 ? "good" : ms < 160 ? "mid" : "bad";
    mid.appendChild(el("div", "srv-stat " + cls, ms + " ms"));
    if (res.online !== null && res.max !== null) {
      mid.appendChild(el("div", "srv-players", res.online + " / " + res.max + " joueurs"));
    }
  } else {
    mid.appendChild(el("div", "srv-stat" + (res ? " bad" : ""), res ? "hors ligne" : "\u2026"));
  }
  row.appendChild(mid);

  const del = el("button", "srv-del", "\u00d7");
  del.title = "Retirer";
  del.addEventListener("click", async () => {
    cfg.servers = (cfg.servers || []).filter((s) => s !== addr);
    /* La reponse fait foi ici aussi : voir le commentaire de srvAdd. */
    const apres = await eg.cfgSet({ servers: cfg.servers });
    cfg.servers = Array.isArray(apres && apres.servers) ? apres.servers : [];
    renderServers();
  });
  row.appendChild(del);

  return row;
}

async function renderServers() {
  const box = $("srvList");
  box.textContent = "";
  const list = cfg.servers || [];

  if (!list.length) {
    const e = el("div", "empty");
    e.appendChild(el("h3", null, "Aucun serveur"));
    e.appendChild(el("p", null, "Ajoute une adresse ci-dessus. La latence est mesuree depuis ta machine, sans intermediaire."));
    box.appendChild(e);
    return;
  }

  const rows = list.map((addr) => {
    /* Le dernier ping connu, tout de suite : la ligne n'attend plus la
       reponse pour afficher quelque chose. */
    const r = serverRow(addr, pingVu.has(addr) ? pingVu.get(addr) : null);
    box.appendChild(r);
    return { addr, node: r };
  });

  /* Tous les serveurs interroges EN MEME TEMPS. Un par un, dix serveurs
     dont un injoignable faisaient attendre chacun son tour derriere le
     delai du precedent ; chaque ligne se remplit maintenant des que SA
     reponse arrive. */
  await Promise.all(rows.map(async (item) => {
    try {
      const res = await eg.serverPing(item.addr);
      pingVu.set(item.addr, res);
      const fresh = serverRow(item.addr, res);
      if (item.node.parentNode) item.node.replaceWith(fresh);
    } catch { /* laisse l'etat en attente */ }
  }));
}

$("srvAdd").addEventListener("click", async () => {
  const input = $("srvIn");
  const v = input.value.trim();
  if (!v) return;
  cfg.servers = cfg.servers || [];
  if (!cfg.servers.includes(v)) cfg.servers.push(v);

  /* On se recale sur ce que le main a RETENU, pas sur ce qu on lui a
     demande.

     `cfg-set` filtre la liste en silence : il ecarte toute adresse de
     260 caracteres ou plus, et tronque au-dela de la centieme. La
     reponse porte l etat reel — et elle etait jetee. La liste affichait
     donc un serveur que le disque ne portait pas, et il disparaissait au
     lancement suivant sans un mot.

     Meme defaut que l echelle du HUD cote jeu, meme forme : une
     interface qui affirme que tout va bien. */
  const apres = await eg.cfgSet({ servers: cfg.servers });
  cfg.servers = Array.isArray(apres && apres.servers) ? apres.servers : [];

  if (!cfg.servers.includes(v)) {
    notify("Adresse non enregistree",
           v.length >= 260 ? "Elle depasse 260 caracteres."
                           : "La liste est pleine (100 serveurs au maximum).",
           "bad");
  }

  input.value = "";
  renderServers();
});

$("srvIn").addEventListener("keydown", (e) => { if (e.key === "Enter") $("srvAdd").click(); });

/* -------------------------------------------------------------------------
   Amis
   ------------------------------------------------------------------------- */

/* =========================================================================
   Amis
   =========================================================================

   La page empilait quatre sections verticales — demandes recues, demandes
   envoyees, amis, plus un encart d'erreur — dont trois etaient vides la
   plupart du temps. On faisait defiler des titres sans contenu pour
   atteindre une liste de deux lignes, et un ami choisi n'avait nulle part ou
   s'afficher.

   Deux colonnes : la liste a gauche, ce qu'on a choisi a droite. */

/** Onglet courant : "amis", "demandes" ou "groupes". */
let frOnglet = "amis";

/** Relation selectionnee, par identifiant. Null = rien de choisi. */
let frChoisi = null;

/** Derniere reponse du relais, gardee pour redessiner sans rappeler. */
let frDonnees = { friends: [], incoming: [], outgoing: [] };

/** Fond de l'avatar : une couleur derivee du pseudo.
 *
 * La tete du skin reel (Crafatar, autorise par la CSP) se pose PAR-DESSUS
 * quand l'UUID est connu. La couleur reste en dessous : elle s'affiche
 * tout de suite, pendant le chargement, et a la place de la tete si
 * Crafatar ne repond pas. */
function frTeinte(brut) {
  /* Le pseudo vient du relais, tel quel : un nombre ou un objet portant un
     `length` y faisait lever `charCodeAt`, et la liste d'amis (onglet ET
     accueil) s'arretait a la ligne fautive. Attaque du 07/12/2026, voir
     tests/renderer-hostile.test.js. */
  const pseudo = String(brut);
  let h = 0;
  for (let i = 0; i < pseudo.length; i++) h = (h * 31 + pseudo.charCodeAt(i)) % 360;
  return "hsl(" + h + " 26% 32%)";
}

/**
 * L'etat d'un ami, en trois valeurs : « jeu », « launcher », « hors_ligne ».
 * `etat` vient du relais ; `online` seul (relais ancien) veut dire en jeu.
 */
function frEtat(f) {
  if (!f) return "hors_ligne";
  if (f.etat === "jeu" || f.etat === "launcher" || f.etat === "hors_ligne") return f.etat;
  return f.online ? "jeu" : "hors_ligne";
}

/* Classes ecrites en entier, pas par concatenation : les tests de la
   feuille retrouvent ainsi qui porte chaque regle. */
const FR_CLASSES = { jeu: "etat-jeu", launcher: "etat-launcher", hors_ligne: "etat-off" };
function frClasse(f) { return FR_CLASSES[frEtat(f)]; }

/** Rang de tri : en jeu, puis en ligne, puis hors ligne. */
function frRang(f) {
  const e = frEtat(f);
  return e === "jeu" ? 0 : e === "launcher" ? 1 : 2;
}

/** « 40 min », « 2 h 05 » — depuis un horodatage en ms, ou "" s'il manque. */
function frDuree(depuis) {
  if (!Number.isSafeInteger(depuis) || depuis <= 0) return "";
  const min = Math.floor((Date.now() - depuis) / 60000);
  if (min < 1) return "a l'instant";
  if (min < 60) return min + " min";
  const h = Math.floor(min / 60);
  return h + " h " + String(min % 60).padStart(2, "0");
}

/** Libelle court : « En jeu — Minecraft 1.8.9 », « En ligne », « Hors ligne ». */
function frLibelle(f) {
  const e = frEtat(f);
  if (e === "launcher") return "En ligne";
  if (e === "hors_ligne") return "Hors ligne";
  const v = typeof f.version === "string" && /^[0-9A-Za-z._-]{1,24}$/.test(f.version) ? f.version : "";
  return v ? "En jeu — Minecraft " + v : "En jeu";
}

/** Le detail, seulement quand il existe : serveur et duree. */
function frDetail(f) {
  const e = frEtat(f);
  const parts = [];
  if (e === "jeu" && typeof f.serveur === "string" && f.serveur) parts.push("Serveur : " + f.serveur);
  const d = frDuree(f.depuis);
  if (d && e !== "hors_ligne") parts.push((e === "jeu" ? "en jeu depuis " : "connecte depuis ") + d);
  return parts.join(" · ");
}

/** L'adresse de la tete du skin, ou "" si l'UUID n'en est pas un. */
function frTeteUrl(uuid) {
  const brut = String(uuid || "").replace(/-/g, "").toLowerCase();
  return /^[0-9a-f]{32}$/.test(brut)
    ? "https://crafatar.com/avatars/" + brut + "?size=64&overlay" : "";
}

/** La meme tete chez un second fournisseur, si le premier ne repond pas. */
function frTeteSecours(uuid) {
  const brut = String(uuid || "").replace(/-/g, "").toLowerCase();
  return /^[0-9a-f]{32}$/.test(brut) ? "https://mc-heads.net/avatar/" + brut + "/64" : "";
}

/** Une tete de joueur seule, sans pastille : membres de groupe, bulles de chat. */
/** Dessine la tete (visage + couche exterieure) d'une texture de skin 64x64 ou 64x32. */
function frDessinerTete(src, canvas) {
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(src, 8, 8, 8, 8, 0, 0, canvas.width, canvas.height);
  ctx.drawImage(src, 40, 8, 8, 8, 0, 0, canvas.width, canvas.height);
}

function frTete(uuid, pseudo, cls) {
  const face = el("div", cls || "fr-face");
  face.style.background = frTeinte(pseudo || "?");
  const url = frTeteUrl(uuid);
  /* Le vrai skin d'abord (lu chez Mojang par le processus principal). Crafatar
     ne sert plus que de secours : il rendait Alex a tout compte qu'il ne
     connaissait pas. */
  if (url && eg.skinAmi) {
    eg.skinAmi(uuid).then((r) => {
      if (r && r.ok && r.url) {
        const skin = new Image();
        skin.referrerPolicy = "no-referrer";
        skin.onload = () => {
          const c = el("canvas", "fr-tete");
          c.width = 64; c.height = 64;
          frDessinerTete(skin, c);
          face.appendChild(c);
        };
        skin.onerror = () => frTeteSecours2(face, uuid, url);
        skin.src = r.url;
      } else {
        frTeteSecours2(face, uuid, url);
      }
    }).catch(() => frTeteSecours2(face, uuid, url));
    return face;
  }
  if (url) {
    const img = el("img", "fr-tete");
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    /* Un service de skins qui tombe ne doit pas laisser des visages vides :
       un second essai chez un autre fournisseur, puis la pastille coloree. */
    img.addEventListener("error", () => {
      const secours = frTeteSecours(uuid);
      if (secours && img.dataset.secours !== "1") { img.dataset.secours = "1"; img.src = secours; }
      else img.remove();
    });
    img.src = url;
    face.appendChild(img);
  }
  return face;
}

/** La tete par un service tiers, quand Mojang ne rend pas de skin personnalise. */
function frTeteSecours2(face, uuid, url) {
  const img = el("img", "fr-tete");
  img.alt = "";
  img.loading = "lazy";
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  img.addEventListener("error", () => {
    const secours = frTeteSecours(uuid);
    if (secours && img.dataset.secours !== "1") { img.dataset.secours = "1"; img.src = secours; }
    else img.remove();
  });
  img.src = url;
  face.appendChild(img);
}

function frFace(f, gros) {
  const face = frTete(f.other_uuid, f.other_pseudo);
  const etat = frEtat(f);
  const dot = el("span", "fr-dot" + (etat === "jeu" ? " on" : etat === "launcher" ? " ligne" : ""));
  dot.title = frLibelle(f);
  face.appendChild(dot);
  if (gros) face.classList.add("gros");
  return face;
}

/** Ce qu'une relation est, en une ligne. */
function frSousTitre(f, kind) {
  if (kind === "incoming") return "Veut t'ajouter";
  if (kind === "outgoing") return "Demande envoyee";
  return frLibelle(f);
}

function frLigne(f, kind) {
  const row = el("button", "fr-row" + (frChoisi === f.id ? " on" : ""));
  row.appendChild(frFace(f));

  const id = el("div", "fr-id");
  id.appendChild(el("div", "fr-name", f.other_pseudo || "?"));
  const sub = el("div", "fr-sub" + (kind === "friend" ? " " + frClasse(f) : ""),
                 frSousTitre(f, kind));
  id.appendChild(sub);
  row.appendChild(id);

  /* Messages non lus de cet ami, releves par chatReleve(). */
  const n = kind === "friend" ? chatNonLusDe(f.other_uuid) : 0;
  if (n > 0) {
    const pastille = el("span", "fr-unread", n > 99 ? "99+" : String(n));
    pastille.title = n + (n > 1 ? " messages non lus" : " message non lu");
    row.appendChild(pastille);
  }

  row.addEventListener("click", () => {
    frChoisi = f.id;
    frPeindre();
  });
  return row;
}

/** Les relations de l'onglet courant, dans l'ordre d'affichage. */
function frVisibles() {
  if (frOnglet === "demandes") {
    return [
      ...(frDonnees.incoming || []).map((f) => [f, "incoming"]),
      ...(frDonnees.outgoing || []).map((f) => [f, "outgoing"]),
    ];
  }
  /* Ceux qui jouent d'abord : c'est la seule chose qui change d'une minute a
     l'autre, et donc la seule qu'on vienne regarder. */
  const amis = [...(frDonnees.friends || [])];
  amis.sort((a, b) => frRang(a) - frRang(b)
                   || String(a.other_pseudo || "").localeCompare(String(b.other_pseudo || ""), "fr"));
  return amis.map((f) => [f, "friend"]);
}

function frVide(titre, texte, icone) {
  const box = el("div", "fr-void");
  const ic = el("div", "fr-void-ic");
  ic.textContent = icone || "●";
  box.appendChild(ic);
  box.appendChild(el("h3", null, titre));
  box.appendChild(el("p", null, texte));
  return box;
}

/** Redessine les deux colonnes a partir de `frDonnees`. */
function frPeindre() {
  const nbAmis = (frDonnees.friends || []).length;
  const nbDem = (frDonnees.incoming || []).length + (frDonnees.outgoing || []).length;
  const nbGrp = grpInvitations().length;

  const cAmis = $("frCountAmis"), cDem = $("frCountDem"), cGrp = $("frCountGrp");
  cAmis.textContent = String(nbAmis);
  cAmis.classList.toggle("zero", nbAmis === 0);
  cDem.textContent = String(nbDem);
  cDem.classList.toggle("zero", nbDem === 0);
  /* Groupes : la pastille compte les INVITATIONS, ce qui attend une reponse. */
  cGrp.textContent = String(nbGrp);
  cGrp.classList.toggle("zero", nbGrp === 0);

  for (const [bouton, onglet] of [["frTabAmis", "amis"], ["frTabDem", "demandes"], ["frTabGrp", "groupes"]]) {
    $(bouton).classList.toggle("on", frOnglet === onglet);
    $(bouton).setAttribute("aria-selected", String(frOnglet === onglet));
  }
  $("frSearch").hidden = frOnglet === "groupes";
  $("grpBar").hidden = frOnglet !== "groupes";

  if (frOnglet === "groupes") {
    grpPeindre();
    return;
  }

  const liste = $("frList");
  liste.textContent = "";
  const visibles = frVisibles();

  if (!visibles.length) {
    const vide = el("p", "fr-sub");
    vide.style.padding = "14px 9px";
    vide.textContent = frOnglet === "demandes"
      ? "Aucune demande en attente."
      : "Personne pour l'instant. Ajoute un pseudo ci-dessus.";
    liste.appendChild(vide);
  } else {
    for (const [f, kind] of visibles) liste.appendChild(frLigne(f, kind));
  }

  /* La selection doit survivre a un rafraichissement, mais pas a la
     disparition de ce qu'elle designait : un ami retire laisserait sinon un
     panneau de detail sur quelqu'un qui n'est plus la. */
  const trouve = visibles.find(([f]) => f.id === frChoisi);
  if (!trouve) frChoisi = null;

  frPeindreDetail(trouve || null);
}

function frPeindreDetail(paire) {
  const panneau = $("frDetail");

  /* Meme ami qu'au dernier dessin, conversation ouverte : on ne repeint
     que l'en-tete. Tout repeindre a chaque releve de la liste (15 s)
     viderait le champ de saisie sous les doigts du joueur et ramenerait le
     fil en bas pendant qu'il lit plus haut. */
  if (paire && paire[1] === "friend" && chatAvec && chatAvec.uuid === String(paire[0].other_uuid || "")
      && panneau.querySelector(".chat")) {
    const ancien = panneau.querySelector(".fr-head");
    if (ancien) ancien.replaceWith(frEnTete(paire[0], "friend"));
    chatAvec.pseudo = String(paire[0].other_pseudo || "?");
    return;
  }

  panneau.textContent = "";
  chatFermer();

  if (!paire) {
    panneau.appendChild(frVide(
      "Choisis quelqu'un",
      "Selectionne un ami dans la liste pour discuter avec lui, voir son etat et "
      + "agir sur la relation.", "○"));
    return;
  }

  const [f, kind] = paire;
  panneau.appendChild(frEnTete(f, kind));

  if (kind === "friend") {
    panneau.appendChild(chatOuvrir(f));
    return;
  }

  const body = el("div", "fr-body");
  const note = el("p", "fr-sub");
  note.textContent = kind === "incoming"
    ? "Cette personne demande a t'ajouter. Accepter la fera apparaitre dans "
      + "ta liste, et toi dans la sienne."
    : "Ta demande attend une reponse. Tu peux l'annuler tant qu'elle n'a pas "
      + "ete acceptee.";
  body.appendChild(note);

  const acts = el("div", "fr-acts");
  if (kind === "incoming") {
    const acc = el("button", "btn solid", "Accepter");
    acc.addEventListener("click", () => frAgir(() =>
      eg.friendsRespond({ friendshipId: f.id, action: "accept" }), "Demande acceptee", acc));
    acts.appendChild(acc);

    const ref = el("button", "btn ghost", "Refuser");
    ref.addEventListener("click", () => frAgir(() =>
      eg.friendsRespond({ friendshipId: f.id, action: "decline" }), "Demande refusee", ref));
    acts.appendChild(ref);
  } else {
    const del = el("button", "btn ghost", "Annuler la demande");
    del.addEventListener("click", () => frAgir(() =>
      eg.friendsRemove(f.id), "Demande annulee", del));
    acts.appendChild(del);
  }
  body.appendChild(acts);
  panneau.appendChild(body);
}

/** L'en-tete du detail : tete, pseudo, etat, et pour un ami le bouton Retirer. */
function frEnTete(f, kind) {
  const head = el("div", "fr-head");
  head.appendChild(frFace(f, true));
  const id = el("div", "fr-head-id");
  id.appendChild(el("div", "fr-head-name", f.other_pseudo || "?"));
  id.appendChild(el("div", "fr-head-sub" + (kind === "friend" ? " " + frClasse(f) : ""),
                    frSousTitre(f, kind)));
  const detail = kind === "friend" ? frDetail(f) : "";
  if (detail) id.appendChild(el("div", "fr-head-detail", detail));
  head.appendChild(id);

  if (kind === "friend") {
    const acts = el("div", "fr-acts fr-head-acts");
    const del = el("button", "btn ghost tight", "Retirer");
    del.title = "Retirer de tes amis (la conversation se ferme)";
    del.addEventListener("click", () => frAgir(() => eg.friendsRemove(f.id), "Ami retire", del));
    acts.appendChild(del);
    head.appendChild(acts);
  }
  return head;
}

/* =========================================================================
   Chat prive
   =========================================================================

   Une conversation par ami, ouverte en choisissant l'ami. Tout passe par le
   relais (Noyau/Social.php) : amis acceptes seulement, 500 caracteres. Le
   fil se releve toutes les 10 s tant qu'il est ouvert et visible ; les
   non-lus de tous les amis, toutes les 60 s sinon. Le releve des non-lus
   nourrit aussi les notifications (main.js -> core/Notifications). */

const CHAT_MAX = 500;
const CHAT_RELEVE_OUVERT_MS = 10000;
const CHAT_RELEVE_FERME_MS = 60000;

/** Conversation affichee : { uuid, pseudo, messages, dernier, plusAncien }, ou null. */
let chatAvec = null;
/** uuid -> nombre de messages non lus, au dernier releve. */
let chatNonLus = new Map();
let chatMinuteur = null;
let chatEnvoiEnCours = false;

function chatNonLusDe(uuid) {
  return chatNonLus.get(String(uuid || "").toLowerCase()) || 0;
}

/** `eg.socialOp` absent (pont d'un autre age, banc de test) : le chat se tait. */
async function socialOp(op, donnees) {
  if (typeof eg.socialOp !== "function") return { ok: false, error: "absent" };
  try {
    const r = await eg.socialOp(op, donnees);
    return r && typeof r === "object" ? r : { ok: false };
  } catch (e) {
    return { ok: false, message: e && e.message };
  }
}

function chatFermer() {
  chatAvec = null;
}

/** L'heure d'un message : « 14:05 », ou « 12/12 14:05 » s'il n'est pas d'aujourd'hui. */
function chatHeure(ms) {
  if (!Number.isSafeInteger(ms) || ms <= 0) return "";
  const d = new Date(ms);
  const hm = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  return d.toDateString() === new Date().toDateString()
    ? hm : String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + " " + hm;
}

/** Un message du relais, verifie champ par champ (il vient du reseau). */
function chatPropre(m) {
  if (!m || typeof m !== "object") return null;
  const id = String(m.id || "");
  if (!/^[1-9][0-9]{0,17}$/.test(id)) return null;
  return {
    id, n: Number(id),
    moi: String(m.to || "").toLowerCase() === (chatAvec ? chatAvec.uuid.toLowerCase() : ""),
    texte: String(m.text == null ? "" : m.text).slice(0, CHAT_MAX),
    at: Number.isSafeInteger(m.at) ? m.at : 0,
  };
}

function chatOuvrir(f) {
  chatAvec = {
    uuid: String(f.other_uuid || ""), pseudo: String(f.other_pseudo || "?"),
    messages: [], dernier: null, plusAncien: false,
  };

  const box = el("div", "chat");
  const fil = el("div", "chat-fil");
  fil.id = "chatFil";
  fil.setAttribute("role", "log");
  fil.setAttribute("aria-live", "polite");
  fil.appendChild(el("p", "chat-info", "Chargement de la conversation…"));
  box.appendChild(fil);

  const saisie = el("form", "chat-saisie");
  const champ = el("textarea", "chat-champ");
  champ.id = "chatChamp";
  champ.rows = 1;
  champ.maxLength = CHAT_MAX;
  champ.placeholder = "Ecrire a " + chatAvec.pseudo + "…";
  champ.setAttribute("aria-label", "Message a " + chatAvec.pseudo);
  const compte = el("span", "chat-compte", "0 / " + CHAT_MAX);
  compte.id = "chatCompte";
  const envoyer = el("button", "btn solid", "Envoyer");
  envoyer.type = "submit";
  envoyer.id = "chatEnvoyer";
  saisie.appendChild(champ);
  saisie.appendChild(compte);
  saisie.appendChild(envoyer);
  box.appendChild(saisie);

  champ.addEventListener("input", () => {
    const n = [...champ.value].length;
    compte.textContent = n + " / " + CHAT_MAX;
    compte.classList.toggle("plein", n >= CHAT_MAX);
  });
  /* Entree envoie, Maj+Entree passe a la ligne. */
  champ.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); chatEnvoyer(); }
  });
  saisie.addEventListener("submit", (e) => { e.preventDefault(); chatEnvoyer(); });

  chatCharger(chatAvec.uuid);
  /* Conversation ouverte : le releve passe tout de suite au rythme de 10 s. */
  if (chatMinuteur) chatPlanifier();
  return box;
}

/** Premier chargement, ou la page plus ancienne (`avant` = id du plus ancien affiche). */
async function chatCharger(uuid, avant) {
  const demande = { with_uuid: uuid };
  if (avant) demande.before_id = avant;
  const r = await socialOp("thread", demande);
  if (!chatAvec || chatAvec.uuid !== uuid) return;
  if (r.ok !== true) {
    const fil = $("chatFil");
    if (fil && !chatAvec.messages.length) {
      fil.textContent = "";
      fil.appendChild(el("p", "chat-info erreur", r.message || "Conversation indisponible pour l'instant."));
    }
    return;
  }
  const lus = (Array.isArray(r.messages) ? r.messages : []).map(chatPropre).filter(Boolean);
  const connus = new Set(chatAvec.messages.map((m) => m.id));
  const neufs = lus.filter((m) => !connus.has(m.id));
  chatAvec.messages = [...chatAvec.messages, ...neufs].sort((a, b) => a.n - b.n);
  chatAvec.plusAncien = r.has_more === true;
  const dernier = chatAvec.messages[chatAvec.messages.length - 1];
  chatAvec.dernier = dernier ? dernier.id : null;
  /* Ouvrir la conversation l'a marquee lue cote relais. */
  chatNonLus.delete(uuid.toLowerCase());
  chatPeindreFil(avant ? "garder" : "bas");
  frRepeindrePastilles();
}

/** Releve du fil ouvert : seulement ce qui est arrive apres le dernier message connu. */
async function chatReleveFil() {
  if (!chatAvec || !$("chatFil")) return;
  const uuid = chatAvec.uuid;
  const demande = { with_uuid: uuid };
  if (chatAvec.dernier) demande.after_id = chatAvec.dernier;
  const r = await socialOp("thread", demande);
  if (!chatAvec || chatAvec.uuid !== uuid || r.ok !== true) return;
  const connus = new Set(chatAvec.messages.map((m) => m.id));
  const neufs = (Array.isArray(r.messages) ? r.messages : []).map(chatPropre)
    .filter((m) => m && !connus.has(m.id));
  if (!neufs.length) return;
  chatAvec.messages = [...chatAvec.messages, ...neufs].sort((a, b) => a.n - b.n);
  chatAvec.dernier = chatAvec.messages[chatAvec.messages.length - 1].id;
  chatNonLus.delete(uuid.toLowerCase());
  chatPeindreFil("suivre");
}

/**
 * @param {"bas"|"garder"|"suivre"} defile  bas : tout en bas ; garder : meme
 *   message en vue (page ancienne ajoutee au-dessus) ; suivre : en bas
 *   seulement si l'on y etait deja.
 */
function chatPeindreFil(defile) {
  const fil = $("chatFil");
  if (!fil || !chatAvec) return;
  const etaitEnBas = fil.scrollHeight - fil.scrollTop - fil.clientHeight < 40;
  const hauteurAvant = fil.scrollHeight;
  fil.textContent = "";

  if (chatAvec.plusAncien) {
    const plus = el("button", "chat-plus", "Messages plus anciens");
    plus.type = "button";
    plus.addEventListener("click", () => {
      const premier = chatAvec && chatAvec.messages[0];
      if (premier) { plus.disabled = true; chatCharger(chatAvec.uuid, premier.id); }
    });
    fil.appendChild(plus);
  }

  if (!chatAvec.messages.length) {
    fil.appendChild(el("p", "chat-info",
      "Aucun message pour l'instant. Ecris le premier : " + chatAvec.pseudo + " le verra a sa prochaine ouverture du launcher."));
  }

  let jour = "";
  for (const m of chatAvec.messages) {
    const j = m.at ? new Date(m.at).toDateString() : "";
    if (j && j !== jour) {
      jour = j;
      fil.appendChild(el("div", "chat-jour",
        j === new Date().toDateString() ? "Aujourd'hui"
          : new Date(m.at).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })));
    }
    const bulle = el("div", "chat-msg" + (m.moi ? " moi" : ""));
    /* Le texte d'un ami n'est jamais traduit (voir renderer/i18n.js). */
    const contenu = el("div", "chat-texte", m.texte);
    contenu.setAttribute("data-no-i18n", "");
    bulle.appendChild(contenu);
    bulle.appendChild(el("div", "chat-heure", chatHeure(m.at)));
    fil.appendChild(bulle);
  }

  if (defile === "garder") fil.scrollTop = fil.scrollHeight - hauteurAvant;
  else if (defile === "bas" || etaitEnBas) fil.scrollTop = fil.scrollHeight;
}

async function chatEnvoyer() {
  const champ = $("chatChamp");
  if (!champ || !chatAvec || chatEnvoiEnCours) return;
  const texte = champ.value.trim();
  if (!texte) return;
  if ([...texte].length > CHAT_MAX) {
    notify("Message trop long", CHAT_MAX + " caracteres au plus.", "bad");
    return;
  }
  const uuid = chatAvec.uuid;
  chatEnvoiEnCours = true;
  const bouton = $("chatEnvoyer");
  if (bouton) bouton.disabled = true;
  let r;
  try { r = await socialOp("send", { to_uuid: uuid, text: texte }); }
  finally {
    chatEnvoiEnCours = false;
    if (bouton) bouton.disabled = false;
  }
  if (r.ok !== true) {
    notify("Message non envoye", r.message || "Le relais n'a pas repondu.", "bad");
    return;
  }
  if (!chatAvec || chatAvec.uuid !== uuid) return;
  champ.value = "";
  champ.dispatchEvent(new Event("input"));
  const m = chatPropre(r.message);
  if (m && !chatAvec.messages.some((x) => x.id === m.id)) {
    chatAvec.messages.push(m);
    chatAvec.messages.sort((a, b) => a.n - b.n);
    chatAvec.dernier = chatAvec.messages[chatAvec.messages.length - 1].id;
  }
  chatPeindreFil("bas");
  champ.focus();
}

/** Met a jour les pastilles de non-lus sans redessiner la liste. */
function frRepeindrePastilles() {
  if (currentView() !== "friends" || frOnglet !== "amis") return;
  const lignesAmis = [...document.querySelectorAll("#frList .fr-row")];
  const visibles = frVisibles();
  lignesAmis.forEach((row, i) => {
    const f = visibles[i] && visibles[i][0];
    if (!f) return;
    const n = chatNonLusDe(f.other_uuid);
    let p = row.querySelector(".fr-unread");
    if (n > 0) {
      if (!p) { p = el("span", "fr-unread"); row.appendChild(p); }
      p.textContent = n > 99 ? "99+" : String(n);
      p.title = n + (n > 1 ? " messages non lus" : " message non lu");
    } else if (p) p.remove();
  });
  const total = [...chatNonLus.values()].reduce((a, b) => a + b, 0);
  const cAmis = $("frCountAmis");
  if (cAmis) cAmis.classList.toggle("unread", total > 0);
}

/** Le releve : fil ouvert (s'il est visible), puis non-lus de tous les amis. */
async function chatReleve() {
  const ouvert = currentView() === "friends" && chatAvec && $("chatFil") && !document.hidden;
  if (ouvert) await chatReleveFil();
  const r = await socialOp("unread");
  if (r.ok === true && Array.isArray(r.conversations)) {
    const avant = grpInvitationsVues;
    chatNonLus = new Map();
    for (const c of r.conversations) {
      const u = String((c && c.uuid) || "").toLowerCase();
      const n = Number(c && c.n);
      if (u && Number.isSafeInteger(n) && n > 0 && !(chatAvec && chatAvec.uuid.toLowerCase() === u && ouvert)) {
        chatNonLus.set(u, n);
      }
    }
    if (Number.isSafeInteger(r.invitations)) grpInvitationsVues = r.invitations;
    frRepeindrePastilles();
    navPastilleAmis();
    /* Une invitation de groupe arrivee : la liste des groupes la montrera. */
    if (grpInvitationsVues > avant && currentView() === "friends") grpCharger();
  }

  /* Le releve suivant n'est planifie que si le relais sert vraiment le
     chat. Hors compte Microsoft, sans pont, ou sur un relais pas encore mis
     a jour, on s'arrete : la connexion ou l'ouverture de la page Amis
     relancera. Une panne passagere (reseau, ecretage, session a refaire),
     elle, n'arrete rien. */
  const vivant = r.ok === true
    ? Array.isArray(r.conversations)
    : !["absent", "compte_hors_ligne", "not_found", "forme"].includes(r.error);
  if (vivant) chatPlanifier();
  else { clearTimeout(chatMinuteur); chatMinuteur = null; }
}

/** Relance le releve s'il est a l'arret (connexion, retour sur la page). */
function chatRelancer() {
  if (!chatMinuteur) chatReleve().catch(() => {});
}

/** Pastille sur l'entree « Amis » du menu : messages non lus + invitations. */
function navPastilleAmis() {
  const nav = document.querySelector('.nav[data-go="friends"]');
  if (!nav) return;
  const total = [...chatNonLus.values()].reduce((a, b) => a + b, 0) + grpInvitationsVues;
  let p = nav.querySelector(".nav-unread");
  if (total > 0) {
    if (!p) { p = el("span", "nav-unread"); nav.appendChild(p); }
    p.textContent = total > 99 ? "99+" : String(total);
  } else if (p) p.remove();
}

/** Planifie LE prochain releve (un seul minuteur a la fois). */
function chatPlanifier() {
  clearTimeout(chatMinuteur);
  const ouvert = currentView() === "friends" && chatAvec && !document.hidden;
  chatMinuteur = setTimeout(() => {
    chatMinuteur = null;
    chatReleve().catch(() => chatPlanifier());
  }, ouvert ? CHAT_RELEVE_OUVERT_MS : CHAT_RELEVE_FERME_MS);
}

/* =========================================================================
   Groupes
   =========================================================================

   Crees par un joueur, qui les gere seul (renommer, expulser, dissoudre).
   Les membres invitent leurs propres amis. Le plafond suit le compte en
   banque du CREATEUR (Basic 10, Gold 25, Black 50), relu par le relais a
   chaque ajout : le launcher l'affiche, il ne le decide pas. */

/* Meme jeu que Social::ICONES, dans le meme ordre. */
const GRP_ICONES = {
  etoile: "⭐", epee: "⚔️", couronne: "\u{1F451}", diamant: "\u{1F48E}",
  flamme: "\u{1F525}", feuille: "\u{1F343}", eclair: "⚡", drapeau: "\u{1F6A9}",
};
const GRP_NOM_MAX = 32;

let grpDonnees = { groups: [], invitations: [] };
let grpCharge = false;
let grpErreur = "";
/** "g:<id>", "i:<id>", "nouveau", ou null. */
let grpChoisi = null;
let grpInvitationsVues = 0;
let grpAgitEnCours = false;

function grpInvitations() {
  return Array.isArray(grpDonnees.invitations) ? grpDonnees.invitations : [];
}

function grpIcone(cle) {
  return GRP_ICONES[cle] || GRP_ICONES.etoile;
}

function grpTuile(cle, gros) {
  const t = el("div", "grp-ic" + (gros ? " gros" : ""), grpIcone(cle));
  t.setAttribute("aria-hidden", "true");
  return t;
}

async function grpCharger() {
  const encoreMoi = nouvelleDemande("grpCharger");
  const r = await socialOp("groups");
  if (!encoreMoi()) return;
  grpCharge = true;
  if (r.ok !== true) {
    grpErreur = r.message || (r.error === "absent" ? "" : "Groupes indisponibles pour l'instant.");
    grpDonnees = { groups: [], invitations: [] };
  } else {
    grpErreur = "";
    grpDonnees = {
      groups: Array.isArray(r.groups) ? r.groups.filter((g) => g && typeof g === "object") : [],
      invitations: Array.isArray(r.invitations) ? r.invitations.filter((i) => i && typeof i === "object") : [],
    };
    grpInvitationsVues = grpDonnees.invitations.length;
    navPastilleAmis();
  }
  if (currentView() === "friends") frPeindre();
}

function grpLigne(cle, icone, nom, sous) {
  const row = el("button", "fr-row" + (grpChoisi === cle ? " on" : ""));
  row.appendChild(grpTuile(icone));
  const id = el("div", "fr-id");
  id.appendChild(el("div", "fr-name", nom));
  id.appendChild(el("div", "fr-sub", sous));
  row.appendChild(id);
  row.addEventListener("click", () => { grpChoisi = cle; grpPeindre(); });
  return row;
}

function grpPeindre() {
  const liste = $("frList");
  liste.textContent = "";
  const inv = grpInvitations();
  const groupes = grpDonnees.groups || [];

  if (grpErreur) {
    const p = el("p", "fr-sub", grpErreur);
    p.style.padding = "14px 9px";
    liste.appendChild(p);
  } else if (!grpCharge) {
    const p = el("p", "fr-sub", "Chargement…");
    p.style.padding = "14px 9px";
    liste.appendChild(p);
  } else if (!inv.length && !groupes.length) {
    const p = el("p", "fr-sub", "Aucun groupe. Cree le tien avec le bouton ci-dessus.");
    p.style.padding = "14px 9px";
    liste.appendChild(p);
  }

  if (inv.length) liste.appendChild(el("div", "fr-sec", "Invitations"));
  for (const i of inv) {
    liste.appendChild(grpLigne("i:" + i.id, i.icon, String(i.name || "?"),
      "Invitation de " + String(i.from_pseudo || "?")));
  }
  if (groupes.length && inv.length) liste.appendChild(el("div", "fr-sec", "Mes groupes"));
  for (const g of groupes) {
    const n = Array.isArray(g.members) ? g.members.length : 0;
    liste.appendChild(grpLigne("g:" + g.id, g.icon, String(g.name || "?"),
      n + " / " + (Number(g.max) || "?") + " membres" + (g.is_creator ? " · createur" : "")));
  }

  const panneau = $("frDetail");
  panneau.textContent = "";
  chatFermer();

  if (grpChoisi === "nouveau") { panneau.appendChild(grpFormulaire(null)); return; }
  const g = groupes.find((x) => "g:" + x.id === grpChoisi);
  const i = inv.find((x) => "i:" + x.id === grpChoisi);
  if (g) { panneau.appendChild(grpDetail(g)); return; }
  if (i) { panneau.appendChild(grpDetailInvitation(i)); return; }
  grpChoisi = null;
  panneau.appendChild(frVide("Groupes d'amis",
    "Reunis tes amis dans un groupe. Sa taille suit le compte en banque de son createur : "
    + "10 membres en Basic, 25 en Gold, 50 en Black.", "\u{1F465}"));
}

/** Choix d'une icone parmi le jeu fourni. Rend [element, () => cle choisie]. */
function grpChoixIcone(initiale) {
  let choisie = GRP_ICONES[initiale] ? initiale : "etoile";
  const grille = el("div", "grp-icones");
  grille.setAttribute("role", "radiogroup");
  grille.setAttribute("aria-label", "Icone du groupe");
  for (const cle of Object.keys(GRP_ICONES)) {
    const b = el("button", "grp-icone" + (cle === choisie ? " on" : ""), GRP_ICONES[cle]);
    b.type = "button";
    b.title = cle;
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(cle === choisie));
    b.addEventListener("click", () => {
      choisie = cle;
      for (const x of grille.children) {
        x.classList.toggle("on", x === b);
        x.setAttribute("aria-checked", String(x === b));
      }
    });
    grille.appendChild(b);
  }
  return [grille, () => choisie];
}

/** Creation (g = null) ou renommage d'un groupe. */
function grpFormulaire(g) {
  const body = el("div", "fr-body");
  body.appendChild(el("h3", "grp-titre", g ? "Renommer le groupe" : "Nouveau groupe"));
  const nom = el("input");
  nom.type = "text";
  nom.className = "grp-nom";
  nom.maxLength = GRP_NOM_MAX;
  nom.placeholder = "Nom du groupe (" + GRP_NOM_MAX + " caracteres max)";
  nom.value = g ? String(g.name || "") : "";
  body.appendChild(nom);
  const [grille, icone] = grpChoixIcone(g ? g.icon : "etoile");
  body.appendChild(grille);
  if (!g) {
    body.appendChild(el("p", "fr-sub",
      "Tu en seras le createur : toi seul pourras le renommer, expulser un membre ou le dissoudre. "
      + "Sa taille maximale suit ton compte en banque (Basic 10, Gold 25, Black 50)."));
  }
  const acts = el("div", "fr-acts");
  const ok = el("button", "btn solid", g ? "Enregistrer" : "Creer le groupe");
  ok.addEventListener("click", () => {
    const v = nom.value.trim();
    if (!v) { notify("Nom requis", "Donne un nom au groupe.", "bad"); return; }
    if (g) {
      grpAgir(() => socialOp("manage", { group_id: String(g.id), action: "rename", name: v, icon: icone() }),
        "Groupe renomme", ok);
    } else {
      grpAgir(() => socialOp("create", { name: v, icon: icone() }), "Groupe cree", ok, (r) => {
        if (r.group && r.group.id) grpChoisi = "g:" + r.group.id;
      });
    }
  });
  acts.appendChild(ok);
  const annuler = el("button", "btn ghost", "Annuler");
  annuler.addEventListener("click", () => { if (!g) grpChoisi = null; grpPeindre(); });
  acts.appendChild(annuler);
  body.appendChild(acts);
  nom.addEventListener("keydown", (e) => { if (e.key === "Enter") ok.click(); });
  return body;
}

function grpEnTete(icone, nom, sous) {
  const head = el("div", "fr-head");
  head.appendChild(grpTuile(icone, true));
  const id = el("div", "fr-head-id");
  id.appendChild(el("div", "fr-head-name", nom));
  id.appendChild(el("div", "fr-head-sub", sous));
  head.appendChild(id);
  return head;
}

function grpDetail(g) {
  const box = el("div", "grp-detail");
  const membres = Array.isArray(g.members) ? g.members : [];
  const attente = Array.isArray(g.pending) ? g.pending : [];
  const max = Number(g.max) || 0;
  box.appendChild(grpEnTete(g.icon, String(g.name || "?"),
    membres.length + " / " + (max || "?") + " membres · cree par " + String(g.creator_pseudo || "?")));

  const body = el("div", "fr-body");

  /* Jauge du plafond : on voit tout de suite ce qu'il reste. */
  if (max) {
    const jauge = el("div", "grp-jauge");
    const plein = el("span");
    plein.style.width = Math.min(100, Math.round(((membres.length + attente.length) / max) * 100)) + "%";
    jauge.appendChild(plein);
    body.appendChild(jauge);
    body.appendChild(el("p", "fr-sub", "Plafond fixe par le compte en banque du createur : "
      + max + " membres (Basic 10, Gold 25, Black 50)."
      + (attente.length ? " " + attente.length + " invitation(s) en attente comptent deja." : "")));
  }

  body.appendChild(el("div", "fr-sec", "Membres"));
  const liste = el("div", "grp-membres");
  for (const m of membres) {
    const row = el("div", "grp-membre");
    row.appendChild(frTete(m.uuid, m.pseudo));
    row.appendChild(el("span", "grp-membre-nom", String(m.pseudo || "?")));
    if (m.creator) row.appendChild(el("span", "grp-tag", "Createur"));
    if (g.is_creator && !m.creator) {
      const k = el("button", "btn ghost tight", "Expulser");
      k.addEventListener("click", async () => {
        if (!(await demanderConfirmation("Expulser " + String(m.pseudo || "?") + " ?",
          "Il quitte le groupe. Tu pourras l'inviter de nouveau plus tard.", "Expulser"))) return;
        grpAgir(() => socialOp("manage", { group_id: String(g.id), action: "kick", target_uuid: String(m.uuid) }),
          String(m.pseudo || "?") + " a ete expulse", k);
      });
      row.appendChild(k);
    }
    liste.appendChild(row);
  }
  body.appendChild(liste);

  if (attente.length) {
    body.appendChild(el("div", "fr-sec", "Invitations en attente"));
    const l2 = el("div", "grp-membres");
    for (const p of attente) {
      const row = el("div", "grp-membre attente");
      row.appendChild(frTete(p.uuid, p.pseudo));
      row.appendChild(el("span", "grp-membre-nom", String(p.pseudo || "?")));
      row.appendChild(el("span", "grp-tag", "Invite"));
      if (g.is_creator) {
        const c = el("button", "btn ghost tight", "Annuler");
        c.addEventListener("click", () => grpAgir(() =>
          socialOp("manage", { group_id: String(g.id), action: "cancel_invite", invitation_id: String(p.id) }),
          "Invitation annulee", c));
        row.appendChild(c);
      }
      l2.appendChild(row);
    }
    body.appendChild(l2);
  }

  /* Inviter un ami : ses amis acceptes qui ne sont ni membres ni deja invites. */
  const dedans = new Set([...membres, ...attente].map((m) => String(m.uuid || "").toLowerCase()));
  const candidats = (frDonnees.friends || [])
    .filter((f) => f && f.other_uuid && !dedans.has(String(f.other_uuid).toLowerCase()))
    .sort((a, b) => String(a.other_pseudo || "").localeCompare(String(b.other_pseudo || ""), "fr"));
  body.appendChild(el("div", "fr-sec", "Inviter un ami"));
  const inviter = el("div", "grp-inviter");
  if (!candidats.length) {
    inviter.appendChild(el("p", "fr-sub", (frDonnees.friends || []).length
      ? "Tous tes amis sont deja dans le groupe ou invites."
      : "Ajoute d'abord des amis : on n'invite que ses amis."));
  } else {
    const choix = el("select");
    choix.id = "grpInviteChoix";
    for (const f of candidats) {
      const o = el("option", null, String(f.other_pseudo || "?"));
      o.setAttribute("data-no-i18n", "");
      o.value = String(f.other_uuid);
      choix.appendChild(o);
    }
    const b = el("button", "btn solid tight", "Inviter");
    b.disabled = max > 0 && membres.length + attente.length >= max;
    if (b.disabled) b.title = "Groupe complet";
    b.addEventListener("click", () => grpAgir(() =>
      socialOp("invite", { group_id: String(g.id), target_uuid: choix.value }),
      "Invitation envoyee", b));
    inviter.appendChild(choix);
    inviter.appendChild(b);
  }
  body.appendChild(inviter);

  const acts = el("div", "fr-acts grp-acts");
  if (g.is_creator) {
    const ren = el("button", "btn ghost", "Renommer");
    ren.addEventListener("click", () => {
      const panneau = $("frDetail");
      panneau.textContent = "";
      panneau.appendChild(grpFormulaire(g));
    });
    acts.appendChild(ren);
    const dis = el("button", "btn ghost danger", "Dissoudre le groupe");
    dis.addEventListener("click", async () => {
      if (!(await demanderConfirmation("Dissoudre « " + String(g.name || "?") + " » ?",
        "Tous les membres en sont retires et les invitations annulees. C'est definitif.", "Dissoudre"))) return;
      grpAgir(() => socialOp("manage", { group_id: String(g.id), action: "dissolve" }), "Groupe dissous", dis,
        () => { grpChoisi = null; });
    });
    acts.appendChild(dis);
  } else {
    const q = el("button", "btn ghost danger", "Quitter le groupe");
    q.addEventListener("click", async () => {
      if (!(await demanderConfirmation("Quitter « " + String(g.name || "?") + " » ?",
        "Il faudra une nouvelle invitation pour revenir.", "Quitter"))) return;
      grpAgir(() => socialOp("leave", { group_id: String(g.id) }), "Groupe quitte", q, () => { grpChoisi = null; });
    });
    acts.appendChild(q);
  }
  body.appendChild(acts);
  box.appendChild(body);
  return box;
}

function grpDetailInvitation(i) {
  const box = el("div", "grp-detail");
  box.appendChild(grpEnTete(i.icon, String(i.name || "?"),
    "Invitation de " + String(i.from_pseudo || "?") + " · cree par " + String(i.creator_pseudo || "?")));
  const body = el("div", "fr-body");
  body.appendChild(el("p", "fr-sub", (Number(i.members) || 0) + " / " + (Number(i.max) || "?")
    + " membres. Accepter te fait rejoindre le groupe ; tu pourras le quitter quand tu veux."));
  const acts = el("div", "fr-acts");
  const acc = el("button", "btn solid", "Rejoindre");
  acc.addEventListener("click", () => grpAgir(() =>
    socialOp("respond", { invitation_id: String(i.id), action: "accept" }), "Groupe rejoint", acc, (r) => {
    grpChoisi = r.group && r.group.id ? "g:" + r.group.id : null;
  }));
  acts.appendChild(acc);
  const ref = el("button", "btn ghost", "Refuser");
  ref.addEventListener("click", () => grpAgir(() =>
    socialOp("respond", { invitation_id: String(i.id), action: "decline" }), "Invitation refusee", ref,
    () => { grpChoisi = null; }));
  acts.appendChild(ref);
  body.appendChild(acts);
  box.appendChild(body);
  return box;
}

/** Action sur un groupe, puis rechargement. `apres(r)` ajuste la selection. */
async function grpAgir(action, succes, bouton, apres) {
  if (grpAgitEnCours) return;
  grpAgitEnCours = true;
  if (bouton) bouton.disabled = true;
  let r;
  try { r = await action(); }
  finally {
    grpAgitEnCours = false;
    if (bouton) bouton.disabled = false;
  }
  if (!r || r.ok !== true) {
    notify("Action impossible", (r && r.message) || "Le relais n'a pas repondu.", "bad");
    return;
  }
  notify(succes, "");
  if (apres) apres(r);
  await grpCharger();
}

/** Enchaine une action et le rechargement, en disant ce qui s'est passe. */
let frAgitEnCours = false;

/* Les motifs de refus du relais, en clair. Partages par l'envoi d'une
   demande et par les actions sur une relation (accepter, refuser, retirer) :
   celles-ci affichaient le code brut, « liste_amis_pleine ». */
const MOTIFS_AMIS = {
  joueur_introuvable: "Ce joueur n'a jamais lance Oryven avec ce pseudo.",
  deja_ami: "Vous etes deja amis.",
  demande_en_attente: "Une demande est deja en attente.",
  soi_meme: "Impossible de s'ajouter soi-meme.",
  bloque: "Cette relation est bloquee.",
  trop_de_demandes_en_attente: "Trop de demandes sans reponse : attends qu'on te reponde.",
  liste_amis_pleine: "Ta liste d'amis est pleine : 10 amis, ou 85 avec Extra+.",
  liste_amis_pleine_demandeur: "La liste d'amis de ce joueur est pleine.",
  introuvable: "Cette demande n'existe plus.",
  non_autorise: "Action non autorisee sur cette relation.",
};

async function frAgir(action, succes, bouton) {
  /* Un double clic sur Accepter partait deux fois au relais, et le second
     revenait en erreur sur une demande deja traitee. Les boutons de la
     relation restent grises tant que la reponse n'est pas arrivee. */
  if (frAgitEnCours) return;
  frAgitEnCours = true;
  const boutons = bouton && bouton.parentNode
    ? [...bouton.parentNode.querySelectorAll("button")] : [];
  for (const b of boutons) b.disabled = true;

  let r;
  try { r = await action(); }
  catch (e) { r = { ok: false, error: e && e.message }; }
  finally {
    frAgitEnCours = false;
    for (const b of boutons) b.disabled = false;
  }

  if (!r || r.ok !== true) {
    notify("Action impossible", MOTIFS_AMIS[r && r.error] || (r && r.error) || "Le relais n'a pas repondu.", "bad");
    return;
  }
  notify(succes, "");
  frChoisi = null;
  await renderFriends();
}

async function renderFriends(arriere) {
  const panneau = $("frDetail");

  /* Une lecture de fond partie AVANT un retrait et revenue APRES la lecture
     qui suit ce retrait repeignait l'ami retire : seule la derniere peint. */
  const encoreMoi = nouvelleDemande("renderFriends");
  let res;
  try { res = await eg.friendsList(); } catch { res = null; }
  if (!encoreMoi()) return;
  if (!res || res.ok !== true) {
    frDonnees = { friends: [], incoming: [], outgoing: [] };
    frPeindre();
    panneau.textContent = "";
    panneau.appendChild(frVide(
      "Liste indisponible",
      (res && res.error) || "Impossible de recuperer la liste d'amis.",
      "\u2715"));
    return;
  }

  frDonnees = {
    friends: res.friends || [],
    incoming: res.incoming || [],
    outgoing: res.outgoing || [],
  };

  /* On ouvre sur les demandes quand il y en a : c'est ce qui attend une
     action, et le reste peut patienter. */
  if (!arriere && (frDonnees.incoming || []).length && frChoisi === null && frOnglet !== "groupes") frOnglet = "demandes";

  frPeindre();
  if (!arriere) {
    grpCharger();
    chatReleve().catch(() => {});
  }
}

$("frTabAmis").addEventListener("click", () => { frOnglet = "amis"; frChoisi = null; frPeindre(); });
$("frTabDem").addEventListener("click", () => { frOnglet = "demandes"; frChoisi = null; frPeindre(); });
$("frTabGrp").addEventListener("click", () => {
  frOnglet = "groupes"; frChoisi = null;
  frPeindre();
  grpCharger();
});
$("grpNouveau").addEventListener("click", () => {
  grpChoisi = "nouveau";
  grpPeindre();
  const n = $("frDetail").querySelector("input");
  if (n) n.focus();
});

/* Le releve du chat et des invitations part avec la liste d'amis (accueil
   au demarrage, connexion, page Amis) : 60 s, ou 10 s quand une
   conversation est ouverte et visible. Revenir sur la fenetre releve tout
   de suite. */
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !chatMinuteur) return;
  chatReleve().catch(() => {});
});

$("friendAdd").addEventListener("click", async () => {
  const input = $("friendIn");
  const v = input.value.trim();
  if (!v) return;

  /* Grise pendant l'envoi : Entree tapee deux fois envoyait deux demandes,
     et la seconde revenait « demande deja en attente ». */
  const bouton = $("friendAdd");
  if (bouton.disabled) return;
  bouton.disabled = true;
  let res;
  try { res = await eg.friendsRequest(v); }
  catch (e) { res = { ok: false, error: e && e.message }; }
  finally { bouton.disabled = false; }
  if (!res || res.ok !== true) {
    /* Le motif est traduit ici parce qu'il vient du relais en forme
       technique. Un « joueur_introuvable » brut n'apprend rien a personne. */
    notify("Demande refusee", MOTIFS_AMIS[res && res.error] || (res && res.error) || "Erreur inconnue.", "bad");
    return;
  }

  input.value = "";
  notify("Demande envoyee", "Elle apparaitra dans « Demandes » jusqu'a sa reponse.");
  frOnglet = "demandes";
  await renderFriends();
});

$("friendIn").addEventListener("keydown", (e) => { if (e.key === "Enter") $("friendAdd").click(); });

/* =========================================================================
   Skins
   =========================================================================

   « Cet ecran arrivera apres la validation du compte Azure. » Elle a eu lieu
   le 13/09/2026 : la connexion Microsoft fonctionne de bout en bout et l'API
   Minecraft repond. L'ecran etait en attente d'une chose deja arrivee.

   Ce qui se joue ici n'est PAS un reglage du launcher : le skin part chez
   Mojang et remplace celui du compte, partout. D'ou le ton des libelles, et
   d'ou le fait qu'on relise le profil apres chaque envoi plutot que de
   supposer le resultat. */

let skProfil = null;
let skViewerPret = false;

async function renderSkins() {
  const horsLigne = (cfg.authMode || "msa") !== "msa";

  if (horsLigne) {
    /* Le mode hors-ligne n'a pas d'identite Mojang : il n'y a pas de skin a
       changer, et le dire vaut mieux qu'un panneau qui echouerait. */
    $("skPanneau").hidden = true;
    $("skHorsLigne").hidden = false;
    return;
  }

  /* L'ecran ne bascule qu'une fois le profil connu : le cacher avant
     d'attendre faisait apparaitre « hors ligne » le temps de la reponse. */
  const p = await eg.skinProfile();
  if (!p || p.ok !== true) {
    $("skPanneau").hidden = true;
    $("skHorsLigne").hidden = false;
    const e = $("skHorsLigne");
    e.querySelector("h3").textContent = "Profil indisponible";
    e.querySelector("p").textContent = (p && p.error)
      || "Impossible de lire ton profil Minecraft.";
    return;
  }

  skProfil = p;
  $("skHorsLigne").hidden = true;
  $("skPanneau").hidden = false;

  $("skVariante").value = p.variante === "slim" ? "slim" : "classic";
  peindreCapes(p);

  /* L'apercu se construit une seule fois — un contexte WebGL par visite de
     l'onglet finirait par atteindre la limite du navigateur.
   *
   * Et il se construit MEME si le skin distant ne charge pas : on retombe
   * alors sur le skin local par defaut. Sans ce repli, un echec de
   * chargement ne laissait rien du tout — un rectangle noir, sans canvas
   * derriere, sans message, et sans rien dans aucun journal. C'est ce qui
   * est arrive quand Mojang a rendu une URL en http que la politique de
   * securite de la page refusait. Un modele generique se remarque et se
   * signale ; un carre noir se prend pour une panne d'affichage. */
  if (typeof window.skinViewerInit === "function") {
    if (!skViewerPret) {
      skViewerPret = await window.skinViewerInit("skCanvas",
        p.skinUrl || "../assets/skins/default-classic.png");
    }
    if (skViewerPret && p.skinUrl) {
      const pose = await window.skinViewerSet(p.skinUrl);
      if (!pose) {
        pushLog("Skin distant illisible (" + p.skinUrl + ") — apercu sur le "
              + "modele par defaut.", "err");
      }
    }
  }
}

function peindreCapes(p) {
  const box = $("skCapes");
  box.textContent = "";

  const capes = p.capes || [];
  if (!capes.length) {
    const vide = el("p", "hint");
    vide.textContent = "Mojang n'a accorde aucune cape a ce compte.";
    box.appendChild(vide);
    return;
  }

  /* « Aucune » est une entree comme les autres : sans elle, on peut mettre
     une cape et jamais la retirer. */
  box.appendChild(carteCape({ id: null, alias: "Aucune", url: "" },
                            p.capeActive === null));
  for (const c of capes) box.appendChild(carteCape(c, c.id === p.capeActive));
}

function carteCape(cape, active) {
  const carte = el("button", "sk-cape" + (active ? " on" : ""));

  const vue = el("div", "sk-cape-vue");
  if (cape.url) {
    /* La texture d'une cape contient son dos, son revers et sa tranche cote
       a cote. On ne montre que le dos — la region (1,1)-(11,17) du patron —
       en agrandissant la planche et en la decalant. Afficher l'image entiere
       ne ressemblerait a rien. */
    vue.style.backgroundImage = urlCss(cape.url);
    vue.style.backgroundSize = "256px 128px";
    vue.style.backgroundPosition = "-4px -4px";
  } else {
    vue.style.background = "repeating-linear-gradient(45deg,"
      + "rgba(222,231,226,.05) 0 6px, transparent 6px 12px)";
  }
  carte.appendChild(vue);
  carte.appendChild(el("div", "sk-cape-nom", cape.alias || "Cape"));

  carte.addEventListener("click", async () => {
    const r = await eg.capeSelect(cape.id);
    if (!r || r.ok !== true) {
      notify("Cape refusee", (r && r.error) || "Mojang n'a pas repondu.", "bad");
      return;
    }
    notify(cape.id ? "Cape portee" : "Cape retiree", cape.alias || "");
    await renderSkins();
  });

  return carte;
}

$("skEnvoyer").addEventListener("click", async () => {
  const bouton = $("skEnvoyer");
  bouton.disabled = true;
  try {
    const r = await eg.skinUpload($("skVariante").value);
    if (r && r.annule) return;

    if (!r || r.ok !== true) {
      /* Le motif vient de Mojang ou de notre propre controle de format. Les
         deux sont ecrits pour etre lus : on les transmet tels quels. */
      notify("Skin refuse", (r && r.error) || "Envoi impossible.", "bad");
      return;
    }

    notify("Skin change", "Il est en place sur tous les serveurs.");
    /* Quand la relecture du profil echoue, le coeur repond `{ ok: true }`
       sans capes : les peindre telles quelles affichait « aucune cape » a
       un compte qui en a. Ce qui n'est pas relu garde sa valeur connue. */
    skProfil = Object.assign({}, skProfil || {}, r);
    if (r.skinUrl && skViewerPret) await window.skinViewerSet(r.skinUrl);

    /* Le Locker montre le meme skin : le laisser sur l'ancien afficherait
       deux apparences differentes dans le meme launcher.
     *
     * `cfg` est relu AVANT : `syncLockerSkin()` lit `cfg.account.skinUrl`,
     * que le processus principal vient de changer. Sans cette relecture,
     * l'apercu de la Boutique se resynchroniserait sur l'ANCIENNE adresse —
     * un rafraichissement qui ne rafraichit rien, et qui ne leve rien non
     * plus. */
    cfg = await eg.cfgGet();
    await syncLockerSkin();
    peindreCapes(skProfil);
  } finally {
    bouton.disabled = false;
  }
});

$("skDefaut").addEventListener("click", async () => {
  const r = await eg.skinReset();
  if (!r || r.ok !== true) {
    notify("Retour impossible", (r && r.error) || "Mojang n'a pas repondu.", "bad");
    return;
  }
  notify("Skin par defaut", "Ton compte est revenu a Steve ou Alex.");
  await renderSkins();
  cfg = await eg.cfgGet();      // meme raison qu'au televersement
  await syncLockerSkin();
});

/* -------------------------------------------------------------------------
   Options
   ------------------------------------------------------------------------- */

/* Le curseur travaille en gigaoctets, la configuration en « 8G ». Les deux
   conversions vivent ici pour que personne n'ait a s'en souvenir ailleurs. */
const RAM_MIN_GO = 2;

/* Douze gigaoctets etait la borne, et c'etait une borne arbitraire.
 *
 * Elle datait d'une epoque ou les machines de jeu en avaient seize. Sur une
 * machine a trente-deux, elle interdisait plus de la moitie de ce que la
 * machine peut donner — sans jamais le dire : le curseur butait, voila
 * tout. Vingt-sept laisse de quoi respirer au systeme (Windows, le
 * navigateur, le launcher lui-meme) sur une machine a trente-deux, qui est
 * le cas vise.
 *
 * Ce n'est pas une recommandation : c'est un plafond. Ce qui est RAISONNABLE
 * se dit en dessous du curseur, et depend de la machine — voir
 * majEtiquetteRam(). */
const RAM_MAX_GO = 27;

function ramVersGo(valeur) {
  const n = parseInt(String(valeur || "").replace(/[^0-9]/g, ""), 10);
  if (!Number.isFinite(n)) return 4;
  return Math.min(RAM_MAX_GO, Math.max(RAM_MIN_GO, n));
}

function majEtiquetteRam() {
  const go = ramVersGo($("optRamMax").value);
  $("optRamVal").textContent = go + " Go";

  /* L'avertissement regarde la machine, au lieu de reciter une regle.
   *
   * « Au-dela de la moitie de ta RAM physique » etait affiche en
   * permanence, a l'identique, qu'on demande 4 Go sur 32 ou 27 sur 8. Une
   * mise en garde toujours allumee ne se lit plus. Celle-ci ne parle que
   * quand elle a quelque chose a dire, et elle dit des nombres. */
  const hint = $("optRamHint");
  if (!hint) return;

  const physique = Number(cfg && cfg.ramPhysiqueGo) || 0;
  if (!physique) {
    hint.textContent = "Au-dela de la moitie de ta RAM physique, le jeu devient"
                     + " souvent moins stable.";
    hint.classList.remove("warn");
    return;
  }

  /* Minecraft n'est pas seul sur la machine : Windows, le launcher et le
     navigateur veulent leur part. Laisser moins de quatre gigaoctets au
     systeme, c'est le faire paginer — et un systeme qui pagine donne un jeu
     qui saccade, ce qu'on attribuera au jeu. */
  const resteAuSysteme = physique - go;

  if (resteAuSysteme < 4) {
    hint.textContent = "Tu as " + physique + " Go : en allouer " + go
      + " n'en laisse que " + Math.max(0, resteAuSysteme)
      + " a Windows et au launcher. Le jeu saccadera, et ce ne sera pas le jeu.";
    hint.classList.add("warn");
  } else if (go > physique / 2) {
    hint.textContent = "Tu as " + physique + " Go. Au-dela de la moitie ("
      + Math.floor(physique / 2) + " Go), le ramasse-miettes travaille par"
      + " a-coups plus longs : plus de memoire ne veut pas dire plus fluide.";
    hint.classList.add("warn");
  } else {
    const conseil = physique <= 6 ? 2 : physique <= 12 ? 3 : physique <= 20 ? 4 : 5;
    hint.textContent = "Tu as " + physique + " Go physiques. "
      + go + " Go pour le jeu laisse " + resteAuSysteme + " Go au reste."
      + " Conseille pour Minecraft 1.8.9 : " + conseil + " Go (plus de memoire n'ajoute pas de FPS, et allonge les pauses du ramasse-miettes).";
    hint.classList.remove("warn");
  }
}


/* =========================================================================
   Comptes Minecraft
   =========================================================================

   Le compte du LAUNCHER (celui de la licence, des amis, du portefeuille) et
   les comptes MINECRAFT qu'on choisit pour jouer sont deux choses. Ajouter
   un compte ici ne le deconnecte pas du launcher, et ne lui donne AUCUNE
   licence : chaque compte est verifie avec son propre jeton, au lancement. */

let comptesDonnees = null;
let comptesSig = "";
/* uuid -> moment du dernier echec de verification. Chaque verification
   rafraichit un jeton Microsoft : on ne la relance pas a chaque visite des
   Options pour un compte qui vient d'echouer. */
const comptesEchecA = new Map();
const COMPTE_REESSAI_MS = 5 * 60 * 1000;
const echecRecent = (uuid) => Date.now() - (comptesEchecA.get(uuid) || 0) < COMPTE_REESSAI_MS;

function nomCompteJeu() {
  const id = cfg.compteJeu;
  if (!id || !comptesDonnees) return null;
  const c = (comptesDonnees.autres || []).find((x) => x.uuid === id);
  return c ? c.name : null;
}

function etatsCompte(licence, verifie) {
  /* Ce que le joueur doit pouvoir lire sans interpretation : a-t-il une
     licence, et peut-il jouer. */
  if (!licence) {
    return [{ cls: "", txt: verifie ? "Licence : verification impossible" : "Verification de la licence..." }];
  }
  if (licence.licensed) {
    return [{ cls: "good", txt: "Licence active" }, { cls: "good", txt: "Peut jouer" }];
  }
  return [
    { cls: "", txt: "Compte Minecraft ajoute" },
    { cls: "bad", txt: "Pas de licence" },
    { cls: "bad", txt: "Jeu non disponible" },
  ];
}

function carteCompte(c, role, choisi) {
  const carte = el("div", "compte" + (choisi ? " choisi" : ""));

  const tete = el("div", "compte-tete");
  tete.appendChild(el("span", "compte-nom", c.name || "?"));
  tete.appendChild(el("span", "compte-role", role));
  carte.appendChild(tete);

  const etats = el("div", "compte-etats");
  for (const e of etatsCompte(c.licence, c.verifie)) {
    etats.appendChild(el("span", "compte-etat" + (e.cls ? " " + e.cls : ""), e.txt));
  }
  carte.appendChild(etats);

  const actions = el("div", "compte-actions");
  if (choisi) {
    actions.appendChild(el("span", "compte-badge", "Utilise pour jouer"));
  } else {
    const b = el("button", "btn ghost tight", "Utiliser pour jouer");
    b.addEventListener("click", async () => {
      b.disabled = true;
      const r = await eg.comptesChoisir(role === "Compte du launcher" ? null : c.uuid)
        .catch(() => ({ ok: false }));
      if (!r || r.ok !== true) notify("Compte non change", (r && r.error) || "", "bad");
      cfg = await eg.cfgGet();
      renderAccount();
      await rafraichirComptes();
    });
    actions.appendChild(b);
  }
  if (role !== "Compte du launcher") {
    const sup = el("button", "btn ghost tight", "Retirer");
    sup.addEventListener("click", async () => {
      if (!sup.classList.contains("armed")) {
        sup.classList.add("armed");
        sup.textContent = "Confirmer le retrait";
        setTimeout(() => { sup.classList.remove("armed"); sup.textContent = "Retirer"; }, 3500);
        return;
      }
      sup.disabled = true;
      const r = await eg.comptesRetirer(c.uuid).catch(() => ({ ok: false }));
      if (!r || r.ok !== true) notify("Retrait impossible", (r && r.error) || "", "bad");
      cfg = await eg.cfgGet();
      renderAccount();
      await rafraichirComptes();
    });
    actions.appendChild(sup);
  }
  carte.appendChild(actions);
  return carte;
}

function peindreComptes() {
  const box = $("comptesBoard");
  if (!box) return;
  const d = comptesDonnees;
  box.textContent = "";

  const ajout = $("compteAjout");
  if (!d || !d.msa || !d.principal) {
    box.appendChild(el("p", "empty",
      "Connecte-toi avec ton compte Microsoft pour gerer tes comptes Minecraft."));
    /* Le bouton restait GRISE tant qu'aucun compte Microsoft n'etait
       connecte : un clic ne faisait rien, sans un mot. Il lance maintenant
       la premiere connexion (voir le gestionnaire plus bas). */
    if (ajout) { ajout.disabled = false; ajout.textContent = "Se connecter avec Microsoft"; }
    return;
  }
  if (ajout) { ajout.disabled = false; ajout.textContent = "Ajouter un compte Microsoft"; }

  const choisi = d.selectionne || d.principal.uuid;

  box.appendChild(el("div", "compte-groupe", "Compte principal"));
  box.appendChild(carteCompte(d.principal, "Compte du launcher", choisi === d.principal.uuid));

  box.appendChild(el("div", "compte-groupe", "Autres comptes"));
  if (!d.autres.length) {
    box.appendChild(el("p", "empty", "Aucun autre compte. Ajoute un compte Microsoft pour le choisir au lancement."));
  }
  for (const c of d.autres) {
    box.appendChild(carteCompte(c, "Compte Minecraft", choisi === c.uuid));
  }
}

/** Lit la liste et marque les comptes dont la verification vient d'echouer. */
async function lireComptes() {
  let d;
  try { d = await eg.comptesListe(); } catch { return null; }
  if (!d || d.ok !== true) return null;
  for (const c of [d.principal, ...(d.autres || [])]) {
    if (c && !c.licence && echecRecent(c.uuid)) c.verifie = true;
  }
  return d;
}

function poserComptes(d) {
  const sig = JSON.stringify(d);
  const change = sig !== comptesSig;
  comptesSig = sig;
  comptesDonnees = d;
  if (change) peindreComptes();
}

async function rafraichirComptes() {
  const d = await lireComptes();
  if (!d) return;
  poserComptes(d);
  renderAccount();

  /* Une licence qu'on ne connait pas encore se demande en arriere-plan, puis
     la carte se met a jour toute seule. Un echec recent n'est pas redemande. */
  const inconnus = [d.principal, ...d.autres].filter((c) => c && !c.licence && !c.verifie);
  if (!inconnus.length) return;
  await Promise.allSettled(inconnus.map(async (c) => {
    const r = await eg.comptesVerifier(c.uuid).catch(() => null);
    if (!r || r.ok !== true) comptesEchecA.set(c.uuid, Date.now());
    else comptesEchecA.delete(c.uuid);
  }));
  const d2 = await lireComptes();
  if (d2) poserComptes(d2);
}

$("compteAjout").addEventListener("click", async () => {
  /* Pas encore de compte Microsoft principal : c'est une premiere
     connexion, pas un ajout. On bascule le mode puis on la lance. */
  const d = comptesDonnees;
  if (!d || !d.msa || !d.principal) {
    if ((cfg.authMode || "msa") !== "msa") cfg = await eg.cfgSet({ authMode: "msa" });
    await connexionMicrosoft();
    await rafraichirComptes();
    return;
  }
  openSheet();
  $("mEyebrow").textContent = "Comptes Minecraft";
  $("mTitle").textContent = "Ajouter un compte";
  const retablir = () => {
    $("mEyebrow").textContent = "Compte";
    $("mTitle").textContent = "Connexion Microsoft";
  };
  $("compteAjout").disabled = true;
  ajoutCompteActif = true;
  try {
    const r = await eg.comptesAjouter();
    if (r && r.ok) {
      closeSheet();
      notify("Compte ajoute", (r.name || "Compte") + " est enregistre. Il n'a pas la licence de ton launcher : "
        + "elle est verifiee pour ce compte seul.");
      await rafraichirComptes();
    } else {
      setSheetStatus((r && r.error) || "Ajout impossible.", "bad");
    }
  } catch (e) {
    setSheetStatus(String((e && e.message) || e), "bad");
  } finally {
    ajoutCompteActif = false;
    $("compteAjout").disabled = false;
    retablir();
  }
});

/**
 * Aligne le curseur de memoire des Options sur la memoire que recevra la
 * version choisie — la meme valeur que la page de lancement et que le
 * lancement reel : le profil actif de cette version.
 *
 * Lire le reglage global ici affichait 5 Go dans Options pendant que le jeu
 * partait avec les 12 Go du profil. Appelee a chaque fois que ce profil peut
 * avoir change : choix d'une version, reglages de version, ouverture des
 * Options.
 */
function synchroniserRamOptions() {
  const champ = $("optRamMax");
  if (!champ) return;
  champ.value = String(ramVersGo(ramDuProfilChoisi()));
  majEtiquetteRam();
}

function fillOptions() {
  synchroniserRamOptions();
  $("optJava").value     = cfg.javaPath || "";
  /* Repli sur une valeur que le select CONNAIT : lui affecter une chaine
     absente de ses <option> l'affiche vide, sans rien dire. Le coeur filtre
     deja (TAILLES_FENETRE dans main.js) ; ceci couvre le cas d'une
     configuration deja sur le disque avec une ancienne valeur. */
  $("optPerfProfil").value = [...$("optPerfProfil").options].some((o) => o.value === cfg.perfProfil) ? cfg.perfProfil : "pvp";
  const taillesConnues = [...$("optWin").options].map((o) => o.value);
  $("optWin").value      = taillesConnues.includes(cfg.winSize)
    ? cfg.winSize : "medium";
  $("optMode").value     = cfg.authMode || "msa";
  $("optAutoJava").value = cfg.autoJava === false ? "0" : "1";
  const dn = String(cfg.notifsDuree || 5);
  $("optNotifDuree").value = [...$("optNotifDuree").options].some((o) => o.value === dn) ? dn : "5";
  $("optNotifPosition").value = cfg.notifsPosition || "droite";
}

const MB = 1024 * 1024;

/* Libelles des composants Mojang. Le composant vient du fichier de version,
   pas d'une liste codee en dur : un nom inconnu s'affiche tel quel. */
const JAVA_LABEL = {
  "jre-legacy":          "Java 8 \u00b7 1.8 a 1.16",
  "java-runtime-alpha":  "Java 16 \u00b7 1.17",
  "java-runtime-beta":   "Java 17 \u00b7 1.17.1 a 1.18",
  "java-runtime-gamma":  "Java 17 \u00b7 1.18 a 1.20.4",
  "java-runtime-delta":  "Java 21 \u00b7 1.20.5 et +",
  "java-runtime-epsilon":"Java 25 \u00b7 versions recentes",
};

async function renderJava() {
  const box = $("javaBoard");
  const encoreMoi = nouvelleDemande("java");

  /* On ne vide la boite qu'une fois la reponse en main : la vider avant
     d'attendre montrait une page Options sans « Runtimes installes », puis
     le tableau qui apparaissait. Le pont rend maintenant la derniere reponse
     tout de suite, et l'ancien tableau reste a l'ecran le temps qu'il faut. */
  let st;
  try { st = await eg.javaStatus(); } catch { st = null; }
  if (!encoreMoi()) return;
  box.textContent = "";
  if (!st) {
    const row = el("div", "board-row");
    row.appendChild(el("span", "board-key", "Etat"));
    row.appendChild(el("span", "board-val warn", "indisponible"));
    box.appendChild(row);
    return;
  }

  const add = (k, v, cls) => {
    const row = el("div", "board-row");
    row.appendChild(el("span", "board-key", k));
    row.appendChild(el("span", "board-val" + (cls ? " " + cls : ""), v));
    box.appendChild(row);
  };

  if (st.managed && st.managed.length) {
    st.managed.forEach((m) => {
      add(JAVA_LABEL[m.component] || m.component, m.version || "installe", "good");
    });
    add("Espace occupe", (st.bytes / MB).toFixed(0) + " Mo");
  } else {
    add("Runtimes geres", st.autoJava ? "aucun pour l'instant" : "automatique desactive",
        st.autoJava ? "" : "warn");
  }

  if (st.system && st.system.length) {
    const majors = [...new Set(st.system.map((j) => j.major))].sort((a, b) => b - a);
    add("Java du systeme", majors.map((m) => "Java " + m).join(", "));
  } else {
    add("Java du systeme", "aucun detecte");
  }

  if (st.manualPath) add("Chemin impose", st.manualPath.split(/[\\/]/).pop(), "warn");
}

/* L'etiquette suit le curseur pendant qu'on le deplace : sans elle, on
   choisit une position, pas une quantite. */
$("optRamMax").addEventListener("input", majEtiquetteRam);

$("optSave").addEventListener("click", async () => {
  const patch = {
    ramMax:   ramVersGo($("optRamMax").value) + "G",
    javaPath: $("optJava").value.trim(),
    winSize:  $("optWin").value,
    perfProfil: $("optPerfProfil").value,
    authMode: $("optMode").value,
    autoJava: $("optAutoJava").value === "1",
    notifsDuree: Number($("optNotifDuree").value),
    notifsPosition: $("optNotifPosition").value,
  };
  const rep = await eg.cfgSet(patch);
  /* La memoire se range aussi dans le profil de la version choisie : c'est lui
     que le lancement lit en premier. */
  if (picked) await eg.profilSet({ ramMax: patch.ramMax });
  eg.winSize(patch.winSize);
  cfg = await eg.cfgGet();
  renderAccount();
  refreshLaunch();
  renderBoard();
  renderJava();

  /* Un refus EXPLIQUE par le main ({ ok:false, error }) passe avant la
     comparaison ci-dessous : il dit pourquoi, elle ne dit que quoi. */
  if (rep && rep.ok === false) {
    notify("Reglage refuse", rep.error || "", "bad");
    return;   // pas de « Enregistre » : il ne l'est pas
  }

  /* Ce que le main n'a PAS retenu.

     `cfg-set` valide chaque reglage et ecarte en silence ce qui ne passe
     pas — un `continue`, sans erreur. Le plus facile a rater est le chemin
     de Java : il doit pointer sur le binaire, pas sur son dossier, et un
     « .../jdk-21/bin » colle depuis l'explorateur est refuse sans un mot.

     L'ecran affichait « Enregistre » dans tous les cas. Le joueur repartait
     avec un reglage qu'il croyait pose, et retrouvait l'ancien au lancement
     suivant. Meme forme que l'echelle du HUD et que la liste des serveurs :
     une interface qui affirme que tout va bien.

     La comparaison porte sur la config RELUE, pas sur la reponse de
     cfgSet : `cfg = await eg.cfgGet()` ci-dessus vient deja de la faire,
     et c'est la meme verite. */
  const refuses = Object.keys(patch).filter(
    (k) => String(cfg[k]) !== String(patch[k]));

  if (refuses.length) {
    const precisions = {
      javaPath: "le chemin doit mener au binaire (java.exe), pas a son dossier",
      winSize: "taille de fenetre inconnue",
      ramMax: "quantite de memoire refusee",
      authMode: "mode de connexion inconnu",
      autoJava: "valeur refusee",
    };
    notify(refuses.length === 1 ? "Un reglage n'a pas ete enregistre"
                                : refuses.length + " reglages non enregistres",
           refuses.map((k) => (precisions[k] || k)).join(" ; "),
           "bad");
    return;   // pas de « Enregistre » : il ne l'est pas
  }

  const s = $("optSaved");
  s.hidden = false;
  setTimeout(() => { s.hidden = true; }, 1800);
});

/* -------------------------------------------------------------------------
   Securite
   ------------------------------------------------------------------------- */

async function loadAudit() {
  const box = $("audit");
  const encoreMoi = nouvelleDemande("audit");
  let r;
  try { r = await eg.securityAudit(); } catch { r = null; }
  if (!encoreMoi()) return;
  box.textContent = "";
  if (!r || !r.checks) {
    box.appendChild(el("p", "lead", "Audit indisponible."));
    return;
  }

  r.checks.forEach((c) => {
    const row = el("div", "check");
    row.appendChild(el("span", "check-dot " + (c.ok ? "good" : "warn"), c.ok ? "\u25CF" : "\u25B2"));

    const mid = el("div");
    mid.appendChild(el("div", "check-name", c.k));
    mid.appendChild(el("div", "check-note", c.v));
    row.appendChild(mid);

    row.appendChild(el("span", "check-state", c.ok ? "conforme" : "a verifier"));
    box.appendChild(row);
  });
}

$("secRefresh").addEventListener("click", loadAudit);

/* -------------------------------------------------------------------------
   Raccourcis
   ------------------------------------------------------------------------- */

/* Echap : voir le gestionnaire unique, apres la boite de saisie (il ferme
   la feuille de connexion a son rang). */

/* -------------------------------------------------------------------------
   Demarrage
   ------------------------------------------------------------------------- */

/* Plafond cote interface : passe ce delai, la fenetre s'ouvre avec ce
   qu'elle a, et le reste arrive en place. Le processus principal a le sien
   (CHARGEMENT_MAX_MS), plus long, au cas ou cette page ne repondrait plus. */
const DEMARRAGE_PLAFOND_MS = 5000;

(async function start() {
  /* Ce que la fenetre doit avoir AVANT de se montrer. Le demarrage l'attend,
     puis previent le processus principal, qui retire la fenetre de
     chargement. Tout ce qui n'y est pas continue en arriere-plan. */
  const essentiel = [premierEnLigne.catch(() => {})];
  try {
  /* Quatre lectures locales independantes : demandees ensemble, et non
     plus l'une apres l'autre (quatre allers-retours IPC en file). */
  const [lu, inf, cat, mv] = await Promise.allSettled([
    eg.cfgGet(), eg.appInfo(), eg.modCatalog(), eg.modsVersions(),
  ]);
  if (lu.status === "rejected") throw lu.reason;
  cfg = lu.value;
  info = inf.status === "fulfilled" && inf.value ? inf.value : {};
  majWidgetLangue();

  /* Avant tout rendu : renderMods() et totalMods() le lisent, et un
     catalogue vide afficherait un ecran Mods vide sans la moindre erreur —
     panne muette, la pire a diagnostiquer. */
  MOD_CATALOG = cat.status === "fulfilled" ? cat.value : [];
  if (!Array.isArray(MOD_CATALOG) || !MOD_CATALOG.length) {
    /* Le `catch` ne rattrape qu'un REJET. Un catalogue qui arrive bien mais
       n'est pas un tableau — core/mod-catalog.json corrompu ou tronque, il
       est charge par `require` cote principal et passe tel quel — laissait
       MOD_CATALOG sur cette valeur. Le controle ci-dessus la detectait, le
       disait... puis renderMods() appelait .forEach dessus et levait, ce qui
       interrompait TOUT le demarrage : fillOptions, renderBoard et renderJava
       ne tournaient jamais et l'interface restait a moitie initialisee.
       Le message annoncait « l'ecran Mods restera vide » : encore fallait-il
       le vider pour de bon. */
    MOD_CATALOG = [];
    pushLog("Catalogue des mods illisible — l'ecran Mods restera vide.", "bad");
  }

  /* Ce que chaque version porte. Une table absente laisse `connue` a faux
     partout : aucune carte n'est alors declaree forcee ni absente, et
     l'ecran reste utilisable au lieu de tout griser sur une panne de pont.
     C'est le comportement d'avant cette table — degrade, pas casse. */
  MODS_VERSIONS = mv.status === "fulfilled" ? mv.value : {};
  if (!MODS_VERSIONS || typeof MODS_VERSIONS !== "object") MODS_VERSIONS = {};

  startPointerParallax();
  renderAccount();
  renderNews();
  renderHomeFriends();
  renderMods();
  fillOptions();
  renderBoard();
  renderJava();

  pushLog("Oryven v" + (info.version || "?") + " pret.", "sys");

  /* Verification de version — sans attendre, et sans jamais bloquer.
     Le launcher n'avait aucun moyen de signaler qu'il etait perime : chaque
     exemplaire installe restait fige sur sa version pour toujours, et aucun
     correctif ne pouvait atteindre personne.

     On informe, on ne met pas a jour tout seul : tant que l'executable
     n'est pas signe, suivre une adresse de telechargement dictee par une
     reponse reseau donnerait la machine du joueur a quiconque prendrait le
     controle de cette reponse.

     La requete est deja partie : le processus principal l'a lancee des le
     demarrage, pendant la fenetre de chargement. Cet appel en recoit le
     resultat au lieu d'en refaire une. */
  essentiel.push(eg.versionCheck().then((v) => {
    if (!v || v.indisponible) return;

    if (v.obsolete) {
      pushLog("Cette version du launcher a ete retiree (v" + v.courante
        + "). Mets-le a jour : v" + v.derniere, "err");
    } else if (!v.aJour) {
      pushLog("Une nouvelle version est disponible : v" + v.derniere
        + " (tu es en v" + v.courante + ").", "sys");
    }
    if ((v.obsolete || !v.aJour) && v.notes) pushLog(v.notes, "sys");
    if (v.obsolete || !v.aJour) afficherBandeauMaj(v);
  }).catch(() => { /* jamais bloquant : une panne de relais ne regarde pas le joueur */ }));

  /* N'attend pas la session : la liste de Mojang n'en depend pas. Elle
     partait apres la reprise, donc apres toute la chaine Microsoft. */
  essentiel.push(loadVersions().then(() => renderBoard()));

  if (cfg.authMode === "msa" && cfg.hasSecret) {
    essentiel.push((async () => {
    try {
      /* Deja en cours depuis le lancement (voir lancerRepriseDuDemarrage
         cote principal) : on en attend la fin, on ne la relance pas. */
      const r = await eg.authRestore();
      if (r && r.ok) {
        cfg = await eg.cfgGet();
        renderAccount();
        pushLog("Session Microsoft restauree.", "sys");
        // Le skin du casier peut arriver apres l'ouverture.
        syncLockerSkin();
        /* Licence et solde en meme temps, et attendus : la fenetre s'ouvre
           avec les vrais Coins, pas le portefeuille hors-ligne corrige une
           seconde plus tard. */
        prechargerFinance();
        await Promise.allSettled([checkLicenceGate(), refreshWallet()]);
        prechargerSession();
      } else {
        /* L'echec etait avale : ni `else`, ni message. Le joueur voyait
           « Session Microsoft absente. Reconnecte-toi » sans savoir qu'une
           reprise avait ete tentee, ni pourquoi elle avait echoue — le cas
           le plus frequent etant un jeton de rafraichissement perime, que
           Microsoft fait tourner a chaque usage.

           Le dire coute une ligne et evite de chercher du cote du relais
           une panne qui n'y est pas. */
        pushLog("Reprise de la session Microsoft impossible"
          + ((r && r.error) ? " : " + r.error : " (jeton de reprise refuse).")
          + " Reconnecte-toi une fois — les suivantes seront automatiques.", "err");
      }
    } catch (e) {
      pushLog("Reprise de la session Microsoft interrompue : "
        + (e && e.message ? e.message : "cause inconnue") + ".", "err");
    }
    })());
  } else if ((cfg.authMode || "msa") !== "msa" && !cfg.account) {
    // Auparavant : connexion automatique et silencieuse sous « Joueur ».
    // Le compte etait cree avant que quiconque puisse choisir, et rien
    // ensuite ne permettait d'en changer. On demande le pseudo a la place.
    openPseudoSheet();
  } else if ((cfg.authMode || "msa") !== "msa"
             && cfg.account && cfg.account.name === "Joueur") {
    // Compte herite d'une version precedente : on propose de le renommer
    // sans rien effacer — l'ancien pseudo reste valable s'il ferme.
    pushLog("Pseudo par defaut detecte — clique sur ton compte pour le changer.", "sys");
  }

  /* Les lectures que les pages demanderont, faites AVANT qu'on les ouvre.
     Les locales sont attendues (elles sont rapides) ; les distantes partent
     en arriere-plan et rempliront le magasin pendant que le joueur est sur
     l'accueil. */
  essentiel.push(Promise.resolve(eg.shaderStatus()).catch(() => {}));
  if (cfg.lastVersion) essentiel.push(Promise.resolve(eg.fabricStatus(cfg.lastVersion)).catch(() => {}));
  Promise.resolve(eg.securityAudit()).catch(() => {});
  if (Array.isArray(cfg.servers)) {
    for (const addr of cfg.servers.slice(0, 20)) {
      Promise.resolve(eg.serverPing(addr)).then((res) => pingVu.set(addr, res)).catch(() => {});
    }
  }
  rafraichirComptes().catch(() => {});

  /* Tout en parallele, avec un plafond : un relais lent ne doit pas tenir
     le joueur devant la fenetre de chargement. */
  await Promise.race([
    Promise.allSettled(essentiel),
    new Promise((ok) => setTimeout(ok, DEMARRAGE_PLAFOND_MS)),
  ]);
  } catch (e) {
    pushLog("Demarrage incomplet : " + (e && e.message ? e.message : e) + ".", "err");
  } finally {
    /* TOUJOURS envoye, panne ou pas : sans lui la fenetre principale ne se
       montrerait qu'au plafond du processus principal. */
    if (eg.interfacePrete) eg.interfacePrete();
  }
})();

/* =========================================================================
   Notifications — NotificationManager cote interface
   ========================================================================= */

const NOTIF_MS = 4200;

/**
 * Affiche une notification passagere.
 *
 * Le texte passe par textContent et jamais par innerHTML : une partie de ces
 * messages contient des noms de pieces et des retours du processus principal,
 * et rien ne justifie d'y autoriser du balisage.
 */
/* --------------------------------------------------------------------
   Centre de notifications
   --------------------------------------------------------------------

   `notify()` juste en dessous fait passer un message ephemere : il disparait
   au bout de quelques secondes et ne laisse aucune trace. C'est ce qu'il
   faut pour « reglages enregistres », et exactement ce qu'il ne faut pas
   pour « ta licence a ete accordee » — un evenement qu'on veut retrouver
   meme si on regardait ailleurs au moment ou il s'est produit.

   Les deux coexistent donc : le toast previent, le journal garde. Une
   notification du journal fait AUSSI un toast quand elle arrive pendant que
   le launcher est ouvert. */

const NOTIF_ICONES = {
  ami: "\u{1F464}",
  message: "\u{1F4AC}",
  groupe: "\u{1F465}",
  licence: "\u{1F4DC}",
  bannissement: "⛔",
  coins: "\u{1FA99}",
  achat: "\u{1F6CD}",
  cadeau: "\u{1F381}",
  systeme: "ℹ",
  banque: "\u{1F3DB}",
};

function notifDate(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const ecart = Date.now() - t;
  if (ecart < 60e3) return "a l'instant";
  if (ecart < 3600e3) return "il y a " + Math.floor(ecart / 60e3) + " min";
  if (ecart < 86400e3) return "il y a " + Math.floor(ecart / 3600e3) + " h";
  const j = Math.floor(ecart / 86400e3);
  return "il y a " + j + " jour" + (j > 1 ? "s" : "");
}

function peindreNotifs(etat) {
  const liste = $("notifList");
  liste.textContent = "";

  if (!etat || !etat.liste || !etat.liste.length) {
    liste.appendChild(el("div", "notif-vide", "Pas de notifications"));
  } else {
    for (const n of etat.liste) {
      const ligne = el("div", "notif-item" + (n.lue ? "" : " neuve")
                                          + (n.ton ? " " + n.ton : ""));
      ligne.appendChild(el("span", "notif-ic-t", NOTIF_ICONES[n.type] || NOTIF_ICONES.systeme));

      const corps = el("div", "notif-corps");
      corps.appendChild(el("div", "notif-t", n.titre));
      if (n.note) corps.appendChild(el("div", "notif-n", n.note));
      corps.appendChild(el("div", "notif-d", notifDate(n.date)));
      ligne.appendChild(corps);
      liste.appendChild(ligne);
    }
  }

  const nb = (etat && etat.nonLues) || 0;
  const dot = $("notifDot");
  dot.hidden = nb === 0;
  dot.textContent = nb > 9 ? "9+" : String(nb);
  $("notifBtn").classList.toggle("has", nb > 0);
}

async function rafraichirNotifs() {
  try { peindreNotifs(await eg.notifsEtat()); } catch { /* sans consequence */ }
}

$("notifBtn").addEventListener("click", async () => {
  const menu = $("notifMenu");
  const ouvre = menu.hidden;
  menu.hidden = !ouvre;
  $("notifBtn").setAttribute("aria-expanded", String(ouvre));
  if (!ouvre) return;

  await rafraichirNotifs();
  /* Marque lu A L'OUVERTURE, pas au clic sur chaque ligne : le joueur a vu
     la liste, la pastille n'a plus rien a lui apprendre. Le repeindre
     ensuite retire le liseré des lignes neuves sans les faire disparaitre. */
  try { peindreNotifs(await eg.notifsLues()); } catch { /* sans consequence */ }
});

$("notifVider").addEventListener("click", async () => {
  try { peindreNotifs(await eg.notifsVider()); } catch { /* sans consequence */ }
});

document.addEventListener("click", (e) => {
  /* Un menu ouvert qui ne se ferme qu'en recliquant son bouton finit par
     rester ouvert sous un autre ecran. */
  if (!$("notifMenu").hidden
      && !$("notifMenu").contains(e.target)
      && !$("notifBtn").contains(e.target)) {
    $("notifMenu").hidden = true;
    $("notifBtn").setAttribute("aria-expanded", "false");
  }
});

eg.onNotifNouvelle((n) => {
  /* Le toast en plus du journal : une notification qui arrive pendant qu'on
     regarde l'ecran doit se voir sans ouvrir de menu. */
  /* Un clic ouvre ce que la notification annonce. */
  const ouvrir = n && { ami: "friends", message: "friends", groupe: "friends", coins: "bank", achat: "bank", banque: "bank" }[n.type];
  const opts = ouvrir ? { action: () => go(ouvrir) } : {};
  if (n && n.type === "banque") { opts.banque = true; opts.entete = "Une opération administrative a été effectuée sur votre compte."; }
  if (n && n.titre) notify(n.titre, n.note || "", n.ton || "", opts);
  rafraichirNotifs();
});

/** L'icone d'une notification, d'apres son sens (achat, virement, recompense, ami, message, systeme, important). */
function iconeNotif(title, note, kind) {
  const t = (String(title || "") + " " + String(note || "")).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/action requise|obligatoire|bloque|banni|revoque/.test(t)) return "🚨";
  if (/achat|achete|abonnement|boutique|commande/.test(t)) return "🛒";
  if (/virement|transfert|recu|credit|debit|solde|retrait|depot|epargne|invest/.test(t)) return "💰";
  if (/recompense|temps de jeu|cadeau|code promo|gagne/.test(t)) return "🎁";
  if (/demande d.?ami|nouvel ami|\bami\b|amis/.test(t)) return "👤";
  if (/message|chat|discussion/.test(t)) return "💬";
  if (kind === "bad") return "⚠️";
  return "🔔";
}

/**
 * Une notification : banniere arrondie, fond sombre translucide, icone, titre,
 * message et heure, qui glisse du haut de la fenetre. Elles s'empilent, partent
 * seules, se ferment d'un clic, et restent dans l'historique du menu.
 * `opts.action` : fonction appelee au clic (la notification s'ouvre).
 */
function notify(title, note, kind, opts) {
  const box = $("toasts");
  if (!box) return;
  const action = opts && typeof opts.action === "function" ? opts.action : null;

  const el0 = el("div", "toast" + (kind ? " " + kind : "") + (action ? " cliquable" : "") + (opts && opts.banque ? " toast-banque" : ""));
  el0.setAttribute("role", kind === "bad" ? "alert" : "status");
  el0.appendChild(el("div", "toast-ic", opts && opts.banque ? "O" : (opts && opts.icone) || iconeNotif(title, note, kind)));
  const txt = el("div", "toast-txt");
  const tete = el("div", "toast-tete");
  tete.append(el("span", "toast-title", title), el("span", "toast-heure", "maintenant"));
  txt.appendChild(tete);
  if (opts && opts.entete) txt.appendChild(el("div", "toast-entete", opts.entete));
  if (note) txt.appendChild(el("div", "toast-note", note));
  el0.appendChild(txt);
  box.appendChild(el0);

  // Au-dela de quatre, la pile masque l'interface.
  while (box.children.length > 4) box.removeChild(box.firstChild);

  let fini = false;
  const fermer = () => {
    if (fini) return;
    fini = true;
    el0.classList.add("out");
    setTimeout(() => el0.remove(), 260);
  };
  el0.addEventListener("click", () => { if (action) { try { action(); } catch { /* l'action ne doit pas bloquer la fermeture */ } } fermer(); });
  setTimeout(fermer, NOTIF_MS);
}

/* =========================================================================
   Ory Coins
   ========================================================================= */

let wallet = { balance: 0 };
/* Faux tant qu'aucun releve n'a eu lieu : le premier ne compare a rien, donc
   n'anime rien. */
let soldeVu = false;

function paintCoins(bump) {
  const n = $("coinsN");
  if (!n) return;
  n.textContent = fmtCoins(wallet.balance);

  if (bump) {
    const b = $("coinsBtn");
    b.classList.remove("bump");
    // Relire offsetWidth force le navigateur a appliquer le retrait avant la
    // remise : sans cela, l'animation ne rejoue pas sur deux credits proches.
    void b.offsetWidth;
    b.classList.add("bump");
  }
}

async function refreshWallet() {
  try {
    const avant = soldeVu ? wallet.balance : null;
    wallet = await eg.walletGet();
    if (typeof wallet.dgfo === "boolean") majAccesDgfo(wallet.dgfo);
    soldeVu = true;
    const delta = Number.isFinite(avant) ? wallet.balance - avant : 0;
    paintCoins(delta > 0);
    /* Un solde qui a bouge change ce qui est abordable en boutique : le pont
       jette la liste en cache (voir preload.js) et previent la page. */
    const t = $("shopTally");
    if (t && wallet.collection) {
      t.textContent = wallet.collection.owned + " / " + wallet.collection.total;
      t.hidden = false;   // cachee tant qu'il n'y a rien a compter : un tiret seul ne dit rien
    }
  } catch { /* le solde restera a sa derniere valeur connue */ }
}

/* =========================================================================
   Banque
   =========================================================================

   La page n'additionne rien : soldes, plafonds, interets et quotas viennent
   du serveur a chaque affichage. Elle ne fait que montrer, et envoyer des
   demandes ; tout refus revient avec sa phrase (core/Banque.js).

   Chaque operation porte une cle d'idempotence tiree UNE fois, quand le
   joueur confirme : un double clic, ou une requete renvoyee apres une
   coupure, ne debite jamais deux fois. */

let bankEtat = null;

/* Prix reellement debite : le relais applique la reduction du forfait
   (Gold -1 %, Black -2 %), arrondie en faveur du joueur. */
function prixRemise(prix) {
  const pct = (bankEtat && bankEtat.shop_discount_pct) || 0;
  return pct > 0 ? Math.floor(prix * (100 - pct) / 100) : prix;
}
function prixAffiche(prix) {
  const r = prixRemise(prix);
  return fmtCoins(r) + " OC" + (r < prix ? " (-" + bankEtat.shop_discount_pct + " %)" : "");
}
let bankOccupe = false;

/* Les montants : « 1,250,000 », comme partout (core/Montants.js). */
const fmtCoins = (n) => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 0 });
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString("fr-FR", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
}) : "—");

function bankCle() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID().replace(/-/g, "");
  }
  const o = new Uint8Array(16);
  window.crypto.getRandomValues(o);
  return Array.from(o, (b) => b.toString(16).padStart(2, "0")).join("");
}

function bankMessage(texte, sorte) {
  const m = $("bankMsg");
  m.textContent = texte || "";
  m.hidden = !texte;
  m.classList.toggle("bad", sorte === "bad");
  m.classList.toggle("good", sorte === "good");
}

function bankTuile(cle, valeur, classe, note) {
  const t = el("div", "board-row");
  t.append(el("span", "board-key", cle), el("span", "board-val" + (classe ? " " + classe : ""), valeur));
  if (note) t.append(el("span", "hint", note));
  return t;
}

const LIBELLES_OPERATION = {
  ouverture: "Ouverture du compte",
  transfert_envoye: "Virement envoye",
  transfert_recu: "Virement recu",
  cosmetique_envoye: "Cosmetique envoye",
  cosmetique_recu: "Cosmetique recu",
  epargne_depot: "Depot en epargne",
  epargne_retrait: "Retrait d'epargne",
  interets: "Interets",
  abonnement: "Abonnement",
  oryven_plus: "Licence Oryven+",
  bonus_plus: "Bonus Oryven+",
  temps_de_jeu: "Temps de jeu",
  code_promo: "Code promotionnel",
  achat_boutique: "Achat en boutique",
  ajustement_admin: "Ajustement de l'administration",
  dgfo_retrait: "Operation administrative (DGFO)",
  remboursement: "Remboursement",
  module: "Module",
  abonnement_fin: "Fin d'abonnement",
  invest_achat: "Achat d'actions (Invest)",
  invest_vente: "Vente d'actions (Invest)",
  invest_commission: "Commission sur ton actif (Invest)",
};

function bankPeindre() {
  const e = bankEtat;
  if (!e) return;
  const niveaux = Array.isArray(e.tiers) ? e.tiers : [];
  const niv = niveaux.find((n) => n.id === e.tier) || { nom: e.tier };

  /* La carte : couleur du niveau, solde en grand, jauge jusqu'au plafond. */
  const pct = (a, b) => (b > 0 ? Math.max(0, Math.min(100, (a / b) * 100)) : 0);
  const niveauConnu = ["basic", "gold", "black"].includes(e.tier) ? e.tier : "basic";
  $("bankCarte").dataset.niveau = niveauConnu;
  // Liseré de page a la couleur du palier (basic vert, gold or, black sombre).
  document.body.dataset.tier = niveauConnu;
  $("bankCarteNiveau").textContent = niv.nom || e.tier;
  $("bankCarteSolde").textContent = fmtCoins(e.current) + " OC";
  $("bankCarteJauge").style.width = pct(e.current, e.current_max) + "%";
  $("bankCarteTitulaire").textContent = (cfg && cfg.account && cfg.account.name) || "";
  $("bankCartePlafond").textContent = e.account_full
    ? "Compte plein"
    : "Plafond " + fmtCoins(e.current_max);
  $("bankCarte").classList.toggle("plein", !!e.account_full);

  /* L'epargne et son plafond (celui du forfait, modules compris). */
  $("bankEpSolde").textContent = fmtCoins(e.savings) + " OC";
  $("bankEpJauge").style.width = pct(e.savings, e.savings_max) + "%";
  $("bankEpTaux").textContent = "+" + (e.interest_rate_bp / 100).toLocaleString("fr-FR") + " %";
  $("bankEpObjectif").textContent = e.savings >= e.savings_max
    ? "Plafond d'epargne atteint : " + fmtCoins(e.savings_max) + " OC"
    : "Plafond d'epargne " + fmtCoins(e.savings_max) + " OC · encore " + fmtCoins(e.savings_max - e.savings) + " OC";
  $("bankEpProchain").textContent = e.interest_paused
    ? "Interets en pause : comptes pleins."
    : e.savings > 0
      ? "+" + fmtCoins(e.next_interest_estimate) + " le " + fmtDate(e.next_interest_at)
      : "Interets toutes les 72 h";

  const soldes = $("bankSoldes");
  soldes.replaceChildren(
    bankTuile("Compte", niv.nom || e.tier, "",
      e.tier_expires_at ? "Jusqu'au " + fmtDate(e.tier_expires_at) : "Gratuit, sans echeance"));

  const l = e.limits || {};
  const r = l.reception || {};
  const cs = l.cosmetics_sent || {};
  const cr = l.cosmetics_received || {};
  $("bankLimites").replaceChildren(
    bankTuile("Reception", fmtCoins(r.used) + " / " + fmtCoins(r.max), r.used >= r.max ? "warn" : "",
      "Sur " + r.window_h + " h glissantes"),
    bankTuile("Cosmetiques envoyes", cs.used + " / " + cs.max, cs.used >= cs.max ? "warn" : "",
      "Sur " + cs.window_days + " jours glissants"),
    bankTuile("Cosmetiques recus", cr.used + " / " + cr.max, cr.used >= cr.max ? "warn" : "",
      "Sur " + cr.window_days + " jours glissants"));

  $("bankTaux").textContent = "+" + (e.interest_rate_bp / 100).toLocaleString("fr-FR") + " % / 72 h";
  $("bankInterets").textContent = e.interest_paused
    ? "Comptes pleins : les interets sont en pause."
    : e.savings > 0
      ? "Prochains interets le " + fmtDate(e.next_interest_at) + " : environ +" + fmtCoins(e.next_interest_estimate)
        + " Ory Coins. Une fois l'epargne pleine, ils arrivent sur le compte courant."
      : "Depose des Ory Coins pour toucher des interets toutes les 72 h.";

  /* Etat « vide » explicite quand aucune offre de compte n'est active. */
  $("bankNiveauAide").textContent = e.tier === "basic"
    ? "Commence gratuitement, passe a l'offre superieure quand tu es pret. Plus l'engagement est long, plus le mois revient moins cher."
    : "Forfait " + (niv.nom || e.tier) + " actif jusqu'au " + fmtDate(e.tier_expires_at)
      + ". A l'echeance sans renouvellement, tu repasses en Basic sans rien perdre. Tu peux prolonger ou changer d'offre ci-dessous.";
  abDureesPeindre();
  bankNiveauxPeindre();
  $("bankAuto").checked = !!e.auto_renew;
  $("bankAuto").disabled = e.tier === "basic";

  bankModulesPeindre();

  /* Gel administratif : banniere visible, operations verrouillees. */
  $("bankGel").hidden = !e.frozen;
  bankGelAppliquer(!!e.frozen);
  $("bankGelMotif").hidden = !(e.frozen && e.frozen_reason);
  $("bankGelMotif").textContent = "Raison : " + (e.frozen_reason || "");
  $("bankIdentifiants").replaceChildren(
    bankTuile("UUID du compte", e.account_uid || "—", "bk-uuid"),
    bankTuile("UUID de la carte", e.card_uid || "—", "bk-uuid"));

  bankFluxPeindre();
  bkPeindre();

  const hist = $("bankHist");
  hist.replaceChildren();
  const lignes = Array.isArray(e.history) ? e.history : [];
  if (!lignes.length) { hist.append(el("p", "jr-vide", "Aucune operation pour l'instant.")); }
  else {
    const tete = el("div", "bank-op bank-op-tete");
    tete.append(
      el("span", "bank-op-date", "Date"),
      el("span", "bank-op-quoi", "Operation"),
      el("span", "bank-op-montant", "Montant"),
      el("span", "bank-op-solde", "Solde"));
    hist.append(tete);
  }
  for (const h of lignes) {
    const row = el("div", "bank-op");
    let quoi = LIBELLES_OPERATION[h.type] || h.type;
    if (h.other) quoi += (h.type.endsWith("recu") ? " de " : " a ") + h.other;
    if (h.detail && (h.type.startsWith("cosmetique") || h.type === "achat_boutique")) quoi += " (" + h.detail + ")";
    const montant = h.account === "objet" ? "" : (h.amount > 0 ? "+" : "") + fmtCoins(h.amount);
    row.append(
      el("span", "bank-op-date", fmtDate(h.at)),
      el("span", "bank-op-quoi", quoi + (h.account === "epargne" ? " · epargne" : "")),
      el("span", "bank-op-montant" + (h.amount > 0 ? " good" : h.amount < 0 ? " bad" : ""), montant),
      el("span", "bank-op-solde", h.account === "objet" ? "" : fmtCoins(h.balance_after)));
    hist.append(row);
  }
}

async function bankCadeauxPossibles() {
  const sel = $("bankCadeauPiece");
  sel.replaceChildren();
  let items = [];
  try {
    items = await eg.shopList({});
  } catch (e) {
    bankMessage("Liste des cosmetiques illisible : " + e.message, "bad");
  }
  const possedes = (Array.isArray(items) ? items : []).filter((it) => it.owned && !it.equipped);
  if (!possedes.length) {
    const o = el("option", null, "Aucun cosmetique non equipe a envoyer");
    o.value = "";
    sel.append(o);
  }
  for (const it of possedes) {
    const o = el("option", null, it.name || it.id);
    o.value = it.id;
    sel.append(o);
  }
  $("bankCadeau").disabled = !possedes.length;
}

/* Si le premier volet de la page plante, le tableau de bord se peint quand
   meme, et l'erreur est dite a l'ecran au lieu de laisser une page blanche. */
function bankPeindreSur() {
  try {
    bankPeindre();
  } catch (e) {
    console.error("Banque : ", e);
    bankMessage("Un element de la banque n'a pas pu s'afficher : " + (e && e.message ? e.message : "erreur"), "bad");
    try { bkPeindre(); } catch (e2) { console.error("Banque (tableau de bord) : ", e2); }
  }
}

async function renderBank() {
  /* La page s'affiche TOUT DE SUITE : avec le dernier etat connu s'il y en a
     un (prechargement au demarrage, ou ouverture precedente), sinon avec un
     message de chargement. Le relais repond ensuite, et la page se met a jour
     sur place. Avant, le corps restait masque jusqu'a la reponse : un blanc
     de plusieurs secondes a chaque ouverture. */
  if (bankEtat) {
    $("bankCorps").hidden = false;
    bankPeindreSur();
  } else {
    bankMessage("Chargement de ta banque...", "");
  }
  let r;
  try {
    r = await eg.bankState();
  } catch (e) {
    r = { ok: false, message: "Banque injoignable : " + e.message };
  }
  const ferme = r && r.error === "compte_hors_ligne";
  $("bankFerme").hidden = !ferme;
  if (ferme) {
    $("bankCorps").hidden = true;
    bankMessage("");
    return;
  }
  if (!r || r.ok !== true) {
    bankMessage(r && r.message ? r.message : "Banque indisponible.", "bad");
    $("bankCorps").hidden = !bankEtat;
    return;
  }
  bankEtat = r;
  /* On ne retire que NOTRE message de chargement : celui d'une operation
     qui vient d'aboutir (« Envoye. ») doit rester lisible. */
  if ($("bankMsg").textContent === "Chargement de ta banque...") bankMessage("");
  $("bankCorps").hidden = false;
  bankPeindreSur();
  bankCadeauxPossibles();
  bkLireInvest();
  /* Diagnostic : si le tableau de bord reste vide a l'ecran, on le dit avec
     de quoi comprendre, au lieu de laisser une page blanche. */
  requestAnimationFrame(() => {
    const d = $("bkDash");
    if (!d || $("bank").classList.contains("on") === false) return;
    /* Une rubrique ouverte (Epargne, virement...) masque le tableau de bord :
       il est alors vide a l'ecran et c'est normal. */
    if (!$("bkPanneau").hidden) return;
    if (d.offsetHeight < 20) {
      bankMessage("Diagnostic banque : tableau de bord vide (" + d.children.length + " blocs, vue "
        + d.dataset.vue + ", corps " + ($("bankCorps").hidden ? "cache" : "visible")
        + ", panneau " + ($("bkPanneau").hidden ? "ferme" : "ouvert")
        + ", compte " + (bankEtat && bankEtat.tier) + ").", "bad");
    }
  });
}

/** Envoie une operation ; rend la reponse. Un seul envoi a la fois. */
async function bankOperation(op, donnees, reussite) {
  if (bankOccupe) return null;
  bankOccupe = true;
  document.querySelectorAll("#bank button").forEach((b) => { b.disabled = true; });
  try {
    const r = await eg.bankOp(op, donnees);
    if (r && r.ok === true) {
      bankMessage(reussite, "good");
      if (typeof refreshWallet === "function") refreshWallet();
    } else {
      bankMessage((r && r.message) || "Operation refusee.", "bad");
    }
    return r;
  } catch (e) {
    bankMessage("Operation interrompue : " + e.message, "bad");
    return null;
  } finally {
    bankOccupe = false;
    document.querySelectorAll("#bank button").forEach((b) => { b.disabled = false; });
    await renderBank();
  }
}

function bankMontant(id) {
  const v = Number($(id).value);
  if (!Number.isInteger(v) || v <= 0) {
    bankMessage("Montant invalide : un nombre entier superieur a 0.", "bad");
    return null;
  }
  return v;
}

$("bankRelire").addEventListener("click", () => { bankMessage(""); renderBank(); });

$("bankEnvoyer").addEventListener("click", async () => {
  const to = $("bankDest").value.trim();
  const amount = bankMontant("bankMontant");
  if (!amount || !bankEtat) return;
  if (!/^[A-Za-z0-9_]{3,16}$/.test(to)) { bankMessage("Pseudo invalide : 3 a 16 lettres, chiffres ou _.", "bad"); return; }
  const apres = bankEtat.current - amount;
  if (apres < 0) { bankMessage("Solde du compte courant insuffisant.", "bad"); return; }
  const ok = await demanderConfirmation("Envoyer " + fmtCoins(amount) + " Ory Coins ?",
    "Destinataire : " + to + ". Ton compte courant passera de " + fmtCoins(bankEtat.current) + " a " + fmtCoins(apres)
    + " Ory Coins. Un transfert accepte ne s'annule pas.", "Envoyer");
  if (!ok) return;
  const r = await bankOperation("transfer", { to, amount, idempotency_key: bankCle() },
    fmtCoins(amount) + " Ory Coins envoyes a " + to + ".");
  if (r && r.ok) { $("bankMontant").value = ""; }
});

$("bankCadeau").addEventListener("click", async () => {
  const to = $("bankCadeauDest").value.trim();
  const sel = $("bankCadeauPiece");
  const id = sel.value;
  if (!id) return;
  if (!/^[A-Za-z0-9_]{3,16}$/.test(to)) { bankMessage("Pseudo invalide : 3 a 16 lettres, chiffres ou _.", "bad"); return; }
  const nom = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].textContent : id;
  const ok = await demanderConfirmation("Offrir « " + nom + " » ?",
    "Destinataire : " + to + ". Le cosmetique quittera ton inventaire et compte dans ton quota d'envois.", "Offrir");
  if (!ok) return;
  await bankOperation("gift", { to, cosmetic_id: id, idempotency_key: bankCle() }, "« " + nom + " » offert a " + to + ".");
});

$("bankDeposer").addEventListener("click", async () => {
  const amount = bankMontant("bankEpMontant");
  if (!amount) return;
  const r = await bankOperation("savings", { action: "deposit", amount, idempotency_key: bankCle() },
    fmtCoins(amount) + " Ory Coins deposes en epargne.");
  if (r && r.ok) $("bankEpMontant").value = "";
});

$("bankRetirer").addEventListener("click", async () => {
  const amount = bankMontant("bankEpMontant");
  if (!amount) return;
  const r = await bankOperation("savings", { action: "withdraw", amount, idempotency_key: bankCle() },
    fmtCoins(amount) + " Ory Coins retires de l'epargne.");
  if (r && r.ok) $("bankEpMontant").value = "";
});

const RANG_NIVEAU = { basic: 0, gold: 1, black: 2 };

async function bankNiveau(n) {
  if (!bankEtat) return;
  const meme = n.id === bankEtat.tier;
  const actif = bankEtat.tier !== "basic";
  const change = actif && !meme;
  const inferieur = change && (RANG_NIVEAU[n.id] || 0) < (RANG_NIVEAU[bankEtat.tier] || 0);
  const options = Array.isArray(n.engagements) && n.engagements.length
    ? n.engagements
    : [{ mois: 1, prix: n.prix, reduction_pm: 0 }];

  let avert = "";
  if (change) {
    const r = bankEtat.refund_estimate || 0;
    const actuel = (bankEtat.tiers || []).find((x) => x.id === bankEtat.tier);
    const nomActuel = (actuel && actuel.nom) || bankEtat.tier;
    avert = (inferieur ? "Tu as une offre superieure (" + nomActuel + "). " : "Tu as deja " + nomActuel + " en cours. ")
      + "Le temps non utilise est rembourse au prorata (environ " + fmtCoins(r)
      + " Ory Coins) puis la nouvelle offre est facturee.";
  }

  const titre = (meme ? "Prolonger " + n.nom : "Passer " + (inferieur ? "a " : "en ") + n.nom) + " ?";
  const lead = meme
    ? "Choisis la duree a ajouter a ton abonnement actuel. Plus l'engagement est long, plus la reduction est forte."
    : "Choisis la duree de ton engagement. Plus il est long, plus la reduction est forte.";
  const mois = await choisirEngagement(titre, lead, options, avert, "Valider et payer", abMois);
  if (!mois) return;
  await bankOperation("tier", { tier: n.id, mois, idempotency_key: bankCle() }, "Compte " + n.nom + " actif.");
}

/* Les modules cumulables (Extra+, BusinessMan, Trader). */
function descriptionModule(m) {
  const ef = (m && m.effets) || {};
  if (ef.amis_bonus) return "+" + ef.amis_bonus + " amis.";
  if (ef.cosmetiques_mult) return "Cosmetiques envoyes et recus x" + ef.cosmetiques_mult + " (selon ton offre de compte).";
  if (ef.epargne_pct || ef.reception_pct) {
    const p = [];
    if (ef.epargne_pct) p.push("epargne +" + ef.epargne_pct + " %");
    if (ef.reception_pct) p.push("reception d'argent +" + ef.reception_pct + " %");
    return p.join(", ") + ".";
  }
  return "";
}

/* ---- Mon abonnement : une page de tarifs --------------------------------
 *
 * Une duree choisie en haut (1, 3, 6 ou 12 mois) et des cartes qui donnent
 * le prix MENSUEL a cette duree, reduction comprise. La boite de
 * souscription s'ouvre ensuite sur la meme duree : le joueur ne la choisit
 * pas deux fois (il peut encore la changer dans la boite). */
/* Ouverte sur 12 mois : le prix mensuel affiche est celui de l'offre annuelle
   (Gold 450, Black 1 125), comme le veut la page de tarifs. */
let abMois = 12;

function abGrille(engagements, prixMois) {
  return Array.isArray(engagements) && engagements.length
    ? engagements
    : [{ mois: 1, prix: prixMois, reduction_pm: 0 }];
}

/** Prix d'une offre a la duree choisie : mensuel, total, mois, reduction. */
function abPrix(engagements, prixMois) {
  const g = abGrille(engagements, prixMois);
  const o = g.find((x) => x.mois === abMois) || g[0];
  return { mensuel: Math.round(o.prix / o.mois), total: o.prix, mois: o.mois, reduction_pm: o.reduction_pm || 0 };
}

const abPct = (pm) => "-" + (pm / 10).toLocaleString("fr-FR") + " %";

function abNotePrix(p) {
  if (p.mois === 1) return "Sans engagement, resiliable";
  return "soit " + fmtCoins(p.total) + " OC pour " + p.mois + " mois"
    + (p.reduction_pm > 0 ? " · " + abPct(p.reduction_pm) : "");
}

/** Le selecteur de duree, en pastille. La grille des forfaits sert de reference. */
function abDureesPeindre() {
  const box = $("abDurees");
  if (!box || !bankEtat) return;
  const tiers = Array.isArray(bankEtat.tiers) ? bankEtat.tiers : [];
  const ref = tiers.find((n) => Array.isArray(n.engagements) && n.engagements.length);
  const grille = ref ? ref.engagements : [{ mois: 1, reduction_pm: 0 }];
  if (!grille.some((o) => o.mois === abMois)) abMois = grille[0].mois;
  box.replaceChildren();
  for (const o of grille) {
    const b = el("button", "ab-duree", o.mois === 1 ? "Mensuel" : o.mois + " mois");
    b.type = "button";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", o.mois === abMois ? "true" : "false");
    if (o.reduction_pm > 0) b.append(el("span", "ab-duree-reduc", abPct(o.reduction_pm)));
    b.addEventListener("click", () => {
      if (abMois === o.mois) return;
      abMois = o.mois;
      abDureesPeindre();
      bankNiveauxPeindre();
      bankModulesPeindre();
    });
    box.append(b);
  }
}

/** Une carte tarifaire : nom et pastille, prix en grand, liste cochee, actions en pied. */
function abCarte(o) {
  const c = el("div", "ab-carte" + (o.classe ? " " + o.classe : ""));
  const tete = el("div", "ab-carte-tete");
  tete.append(el("h4", "ab-nom", o.nom));
  if (o.badge) tete.append(el("span", "ab-badge", o.badge));
  const prix = el("div", "ab-prix");
  prix.append(el("span", "ab-montant", o.montant), el("span", "ab-unite", o.unite || "OC / mois"));
  c.append(tete, prix);
  if (o.note) c.append(el("p", "ab-note", o.note));
  if (o.accroche) c.append(el("p", "ab-accroche", o.accroche));
  c.append(el("p", "ab-inclus", o.titreListe || "Ce qui est inclus"));
  const ul = el("ul", "ab-liste");
  /* Un avantage est un texte, ou { t, ok:false } quand l'offre ne l'a pas :
     la ligne reste (comparaison alignee), avec une croix a la place du coche. */
  for (const a of o.avantages) {
    if (typeof a === "string") ul.append(el("li", "", a));
    else ul.append(el("li", a.ok ? "" : "ab-non", a.t));
  }
  const pied = el("div", "ab-pied");
  for (const n of (o.pied || [])) pied.append(n);
  c.append(ul, pied);
  return c;
}

/** Prolonger / Annuler et la case de renouvellement d'une option active. */
function abPiedActif(gele, prolonger, annuler, auto, changerAuto) {
  const row = el("div", "bank-acts");
  const bPro = el("button", "btn ghost tight", "Prolonger…");
  bPro.disabled = gele;
  bPro.addEventListener("click", prolonger);
  const bAnn = el("button", "btn ghost tight", "Annuler…");
  bAnn.disabled = gele;
  bAnn.addEventListener("click", annuler);
  row.append(bPro, bAnn);
  const lab = el("label", "bank-case");
  const chk = el("input", "");
  chk.type = "checkbox";
  chk.checked = !!auto;
  chk.disabled = gele;
  chk.addEventListener("change", () => changerAuto(chk.checked));
  lab.append(chk, document.createTextNode(" Renouvellement automatique"));
  return [row, lab];
}

/* Ecrites en entier : le controle des classes mortes lit les chaines. */
const CLASSE_NIVEAU = { basic: "ab-basic", gold: "ab-gold", black: "ab-black" };

const ACCROCHES_NIVEAU = {
  basic: "Pour bien commencer",
  gold: "Pour les joueurs reguliers",
  black: "L'offre complete, sans plafond qui gene",
};

function bankNiveauxPeindre() {
  const e = bankEtat;
  const grille = $("bankNiveaux");
  if (!e || !grille) return;
  const niveaux = Array.isArray(e.tiers) ? e.tiers : [];
  /* Parties simultanees : vient du relais (instances_max) ; repli client tant
     que le relais n'a pas la valeur, pour que l'avantage s'affiche quand meme. */
  const INSTANCES_REPLI = { basic: 1, gold: 3, black: 7 };
  grille.replaceChildren();
  /* La liste complete est celle de Black : les trois cartes montrent les memes
     lignes, dans le meme ordre, avec une croix quand l'offre ne les a pas. */
  const ref = niveaux.find((x) => x.id === "black") || niveaux[niveaux.length - 1] || {};
  for (const n of niveaux) {
    const inst = Number.isInteger(n.instances_max) ? n.instances_max : (INSTANCES_REPLI[n.id] || 1);
    const actuel = n.id === e.tier;
    const vedette = n.id === "gold";
    const p = n.prix ? abPrix(n.engagements, n.prix) : null;
    const pied = [];
    if (n.id !== "basic") {
      const b = el("button", "btn " + (actuel ? "ghost" : "solid") + " ab-cta",
        actuel ? "Prolonger…" : "Passer en " + n.nom + "…");
      b.disabled = !!e.frozen;
      b.addEventListener("click", () => bankNiveau(n));
      pied.push(b);
    } else {
      pied.push(el("p", "ab-pied-note", actuel ? "C'est ton forfait actuel." : "Tu y reviens a l'echeance, sans rien perdre."));
    }
    grille.append(abCarte({
      nom: n.nom,
      classe: (CLASSE_NIVEAU[n.id] || "") + (actuel ? " ab-actuel" : "") + (vedette ? " ab-vedette" : ""),
      badge: vedette ? "Recommande" : (actuel ? "Ton forfait" : ""),
      montant: p ? fmtCoins(p.mensuel) : "0",
      note: p ? abNotePrix(p) : "Gratuit, pour toujours",
      accroche: ACCROCHES_NIVEAU[n.id] || "",
      avantages: [
        "Compte courant jusqu'a " + fmtCoins(n.courant_max) + " OC",
        "Epargne " + fmtCoins(n.epargne_max) + " OC a +" + (n.interets_pb / 100).toLocaleString("fr-FR") + " %",
        "Reception " + fmtCoins(n.reception_max) + " OC / " + n.reception_fenetre_h + " h",
        n.cosmetiques_envoi > 1 ? n.cosmetiques_envoi + " cosmetiques envoyes / 30 j" : "1 cosmetique envoye / 30 j",
        inst > 1 ? inst + " parties en meme temps" : "1 partie a la fois",
        n.support_h
          ? { t: "Support prioritaire sous " + n.support_h + " h", ok: true }
          : { t: "Support prioritaire sous " + (ref.support_h || 48) + " h", ok: false },
        (n.reduc_boutique_pct || 0) > 0
          ? { t: n.reduc_boutique_pct + " % de reduction sur la boutique", ok: true }
          : { t: (ref.reduc_boutique_pct || 2) + " % de reduction sur la boutique", ok: false },
        (n.reduc_modules_pct || 0) > 0
          ? { t: n.reduc_modules_pct + " % de reduction sur les Options & Avantages", ok: true }
          : { t: (ref.reduc_modules_pct || 3) + " % de reduction sur les Options & Avantages", ok: false },
        { t: "Avantages ponctuels : betas privees et exclusivites", ok: !!n.extras },
      ],
      pied,
    }));
  }
}

const ACCROCHES_MODULE = {
  extra: "Pour une grande liste d'amis",
  business: "Pour ceux qui echangent des cosmetiques",
  trader: "Pour faire fructifier tes coins",
};

/** Les effets d'un module, un par ligne cochee. */
function avantagesModule(m) {
  const ef = (m && m.effets) || {};
  const a = [];
  if (ef.amis_bonus) a.push("+" + ef.amis_bonus + " amis (" + (10 + ef.amis_bonus) + " au total)");
  if (ef.coins_heure) a.push(ef.coins_heure + " OC par heure sur un serveur au lieu de " + ((bankEtat && bankEtat.coins_heure) || 60));
  if (ef.cosmetiques_mult) a.push("Cosmetiques envoyes x" + ef.cosmetiques_mult, "Cosmetiques recus x" + ef.cosmetiques_mult);
  if (ef.epargne_pct) a.push("Epargne +" + ef.epargne_pct + " %");
  if (ef.reception_pct) a.push("Reception d'argent +" + ef.reception_pct + " %");
  if (!a.length && descriptionModule(m)) a.push(descriptionModule(m));
  return a;
}

function bankModulesPeindre() {
  const box = $("bankModules");
  if (!box || !bankEtat) return;
  box.replaceChildren();
  const mods = Array.isArray(bankEtat.modules) ? bankEtat.modules : [];
  const gele = !!bankEtat.frozen;
  for (const m of mods) {
    const prix = abPrix(m.engagements, m.prix_mois);
    let pied, note = abNotePrix(prix), badge = "", classe = "ab-option ab-module";
    if (m.active) {
      classe += " ab-actuel";
      badge = "Actif";
      note = "Actif jusqu'au " + fmtDate(m.expires_at)
        + (m.refund_estimate ? " · ≈ " + fmtCoins(m.refund_estimate) + " OC remboursables" : "");
      pied = abPiedActif(gele, () => bankModuleAcheter(m), () => bankModuleAnnuler(m), m.auto_renew,
        (actif) => bankModuleAuto(m, actif));
    } else if (m.locked) {
      /* Reserve a un forfait superieur (Trader -> Gold/Black) : cadenas,
         pas de bouton d'achat. Le verrou est aussi applique cote serveur. */
      classe += " ab-verrou";
      badge = "🔒 " + (m.min_tier_nom || "Gold/Black");
      note = "Reserve aux forfaits " + (m.min_tier_nom || "Gold/Black") + " et superieurs.";
      const b = el("button", "btn ghost ab-cta", "Reserve " + (m.min_tier_nom || "Gold/Black"));
      b.disabled = true;
      pied = [b];
    } else {
      const b = el("button", "btn solid ab-cta", "Prendre " + m.nom + "…");
      b.disabled = gele;
      b.addEventListener("click", () => bankModuleAcheter(m));
      pied = [b];
    }
    box.append(abCarte({
      nom: m.nom, classe, badge, note,
      montant: fmtCoins(prix.mensuel),
      accroche: ACCROCHES_MODULE[m.id] || "",
      titreListe: "Ce que ca ajoute",
      avantages: avantagesModule(m),
      pied,
    }));
  }
}

/* Entrees / sorties par mois, depuis l'historique reel : deux barres par mois
   (ce qui entre, ce qui sort), les six derniers mois. Aucune donnee inventee. */
const MOIS_COURTS = ["janv.", "fevr.", "mars", "avr.", "mai", "juin", "juil.", "aout", "sept.", "oct.", "nov.", "dec."];
function bankFluxPeindre() {
  const box = $("bankFlux");
  if (!box || !bankEtat) return;
  box.replaceChildren();
  const hist = Array.isArray(bankEtat.history) ? bankEtat.history : [];
  // Les 6 derniers mois calendaires, meme vides : un vrai graphe plutot qu'une
  // seule barre perdue quand il n'y a qu'un mouvement recent.
  const now = new Date();
  const mois = [];
  const idx = new Map();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const m = { cle: d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"), mois: d.getMonth(), entre: 0, sorti: 0 };
    mois.push(m); idx.set(m.cle, m);
  }
  for (const h of hist) {
    if (h.account === "objet" || typeof h.amount !== "number" || !h.at) continue;
    const d = new Date(h.at);
    if (isNaN(d)) continue;
    const m = idx.get(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"));
    if (!m) continue;
    if (h.amount > 0) m.entre += h.amount; else m.sorti += -h.amount;
  }
  let totE = 0, totS = 0;
  for (const m of mois) { totE += m.entre; totS += m.sorti; }
  const maxv = Math.max(1, ...mois.map((m) => Math.max(m.entre, m.sorti)));

  // Cadre = axe vertical (3 graduations) + colonnes de barres.
  const cadre = el("div", "bank-flux-cadre");
  const axe = el("div", "bank-flux-axe");
  axe.append(
    el("span", "bank-flux-grad", fmtCoins(maxv)),
    el("span", "bank-flux-grad", fmtCoins(Math.round(maxv / 2))),
    el("span", "bank-flux-grad", "0"));
  const graphe = el("div", "bank-flux-graphe");
  for (const m of mois) {
    const col = el("div", "bank-flux-col");
    const barres = el("div", "bank-flux-barres");
    const be = el("div", "bank-flux-barre bank-flux-in");
    be.style.height = Math.round((m.entre / maxv) * 100) + "%";
    be.title = "+" + fmtCoins(m.entre) + " OC";
    const bs = el("div", "bank-flux-barre bank-flux-out");
    bs.style.height = Math.round((m.sorti / maxv) * 100) + "%";
    bs.title = "-" + fmtCoins(m.sorti) + " OC";
    barres.append(be, bs);
    col.append(barres, el("span", "bank-flux-mois", MOIS_COURTS[m.mois] || ""));
    graphe.append(col);
  }
  cadre.append(axe, graphe);

  // Legende avec les totaux reels de la periode.
  const legende = el("div", "bank-flux-legende");
  const cleIn = el("span", "bank-flux-cle bank-flux-cle-in", "Entrees ");
  cleIn.append(el("span", "bank-flux-total", fmtCoins(totE) + " OC"));
  const cleOut = el("span", "bank-flux-cle bank-flux-cle-out", "Sorties ");
  cleOut.append(el("span", "bank-flux-total", fmtCoins(totS) + " OC"));
  legende.append(cleIn, cleOut);
  box.append(cadre, legende);
}

/* =========================================================================
   Banque : le tableau de bord
   =========================================================================

   Une page courte : le compte principal, les operations, puis des blocs
   resumes. Chaque bloc ouvre son detail sur la meme page (#bkPanneau), qui
   reprend les champs et les boutons de toujours (memes identifiants, memes
   confirmations). Tous les chiffres viennent du relais : soldes, plafonds,
   historique, et l'analyse jour par jour (bankEtat.analysis : 90 tranches de
   24 h, la derniere finissant maintenant). Les seules donnees locales sont les
   objectifs d'epargne (de simples cibles, dans la config) et le choix
   d'apparence du compte Black. Construit en textContent uniquement. */

let bkPeriode = 30;          // jours montres par l'analyse
let bkInvest = null;         // { valeur, actifs } du portefeuille Invest, lu a part

const BK_PANNEAUX = {
  compte: "Compte principal",
  epargne: "Epargne",
  virement: "Virement",
  recevoir: "Recevoir des Ory Coins",
  historique: "Historique",
  abonnement: "Mon abonnement",
  parametres: "Parametres de la banque",
};
const BK_PERIODES = [7, 30, 90];
const BK_ICONES = {
  ouverture: "●", transfert_envoye: "⇄", transfert_recu: "⇄", cosmetique_envoye: "◆", cosmetique_recu: "◆",
  epargne_depot: "◎", epargne_retrait: "◎", interets: "%", abonnement: "★", oryven_plus: "★", bonus_plus: "✦",
  temps_de_jeu: "▶", code_promo: "✦", achat_boutique: "◆", ajustement_admin: "⚙", dgfo_retrait: "⚙", abonnement_fin: "○", invest_achat: "↗", invest_vente: "↘", invest_commission: "✦",
};

/* -- Les donnees --------------------------------------------------------- */

/** « standard » (Basic, Gold) ; le Black choisit « classique » ou « patrimoine ». */
function bkVue() {
  if (!bankEtat || bankEtat.tier !== "black") return "standard";
  const t = cfg && cfg.bankTheme;
  return t === "patrimoine" || t === "disp2" ? "patrimoine" : "classique";
}
function bkNiveau() {
  return bankEtat && ["basic", "gold", "black"].includes(bankEtat.tier) ? bankEtat.tier : "basic";
}
/** « Oryven Black », etc. : le nom du forfait tel que le relais le donne. */
function bkNomCompte() {
  const niv = ((bankEtat && bankEtat.tiers) || []).find((n) => n.id === bankEtat.tier);
  const nom = (niv && niv.nom) || (bankEtat && bankEtat.tier) || "Basic";
  return /^oryven/i.test(nom) ? nom : "Oryven " + nom.charAt(0).toUpperCase() + nom.slice(1);
}
function bkAnalyse() {
  const a = bankEtat && bankEtat.analysis;
  return a && Array.isArray(a.jours) && a.jours.length > 1 && a.tranche_ms > 0 ? a : null;
}
/* Les k derniers jours : le solde au debut de la periode (fin de la tranche
   d'avant), puis un point par tranche. `quoi` : courant, epargne ou total. */
function bkSerie(k, quoi) {
  const a = bkAnalyse();
  if (!a) return null;
  const j = a.jours;
  const n = j.length;
  const kk = Math.min(k, n - 1);
  const val = (x) => (quoi === "courant" ? x[0] : quoi === "epargne" ? x[1] : x[0] + x[1]);
  const pts = [];
  for (let i = n - 1 - kk; i < n; i++) pts.push({ t: a.debut + (i + 1) * a.tranche_ms, p: val(j[i]) });
  return pts;
}
/** Argent entre et sorti sur les k dernieres tranches (hors courant <-> epargne). */
function bkFlux(k) {
  const a = bkAnalyse();
  if (!a) return null;
  let entrees = 0, sorties = 0;
  for (const x of a.jours.slice(-k)) { entrees += x[2]; sorties += x[3]; }
  return { entrees, sorties, bilan: entrees - sorties };
}
/** Variation entre le premier et le dernier point d'une serie. */
function bkVariation(serie) {
  if (!serie || serie.length < 2) return null;
  const a = serie[0].p, b = serie[serie.length - 1].p;
  return { delta: b - a, pct: a > 0 ? ((b - a) * 100) / a : null };
}
function bkObjectifs() {
  return Array.isArray(cfg && cfg.bankObjectifs) ? cfg.bankObjectifs : [];
}
/* L'epargne remplit les objectifs dans l'ordre : le premier d'abord, le reste
   au suivant. Rien n'est bloque, c'est une lecture de l'epargne. */
function bkObjectifsCalcules() {
  let reste = bankEtat ? Math.max(0, bankEtat.savings || 0) : 0;
  return bkObjectifs().map((o) => {
    const alloue = Math.min(reste, o.cible);
    reste -= alloue;
    return { o, alloue, pct: Math.min(100, Math.floor((alloue * 100) / o.cible)) };
  });
}
/**
 * Le numero de la Carte Oryven : seize chiffres tires de l'UUID du compte.
 *
 * Quatre chiffres ne laissaient que 10 000 numeros possibles : au bout de
 * quelques centaines de joueurs, deux cartes portaient le meme. L'UUID Minecraft
 * fait 128 bits ; on en prend le reste modulo 10^16. Ce n'est pas une
 * empreinte, juste une reduction deterministe : un UUID donne toujours le
 * meme numero, sur n'importe quel appareil, sans rien stocker ni tirer au
 * hasard. Deux UUID distincts ne collisionnent que si leurs 128 bits ont le
 * meme reste, soit environ une chance sur 2*10^16 par paire.
 *
 * La carte est virtuelle (aucun lien avec une vraie banque) : le numero n'est
 * qu'un identifiant lisible du compte, qui ne donne aucun droit.
 */
function numeroCarteOryven(uuid) {
  const hex = String(uuid || "").replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) return "";
  const n = (BigInt("0x" + hex) % 10000000000000000n).toString().padStart(16, "0");
  return n.replace(/(\d{4})(?=\d)/g, "$1 ");
}
function bkNumeroCarte() {
  return numeroCarteOryven(cfg && cfg.account && cfg.account.uuid) || "•••• •••• •••• ••••";
}

/* -- Petites briques ----------------------------------------------------- */

const fmtDateCourte = (ms) => (ms ? new Date(ms).toLocaleString("fr-FR", {
  day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
}) : "—");

function bkPct(p) {
  return Math.abs(p).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " %";
}
/** Pastille d'evolution : ↗ +2,38 % (ou en OC quand le depart etait a zero). */
function bkPastille(v, suffixe) {
  if (!v) return el("span", "inv-var inv-plat", "—");
  const sens = v.delta > 0 ? "inv-up" : v.delta < 0 ? "inv-down" : "inv-plat";
  const fleche = v.delta > 0 ? "↗ +" : v.delta < 0 ? "↘ -" : "→ ";
  const corps = v.pct === null ? fmtCoins(Math.abs(v.delta)) + " OC" : bkPct(v.pct);
  return el("span", "inv-var " + sens, fleche + corps + (suffixe || ""));
}
function bkCourbe(points, l, h, classe) {
  const svg = document.createElementNS(INV_SVG, "svg");
  svg.setAttribute("viewBox", "0 0 " + l + " " + h);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", classe);
  if (!invTracer(svg, points, l, h)) return el("p", "bk-vide", "Pas encore assez d'historique pour tracer une courbe.");
  return svg;
}
function bkJauge(pct, classe) {
  const j = el("div", "bk-jauge" + (classe ? " " + classe : ""));
  const s = el("span", "");
  s.style.width = Math.max(0, Math.min(100, pct)) + "%";
  j.append(s);
  return j;
}
/** Un bloc du tableau de bord : titre, lien vers son detail, corps. */
function bkBloc(titre, lien, panneau, classe) {
  const bloc = el("section", "inv-carte bk-bloc" + (classe ? " " + classe : ""));
  const tete = el("div", "bk-bloc-tete");
  tete.append(el("h3", "bk-bloc-titre", titre));
  if (lien) {
    const b = el("button", "bk-lien", lien + " →");
    b.addEventListener("click", () => bkOuvrir(panneau));
    tete.append(b);
  }
  const corps = el("div", "bk-bloc-corps");
  bloc.append(tete, corps);
  return { bloc, corps };
}

/* -- Les blocs ----------------------------------------------------------- */

function bkPrincipal(premium) {
  const e = bankEtat;
  const carte = el("div", "inv-carte bk-principal" + (premium ? " bk-premium" : ""));
  carte.tabIndex = 0;
  carte.setAttribute("role", "button");
  carte.setAttribute("aria-label", "Compte principal : details");
  const g = el("div", "bk-pr-gauche");
  const tete = el("div", "bk-pr-tete");
  const badge = el("span", "bk-badge", bkNomCompte());
  badge.dataset.niveau = bkNiveau();
  tete.append(el("span", "inv-label", "Compte principal"), badge);
  const solde = el("div", "bk-pr-solde");
  solde.append(el("strong", "bk-pr-montant", fmtCoins(e.current)), el("span", "bk-pr-unite", "Ory Coins"));
  const ligne = el("div", "bk-pr-ligne");
  const serie = bkSerie(30, "courant");
  ligne.append(bkPastille(bkVariation(serie)), el("span", "bk-pr-quand", "sur 30 jours"));
  g.append(tete, solde, ligne, el("p", "bk-pr-sous", "Solde disponible sur ton compte courant"
    + (e.account_full ? " — plafond atteint (" + fmtCoins(e.current_max) + " OC)" : "")));
  const d = el("div", "bk-pr-droite");
  d.append(serie ? bkCourbe(serie, 300, 90, "bk-pr-courbe") : el("p", "bk-vide", "La courbe s'affichera avec ton historique."));
  carte.append(g, d);
  const ouvrir = () => bkOuvrir("compte");
  carte.addEventListener("click", ouvrir);
  carte.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); ouvrir(); } });
  return carte;
}

/* La Carte Oryven : purement virtuelle, aucun vrai numero. */
function bkCarteVirtuelle() {
  const c = el("div", "bank-carte bk-cv");
  c.dataset.niveau = bkNiveau();
  c.tabIndex = 0;
  c.setAttribute("role", "button");
  c.setAttribute("aria-label", "Carte Oryven : details du compte");
  const haut = el("div", "bank-carte-haut");
  haut.append(el("span", "bank-carte-marque", "Oryven Client"), el("span", "bank-carte-niveau", bkNiveau() === "basic" ? "Carte Oryven" : bkNomCompte()));
  const bas = el("div", "bank-carte-bas");
  bas.append(el("span", "", (cfg && cfg.account && cfg.account.name) || ""), el("span", "", "Virtuelle"));
  c.append(haut, el("span", "bank-puce", ""), el("span", "bk-cv-num", bkNumeroCarte()), bas);
  c.addEventListener("click", () => bkOuvrir("compte"));
  c.addEventListener("keydown", (ev) => { if (ev.key === "Enter") bkOuvrir("compte"); });
  return c;
}

const BK_ACTIONS = [
  ["depot", "⬇", "Deposer", "Vers ton epargne"],
  ["retrait", "⬆", "Retirer", "Vers ton compte courant"],
  ["virement", "⇄", "Virement", "Envoyer a un joueur"],
  ["recevoir", "⬋", "Recevoir", "D'un autre joueur"],
  ["historique", "☰", "Historique", "Toutes les operations"],
];
function bkActions(compact) {
  const barre = el("div", "bk-actions" + (compact ? " bk-actions-compact" : ""));
  for (const [id, ic, nom, sous] of BK_ACTIONS) {
    const b = el("button", "bk-action");
    b.dataset.bkAction = id;
    const txt = el("span", "bk-action-txt");
    txt.append(el("strong", "", nom), el("span", "", sous));
    b.append(el("span", "bk-action-ic", ic), txt);
    b.addEventListener("click", () => bkAction(id));
    barre.append(b);
  }
  return barre;
}
function bkAction(id) {
  if (id === "depot" || id === "retrait") {
    bkOuvrir("epargne", "bankEpMontant");
    /* Le bouton du sens choisi passe en premier plan. */
    $("bankDeposer").className = "btn " + (id === "depot" ? "solid" : "ghost");
    $("bankRetirer").className = "btn " + (id === "retrait" ? "solid" : "ghost");
  } else if (id === "virement") bkOuvrir("virement", "bankDest");
  else if (id === "recevoir") bkOuvrir("recevoir");
  else if (id === "historique") bkOuvrir("historique");
}

function bkBlocComptes() {
  const e = bankEtat;
  const { bloc, corps } = bkBloc("Mes comptes", "Details", "compte");
  const ligne = (nom, sous, montant, cible) => {
    const b = el("button", "bk-cpt");
    const g = el("span", "bk-cpt-txt");
    g.append(el("strong", "", nom), el("span", "", sous));
    b.append(g, el("span", "bk-cpt-montant", fmtCoins(montant) + " OC"));
    b.addEventListener("click", cible);
    corps.append(b);
  };
  ligne("Compte courant", e.account_full ? "Plafond atteint" : "Plafond " + fmtCoins(e.current_max) + " OC", e.current, () => bkOuvrir("compte"));
  ligne("Compte epargne", "+" + (e.interest_rate_bp / 100).toLocaleString("fr-FR") + " % toutes les 72 h", e.savings, () => bkOuvrir("epargne"));
  if (bkInvest && bkInvest.valeur > 0) {
    ligne("Portefeuille Invest", bkInvest.actifs + (bkInvest.actifs > 1 ? " actifs detenus" : " actif detenu"), bkInvest.valeur, () => go("invest"));
  }
  return bloc;
}

function bkLigneOp(h) {
  const row = el("div", "bk-op");
  const sens = h.amount > 0 ? "in" : h.amount < 0 ? "out" : "neutre";
  const ic = el("span", "bk-op-ic", BK_ICONES[h.type] || "•");
  ic.dataset.sens = sens;
  let desc = h.account === "epargne" ? "Compte epargne" : "Compte courant";
  if (h.other) desc = (h.type.endsWith("recu") ? "De " : "A ") + h.other;
  else if (h.detail && h.type !== "transfer") desc = h.detail;
  const txt = el("span", "bk-op-txt");
  txt.append(el("strong", "", LIBELLES_OPERATION[h.type] || h.type), el("span", "", desc));
  const droite = el("span", "bk-op-droite");
  droite.append(
    el("span", "bk-op-montant" + (h.amount > 0 ? " inv-up" : h.amount < 0 ? " inv-down" : ""),
      h.account === "objet" ? "" : (h.amount > 0 ? "+" : h.amount < 0 ? "-" : "") + fmtCoins(Math.abs(h.amount)) + " OC"),
    el("span", "bk-op-date", fmtDateCourte(h.at)));
  row.append(ic, txt, droite);
  return row;
}
function bkBlocOperations(n, titre) {
  const { bloc, corps } = bkBloc(titre || "Dernieres operations", "Voir tout", "historique");
  const lignes = (Array.isArray(bankEtat.history) ? bankEtat.history : []).filter((h) => h.account !== "objet").slice(0, n);
  if (!lignes.length) corps.append(el("p", "bk-vide", "Aucune operation pour l'instant."));
  for (const h of lignes) corps.append(bkLigneOp(h));
  return bloc;
}

function bkBlocEpargne() {
  const e = bankEtat;
  const { bloc, corps } = bkBloc("Epargne", "Gerer", "epargne");
  const haut = el("div", "bk-ep-haut");
  const m = el("div", "bk-ep-solde");
  m.append(el("strong", "", fmtCoins(e.savings)), el("span", "", "Ory Coins"));
  haut.append(m, el("span", "inv-var inv-up", "+" + (e.interest_rate_bp / 100).toLocaleString("fr-FR") + " % / 72 h"));
  corps.append(haut);
  const prochain = bkObjectifsCalcules().find((x) => x.alloue < x.o.cible);
  const objectifs = bkObjectifsCalcules();
  if (prochain || objectifs.length) {
    const x = prochain || objectifs[objectifs.length - 1];
    corps.append(el("div", "bk-ep-but", "Objectif : " + x.o.nom + " · " + fmtCoins(x.o.cible) + " OC"),
      bkJauge(x.pct, "bk-jauge-or"),
      el("div", "bk-ep-pct", x.pct + " % atteint" + (x.alloue < x.o.cible ? " · encore " + fmtCoins(x.o.cible - x.alloue) + " OC" : "")));
  } else {
    const pct = e.savings_max > 0 ? Math.floor((e.savings * 100) / e.savings_max) : 0;
    corps.append(el("div", "bk-ep-but", "Plafond d'epargne : " + fmtCoins(e.savings_max) + " OC"),
      bkJauge(pct, "bk-jauge-or"), el("div", "bk-ep-pct", pct + " % du plafond"));
  }
  corps.append(el("p", "bk-ep-note", e.interest_paused ? "Interets en pause : comptes pleins."
    : e.savings > 0 ? "Prochains interets le " + fmtDate(e.next_interest_at) + " : environ +" + fmtCoins(e.next_interest_estimate) + " OC"
      : "Depose des Ory Coins pour toucher des interets toutes les 72 h."));
  const acts = el("div", "bk-bloc-acts");
  const a = el("button", "btn solid tight", "Alimenter");
  a.addEventListener("click", () => bkAction("depot"));
  const r = el("button", "btn ghost tight", "Retirer");
  r.addEventListener("click", () => bkAction("retrait"));
  const g = el("button", "btn ghost tight", "Gerer mon objectif");
  g.addEventListener("click", () => bkOuvrir("epargne", "bkObjNom"));
  acts.append(a, r, g);
  corps.append(acts);
  return bloc;
}

function bkBlocAbonnement() {
  const e = bankEtat;
  const { bloc, corps } = bkBloc("Mon abonnement", "Gerer mon abonnement", "abonnement");
  const ligne = (nom, valeur, sous, actif) => {
    const l = el("div", "bk-ab-ligne");
    const g = el("span", "bk-ab-txt");
    g.append(el("strong", "", nom), el("span", "", sous));
    l.append(g, el("span", "bk-ab-statut" + (actif ? " actif" : ""), valeur));
    corps.append(l);
  };
  const quand = (auto, ms) => (auto ? "Renouvellement le " : "Prend fin le ") + fmtDate(ms);
  ligne(bkNomCompte(), e.tier === "basic" ? "Gratuit" : "Actif",
    e.tier === "basic" ? "Forfait de base, sans echeance" : quand(e.auto_renew, e.tier_expires_at), e.tier !== "basic");
  const mods = (Array.isArray(e.modules) ? e.modules : []).filter((m) => m.active);
  ligne("Options", mods.length ? mods.length + " active" + (mods.length > 1 ? "s" : "") : "Aucune",
    mods.length ? mods.map((m) => m.nom).join(", ") : "Extra+, Businessman, Trader…", mods.length > 0);
  return bloc;
}

function bkBlocAnalyse(patrimoine) {
  const { bloc, corps } = bkBloc(patrimoine ? "Evolution du patrimoine" : "Analyse du compte", "", "", "bk-bloc-large bk-analyse");
  const tete = bloc.querySelector(".bk-bloc-tete");
  const per = el("div", "bk-periodes");
  for (const j of BK_PERIODES) {
    const b = el("button", "inv-periode" + (j === bkPeriode ? " on" : ""), j + " jours");
    b.addEventListener("click", () => { bkPeriode = j; bkPeindre(); });
    per.append(b);
  }
  tete.append(per);
  const serie = bkSerie(bkPeriode, "total");
  const flux = bkFlux(bkPeriode);
  if (!serie || !flux) {
    corps.append(el("p", "bk-vide", "L'analyse arrive avec la prochaine mise a jour du relais."));
    return bloc;
  }
  const grille = el("div", "bk-an-grille");
  const graphe = el("div", "bk-an-graphe");
  const v = bkVariation(serie);
  const legende = el("div", "bk-an-legende");
  legende.append(el("span", "inv-label", patrimoine ? "Courant + epargne" : "Solde total (courant + epargne)"), bkPastille(v, " sur " + bkPeriode + " j"));
  graphe.append(legende, bkCourbe(serie, 600, 150, "bk-an-courbe"));
  if (patrimoine && bkInvest && bkInvest.valeur > 0) {
    graphe.append(el("p", "bk-an-note", "Hors investissements : ton portefeuille Invest vaut " + fmtCoins(bkInvest.valeur) + " OC aujourd'hui."));
  }
  const stats = el("div", "bk-an-stats");
  const stat = (nom, valeur, classe) => {
    const s = el("div", "bk-an-stat");
    s.append(el("span", "inv-label", nom), el("strong", classe, valeur));
    stats.append(s);
  };
  stat("Entrees", "+" + fmtCoins(flux.entrees) + " OC", "inv-up");
  stat("Sorties", "-" + fmtCoins(flux.sorties) + " OC", "inv-down");
  stat("Bilan", (flux.bilan >= 0 ? "+" : "-") + fmtCoins(Math.abs(flux.bilan)) + " OC", flux.bilan >= 0 ? "inv-up" : "inv-down");
  grille.append(graphe, stats);
  corps.append(grille);
  return bloc;
}

function bkBlocObjectifs(n) {
  const { bloc, corps } = bkBloc("Objectifs d'epargne", "Gerer", "epargne");
  const liste = bkObjectifsCalcules();
  if (!liste.length) {
    corps.append(el("p", "bk-vide", "Aucun objectif. Fixe-toi un but : ton epargne le remplira au fil des depots."));
  }
  for (const x of liste.slice(0, n)) {
    const o = el("div", "bk-obj");
    const l = el("div", "bk-obj-ligne");
    l.append(el("strong", "", x.o.nom), el("span", "bk-obj-pct", x.pct + " %"));
    o.append(l, bkJauge(x.pct, "bk-jauge-or"), el("span", "bk-obj-chiffres", fmtCoins(x.alloue) + " / " + fmtCoins(x.o.cible) + " OC"));
    corps.append(o);
  }
  if (liste.length > n) corps.append(el("p", "bk-vide", "+ " + (liste.length - n) + " autre(s) objectif(s)"));
  const b = el("button", "btn ghost tight bk-obj-nouveau", "+ Nouvel objectif");
  b.disabled = liste.length >= 6;
  b.addEventListener("click", () => bkOuvrir("epargne", "bkObjNom"));
  corps.append(b);
  return bloc;
}

/** Les limites qui s'appliquent vraiment au compte (plafond > 0). */
function bkLimitesLignes() {
  const l = (bankEtat && bankEtat.limits) || {};
  const out = [];
  const r = l.reception;
  if (r && r.max > 0) out.push({ nom: "Reception", used: r.used, max: r.max, oc: true, sous: "sur " + r.window_h + " h glissantes" });
  const cs = l.cosmetics_sent;
  if (cs && cs.max > 0) out.push({ nom: "Cosmetiques envoyes", used: cs.used, max: cs.max, oc: false, sous: "sur " + cs.window_days + " jours" });
  const cr = l.cosmetics_received;
  if (cr && cr.max > 0) out.push({ nom: "Cosmetiques recus", used: cr.used, max: cr.max, oc: false, sous: "sur " + cr.window_days + " jours" });
  return out;
}
function bkBlocLimites() {
  const { bloc, corps } = bkBloc("Mes limites", "Details", "compte");
  const lignes = bkLimitesLignes();
  if (!lignes.length) corps.append(el("p", "bk-vide", "Aucune limite ne s'applique a ton compte."));
  for (const x of lignes) {
    const d = el("div", "bk-lim");
    const t = el("div", "bk-lim-ligne");
    t.append(el("span", "", x.nom), el("strong", x.used >= x.max ? "inv-down" : "",
      fmtCoins(x.used) + " / " + fmtCoins(x.max) + (x.oc ? " OC" : "")));
    d.append(t, bkJauge(x.max > 0 ? (x.used * 100) / x.max : 0, x.used >= x.max ? "bk-jauge-plein" : ""), el("span", "bk-lim-sous", x.sous));
    corps.append(d);
  }
  return bloc;
}

/* -- Interface Black Premium : le patrimoine ----------------------------- */

function bkPatrimoineTotal() {
  const e = bankEtat;
  const inv = bkInvest && bkInvest.valeur > 0 ? bkInvest.valeur : 0;
  const carte = el("div", "inv-carte bk-pat-total");
  const tete = el("div", "bk-pr-tete");
  const badge = el("span", "bk-badge", bkNomCompte());
  badge.dataset.niveau = bkNiveau();
  tete.append(el("span", "inv-label", "Patrimoine total"), badge);
  const m = el("div", "bk-pr-solde");
  m.append(el("strong", "bk-pr-montant", fmtCoins(e.current + e.savings + inv)), el("span", "bk-pr-unite", "Ory Coins"));
  const ligne = el("div", "bk-pr-ligne");
  ligne.append(bkPastille(bkVariation(bkSerie(30, "total"))), el("span", "bk-pr-quand", "courant + epargne, sur 30 jours"));
  const lien = el("button", "bk-lien", "Details du compte →");
  lien.addEventListener("click", () => bkOuvrir("compte"));
  carte.append(tete, m, ligne, el("p", "bk-pr-sous", "Compte courant + epargne + investissements"), lien);
  return carte;
}
function bkRepartition() {
  const e = bankEtat;
  const inv = bkInvest && bkInvest.valeur > 0 ? bkInvest.valeur : 0;
  const parts = [
    ["bk-rep-courant", "Compte courant", e.current, () => bkOuvrir("compte")],
    ["bk-rep-epargne", "Epargne", e.savings, () => bkOuvrir("epargne")],
    ["bk-rep-invest", "Investissements", inv, () => go("invest")],
  ];
  const total = parts.reduce((s, p) => s + p[2], 0);
  const carte = el("div", "inv-carte bk-rep");
  carte.append(el("span", "inv-label", "Repartition du patrimoine"));
  const barre = el("div", "bk-rep-barre");
  for (const [cle, , v] of parts) {
    if (v <= 0) continue;
    const s = el("span", cle);
    s.style.width = ((v * 100) / Math.max(1, total)) + "%";
    barre.append(s);
  }
  carte.append(barre);
  for (const [cle, nom, v, cible] of parts) {
    const b = el("button", "bk-rep-ligne");
    const point = el("span", "bk-rep-point " + cle);
    const pct = total > 0 ? (v * 100) / total : 0;
    b.append(point, el("span", "bk-rep-nom", nom), el("span", "bk-rep-pct", bkPct(pct)), el("strong", "bk-rep-val", fmtCoins(v) + " OC"));
    b.addEventListener("click", cible);
    carte.append(b);
  }
  return carte;
}
/* Un bloc du tableau de bord qui plante ne doit pas emporter toute la page :
   il est remplace par une ligne qui dit pourquoi, les autres s'affichent. */
function bkSur(nom, fabrique) {
  try {
    return fabrique();
  } catch (e) {
    console.error("Banque, bloc " + nom + " : ", e);
    return el("p", "bk-vide", "Bloc « " + nom + " » indisponible : " + (e && e.message ? e.message : "erreur"));
  }
}

function bkPeindrePatrimoine(box) {
  const haut = el("div", "bk-pat-haut");
  haut.append(bkSur("patrimoine", bkPatrimoineTotal), bkSur("repartition", bkRepartition));
  box.append(haut, bkSur("actions", () => bkActions(true)), bkSur("analyse", () => bkBlocAnalyse(true)));
  const bas = el("div", "bk-pat-bas");
  const milieu = el("div", "bk-colonne");
  milieu.append(bkSur("epargne", bkBlocEpargne), bkSur("objectifs", () => bkBlocObjectifs(4)));
  const col = el("div", "bk-colonne");
  col.append(bkSur("abonnement", bkBlocAbonnement), bkSur("limites", bkBlocLimites));
  bas.append(bkSur("activite", () => bkBlocOperations(6, "Activite recente")), milieu, col);
  box.append(bas);
}

/* -- Interface standard (et classique pour le Black) --------------------- */

function bkPeindreStandard(box, premium) {
  const hero = el("div", "bk-hero");
  hero.append(bkSur("compte", () => bkPrincipal(premium)), bkSur("carte", bkCarteVirtuelle));
  box.append(hero, bkSur("actions", () => bkActions(false)));
  const g = el("div", "bk-grille");
  g.append(bkSur("comptes", bkBlocComptes), bkSur("activite", () => bkBlocOperations(5)),
    bkSur("epargne", bkBlocEpargne), bkSur("abonnement", bkBlocAbonnement),
    bkSur("analyse", () => bkBlocAnalyse(false)), bkSur("objectifs", () => bkBlocObjectifs(3)),
    bkSur("limites", bkBlocLimites));
  box.append(g);
}

function bkPeindre() {
  const box = $("bkDash");
  if (!box || !bankEtat) return;
  const vue = bkVue();
  box.dataset.vue = vue;
  box.dataset.niveau = bkNiveau();
  $("bkParametres").hidden = bankEtat.tier !== "black";
  box.replaceChildren();
  try {
    if (vue === "patrimoine") bkPeindrePatrimoine(box);
    else bkPeindreStandard(box, vue === "classique");
  } catch (e) {
    console.error("Banque : ", e);
    box.append(el("p", "bk-vide", "Affichage de la banque impossible : " + (e && e.message ? e.message : "erreur")));
  }
  bkSur("objectifs-panneau", bkPeindreObjectifsPanneau);
  bkSur("recevoir", bkPeindreRecevoir);
  for (const r of document.querySelectorAll('input[name="bkApparence"]')) r.checked = r.value === vue;
  /* Un compte qui perd le Black ne garde pas les parametres ouverts. */
  if ($("bkPanneau").dataset.pan === "parametres" && bankEtat.tier !== "black") bkFermerPanneau();
}

/* -- Les panneaux de detail ---------------------------------------------- */

function bkOuvrir(nom, focusId) {
  if (!BK_PANNEAUX[nom]) return;
  if (nom === "parametres" && !(bankEtat && bankEtat.tier === "black")) return;
  const p = $("bkPanneau");
  p.dataset.pan = nom;
  $("bkDash").hidden = true;
  p.hidden = false;
  $("bkPanTitre").textContent = BK_PANNEAUX[nom];
  for (const x of p.querySelectorAll(".bk-pan")) x.hidden = x.dataset.pan !== nom;
  $("bank").scrollTop = 0;
  const n = focusId ? $(focusId) : null;
  if (n && !n.disabled) {
    try { n.focus({ preventScroll: true }); } catch { n.focus(); }
  }
}
function bkFermerPanneau() {
  const p = $("bkPanneau");
  if (!p) return;
  p.hidden = true;
  delete p.dataset.pan;
  $("bkDash").hidden = false;
  $("bankDeposer").className = "btn solid";
  $("bankRetirer").className = "btn ghost";
}
function bkPanneauOuvert() {
  const p = $("bkPanneau");
  return !!p && !p.hidden;
}

function bkPeindreRecevoir() {
  $("bkRecPseudo").textContent = (cfg && cfg.account && cfg.account.name) || "—";
  const box = $("bkRecLimites");
  box.replaceChildren();
  const l = (bankEtat && bankEtat.limits) || {};
  const r = l.reception;
  if (r && r.max > 0) {
    box.append(bankTuile("Tu peux encore recevoir", fmtCoins(Math.max(0, r.max - r.used)) + " OC", r.used >= r.max ? "warn" : "good",
      "Plafond de " + fmtCoins(r.max) + " OC sur " + r.window_h + " h glissantes, selon ton forfait."));
  }
  box.append(bankTuile("Compte courant", fmtCoins(bankEtat.current) + " / " + fmtCoins(bankEtat.current_max) + " OC",
    bankEtat.account_full ? "warn" : "", bankEtat.account_full
      ? "Ton compte courant est plein : un virement ne pourra pas arriver."
      : "Place restante : " + fmtCoins(Math.max(0, bankEtat.current_max - bankEtat.current)) + " OC."));
  const cr = l.cosmetics_received;
  if (cr && cr.max > 0) {
    box.append(bankTuile("Cosmetiques a recevoir", fmtCoins(Math.max(0, cr.max - cr.used)) + " / " + cr.max, "",
      "Sur " + cr.window_days + " jours glissants."));
  }
}

function bkPeindreObjectifsPanneau() {
  const box = $("bkObjListe");
  box.replaceChildren();
  const liste = bkObjectifsCalcules();
  if (!liste.length) box.append(el("p", "bk-vide", "Aucun objectif pour l'instant."));
  liste.forEach((x, i) => {
    const row = el("div", "bk-obj bk-obj-gere");
    const l = el("div", "bk-obj-ligne");
    l.append(el("strong", "", (i + 1) + ". " + x.o.nom), el("span", "bk-obj-chiffres", fmtCoins(x.alloue) + " / " + fmtCoins(x.o.cible) + " OC · " + x.pct + " %"));
    const acts = el("div", "bk-obj-acts");
    const haut = el("button", "btn ghost tight", "↑");
    haut.title = "Remonter (rempli plus tot)";
    haut.disabled = i === 0;
    haut.addEventListener("click", () => {
      const o = bkObjectifs().slice();
      [o[i - 1], o[i]] = [o[i], o[i - 1]];
      bkObjectifsEnregistrer(o, "Ordre des objectifs mis a jour.");
    });
    const sup = el("button", "btn ghost tight", "Supprimer");
    sup.addEventListener("click", () => {
      bkObjectifsEnregistrer(bkObjectifs().filter((o) => o.id !== x.o.id), "Objectif « " + x.o.nom + " » supprime.");
    });
    acts.append(haut, sup);
    row.append(l, bkJauge(x.pct, "bk-jauge-or"), acts);
    box.append(row);
  });
  $("bkObjAjouter").disabled = liste.length >= 6;
}

async function bkObjectifsEnregistrer(liste, reussite) {
  try {
    cfg = await eg.cfgSet({ bankObjectifs: liste });
    bankMessage(reussite, "good");
  } catch (e) {
    bankMessage("Objectifs non enregistres : " + e.message, "bad");
  }
  bkPeindre();
}

$("bkObjForm").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const nom = $("bkObjNom").value.trim();
  const cible = Number($("bkObjCible").value);
  if (!nom) { bankMessage("Donne un nom a ton objectif.", "bad"); return; }
  if (!Number.isInteger(cible) || cible <= 0) { bankMessage("Cible invalide : un nombre entier d'OC superieur a 0.", "bad"); return; }
  const liste = bkObjectifs();
  if (liste.length >= 6) { bankMessage("Six objectifs au plus.", "bad"); return; }
  const id = bankCle().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16);
  bkObjectifsEnregistrer(liste.concat([{ id, nom, cible }]), "Objectif « " + nom + " » ajoute.");
  $("bkObjNom").value = "";
  $("bkObjCible").value = "";
});

$("bkRecCopier").addEventListener("click", async () => {
  const pseudo = (cfg && cfg.account && cfg.account.name) || "";
  if (!pseudo) return;
  try {
    await navigator.clipboard.writeText(pseudo);
    bankMessage("Pseudo copie : " + pseudo + ".", "good");
  } catch (e) {
    bankMessage("Copie impossible : " + e.message, "bad");
  }
});

/* Le changement d'apparence est immediat ; il n'est memorise qu'ensuite. */
for (const r of document.querySelectorAll('input[name="bkApparence"]')) {
  r.addEventListener("change", async () => {
    if (!r.checked || !bankEtat || bankEtat.tier !== "black") return;
    if (cfg) cfg.bankTheme = r.value;
    bkPeindre();
    try {
      cfg = await eg.cfgSet({ bankTheme: r.value });
      bankMessage(r.value === "patrimoine" ? "Interface Black Premium activee." : "Interface classique activee.", "good");
    } catch (e) {
      bankMessage("Choix non memorise : " + e.message, "bad");
    }
  });
}

$("bkRetour").addEventListener("click", bkFermerPanneau);
$("bkParametres").addEventListener("click", () => bkOuvrir("parametres"));

/** La valeur du portefeuille Invest, pour « Mes comptes » et le patrimoine. */
async function bkLireInvest() {
  if (typeof eg.investState !== "function") return;
  try {
    const r = await eg.investState();
    bkInvest = r && r.ok === true && r.portefeuille
      ? { valeur: Number(r.portefeuille.valeur) || 0, actifs: Number(r.portefeuille.utilises) || 0 }
      : null;
  } catch (e) {
    bkInvest = null;
  }
  if (currentView() === "bank" && bankEtat) bkPeindre();
}

/** Verrouille (ou libere) les operations de la page quand le compte est gele. */
function bankGelAppliquer(gele) {
  for (const id of ["bankEnvoyer", "bankCadeau", "bankDeposer", "bankRetirer", "bankDest", "bankMontant",
    "bankCadeauDest", "bankCadeauPiece", "bankEpMontant"]) {
    const n = $(id);
    if (n) n.disabled = gele;
  }
  $("bankAuto").disabled = gele || !bankEtat || bankEtat.tier === "basic";
}

async function bankModuleAcheter(m) {
  if (!bankEtat) return;
  const options = Array.isArray(m.engagements) && m.engagements.length
    ? m.engagements
    : [{ mois: 1, prix: m.prix_mois, reduction_pm: 0 }];
  const titre = (m.active ? "Prolonger " + m.nom : "Prendre " + m.nom) + " ?";
  const lead = "Choisis la duree de ton engagement — les engagements longs donnent une reduction. " + descriptionModule(m);
  const mois = await choisirEngagement(titre, lead, options, "", "Valider et payer", abMois);
  if (!mois) return;
  await bankOperation("module", { module: m.id, mois, idempotency_key: bankCle() },
    m.nom + (m.active ? " prolonge." : " actif."));
}

async function bankModuleAnnuler(m) {
  if (!bankEtat) return;
  const r = m.refund_estimate || 0;
  const ok = await demanderConfirmation("Annuler " + m.nom + " ?",
    "Le temps non utilise est rembourse au prorata (environ " + fmtCoins(r)
    + " Ory Coins). Le module s'arrete tout de suite.", "Annuler le module");
  if (!ok) return;
  await bankOperation("module_cancel", { module: m.id, idempotency_key: bankCle() }, m.nom + " annule.");
}

function bankModuleAuto(m, actif) {
  bankOperation("settings", { modules: { [m.id]: actif } },
    actif ? "Renouvellement de " + m.nom + " active." : "Renouvellement de " + m.nom + " desactive.");
}

$("bankAuto").addEventListener("change", () => {
  bankOperation("settings", { auto_renew: $("bankAuto").checked },
    $("bankAuto").checked ? "Renouvellement du forfait active." : "Renouvellement du forfait desactive.");
});

if (eg.onBankChanged) {
  eg.onBankChanged(() => { if (currentView() === "bank" && !bankOccupe) renderBank(); });
}

/* =========================================================================
   Invest : la bourse virtuelle
   =========================================================================

   Tout chiffre affiche vient du relais (eg.investState, eg.investOp) : prix,
   variations, soldes, limite de trois actifs, droit de creer un actif. Seule
   l'ESTIMATION du cout d'un ordre est calculee ici, avec EXACTEMENT la
   formule du relais (site/plugins/oryven/src/Noyau/Invest.php) ; le serveur
   recalcule tout a l'execution et peut refuser. */

let invEtat = null;
let invOccupe = false;
let invFiltre = "tous";
let invDetailId = null;
let invDetailActif = null;
let invDetailJeton = 0;
let invPeriode = "24h";
let invOrdre = null;      // { sens: "achat" | "vente", actif } pendant un ordre

const INV_SVG = "http://www.w3.org/2000/svg";
const fmtOC = (n) => fmtCoins(n) + " OC";

function invMessage(texte, sorte) {
  const m = $("invMsg");
  m.textContent = texte || "";
  m.hidden = !texte;
  m.classList.toggle("bad", sorte === "bad");
  m.classList.toggle("good", sorte === "good");
}

/* ---- Estimation : la formule du relais, en entiers exacts ----

   BigInt parce que reserve_oc * quantite depasse 2^53 pour un gros actif :
   en nombres flottants, l'estimation s'ecarterait du prix que le serveur
   facture. Les arrondis sont ceux du relais : achat au plafond, vente au
   plancher, frais au plafond. */
function invCoutAchat(ro, q, ra) {
  const den = BigInt(ra) - BigInt(q);
  if (den <= 0n) return Infinity;
  return Number((BigInt(ro) * BigInt(q) + den - 1n) / den);
}
function invProduitVente(ro, q, ra) {
  return Number((BigInt(ro) * BigInt(q)) / (BigInt(ra) + BigInt(q)));
}
function invFrais(base, pb) {
  if (!Number.isFinite(base)) return Infinity;
  if (!(pb > 0)) return 0;
  return Number((BigInt(base) * BigInt(pb) + 9999n) / 10000n);
}
/* Plus grand nombre d'actions achetables avec `solde`, frais compris. */
function invMaxAchat(ro, ra, solde, pb, poolMin, maxOp, com) {
  let haut = Math.min(ra - poolMin, maxOp);
  if (haut < 1 || solde < 1) return 0;
  let bas = 0;
  while (bas < haut) {
    const m = Math.floor((bas + haut + 1) / 2);
    const base = invCoutAchat(ro, m, ra);
    if (base + invFrais(base, pb) + invFrais(base, com) <= solde) bas = m;
    else haut = m - 1;
  }
  return bas;
}

/* ---- Mise en forme ---- */

/* Variation en pour-mille : 124 = +12,4 %. */
function invVarTexte(pm) {
  const v = Number(pm || 0) / 10;
  const s = Math.abs(v).toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (v > 0 ? "+" : v < 0 ? "-" : "") + s + " %";
}
function invVarClasse(pm) {
  return pm > 0 ? "inv-up" : pm < 0 ? "inv-down" : "inv-plat";
}
function invVar(pm, suffixe) {
  return el("span", "inv-var " + invVarClasse(pm), invVarTexte(pm) + (suffixe || ""));
}
function invSigne(n) {
  return (n > 0 ? "+" : n < 0 ? "-" : "") + fmtCoins(Math.abs(n)) + " OC";
}
function invCompact(n) {
  const v = Number(n || 0);
  const a = Math.abs(v);
  const f = (x, d) => x.toLocaleString("en-US", { maximumFractionDigits: d });
  if (a >= 1e9) return f(v / 1e9, 2) + " Md";
  if (a >= 1e6) return f(v / 1e6, 2) + " M";
  if (a >= 1e4) return f(v / 1e3, 1) + " k";
  return f(v, 0);
}
function invPourcent(pb) {
  return (pb / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " %";
}
/* Frais d'un ordre sur cet actif : ceux du marche, plus la commission de son
   createur (nulle sur ton propre actif). */
function invFraisTexte(a) {
  const pb = (invEtat && invEtat.config && invEtat.config.frais_pb) || 0;
  const com = (a && a.commission_pb) || 0;
  return invPourcent(pb + com) + (com ? " dont " + invPourcent(com) + " au createur" : "");
}
function invTeinte(sym) {
  let h = 0;
  for (const c of String(sym || "")) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}
function invLogoTexte(a) {
  return Array.from(String(a.logo || a.symbole || "?")).slice(0, 2).join("");
}
function invPoserLogo(n, a) {
  n.textContent = invLogoTexte(a);
  n.style.setProperty("--inv-teinte", String(invTeinte(a.symbole)));
}
function invLogo(a, grand) {
  const s = el("span", grand ? "inv-logo inv-logo-l" : "inv-logo");
  invPoserLogo(s, a);
  return s;
}
function invStat(cle, valeur, classe) {
  const d = el("div", "inv-stat");
  d.appendChild(el("span", "inv-label", cle));
  d.appendChild(el("strong", classe || "", valeur));
  return d;
}

/* ---- Graphiques (SVG, sans bibliotheque) ---- */

/* La courbe s'arrete au dernier ordre ; on la prolonge jusqu'a maintenant
   au prix actuel, sinon un actif calme aurait une courbe qui finit au
   milieu du cadre. */
function invAvecMaintenant(points, prix) {
  const p = Array.isArray(points) ? points.slice() : [];
  const dernier = p.length ? p[p.length - 1].t : 0;
  p.push({ t: Math.max(Date.now(), dernier + 1), p: prix });
  return p;
}
function invTracer(svg, points, l, h) {
  svg.replaceChildren();
  if (!Array.isArray(points) || points.length < 2) return false;
  const ts = points.map((x) => x.t);
  const ps = points.map((x) => x.p);
  const t0 = Math.min(...ts);
  let t1 = Math.max(...ts);
  let p0 = Math.min(...ps);
  let p1 = Math.max(...ps);
  if (t1 === t0) t1 = t0 + 1;
  if (p1 === p0) { p0 -= 1; p1 += 1; }
  const marge = (p1 - p0) * 0.12;
  p0 -= marge;
  p1 += marge;
  const coords = points.map((x) => (((x.t - t0) / (t1 - t0)) * l).toFixed(1) + ","
    + (h - ((x.p - p0) / (p1 - p0)) * h).toFixed(1));
  const hausse = ps[ps.length - 1] >= ps[0];
  const aire = document.createElementNS(INV_SVG, "polygon");
  aire.setAttribute("points", "0," + h + " " + coords.join(" ") + " " + l + "," + h);
  aire.setAttribute("class", hausse ? "inv-aire inv-aire-up" : "inv-aire inv-aire-down");
  const trait = document.createElementNS(INV_SVG, "polyline");
  trait.setAttribute("points", coords.join(" "));
  trait.setAttribute("class", hausse ? "inv-trait inv-trait-up" : "inv-trait inv-trait-down");
  svg.appendChild(aire);
  svg.appendChild(trait);
  return true;
}
/* Valeur dans le temps des positions ACTUELLES : somme, pour chaque actif
   detenu, des actions detenues fois le prix connu a cet instant. */
function invCourbePortefeuille(actifs) {
  let fin = Date.now();
  const temps = new Set();
  for (const a of actifs) {
    for (const x of a.spark || []) { temps.add(x.t); fin = Math.max(fin, x.t + 1); }
  }
  temps.add(fin);
  return [...temps].sort((x, y) => x - y).map((t) => {
    let v = 0;
    for (const a of actifs) {
      const s = a.spark || [];
      let prix = s.length ? s[0].p : a.prix;
      for (const x of s) { if (x.t <= t) prix = x.p; else break; }
      if (t >= fin) prix = a.prix;
      v += prix * a.position.actions;
    }
    return { t, p: v };
  });
}

/* ---- Lecture et peinture ---- */

async function renderInvest() {
  /* Meme principe que la banque : le dernier etat connu tout de suite, puis
     la mise a jour sur place. Le detail d'un actif ouvert se relit apres. */
  if (invEtat) {
    $("invCorps").hidden = false;
    invPeindre();
  } else {
    invMessage("Chargement du marche...", "");
  }
  let r;
  try {
    r = await eg.investState();
  } catch (e) {
    r = { ok: false, message: "Invest injoignable : " + e.message };
  }
  const ferme = r && r.error === "compte_hors_ligne";
  $("invFerme").hidden = !ferme;
  if (ferme) {
    $("invCorps").hidden = true;
    invMessage("");
    return;
  }
  if (!r || r.ok !== true) {
    invMessage(r && r.message ? r.message : "Invest indisponible.", "bad");
    $("invCorps").hidden = !invEtat;
    return;
  }
  invEtat = r;
  if ($("invMsg").textContent === "Chargement du marche...") invMessage("");
  $("invCorps").hidden = false;
  invPeindre();
  if (invDetailId !== null) await invOuvrirDetail(invDetailId, true);
}

function invPeindre() {
  const e = invEtat;
  const pf = e.portefeuille || {};
  const actifs = pf.actifs || [];

  $("invPfValeur").textContent = fmtOC(pf.valeur);
  const courbe = invCourbePortefeuille(actifs);
  const debut = courbe.length ? courbe[0].p : 0;
  const var24 = debut > 0 ? Math.trunc(((pf.valeur - debut) * 1000) / debut) : 0;
  const v = $("invPfVar");
  v.className = "inv-var " + invVarClasse(var24);
  v.textContent = invVarTexte(var24) + " (24 h)";
  v.hidden = !actifs.length;
  const plein = pf.utilises >= pf.max;
  $("invPfSlots").textContent = pf.utilises + "/" + pf.max + " actifs detenus"
    + (plein ? " · Limite atteinte" : "")
    + (actifs.length ? " · Plus-value " + invSigne(pf.plus_value) : "");
  $("invPfSlots").classList.toggle("inv-plein", plein);
  invTracer($("invPfCourbe"), actifs.length ? courbe : [], 300, 70);
  $("invSolde").textContent = fmtOC(e.solde);

  invPeindreTable();
  invPeindreTops();
  invPeindreNiveaux($("invNiveaux"));
  invPeindrePositions();
  invPeindreOrdres();
  invPeindreActif();
  invPeindreActus();
}

function invFiltrer(marche) {
  const q = ($("invRecherche").value || "").trim().toLowerCase();
  let l = marche.filter((a) => !q || a.symbole.toLowerCase().includes(q) || a.nom.toLowerCase().includes(q));
  if (invFiltre === "populaires") {
    l = l.slice().sort((a, b) => b.volume_24h - a.volume_24h || b.capitalisation - a.capitalisation);
  } else if (invFiltre === "hausses") {
    l = l.filter((a) => a.variation_24h > 0).sort((a, b) => b.variation_24h - a.variation_24h);
  } else if (invFiltre === "baisses") {
    l = l.filter((a) => a.variation_24h < 0).sort((a, b) => a.variation_24h - b.variation_24h);
  }
  return l;
}

function invPeindreTable() {
  const t = $("invTable");
  t.replaceChildren();
  const tete = el("div", "inv-rang inv-entete");
  for (const c of ["Actif", "Prix", "24 h", "Capitalisation", "Volume 24 h", "Tendance"]) tete.appendChild(el("span", "", c));
  t.appendChild(tete);
  const liste = invFiltrer((invEtat && invEtat.marche) || []);
  if (!liste.length) {
    t.appendChild(el("p", "hint inv-vide", invFiltre === "hausses" ? "Aucun actif en hausse sur 24 h."
      : invFiltre === "baisses" ? "Aucun actif en baisse sur 24 h."
      : ((invEtat && invEtat.marche) || []).length ? "Aucun actif ne correspond."
      : "Le marche est vide : aucun actif n'est coté pour l'instant. Les actifs créés par les joueurs apparaîtront ici."));
    return;
  }
  for (const a of liste) {
    const row = el("button", "inv-rang inv-rangee");
    row.type = "button";
    const nom = el("span", "inv-cell-nom");
    nom.appendChild(invLogo(a));
    const txt = el("span", "inv-nom-txt");
    txt.appendChild(el("strong", "", a.nom));
    txt.appendChild(el("span", "inv-sym", a.symbole + (a.position ? " · detenu" : "") + (a.suspendu ? " · suspendu" : "")));
    nom.appendChild(txt);
    row.appendChild(nom);
    row.appendChild(el("span", "inv-num", fmtOC(a.prix)));
    row.appendChild(invVar(a.variation_24h));
    row.appendChild(el("span", "inv-num", invCompact(a.capitalisation) + " OC"));
    row.appendChild(el("span", "inv-num", invCompact(a.volume_24h) + " OC"));
    const spark = document.createElementNS(INV_SVG, "svg");
    spark.setAttribute("viewBox", "0 0 100 28");
    spark.setAttribute("preserveAspectRatio", "none");
    spark.setAttribute("class", "inv-spark");
    invTracer(spark, invAvecMaintenant(a.spark, a.prix), 100, 28);
    row.appendChild(spark);
    row.addEventListener("click", () => invOuvrirDetail(a.id));
    t.appendChild(row);
  }
}

function invPeindreTops() {
  const m = (invEtat && invEtat.marche) || [];
  const remplir = (id, liste, vide) => {
    const box = $(id);
    box.replaceChildren();
    if (!liste.length) { box.appendChild(el("p", "hint", vide)); return; }
    for (const a of liste) {
      const r = el("button", "inv-top-ligne");
      r.type = "button";
      r.appendChild(invLogo(a));
      const n = el("span", "inv-nom-txt");
      n.appendChild(el("strong", "", a.symbole));
      n.appendChild(el("span", "inv-sym", fmtOC(a.prix)));
      r.appendChild(n);
      r.appendChild(invVar(a.variation_24h));
      r.addEventListener("click", () => { invChoisirOnglet("marche"); invOuvrirDetail(a.id); });
      box.appendChild(r);
    }
  };
  remplir("invTopHausses", m.filter((a) => a.variation_24h > 0)
    .sort((a, b) => b.variation_24h - a.variation_24h).slice(0, 3), "Aucune hausse sur 24 h.");
  remplir("invTopBaisses", m.filter((a) => a.variation_24h < 0)
    .sort((a, b) => a.variation_24h - b.variation_24h).slice(0, 3), "Aucune baisse sur 24 h.");
}

/* Ce que chaque compte permet. Les regles (limite d'actifs, forfait minimum
   pour creer, nombre d'actifs crees) viennent du relais. */
function invPeindreNiveaux(box) {
  const c = (invEtat && invEtat.config) || {};
  const cr = c.creation || {};
  const rang = { basic: 0, gold: 1, black: 2 };
  const moi = ((invEtat && invEtat.peut_creer) || {}).tier || "basic";
  box.replaceChildren();
  for (const [id, nom] of [["basic", "Basic"], ["gold", "Gold"], ["black", "Black"]]) {
    const creer = rang[id] >= (rang[cr.min_tier] ?? 9);
    const l = el("div", "inv-niveau" + (id === moi ? " on" : ""));
    l.dataset.niveau = id;
    const tete = el("div", "inv-niveau-tete");
    tete.appendChild(el("strong", "", "Oryven " + nom));
    if (id === moi) tete.appendChild(el("span", "inv-badge", "Ton compte"));
    l.appendChild(tete);
    l.appendChild(el("span", "inv-ok", "Acheter et vendre"));
    l.appendChild(el("span", "inv-ok", (c.portefeuille_max_actifs || 3) + " actifs differents au maximum"));
    l.appendChild(el("span", creer ? "inv-ok" : "inv-non",
      creer ? "Creer " + (cr.max_par_joueur || 1) + " actif" : "Pas de creation d'actif"));
    box.appendChild(l);
  }
}

function invPeindrePositions() {
  const box = $("invPositions");
  box.replaceChildren();
  const pf = invEtat.portefeuille || {};
  const actifs = pf.actifs || [];
  for (const a of actifs) {
    const p = a.position;
    const c = el("div", "inv-carte inv-position-carte");
    const tete = el("div", "inv-pos-tete");
    tete.appendChild(invLogo(a));
    const n = el("span", "inv-nom-txt");
    n.appendChild(el("strong", "", a.nom));
    n.appendChild(el("span", "inv-sym", a.symbole + " · " + fmtOC(a.prix)));
    tete.appendChild(n);
    tete.appendChild(invVar(a.variation_24h, " (24 h)"));
    c.appendChild(tete);
    const st = el("div", "inv-stats");
    st.append(
      invStat("Actions detenues", fmtCoins(p.actions)),
      invStat("Prix de revient moyen", fmtOC(p.prix_revient)),
      invStat("Valeur actuelle", fmtOC(p.valeur)),
      invStat("Plus ou moins-value", invSigne(p.plus_value), invVarClasse(p.plus_value)),
      invStat("Performance", invVarTexte(p.performance), invVarClasse(p.performance)),
    );
    c.appendChild(st);
    const act = el("div", "inv-detail-actions");
    const b1 = el("button", "btn tight inv-acheter", "Acheter");
    b1.addEventListener("click", () => invOuvrirOrdre("achat", a));
    const b2 = el("button", "btn ghost tight", "Vendre");
    b2.addEventListener("click", () => invOuvrirOrdre("vente", a));
    const b3 = el("button", "btn ghost tight", "Voir l'actif");
    b3.addEventListener("click", () => { invChoisirOnglet("marche"); invOuvrirDetail(a.id); });
    act.append(b1, b2, b3);
    c.appendChild(act);
    box.appendChild(c);
  }
  for (let i = pf.utilises || 0; i < (pf.max || 3); i++) {
    const v = el("div", "inv-carte inv-slot-vide");
    v.appendChild(el("strong", "", "Emplacement libre"));
    v.appendChild(el("span", "hint", "Choisis un actif dans le marche pour l'occuper."));
    box.appendChild(v);
  }
}

function invLigneOrdre(o, avecSymbole) {
  const r = el("div", "inv-ordre");
  r.appendChild(el("span", o.sens === "vente" ? "inv-sens inv-down" : "inv-sens inv-up",
    o.sens === "don" ? "Offerte" : o.sens === "achat" ? "Achat" : "Vente"));
  const corps = el("span", "inv-nom-txt");
  corps.appendChild(el("strong", "", (avecSymbole ? o.symbole + " · " : "") + fmtCoins(o.actions)
    + " actions a " + fmtOC(o.prix_unitaire)));
  corps.appendChild(el("span", "inv-sym", "Montant " + fmtOC(o.montant) + " · frais " + fmtOC(o.frais)
    + " · prix apres l'ordre " + fmtOC(o.prix_apres)));
  r.appendChild(corps);
  const fin = el("span", "inv-ordre-fin");
  fin.appendChild(el("span", o.statut === "partiel" ? "inv-statut inv-partiel-tag" : "inv-statut",
    o.statut === "partiel" ? "Partiel" : "Execute"));
  fin.appendChild(el("span", "inv-sym", fmtDate(o.date)));
  r.appendChild(fin);
  return r;
}

function invPeindreOrdres() {
  const box = $("invOrdres");
  box.replaceChildren();
  const l = invEtat.ordres || [];
  if (!l.length) {
    box.appendChild(el("p", "hint inv-vide", "Aucun ordre pour l'instant : choisis un actif dans le marche."));
    return;
  }
  for (const o of l) box.appendChild(invLigneOrdre(o, true));
}

function invTexteActu(a) {
  switch (a.type) {
    case "ipo": return "Introduction en bourse : " + a.nom + " (" + a.symbole + ") ouvre a " + fmtOC(a.prix) + " l'action.";
    case "hausse": return a.nom + " (" + a.symbole + ") s'envole : " + invVarTexte(a.variation) + " sur 24 h.";
    case "baisse": return a.nom + " (" + a.symbole + ") recule : " + invVarTexte(a.variation) + " sur 24 h.";
    case "ordre": return "Ordre important : " + (a.sens === "achat" ? "achat" : "vente") + " de "
      + fmtCoins(a.actions) + " actions " + a.symbole + " pour " + fmtOC(a.montant) + ".";
    case "suspension": return a.nom + " (" + a.symbole + ") est suspendu par son createur : aucun achat possible.";
    default: return "";
  }
}

function invPeindreActus() {
  const box = $("invActus");
  box.replaceChildren();
  const l = (invEtat.actualites || []).filter((a) => invTexteActu(a));
  if (!l.length) {
    box.appendChild(el("p", "hint inv-vide",
      "Le marche est calme : aucune introduction, aucun mouvement de plus de 5 % et aucun gros ordre sur les dernieres 24 h."));
    return;
  }
  const etiquette = { ipo: "Introduction", hausse: "Hausse", baisse: "Baisse", ordre: "Ordre", suspension: "Suspension" };
  for (const a of l) {
    const r = el("div", "inv-actu");
    r.dataset.type = a.type;
    r.appendChild(el("span", "inv-actu-tag", etiquette[a.type] || ""));
    r.appendChild(el("span", "inv-actu-texte", invTexteActu(a)));
    r.appendChild(el("span", "inv-sym", fmtDate(a.date)));
    box.appendChild(r);
  }
}

function invPeindreActif() {
  const pc = invEtat.peut_creer || {};
  const mes = invEtat.mes_actifs || [];
  const droit = $("invActifDroit");
  droit.replaceChildren();
  if (mes.length) {
    droit.hidden = true;
    $("invCreer").hidden = true;
    $("invMonActif").hidden = false;
    const a = mes[0];
    invPoserLogo($("invMLogoActif"), a);
    $("invMNomActif").textContent = a.nom;
    $("invMSymActif").textContent = a.symbole + (a.suspendu ? " · echanges suspendus" : " · echanges ouverts");
    $("invMPrixActif").textContent = fmtOC(a.prix);
    const v = $("invMVarActif");
    v.className = "inv-var " + invVarClasse(a.variation_24h);
    v.textContent = invVarTexte(a.variation_24h) + " (24 h)";
    $("invMStatsActif").replaceChildren(
      invStat("Capitalisation", fmtOC(a.capitalisation)),
      invStat("Volume 24 h", fmtOC(a.volume_24h)),
      invStat("Actions en circulation", fmtCoins(a.actions_circulation) + " / " + fmtCoins(a.actions_total)),
      invStat("Detenteurs", fmtCoins(a.detenteurs || 0)),
      invStat("Ordres passes", fmtCoins(a.ordres_total || 0)),
    );
    /* On ne recopie les champs que s'ils ne sont pas en cours d'edition. */
    if (document.activeElement !== $("invGNom")) $("invGNom").value = a.nom;
    if (document.activeElement !== $("invGLogo")) $("invGLogo").value = a.logo || "";
    if (document.activeElement !== $("invGDesc")) $("invGDesc").value = a.description || "";
    $("invGSuspendre").textContent = a.suspendu ? "Reprendre les echanges" : "Suspendre les echanges";
    return;
  }
  $("invMonActif").hidden = true;
  droit.hidden = false;
  $("invCreer").hidden = !pc.autorise;
  const rang = { basic: 0, gold: 1, black: 2 };
  const assez = (rang[pc.tier] ?? 0) >= (rang[pc.tier_requis] ?? 9);
  droit.appendChild(el("h3", "inv-titre", "Creer ton propre actif"));
  droit.appendChild(el("p", "lead", pc.autorise
    ? "Ton compte permet de creer " + (pc.max || 1) + " actif. Il sera cote sur le marche et son prix bougera avec les achats et les ventes de tous les joueurs."
    : assez
      ? "Tu as deja cree ton actif : un seul par joueur."
      : "La creation d'actif est reservee aux comptes Gold et Black. Tu peux toujours acheter et vendre les actifs du marche."));
  if (!assez) {
    const b = el("button", "btn ghost tight", "Voir les offres Gold et Black");
    b.dataset.go = "bank";
    droit.appendChild(b);
  }
  const niv = el("div", "inv-niveaux");
  invPeindreNiveaux(niv);
  droit.appendChild(niv);
  invApercuCreation();
}

/* ---- Onglets, detail ---- */

function invChoisirOnglet(nom) {
  document.querySelectorAll("#invest .inv-onglet").forEach((b) => {
    const on = b.dataset.invTab === nom;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  const panneaux = { marche: "invPanMarche", portefeuille: "invPanPortefeuille", ordres: "invPanOrdres",
    actif: "invPanActif", actus: "invPanActus" };
  for (const [k, id] of Object.entries(panneaux)) $(id).hidden = k !== nom;
}

function invFermerDetail() {
  invDetailId = null;
  invDetailActif = null;
  invDetailJeton++;
  $("invDetail").hidden = true;
  $("invMarche").hidden = false;
}

async function invOuvrirDetail(id, silencieux) {
  invDetailId = id;
  const jeton = ++invDetailJeton;
  $("invMarche").hidden = true;
  $("invDetail").hidden = false;
  const connu = ((invEtat && invEtat.marche) || []).find((a) => a.id === id);
  if (connu && !silencieux) invPeindreDetail(connu, null);
  let r;
  try {
    r = await eg.investOp("asset", { actif_id: id, periode: invPeriode });
  } catch (e) {
    r = { ok: false, message: "Detail injoignable : " + e.message };
  }
  /* Un autre actif (ou une autre periode) a ete demande entre-temps. */
  if (jeton !== invDetailJeton) return;
  if (!r || r.ok !== true) {
    if (r && r.error === "actif_inconnu") {
      invFermerDetail();
      invMessage(r.message, "bad");
    } else if (!silencieux) {
      invMessage((r && r.message) || "Detail indisponible.", "bad");
    }
    return;
  }
  invPeindreDetail(r.actif, r.actif);
}

function invPeindreDetail(a, complet) {
  invDetailActif = complet || a;
  invPoserLogo($("invDLogo"), a);
  $("invDNom").textContent = a.nom;
  $("invDSym").textContent = a.symbole + (a.systeme ? " · actif du marche" : " · cree par un joueur")
    + (a.suspendu ? " · echanges suspendus" : "");
  $("invDPrix").textContent = fmtOC(a.prix);
  const v = $("invDVar");
  v.className = "inv-var " + invVarClasse(a.variation_24h);
  v.textContent = invVarTexte(a.variation_24h) + " (24 h)";
  $("invDDesc").textContent = a.description || "";
  $("invDDesc").hidden = !a.description;
  $("invDStats").replaceChildren(
    invStat("Capitalisation", fmtOC(a.capitalisation)),
    invStat("Volume 24 h", fmtOC(a.volume_24h)),
    invStat("Actions en circulation", fmtCoins(a.actions_circulation) + " / " + fmtCoins(a.actions_total)),
    invStat("Frais par ordre", invFraisTexte(a)),
  );
  document.querySelectorAll("#invDPeriodes .inv-periode").forEach((b) => {
    b.classList.toggle("on", b.dataset.invPeriode === invPeriode);
  });
  if (complet) {
    const trace = invTracer($("invDGraphe"), invAvecMaintenant(complet.courbe, a.prix), 800, 240);
    $("invDGrapheVide").hidden = trace && (complet.courbe || []).length > 0;
    const h = $("invDHisto");
    h.replaceChildren();
    const l = complet.historique || [];
    if (!l.length) h.appendChild(el("p", "hint", "Aucun ordre de ta part sur cet actif."));
    for (const o of l) h.appendChild(invLigneOrdre(o, false));
  }
  const pos = $("invDPosition");
  pos.replaceChildren();
  const p = invDetailActif.position;
  if (p) {
    pos.append(
      invStat("Actions detenues", fmtCoins(p.actions)),
      invStat("Prix de revient moyen", fmtOC(p.prix_revient)),
      invStat("Valeur actuelle", fmtOC(p.valeur)),
      invStat("Plus ou moins-value", invSigne(p.plus_value), invVarClasse(p.plus_value)),
      invStat("Performance", invVarTexte(p.performance), invVarClasse(p.performance)),
    );
  } else {
    pos.appendChild(el("p", "hint", "Tu ne detiens aucune action de cet actif."));
  }
  $("invDAcheter").disabled = !!a.suspendu;
  $("invDVendre").disabled = !p;
}

/* ---- Ordre : achat ou vente ---- */

function invOrdreOuvert() {
  return !$("invModal").hidden;
}

function invOuvrirOrdre(sens, a) {
  if (!invEtat || invOccupe) return;
  invOrdre = { sens, actif: a };
  $("invOTitre").textContent = (sens === "achat" ? "Acheter des actions " : "Vendre des actions ") + a.symbole;
  $("invOLead").textContent = a.nom + " — " + fmtOC(a.prix) + " par action au dernier prix connu.";
  $("invOQte").value = "1";
  $("invOPartiel").checked = false;
  $("invOPartielTexte").textContent = sens === "achat"
    ? "Si l'ordre ne passe pas en entier, acheter le maximum possible"
    : "Si je n'en detiens pas autant, vendre tout ce que je detiens";
  $("invOErreur").hidden = true;
  invRecalculer();
  $("invModal").hidden = false;
  $("invOQte").focus();
  $("invOQte").select();
}

function invFermerOrdre() {
  $("invModal").hidden = true;
  invOrdre = null;
}

function invActifAJour(id) {
  const m = ((invEtat && invEtat.marche) || []).find((a) => a.id === id);
  return m || null;
}

function invQuantiteRapide(v) {
  const o = invOrdre;
  if (!o) return;
  const c = invEtat.config || {};
  const maxOp = c.max_par_operation || 100000;
  let q;
  if (v === "max") {
    q = o.sens === "achat"
      ? invMaxAchat(o.actif.reserve_oc, o.actif.reserve_actions, invEtat.solde || 0,
        c.frais_pb || 0, c.actions_pool_min || 1, maxOp, o.actif.commission_pb || 0)
      : Math.min(o.actif.position ? o.actif.position.actions : 0, maxOp);
    q = Math.max(1, q);
  } else {
    q = Number(v);
  }
  $("invOQte").value = String(q);
  $("invOErreur").hidden = true;
  invRecalculer();
}

function invRecalculer() {
  const o = invOrdre;
  if (!o) return;
  const a = o.actif;
  const c = invEtat.config || {};
  const pb = c.frais_pb || 0;
  const com = a.commission_pb || 0;
  const maxOp = c.max_par_operation || 100000;
  const solde = invEtat.solde || 0;
  const pf = invEtat.portefeuille || {};
  const q = Number($("invOQte").value);
  const partiel = $("invOPartiel").checked;
  const recap = $("invORecap");
  recap.replaceChildren();
  const ligne = (k, val, cls) => {
    recap.appendChild(el("dt", "", k));
    recap.appendChild(el("dd", cls || "", val));
  };
  let probleme = "";
  let partielPossible = false;
  const valide = Number.isInteger(q) && q >= 1 && q <= maxOp;
  ligne("Prix actuel", fmtOC(a.prix) + " / action");
  ligne("Quantite", valide ? fmtCoins(q) + " actions" : "—");
  if (!valide) {
    probleme = "Quantite invalide : un nombre entier d'actions entre 1 et " + fmtCoins(maxOp) + ".";
  } else if (o.sens === "achat") {
    /* L'actif offert chaque mois ne prend pas de place. */
    const detenu = !!(a.position && a.position.actions > 0) || a.symbole === pf.offert;
    const dispo = a.reserve_actions - (c.actions_pool_min || 1);
    if (!detenu && pf.utilises >= pf.max) {
      probleme = "Limite atteinte : ton portefeuille detient deja " + pf.max
        + " actifs differents. Vends-en un pour acheter celui-ci.";
    } else if (q > dispo) {
      probleme = "Pas assez d'actions disponibles sur le marche : " + fmtCoins(Math.max(0, dispo)) + " au plus.";
      partielPossible = dispo >= 1;
    } else {
      const base = invCoutAchat(a.reserve_oc, q, a.reserve_actions);
      const frais = invFrais(base, pb) + invFrais(base, com);
      const total = base + frais;
      ligne("Montant estime", fmtOC(base));
      ligne("Frais (" + invFraisTexte(a) + ")", fmtOC(frais));
      ligne("Total a payer", fmtOC(total), "inv-total");
      ligne("Prix moyen paye", fmtOC(Math.round(total / q)) + " / action");
      ligne("Solde avant", fmtOC(solde));
      ligne("Solde apres", fmtOC(solde - total), total > solde ? "inv-down" : "");
      if (total > solde) {
        probleme = "Solde insuffisant — il te manque " + fmtOC(total - solde) + ".";
        partielPossible = invMaxAchat(a.reserve_oc, a.reserve_actions, solde, pb, c.actions_pool_min || 1, maxOp, com) >= 1;
      }
    }
    if (probleme && partielPossible && partiel) {
      const n = Math.min(q, invMaxAchat(a.reserve_oc, a.reserve_actions, solde, pb, c.actions_pool_min || 1, maxOp, com));
      ligne("Execution partielle estimee", fmtCoins(n) + " actions sur " + fmtCoins(q), "inv-or");
    }
  } else {
    const detenu = a.position ? a.position.actions : 0;
    const qv = Math.min(q, detenu);
    if (detenu < 1) {
      probleme = "Tu ne detiens aucune action de cet actif.";
    } else {
      if (q > detenu) {
        probleme = "Tu ne detiens que " + fmtCoins(detenu) + " actions de cet actif.";
        partielPossible = true;
      }
      const n = q > detenu ? qv : q;
      const base = invProduitVente(a.reserve_oc, n, a.reserve_actions);
      const frais = Math.min(base, invFrais(base, pb) + invFrais(base, com));
      const net = base - frais;
      const coutVendu = Math.trunc((a.position.cout_total * n) / detenu);
      if (q > detenu) ligne("Vente partielle estimee", fmtCoins(n) + " actions sur " + fmtCoins(q), "inv-or");
      ligne("Montant estime", fmtOC(base));
      ligne("Frais (" + invFraisTexte(a) + ")", fmtOC(frais));
      ligne("Tu recois", fmtOC(net), "inv-total");
      ligne("Resultat sur ces actions", invSigne(net - coutVendu), invVarClasse(net - coutVendu));
      ligne("Solde avant", fmtOC(solde));
      ligne("Solde apres", fmtOC(solde + net));
    }
  }
  $("invOAvert").textContent = "⚠️ Estimation : le prix peut evoluer d'ici l'execution. Le serveur recalcule tout au moment de l'ordre"
    + (o.sens === "achat" ? " et ne debite rien si l'ordre echoue." : ".");
  const label = $("invOPartiel").closest("label");
  label.hidden = !partielPossible;
  const bloque = !!probleme && !(partielPossible && partiel);
  const err = $("invOErreur");
  if (probleme && !(partielPossible && partiel)) {
    err.textContent = "❌ " + probleme;
    err.hidden = false;
  } else {
    err.hidden = true;
  }
  $("invOOui").disabled = bloque;
  $("invOOui").textContent = o.sens === "achat"
    ? (valide ? "Confirmer l'achat de " + fmtCoins(q) + " actions" : "Confirmer l'achat")
    : (valide ? "Confirmer la vente de " + fmtCoins(Math.min(q, (a.position && a.position.actions) || q)) + " actions" : "Confirmer la vente");
}

function invTexteReussite(o, q, r) {
  if (o.sens === "achat") {
    const base = "Achat effectue : " + fmtCoins(r.actions) + " actions " + o.actif.symbole + " pour "
      + fmtOC(r.total) + " (dont " + fmtOC(r.frais) + " de frais). Nouveau prix : " + fmtOC(r.prix_apres) + ".";
    return r.statut === "partiel"
      ? "⚠️ " + fmtCoins(r.actions) + " actions achetees sur " + fmtCoins(q) + ". " + base
      : "✅ " + base;
  }
  const base = "Vente effectuee : " + fmtCoins(r.actions) + " actions " + o.actif.symbole + " pour "
    + fmtOC(r.net) + " (apres " + fmtOC(r.frais) + " de frais). Nouveau prix : " + fmtOC(r.prix_apres) + ".";
  return r.statut === "partiel"
    ? "⚠️ " + fmtCoins(r.actions) + " actions vendues sur " + fmtCoins(q) + ". " + base
    : "✅ " + base;
}

async function invConfirmerOrdre() {
  const o = invOrdre;
  if (!o || invOccupe || $("invOOui").disabled) return;
  const q = Number($("invOQte").value);
  const r = await invOperation(o.sens === "achat" ? "buy" : "sell", {
    actif_id: o.actif.id,
    actions: q,
    partiel: $("invOPartiel").checked,
    idempotency_key: bankCle(),
  }, (rep) => invTexteReussite(o, q, rep));
  if (r && r.ok === true) {
    invFermerOrdre();
    return;
  }
  if (invOrdre) {
    /* Refuse : on garde la fenetre, avec l'etat relu au serveur. */
    invOrdre.actif = invActifAJour(o.actif.id) || o.actif;
    invRecalculer();
    if (r) {
      const err = $("invOErreur");
      err.textContent = "❌ " + (r.message || "Ordre refuse.");
      err.hidden = false;
    }
  }
}

async function invOperation(op, donnees, reussite) {
  if (invOccupe) return null;
  invOccupe = true;
  const boutons = document.querySelectorAll("#invest button, #invModal button");
  boutons.forEach((b) => { b.disabled = true; });
  try {
    const r = await eg.investOp(op, donnees);
    if (r && r.ok === true) {
      invMessage(typeof reussite === "function" ? reussite(r) : reussite, "good");
      if (typeof refreshWallet === "function") refreshWallet();
    } else {
      invMessage((r && r.message) || "Ordre refuse.", "bad");
    }
    return r;
  } catch (e) {
    invMessage("Ordre interrompu : " + e.message, "bad");
    return null;
  } finally {
    invOccupe = false;
    boutons.forEach((b) => { b.disabled = false; });
    await renderInvest();
  }
}

/* ---- Mon actif : creation et gestion ---- */

function invLireCreation() {
  return {
    symbole: $("invCSymbole").value.trim().toUpperCase(),
    nom: $("invCNom").value.trim(),
    logo: $("invCLogo").value.trim(),
    description: $("invCDesc").value.trim(),
    actions_total: Number($("invCActions").value),
    prix_initial: Number($("invCPrix").value),
  };
}

function invApercuCreation() {
  const d = invLireCreation();
  const cr = (invEtat && invEtat.config && invEtat.config.creation) || {};
  const ok = Number.isInteger(d.actions_total) && Number.isInteger(d.prix_initial)
    && d.actions_total > 0 && d.prix_initial > 0;
  $("invCApercu").textContent = (ok
    ? "Capitalisation de depart : " + fmtOC(d.actions_total * d.prix_initial) + ". "
    : "Indique un nombre d'actions et un prix entiers. ")
    + (invEtat && invEtat.config && invEtat.config.commission_createur_pb
      ? "Tu toucheras " + invPourcent(invEtat.config.commission_createur_pb) + " sur les achats et ventes des autres joueurs. " : "")
    + "Bornes : " + fmtCoins(cr.actions_total_min) + " a " + fmtCoins(cr.actions_total_max) + " actions, "
    + fmtOC(cr.prix_initial_min) + " a " + fmtOC(cr.prix_initial_max) + " par action.";
}

async function invCreerActif() {
  const d = invLireCreation();
  const oui = await demanderConfirmation("Creer l'actif " + (d.symbole || "?") + " ?",
    (d.nom || "Sans nom") + " : " + fmtCoins(d.actions_total) + " actions a " + fmtOC(d.prix_initial)
    + ". Le symbole, le nombre d'actions et le prix initial seront definitifs.", "Creer l'actif");
  if (!oui) return;
  const r = await invOperation("create", d, "✅ Actif " + d.symbole + " cree : il est maintenant cote sur le marche.");
  if (r && r.ok === true) {
    for (const id of ["invCSymbole", "invCNom", "invCLogo", "invCDesc"]) $(id).value = "";
  }
}

function invMonActifCourant() {
  return ((invEtat && invEtat.mes_actifs) || [])[0] || null;
}

async function invModifierActif() {
  const a = invMonActifCourant();
  if (!a) return;
  await invOperation("manage", {
    actif_id: a.id,
    action: "modifier",
    nom: $("invGNom").value.trim(),
    description: $("invGDesc").value.trim(),
    logo: $("invGLogo").value.trim(),
  }, "Actif mis a jour.");
}

async function invSuspendreActif() {
  const a = invMonActifCourant();
  if (!a) return;
  const action = a.suspendu ? "reprendre" : "suspendre";
  if (action === "suspendre" && !(await demanderConfirmation("Suspendre " + a.symbole + " ?",
    "Plus personne ne pourra acheter d'actions tant que l'actif est suspendu. Les detenteurs peuvent toujours vendre.",
    "Suspendre"))) return;
  await invOperation("manage", { actif_id: a.id, action },
    action === "suspendre" ? "Echanges suspendus sur " + a.symbole + "." : "Echanges repris sur " + a.symbole + ".");
}

async function invSupprimerActif() {
  const a = invMonActifCourant();
  if (!a) return;
  if (!(await demanderConfirmation("Supprimer " + a.symbole + " ?",
    "L'actif disparait du marche, avec son historique de prix. Impossible tant que des joueurs detiennent des actions.",
    "Supprimer"))) return;
  await invOperation("manage", { actif_id: a.id, action: "supprimer" }, "Actif " + a.symbole + " supprime.");
}

/* ---- Cablage ---- */

$("invRelire").addEventListener("click", () => { if (!invOccupe) renderInvest(); });
document.querySelectorAll("#invest .inv-onglet").forEach((b) => {
  b.addEventListener("click", () => invChoisirOnglet(b.dataset.invTab));
});
document.querySelectorAll("#invest .inv-filtre").forEach((b) => {
  b.addEventListener("click", () => {
    invFiltre = b.dataset.invFiltre;
    document.querySelectorAll("#invest .inv-filtre").forEach((x) => x.classList.toggle("on", x === b));
    if (invEtat) invPeindreTable();
  });
});
$("invRecherche").addEventListener("input", () => { if (invEtat) invPeindreTable(); });
$("invDRetour").addEventListener("click", invFermerDetail);
document.querySelectorAll("#invDPeriodes .inv-periode").forEach((b) => {
  b.addEventListener("click", () => {
    invPeriode = b.dataset.invPeriode;
    if (invDetailId !== null) invOuvrirDetail(invDetailId);
  });
});
$("invDAcheter").addEventListener("click", () => { if (invDetailActif) invOuvrirOrdre("achat", invDetailActif); });
$("invDVendre").addEventListener("click", () => { if (invDetailActif) invOuvrirOrdre("vente", invDetailActif); });
document.querySelectorAll("#invOQteBoutons .inv-qte").forEach((b) => {
  b.addEventListener("click", () => invQuantiteRapide(b.dataset.invQte));
});
$("invOQte").addEventListener("input", () => { $("invOErreur").hidden = true; invRecalculer(); });
$("invOQte").addEventListener("keydown", (e) => { if (e.key === "Enter") invConfirmerOrdre(); });
$("invOPartiel").addEventListener("change", invRecalculer);
$("invONon").addEventListener("click", invFermerOrdre);
$("invOOui").addEventListener("click", invConfirmerOrdre);
$("invModal").addEventListener("click", (e) => {
  /* Le clic sur le voile ferme ; celui sur la carte ne doit pas. */
  if (e.target === $("invModal")) invFermerOrdre();
});
$("invCSymbole").addEventListener("input", () => {
  const champ = $("invCSymbole");
  const propre = champ.value.toUpperCase().replace(/[^A-Z]/g, "");
  if (propre !== champ.value) champ.value = propre;
});
for (const id of ["invCSymbole", "invCActions", "invCPrix"]) $(id).addEventListener("input", invApercuCreation);
$("invCreer").addEventListener("submit", (e) => { e.preventDefault(); invCreerActif(); });
$("invModifier").addEventListener("submit", (e) => { e.preventDefault(); invModifierActif(); });
$("invGSuspendre").addEventListener("click", invSuspendreActif);
$("invGSupprimer").addEventListener("click", invSupprimerActif);
if (eg.onBankChanged) {
  /* Un virement ou un achat en boutique change le solde disponible. */
  eg.onBankChanged(() => { if (currentView() === "invest" && !invOccupe) renderInvest(); });
}

if (eg.onCoinsChanged) {
  eg.onCoinsChanged((d) => {
    if (!d || !Number.isFinite(d.balance)) { refreshWallet(); return; }
    wallet.balance = d.balance;
    paintCoins(d.delta > 0);

    if (d.delta > 0 && d.reason === "temps de jeu") {
      notify("+" + d.delta + " Ory Coins", "Temps de jeu");
    }
    if (currentView() === "shop") renderShop();
  });
}

/* =========================================================================
   Boutique
   ========================================================================= */

/* Ce que fait chaque piece — « jeu », « launcher » ou « inactif » — vient
   desormais du coeur, champ `effet` de shop.list(). L'interface en tenait une
   copie (INGAME_SLOTS) qu'un test devait comparer en permanence a
   RENDERABLE_SLOTS : deux listes qui doivent rester d'accord finissent
   toujours par diverger, et celle-ci ne connaissait de toute facon que deux
   etats sur trois. */
const EFFET_LIBELLE = {
  jeu: "Visible en jeu",
  launcher: "Actif dans le launcher",
  inactif: "Pas encore actif",
};

const EFFET_DETAIL = {
  jeu: " S'affiche en jeu ; les autres joueurs sous Oryven le voient aussi.",
  launcher: " Actif dans le launcher. Rien ne l'affiche en jeu.",
  inactif: " Pas encore actif : cette categorie n'est dessinee ni en jeu, ni dans le launcher.",
};

let shopMeta = null;

/* Icones du catalogue, recuperees une fois puis gardees.
 *
 * `shop-list` ne les transmet plus : elles ne dependent ni des filtres, ni
 * de la possession, ni du solde. Les redemander a chaque frappe revenait a
 * recopier sept cents kilo-octets pour afficher les memes dessins. */
const ICONES = new Map();
let shopBusy = false;
let shopInitEnCours = null;

function currentView() {
  const v = document.querySelector(".view.on");
  return v ? v.id : null;
}

/**
 * Prepare la Boutique une seule fois, meme si on l'ouvre deux fois d'affilee.
 *
 * `if (shopMeta) return` ne gardait que le RETOUR, jamais la reentrance :
 * `shopMeta` n'est affecte qu'APRES l'aller-retour IPC, si bien que deux
 * `go("shop")` rapproches — un double-clic sur l'onglet suffit — passaient
 * tous les deux devant le garde. Mesure faite sur le vrai app.js dans jsdom,
 * avant correction : `shopMeta()` appele 2 fois, et le filtre Rarete affichait
 * 5 entrees la ou 3 etaient attendues. Chaque ecouteur etait double lui aussi,
 * donc un changement de filtre redessinait les 380 cartes deux fois.
 *
 * On memorise la promesse EN COURS, pas seulement son resultat : c'est elle
 * qui manquait. L'echec la remet a null, donc une nouvelle ouverture reessaie.
 */
function initShop() {
  if (shopMeta) return Promise.resolve();
  if (shopInitEnCours) return shopInitEnCours;
  shopInitEnCours = initShopUneFois().finally(() => { shopInitEnCours = null; });
  return shopInitEnCours;
}

async function initShopUneFois() {
  try {
    shopMeta = await eg.shopMeta();

    /* Chargees avec les metadonnees, donc avant le premier rendu : une carte
       sans icone, meme brievement, se verrait. */
    const icones = await eg.shopIcons();
    ICONES.clear();
    for (const [id, svg] of Object.entries(icones || {})) ICONES.set(id, svg);
  } catch (e) {
    // Sortir en silence laissait l'ecran Boutique inerte sans le moindre
    // message : filtres vides, grille vide, et aucun moyen de comprendre
    // pourquoi. On le dit, et on laisse la porte ouverte a une nouvelle
    // tentative en remettant shopMeta a null.
    shopMeta = null;
    const grid = $("shopGrid");
    if (grid) {
      grid.textContent = "";
      grid.appendChild(el("p", "empty",
        "Boutique indisponible. Relance le launcher ; si le probleme persiste, "
        + "signale-le avec le contenu de l'ecran Journal."));
    }
    notify("Boutique indisponible", "Les cosmetiques n'ont pas pu etre charges.", "bad");
    return;
  }

  const fill = (id, list) => {
    const sel = $(id);
    if (!sel) return;
    for (const o of list) {
      const opt = document.createElement("option");
      opt.value = o.id;
      opt.textContent = o.name;
      sel.appendChild(opt);
    }
  };
  fill("shopCat", shopMeta.categories);
  fill("shopStyle", shopMeta.styles);
  fill("shopRarity", shopMeta.rarities);

  // La recherche attend une pause de frappe : relancer la requete a chaque
  // touche redessinerait 380 cartes pendant que l'utilisateur tape.
  let timer = null;
  $("shopSearch").addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(renderShop, 160);
  });

  for (const id of ["shopCat", "shopStyle", "shopRarity", "shopOwned",
                    "shopRendu", "shopBudget", "shopSort"]) {
    const champ = $(id);
    if (champ) champ.addEventListener("change", renderShop);
  }

  const sel = $("lockerSkin");
  if (sel) sel.addEventListener("change", () => changerSkinApercu(sel.value));

  const tout = $("shopUnequipAll");
  if (tout) tout.addEventListener("click", () => cliquerToutRetirer(tout));
}

/* -------------------------------------------------------------------------
   Tout retirer
   -------------------------------------------------------------------------

   `ShopManager.unequipAll()` existait, complete et correcte, sans un seul
   appelant : ni canal, ni bouton. Treize emplacements se vidaient donc un
   par un alors que le code pour le faire d'un coup etait deja ecrit.

   Un clic de travers couterait cher — treize clics pour revenir — mais une
   modale pour un geste reversible serait disproportionnee. Le bouton s'ARME
   au premier clic et agit au second, et se desarme seul au bout de trois
   secondes. */

let toutRetirerArme = false;
let toutRetirerMinuteur = null;

/* Le nombre de pieces portees, retenu pour que le libelle le rappelle apres
   un desarmement sans avoir a redemander au launcher.
   Declare AVANT la fonction qui le lit : l'ordre inverse marchait, parce que
   rien n'appelle ces fonctions pendant l'evaluation du module, mais c'est
   une condition qu'un appel ajoute plus haut suffirait a briser. */
let toutRetirerCompte = 0;

function desarmerToutRetirer() {
  toutRetirerArme = false;
  clearTimeout(toutRetirerMinuteur);
  toutRetirerMinuteur = null;

  const b = $("shopUnequipAll");
  if (!b) return;
  b.classList.remove("armed");
  b.textContent = toutRetirerCompte > 0
    ? "Tout retirer (" + toutRetirerCompte + ")"
    : "Tout retirer";
}

async function majBoutonToutRetirer() {
  const b = $("shopUnequipAll");
  if (!b) return;

  try {
    const portes = await eg.cosmeticEquipped();
    toutRetirerCompte = portes && typeof portes === "object"
      ? Object.keys(portes).length : 0;
  } catch {
    /* Launcher muet : on cache le bouton plutot que d'annoncer un nombre
       faux. Un bouton absent se comprend ; « Tout retirer (0) » non. */
    toutRetirerCompte = 0;
  }

  /* A partir de DEUX pieces seulement.
   *
   * Pour une seule, sa carte porte deja son propre bouton de retrait, et
   * celui-ci n'ajouterait qu'un encombrement dans l'en-tete — c'est
   * exactement ce que le proprietaire reprochait au bouton « Reclamer un
   * code » qui occupait cette barre. */
  const montrer = toutRetirerCompte >= 2;
  if (!montrer) desarmerToutRetirer();
  b.hidden = !montrer;
  if (montrer && !toutRetirerArme) desarmerToutRetirer();
}

async function cliquerToutRetirer(bouton) {
  if (!toutRetirerArme) {
    toutRetirerArme = true;
    bouton.textContent = "Confirmer ?";
    bouton.classList.add("armed");
    toutRetirerMinuteur = setTimeout(desarmerToutRetirer, 3000);
    return;
  }

  desarmerToutRetirer();
  try {
    const r = await eg.cosmeticUnequipAll();
    if (r && r.ok) {
      notify(r.count > 1 ? r.count + " pieces retirees" : "Piece retiree");
      await renderShop();
      /* Le theme suit le cosmetique de fond : le retirer sans repeindre
         laisserait l'interface aux couleurs d'une piece qu'on ne porte
         plus. */
      await applyTheme();
    } else {
      notify("Retrait impossible", (r && r.error) || "Refuse.", "bad");
    }
  } catch {
    notify("Retrait impossible", "Erreur interne.", "bad");
  }
}

/* Pseudos de reference proposes dans l'apercu.
 *
 * Une liste, pas une constante par nom : « Aleatoire » tire dedans, et
 * ajouter un pseudo ne doit demander qu'une ligne. */
const SKINS_REFERENCE = ["Askyrd", "Abrak1dabra"];

/**
 * Change le skin sur lequel les pieces sont essayees.
 *
 * La resolution passe par le processus principal : la politique de securite
 * du contenu interdit a l'interface toute requete sortante (`connect-src
 * 'none'`). Elle peut AFFICHER l'image rendue par Crafatar — `img-src`
 * l'autorise — mais pas interroger Mojang pour obtenir l'identifiant.
 */
async function changerSkinApercu(valeur) {
  if (typeof window.lockerSetSkin !== "function") return;

  /* Retour au skin du joueur : aucune requete, l'adresse est deja connue. */
  if (!valeur) {
    await syncLockerSkin();
    return;
  }

  const pseudo = valeur === "__random"
    ? SKINS_REFERENCE[Math.floor(Math.random() * SKINS_REFERENCE.length)]
    : valeur;

  let r;
  try {
    r = await eg.skinUrl(pseudo);
  } catch {
    r = { ok: false, error: "service indisponible" };
  }

  if (!r || r.ok !== true) {
    /* On garde l'apercu en place plutot que de le vider : un pseudo
       introuvable ou Mojang injoignable ne doit pas faire disparaitre la
       piece qu'on etait en train de regarder. */
    notify("Apercu inchange",
           pseudo + " : " + ((r && r.error) || "resolution impossible"), "bad");
    return;
  }

  try {
    await window.lockerSetSkin(r.url);
  } catch {
    notify("Apercu inchange", "La texture n'a pas pu etre chargee.", "bad");
  }
}

/**
 * « la 1.8.9 », « les 1.8.9 et 1.21.11 » — selon ce que les mods couvrent.
 *
 * Ce texte disait « compiles specifiquement pour Minecraft 1.8.9 », depuis
 * une constante figee a l'epoque ou il n'y avait qu'un arbre de mods. Le
 * joueur sur une version non couverte pouvait redescendre en 1.8.9 en
 * croyant que c'etait le seul moyen d'avoir les mods, alors que la 1.21.11
 * les porte aussi. La liste vient maintenant de l'installeur, qui la deduit
 * de ses jars.
 */
function listeVersionsMods(st) {
  const v = Array.isArray(st && st.versionsMods) ? st.versionsMods : [];
  if (!v.length) return "certaines versions de Minecraft";
  if (v.length === 1) return "Minecraft " + v[0];
  return "Minecraft " + v.slice(0, -1).join(", ") + " et " + v[v.length - 1];
}

function shopQuery() {
  const owned = $("shopOwned").value;
  const effet = $("shopRendu") ? $("shopRendu").value : "";
  const budget = $("shopBudget") ? $("shopBudget").value : "";
  return {
    search: $("shopSearch").value.trim() || undefined,
    category: $("shopCat").value || undefined,
    style: $("shopStyle").value || undefined,
    rarity: $("shopRarity").value || undefined,
    owned: owned === "yes" ? true : owned === "no" ? false : undefined,
    effet: effet || undefined,
    affordable: budget === "yes" ? true : undefined,
    sort: $("shopSort").value || "rarity",
  };
}

/**
 * Ce que le filtre courant donne, en une ligne.
 *
 * Le compteur d'en-tete dit la COLLECTION — ce qu'on possede sur le tout — et
 * ne bouge pas quand on filtre. Il ne repond donc jamais a la question qu'on
 * se pose en filtrant : combien de pieces, pour combien, et combien sont
 * deja a moi. Compter les cartes de la grille a l'oeil n'est pas une reponse.
 *
 * Calcule sur la liste deja recue : aucun aller-retour de plus.
 */
function resumeBoutique(items) {
  const cible = $("shopResume");
  if (!cible) return;

  if (!items.length) { cible.textContent = ""; return; }

  const possedees = items.filter((i) => i.owned).length;
  const abordables = items.filter((i) => !i.owned && i.affordable).length;
  const aAcquerir = items.filter((i) => !i.owned);
  const cout = aAcquerir.reduce((t, i) => t + i.price, 0);

  const morceaux = [items.length + (items.length > 1 ? " pieces" : " piece")];
  if (possedees) morceaux.push(possedees + " deja a toi");
  if (aAcquerir.length) {
    morceaux.push(abordables + " dans ton budget");
    morceaux.push("reste " + fmtCoins(cout) + " OC");
  }
  cible.textContent = morceaux.join("  ·  ");
}

/* ------------------------------------------------------------------ */
/* Rendu par lots                                                      */
/* ------------------------------------------------------------------ */
/*
 * La grille construisait ses 380 cartes d'un coup, a chaque changement de
 * filtre — donc a chaque caractere tape dans la recherche. Depuis les capes
 * illustrees, dont l'icone porte le dessin complet, cela representait
 * environ neuf mille cinq cents rectangles SVG a analyser et poser dans le
 * document, pour une poignee de cartes reellement visibles.
 *
 * On en pose donc un lot, puis les suivants a mesure que le joueur descend.
 * Une sentinelle placee apres la derniere carte previent quand elle entre
 * dans le champ ; `rootMargin` la fait prevenir un peu avant, pour que le
 * lot suivant soit pret quand le regard y arrive.
 *
 * Ce qui ne change pas : le filtrage, le tri et la recherche restent
 * entiers cote launcher. On ne montre pas moins de pieces, on les pose
 * seulement au fur et a mesure.
 */
const LOT_BOUTIQUE = 48;

let boutiquePieces = [];
/* La grille a plat : titres de sections et pieces, dans l'ordre d'affichage. */
let boutiqueEntrees = [];
let boutiquePosees = 0;
let boutiqueSentinelle = null;
let boutiqueObservateur = null;

function arreterObservation() {
  if (boutiqueObservateur) { boutiqueObservateur.disconnect(); boutiqueObservateur = null; }
  if (boutiqueSentinelle) { boutiqueSentinelle.remove(); boutiqueSentinelle = null; }
}

/* --- Sections de la boutique : Rarissime (rouge) en tete, puis Noel, puis le reste --- */
const RE_NOEL = /noel|neige|sapin|bonhomme|flocon|glace|golem de neige|snow|\bice\b|renne|houx|cadeau|santa|christmas|bonnet|polaire/i;

function sectionDe(it) {
  if (it.rarity === "rarissime") return "rarissime";
  const cape = /^capes/.test(String(it.id || ""));
  if (cape && RE_NOEL.test(String(it.id || "") + " " + String(it.name || ""))) return "noel";
  return "autres";
}

const SECTIONS = [
  { id: "noel", titre: "Noel", cls: "shop-section shop-section-noel" },
  { id: "rarissime", titre: "Rarissime", cls: "shop-section shop-section-rarissime" },
  { id: "autres", titre: "Les autres pieces", cls: "shop-section" },
];

function entreesParSection(items) {
  const par = { rarissime: [], noel: [], autres: [] };
  for (const it of Array.isArray(items) ? items : []) par[sectionDe(it)].push(it);
  const sortie = [];
  for (const s of SECTIONS) {
    const liste = par[s.id];
    if (!liste.length) continue;
    sortie.push({ titre: s.titre, cls: s.cls, n: liste.length });
    for (const it of liste) sortie.push(it);
  }
  return sortie;
}

function titreSection(e) {
  return el("h3", e.cls, e.titre + " \u00b7 " + e.n);
}

function poserLotSuivant() {
  const grid = $("shopGrid");
  if (!grid) return;

  /* Un lot = LOT_BOUTIQUE pieces ; les titres de section ne comptent pas. */
  let fin = boutiquePosees;
  for (let n = 0; fin < boutiqueEntrees.length && n < LOT_BOUTIQUE; fin++) {
    if (!boutiqueEntrees[fin].titre) n++;
  }

  /* Un fragment : le document n'est touche qu'une fois pour tout le lot,
     au lieu d'une fois par carte. */
  const lot = document.createDocumentFragment();
  for (let i = boutiquePosees; i < fin; i++) {
    const e = boutiqueEntrees[i];
    lot.appendChild(e.titre ? titreSection(e) : pieceCard(e));
  }
  boutiquePosees = fin;

  if (boutiqueSentinelle) grid.insertBefore(lot, boutiqueSentinelle);
  else grid.appendChild(lot);

  if (boutiquePosees >= boutiqueEntrees.length) arreterObservation();
}

function observerLaFin() {
  const grid = $("shopGrid");
  const vue = $("shop");
  if (!grid || boutiquePosees >= boutiqueEntrees.length) return;

  boutiqueSentinelle = el("div", "shop-sentinelle");
  grid.appendChild(boutiqueSentinelle);

  /* Sans IntersectionObserver — un environnement de test, un navigateur
     ancien — on pose tout plutot que de laisser la grille amputee. Mieux
     vaut une page lourde qu'une page incomplete. */
  if (typeof IntersectionObserver !== "function") {
    while (boutiquePosees < boutiqueEntrees.length) poserLotSuivant();
    return;
  }

  boutiqueObservateur = new IntersectionObserver((entrees) => {
    if (entrees.some((e) => e.isIntersecting)) poserLotSuivant();
  }, { root: vue || null, rootMargin: "400px 0px" });

  boutiqueObservateur.observe(boutiqueSentinelle);
}

async function renderShop() {
  const grid = $("shopGrid");
  if (!grid) return;

  /* La recherche relance un rendu a chaque frappe : une reponse ancienne,
     arrivee apres une plus recente, reposait des pieces qui ne
     correspondaient plus aux filtres affiches. */
  const encoreMoi = nouvelleDemande("boutique");
  let items;
  try {
    items = await eg.shopList(shopQuery());
    if (!encoreMoi()) return;
  } catch {
    if (!encoreMoi()) return;
    arreterObservation();
    grid.textContent = "";
    grid.appendChild(el("p", "empty", "Boutique indisponible."));
    return;
  }

  /* L'observation s'arrete AVANT de vider la grille : sans cela, la
     sentinelle du rendu precedent resterait observee alors qu'elle n'est
     plus dans le document, et son lot viendrait s'ajouter au nouveau. */
  arreterObservation();
  grid.textContent = "";

  boutiquePieces = items;
  boutiqueEntrees = entreesParSection(items);
  boutiquePosees = 0;
  resumeBoutique(items);

  /* Le bouton « Tout retirer » depend de ce qui est PORTE, pas de ce que les
     filtres laissent voir : on le met a jour AVANT tout retour anticipe,
     sinon un filtre qui ne ramene rien le figerait sur l'etat precedent. */
  majBoutonToutRetirer();

  if (!items.length) {
    grid.appendChild(el("p", "empty", "Aucune piece ne correspond a ces filtres."));
    return;
  }

  poserLotSuivant();
  observerLaFin();
}

function pieceCard(it) {
  const card = el("div", "piece" + (it.equipped ? " on" : it.owned ? " owned" : ""));
  card.dataset.pieceId = it.id;
  // Toute la carte selectionne la piece dans le panneau d'apercu, pas
  // seulement le bouton : c'est ainsi que fonctionne le Locker de reference,
  // et cela evite d'avoir a viser precisement le bouton pour previsualiser.
  card.addEventListener("click", (e) => {
    if (e.target.closest(".piece-act")) return; // le bouton garde son propre geste
    selectLockerPiece(it);
  });

  const top = el("div", "piece-top");

  // L'icone vient du catalogue embarque, jamais du reseau ni de la saisie
  // utilisateur : l'inserer comme balisage est sans risque ici, et c'est le
  // seul endroit du fichier ou innerHTML est employe.
  const ic = el("div", "piece-ic");
  ic.innerHTML = ICONES.get(it.id) || "";
  top.appendChild(ic);

  const id = el("div", "piece-id");
  id.appendChild(el("div", "piece-name", it.name));
  const rar = el("div", "piece-rar", it.rarityName);
  rar.style.color = it.rarityTint;
  id.appendChild(rar);

  /* Signale d'emblee si la piece s'affichera en jeu. Sans cette mention, un
     joueur achete un compagnon, l'equipe, lance la partie et ne voit rien —
     il conclut a une panne. */
  const effet = it.effet || "inactif";
  id.appendChild(el("div",
    "piece-ingame effet-" + effet + (effet === "jeu" ? " ok" : ""),
    EFFET_LIBELLE[effet] || EFFET_LIBELLE.inactif));
  top.appendChild(id);

  card.appendChild(top);
  card.appendChild(el("p", "piece-desc", it.description));

  const foot = el("div", "piece-foot");

  const price = el("span", "piece-price");
  if (it.owned) {
    price.textContent = it.equipped ? "Equipe" : "Acquis";
    price.classList.add("done");
  } else {
    price.textContent = prixAffiche(it.price);
    if (!it.affordable) price.classList.add("short");
  }
  foot.appendChild(price);

  const btn = el("button", "piece-act");
  if (!it.owned) {
    btn.textContent = "Acheter";
    btn.classList.add("primary");
    btn.disabled = !it.affordable;
    btn.addEventListener("click", () => buyPiece(it, btn));
  } else if (it.equipped) {
    btn.textContent = "Retirer";
    btn.addEventListener("click", () => unequipPiece(it));
  } else {
    btn.textContent = "Equiper";
    btn.addEventListener("click", () => equipPiece(it));
  }
  foot.appendChild(btn);

  card.appendChild(foot);
  return card;
}

async function buyPiece(it, btn) {
  if (shopBusy) return;
  shopBusy = true;
  btn.disabled = true;

  try {
    const r = await eg.shopBuy(it.id);
    if (r && r.ok) {
      /* Sans solde dans la reponse, on ne pose rien : refreshWallet relit. */
      if (Number.isFinite(r.balance)) { wallet.balance = r.balance; paintCoins(false); }
      notify(r.message, it.rarityName + " \u00b7 " + prixAffiche(it.price));
      await refreshWallet();
      await renderShop();
      await rafraichirSelectionLocker(it, { ...it, owned: true, affordable: true });
    } else {
      notify("Achat impossible", (r && (r.message || r.error)) || "Refuse.", "bad");
      btn.disabled = false;
    }
  } catch {
    notify("Achat impossible", "Erreur interne.", "bad");
    btn.disabled = false;
  } finally {
    shopBusy = false;
  }
}

async function equipPiece(it) {
  try {
    const r = await eg.cosmeticEquip(it.id);
    if (r.ok) {
      notify(it.name + " equipe", r.replaced ? "Remplace la piece precedente" : null);
      await renderShop();
      await applyTheme();
      await rafraichirSelectionLocker(it, { ...it, owned: true, equipped: true });
    } else {
      notify("Equipement impossible", r.error, "bad");
    }
  } catch { notify("Equipement impossible", "Erreur interne.", "bad"); }
}

async function unequipPiece(it) {
  try {
    const r = await eg.cosmeticUnequip(it.slot);
    if (r.ok) {
      notify(it.name + " retire");
      await renderShop();
      await applyTheme();
      await rafraichirSelectionLocker(it, { ...it, owned: true, equipped: false });
    }
  } catch { /* sans consequence */ }
}

/**
 * Remet la piece du panneau d'apercu a l'etat que la boutique vient de relire.
 *
 * Seule la piece TOUCHEE etait rafraichie. Equiper un chapeau en retire un
 * autre du meme emplacement : si c'etait celui du panneau, il restait marque
 * « Retirer », et un clic retirait... le nouveau. On reprend donc la piece
 * selectionnee dans la liste fraiche ; a defaut (filtree hors de la liste),
 * on retombe sur ce que l'on sait de la piece touchee.
 */
async function rafraichirSelectionLocker(touchee, defaut) {
  if (!lockerSelected) return;
  const fraiche = (boutiquePieces || []).find((p) => p.id === lockerSelected.id);
  if (fraiche) await selectLockerPiece(fraiche);
  else if (lockerSelected.id === touchee.id) await selectLockerPiece(defaut);
  else if (defaut.equipped === true && lockerSelected.slot === touchee.slot) {
    await selectLockerPiece({ ...lockerSelected, equipped: false });
  }
}

/* =========================================================================
   Theme apporte par le cosmetique de fond equipe
   ========================================================================= */

/**
 * Applique la teinte du fond equipe.
 *
 * Seule la categorie « Fonds » agit sur le launcher. Les treize autres se
 * jouent dans Minecraft et n'ont donc aucun effet visible ici : les afficher
 * comme actives serait mentir.
 */
async function applyTheme() {
  const tint = $("bgTint");
  const rail = document.querySelector(".rail");
  if (!tint) return;

  let equipped;
  try {
    equipped = await eg.cosmeticEquipped();
  } catch { return; }

  const id = equipped && equipped.background;
  if (!id) {
    tint.classList.remove("on");
    if (rail) rail.classList.remove("themed");
    return;
  }

  let item = null;
  try {
    const found = await eg.shopList({ category: "backgrounds", owned: true });
    item = found.find((i) => i.id === id) || null;
  } catch { return; }

  if (!item || !Array.isArray(item.colors)) {
    tint.classList.remove("on");
    return;
  }

  const [a, b] = item.colors;
  tint.style.background = "linear-gradient(120deg, " + a + " 0%, " + b + " 100%)";
  tint.classList.add("on");

  if (rail) {
    rail.style.setProperty("--theme-a", a);
    rail.classList.add("themed");
  }
}

/* =========================================================================
   Chargeur de mods (Fabric / LegacyFabric)
   ========================================================================= */

/**
 * Affiche l'etat du chargeur pour la version selectionnee.
 *
 * Deux questions distinctes, et les confondre est la source de confusion
 * principale : « un chargeur est-il installable ? » et « les mods Oryven
 * fonctionnent-ils ? ». LegacyFabric installe un chargeur sur 1.8, mais nos
 * mods emploient des classes qui n'existent qu'a partir de la 1.20.
 */
let fabricEnCours = false;   // une installation du chargeur est en cours

async function renderFabric() {
  const board = $("fabricState");
  const act = $("fabricAct");
  if (!board || !act) return;

  const encoreMoi = nouvelleDemande("fabric");

  const version = (cfg.lastVersion) || null;
  if (!version) { board.textContent = ""; act.textContent = ""; return; }

  let st;
  try {
    st = await eg.fabricStatus(version);
    if (!encoreMoi()) return;
  } catch {
    board.textContent = ""; act.textContent = "";
    return;
  }
  board.textContent = "";
  act.textContent = "";
  if (!st || st.error) return;

  const row = (k, v, cls) => {
    const r = el("div", "board-row");
    r.appendChild(el("span", "board-key", k));
    r.appendChild(el("span", "board-val" + (cls ? " " + cls : ""), v));
    board.appendChild(r);
  };

  row("Version choisie", version);

  if (st.loaderFlavour === null) {
    row("Chargeur", "aucun pour cette version", "bad");
    act.appendChild(el("p", "fabric-note",
      "Aucun chargeur de mods ne couvre cette version. La plus ancienne geree "
      + "est la " + st.minLegacy + "."));
    return;
  }

  const flavourName = st.loaderFlavour === "legacy" ? "LegacyFabric" : "Fabric";
  row("Chargeur requis", flavourName);
  row("Installe", st.readyForThisVersion ? "oui" : "non",
      st.readyForThisVersion ? "good" : "warn");
  row("Mods Oryven", st.modsWork ? "compatibles" : "incompatibles",
      st.modsWork ? "good" : "bad");

  if (!st.modsWork) {
    act.appendChild(el("p", "fabric-note",
      "Les mods Oryven sont compiles pour " + listeVersionsMods(st) + ". "
      + "Ils s'accrochent a des signatures internes qui different d'une version a l'autre. "
      + "Le chargeur peut malgre tout etre installe pour d'autres mods."));
  }

  if (!st.readyForThisVersion) {
    /* Un repeint de l'ecran PENDANT l'installation (retour sur l'onglet
       Mods) reposait un bouton actif : on lancait une seconde installation
       par-dessus la premiere. L'etat vit hors du bouton. */
    const btn = el("button", "btn tight",
                   fabricEnCours ? "Installation..." : "Installer " + flavourName);
    btn.disabled = fabricEnCours;
    btn.addEventListener("click", async () => {
      if (fabricEnCours) return;
      fabricEnCours = true;
      btn.disabled = true;
      btn.textContent = "Installation...";
      let r;
      try { r = await eg.fabricInstall(version); }
      catch (e) { r = { ok: false, error: (e && e.message) || String(e) }; }
      finally { fabricEnCours = false; }
      btn.disabled = false;
      if (r && r.ok) {
        notify(flavourName + " installe",
               r.modsInstalled ? "Mods Oryven copies."
                               : (r.modsReason || "Mods non copies."));
        renderFabric();
      } else {
        btn.textContent = "Installer " + flavourName;
        notify("Installation impossible", (r && r.error) || "erreur", "bad");
      }
    });
    act.appendChild(btn);
  }
}

if (eg.onIrisProgress) {
  eg.onIrisProgress((etape) => {
    const btn = $("irisInstallBtn");
    if (btn && etape) btn.textContent = etape;
  });
}

if (eg.onFabricProgress) {
  eg.onFabricProgress((p) => {
    const act = $("fabricAct");
    const btn = act && act.querySelector("button");
    if (btn && p && p.label) btn.textContent = p.label;
  });
}

/* =========================================================================
   Shaders
   ========================================================================= */

const MB_SH = 1024 * 1024;

async function renderShaders() {
  const board = $("shaderState");
  const list = $("shaderList");
  if (!board || !list) return;

  const encoreMoi = nouvelleDemande("shaders");

  let st;
  try {
    st = await eg.shaderStatus();
    if (!encoreMoi()) return;
  } catch {
    if (!encoreMoi()) return;
    board.textContent = "";
    list.textContent = "";
    board.appendChild(el("p", "empty", "Etat des shaders indisponible."));
    return;
  }
  /* Vide APRES la reponse : l'ancien contenu reste affiche pendant l'attente. */
  board.textContent = "";
  list.textContent = "";

  /* La note de detection est soeur du tableau : `textContent = ""` ne la
     touche pas, et chaque actualisation en empilait une de plus. */
  const ancienneNote = $("shaderNote");
  if (ancienneNote) ancienneNote.remove();

  /* Une erreur du coeur arrive sans `missing` : on affichait alors
     « Fabric et Iris detectes » sur un etat qu'on n'avait pas pu lire. */
  if (!st || st.error) {
    board.appendChild(el("p", "empty", "Etat des shaders indisponible"
      + (st && st.error ? " : " + st.error : ".")));
    return;
  }

  const row = (k, v, cls) => {
    const r = el("div", "board-row");
    r.appendChild(el("span", "board-key", k));
    r.appendChild(el("span", "board-val" + (cls ? " " + cls : ""), v));
    board.appendChild(r);
  };

  /* Ce qui manque est annonce en premier : sans Fabric ni Iris, aucun pack
     ne produira le moindre effet, et laisser l'utilisateur essayer sans le
     dire serait le laisser chercher longtemps. */
  if (st.missing && st.missing.length) {
    for (const m of st.missing) {
      const optional = m.includes("recommande");
      row("Manquant", m, optional ? "warn" : "bad");
    }
    /* Iris manque : on l'installe d'un clic la ou il existe, et on dit
       franchement qu'il n'existe pas en 1.8.9. */
    const irisManque = st.missing.some((m) => /Iris|Sodium/.test(m));
    if (irisManque && st.irisPossible) {
      const act = el("div", "board-row");
      const btn = el("button", "btn solid", "Installer Iris et Sodium");
      btn.id = "irisInstallBtn";
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        btn.textContent = "Installation...";
        let r;
        try { r = await eg.irisInstall(); } catch { r = { ok: false, error: "Installation impossible." }; }
        if (r && r.ok) {
          notify("Iris et Sodium installes", "Minecraft " + (st.version || "") + " : choisis un pack ci-dessous.", "good");
          renderShaders();
        } else {
          btn.disabled = false;
          btn.textContent = "Reessayer";
          notify("Installation impossible", (r && r.error) || "", "bad");
        }
      });
      act.appendChild(btn);
      board.appendChild(act);
    } else if (st.optifinePossible) {
      /* 1.8.9 : OptiFine, charge sous Legacy Fabric par OptiFabric. Le pont
         s'installe d'un clic ; OptiFine, lui, se prend sur son site (sa
         licence interdit de le redistribuer) puis s'ajoute ici. */
      const act = el("div", "board-row");
      if (!st.optifabricFound) {
        const b1 = el("button", "btn solid", "Installer OptiFabric");
        b1.id = "irisInstallBtn";
        b1.addEventListener("click", async () => {
          b1.disabled = true;
          b1.textContent = "Installation...";
          let r;
          try { r = await eg.optifabricInstall(); } catch { r = { ok: false, error: "Installation impossible." }; }
          if (r && r.ok) {
            notify("OptiFabric installe", "Ajoute maintenant OptiFine " + (st.version || "") + ".", "good");
            renderShaders();
          } else {
            b1.disabled = false;
            b1.textContent = "Reessayer";
            notify("Installation impossible", (r && r.error) || "", "bad");
          }
        });
        act.appendChild(b1);
      }
      if (!st.optifineFound) {
        const b2 = el("button", "btn", "Telecharger OptiFine " + (st.version || ""));
        b2.addEventListener("click", () => { eg.optifineSite(); });
        const b3 = el("button", "btn solid", "Ajouter OptiFine...");
        b3.addEventListener("click", async () => {
          let r;
          try { r = await eg.optifineImport(); } catch { r = { ok: false, error: "Import impossible." }; }
          if (r && r.ok) {
            notify("OptiFine ajoute", "Relance le jeu puis choisis un pack ci-dessous.", "good");
            renderShaders();
          } else if (r && !r.annule) {
            notify("OptiFine refuse", (r && r.error) || "", "bad");
          }
        });
        act.appendChild(b2);
        act.appendChild(b3);
      }
      board.appendChild(act);
      if (!st.optifineFound) {
        /* Glisser-deposer : le fichier est verifie puis range dans le bon dossier mods. */
        const zone = el("div", "depot-optifine", "Glisse ici le fichier « OptiFine_" + (st.version || "") + "_HD_U_….jar » : il sera range au bon endroit.");
        zone.setAttribute("data-depot-optifine", "1");
        board.appendChild(zone);
        eg.surDepotOptifine((r) => {
          if (r && r.ok) {
            notify("OptiFine ajoute", "Relance le jeu puis choisis un pack ci-dessous.", "good");
            renderShaders();
          } else {
            notify("OptiFine refuse", (r && r.error) || "", "bad");
          }
        });
      }
      if (!st.optifineFound) {
        row("OptiFine", "1. Telecharger OptiFine " + st.version + ". 2. Sur la page, clique sur « Download » sous le nom OptiFine " + st.version + ", jamais sur les pubs. 3. Glisse le fichier ici.", "warn");
      }
    } else if (irisManque && st.version) {
      row("Iris", "non disponible en " + st.version + " (shaders reserves aux versions 1.16+)", "warn");
    }
  } else {
    row("Pre-requis", st.optifinePossible ? "Fabric et OptiFine detectes" : "Fabric et Iris detectes", "good");
  }

  row("Pack actif", st.current && st.current.pack ? st.current.pack : "aucun",
      st.current && st.current.enabled ? "good" : "");
  row("Packs installes", String((st.packs || []).length));

  if (st.detectionNote) {
    const note = el("p", "disclaimer", st.detectionNote
      + " Un fichier renomme ne sera pas reconnu.");
    note.id = "shaderNote";
    board.parentNode.insertBefore(note, board.nextSibling);
  }

  if (!st.packs || !st.packs.length) {
    list.appendChild(el("p", "empty",
      "Aucun pack. Depose des fichiers .zip dans le dossier shaderpacks, "
      + "puis actualise."));
    return;
  }

  const activeName = st.current && st.current.enabled ? st.current.pack : null;

  for (const p of st.packs) {
    const card = el("div", "shader" + (p.name === activeName ? " on" : ""));

    const id = el("div", "shader-id");
    id.appendChild(el("div", "shader-name", p.label));
    const meta = p.kind === "zip"
      ? (p.size / MB_SH).toFixed(1) + " Mo"
      : "dossier decompresse";
    id.appendChild(el("div", "shader-meta", meta));
    card.appendChild(id);

    const acts = el("div", "shader-acts");

    const use = el("button", "btn ghost tight",
                   p.name === activeName ? "Desactiver" : "Activer");
    use.addEventListener("click", async () => {
      const r = await shaderChoisir(p.name === activeName ? null : p.name);
      if (r && r.ok) {
        notify(p.name === activeName ? "Shaders desactives" : p.label + " active",
               "Prend effet au prochain lancement du jeu.");
        renderShaders();
      } else {
        notify("Changement impossible", (r && r.error) || "erreur", "bad");
      }
    });
    acts.appendChild(use);

    const del = el("button", "btn ghost tight", "Supprimer");
    del.addEventListener("click", async () => {
      /* Le pack est EFFACE du disque, sans corbeille : un clic de travers ne
         doit pas suffire. */
      const oui = await demanderConfirmation("Supprimer ce pack ?",
        "« " + p.label + " » sera efface du dossier shaderpacks. Impossible de revenir en arriere.",
        "Supprimer");
      if (!oui) return;
      const r = await eg.shaderRemove(p.name);
      if (r && r.ok) { notify(p.label + " supprime"); renderShaders(); }
      else notify("Suppression impossible", (r && r.error) || "erreur", "bad");
    });
    acts.appendChild(del);

    card.appendChild(acts);
    list.appendChild(card);
  }
}

/* --------------------------------------------------------------------
   Options > Graphismes : reglages video, profil PvP, shaders
   -------------------------------------------------------------------- */

const CLE_PVP = (v) => "oryven.pvp." + v;
const CLE_SHADER_PREC = "oryven.shaderPrecedent";
let gfxVersion = null;

/** Choisit un shader (ou null) en retenant l'ancien, pour pouvoir y revenir. */
async function shaderChoisir(nom) {
  let avant = null;
  try { const st = await eg.shaderStatus(); avant = st && st.current && st.current.enabled ? st.current.pack : null; } catch { /* sans etat : pas de memoire */ }
  const r = await eg.shaderSelect(nom);
  if (r && r.ok && avant !== nom) {
    try { if (avant) localStorage.setItem(CLE_SHADER_PREC, avant); else localStorage.removeItem(CLE_SHADER_PREC); } catch { /* sans stockage */ }
  }
  return r;
}

async function peindreGraphismes() {
  const sel = $("gfxVersion");
  if (!sel || !$("gfxOptions")) return;
  if (!sel.options.length) {
    allVersions.forEach((id) => { const op = document.createElement("option"); op.value = id; op.textContent = id; sel.appendChild(op); });
  }
  if (!gfxVersion || !allVersions.includes(gfxVersion)) gfxVersion = (cfg && allVersions.includes(cfg.lastVersion)) ? cfg.lastVersion : (allVersions[0] || null);
  sel.value = gfxVersion || "";
  if (!gfxVersion) return;
  await peindreOptionsMc({ zone: $("gfxOptions"), etat: $("gfxEtat"), version: gfxVersion, graphismes: true });
  majBoutonsPvp();
  peindreGraphismesShaders();
}

function majBoutonsPvp() {
  let sauve = null;
  try { sauve = localStorage.getItem(CLE_PVP(gfxVersion)); } catch { /* rien */ }
  $("gfxPvpAnnuler").hidden = !sauve;
  $("gfxPvpNote").textContent = sauve ? "Le profil PvP est applique." : "";
}

async function peindreGraphismesShaders() {
  const etat = $("gfxShaderEtat"), prec = $("gfxShaderPrec");
  if (!etat) return;
  let st = null;
  try { st = await eg.shaderStatus(); } catch { /* indisponible */ }
  if (!st) { etat.textContent = "Etat des shaders indisponible."; prec.hidden = true; return; }
  const actif = st.current && st.current.enabled ? st.current.pack : null;
  const manque = Array.isArray(st.missing) && st.missing.includes("Iris");
  etat.textContent = actif ? "Shader actif : " + actif
    : (manque ? "Iris n'est pas installe sur cette version : les shaders y sont indisponibles." : "Aucun shader actif.");
  let p = null;
  try { p = localStorage.getItem(CLE_SHADER_PREC); } catch { /* rien */ }
  const existe = p && st.packs && st.packs.some((x) => x.name === p) && p !== actif;
  prec.hidden = !existe;
  prec.textContent = existe ? "Revenir a « " + p + " »" : "Revenir au shader precedent";
  prec.onclick = async () => {
    const r = await shaderChoisir(p);
    if (r && r.ok) { notify("Shader remis", p + " : prend effet au prochain lancement."); peindreGraphismesShaders(); }
    else notify("Changement impossible", (r && r.error) || "erreur", "bad");
  };
}

$("gfxVersion").addEventListener("change", () => { gfxVersion = $("gfxVersion").value; peindreGraphismes(); });

$("gfxPvp").addEventListener("click", async () => {
  if (!gfxVersion) return;
  const mineur = mineurMc(gfxVersion);
  const lu = await eg.optionsMcLire(gfxVersion).catch(() => null);
  if (!lu || lu.ok !== true) { $("gfxEtat").textContent = "Impossible de lire options.txt de cette version."; return; }
  const defs = new Map();
  for (const o of [].concat(OPTIONS_MC, ...OPTIONS_MC_RUBRIQUES.map((r) => r.options))) {
    if ((!o.depuis || mineur >= o.depuis) && (!o.jusqua || mineur <= o.jusqua) && !defs.has(o.cle)) defs.set(o.cle, o);
  }
  const patch = {}, avant = {};
  for (const [cle, v] of Object.entries(PROFIL_PVP)) {
    const o = defs.get(cle);
    if (!o) continue;                                    // reglage absent de cette version
    let val = v;
    if (cle === "ao") val = mineur >= 14 ? false : 0;
    if (cle === "renderClouds") val = mineur >= 19 ? '"false"' : "false";
    if (cle === "graphicsMode" || cle === "fancyGraphics") val = cle === "graphicsMode" ? 0 : false;
    patch[cle] = val;
    avant[cle] = lu.valeurs[cle] !== undefined ? lu.valeurs[cle] : o.def;
    if (cle === "renderClouds") avant[cle] = mineur >= 19 ? '"' + String(avant[cle]).replace(/"/g, "") + '"' : String(avant[cle]).replace(/"/g, "");
  }
  const x = await eg.optionsMcPoser(gfxVersion, patch).catch(() => null);
  if (!x || !x.ok) { $("gfxEtat").textContent = (x && x.message) || "Profil refuse."; return; }
  try { if (!localStorage.getItem(CLE_PVP(gfxVersion))) localStorage.setItem(CLE_PVP(gfxVersion), JSON.stringify(avant)); } catch { /* sans stockage : pas de retour */ }
  $("gfxEtat").textContent = "Profil PvP applique : il prend effet au prochain lancement.";
  await peindreGraphismes();
});

$("gfxPvpAnnuler").addEventListener("click", async () => {
  let avant = null;
  try { avant = JSON.parse(localStorage.getItem(CLE_PVP(gfxVersion)) || "null"); } catch { /* illisible */ }
  if (!avant) { majBoutonsPvp(); return; }
  const x = await eg.optionsMcPoser(gfxVersion, avant).catch(() => null);
  if (!x || !x.ok) { $("gfxEtat").textContent = (x && x.message) || "Retour refuse."; return; }
  try { localStorage.removeItem(CLE_PVP(gfxVersion)); } catch { /* rien */ }
  $("gfxEtat").textContent = "Tes reglages d'avant sont revenus.";
  await peindreGraphismes();
});

$("shaderRefresh").addEventListener("click", renderShaders);
$("shaderFolder").addEventListener("click", async () => {
  const r = await eg.shaderOpenFolder();
  if (!r || !r.ok) notify("Dossier introuvable", "Impossible de l'ouvrir.", "bad");
});

/* =========================================================================
   Panneau d'apercu 3D (Locker)
   ========================================================================= */

let lockerReady = false;
let lockerSelected = null;

/** Amorce le viewer 3D des la premiere ouverture de l'onglet Boutique. */
async function ensureLockerViewer() {
  if (lockerReady) return;
  lockerReady = true; // pose avant l'attente : evite un double amorcage si
                       // l'utilisateur rouvre l'onglet pendant le chargement

  /* `https` impose, meme pour un compte enregistre AVANT ce correctif : son
     skinUrl dort en http dans la configuration, et la politique de securite
     de cette page ne laisse passer que https pour ce domaine. Sans cette
     ligne, il faudrait se reconnecter pour revoir son personnage. */
  const skinBrut = (cfg.account && cfg.account.skinUrl) || "";
  const skinUrl = skinBrut
    ? skinBrut.replace(/^http:\/\//i, "https://")
    : "../assets/skins/default-classic.png";

  /* Deux pannes tres differentes menaient au meme message « indisponible sur
     cet appareil » : WebGL absent — ce que le message dit — et le module du
     viewer qui n'a pas charge du tout, auquel cas window.lockerInit n'existe
     meme pas. Le second cas est un bug de notre cote (un chemin d'import
     faux l'a provoque pendant un moment), et l'accuser sur le materiel de
     l'utilisateur envoyait chercher au mauvais endroit. On les distingue. */
  if (typeof window.lockerInit !== "function") {
    pushLog("Viewer 3D non charge : le module locker-bridge n'a pas ete evalue.", "err");
    const canvas = $("lockerCanvas");
    if (canvas) canvas.replaceWith(el("p", "empty", "Apercu 3D indisponible (module non charge)."));
    return;
  }

  try {
    await window.lockerInit("lockerCanvas", skinUrl);
  } catch (e) {
    // Le viewer 3D est un agrement, pas une fonction critique : si WebGL
    // est indisponible sur cette machine, la boutique doit rester utilisable
    // sans lui plutot que de bloquer tout l'ecran.
    pushLog("Viewer 3D indisponible : " + (e && e.message ? e.message : e), "err");
    const canvas = $("lockerCanvas");
    if (canvas) canvas.replaceWith(el("p", "empty", "Apercu 3D indisponible sur cet appareil."));
  }
}

/**
 * Aligne le modele 3D sur le skin du compte connecte.
 *
 * Appele apres chaque connexion : le viewer ne s'initialise qu'une fois, et
 * un joueur qui ouvre la boutique AVANT de se connecter garderait sinon le
 * skin par defaut pour toute la session — l'apercu montrerait quelqu'un
 * d'autre que lui.
 *
 * Sans effet si le viewer n'est pas encore construit : il prendra le bon
 * skin tout seul a sa premiere ouverture, puisqu'il lit cfg.account.
 */
async function syncLockerSkin() {
  const url = cfg.account && cfg.account.skinUrl;
  if (!url || typeof window.lockerSetSkin !== "function") return;
  try { await window.lockerSetSkin(url); } catch { /* apercu inchange */ }
}

/** Selectionne une piece dans le panneau lateral et l'affiche sur le modele. */
async function selectLockerPiece(it) {
  lockerSelected = it;

  $("lockerName").textContent = it.name;
  const rar = $("lockerRarity");
  rar.textContent = it.rarityName;
  rar.style.color = it.rarityTint;
  $("lockerDesc").textContent = it.description
    + (EFFET_DETAIL[it.effet] || EFFET_DETAIL.inactif);

  const price = $("lockerPrice");
  const btn = $("lockerAction");

  if (it.owned) {
    price.textContent = "";
    btn.textContent = it.equipped ? "Retirer" : "Equiper";
    btn.disabled = false;
    btn.onclick = () => (it.equipped ? unequipPiece(it) : equipPiece(it));
  } else {
    price.textContent = prixAffiche(it.price);
    price.classList.toggle("short", !it.affordable);
    btn.textContent = "Acheter";
    btn.disabled = !it.affordable;
    btn.onclick = () => buyPiece(it, btn);
  }

  if (window.lockerShowCosmetic) {
    try {
      await window.lockerShowCosmetic(ICONES.get(it.id) || "", it.slot, it.id);
    } catch { /* l'apercu 3D reste sur son etat precedent, sans consequence */ }
  }
}



let claimBusy = false;

async function openClaim() {
  const m = $("claimModal");
  m.hidden = false;
  $("claimInput").value = "";
  $("claimState").textContent = "";
  $("claimState").className = "claim-state";

  // Combien de codes ont deja servi sur cette installation. Sans cette
  // ligne, rien n'indique si un code refuse l'est parce qu'il est faux ou
  // parce qu'il a deja ete utilise.
  const count = $("claimCount");
  count.textContent = "";
  try {
    const w = await eg.walletGet();
    if (w && typeof w.redeemedCodes === "number" && typeof w.totalCodes === "number") {
      count.textContent = w.redeemedCodes + " code(s) deja utilise(s) sur "
                        + w.totalCodes + " existants.";
    }
  } catch { /* information d'appoint : son absence n'empeche rien */ }

  setTimeout(() => $("claimInput").focus(), 40);
}

function closeClaim() {
  $("claimModal").hidden = true;
}

async function submitClaim() {
  if (claimBusy) return;

  const input = $("claimInput");
  const state = $("claimState");
  const code = input.value.trim();

  if (!code) {
    state.textContent = "Colle un code.";
    state.className = "claim-state bad";
    return;
  }

  claimBusy = true;
  input.classList.add("checking");
  $("claimGo").disabled = true;
  state.textContent = "Verification...";
  state.className = "claim-state";

  /* Plus de pause artificielle : la reponse s'affiche des qu'elle arrive.
     Faire attendre le joueur pour une animation, c'est exactement le delai
     invente qu'il a demande de retirer. */
  const r = await eg.promoRedeem(code)
    .catch(() => ({ ok: false, message: "Verification impossible." }));

  input.classList.remove("checking");
  $("claimGo").disabled = false;
  claimBusy = false;

  if (r && r.ok) {
    state.textContent = r.message;
    state.className = "claim-state ok";
    input.value = "";
    /* Une reponse sans solde (relais qui l'omet) faisait lever paintCoins :
       ni notification, ni relecture du portefeuille. refreshWallet relit. */
    if (Number.isFinite(r.balance)) { wallet.balance = r.balance; paintCoins(true); }
    notify("Code accepte", r.message);
    await refreshWallet();
    try {
      const w2 = await eg.walletGet();
      if (w2) $("claimCount").textContent = w2.redeemedCodes + " code(s) deja utilise(s) sur "
                                          + w2.totalCodes + " existants.";
    } catch { /* sans consequence */ }
    if (currentView() === "shop") await renderShop();
    setTimeout(closeClaim, 1400);
  } else {
    const motif = (r && (r.message || r.error)) || "Code refuse.";
    state.textContent = motif;
    state.className = "claim-state bad";
    notify("Code refuse", motif, "bad");
  }
}

/* Les commandes de la modale sont branchees ICI, au chargement, et non
   dans initShop(). Elles y etaient auparavant, ce qui les rendait
   dependantes du bon chargement du catalogue de cosmetiques : s'il
   echouait, la reclamation devenait inerte, sans aucun message. Or
   reclamer un code ne demande pas le catalogue — les deux fonctions n'ont
   aucune raison d'etre liees.

   L'ouverture, elle, ne se fait plus depuis un bouton de la boutique : ce
   bouton a ete retire, et openClaim() se declenche depuis la recherche
   (Ctrl+K, « code »). Voir PAL_PROFONDES. */

$("claimCancel").addEventListener("click", closeClaim);
$("claimGo").addEventListener("click", submitClaim);
$("claimInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") submitClaim();
  if (e.key === "Escape") { e.stopPropagation(); closeClaim(); }
});
$("claimModal").addEventListener("click", (e) => {
  if (e.target === $("claimModal")) closeClaim();
});

/* Amorcage */
refreshWallet();
applyTheme();

/* Bandeau de mise a jour : ouvre la page de telechargement du site. Le
   launcher ne telecharge ni n'execute rien lui-meme (voir verifierVersion
   cote principal) ; il montre seulement, bien en vue, ou aller. */
/* La taille et le temps tels qu'on les lit sur un ecran de mise a jour. */
function majTaille(o) {
  if (o < 1024 * 1024) return Math.max(1, Math.round(o / 1024)) + " Ko";
  return (o / (1024 * 1024)).toFixed(o < 100 * 1024 * 1024 ? 1 : 0) + " Mo";
}
function majDuree(s) {
  if (s == null) return "";
  if (s < 60) return s + " s";
  return Math.floor(s / 60) + " min " + String(s % 60).padStart(2, "0") + " s";
}

let majPhase = "inactif"; // la phase, pas le texte du bouton, qui change avec la langue
let majVersionAnnoncee = null; // { derniere, courante, obsolete, url }

/* Le bandeau suit l'etat que le processus principal tient (main.js) : annonce,
   preparation avec sa progression, « pret », puis erreur ou fin. */
function majAfficherEtat(e) {
  const b = $("majBandeau");
  if (!b || !e) return;
  majPhase = e.phase;
  const txt = $("majTxt"), barre = $("majBarre"), rempli = $("majRempli");
  const inst = $("majInstaller"), annuler = $("majAnnuler"), ouvrir = $("majOuvrir");
  const v = majVersionAnnoncee;
  const montrer = (...vus) => {
    for (const [el, voir] of [[barre, vus.includes("barre")], [inst, vus.includes("inst")], [annuler, vus.includes("annuler")], [ouvrir, vus.includes("ouvrir")]]) el.hidden = !voir;
  };
  b.classList.remove("erreur");
  const peutAuto = !!(v && v.derniere);

  if (e.phase === "preparation") {
    const total = e.total || 0;
    const pct = total > 0 ? Math.min(100, Math.round((e.octets / total) * 100)) : 0;
    rempli.style.width = (e.etape === "assemblage" ? 100 : pct) + "%";
    let t;
    if (e.etape === "verification") t = "Verification de la mise a jour…";
    else if (e.etape === "assemblage") t = "Assemblage des fichiers (" + e.fichiers + "/" + e.totalFichiers + ")…";
    else {
      t = "Telechargement : " + majTaille(e.octets) + " sur " + majTaille(total) + " (" + pct + " %)";
      if (e.vitesse > 0) t += " — " + majTaille(e.vitesse) + "/s";
      if (e.reste != null) t += " — encore " + majDuree(e.reste);
    }
    txt.textContent = t;
    montrer("barre", "annuler");
  } else if (e.phase === "pret") {
    txt.textContent = "Mise a jour v" + e.version + " prete. Le launcher va redemarrer pour l'installer.";
    inst.textContent = "Redemarrer";
    montrer("inst");
  } else if (e.phase === "erreur" || e.phase === "echec") {
    b.classList.add("erreur");
    txt.textContent = e.message || "La mise a jour a echoue.";
    inst.textContent = "Reessayer";
    montrer(e.phase === "erreur" && peutAuto ? "inst" : "", "ouvrir");
    if (e.phase === "echec") montrer("ouvrir");
    ouvrir.textContent = "Telecharger";
  } else if (e.phase === "termine") {
    txt.textContent = "Mise a jour terminee : tu es en v" + e.version + ".";
    montrer("");
  } else if (peutAuto) {
    txt.textContent = v.obsolete
      ? "Cette version (v" + v.courante + ") a ete retiree. Installe la v" + v.derniere + " pour continuer."
      : "Mise a jour disponible : v" + v.derniere + " (tu es en v" + v.courante + ").";
    b.classList.toggle("obsolete", !!v.obsolete);
    inst.textContent = "Mettre a jour";
    montrer("inst", "ouvrir");
    ouvrir.textContent = "Site";
  } else { return; }
  b.hidden = false;
}

function afficherBandeauMaj(v) {
  const b = $("majBandeau");
  if (!b || !v || !v.derniere) return;
  majVersionAnnoncee = v;
  const url = v.url || "https://oryven-client.com/telecharger";
  $("majOuvrir").onclick = async () => {
    const r = await eg.openExternal(url).catch(() => null);
    if (!r || !r.ok) pushLog("Impossible d'ouvrir la page : va sur oryven-client.com/telecharger", "err");
  };
  $("majFermer").onclick = () => { b.hidden = true; };
  $("majAnnuler").onclick = () => { eg.majAnnuler().catch(() => {}); };
  $("majInstaller").onclick = async () => {
    const pret = majPhase === "pret";
    const r = await (pret ? eg.majRedemarrer() : eg.majInstaller()).catch(() => null);
    /* Pas de session, partie ouverte, version de dev… : le message du processus principal. */
    if (r && r.ok === false) pushLog(r.message || "Mise a jour impossible.", "err");
  };
  eg.majEtat().then((e) => majAfficherEtat(e && e.phase !== "inactif" ? e : { phase: "inactif" })).catch(() => majAfficherEtat({ phase: "inactif" }));
}

/* La croix ferme le bandeau dans TOUS les cas. Elle n'etait branchee que par
   afficherBandeauMaj, donc seulement quand une version etait annoncee : le
   bandeau « Mise a jour terminee » qui suit un redemarrage ne se fermait pas. */
{ const fermer = $("majFermer"); if (fermer) fermer.onclick = () => { const b = $("majBandeau"); if (b) b.hidden = true; }; }

/* Nom : le bandeau doit aussi suivre les changements, pas seulement l'annonce. */
if (eg.onMajEtat) eg.onMajEtat((e) => majAfficherEtat(e));

/* Un echange vient peut-etre d'avoir lieu : le dire, meme sans nouvelle annonce. */
if (eg.majEtat) {
  eg.majEtat().then((e) => {
    if (e && e.phase === "termine") { pushLog("Mise a jour terminee : v" + e.version + ".", "sys"); majAfficherEtat(e); }
    else if (e && e.phase === "echec") { pushLog(e.message, "err"); majAfficherEtat(e); }
  }).catch(() => {});
}

/* -------------------------------------------------------------------------
   Widgets du haut : langue et support
   ------------------------------------------------------------------------- */

/* Un menu de widget : s'ouvre au clic, se ferme au clic ailleurs ou sur Echap,
   et un seul est ouvert a la fois. */
function brancherWidget(boutonId, menuId) {
  const bouton = $(boutonId), menu = $(menuId);
  if (!bouton || !menu) return;
  const fermer = () => { menu.hidden = true; bouton.setAttribute("aria-expanded", "false"); };
  bouton.addEventListener("click", (e) => {
    e.stopPropagation();
    const ouvrir = menu.hidden;
    document.querySelectorAll(".widget-menu").forEach((m) => { m.hidden = true; });
    document.querySelectorAll(".widget-btn").forEach((b) => b.setAttribute("aria-expanded", "false"));
    menu.hidden = !ouvrir;
    bouton.setAttribute("aria-expanded", ouvrir ? "true" : "false");
  });
  document.addEventListener("click", (e) => { if (!menu.contains(e.target)) fermer(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") fermer(); });
}
brancherWidget("langueBtn", "langueMenu");
brancherWidget("supportBtn", "supportMenu");

/* Support : les liens viennent du launcher (assets/discord.json), un seul
   endroit a changer. Le bouton d'un lien absent est masque plutot que mort. */
(async () => {
  let liens = {};
  try { liens = await eg.liensSupport(); } catch { /* boutons masques ci-dessous */ }
  const poser = (id, url) => {
    const b = $(id);
    if (!b) return;
    if (!url) { b.hidden = true; return; }
    b.addEventListener("click", async () => {
      $("supportMenu").hidden = true;
      const r = await eg.openExternal(url).catch(() => null);
      if (!r || !r.ok) notify("Lien non ouvert", "Va sur " + url + " dans ton navigateur.", "bad");
    });
  };
  poser("supportDiscord", liens.discord);
  poser("supportSite", liens.site);
})();

/* Langue : le choix est enregistre dans la configuration ET memorise sur place
   (renderer/i18n.js le lit des le chargement, avant que la configuration soit
   arrivee : sans cela l'ecran s'afficherait en francais un instant). Changer
   de langue s'applique tout de suite, sans recharger (i18n.changer). */
function majWidgetLangue(configConnue = true) {
  const i18n = window.OryvenI18n;
  /* Sans la configuration, on AFFICHE la langue memorisee sans rien y changer.
     Avant, l'appel du chargement lisait `cfg` encore vide ({}), concluait au
     francais, effacait le choix « anglais » et rechargeait : l'anglais ne
     tenait jamais, et il fallait cliquer plusieurs fois. */
  const l = configConnue
    ? (cfg && cfg.langue === "en" ? "en" : "fr")
    : (i18n ? i18n.langueStockee(window) : "fr");
  if (configConnue && i18n && (i18n.langueStockee(window) !== l || i18n.estActif() !== (l === "en"))) i18n.changer(window, l);
  $("langueCode").textContent = l.toUpperCase();
  document.querySelectorAll("#langueMenu [data-langue]").forEach((b) => b.classList.toggle("on", b.dataset.langue === l));
  document.documentElement.lang = l;
}
document.querySelectorAll("#langueMenu [data-langue]").forEach((b) => b.addEventListener("click", async () => {
  $("langueMenu").hidden = true;
  const voulue = b.dataset.langue === "en" ? "en" : "fr";
  /* D'abord a l'ecran, tout de suite ; l'enregistrement suit. */
  if (window.OryvenI18n) window.OryvenI18n.changer(window, voulue);
  cfg = Object.assign(cfg || {}, { langue: voulue });
  majWidgetLangue(true);
  try { const c = await eg.cfgSet({ langue: voulue }); if (c) cfg = Object.assign(cfg, c, { langue: voulue }); } catch { /* garde l'ecran, la config suivra */ }
}));
majWidgetLangue(false);
/* La configuration fait foi : on l'attend avant de rien corriger. */
eg.cfgGet().then((c) => {
  if (c && (c.langue === "en" || c.langue === "fr")) { cfg = Object.assign(cfg || {}, { langue: c.langue }); majWidgetLangue(); }
}).catch(() => {});

/* ------------------------------------------------------------------------
 * Neige de Noel, dans le launcher seulement (jamais en jeu).
 *
 * Des carres blancs qui tombent, comme la neige de Minecraft, sur un canevas
 * qui laisse passer les clics. Une centaine de flocons, un dessin par image,
 * a l'arret quand la fenetre est cachee ou que le systeme demande moins
 * d'animations.
 * --------------------------------------------------------------------- */
(function neigeDeNoel() {
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const toile = document.createElement("canvas");
  toile.id = "neige";
  toile.setAttribute("aria-hidden", "true");
  document.body.appendChild(toile);
  const ctx = toile.getContext("2d");
  if (!ctx) return;

  let L = 0, H = 0;
  const flocons = [];
  const NOMBRE = 110;

  function taille() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    L = window.innerWidth; H = window.innerHeight;
    toile.width = Math.round(L * dpr); toile.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function flocon(departHaut) {
    const t = 2 + Math.floor(Math.random() * 3);           // 2 a 4 pixels
    return {
      x: Math.random() * L,
      y: departHaut ? -t - Math.random() * 40 : Math.random() * H,
      t,
      v: 22 + t * 12 + Math.random() * 18,                // px par seconde : les gros tombent plus vite
      d: Math.random() * Math.PI * 2,
      a: 0.45 + Math.random() * 0.45,
    };
  }

  taille();
  for (let i = 0; i < NOMBRE; i++) flocons.push(flocon(false));
  window.addEventListener("resize", taille);

  let avant = 0;
  function image(maintenant) {
    if (document.hidden) { avant = 0; requestAnimationFrame(image); return; }
    const dt = avant ? Math.min(0.05, (maintenant - avant) / 1000) : 0.016;
    avant = maintenant;
    ctx.clearRect(0, 0, L, H);
    for (const f of flocons) {
      f.y += f.v * dt;
      f.d += dt * 1.2;
      f.x += Math.sin(f.d) * 12 * dt;
      if (f.y > H + 6) Object.assign(f, flocon(true));
      if (f.x < -6) f.x = L + 4; else if (f.x > L + 6) f.x = -4;
      ctx.globalAlpha = f.a;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(Math.round(f.x), Math.round(f.y), f.t, f.t);
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(image);
  }
  requestAnimationFrame(image);
})();
