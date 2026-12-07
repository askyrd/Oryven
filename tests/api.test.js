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

  console.log("\n=== Reglages depuis le jeu : la route exige le jeton local ===");
  {
    /* Pourquoi un jeton sur une API qui n'ecoute que la boucle locale.
     *
     * Tant que cette API ne portait qu'un badge decoratif, ne rien exiger
     * se defendait. Ca cesse des qu'elle accepte de MODIFIER les reglages
     * du launcher — et bientot de depenser des pieces.
     *
     * Une route d'ecriture n'est pas fermee parce qu'elle est locale : une
     * page web peut lui poster une requete simple sans jamais pouvoir en
     * lire la reponse, ce qui suffit a basculer un reglage. Le controle
     * d'hote ferme la reliaison DNS ; il ne ferme pas ce cas-la.
     *
     * Ce que le jeton protege, dit franchement : ce qui ne peut PAS lire un
     * fichier du disque. Un programme local malveillant, lui, lira
     * config.json — mais il peut de toute facon editer config.json
     * directement, sans passer par l'API. */
    const JETON = "a".repeat(64);
    const vus = [];
    const api = createApi({
      logger: quiet,
      token: JETON,
      onReglage: (id, actif) => {
        if (id === "inconnu") return { ok: false, error: "mod inconnu du launcher" };
        vus.push([id, actif]);
        return { ok: true };
      },
    });
    await new Promise((r) => api.server.listen(0, r));
    const b = "http://127.0.0.1:" + api.server.address().port;

    const poste = (corps, jeton) => fetch(b + "/v1/settings/mod", {
      method: "POST",
      headers: Object.assign({ "content-type": "application/json" },
                             jeton === null ? {} : { "x-evergreen-local": jeton }),
      body: JSON.stringify(corps),
    });

    let r = await poste({ id: "fps", enabled: false }, null);
    ok(r.status === 401, "sans jeton : refuse (" + r.status + ")");

    r = await poste({ id: "fps", enabled: false }, "b".repeat(64));
    ok(r.status === 401, "avec un mauvais jeton : refuse (" + r.status + ")");

    /* Un jeton de la bonne longueur mais faux, et un jeton tronque : la
       comparaison a duree constante commence par la longueur, et un test
       qui n'exercerait qu'un seul des deux cas laisserait passer une
       comparaison ecrite a moitie. */
    r = await poste({ id: "fps", enabled: false }, JETON.slice(0, 32));
    ok(r.status === 401, "avec un jeton tronque : refuse (" + r.status + ")");

    ok(vus.length === 0, "aucun reglage n'a ete applique par ces trois-la");

    r = await poste({ id: "fps", enabled: false }, JETON);
    ok(r.status === 200, "avec le bon jeton : accepte (" + r.status + ")");
    ok(vus.length === 1 && vus[0][0] === "fps" && vus[0][1] === false,
       "et le launcher a bien recu la demande : " + JSON.stringify(vus));

    console.log("\n=== La route valide ce qu'elle transmet ===");

    /* Le launcher revalide de son cote (voir appliquerReglageMod) : ces
       bornes-ci evitent seulement de lui transmettre n'importe quoi. Deux
       gardes qui se doublent, a dessein — celui d'en face n'est pas le seul
       appelant possible. */
    for (const [quoi, corps] of [
      ["identifiant vide",        { id: "", enabled: true }],
      ["identifiant en chemin",   { id: "../fps", enabled: true }],
      ["identifiant en majuscules", { id: "FPS", enabled: true }],
      ["identifiant demesure",    { id: "x".repeat(80), enabled: true }],
      ["etat non booleen",        { id: "fps", enabled: "true" }],
      ["etat absent",             { id: "fps" }],
      ["etat numerique",          { id: "fps", enabled: 1 }],
    ]) {
      const rr = await poste(corps, JETON);
      ok(rr.status === 400, quoi + " : refuse (" + rr.status + ")");
    }

    ok(vus.length === 1, "aucune de ces entrees n'a atteint le launcher : " + vus.length);

    /* Un refus du launcher est recopie tel quel, pas transforme en succes. */
    r = await poste({ id: "inconnu", enabled: true }, JETON);
    ok(r.status === 400 && (await r.json()).error === "mod inconnu du launcher",
       "un refus du launcher remonte au jeu avec son motif");

    console.log("\n=== Aucune requete ne reste sans reponse (revue du 07/12/2026, B4) ===");
    {
      /* Un corps JSON qui n'est pas un objet : `null` faisait lever
         `body.id` hors de tout try, et la requete restait pendante. */
      for (const brut of ["null", "42", "\"fps\"", "[1,2]"]) {
        const rr = await fetch(b + "/v1/settings/mod", {
          method: "POST",
          headers: { "content-type": "application/json", "x-evergreen-local": JETON },
          body: brut,
        });
        ok(rr.status === 400, "corps " + brut + " : 400 (" + rr.status + ")");
      }

      /* Un rappel du launcher qui leve : 500, plus de requete pendante. */
      const apiX = createApi({
        logger: quiet,
        token: JETON,
        onReglage: () => { throw new Error("panne simulee"); },
      });
      await new Promise((rr) => apiX.server.listen(0, rr));
      const bx = "http://127.0.0.1:" + apiX.server.address().port;
      const rx = await fetch(bx + "/v1/settings/mod", {
        method: "POST",
        headers: { "content-type": "application/json", "x-evergreen-local": JETON },
        body: JSON.stringify({ id: "fps", enabled: true }),
        signal: AbortSignal.timeout(5000),
      });
      ok(rx.status === 500, "un rappel qui leve rend 500 (" + rx.status + ")");
      await new Promise((rr) => apiX.server.close(rr));
    }

    console.log("\n=== Boutique depuis le jeu ===");
    {
      const achats = [];
      const equipes = [];
      const apiB = createApi({
        logger: quiet,
        token: JETON,
        /* ASYNCHRONE, comme en production.
         *
         * Ce double etait synchrone, et c'est ce qui a laisse passer un
         * `onBoutique()` appele sans `await` cote serveur : la promesse
         * partait telle quelle, `etat.items` valait undefined, et le joueur
         * voyait « Catalogue vide » et « 0 Ory Coins » — sans la moindre
         * erreur, ni ici ni la-bas.
         *
         * Un double qui ne ressemble pas a la vraie chose ne teste que
         * lui-meme. Le vrai rappel resynchronise les possessions avec le
         * serveur et lit le solde qui fait foi : il est asynchrone, donc
         * celui-ci l'est aussi. */
        onBoutique: async () => ({
          coins: 1200,
          items: [
            { id: "cape_ombre", name: "Cape Ombre", price: 575, rarity: "EPIQUE",
              owned: true, equipped: false, chemin: "C:\\secret\\cape.png" },
            { id: "ailes_dragon", name: "Ailes Dragon", price: 1425, rarity: "LEGENDAIRE",
              owned: false, equipped: false },
          ],
        }),
        onAchat: (id) => (id === "ailes_dragon"
          ? { ok: false, error: "solde_insuffisant", message: "Il te manque 225 Ory Coins." }
          : { ok: true, balance: 625, message: "achetee" }),
        onEquiper: (id) => ({ ok: true, message: "equipee" }),
      });
      await new Promise((rr) => apiB.server.listen(0, rr));
      const bb = "http://127.0.0.1:" + apiB.server.address().port;

      let rb = await fetch(bb + "/v1/shop");
      ok(rb.status === 401, "catalogue sans jeton : refuse (" + rb.status + ")");

      rb = await fetch(bb + "/v1/shop", { headers: { "x-evergreen-local": JETON } });
      ok(rb.status === 200, "catalogue avec jeton : accepte (" + rb.status + ")");
      const cat = await rb.json();
      ok(cat.coins === 1200, "le solde est transmis : " + cat.coins);
      ok(cat.items.length === 2 && cat.items[0].id === "cape_ombre",
         "les pieces aussi : " + cat.items.length);

      /* Le catalogue du launcher porte des chemins de fichiers : seuls les
         champs d'affichage doivent traverser. */
      ok(!/secret/.test(JSON.stringify(cat)),
         "aucun chemin de fichier n'est transmis au jeu");

      const posteB = (chemin, corps, jeton) => fetch(bb + chemin, {
        method: "POST",
        headers: Object.assign({ "content-type": "application/json" },
                               jeton === null ? {} : { "x-evergreen-local": jeton }),
        body: JSON.stringify(corps),
      });

      rb = await posteB("/v1/shop/buy", { id: "cape_ombre" }, null);
      ok(rb.status === 401, "achat sans jeton : refuse (" + rb.status + ")");

      for (const [quoi, corps] of [
        ["piece vide",      { id: "" }],
        ["piece absente",   {}],
        ["piece non texte", { id: 3 }],
        ["piece demesuree", { id: "x".repeat(120) }],
      ]) {
        const rr = await posteB("/v1/shop/buy", corps, JETON);
        ok(rr.status === 400, quoi + " : refuse (" + rr.status + ")");
      }

      rb = await posteB("/v1/shop/buy", { id: "cape_ombre" }, JETON);
      const okAchat = await rb.json();
      ok(rb.status === 200 && okAchat.coins === 625,
         "un achat accepte renvoie le nouveau solde : " + okAchat.coins);

      /* Le refus du launcher est deja redige pour un joueur : il doit
         arriver tel quel, pas se transformer en « erreur 400 ». */
      rb = await posteB("/v1/shop/buy", { id: "ailes_dragon" }, JETON);
      const refus = await rb.json();
      ok(rb.status === 400 && refus.message === "Il te manque 225 Ory Coins.",
         "un refus garde son message pour le joueur : " + refus.message);

      rb = await posteB("/v1/shop/equip", { id: "cape_ombre" }, JETON);
      ok(rb.status === 200, "equiper une piece possedee : accepte (" + rb.status + ")");

      await new Promise((rr) => apiB.server.close(rr));
    }

    console.log("\n=== Shaders : consultation et choix depuis le jeu ===");
    {
      const choisis = [];
      const apiSh = createApi({
        logger: quiet,
        token: JETON,
        onShaders: () => ({
          gameDir: "C:\\secret\\chemin",          // ne doit PAS ressortir
          packsDir: "C:\\secret\\packs",
          installed: true,
          packs: [{ name: "BSL", path: "C:\\secret\\packs\\BSL" }, { name: "Sildurs" }],
          current: { enabled: true, pack: "BSL" },
        }),
        onShaderChoix: (pack) => {
          if (pack === "inconnu") return { ok: false, error: "pack inconnu" };
          choisis.push(pack);
          return { ok: true };
        },
      });
      await new Promise((rr) => apiSh.server.listen(0, rr));
      const bh = "http://127.0.0.1:" + apiSh.server.address().port;

      let rs = await fetch(bh + "/v1/shaders");
      ok(rs.status === 401, "lecture sans jeton : refuse (" + rs.status + ")");

      rs = await fetch(bh + "/v1/shaders", { headers: { "x-evergreen-local": JETON } });
      ok(rs.status === 200, "lecture avec jeton : acceptee (" + rs.status + ")");
      const etat = await rs.json();
      ok(etat.packs.length === 2 && etat.packs[0].name === "BSL",
         "les packs sont transmis : " + JSON.stringify(etat.packs));
      ok(etat.enabled === true && etat.pack === "BSL",
         "et le pack actif aussi : " + etat.pack);

      /* Les chemins absolus de la machine n'ont rien a faire dans une
         reponse que le jeu recoit : un jeton local vole ne doit pas
         renseigner sur l'arborescence du joueur. */
      const brut = JSON.stringify(etat);
      ok(!/secret/.test(brut), "aucun chemin de la machine n'est transmis");

      const posteSh = (corps, jeton) => fetch(bh + "/v1/settings/shader", {
        method: "POST",
        headers: Object.assign({ "content-type": "application/json" },
                               jeton === null ? {} : { "x-evergreen-local": jeton }),
        body: JSON.stringify(corps),
      });

      rs = await posteSh({ pack: "BSL" }, null);
      ok(rs.status === 401, "choix sans jeton : refuse (" + rs.status + ")");
      ok(choisis.length === 0, "et rien n'a atteint le launcher");

      /* Un nom de pack est un nom de DOSSIER. Sans ce garde, « ../ »
         designerait un dossier hors des packs. */
      for (const [quoi, corps] of [
        ["pack vide",        { pack: "" }],
        ["pack non texte",   { pack: 7 }],
        ["pack en chemin",   { pack: "../../evil" }],
        ["pack avec barre",  { pack: "dossier/pack" }],
        ["pack demesure",    { pack: "x".repeat(200) }],
      ]) {
        const rr = await posteSh(corps, JETON);
        ok(rr.status === 400, quoi + " : refuse (" + rr.status + ")");
      }
      ok(choisis.length === 0, "aucune de ces entrees n'a atteint le launcher");

      rs = await posteSh({ pack: "Sildurs" }, JETON);
      ok(rs.status === 200 && choisis[0] === "Sildurs",
         "un pack valide est transmis : " + JSON.stringify(choisis));

      /* null n'est pas une absence de choix : c'est « eteins les shaders ». */
      rs = await posteSh({ pack: null }, JETON);
      ok(rs.status === 200 && choisis[1] === null,
         "null eteint les shaders, et vaut choix : " + JSON.stringify(choisis[1]));

      rs = await posteSh({ pack: "inconnu" }, JETON);
      ok(rs.status === 400 && (await rs.json()).error === "pack inconnu",
         "un refus du launcher remonte avec son motif");

      await new Promise((rr) => apiSh.server.close(rr));
    }

    console.log("\n=== Ajout d'un serveur depuis le jeu ===");
    {
      /* Meme regle d'acces que le reglage des mods : cette route ECRIT dans
         le config.json du launcher. Sans jeton, elle doit rester fermee —
         sinon n'importe quoi tournant sur la machine ajouterait des serveurs
         a la liste du joueur. */
      const recus = [];
      const apiS = createApi({
        logger: quiet,
        token: JETON,
        onServeur: (adresse) => {
          if (adresse === "refuse.example") return { ok: false, error: "adresse invalide" };
          recus.push(adresse);
          return { ok: true };
        },
      });
      await new Promise((rr) => apiS.server.listen(0, rr));
      const bs = "http://127.0.0.1:" + apiS.server.address().port;

      const posteS = (corps, jeton) => fetch(bs + "/v1/settings/server", {
        method: "POST",
        headers: Object.assign({ "content-type": "application/json" },
                               jeton === null ? {} : { "x-evergreen-local": jeton }),
        body: JSON.stringify(corps),
      });

      let rs = await posteS({ address: "play.exemple.fr" }, null);
      ok(rs.status === 401, "sans jeton : refuse (" + rs.status + ")");

      rs = await posteS({ address: "play.exemple.fr" }, "c".repeat(64));
      ok(rs.status === 401, "avec un mauvais jeton : refuse (" + rs.status + ")");

      ok(recus.length === 0, "et rien n'a atteint le launcher : " + recus.length);

      for (const [quoi, corps] of [
        ["adresse vide",      { address: "" }],
        ["adresse absente",   {}],
        ["adresse non texte", { address: 42 }],
        ["adresse demesuree", { address: "x".repeat(200) }],
      ]) {
        const rr = await posteS(corps, JETON);
        ok(rr.status === 400, quoi + " : refuse (" + rr.status + ")");
      }

      ok(recus.length === 0, "aucune de ces entrees n'a atteint le launcher");

      rs = await posteS({ address: "play.exemple.fr" }, JETON);
      ok(rs.status === 200, "avec le bon jeton : accepte (" + rs.status + ")");
      ok(recus.length === 1 && recus[0] === "play.exemple.fr",
         "le launcher a recu l'adresse : " + JSON.stringify(recus));

      /* L'espace autour est retire avant transmission : sans cela, la meme
         adresse saisie avec un espace ferait un doublon dans la liste. */
      rs = await posteS({ address: "   play.autre.fr  " }, JETON);
      ok(rs.status === 200 && recus[1] === "play.autre.fr",
         "l'adresse est nettoyee avant d'etre transmise : " + JSON.stringify(recus[1]));

      /* Le refus du launcher — c'est lui qui porte la vraie validation
         d'adresse — remonte au jeu, il n'est pas mue en succes. */
      rs = await posteS({ address: "refuse.example" }, JETON);
      ok(rs.status === 400 && (await rs.json()).error === "adresse invalide",
         "un refus du launcher remonte avec son motif");

      /* Sans launcher a l'ecoute, la route le dit plutot que de faire
         croire a un ajout. */
      const apiSeule = createApi({ logger: quiet, token: JETON });
      await new Promise((rr) => apiSeule.server.listen(0, rr));
      const rr2 = await fetch("http://127.0.0.1:" + apiSeule.server.address().port
                              + "/v1/settings/server", {
        method: "POST",
        headers: { "content-type": "application/json", "x-evergreen-local": JETON },
        body: JSON.stringify({ address: "play.exemple.fr" }),
      });
      ok(rr2.status === 501, "sans launcher a l'ecoute : 501 (" + rr2.status + ")");
      await new Promise((rr) => apiSeule.server.close(rr));

      await new Promise((rr) => apiS.server.close(rr));
    }

    console.log("\n=== Retrait d'un serveur depuis le jeu ===");
    {
      /* La route ECRIT dans la liste du joueur : memes gardes que l'ajout.
         Sans jeton, n'importe quoi tournant sur la machine viderait sa
         liste de serveurs. */
      const retires = [];
      const apiR = createApi({
        logger: quiet,
        token: JETON,
        onServeurRetrait: (adresse) => {
          if (adresse === "absent.example") return { ok: false, error: "serveur absent de la liste" };
          retires.push(adresse);
          return { ok: true };
        },
      });
      await new Promise((rr) => apiR.server.listen(0, rr));
      const br = "http://127.0.0.1:" + apiR.server.address().port;
      const posteR = (corps, jeton) => fetch(br + "/v1/settings/server/remove", {
        method: "POST",
        headers: Object.assign({ "content-type": "application/json" },
                               jeton === null ? {} : { "x-evergreen-local": jeton }),
        body: JSON.stringify(corps),
      });

      let rs = await posteR({ address: "play.exemple.fr" }, null);
      ok(rs.status === 401, "sans jeton : refuse (" + rs.status + ")");
      rs = await posteR({ address: "play.exemple.fr" }, "c".repeat(64));
      ok(rs.status === 401, "avec un mauvais jeton : refuse (" + rs.status + ")");

      for (const [quoi, corps] of [
        ["adresse vide",      { address: "" }],
        ["adresse absente",   {}],
        ["adresse non texte", { address: 42 }],
        ["adresse demesuree", { address: "x".repeat(200) }],
      ]) {
        const rr = await posteR(corps, JETON);
        ok(rr.status === 400, quoi + " : refuse (" + rr.status + ")");
      }
      ok(retires.length === 0, "rien n'a atteint le launcher avant le bon appel : " + retires.length);

      rs = await posteR({ address: "  play.exemple.fr " }, JETON);
      ok(rs.status === 200 && retires[0] === "play.exemple.fr",
         "avec le bon jeton : transmis, nettoye (" + rs.status + ", " + JSON.stringify(retires) + ")");

      rs = await posteR({ address: "absent.example" }, JETON);
      ok(rs.status === 400 && (await rs.json()).error === "serveur absent de la liste",
         "retirer un serveur qui n'est pas dans la liste est un refus, pas un succes");

      const apiSeuleR = createApi({ logger: quiet, token: JETON });
      await new Promise((rr) => apiSeuleR.server.listen(0, rr));
      const rr3 = await fetch("http://127.0.0.1:" + apiSeuleR.server.address().port
                              + "/v1/settings/server/remove", {
        method: "POST",
        headers: { "content-type": "application/json", "x-evergreen-local": JETON },
        body: JSON.stringify({ address: "play.exemple.fr" }),
      });
      ok(rr3.status === 501, "sans launcher a l'ecoute : 501 (" + rr3.status + ")");
      await new Promise((rr) => apiSeuleR.server.close(rr));
      await new Promise((rr) => apiR.server.close(rr));
    }

    /* Et le controle d'hote s'applique AUSSI a cette route : le jeton et le
       garde de reliaison se cumulent, ils ne se remplacent pas. */
    const http2 = require("http");
    const statutAvecHote = await new Promise((resolve, reject) => {
      const rq = http2.request({
        host: "127.0.0.1", port: api.server.address().port,
        path: "/v1/settings/mod", method: "POST",
        headers: { Host: "evil.example.com", "content-type": "application/json",
                   "x-evergreen-local": JETON },
      }, (rs) => { rs.resume(); resolve(rs.statusCode); });
      rq.on("error", reject);
      rq.end(JSON.stringify({ id: "fps", enabled: true }));
    });
    ok(statutAvecHote === 403,
       "un Host etranger est refuse meme avec le bon jeton : " + statutAvecHote);

    api.server.close();
  }

  console.log("\n=== Sans launcher a l'ecoute, la route le dit ===");
  {
    /* `npm run api` lance cette API toute seule. Elle n'a alors personne a
       qui transmettre : repondre 200 ecrirait dans le vide et ferait croire
       au joueur que son reglage est pris. */
    const JETON = "c".repeat(64);
    const api = createApi({ logger: quiet, token: JETON });
    await new Promise((r) => api.server.listen(0, r));
    const b = "http://127.0.0.1:" + api.server.address().port;

    const r = await fetch(b + "/v1/settings/mod", {
      method: "POST",
      headers: { "content-type": "application/json", "x-evergreen-local": JETON },
      body: JSON.stringify({ id: "fps", enabled: true }),
    });
    ok(r.status === 501, "501 plutot qu'un faux succes : " + r.status);
    api.server.close();
  }

  console.log("\n=== Sans jeton configure, rien ne passe ===");
  {
    /* Echec ferme : une API demarree sans jeton ne doit pas devenir une
       API ouverte en ecriture. La chaine vide n'est un jeton pour
       personne. */
    const api = createApi({ logger: quiet, onReglage: () => ({ ok: true }) });
    await new Promise((r) => api.server.listen(0, r));
    const b = "http://127.0.0.1:" + api.server.address().port;

    for (const jeton of ["", "n'importe quoi"]) {
      const r = await fetch(b + "/v1/settings/mod", {
        method: "POST",
        headers: { "content-type": "application/json", "x-evergreen-local": jeton },
        body: JSON.stringify({ id: "fps", enabled: true }),
      });
      ok(r.status === 401, "refuse (jeton « " + jeton + " ») : " + r.status);
    }
    api.server.close();
  }

  console.log("\n=== Liste d'amis : relayee par le launcher, et reduite ===");
  {
    /* Le relais exige le jeton MINECRAFT — celui qui donne acces au compte
       Microsoft entier, et qui n'est jamais ecrit dans un fichier. Le mod ne
       l'a pas et ne doit pas l'avoir. Le launcher, lui, est authentifie : il
       demande pour le jeu, et rend une liste reduite. */
    const JETON = "d".repeat(64);
    let appels = 0;
    const api = createApi({
      logger: quiet,
      token: JETON,
      onAmis: async () => {
        appels++;
        return {
          ok: true,
          friends: [{ other_pseudo: "Bob", other_uuid: "u-bob",
                      id: "amitie-secrete-1", requester_id: "u-moi",
                      addressee_id: "u-bob", status: "accepted" }],
          incoming: [{ other_pseudo: "Zoe", other_uuid: "u-zoe", id: "amitie-secrete-2" }],
          outgoing: [],
        };
      },
    });
    await new Promise((r) => api.server.listen(0, r));
    const b = "http://127.0.0.1:" + api.server.address().port;

    const get = (jeton) => fetch(b + "/v1/friends",
      jeton === null ? {} : { headers: { "x-evergreen-local": jeton } });

    let r = await get(null);
    ok(r.status === 401, "sans jeton : refuse (" + r.status + ")");
    r = await get("e".repeat(64));
    ok(r.status === 401, "avec un mauvais jeton : refuse (" + r.status + ")");
    ok(appels === 0, "et le launcher n'a pas ete interroge : " + appels);

    r = await get(JETON);
    ok(r.status === 200, "avec le bon jeton : accepte (" + r.status + ")");
    const d = await r.json();

    ok(d.friends.length === 1 && d.friends[0].pseudo === "Bob"
       && d.friends[0].uuid === "u-bob",
       "la liste porte le pseudo et l'UUID : " + JSON.stringify(d.friends));

    /* Le point qui compte : ce que la reponse NE porte PAS. Les
       identifiants d'amitie servent a accepter et a supprimer. Les
       transmettre elargirait ce qu'un jeton local vole permettrait de
       faire, sans qu'aucun ecran du jeu s'en serve. */
    const brut = JSON.stringify(d);
    ok(!brut.includes("amitie-secrete-1") && !brut.includes("amitie-secrete-2"),
       "aucun identifiant d'amitie ne traverse : " + brut.slice(0, 90));
    ok(!brut.includes("requester_id") && !brut.includes("addressee_id"),
       "ni les identifiants internes du relais");
    ok(Object.keys(d.friends[0]).join(",") === "pseudo,uuid",
       "exactement deux champs : " + Object.keys(d.friends[0]).join(","));

    ok(d.incoming.length === 1,
       "les demandes recues sont comptees : " + d.incoming.length);

    api.server.close();
  }

  console.log("\n=== Sans session Microsoft, le jeu l'apprend proprement ===");
  {
    /* Le launcher rend { ok: false } quand personne n'est connecte. Le
       transformer en 200 avec une liste vide ferait croire au joueur qu'il
       n'a pas d'amis, alors qu'il n'est simplement pas connecte. */
    const JETON = "f".repeat(64);
    const api = createApi({
      logger: quiet, token: JETON,
      onAmis: async () => ({ ok: false, error: "aucune session Microsoft" }),
    });
    await new Promise((r) => api.server.listen(0, r));
    const b = "http://127.0.0.1:" + api.server.address().port;

    const r = await fetch(b + "/v1/friends", { headers: { "x-evergreen-local": JETON } });
    ok(r.status === 502, "un refus du launcher n'est pas une liste vide : " + r.status);
    ok((await r.json()).error === "aucune session Microsoft",
       "et le motif remonte tel quel");

    api.server.close();
  }

  console.log("\n=== Un launcher qui leve ne fait pas tomber l'API ===");
  {
    const JETON = "g".repeat(64);
    const api = createApi({
      logger: quiet, token: JETON,
      onAmis: async () => { throw new Error("relais injoignable"); },
    });
    await new Promise((r) => api.server.listen(0, r));
    const b = "http://127.0.0.1:" + api.server.address().port;

    const r = await fetch(b + "/v1/friends", { headers: { "x-evergreen-local": JETON } });
    ok(r.status === 502, "une exception devient un 502, pas un plantage : " + r.status);

    /* Et le serveur repond toujours apres coup. */
    const apres = await fetch(b + "/v1/health");
    ok(apres.status === 200, "l'API est toujours debout : " + apres.status);

    api.server.close();
  }

  console.log("\n=== Disposition du HUD : le jeu pose, le launcher retient ===");
  {
    /* Le joueur deplace un affichage EN JEU — on juge une position en
       regardant l'ecran, pas une liste de reglages — mais le jeu ne peut
       rien retenir : il relit config.json au demarrage et ne l'ecrit
       jamais. Cette route est le seul chemin entre les deux. */
    const JETON = "c".repeat(64);
    const poses = [];
    const api = createApi({
      logger: quiet,
      token: JETON,
      onHudPosition: (id, x, y, c) => {
        if (id === "inconnu") return { ok: false, error: "mod inconnu du launcher" };
        poses.push([id, x, y, c]);
        return { ok: true };
      },
    });
    await new Promise((r) => api.server.listen(0, r));
    const b = "http://127.0.0.1:" + api.server.address().port;

    const poste = (corps, jeton) => fetch(b + "/v1/settings/hud", {
      method: "POST",
      headers: Object.assign({ "content-type": "application/json" },
                             jeton === null ? {} : { "x-evergreen-local": jeton }),
      body: JSON.stringify(corps),
    });

    let r = await poste({ id: "fps", x: 10, y: 20 }, null);
    ok(r.status === 401, "sans jeton : refuse (" + r.status + ")");
    r = await poste({ id: "fps", x: 10, y: 20 }, "d".repeat(64));
    ok(r.status === 401, "avec un mauvais jeton : refuse (" + r.status + ")");
    ok(poses.length === 0, "et rien n'a ete pose");

    r = await poste({ id: "fps", x: 10, y: 20 }, JETON);
    ok(r.status === 200, "avec le bon jeton : accepte (" + r.status + ")");
    ok(poses.length === 1 && poses[0][0] === "fps" && poses[0][1] === 10 && poses[0][2] === 20,
       "le launcher recoit la position : " + JSON.stringify(poses));

    /* Les bornes. Une coordonnee arrive d'un processus qu'on ne controle
       pas entierement : sans elles, `modsHud` accepterait n'importe quoi et
       ferait grossir config.json de cles que rien ne lit. */
    const avant = poses.length;
    for (const [quoi, corps] of [
      ["une abscisse negative", { id: "fps", x: -1, y: 0 }],
      ["une ordonnee negative", { id: "fps", x: 0, y: -1 }],
      ["une position hors de tout ecran", { id: "fps", x: 99999, y: 0 }],
      ["une coordonnee a virgule", { id: "fps", x: 1.5, y: 0 }],
      ["une coordonnee en texte", { id: "fps", x: "10", y: 0 }],
      ["une coordonnee absente", { id: "fps", y: 0 }],
      ["un identifiant avec un chemin", { id: "../fps", x: 0, y: 0 }],
      ["un identifiant vide", { id: "", x: 0, y: 0 }],
      ["une couleur negative", { id: "fps", x: 0, y: 0, c: -1 }],
      ["une couleur au-dela de trois canaux", { id: "fps", x: 0, y: 0, c: 0x1000000 }],
      ["une couleur en texte", { id: "fps", x: 0, y: 0, c: "#FF0000" }],
      ["une couleur a virgule", { id: "fps", x: 0, y: 0, c: 1.5 }],
    ]) {
      const rr = await poste(corps, JETON);
      ok(rr.status === 400, quoi + " : refuse (" + rr.status + ")");
    }
    ok(poses.length === avant, "aucune de ces douze n'a atteint le launcher");

    /* La couleur est FACULTATIVE : un mod deplace sans qu'on touche a sa
       teinte n'en envoie pas, et la route ne doit pas en exiger une. */
    r = await poste({ id: "fps", x: 5, y: 6 }, JETON);
    ok(r.status === 200, "une position sans couleur : acceptee (" + r.status + ")");

    r = await poste({ id: "fps", x: 5, y: 6, c: 0x00FF00 }, JETON);
    ok(r.status === 200, "une position AVEC couleur : acceptee (" + r.status + ")");
    const derniere = poses[poses.length - 1];
    ok(derniere && derniere[3] === 0x00FF00,
       "et la couleur atteint le launcher : " + JSON.stringify(derniere));

    /* Un mod que le launcher ne connait pas : c'est LUI qui tranche, et son
       refus doit remonter comme tel. */
    r = await poste({ id: "inconnu", x: 0, y: 0 }, JETON);
    ok(r.status === 400, "un mod inconnu du launcher : refuse (" + r.status + ")");

    /* Sans launcher a l'ecoute, la route ne fait pas semblant d'ecrire. */
    const seule = createApi({ logger: quiet, token: JETON });
    await new Promise((rr) => seule.server.listen(0, rr));
    const r2 = await fetch("http://127.0.0.1:" + seule.server.address().port
                           + "/v1/settings/hud", {
      method: "POST",
      headers: { "content-type": "application/json", "x-evergreen-local": JETON },
      body: JSON.stringify({ id: "fps", x: 0, y: 0 }),
    });
    ok(r2.status === 501, "sans launcher a l'ecoute : 501 (" + r2.status + ")");
    await new Promise((rr) => seule.server.close(rr));

    api.server.close();
  }

  console.log("\n=== Une page web ne peut rien ecrire (requete simple, sans preflight) ===");
  {
    /* Attaque du lot 4 (07/12/2026) : une page visitee pendant que le
       launcher tourne envoyait
         fetch("http://127.0.0.1:8787/v1/presence",
               { method: "POST", mode: "no-cors", body: "{...}" })
       Le navigateur l'expedie sans preflight, Host = 127.0.0.1 : le filtre
       anti-reliaison laissait passer, et la route sans jeton ECRIVAIT la
       presence forgee. On rejoue les en-tetes exacts d'un navigateur. */
    const http3 = require("http");
    const { server: srv, store: st } = createApi({ logger: quiet, token: "e".repeat(64) });
    await new Promise((rr) => srv.listen(0, "127.0.0.1", rr));
    const port = srv.address().port;
    const U9 = "99999999-9999-4999-8999-999999999999";
    const corps = JSON.stringify({ uuid: U9, name: "Notch", version: "x", server: "mc.exemple.net" });

    const envoyer = (entetes, methode = "POST", chemin = "/v1/presence") => new Promise((resolve, reject) => {
      const rq = http3.request({ host: "127.0.0.1", port, path: chemin, method: methode,
        headers: Object.assign({ Host: "127.0.0.1:" + port }, entetes) },
        (rs) => { rs.resume(); resolve(rs.statusCode); });
      rq.on("error", reject);
      rq.end(methode === "POST" ? corps : undefined);
    });

    let s = await envoyer({ Origin: "https://site-piege.example",
      "Content-Type": "text/plain;charset=UTF-8",
      "Sec-Fetch-Mode": "no-cors", "Sec-Fetch-Site": "cross-site" });
    ok(s === 403, "fetch no-cors d'une page web : refuse (" + s + ")");

    /* Meme avec le bon type : un navigateur pose Origin sur tout POST. */
    s = await envoyer({ Origin: "https://site-piege.example", "Content-Type": "application/json" });
    ok(s === 403, "POST portant une Origin, meme JSON : refuse (" + s + ")");

    /* Origin « null » : page file://, iframe en bac a sable. */
    s = await envoyer({ Origin: "null", "Content-Type": "application/json" });
    ok(s === 403, "Origin null (file://, bac a sable) : refuse (" + s + ")");

    /* Formulaire HTML, ou navigateur qui omettrait Origin : le type seul
       suffit a refuser. */
    s = await envoyer({ "Content-Type": "application/x-www-form-urlencoded" });
    ok(s === 415, "formulaire sans Origin : type refuse (" + s + ")");
    s = await envoyer({ "Content-Type": "text/plain" });
    ok(s === 415, "text/plain sans Origin : type refuse (" + s + ")");

    /* Une lecture par <img> ou <script> porte Sec-Fetch-Site sans Origin. */
    s = await envoyer({ "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "no-cors" },
                      "GET", "/v1/server?address=mc.exemple.net");
    ok(s === 403, "lecture inter-sites sans Origin : refusee (" + s + ")");

    ok(!st.sessions.has(U9), "aucune presence forgee n'a ete enregistree");

    /* Le client legitime (mod Java, launcher Node) passe toujours. */
    s = await envoyer({ "Content-Type": "application/json; charset=utf-8" });
    ok(s === 200 && st.sessions.has(U9), "le mod, sans Origin et en JSON, passe : " + s);

    await new Promise((rr) => srv.close(rr));
  }

  server.close();
  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
