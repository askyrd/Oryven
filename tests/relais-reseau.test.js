"use strict";

/* Resilience du client du relais : reessai si rien n'est parti, jamais apres envoi, et alerte unique. */

const { appel, surRelaisIndisponible } = require("../core/Relais");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const err = (code) => Object.assign(new Error("x"), { cause: { code } });

(async () => {
  console.log("\n=== Reseau du relais ===");
  let n = 0;
  const flaky = async () => { n++; if (n < 3) throw err("ECONNREFUSED"); return { status: 200, body: { ok: true, v: 1 } }; };
  const r1 = await appel(flaky)("/x", {});
  ok(r1.ok === true && n === 3, "coupure franche : deux reessais, puis la reponse (" + n + " appels)");

  n = 0;
  const lent = async () => { n++; throw err("ETIMEDOUT"); };
  let alertes = 0;
  surRelaisIndisponible(() => { alertes++; });
  const r2 = await appel(lent)("/x", {});
  ok(r2.ok === false && /service_indisponible/.test(r2.error) && n === 1, "delai depasse apres envoi : AUCUN reessai (pas de double debit)");
  ok(alertes === 1, "l'alerte « Connexion impossible » part");
  await appel(lent)("/x", {});
  ok(alertes === 1, "…une seule fois en cinq minutes");

  const mauvais = async () => ({ status: 200, body: null });
  const r3 = await appel(mauvais)("/x", {});
  ok(r3.ok === false && r3.error === "service_indisponible", "reponse invalide : un echec propre, pas une exception");
  const exp = async () => ({ status: 401, body: {} });
  ok((await appel(exp)("/x", {})).error === "session_expiree", "401 : session expiree, inchange");
  console.log(fails ? "\n" + fails + " echec(s)" : "\nTout est vert");
  process.exit(fails ? 1 : 0);
})();
