const path = require("path");
const ROOT = path.resolve(__dirname, "..");
/* API de presence locale, demarree par le launcher.

   Elle etait auparavant a lancer a la main et son adresse a saisir dans les
   options. Personne ne le faisait, donc le badge EverGreen ne s'affichait
   jamais : la fonction existait sans jamais fonctionner. */

const { LocalApi } = require(ROOT + "/core/LocalApi");
const fs = require("fs");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const quiet = { info() {}, warn() {}, error() {} };

(async () => {

  console.log("\n=== Demarrage et accessibilite ===");
  let a;
  {
    a = new LocalApi(quiet);
    ok(!a.running, "arretee avant demarrage");
    ok(a.endpoint === null, "aucune adresse avant demarrage");

    const r = await a.start(18801);
    ok(r.ok, "demarree");
    ok(a.running, "etat coherent");
    ok(a.endpoint === "http://127.0.0.1:18801", "adresse : " + a.endpoint);

    const res = await fetch(a.endpoint + "/v1/health");
    ok(res.status === 200, "repond sur /v1/health");

    const body = await res.json();
    ok(body.ok === true, "sante correcte");
    ok(body.persistence.includes("memoire"), "toujours sans base de donnees");
  }

  console.log("\n=== Ecoute limitee au bouclage ===");
  {
    /* Le launcher d'un particulier n'a aucune raison d'exposer un service au
       reseau local, et l'API n'authentifie personne : ecouter sur toutes les
       interfaces ouvrirait un service anonyme sur son reseau. */
    const src = fs.readFileSync(ROOT + "/core/LocalApi.js", "utf8");
    ok(src.includes('listen(port, "127.0.0.1"'),
       "listen limite explicitement a 127.0.0.1");
    ok(!/listen\(\s*port\s*,\s*\)/.test(src) && !src.includes('"0.0.0.0"'),
       "aucune ecoute sur toutes les interfaces");
  }

  console.log("\n=== Chaine complete du badge, contre l'API reelle ===");
  {
    const U1 = "11111111-1111-4111-8111-111111111111";
    const U2 = "22222222-2222-4222-8222-222222222222";

    // Le launcher annonce.
    let res = await fetch(a.endpoint + "/v1/presence", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ uuid: U1, name: "OscarSonata",
                             version: "1.21.1", server: "mc.exemple.net" }),
    });
    ok(res.status === 200, "le launcher annonce la presence");

    // Le mod interroge, comme il le fait pour la liste des joueurs.
    res = await fetch(a.endpoint + "/v1/check", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ uuids: [U1, U2] }),
    });
    const d = await res.json();

    ok(d.users.includes(U1), "le joueur annonce est reconnu — il aura le badge");
    ok(!d.users.includes(U2), "un joueur non annonce n'a pas de badge");
    ok(d.count === 1, "un seul badge : " + d.count);
  }

  console.log("\n=== Port occupe ===");
  {
    const b = new LocalApi(quiet);
    const r = await b.start(18801);

    ok(!r.ok, "second demarrage sur le meme port refuse");
    ok(r.error.includes("deja utilise"), "raison donnee : " + r.error);

    /* L'adresse est renvoyee malgre l'echec : le port peut etre occupe par
       une autre instance du launcher, dont l'API repondra tout aussi bien.
       Renvoyer null priverait de badge sans raison. */
    ok(r.endpoint === "http://127.0.0.1:18801",
       "adresse renvoyee malgre tout : " + r.endpoint);

    b.stop();
  }

  console.log("\n=== Arret ===");
  {
    a.stop();
    ok(!a.running, "arretee");
    ok(a.endpoint === null, "plus d'adresse");

    let joignable = true;
    try {
      await fetch("http://127.0.0.1:18801/v1/health", { signal: AbortSignal.timeout(500) });
    } catch { joignable = false; }
    ok(!joignable, "le port ne repond plus");

    // stop() repete ne doit pas lever : appele a la fermeture et
    // potentiellement ailleurs.
    let threw = false;
    try { a.stop(); a.stop(); } catch { threw = true; }
    ok(!threw, "stop() repete sans erreur");
  }

  console.log("\n=== Cablage dans le launcher ===");
  {
    const main = fs.readFileSync(ROOT + "/main.js", "utf8");

    ok(main.includes("localApi.start()"), "demarree au lancement du launcher");
    ok(main.includes("localApi.stop()"), "arretee a la fermeture");

    // La preference de l'utilisateur doit primer : c'est ainsi qu'on pointe
    // vers une API partagee, seule facon de voir le badge des autres. Le
    // relais EverGreen (SHARED_PRESENCE_URL) est le second maillon de la
    // chaine, avant le dernier recours purement local.
    ok(main.includes("cfg.apiEndpoint || SHARED_PRESENCE_URL || localApi.endpoint"),
       "l'adresse des options a la priorite sur le relais partage et l'API locale");

    /* Le mod lit cfg.apiEndpoint. Si ce champ reste vide, l'API locale a
       beau tourner, le jeu ne sait pas ou la joindre — c'etait le trou. */
    ok(main.includes("cfg.apiEndpoint = effectiveApi"),
       "l'adresse effective est ecrite dans la config que le mod lit");
  }

  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
