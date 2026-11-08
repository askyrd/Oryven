"use strict";

/* Un achat hors ligne efface, et accuse de l'avoir ete par l'administration.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ce fichier existe pour empecher
 * ------------------------------------------------------------------------
 *
 * Hors ligne, le launcher verse des Ever Coins pour le temps de jeu et
 * laisse acheter avec. A la premiere connexion Microsoft,
 * `reconcileServerCosmetics` retire du coffre tout ce que le serveur ne
 * connait pas — et il a RAISON de le faire : accepter l'inverse laisserait
 * quiconque farmer des coins hors ligne puis reclamer les pieces sur son
 * compte.
 *
 * Mais l'interface annoncait alors :
 *
 *     « N piece(s) ont ete retirees de ton coffre par l'administration. »
 *
 * Or personne ne l'avait retiree. Elle n'a jamais existe cote serveur. Le
 * launcher accusait un tiers innocent d'un changement de mode, devant le
 * joueur — et gardait les coins : mesure faite, le solde ne bougeait pas
 * d'un point au retrait. La piece ET le prix, sans un mot juste.
 *
 * Rien ne pouvait le voir. Les deux causes etaient indiscernables : les deux
 * identifiants tombaient dans le meme tableau `owned` et rien d'autre. Un
 * message ne peut pas choisir entre deux causes quand le code n'en garde
 * qu'une trace.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il mesure
 * ------------------------------------------------------------------------
 *
 * Le COMPORTEMENT, sur le vrai `ShopManager` et le vrai `SaveManager` :
 * l'origine est notee a l'achat, elle survit a la sauvegarde, elle est rendue
 * par `revoke()` avant que l'entree disparaisse, et `retirer()` rend les
 * coins d'un achat local sans jamais en frapper pour une piece du serveur.
 *
 * Puis, sur le texte de main.js et de l'interface, que les deux causes
 * voyagent bien separement jusqu'au joueur — un mecanisme juste dont
 * personne ne lit le resultat ne corrige aucun message.
 */

const os = require("os");
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { SaveManager } = require(ROOT + "/core/SaveManager");
const { CurrencyManager } = require(ROOT + "/core/CurrencyManager");
const { CosmeticManager, ShopManager } = require(ROOT + "/core/ShopManager");
const { codeSeul } = require("./helpers/code-seul");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const muet = { info() {}, warn() {}, error() {} };

const tempos = [];
function boutique(coins = 50000) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eg-horsligne-"));
  tempos.push(dir);
  const save = new SaveManager(dir, muet);
  save.load();
  const currency = new CurrencyManager(save, muet);
  const cosmetics = new CosmeticManager(save, muet);
  const shop = new ShopManager(cosmetics, currency, save, muet);
  if (coins > 0) currency.credit(coins, "amorcage du test");
  return { dir, save, currency, cosmetics, shop };
}

/* Une piece payante, prise au vrai catalogue : un prix a zero rendrait le
   remboursement indistinguable d'une absence de remboursement. */
function payante(shop, sauf = []) {
  const p = shop.list({ sort: "price-desc" })
    .find((i) => i.price > 0 && !sauf.includes(i.id));
  if (!p) throw new Error("aucune piece payante au catalogue");
  return p;
}

/* ====================================================================== */
console.log("\n=== L'origine d'un achat hors ligne est notee ===");
{
  const { shop, cosmetics } = boutique();
  const piece = payante(shop);

  ok(shop.buy(piece.id).ok, "achat hors ligne de " + piece.id
     + " (" + piece.price + " EC)");
  ok(cosmetics.owns(piece.id), "la piece est au coffre");
  ok(cosmetics.achatLocal(piece.id) === true,
     "et elle est marquee comme octroyee par le launcher seul");

  /* Une piece venue du serveur passe par `grant(id)` sans second argument :
     c'est ce que fait `reconcileServerCosmetics`. */
  const duServeur = payante(shop, [piece.id]);
  cosmetics.grant(duServeur.id);
  ok(cosmetics.owns(duServeur.id), "une piece octroyee par le serveur est au coffre");
  ok(cosmetics.achatLocal(duServeur.id) === false,
     "et elle n'est PAS marquee comme locale");

  /* La traversee du disque est eprouvee par la section suivante, sur un
     profil relu : l'origine doit survivre au redemarrage, faute de quoi le
     defaut revient a la premiere relance — c'est-a-dire exactement dans le
     scenario qui nous occupe. */
}

