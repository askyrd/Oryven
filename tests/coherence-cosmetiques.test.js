"use strict";

/* Coherence du coffre : le serveur fait foi, dans les DEUX sens.
 *
 * La reconciliation n'ajoutait que. Une piece retiree par un administrateur
 * disparaissait de la base mais restait possedee par le launcher pour
 * toujours — affichee comme acquise, et equipable. C'est l'incoherence type :
 * la base dit une chose, le launcher en affiche une autre, et rien ne les
 * rapproche jamais.
 *
 * Retirer est irreversible la ou ajouter ne l'etait pas, donc ce fichier
 * verifie autant les garde-fous que la fonction : une reponse en echec ou
 * malformee ne doit RIEN retirer. Vider le coffre d'un joueur parce que le
 * reseau a hoquete serait un remede pire que le mal. */

const os = require("os");
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { SaveManager } = require(ROOT + "/core/SaveManager");
const { CosmeticManager } = require(ROOT + "/core/ShopManager");
const { codeSeul } = require("./helpers/code-seul");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const quiet = { info() {}, warn() {}, error() {} };

function coffreNeuf() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "coherence-"));
  const save = new SaveManager(dir, quiet);
  save.load();
  return new CosmeticManager(save, quiet);
}

/* La boucle de main.js pour les pieces d'origine SERVEUR, sur le vrai
   CosmeticManager. main.js exige Electron : on ne peut pas l'importer ici,
   mais la LOGIQUE de reconciliation est ce qui compte.

   Ce qu'elle ne reproduit pas, et il faut le dire : main.js passe desormais
   par `shop.retirer`, qui lit l'origine de la piece et rembourse le
   portefeuille local quand le launcher seul l'avait accordee. Toutes les
   pieces de ce fichier-ci sont octroyees par `grant(id)` — origine serveur —
   et pour celles-la les deux chemins font exactement la meme chose.

   L'autre moitie — achat hors ligne, origine notee, remboursement, et le
   message qui n'accuse plus l'administration a tort — est eprouvee dans
   tests/achats-hors-ligne.test.js, avec la boucle complete. Deux repliques
   d'une meme boucle finiraient par diverger ; celle-ci dit donc ce qu'elle
   couvre, et ou se trouve le reste. */
function reconcilier(cosmetics, res) {
  if (!res.ok || !Array.isArray(res.owned)) {
    return { ok: false, error: res.error || "reponse inattendue" };
  }
  const duServeur = new Set(res.owned);
  const ajoutees = [];
  const retirees = [];
  for (const id of duServeur) {
    if (!cosmetics.owns(id) && cosmetics.grant(id).ok) ajoutees.push(id);
  }
  for (const id of cosmetics.ownedIds()) {
    if (!duServeur.has(id) && cosmetics.revoke(id).ok) retirees.push(id);
  }
  return { ok: true, ajoutees, retirees };
}

console.log("\n=== Une piece retiree par l'administration disparait du coffre ===");
{
  const c = coffreNeuf();
  const [a, b] = c.items.slice(0, 2).map((i) => i.id);
  c.grant(a); c.grant(b);
  ok(c.ownedIds().length === 2, "deux pieces au depart");

  // Le serveur n'en connait plus qu'une : l'autre a ete retiree en admin.
  const r = reconcilier(c, { ok: true, owned: [a] });

  ok(r.ok && r.retirees.length === 1 && r.retirees[0] === b,
    "la piece absente du serveur est retiree (vu : " + JSON.stringify(r.retirees) + ")");
  ok(!c.owns(b), "le launcher ne la considere plus comme possedee");
  ok(c.owns(a), "celle que le serveur confirme est conservee");
}

console.log("\n=== Une piece retiree est aussi DESEQUIPEE ===");
{
  const c = coffreNeuf();
  const id = c.items[0].id;
  c.grant(id); c.equip(id);
  ok(Object.keys(c.equippedAll()).length === 1, "la piece est equipee au depart");

  reconcilier(c, { ok: true, owned: [] });

  ok(!c.owns(id), "elle n'est plus possedee");
  ok(Object.keys(c.equippedAll()).length === 0,
    "et plus equipee — sinon le joueur porterait ce qu'il ne possede plus");
}

