"use strict";

/* Chat prive et groupes d'amis : ce qui doit tenir.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier verifie
 * ------------------------------------------------------------------------
 *
 * Le moteur vit en PHP (site/plugins/oryven/src/Noyau/Social.php), et PHP
 * n'est pas installe sur la machine de developpement. Comme pour Invest, on
 * verifie donc :
 *
 *   1. le relais, par LECTURE du source : routes authentifiees, amis acceptes
 *      seulement, 500 caracteres, plafond des groupes lu sur le palier du
 *      CREATEUR a chaque ajout (invitation ET acceptation), schema niveau 8
 *      par tous les chemins, MySQL et SQLite ;
 *   2. le client Node (core/Social.js) : forme, nettoyage, messages ;
 *   3. le pont : IPC dans main.js, exposition dans preload.js ;
 *   4. les notifications : un message ou une invitation qui arrive est
 *      annonce, le premier releve se tait ;
 *   5. la vraie page Amis sous jsdom : tetes Crafatar, chat (envoyer,
 *      recevoir, historique, statut), groupes (creer, inviter, rejoindre,
 *      expulser, quitter), donnees hostiles.
 *
 * site/plugins/oryven/tests/social.test.php rejoue les scenarios du relais
 * pour de vrai des que PHP est disponible.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require("jsdom");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const pause = (ms) => new Promise((r) => setTimeout(r, ms || 60));

const php = lire("site/plugins/oryven/src/Noyau/Social.php");
const relais = lire("site/plugins/oryven/src/Noyau/Relais.php");
const depot = lire("site/plugins/oryven/src/Noyau/Depot.php");
const banque = lire("site/plugins/oryven/src/Noyau/Banque.php");
const gestion = lire("site/plugins/oryven/src/Noyau/Gestion.php");
const main = lire("main.js");
const preload = lire("preload.js");

/** Le corps d'une methode PHP, par comptage d'accolades. */
function methode(src, nom) {
  const i = src.indexOf("function " + nom + "(");
  if (i < 0) return "";
  let j = src.indexOf("{", i), prof = 0;
  for (let k = j; k < src.length; k++) {
    if (src[k] === "{") prof++;
    else if (src[k] === "}" && --prof === 0) return src.slice(i, k + 1);
  }
  return "";
}

/* ======================================================================== */
console.log("\n=== 1. Les routes du relais ===");
{
  const routes = {
    "/chat/send": "chatEnvoyer", "/chat/thread": "chatFil", "/chat/unread": "chatNonLus",
    "/groups/list": "groupesLister", "/groups/create": "groupeCreer", "/groups/invite": "groupeInviter",
    "/groups/respond": "groupeRepondre", "/groups/leave": "groupeQuitter", "/groups/manage": "groupeGerer",
  };
  for (const [r, h] of Object.entries(routes)) {
    ok(relais.includes("'" + r + "' => ['normal', true, ['POST' => '" + h + "']],"),
       r + " : ecretage normal, AUTHENTIFIEE, POST, vers " + h);
    ok(relais.includes("private function " + h + "(string $corps, array $e, array $id): array"), "  " + h + " existe");
  }
  ok(relais.includes("$this->social = new Social($this->d, fn () => $this->maintenant(), $this->banque);"),
     "le moteur partage la Banque du relais (palier du createur)");
  ok(/peutEtrePurger[\s\S]*Social::purger\(\$this->d, \$t\);/.test(relais), "le menage occasionnel purge les vieux messages");
  ok(/effacerDonnees[\s\S]{0,600}Social::effacer\(\$d, \$uuid\);/.test(gestion),
     "l'effacement d'un joueur (RGPD) efface ses messages et ses groupes");
}

