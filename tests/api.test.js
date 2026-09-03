const path = require("path");
const ROOT = path.resolve(__dirname, "..");
/* Tests de l'API de presence, contre un vrai serveur HTTP sur port ephemere. */
const { createApi, PresenceStore, RateLimiter } = require(ROOT + "/api/server");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const quiet = { info(){}, warn(){}, error(){} };

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const U3 = "33333333-3333-4333-8333-333333333333";

(async () => {
  const { server, store } = createApi({ logger: quiet });
  await new Promise((r) => server.listen(0, r));
  const base = "http://127.0.0.1:" + server.address().port;

  const post = (p, b) => fetch(base + p, { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
  const get = (p) => fetch(base + p);
  const del = (p) => fetch(base + p, { method: "DELETE" });

  console.log("\n=== Annonce de presence ===");
  let r = await post("/v1/presence", { uuid: U1, name: "OscarSonata", version: "1.21.1", server: "mc.exemple.net" });
  ok(r.status === 200, "annonce acceptee");
  ok(store.size === 1, "session enregistree");

  r = await post("/v1/presence", { uuid: "pas-un-uuid", name: "Bob", server: "x" });
  ok(r.status === 400, "uuid invalide refuse");

  r = await post("/v1/presence", { uuid: U2, name: "a", server: "x" });
  ok(r.status === 400, "pseudo trop court refuse");

  r = await post("/v1/presence", { uuid: U2, name: "Joueur<script>", server: "x" });
  ok(r.status === 400, "pseudo avec caracteres interdits refuse");
  ok(store.size === 1, "aucune session parasite : " + store.size);

  console.log("\n=== Interrogation par serveur ===");
  await post("/v1/presence", { uuid: U2, name: "Amie", version: "1.21.1", server: "MC.EXEMPLE.NET:25565" });
  let d = await (await get("/v1/server?address=mc.exemple.net")).json();
  ok(d.count === 2, "casse et port normalises : " + d.count + " joueurs");
  ok(d.users.includes(U1) && d.users.includes(U2), "les deux uuid presents");

  await post("/v1/presence", { uuid: U3, name: "Autre", version: "1.21.1", server: "autre.serveur.fr" });
  d = await (await get("/v1/server?address=mc.exemple.net")).json();
  ok(d.count === 2, "un joueur d'un autre serveur n'apparait pas");

  console.log("\n=== Changement de serveur ===");
  await post("/v1/presence", { uuid: U1, name: "OscarSonata", version: "1.21.1", server: "autre.serveur.fr" });
  d = await (await get("/v1/server?address=mc.exemple.net")).json();
  ok(d.count === 1, "retire de l'ancien serveur : " + d.count);
  d = await (await get("/v1/server?address=autre.serveur.fr")).json();
  ok(d.count === 2, "present sur le nouveau : " + d.count);

  console.log("\n=== Verification groupee ===");
  d = await (await post("/v1/check", { uuids: [U1, U2, "44444444-4444-4444-4444-444444444444", "bidon"] })).json();
  ok(d.count === 2, "seuls les utilisateurs connus sont renvoyes : " + d.count);
  ok(!d.users.includes("bidon"), "entree malformee ecartee");

  console.log("\n=== Depart ===");
  r = await del("/v1/presence?uuid=" + U1);
  ok((await r.json()).removed === true, "depart enregistre");
  d = await (await get("/v1/server?address=autre.serveur.fr")).json();
  ok(d.count === 1, "disparu de la liste : " + d.count);

  console.log("\n=== Expiration sans signal ===");
  const s = new PresenceStore();
  s.announce({ uuid: U1, name: "X", version: "1", server: "s" });
  s.sessions.get(U1).seen = Date.now() - 200000;
  ok(s.onServer("s").length === 0, "session muette exclue des reponses");
  ok(s.sweep() === 1, "purge la retire");
  ok(s.size === 0, "memoire liberee");

  console.log("\n=== Robustesse ===");
  r = await fetch(base + "/v1/presence", { method: "POST",
    headers: { "content-type": "application/json" }, body: "{{{ pas du json" });
  ok(r.status === 400, "corps illisible refuse");

  r = await fetch(base + "/v1/presence", { method: "POST",
    headers: { "content-type": "application/json" }, body: "x".repeat(9000) });
  ok(r.status === 400 || r.status === 413, "corps demesure refuse : " + r.status);

  r = await get("/v1/inconnu");
  ok(r.status === 404, "route inconnue");

  r = await get("/v1/server");
  ok(r.status === 400, "parametre manquant refuse");

  console.log("\n=== Limitation de rythme ===");
  const api2 = createApi({ logger: quiet, rateMax: 5 });
  await new Promise((res) => api2.server.listen(0, res));
  const b2 = "http://127.0.0.1:" + api2.server.address().port;
  let limited = false;
  for (let i = 0; i < 9; i++) {
    if ((await fetch(b2 + "/v1/health")).status === 429) { limited = true; break; }
  }
  ok(limited, "au-dela du quota, 429");
  api2.server.close();

  console.log("\n=== Le limiteur est borne en memoire ===");
  {
    /* La carte est indexee par une valeur que l'appelant controle. Sans
       borne, une source distribuee la fait croitre indefiniment entre deux
       purges — la purge tourne toutes les trente secondes, largement assez
       pour saturer la memoire d'un petit serveur. */
    const rl = new RateLimiter(100, 60000, 1000);
    for (let i = 0; i < 5000; i++) rl.allow("10.0." + ((i >> 8) & 255) + "." + (i & 255));

    ok(rl.hits.size <= 1000, "plafond respecte : " + rl.hits.size + " entrees pour 5000 IP");

    // Une adresse deja suivie doit continuer a etre servie meme au plafond.
    const known = [...rl.hits.keys()][0];
    ok(rl.allow(known), "une adresse deja connue reste acceptee au plafond");

    // Et la purge libere bien.
    for (const [ip, list] of rl.hits) rl.hits.set(ip, list.map((t) => t - 120000));
    rl.sweep();
    ok(rl.hits.size === 0, "purge : memoire liberee");
  }

  console.log("\n=== Sante ===");
  d = await (await get("/v1/health")).json();
  ok(d.ok === true && typeof d.sessions === "number", "etat renvoye");
  ok(d.persistence.includes("memoire"), "absence de base confirmee : " + d.persistence);

  /* ================================================================== */
  console.log("\n=== ApiManager du launcher, contre la vraie API ===");
  {
    const { ApiManager } = require(ROOT + "/core/ApiManager");

    const mgr = new ApiManager(() => base, quiet);
    ok(mgr.start({ uuid: U3, name: "Lanceur", version: "1.21.1", server: "test.fr" }),
       "session ouverte");
    await new Promise((r) => setTimeout(r, 300));

    let d2 = await (await get("/v1/server?address=test.fr")).json();
    ok(d2.count === 1, "le launcher apparait cote API : " + d2.count);
    ok(mgr.stats.sent === 1 && mgr.stats.failed === 0,
       "une annonce envoyee, aucun echec");

    mgr.setServer("autre.fr");
    await new Promise((r) => setTimeout(r, 300));
    d2 = await (await get("/v1/server?address=autre.fr")).json();
    ok(d2.count === 1, "changement de serveur pris en compte");

    mgr.stop();
    await new Promise((r) => setTimeout(r, 300));
    d2 = await (await get("/v1/server?address=autre.fr")).json();
    ok(d2.count === 0, "depart explicite : disparait sans attendre le TTL");

    // Adresse vide = fonction desactivee
    const off = new ApiManager(() => "", quiet);
    ok(off.start({ uuid: U1, name: "X" }) === false, "adresse vide : rien n'est fait");

    // API injoignable : aucune exception, aucun blocage
    const dead = new ApiManager(() => "http://127.0.0.1:1", quiet);
    ok(dead.start({ uuid: U1, name: "X", version: "1", server: "s" }), "session ouverte malgre tout");
    await new Promise((r) => setTimeout(r, 600));
    ok(dead.stats.failed >= 1, "echec compte : " + dead.stats.failed);
    ok(dead.stats.sent === 0, "aucune annonce reussie");
    dead.stop();

    // Protocole refuse
    const bad = new ApiManager(() => "file:///etc", quiet);
    bad.session = { uuid: U1, name: "X", version: "", server: "" };
    let caught = null;
    await bad._request("POST", "/v1/presence", {}).catch((e) => { caught = e.message; });
    ok(/protocole/.test(caught || ""), "protocole non http refuse : " + caught);

    ok(!mgr.active, "session fermee");
  }

  console.log("\n=== Reliaison DNS : seule la boucle locale est un hote admis ===");
  {
    /* Pourquoi ce test existe.
     *
     * L'API n'ecoute que sur 127.0.0.1 et n'authentifie personne. Le
     * raisonnement « donc seuls les programmes de la machine y accedent »
     * est faux, et c'est un classique : une page web peut faire pointer son
     * propre domaine vers 127.0.0.1 (reliaison DNS). Le navigateur la
     * considere alors de meme origine que l'API et la laisse LIRE les
     * reponses.
     *
     * Ce qui fuirait n'est pas anodin : /v1/server rend l'UUID Minecraft et
     * le pseudo des joueurs presents, remis a un site quelconque visite
     * pendant que le launcher tourne.
     *
     * L'en-tete Host est ce que la reliaison ne peut pas falsifier : il
     * porte le nom ecrit dans l'adresse, donc celui du site attaquant. */
    /* fetch() interdit de poser soi-meme l'en-tete Host — c'est un
       « forbidden header name » du standard. Une premiere version de ce
       test s'en servait quand meme : la requete partait avec le bon Host,
       le serveur repondait 200, et le test annoncait un echec du garde qui
       n'existait pas. On descend donc au client HTTP brut, seul capable de
       reproduire ce qu'envoie reellement un navigateur reliaisonne. */
    const http = require("http");
    const port = server.address().port;

    function avecHote(hote, chemin) {
      return new Promise((resolve, reject) => {
        const rq = http.request(
          { host: "127.0.0.1", port, path: chemin, method: "GET", headers: { Host: hote } },
          (rs) => {
            let corps = "";
            rs.on("data", (c) => { corps += c; });
            rs.on("end", () => resolve({ status: rs.statusCode, corps }));
          });
        rq.on("error", reject);
        rq.end();
      });
    }

    let r = await avecHote("evil.example.com", "/v1/health");
    ok(r.status === 403, "un Host etranger est refuse : " + r.status);
    ok(JSON.parse(r.corps).error === "hote non autorise", "avec un motif explicite");

    /* La route qui compte vraiment : celle qui rendrait l'UUID et le
       pseudo. */
    r = await avecHote("evil.example.com", "/v1/server?address=mc.exemple.net");
    ok(r.status === 403, "et surtout /v1/server, qui porte les UUID : " + r.status);

    /* Un nom qui CONTIENT la boucle sans en etre ne doit pas passer non
       plus : c'est l'erreur classique du controle par sous-chaine. */
    r = await avecHote("127.0.0.1.evil.example.com", "/v1/health");
    ok(r.status === 403, "un nom qui imite la boucle est refuse : " + r.status);

    /* Le refus ne doit pas emporter les appelants legitimes : le mod et le
       plugin appellent par la boucle, sous ses trois noms. */
    for (const hote of ["127.0.0.1", "localhost", "[::1]"]) {
      const bon = await avecHote(hote + ":" + port, "/v1/health");
      ok(bon.status === 200, "l'hote de boucle « " + hote + " » passe : " + bon.status);
    }
  }

  server.close();
  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
