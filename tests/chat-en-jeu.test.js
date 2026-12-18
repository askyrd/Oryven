"use strict";

/* Chat et notifications destines au jeu : routes de l'API locale et file de notifications. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { createApi } = require("../api/server");
const { Notifications } = require("../core/Notifications");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const quiet = { info() {}, warn() {}, error() {} };
const TOKEN = "jeton-local-de-test-0123456789abcdef";
const U = "11111111-1111-4111-8111-111111111111";

(async () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-chat-"));
  try {
    const notifs = new Notifications(dossier);
    const appels = [];
    const { server } = createApi({
      logger: quiet, token: TOKEN,
      onSocial: async (op, d) => { appels.push([op, d]); return { ok: true, op }; },
      onNotifs: (apres) => notifs.depuis(apres),
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const base = "http://127.0.0.1:" + server.address().port;
    const H = { "content-type": "application/json", "x-evergreen-local": TOKEN };
    const social = (corps, h = H) => fetch(base + "/v1/social", { method: "POST", headers: h, body: JSON.stringify(corps) });
    const lire = (apres, h = H) => fetch(base + "/v1/notifs?apres=" + encodeURIComponent(apres || ""), { headers: h });

    console.log("\n=== /v1/social ===");
    ok((await social({ op: "send", to_uuid: U, text: "salut" }, { "content-type": "application/json" })).status === 401, "sans jeton : 401");
    ok((await social({ op: "send" }, { ...H, "x-evergreen-local": "faux" })).status === 401, "mauvais jeton : 401");
    let r = await social({ op: "send", to_uuid: U, text: "salut" });
    ok(r.status === 200 && (await r.json()).ok === true, "envoi accepte");
    ok(appels[0][0] === "send" && appels[0][1].text === "salut" && !("op" in appels[0][1]), "le launcher recoit l'operation et les donnees, sans le champ op");
    for (const op of ["thread", "unread"]) ok((await social({ op, with_uuid: U })).status === 200, op + " accepte");
    for (const op of ["create", "invite", "manage", "leave", "groups", "respond", "", undefined, 3, "__proto__"]) {
      ok((await social({ op })).status === 400, "operation refusee : " + String(op));
    }
    ok((await social({ op: "send", text: "x".repeat(6000) })).status === 413, "corps de 6 Ko refuse (413)");
    r = await fetch(base + "/v1/social", { method: "POST", headers: H, body: "pas du json" });
    ok(r.status === 400, "corps illisible : 400");
    ok((await fetch(base + "/v1/social", { headers: H })).status !== 200, "GET refuse");

    console.log("\n=== Notifications : le repere ===");
    notifs.ajouter("message", "Message de Alice", "salut");
    notifs.ajouter("ami", "Demande d'ami", "Bob veut t'ajouter.");
    let d = await (await lire("")).json();
    ok(d.ok && d.notifs.length === 0 && d.dernier, "sans repere : rien d'ancien, mais le repere courant");
    const repere = d.dernier;
    notifs.ajouter("message", "Message de Carl", "yo");
    notifs.ajouter("coins", "50 Ory Coins recus", "", "good");
    d = await (await lire(repere)).json();
    ok(d.notifs.length === 2 && d.notifs[0].titre === "Message de Carl" && d.notifs[1].ton === "good", "depuis le repere : les deux nouvelles, dans l'ordre");
    ok(d.dernier === d.notifs[1].id, "le nouveau repere est la derniere notification rendue");
    ok(Object.keys(d.notifs[0]).sort().join() === "id,note,titre,ton,type", "seuls les champs affichables partent (ni date ni etat de lecture)");
    d = await (await lire(d.dernier)).json();
    ok(d.notifs.length === 0, "rien de neuf : liste vide");
    d = await (await lire("inconnu12")).json();
    ok(d.notifs.length === 0, "repere inconnu : rien rejoue");
    ok((await lire("a b")).status === 400 && (await lire("x".repeat(60))).status === 400 && (await lire("../etc")).status === 400, "repere mal forme refuse");
    ok((await lire("", { "content-type": "application/json" })).status === 401, "notifs sans jeton : 401");

    console.log("\n=== Plafond par reponse ===");
    const ancre = (await (await lire("")).json()).dernier;
    for (let i = 0; i < 30; i++) notifs.ajouter("systeme", "Annonce " + i, "n" + i);
    d = await (await lire(ancre)).json();
    ok(d.notifs.length === 20 && d.notifs[0].titre === "Annonce 0", "20 au plus par reponse, en partant du repere");
    d = await (await lire(d.dernier)).json();
    ok(d.notifs.length === 10 && d.notifs[9].titre === "Annonce 29", "l'appel suivant rend le reste : rien de perdu");

    console.log("\n=== Sans rappel branche ===");
    const sans = createApi({ logger: quiet, token: TOKEN });
    await new Promise((r2) => sans.server.listen(0, "127.0.0.1", r2));
    const b2 = "http://127.0.0.1:" + sans.server.address().port;
    ok((await fetch(b2 + "/v1/social", { method: "POST", headers: H, body: JSON.stringify({ op: "unread" }) })).status === 501, "/v1/social : 501 sans launcher");
    ok((await fetch(b2 + "/v1/notifs", { headers: H })).status === 501, "/v1/notifs : 501 sans launcher");
    await new Promise((r2) => sans.server.close(r2));
    await new Promise((r2) => server.close(r2));
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true });
  }
  console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