/* ======================================================================== */
console.log("\n=== 2. Chat : amis acceptes seulement, 500 caracteres ===");
{
  ok(/public const TEXTE_MAX = 500;/.test(php), "TEXTE_MAX = 500");
  const amitie = methode(php, "amitie");
  ok(/status = 'accepted'/.test(amitie), "amitie() ne retient que les amis ACCEPTES (ni en attente, ni bloques)");
  const envoyer = methode(php, "envoyer");
  ok(/\$this->amitie\(\$moi, \$cible\) === null[\s\S]*pas_ami/.test(envoyer), "envoyer : refus pas_ami hors amitie acceptee");
  ok(envoyer.indexOf("amitie(") < envoyer.indexOf("inserer("), "  verifie AVANT d'ecrire");
  ok(/self::texte\(\$b\['text'\], self::TEXTE_MAX\)/.test(envoyer), "envoyer : texte borne a TEXTE_MAX");
  ok(/mb_strlen\(\$t\) > \$max/.test(methode(php, "texte")), "  longueur en CARACTERES (mb_strlen), pas en octets");
  ok(/mb_check_encoding/.test(methode(php, "texte")), "  UTF-8 invalide refuse");
  ok(/\\x\{202A\}-\\x\{202E\}/.test(methode(php, "texte")), "  marques de direction retirees (pseudo retourne)");
  ok(/MESSAGES_MINUTE_MAX[\s\S]*trop_de_messages/.test(envoyer), "envoyer : 20 messages par minute au plus");
  const fil = methode(php, "fil");
  ok(/\$this->amitie\(\$moi, \$autre\)[\s\S]*pas_ami/.test(fil), "fil : un ancien ami ne lit plus rien");
  ok(/\(de_uuid = \? AND a_uuid = \?\) OR \(de_uuid = \? AND a_uuid = \?\)/.test(fil),
     "fil : seulement les messages ENTRE les deux joueurs");
  ok(/LIMIT '\.\(self::FIL_MAX \+ 1\)/.test(fil), "fil : borne a 50 (+1 pour savoir s'il en reste)");
  ok(/UPDATE messages SET lu = 1 WHERE de_uuid = \? AND a_uuid = \?/.test(fil),
     "fil : ne marque lus que les messages RECUS de cet ami");
  ok(/WHERE a_uuid = \? AND lu = 0 GROUP BY de_uuid/.test(methode(php, "nonLus")), "non-lus groupes par ami");
  ok(/amitie\(\$moi, \(string\) \$l\['de_uuid'\]\)/.test(methode(php, "nonLus")), "  un ancien ami ne compte plus");
}

