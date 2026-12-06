"use strict";

/* Modules du dossier core/ jamais audites avant la douzieme passe.
 *
 * Neuf d'entre eux — environ 1 900 lignes — n'avaient aucune mention dans
 * AUDIT.md apres onze audits. Ce fichier couvre les trois defauts reels qui
 * y ont ete trouves, chacun reproduit avant correction.
 */

const os = require("os");
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { SaveManager } = require(ROOT + "/core/SaveManager");
const { CurrencyManager, PlaytimeManager, COINS_PER_HOUR } = require(ROOT + "/core/CurrencyManager");
const { generateCode } = require(ROOT + "/core/PromoCodeManager");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const quiet = { info() {}, warn() {}, error() {} };

const coffre = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "a12-"));
  const save = new SaveManager(dir, quiet);
  save.load();
  return { dir, save };
};

console.log("\n=== Bascule Microsoft -> hors-ligne : pas de double paiement ===");
{
  /* Le relais paie le temps de jeu dans le portefeuille SERVEUR quand le
     joueur est connecte en Microsoft. `_award()` sortait alors SANS avancer
     son repere, creant une ardoise : la moindre bascule vers le hors-ligne
     la versait d'un coup. Mesure avant correction : 100 h jouees en mode
     Microsoft puis bascule -> 500 OC verses localement sans rejouer. */
  const { save } = coffre();
  const cur = new CurrencyManager(save, quiet);
  let microsoft = true;
  const pt = new PlaytimeManager(save, cur, quiet, () => !microsoft);

  save.get().playtimeMs = 100 * 3600000;
  pt._award();

  ok(cur.balance === 0, "en mode Microsoft, rien n'est credite localement");
  ok(save.get().coinsAwarded === 100 * COINS_PER_HOUR,
    "mais le repere avance : le temps est compte comme regle (vu : "
    + save.get().coinsAwarded + ")");

  microsoft = false;
  pt._award();
  ok(cur.balance === 0,
    "apres bascule en hors-ligne SANS rejouer, rien n'est verse (vu : "
    + cur.balance + " OC)");

  /* Et le temps joue APRES la bascule, lui, doit bien etre paye. */
  save.get().playtimeMs += 2 * 3600000;
  pt._award();
  ok(cur.balance === 2 * COINS_PER_HOUR,
    "le temps joue en hors-ligne est paye normalement (vu : " + cur.balance + " OC)");
}

console.log("\n=== Un versement refuse ne perd pas les coins ===");
{
  /* `coinsAwarded` etait avance AVANT le credit. Un credit refuse marquait
     donc le temps comme paye sans l'avoir paye : les coins disparaissaient
     definitivement. */
  const { save } = coffre();
  const cur = new CurrencyManager(save, quiet);
  const pt = new PlaytimeManager(save, cur, quiet, () => true);

  let refuser = true;
  const vraiCredit = cur.credit.bind(cur);
  cur.credit = (m, r) => (refuser ? { ok: false, error: "refus simule" } : vraiCredit(m, r));

  save.get().playtimeMs = 10 * 3600000;
  pt._award();
  ok(save.get().coinsAwarded === 0,
    "credit refuse -> le repere N'avance PAS, le temps reste du (vu : "
    + save.get().coinsAwarded + ")");

  refuser = false;
  pt._award();
  ok(cur.balance === 10 * COINS_PER_HOUR,
    "au passage suivant, le temps est bien paye (vu : " + cur.balance + " OC)");
}

console.log("\n=== Un profil reparable n'est plus detruit ===");
{
  /* `validate()` a raison de signaler une piece equipee mais non possedee.
     En faire un motif de REJET mettait tout le profil en quarantaine — solde,
     temps de jeu, collection — pour une entree a retirer d'un objet. C'est le
     piege que l'auteur avait deja identifie pour le temps de jeu. */
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "a12r-"));
  const un = new SaveManager(dir, quiet);
  un.load();
  const st = un.get();
  st.coins = 12345;
  st.playtimeMs = 3600000 * 200;
  st.coinsAwarded = 1000;
  st.owned = ["capes.emerald", "capes.emerald"];        // doublon
  st.equipped = { cape: "capes.emerald", aura: "auras.fantome" };  // aura non possedee
  un.save();

  const deux = new SaveManager(dir, quiet);
  const r = deux.load();

  ok(r.ok === true && r.fresh === false, "le profil est charge, pas mis en quarantaine");
  ok(deux.get().coins === 12345, "le solde est conserve (vu : " + deux.get().coins + ")");
  ok(deux.get().playtimeMs === 3600000 * 200, "le temps de jeu est conserve");
  ok(!deux.get().equipped.aura, "la piece equipee sans etre possedee est retiree");
  ok(deux.get().equipped.cape === "capes.emerald", "celle qui est possedee reste equipee");
  ok(deux.get().owned.length === 1, "le doublon d'achat est retire");
}

console.log("\n=== repair() ramene un compteur de gains incoherent ===");
{
  const faits = SaveManager.repair({
    coins: 0, playtimeMs: 3600000, coinsAwarded: 99999,
    owned: [], equipped: {}, redeemedCodes: [],
  });
  ok(faits.some((f) => /compteur de gains/.test(f)),
    "un compteur superieur au du est signale et ramene");
}

console.log("\n=== repair() ne casse rien sur une entree hostile ===");
{
  for (const h of [undefined, null, "", 0, [], "texte", { equipped: null }, { owned: 42 }]) {
    let leve = null;
    try { SaveManager.repair(h); } catch (e) { leve = e; }
    ok(leve === null, "repair(" + JSON.stringify(h) + ") ne leve pas");
  }
}

console.log("\n=== validate() signale toujours, c'est repair() qui corrige ===");
{
  /* La detection reste utile : elle est le filet si une incoherence
     apparait que repair() ne sait pas traiter. */
  const bad = SaveManager.validate({
    coins: 0, playtimeMs: 0, coinsAwarded: 0,
    owned: [], equipped: { cape: "capes.fire" }, redeemedCodes: [],
  });
  ok(bad.some((x) => /sans posseder/.test(x)),
    "validate() signale encore l'equipement orphelin");
}

console.log("\n=== generateCode ne peut plus figer le processus ===");
{
  /* generateCode(1e9) demandait deux milliards d'octets aleatoires puis
     construisait une chaine d'un milliard de caracteres : le processus se
     figeait puis mourait de faim memoire (constate, sortie 144). */
  const t0 = Date.now();
  const enorme = generateCode(1e9);
  const ms = Date.now() - t0;

  ok(enorme.length <= 256,
    "une longueur absurde est bornee (vu : " + enorme.length + ")");
  ok(ms < 2000, "et rendue immediatement (" + ms + " ms)");

  for (const [v, attendu] of [[undefined, 250], [null, 0], [-1, 0], [0, 0],
                              [Infinity, 0], ["x", 0], [16, 16], [32, 32]]) {
    const r = generateCode(v);
    ok(r.length === attendu,
      "generateCode(" + String(v) + ") -> longueur " + r.length
      + " (attendu " + attendu + ")");
  }

  const a = generateCode(32);
  const b = generateCode(32);
  ok(a !== b, "deux tirages restent differents");
  ok(/^[A-Za-z0-9]+$/.test(a), "l'alphabet reste celui attendu");
}

console.log(fails ? "\n" + fails + " echec(s)" : "\nTout est vert");
process.exit(fails ? 1 : 0);
