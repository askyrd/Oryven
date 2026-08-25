"use strict";
const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");

/* Le relais (tools/license-worker/worker.js) tourne sur Cloudflare, jamais
   ici. On teste donc le code reel du worker (import direct, pas une copie)
   contre un faux Base44 en memoire qui repond au meme format que la vraie
   REST API : /entities/{Entity} pour lister/creer, /entities/{Entity}/{id}
   pour lire/mettre a jour/supprimer un enregistrement precis. */

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

function makeFakeBase44() {
  const friendships = new Map();
  const journal = [];
  let nextId = 1;

  function jsonRes(status, body) {
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  }

  async function fakeFetch(url, opts = {}) {
    const u = new URL(url);
    const method = (opts && opts.method) || "GET";
    const m = u.pathname.match(/\/entities\/(\w+)(?:\/([\w-]+))?$/);
    if (!m) return jsonRes(404, { error: "route_inconnue: " + u.pathname });
    const [, entity, id] = m;

    if (entity === "JournalConnexion" && method === "GET") {
      const q = u.searchParams.get("q") ? JSON.parse(u.searchParams.get("q")) : {};
      return jsonRes(200, journal.filter((r) => Object.keys(q).every((k) => r[k] === q[k])));
    }

    if (entity !== "Friendship") return jsonRes(404, { error: "entite_inconnue: " + entity });

    if (method === "GET" && id) {
      const rec = friendships.get(id);
      return rec ? jsonRes(200, rec) : jsonRes(404, { error: "introuvable" });
    }
    if (method === "GET") {
      const q = u.searchParams.get("q") ? JSON.parse(u.searchParams.get("q")) : {};
      return jsonRes(200, [...friendships.values()].filter((r) => Object.keys(q).every((k) => r[k] === q[k])));
    }
    if (method === "POST") {
      const body = JSON.parse(opts.body);
      const rec = Object.assign({ id: String(nextId++) }, body);
      friendships.set(rec.id, rec);
      return jsonRes(200, rec);
    }
    if (method === "PUT" && id) {
      const rec = friendships.get(id);
      if (!rec) return jsonRes(404, { error: "introuvable" });
      Object.assign(rec, JSON.parse(opts.body));
      return jsonRes(200, rec);
    }
    if (method === "DELETE" && id) {
      friendships.delete(id);
      return jsonRes(200, {});
    }
    return jsonRes(404, { error: "non_gere: " + method });
  }

  return { fakeFetch, friendships, journal };
}

function req(pathname, body) {
  return { url: "https://relay.test" + pathname, method: "POST", json: async () => body };
}