/* ====================================================================== */
console.log("\n=== Et elle survit a une relecture du profil ===");
{
  const { shop, cosmetics, save, dir } = boutique();
  const piece = payante(shop);
  shop.buy(piece.id);
  save.flush();

  const save2 = new SaveManager(dir, muet);
  const pb = save2.load();
  const cos2 = new CosmeticManager(save2, muet);

  ok(pb !== false && cos2.owns(piece.id),
     "le profil se relit et la piece y est encore");
  ok(cos2.achatLocal(piece.id) === true,
     "l'origine locale a survecu au disque");

  /* Et le profil n'est pas mis en quarantaine par le champ nouveau : un
     validateur qui refuse ce qu'il ne connait pas coute toute la
     progression, ce que ce depot a deja paye une fois. */
  ok(SaveManager.validate(save2.get()).length === 0,
     "le profil reste valide : " + JSON.stringify(SaveManager.validate(save2.get())));
}

/* ====================================================================== */
console.log("\n=== revoke() dit l'origine, avant que l'entree disparaisse ===");
{
  const { shop, cosmetics } = boutique();
  const locale = payante(shop);
  shop.buy(locale.id);
  const serveur = payante(shop, [locale.id]);
  cosmetics.grant(serveur.id);

  const a = cosmetics.revoke(locale.id);
  ok(a.ok && a.local === true, "retrait d'un achat local : local = " + a.local);

  const b = cosmetics.revoke(serveur.id);
  ok(b.ok && b.local === false, "retrait d'une piece serveur : local = " + b.local);

  ok(!cosmetics.achatLocal(locale.id),
     "et la marque locale est nettoyee avec l'entree");
}

/* ====================================================================== */
console.log("\n=== retirer() rend les coins d'un achat local, et seulement ceux-la ===");
{
  const { shop, cosmetics, currency } = boutique();

  const locale = payante(shop);
  const avantAchat = currency.balance;
  shop.buy(locale.id);
  ok(currency.balance === avantAchat - locale.price,
     "l'achat a debite " + locale.price + " EC (" + avantAchat
     + " -> " + currency.balance + ")");

  const r = shop.retirer(locale.id);
  ok(r.ok && r.local === true && r.rembourse === locale.price,
     "le retrait rend " + r.rembourse + " EC sur " + locale.price + " dus");
  ok(currency.balance === avantAchat,
     "le solde est revenu a son point de depart : " + currency.balance
     + " (etait " + avantAchat + ")");
  ok(!cosmetics.owns(locale.id), "et la piece a bien quitte le coffre");

  /* L'autre sens, celui qui frapperait de la monnaie. */
  const serveur = payante(shop, [locale.id]);
  cosmetics.grant(serveur.id);
  const avant = currency.balance;
  const s = shop.retirer(serveur.id);
  ok(s.ok && s.local === false && s.rembourse === 0,
     "une piece du serveur n'est pas remboursee en local (rendu : " + s.rembourse + ")");
  ok(currency.balance === avant,
     "le portefeuille local n'a pas bouge : " + currency.balance);
}

/* ====================================================================== */
console.log("\n=== Acheter hors ligne puis se connecter revient a n'avoir rien fait ===");
{
  /* Le scenario complet, avec la boucle de reconciliation de main.js
     reproduite sur le vrai coffre — main.js exige Electron et ne peut pas
     etre importe ici, mais la LOGIQUE est ce qui compte, et la section
     suivante verifie que main.js porte bien celle-ci. */
  const { shop, cosmetics, currency } = boutique();
  const depart = currency.balance;

  const a = payante(shop);
  const b = payante(shop, [a.id]);
  shop.buy(a.id);                      // achete hors ligne
  cosmetics.grant(b.id);               // deja possedee cote compte
  ok(currency.balance === depart - a.price, "une piece payee hors ligne");

  /* Le serveur ne connait que `b`. */
  const duServeur = new Set([b.id]);
  const retirees = [], horsLigne = [];
  for (const id of cosmetics.ownedIds()) {
    if (duServeur.has(id)) continue;
    const r = shop.retirer(id);
    if (!r.ok) continue;
    if (r.local) horsLigne.push({ id, rembourse: r.rembourse });
    else retirees.push(id);
  }

  ok(retirees.length === 0,
     "aucun retrait imputable a l'administration (vu : " + JSON.stringify(retirees) + ")");
  ok(horsLigne.length === 1 && horsLigne[0].id === a.id,
     "l'achat hors ligne est identifie comme tel : " + JSON.stringify(horsLigne));
  ok(currency.balance === depart,
     "et le joueur est rendu entier : " + currency.balance + " (depart " + depart + ")");
  ok(cosmetics.owns(b.id), "la piece confirmee par le compte est conservee");
}