console.log("\n=== Une piece ajoutee par l'administration arrive ===");
{
  const c = coffreNeuf();
  const id = c.items[0].id;
  const r = reconcilier(c, { ok: true, owned: [id] });
  ok(r.ajoutees.length === 1 && c.owns(id),
    "un octroi fait cote administration atteint le launcher");
}

console.log("\n=== GARDE-FOU : une panne ne retire RIEN ===");
{
  const c = coffreNeuf();
  const [a, b] = c.items.slice(0, 2).map((i) => i.id);
  c.grant(a); c.grant(b);

  const r = reconcilier(c, { ok: false, error: "relais injoignable" });

  ok(r.ok === false, "la reconciliation se declare en echec");
  ok(c.ownedIds().length === 2,
    "le coffre est INTACT : une reponse en echec ne prouve rien sur ce qu'on possede");
}

console.log("\n=== GARDE-FOU : une reponse malformee n'est pas une liste vide ===");
{
  for (const mauvaise of [
    { ok: true, owned: null },
    { ok: true, owned: "capes.emerald" },
    { ok: true },
    { ok: true, owned: { 0: "x" } },
  ]) {
    const c = coffreNeuf();
    c.grant(c.items[0].id);
    const r = reconcilier(c, mauvaise);
    ok(r.ok === false && c.ownedIds().length === 1,
      "owned=" + JSON.stringify(mauvaise.owned) + " -> rien n'est retire");
  }
}

console.log("\n=== Un serveur qui confirme tout ne change rien ===");
{
  const c = coffreNeuf();
  const ids = c.items.slice(0, 3).map((i) => i.id);
  ids.forEach((i) => c.grant(i));
  const r = reconcilier(c, { ok: true, owned: ids });
  ok(r.ajoutees.length === 0 && r.retirees.length === 0,
    "aucun mouvement quand les deux cotes sont d'accord");
}

console.log("\n=== main.js applique bien ces regles ===");
{
  const brut = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
  const main = codeSeul(brut);
  const i = main.indexOf("async function reconcileServerCosmetics");
  ok(i !== -1, "reconcileServerCosmetics existe");
  const fn = main.slice(i, i + 2200);

  /* La PROPRIETE, pas l'appel. Cette ligne epelait `cosmetics.revoke(` et
     est tombee le jour ou le retrait a pris un detour legitime — par
     `shop.retirer`, qui lit l'origine de la piece. Un garde qui epelle
     interdit de reecrire ce qu'il garde ; ce qui doit tenir, c'est que la
     fonction parcoure le coffre LOCAL et sache en retirer. */
  ok(/cosmetics\.ownedIds\(\)/.test(fn) && /\.retirer\(|\.revoke\(/.test(fn),
    "la reconciliation parcourt le coffre local et SAIT en retirer, "
    + "pas seulement ajouter");
  ok(/Array\.isArray\(res\.owned\)/.test(fn),
    "elle refuse une reponse dont `owned` n'est pas un tableau");
  ok(/!res\.ok/.test(fn),
    "elle refuse une reponse en echec");
  /* Le nom du canal est une CHAINE : codeSeul() les vide, donc cette
     assertion-ci se lit sur la source brute. C'est la regle inscrite en tete
     de tests/helpers/code-seul.js — et l'erreur a ete refaite en ecrivant ce
     fichier, ce qui montre surtout que la regle merite d'etre relue. */
  ok(/cosmetiques-resync/.test(brut),
    "elle previent l'interface de ce qui a change");

  /* Le verrou definitif empechait toute modification faite pendant que le
     launcher tourne d'arriver un jour. */
  ok(!/if \(cosmeticsReconciledForUuid === uuid\) return;/.test(fn),
    "le verrou definitif par session a disparu");
  ok(/COOLDOWN|cooldown/.test(fn),
    "il est remplace par une temporisation, pas par rien");
}

console.log("\n=== Le pont et l'interface ecoutent la resynchronisation ===");
{
  const preload = codeSeul(fs.readFileSync(path.join(ROOT, "preload.js"), "utf8"));
  const app = codeSeul(fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8"));
  ok(/onCosmetiquesResync/.test(preload), "le pont expose le canal");
  ok(/onCosmetiquesResync/.test(app), "l'interface s'y abonne");
}

console.log(fails ? "\n" + fails + " echec(s)" : "\nTout est vert");
process.exit(fails ? 1 : 0);