(async () => {
  const realFetch = global.fetch;
  const fake = makeFakeBase44();
  global.fetch = fake.fakeFetch;

  const worker = (await import(pathToFileURL(path.join(ROOT, "tools/license-worker/worker.js")).href)).default;
  const env = { BASE44_API_KEY: "test" };
  const ctx = { waitUntil: (p) => p };

  const ALICE = "11111111-1111-4111-8111-111111111111";
  const BOB   = "22222222-2222-4222-8222-222222222222";
  const CARL  = "33333333-3333-4333-8333-333333333333";

  fake.journal.push({ pseudo: "Bob", minecraft_uuid: BOB, horodatage: "2026-08-24T10:00:00Z" });
  fake.journal.push({ pseudo: "Carl", minecraft_uuid: CARL, horodatage: "2026-08-24T09:00:00Z" });

  console.log("\n=== Demande d'ami ===");
  {
    const r = await worker.fetch(req("/friends/request", { uuid: ALICE, pseudo: "Alice", target_pseudo: "Bob" }), env, ctx);
    const d = await r.json();
    ok(d.ok === true, "demande creee");
    ok(d.friendship.status === "pending", "statut en attente : " + d.friendship.status);
    ok(d.friendship.requester_id === ALICE && d.friendship.addressee_id === BOB, "sens correct de la demande");
  }

  console.log("\n=== Rejets attendus ===");
  {
    let r = await worker.fetch(req("/friends/request", { uuid: ALICE, pseudo: "Alice", target_pseudo: "Bob" }), env, ctx);
    let d = await r.json();
    ok(d.ok === false && d.error === "demande_en_attente", "doublon refuse : " + d.error);

    r = await worker.fetch(req("/friends/request", { uuid: ALICE, pseudo: "Alice", target_pseudo: "Alice" }), env, ctx);
    d = await r.json();
    ok(d.ok === false && d.error === "soi_meme", "s'ajouter soi-meme refuse : " + d.error);

    r = await worker.fetch(req("/friends/request", { uuid: ALICE, pseudo: "Alice", target_pseudo: "Inconnu" }), env, ctx);
    d = await r.json();
    ok(d.ok === false && d.error === "joueur_introuvable", "joueur jamais vu refuse : " + d.error);

    r = await worker.fetch(req("/friends/request", { uuid: "pas-un-uuid", pseudo: "Alice", target_pseudo: "Bob" }), env, ctx);
    d = await r.json();
    ok(r.status === 400 && d.error === "invalid_uuid", "UUID malforme refuse : " + d.error);
  }

  let pendingId;
  console.log("\n=== Liste, cote demandeur et cote destinataire ===");
  {
    let r = await worker.fetch(req("/friends/list", { uuid: ALICE }), env, ctx);
    let d = await r.json();
    ok(d.outgoing.length === 1, "Alice voit sa demande en sortant");
    ok(d.outgoing[0].other_pseudo === "Bob", "pseudo de l'autre cote, vu par Alice : " + d.outgoing[0].other_pseudo);
    pendingId = d.outgoing[0].id;

    r = await worker.fetch(req("/friends/list", { uuid: BOB }), env, ctx);
    d = await r.json();
    ok(d.incoming.length === 1, "Bob voit la demande en entrant");
    ok(d.incoming[0].other_pseudo === "Alice", "pseudo de l'autre cote, vu par Bob : " + d.incoming[0].other_pseudo);
  }

  console.log("\n=== Seul le destinataire peut repondre ===");
  {
    const r = await worker.fetch(req("/friends/respond", { uuid: CARL, friendship_id: pendingId, action: "accept" }), env, ctx);
    const d = await r.json();
    ok(d.ok === false && d.error === "non_autorise", "un tiers ne peut pas repondre a la place du destinataire");
  }

  console.log("\n=== Acceptation ===");
  {
    const r = await worker.fetch(req("/friends/respond", { uuid: BOB, friendship_id: pendingId, action: "accept" }), env, ctx);
    const d = await r.json();
    ok(d.ok === true && d.status === "accepted", "accepte : " + d.status);

    const l = await (await worker.fetch(req("/friends/list", { uuid: ALICE }), env, ctx)).json();
    ok(l.friends.length === 1 && l.friends[0].other_pseudo === "Bob", "Alice et Bob sont desormais amis");
    ok(l.outgoing.length === 0, "plus de demande en attente cote Alice");
  }

  console.log("\n=== Suppression ===");
  {
    let r = await worker.fetch(req("/friends/remove", { uuid: CARL, friendship_id: pendingId }), env, ctx);
    let d = await r.json();
    ok(d.ok === false && d.error === "non_autorise", "un tiers ne peut pas retirer une amitie qui ne le concerne pas");

    r = await worker.fetch(req("/friends/remove", { uuid: ALICE, friendship_id: pendingId }), env, ctx);
    d = await r.json();
    ok(d.ok === true, "Alice peut retirer son propre ami");

    const l = await (await worker.fetch(req("/friends/list", { uuid: ALICE }), env, ctx)).json();
    ok(l.friends.length === 0, "la liste d'amis d'Alice est de nouveau vide");
  }

  console.log("\n=== Refus d'une demande ===");
  {
    await worker.fetch(req("/friends/request", { uuid: CARL, pseudo: "Carl", target_pseudo: "Bob" }), env, ctx);
    const l1 = await (await worker.fetch(req("/friends/list", { uuid: BOB }), env, ctx)).json();
    ok(l1.incoming.length === 1, "Bob a bien recu la demande de Carl");

    const declineRes = await worker.fetch(req("/friends/respond", { uuid: BOB, friendship_id: l1.incoming[0].id, action: "decline" }), env, ctx);
    const d = await declineRes.json();
    ok(d.ok === true && d.removed === true, "refus = suppression de la demande");

    const l2 = await (await worker.fetch(req("/friends/list", { uuid: BOB }), env, ctx)).json();
    ok(l2.incoming.length === 0, "plus rien en attente apres refus");
  }

  console.log("\n=== Id d'amitie trafique refuse avant tout appel a Base44 ===");
  {
    let r = await worker.fetch(req("/friends/respond", { uuid: BOB, friendship_id: "../ApiKey", action: "accept" }), env, ctx);
    let d = await r.json();
    ok(r.status === 400 && d.error === "requete_invalide", "traversee refusee sur /friends/respond : " + d.error);

    r = await worker.fetch(req("/friends/remove", { uuid: BOB, friendship_id: "../../ApiKey/1" }), env, ctx);
    d = await r.json();
    ok(r.status === 400 && d.error === "requete_invalide", "traversee refusee sur /friends/remove : " + d.error);
  }

  console.log("\n=== FriendsManager (client) contre un faux relais HTTP reel ===");
  {
    const http = require("http");
    const { createFriendsClient } = require(ROOT + "/core/FriendsManager");

    const server = http.createServer((request, response) => {
      let body = "";
      request.on("data", (c) => (body += c));
      request.on("end", () => {
        response.writeHead(200, { "content-type": "application/json" });
        if (request.url === "/friends/list") {
          response.end(JSON.stringify({ ok: true, friends: [], incoming: [], outgoing: [] }));
        } else if (request.url === "/friends/request") {
          response.end(JSON.stringify({ ok: false, error: "joueur_introuvable" }));
        } else {
          response.end(JSON.stringify({ ok: false, error: "route_inconnue" }));
        }
      });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;

    const postJson = (url, obj) => new Promise((resolve, reject) => {
      const data = JSON.stringify(obj);
      const r = http.request(url, { method: "POST", headers: { "content-type": "application/json" } }, (res) => {
        let out = "";
        res.on("data", (c) => (out += c));
        res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(out) }));
      });
      r.on("error", reject);
      r.write(data);
      r.end();
    });

    const client = createFriendsClient(postJson, "http://127.0.0.1:" + port);
    const listRes = await client.list(ALICE);
    ok(listRes.ok === true, "FriendsManager.list() atteint le relais et parse la reponse");

    const reqRes = await client.request(ALICE, "Alice", "Personne");
    ok(reqRes.ok === false && reqRes.error === "joueur_introuvable", "FriendsManager propage bien l'erreur du relais");

    server.close();
  }

  global.fetch = realFetch;

  console.log("\n--- Erreurs ---");
  console.log(fails === 0 ? "  aucune" : "  " + fails);
  if (fails > 0) process.exit(1);
})();