/* ====================================================================== */
console.log("\n=== Une sauvegarde d'AVANT ce champ ne devient pas suspecte ===");
{
  /* Le cas du joueur deja installe. Son profil n'a pas de `ownedLocal`, donc
     aucune origine : on ne devine pas, et le comportement y reste celui
     d'avant — retrait sans remboursement, impute au serveur. Inventer une
     origine serait le meme defaut dans l'autre sens. */
  const { shop, cosmetics, currency, save } = boutique();
  const piece = payante(shop);
  cosmetics.grant(piece.id);
  delete save.get().ownedLocal;

  ok(cosmetics.achatLocal(piece.id) === false,
     "sans champ d'origine, rien n'est declare local");
  const avant = currency.balance;
  const r = shop.retirer(piece.id);
  ok(r.ok && r.rembourse === 0 && currency.balance === avant,
     "et aucun coin n'est frappe : solde " + currency.balance);
}

/* ====================================================================== */
console.log("\n=== Le portefeuille local ne s'affiche pas a la place du serveur ===");
{
  /* Le remboursement est le PREMIER credit local a session vivante : la
     reconciliation ne tourne qu'en ligne. L'auditeur de solde poussait
     jusque-la sans condition, et aurait donc envoye le solde hors ligne a la
     pastille — vingt-huit coins a la place de quinze mille, le defaut
     qu'`annoncerSolde` existe pour fermer. */
  const main = codeSeul(fs.readFileSync(path.join(ROOT, "main.js"), "utf8"));
  const i = main.indexOf("currency.onChange(");
  ok(i !== -1, "l'auditeur de solde local existe");

  const corps = main.slice(i, i + 1400);
  const garde = corps.indexOf("if (liveSession) return;");
  const envoi = corps.indexOf("webContents.send(");
  ok(garde !== -1 && envoi !== -1 && garde < envoi,
     garde !== -1 && envoi !== -1 && garde < envoi
       ? "il se tait quand une session serveur fait foi, AVANT d'envoyer"
       : "l'auditeur envoie le solde local sans verifier la session"
         + " (garde a " + garde + ", envoi a " + envoi + ")");

  /* Et la declaration doit preceder ses lecteurs : une `let` lue par une
     fermeture enregistree plus haut ne tient qu'a l'ordre des appels. */
  const decl = main.indexOf("let liveSession");
  ok(decl !== -1 && decl < i,
     decl !== -1 && decl < i
       ? "et `liveSession` est declaree avant la fermeture qui la lit"
       : "`liveSession` est declaree APRES l'auditeur qui la lit (zone morte)");
}

/* ====================================================================== */
console.log("\n=== Les deux causes voyagent separement jusqu'au joueur ===");
{
  const main = codeSeul(fs.readFileSync(path.join(ROOT, "main.js"), "utf8"));
  const i = main.indexOf("async function reconcileServerCosmetics");
  ok(i !== -1, "reconcileServerCosmetics existe");
  const fn = main.slice(i, i + 3000);

  ok(/shop\.retirer\(/.test(fn),
     "la reconciliation passe par le retrait qui connait l'origine");
  ok(/\.local/.test(fn),
     "elle lit l'origine du retrait");
  ok(/horsLigne/.test(fn),
     "et tient les achats hors ligne a part des retraits d'administration");

  /* Un mecanisme juste dont personne ne lit le resultat ne corrige aucun
     message : c'est le defaut de la Feature que rien n'enregistre, et celui
     des 185 lignes mortes. On verifie donc les deux bouts. */
  const brut = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8");
  const app = codeSeul(brut);
  const j = app.indexOf("onCosmetiquesResync");
  ok(j !== -1, "l'interface s'abonne a la resynchronisation");
  const bloc = app.slice(j, j + 2500);
  ok(/\bhorsLigne\b/.test(bloc),
     "elle lit la liste des achats hors ligne");
  ok(/rembourse/.test(bloc),
     "et le montant rendu, sans quoi le joueur compte la perte deux fois");

  /* Le texte est une CHAINE : codeSeul() les vide, donc cette lecture-ci se
     fait sur le source brut. Regle inscrite en tete de helpers/code-seul.js. */
  const brutBloc = brut.slice(brut.indexOf("onCosmetiquesResync"));
  const avant = brutBloc.slice(0, 3000);
  const parAdmin = (avant.match(/par l'administration/g) || []).length;
  ok(parAdmin === 1,
     parAdmin === 1
       ? "« par l'administration » n'est dit qu'une fois, pour le seul cas ou c'est vrai"
       : "« par l'administration » apparait " + parAdmin
         + " fois : la cause est affirmee pour plus d'un cas");
}

for (const d of tempos) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* dossier temporaire : son menage n'est pas le sujet du test */ } }

console.log(fails === 0 ? "\nachats-hors-ligne : tout est vert."
                        : "\n" + fails + " echec(s)");
process.exit(fails ? 1 : 0);