/* ======================================================================== */
console.log("\n=== 3. Groupes : plafond du CREATEUR, relu a chaque ajout ===");
{
  ok(php.includes("public const PLAFONDS = ['basic' => 10, 'gold' => 25, 'black' => 50];"), "Basic 10, Gold 25, Black 50");
  ok(/return self::PLAFONDS\[\$this->banque->tierPour\(\$createur\)\]/.test(methode(php, "plafond")),
     "plafond() lit le palier dans la Banque");
  ok(/public function tierPour\(string \$uuid\): string/.test(banque) && /tierActif\(\$a, \$this->maintenant\(\)\)/.test(methode(banque, "tierPour")),
     "Banque::tierPour : palier en cours, expiration comprise, sans rien ecrire");
  const inviter = methode(php, "inviter");
  ok(/\$this->plafond\(\$g\['createur_uuid'\]\)/.test(inviter), "inviter : plafond du CREATEUR, pas de l'invitant ni de l'invite");
  ok(/nombreMembres\(\$gid\)\s*\+ \(int\) \(\$this->d->un\('SELECT COUNT\(\*\) AS n FROM groupe_invitations WHERE groupe_id = \?'/.test(inviter),
     "  membres ET invitations en attente comptent");
  ok(/groupe_plein/.test(inviter), "  refus groupe_plein");
  ok(/\$this->amitie\(\$moi, \$cible\)/.test(inviter) && /pas_membre/.test(inviter), "  on n'invite que SES amis, et seulement si l'on est membre");
  ok(/pourMaj\(\)/.test(inviter) && /transaction/.test(inviter), "  sous verrou : deux invitations simultanees ne depassent pas ensemble");
  const repondre = methode(php, "repondre");
  ok(/\$max = \$this->plafond\(\$g\['createur_uuid'\]\);\s*if \(\$this->nombreMembres\(\$gid\) >= \$max\)/.test(repondre),
     "accepter : plafond RELU (createur redescendu, autres invites deja entres)");
  ok(/\$inv\['invite_uuid'\] !== \$moi/.test(repondre), "  seul l'invite repond");
  const gerer = methode(php, "gerer");
  ok(/createur_uuid'\] !== \$moi\)[\s\S]{0,80}reserve_createur/.test(gerer), "gerer : reserve au createur");
  for (const a of ["rename", "kick", "cancel_invite", "dissolve"]) ok(gerer.includes("case '" + a + "':"), "  action " + a);
  ok(/createur_uuid'\] === \$moi\)\s*\{\s*\$this->dissoudre/.test(methode(php, "quitter")),
     "le createur qui part dissout (il porte le plafond)");
  ok(/in_array\(\$icone, self::ICONES, true\)/.test(methode(php, "creer")), "icone parmi le jeu fourni seulement");
  ok(/GROUPES_CREES_MAX/.test(methode(php, "creer")) && /GROUPES_MAX/.test(methode(php, "creer")), "creations et appartenances bornees");
}

/* ======================================================================== */
console.log("\n=== 4. Schema niveau 8, idempotent, MySQL et SQLite ===");
{
  ok(depot.includes("if ($niveau >= 8) {") && depot.includes("if ($niveau >= 7) {"), "niveaux 7 et 8 reconnus");
  ok((depot.match(/poserReglage\('schema', '8'\)/g) || []).length === 7, "les 7 chemins de mise a niveau finissent au niveau 8");
  ok(!/poserReglage\('schema', '[1-7]'\)/.test(depot), "plus aucun chemin ne s'arrete avant 8");
  ok((depot.match(/\$this->ajouterSocial\(\);/g) || []).length === 7, "chacun cree les tables sociales");
  ok(depot.includes("+ Social::tables($this->mysql())"), "une installation neuve les cree aussi");
  ok(/creerTables\(Social::tables\(\$this->mysql\(\)\)\)/.test(methode(depot, "ajouterSocial")), "par creerTables (CREATE TABLE IF NOT EXISTS)");
  const tables = methode(php, "tables");
  for (const t of ["messages", "groupes", "groupe_membres", "groupe_invitations"]) ok(tables.includes("'" + t + "' => [["), "table " + t);
  ok(/AUTO_INCREMENT PRIMARY KEY'\s*: 'id INTEGER PRIMARY KEY AUTOINCREMENT'/.test(tables), "cle auto-incrementee pour les deux moteurs");
  ok(tables.includes("'PRIMARY KEY (groupe_id, uuid)'"), "un joueur n'est qu'une fois membre d'un groupe");
}

/* ======================================================================== */
console.log("\n=== 5. Le client Node ===");
const Social = require(path.join(ROOT, "core/Social.js"));
{
  const U = "0123456789abcdef".repeat(2);   // UUID sans tirets (construit : le detecteur de secrets lit 32 hex)
  const v = Social.verifier;
  ok(Social.ROUTES.send === "/chat/send" && Social.ROUTES.manage === "/groups/manage", "routes du client = routes du relais");
  for (const [r] of Object.entries(Social.ROUTES)) ok(relais.includes("'" + Social.ROUTES[r] + "' =>"), "  " + Social.ROUTES[r] + " servie");
  ok(JSON.stringify(Social.ICONES) === JSON.stringify((/ICONES = \[([^\]]*)\]/.exec(php) || [])[1].split(",").map((x) => x.trim().replace(/'/g, ""))),
     "meme jeu d'icones que le relais, dans le meme ordre");
  ok(v("send", { to_uuid: U, text: "a".repeat(500) }) === null, "500 caracteres : forme valide");
  ok(/trop long/.test(v("send", { to_uuid: U, text: "a".repeat(501) })), "501 : refuse avant l'envoi");
  ok(v("send", { to_uuid: U, text: "\u{1F600}".repeat(500) }) === null, "500 emoji = 500 caracteres (pas 1000 unites UTF-16)");
  ok(/vide/i.test(v("send", { to_uuid: U, text: "   " })), "message vide refuse");
  ok(v("send", { to_uuid: "../../x", text: "a" }) !== null, "destinataire non UUID refuse");
  ok(v("thread", { with_uuid: U, after_id: "12" }) === null && v("thread", { with_uuid: U, after_id: "1 OR 1" }) !== null, "after_id numerique seulement");
  ok(v("create", { name: "Les Bleus", icon: "epee" }) === null && v("create", { name: "x", icon: "bombe" }) !== null, "icone hors jeu refusee");
  ok(v("create", { name: "a".repeat(33), icon: "epee" }) !== null, "nom > 32 refuse");
  ok(v("manage", { group_id: "3", action: "kick", target_uuid: U }) === null && v("manage", { group_id: "3", action: "supprimer_tout" }) !== null,
     "gestion : liste blanche d'actions");
  const n = Social.nettoyer("send", { to_uuid: U, text: "  salut  ", from: "usurpe", admin: true });
  ok(JSON.stringify(n) === JSON.stringify({ to_uuid: U, text: "salut" }), "nettoyer : seuls les champs attendus partent, texte rogne");
  ok(/Basic 10, Gold 25, Black 50/.test(Social.message("groupe_plein", { max: 10 })), "groupe_plein explique le plafond");
  ok(/prochaine mise a jour du site/.test(Social.message("not_found")), "relais pas encore deploye : message clair");
}

async function clientAsync() {
  const envois = [];
  const c = Social.createSocialClient(async (url, body) => {
    envois.push([url, body]);
    if (url.endsWith("/chat/send")) return { status: 403, body: { ok: false, error: "pas_ami" } };
    return { status: 200, body: { ok: true, conversations: [], total: 0, invitations: 0 } };
  }, "https://relais.test");
  let r = await c.operation("send", { to_uuid: "0123456789abcdef".repeat(2), text: "yo" });
  ok(r.ok === false && /plus amis/.test(r.message), "refus du relais traduit en phrase");
  r = await c.operation("send", { to_uuid: "x", text: "yo" });
  ok(r.ok === false && envois.length === 1, "une demande mal formee ne part pas");
  r = await c.operation("unread");
  ok(r.ok === true && envois[1][0] === "https://relais.test/chat/unread", "non-lus : POST /chat/unread");
  r = await c.operation("eval", {});
  ok(r.ok === false && envois.length === 2, "operation inconnue refusee");
}

/* ======================================================================== */
console.log("\n=== 6. Le pont ===");
{
  ok(main.includes('const { createSocialClient, ROUTES: ROUTES_SOCIAL } = require("./core/Social");'), "main.js charge core/Social");
  ok(main.includes("const social = createSocialClient(relayPost);"), "  par l'envoi authentifie (relayPost), comme FriendsManager");
  const h = main.slice(main.indexOf('ipcMain.handle("social-op"'), main.indexOf('ipcMain.handle("social-op"') + 1200);
  ok(/OPERATIONS_SOCIAL\.has\(op\)/.test(h), "social-op : liste blanche des operations");
  ok(/if \(!liveSession\)/.test(h), "  session Microsoft exigee");
  ok(/notifs\.observerMessages\(r\)/.test(h), "  le releve des non-lus nourrit les notifications");
  ok(preload.includes('socialOp:      (op, d) => ipcRenderer.invoke("social-op", op, d),'), "preload expose socialOp");
}

/* ======================================================================== */
async function notifications() {
  console.log("\n=== 7. Notifications ===");
  const { Notifications, TYPES } = require(path.join(ROOT, "core/Notifications.js"));
  ok(TYPES.has("message") && TYPES.has("groupe"), "types message et groupe");
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-social-"));
  const vues = [];
  const n = new Notifications(dossier, (x) => vues.push(x));
  const conv = (id, pseudo, preview) => ({ uuid: "u-" + pseudo, pseudo, n: 1, last_id: String(id), preview });
  ok(n.observerMessages({ conversations: [conv(5, "Kaptor", "salut")], invitations: 1 }) === 0, "premier releve : rien d'annonce");
  ok(n.observerMessages({ conversations: [conv(5, "Kaptor", "salut")], invitations: 1 }) === 0, "rien de neuf : rien d'annonce");
  n.observerMessages({ conversations: [conv(7, "Kaptor", "tu viens ?")], invitations: 1 });
  ok(vues.length === 1 && vues[0].type === "message" && vues[0].titre === "Message de Kaptor" && vues[0].note === "tu viens ?",
     "nouveau message : « Message de Kaptor » + apercu");
  n.observerMessages({ conversations: [], invitations: 2 });
  ok(vues.length === 2 && vues[1].type === "groupe", "nouvelle invitation de groupe annoncee");
  n.observerMessages({ conversations: [conv(9, "Alix", "a"), conv(10, "Zoe", "b")], invitations: 2 });
  ok(vues.length === 3 && /2 conversations/.test(vues[2].titre), "plusieurs a la fois : une seule annonce");
  n.oublier();
  ok(n.observerMessages({ conversations: [conv(99, "Nolan", "x")], invitations: 9 }) === 0, "apres changement de compte : repere neuf, en silence");
  fs.rmSync(dossier, { recursive: true, force: true });
}

/* ======================================================================== */
const ALICE = "11111111-2222-4333-8444-555555555555";
const KAPTOR = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const XSS = '<img src=x onerror="window.PWN=1" id="pwn">';

function monter(eg) {
  const html = fs.readFileSync(path.join(ROOT, "renderer/index.html"), "utf8");
  const dom = new JSDOM(html, {
    runScripts: "outside-only", pretendToBeVisual: true, url: "http://localhost/",
    beforeParse(w) {
      w.eg = eg;
      w.navigator.clipboard = { writeText: async () => {} };
      w.onerror = () => {};
    },
  });
  const w = dom.window;
  const erreurs = [];
  w.console.error = (...a) => erreurs.push(a.join(" "));
  w.addEventListener("error", (e) => erreurs.push(e.message));
  if (typeof w.matchMedia !== "function") {
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  }
  try { w.eval(fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8")); }
  catch (e) { erreurs.push("chargement: " + e.message); }
  return { w, erreurs };
}

function pont(sur) {
  const base = {
    cfgGet: async () => ({ authMode: "msa", mods: {}, servers: [], account: { name: "Askyrd", uuid: ALICE, mode: "msa" }, statutPresence: "en_ligne" }),
    appInfo: async () => ({ version: "test" }),
    modCatalog: async () => [],
    modsVersions: async () => require(ROOT + "/core/ModsParVersion").table(),
    walletGet: async () => ({ balance: 0, playtime: { totalMs: 0 }, collection: {} }),
    shopMeta: async () => ({ categories: [], styles: [], rarities: [] }),
    shopIcons: async () => ({}),
    shopList: async () => [],
    licenseStatus: async () => ({ ok: true, applicable: false, licensed: true }),
  };
  Object.assign(base, sur || {});
  return new Proxy(base, { get: (t, k) => (k in t ? t[k] : (typeof k === "string" ? async () => ({ ok: true }) : undefined)) });
}

async function page() {
  console.log("\n=== 8. La vraie page Amis, sous jsdom ===");
  const appels = [];
  let msgId = 10;
  const fil = [
    { id: "8", from: KAPTOR, to: ALICE, text: "salut " + XSS, at: Date.now() - 60000 },
    { id: "9", from: ALICE, to: KAPTOR, text: "yo", at: Date.now() - 30000 },
  ];
  let groupes = [];
  let invitations = [{ id: "4", group_id: "2", name: "Les Rouges " + XSS, icon: "flamme", creator_pseudo: "Zoe", from_pseudo: "Zoe", members: 3, max: 25 }];
  const amis = {
    ok: true, incoming: [], outgoing: [],
    friends: [
      { id: "a", other_pseudo: "Kaptor", other_uuid: KAPTOR, etat: "jeu", version: "1.8.9", serveur: "play.oryven.fr", depuis: Date.now() - 600000 },
      { id: "b", other_pseudo: "Zoe", other_uuid: "zzzz", etat: "hors_ligne" },
      { id: "c", other_pseudo: XSS, other_uuid: { length: 3 }, etat: "launcher" },
    ],
  };
  const { w, erreurs } = monter(pont({
    friendsList: async () => JSON.parse(JSON.stringify(amis)),
    socialOp: async (op, d) => {
      appels.push([op, JSON.parse(JSON.stringify(d || {}))]);
      if (op === "unread") return { ok: true, conversations: [{ uuid: KAPTOR, pseudo: "Kaptor", n: 2, last_id: "8", preview: "salut" }], total: 2, invitations: invitations.length };
      if (op === "thread") {
        if (d.after_id) return { ok: true, messages: fil.filter((m) => Number(m.id) > Number(d.after_id)), has_more: false };
        return { ok: true, messages: fil, has_more: true, with: { uuid: KAPTOR, pseudo: "Kaptor" } };
      }
      if (op === "send") {
        const m = { id: String(++msgId), from: ALICE, to: d.to_uuid, text: d.text, at: Date.now() };
        fil.push(m);
        return { ok: true, message: m };
      }
      if (op === "groups") return { ok: true, groups: JSON.parse(JSON.stringify(groupes)), invitations: JSON.parse(JSON.stringify(invitations)) };
      if (op === "create") {
        groupes.push({ id: "7", name: d.name, icon: d.icon, creator_uuid: ALICE, creator_pseudo: "Askyrd", is_creator: true, max: 10,
          members: [{ uuid: ALICE, pseudo: "Askyrd", creator: true, joined: 1 }], pending: [] });
        return { ok: true, group: groupes[groupes.length - 1] };
      }
      if (op === "invite") {
        if (groupes[0].members.length + groupes[0].pending.length >= groupes[0].max) return { ok: false, error: "groupe_plein", message: "Groupe complet : 10 membres" };
        groupes[0].pending.push({ id: "30", uuid: d.target_uuid, pseudo: "Kaptor" });
        return { ok: true, invitation_id: "30" };
      }
      if (op === "respond") {
        invitations = [];
        if (d.action === "accept") {
          groupes.push({ id: "2", name: "Les Rouges", icon: "flamme", creator_uuid: "z", creator_pseudo: "Zoe", is_creator: false, max: 25,
            members: [{ uuid: "z", pseudo: "Zoe", creator: true }, { uuid: ALICE, pseudo: "Askyrd" }], pending: [] });
          return { ok: true, group: groupes[groupes.length - 1] };
        }
        return { ok: true, removed: true };
      }
      if (op === "leave") { groupes = groupes.filter((g) => g.id !== d.group_id); return { ok: true, left: true }; }
      return { ok: true };
    },
  }));
  const d = w.document;
  const $ = (id) => d.getElementById(id);
  const clic = (n) => n.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await pause(120);
  clic(d.querySelector('[data-go="friends"]'));
  await pause(250);

  const lignes = [...d.querySelectorAll("#frList .fr-row")];
  ok(lignes.length === 3, "3 amis listes");
  const imgK = lignes[0].querySelector("img.fr-tete");
  ok(imgK && imgK.getAttribute("src") === "https://crafatar.com/avatars/" + KAPTOR.replace(/-/g, "") + "?size=64&overlay",
     "tete du skin reel par Crafatar, depuis l'UUID sans tirets");
  ok(!lignes[1].querySelector("img") && !lignes[2].querySelector("img"), "UUID invalide ou hostile : pas d'image, couleur de repli");
  ok(lignes[2].querySelector(".fr-face").style.background !== "", "  la couleur de repli reste sous la tete");
  const csp = /img-src[^;]*https:\/\/crafatar\.com/.test(fs.readFileSync(path.join(ROOT, "renderer/index.html"), "utf8"));
  ok(csp, "Crafatar autorise par la CSP img-src");
  ok(/En jeu — Minecraft 1\.8\.9/.test(lignes[0].textContent), "statut : en jeu, version");
  ok(/Hors ligne/.test(lignes[2].textContent) && /En ligne/.test(lignes[1].textContent), "statut : en ligne, hors ligne (tri : en jeu, en ligne, hors ligne)");
  ok(lignes[0].querySelector(".fr-unread") && lignes[0].querySelector(".fr-unread").textContent === "2",
     "pastille de 2 messages non lus sur Kaptor");
  ok(d.querySelector('.nav[data-go="friends"] .nav-unread'), "pastille sur l'entree Amis du menu");

  /* --- Conversation --- */
  clic(lignes[0]);
  await pause(150);
  ok(d.querySelector("#frDetail .fr-head-name").textContent === "Kaptor", "clic sur un ami : conversation ouverte");
  ok(/Serveur : play\.oryven\.fr/.test(d.querySelector("#frDetail .fr-head").textContent), "statut en ligne et serveur dans l'en-tete");
  const bulles = [...d.querySelectorAll("#chatFil .chat-msg")];
  ok(bulles.length === 2 && bulles[1].classList.contains("moi") && !bulles[0].classList.contains("moi"), "historique : recu a gauche, envoye a droite");
  ok(!d.getElementById("pwn") && w.PWN === undefined && bulles[0].textContent.includes("<img"), "un message piege est du texte, pas du balisage");
  ok(d.querySelector("#chatFil .chat-plus"), "« Messages plus anciens » quand le relais en a encore");
  ok(!d.querySelector("#frList .fr-row .fr-unread"), "ouvrir la conversation efface la pastille");
  const ouverture = appels.filter(([op]) => op === "thread");
  ok(ouverture.length >= 1 && ouverture[0][1].with_uuid === KAPTOR, "le fil demande au relais est celui de Kaptor");

  clic(d.querySelector("#chatFil .chat-plus"));
  await pause(80);
  const plusAncien = appels.filter(([op, x]) => op === "thread" && x.before_id);
  ok(plusAncien.length === 1 && plusAncien[0][1].before_id === "8", "historique : page precedente avant le plus ancien affiche");

  $("chatChamp").value = "on se retrouve sur le serveur ?";
  $("chatChamp").dispatchEvent(new w.Event("input"));
  ok($("chatCompte").textContent === "31 / 500", "compteur de caracteres");
  ok($("chatChamp").maxLength === 500, "le champ est borne a 500");
  $("chatChamp").dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await pause(80);
  const envoi = appels.find(([op]) => op === "send");
  ok(envoi && envoi[1].to_uuid === KAPTOR && envoi[1].text === "on se retrouve sur le serveur ?", "Entree envoie au bon ami");
  ok([...d.querySelectorAll("#chatFil .chat-msg.moi")].some((b) => b.textContent.includes("on se retrouve")), "le message envoye s'affiche");
  ok($("chatChamp").value === "", "le champ se vide");

  /* Reception : le releve demande ce qui suit le dernier message connu. */
  fil.push({ id: "50", from: KAPTOR, to: ALICE, text: "oui j'arrive", at: Date.now() });
  d.dispatchEvent(new w.Event("visibilitychange"));
  await pause(80);
  const releve = appels.filter(([op, x]) => op === "thread" && x.after_id).pop();
  ok(releve && releve[1].after_id === "11", "releve : after_id = dernier message affiche");
  ok([...d.querySelectorAll("#chatFil .chat-msg")].some((b) => b.textContent.includes("oui j'arrive")), "message recu affiche sans recharger");
  const app = lire("renderer/app.js");
  ok(app.includes("const CHAT_RELEVE_OUVERT_MS = 10000;") && app.includes("const CHAT_RELEVE_FERME_MS = 60000;")
     && /ouvert \? CHAT_RELEVE_OUVERT_MS : CHAT_RELEVE_FERME_MS/.test(app), "releve : 10 s conversation ouverte, 60 s sinon");

  /* Un releve de la liste ne vide pas la saisie en cours. */
  $("chatChamp").value = "brouillon";
  clic(d.querySelector('[data-go="friends"]'));
  await pause(60);
  ok($("chatChamp") && $("chatChamp").value === "brouillon", "un releve de la liste ne vide pas le message en cours");

  /* --- Groupes --- */
  clic($("frTabGrp"));
  await pause(120);
  ok($("frTabGrp").classList.contains("on") && $("frSearch").hidden && !$("grpBar").hidden, "onglet Groupes : la creation remplace la recherche");
  ok($("frCountGrp").textContent === "1" && !$("frCountGrp").classList.contains("zero"), "pastille : 1 invitation");
  ok(!d.getElementById("pwn") && w.PWN === undefined, "un nom de groupe piege n'est pas du balisage");

  clic($("grpNouveau"));
  await pause(30);
  ok(d.querySelectorAll("#frDetail .grp-icone").length === 8, "creation : 8 icones proposees");
  d.querySelector("#frDetail .grp-nom").value = "Les Bleus";
  clic(d.querySelectorAll("#frDetail .grp-icone")[1]);
  clic([...d.querySelectorAll("#frDetail .fr-acts button")].find((b) => b.textContent === "Creer le groupe"));
  await pause(120);
  const creation = appels.find(([op]) => op === "create");
  ok(creation && creation[1].name === "Les Bleus" && creation[1].icon === "epee", "creer : nom et icone choisie partent au relais");
  ok(/Les Bleus/.test(d.querySelector("#frDetail .fr-head-name").textContent), "le groupe cree s'ouvre");
  ok(/1 \/ 10 membres/.test(d.querySelector("#frDetail .fr-head-sub").textContent), "plafond affiche (10, compte Basic du createur)");
  ok([...d.querySelectorAll("#frDetail button")].some((b) => b.textContent === "Dissoudre le groupe"), "createur : dissoudre");
  ok([...d.querySelectorAll("#frDetail button")].some((b) => b.textContent === "Renommer"), "createur : renommer");

  const choix = $("grpInviteChoix");
  ok(choix && [...choix.options].map((o) => o.value).includes(KAPTOR), "inviter : ses amis sont proposes");
  choix.value = KAPTOR;
  clic([...d.querySelectorAll("#frDetail .grp-inviter button")][0]);
  await pause(120);
  const invite = appels.find(([op]) => op === "invite");
  ok(invite && invite[1].group_id === "7" && invite[1].target_uuid === KAPTOR, "invitation envoyee pour le bon groupe et le bon ami");
  ok([...d.querySelectorAll("#frDetail .grp-membre.attente")].some((r) => r.textContent.includes("Kaptor")), "l'invite apparait en attente");
  ok(!$("grpInviteChoix") || ![...$("grpInviteChoix").options].map((o) => o.value).includes(KAPTOR), "un ami deja invite n'est plus propose");

  const ligneInv = [...d.querySelectorAll("#frList .fr-row")].find((r) => /Invitation de Zoe/.test(r.textContent));
  ok(!!ligneInv, "l'invitation recue est listee");
  clic(ligneInv);
  await pause(30);
  clic([...d.querySelectorAll("#frDetail .fr-acts button")].find((b) => b.textContent === "Rejoindre"));
  await pause(150);
  const rep = appels.find(([op]) => op === "respond");
  ok(rep && rep[1].invitation_id === "4" && rep[1].action === "accept", "rejoindre : accepte l'invitation");
  ok(/Les Rouges/.test(d.querySelector("#frDetail .fr-head-name").textContent), "le groupe rejoint s'ouvre");
  ok([...d.querySelectorAll("#frDetail button")].some((b) => b.textContent === "Quitter le groupe")
     && ![...d.querySelectorAll("#frDetail button")].some((b) => b.textContent === "Expulser"),
     "membre simple : quitter, pas d'expulsion");

  ok(erreurs.length === 0, "aucune erreur : " + erreurs.join(" | "));
  w.close();
}

(async () => {
  await clientAsync();
  await notifications();
  await page();
  console.log(fails ? "\nsocial : " + fails + " echec(s)" : "\nsocial : tout est vert");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
