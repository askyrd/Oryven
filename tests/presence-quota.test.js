"use strict";

/* Le cout en operations KV de la presence.
 *
 * Pourquoi un fichier de test entier pour compter des appels.
 *
 * Cloudflare KV ne plafonne pas le volume de donnees mais le NOMBRE
 * d'operations : environ mille ecritures et cent mille lectures par jour
 * sur le plan gratuit. Une route parfaitement correcte, qui rend toujours
 * la bonne reponse, met donc le service entier hors service si elle
 * s'adresse a KV trop souvent — et elle le fait sans jamais lever
 * d'erreur, sans jamais echouer un test fonctionnel, jusqu'au jour ou le
 * quota tombe et ou plus personne n'apparait en ligne.
 *
 * C'est exactement ce qui etait en place. Deux mesures, faites a la main
 * sur le code d'origine :
 *
 *   ECRITURES — deux annonceurs (le launcher et le mod en jeu) renouvelant
 *   chacun toutes les 45 s, plus une ecriture de compteur de debit par
 *   requete : 160 ecritures par joueur et par heure. Le quota d'une
 *   journee entiere partait en six heures de jeu a UN seul joueur.
 *
 *   LECTURES — pire, parce que quadratique. Chaque client demande la
 *   presence de tous les joueurs du serveur, et KV n'a pas de lecture
 *   groupee : une lecture par UUID. Avec P joueurs, P clients demandent P
 *   UUID, soit P² lectures par tour de rafraichissement, toutes les 20 s.
 *
 *       P = 10   ->    18 000 lectures/h    quota en  5 h 30
 *       P = 20   ->    72 000 lectures/h    quota en  1 h 24
 *       P = 50   ->   450 000 lectures/h    quota en    13 min
 *
 *   Le serveur devenait donc d'autant plus vite injoignable qu'il avait
 *   du succes. C'est la forme de panne la plus desagreable qui soit : elle
 *   n'arrive qu'en production, et seulement quand ca marche.
 *
 * Ces tests figent les deux couts. Ils echoueront si quelqu'un rebranche
 * un compteur KV sur une route de lecture, retire le cache de presence,
 * ou resserre une cadence sans voir ce qu'elle finance. */

const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { createFakeKv, createFakeMojang, createRelayFetch, relayReq, jetonPresence } = require("./helpers/fake-relay");
const { createFakeBase44 } = require("./helpers/fake-base44");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* UUID distincts par section : le cache de presence du relais vit au
   niveau du module et survit d'une section a l'autre, comme il survivra
   d'une requete a l'autre en production. Reutiliser un UUID ferait
   mesurer le cache d'une section precedente. */
function uuidsDe(prefixe, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    /* 8-4-4-4-12, version 4, variante 8 : la forme que le relais exige.

       Le prefixe est tronque a deux caracteres a dessein : il ne reste
       alors que six chiffres pour l'index, et c'est exactement ce qu'il
       faut pour que la tete fasse huit. Un prefixe de trois mangeait un
       chiffre d'index, et les vingt UUID de la section « quadratique »
       etaient en fait le meme repete vingt fois — la mesure de cout
       portait sur une seule cle. */
    const tete = prefixe.slice(0, 2) + (i + 1).toString(16).padStart(6, "0");
    out.push(tete + "-0000-4000-8000-" + tete.repeat(2).slice(0, 12));
  }
  return out;
}

/* Le generateur ci-dessus a lui-meme ete faux d'abord : il produisait des
   segments de la mauvaise longueur, le relais refusait tout en 400, et les
   compteurs affichaient zero lecture — ce qui ressemblait exactement au
   succes recherche. Un test de cout qui ne mesure rien annonce toujours de
   bons chiffres ; on verifie donc d'abord que la forme est acceptee. */
const UUID_RE_TEST = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

(async () => {
  const realFetch = global.fetch;
  const worker = (await import(pathToFileURL(path.join(ROOT, "tests/helpers/relais-reference.mjs")).href)).default;
  const ctx = { waitUntil: (p) => p };

  function relaisNeuf() {
    const fake = createFakeBase44();
    const mojang = createFakeMojang();
    global.fetch = createRelayFetch(mojang, fake);
    return { env: { BASE44_API_KEY: "test", PRESENCE_SECRET: "secret-de-presence-pour-les-tests", PRESENCE: createFakeKv() }, mojang };
  }

  /* L'annonce n'est plus ouverte : elle exige un jeton delivre par le relais
     a une identite deja prouvee chez Mojang. Ce raccourci fait, pour un
     joueur de test, exactement ce que le launcher fait pour un vrai — et
     rend l'en-tete a poser sur les annonces qui suivent. */
  async function annonceur(env, mojang, uuid, nom) {
    const jetonMojang = "mj-" + uuid;
    mojang.joueur(jetonMojang, uuid, nom);
    const jeton = await jetonPresence(worker, env, ctx, jetonMojang);
    return { "x-evergreen-presence": jeton };
  }

  console.log("\n=== Une annonce coute UNE ecriture, pas deux ===");
  {
    const { env, mojang } = relaisNeuf();
    const [u] = uuidsDe("aa1", 1);

    ok(UUID_RE_TEST.test(u), "les UUID fabriques ici ont la forme attendue : " + u);

    const h = await annonceur(env, mojang, u, "Alice");
    env.PRESENCE._remiseAZero();
    await worker.fetch(relayReq("/v1/presence", { server: "mc.test" }, null, { ip: "203.0.113.50", headers: h }), env, ctx);

    const c = env.PRESENCE._compte();
    /* La seule ecriture legitime est l'entree de presence elle-meme. Le
       compteur de debit de cette route est passe en memoire : lui laisser
       une ecriture doublait le cout de la route la plus volumineuse du
       service — le garde coutait aussi cher que ce qu'il gardait. */
    ok(c.ecritures === 1, "une seule ecriture pour une annonce : " + c.ecritures);
  }

  console.log("\n=== La verification groupee ne croit plus au carre ===");
  {
    /* On rejoue le scenario reel : P joueurs presents, et les P clients
       qui demandent chacun la liste entiere. Sans cache, c'est P². */
    const { env, mojang } = relaisNeuf();
    const P = 20;
    const joueurs = uuidsDe("bb2", P);

    for (let i = 0; i < P; i++) {
      const h = await annonceur(env, mojang, joueurs[i], "Joueur" + i);
      const r = await worker.fetch(relayReq("/v1/presence", {}, null, { ip: "203.0.113.51", headers: h }), env, ctx);
      if (r.status !== 200) { ok(false, "annonce " + i + " refusee : " + r.status); break; }
    }
    ok(env.PRESENCE._keys().filter((k) => k.startsWith("p:")).length === P,
       "les " + P + " joueurs sont bien annonces avant de mesurer");

    env.PRESENCE._remiseAZero();
    for (let i = 0; i < P; i++) {
      await worker.fetch(relayReq("/v1/check", { uuids: joueurs }, null, { ip: "203.0.113.5" + (i % 9) }), env, ctx);
    }
    const c = env.PRESENCE._compte();

    /* Avant le cache : P² = 400 lectures. Apres : P = 20, une par UUID,
       les dix-neuf autres clients etant servis depuis la memoire. On
       laisse une marge — ce qui compte est l'ordre de grandeur, pas le
       chiffre exact. */
    ok(c.lectures <= P * 2,
       P + " clients demandant " + P + " UUID : " + c.lectures + " lectures (sans cache : " + (P * P) + ")");

    /* Et la reponse reste juste : un cache qui accelere en mentant serait
       pire que pas de cache du tout. */
    const r = await worker.fetch(relayReq("/v1/check", { uuids: joueurs }, null, { ip: "203.0.113.59" }), env, ctx);
    const d = await r.json();
    ok(d.count === P, "tous les joueurs presents sont bien rendus : " + d.count + "/" + P);
  }

  console.log("\n=== Un depart est visible tout de suite, pas dans dix secondes ===");
  {
    /* Le risque d'un cache : servir une reponse perimee. Ici la seule qui
       compte est « encore la alors qu'il est parti » — un joueur affiche
       en ligne apres avoir quitte. Le depart doit donc oublier l'entree
       en cache, pas seulement celle de KV. */
    const { env, mojang } = relaisNeuf();
    const [u] = uuidsDe("cc3", 1);
    const h = await annonceur(env, mojang, u, "Alice");

    await worker.fetch(relayReq("/v1/presence", {}, null, { ip: "203.0.113.60", headers: h }), env, ctx);

    let d = await (await worker.fetch(relayReq("/v1/check", { uuids: [u] }, null, { ip: "203.0.113.60" }), env, ctx)).json();
    ok(d.count === 1, "presente apres l'annonce");

    await worker.fetch(relayReq("/v1/presence?uuid=" + u, null, null, { method: "DELETE", ip: "203.0.113.60", headers: h }), env, ctx);

    d = await (await worker.fetch(relayReq("/v1/check", { uuids: [u] }, null, { ip: "203.0.113.60" }), env, ctx)).json();
    ok(d.count === 0, "absente immediatement apres le depart : " + d.count);
  }

  console.log("\n=== Une arrivee est visible tout de suite aussi ===");
  {
    /* L'autre sens : le cache a retenu « absent », puis le joueur arrive.
       Sans invalidation a l'annonce, il resterait invisible le temps du
       cache alors qu'il vient d'annoncer sa presence. */
    const { env, mojang } = relaisNeuf();
    const [u] = uuidsDe("dd4", 1);
    const h = await annonceur(env, mojang, u, "Bob");

    let d = await (await worker.fetch(relayReq("/v1/check", { uuids: [u] }, null, { ip: "203.0.113.61" }), env, ctx)).json();
    ok(d.count === 0, "absente avant toute annonce");

    await worker.fetch(relayReq("/v1/presence", {}, null, { ip: "203.0.113.61", headers: h }), env, ctx);

    d = await (await worker.fetch(relayReq("/v1/check", { uuids: [u] }, null, { ip: "203.0.113.61" }), env, ctx)).json();
    ok(d.count === 1, "presente immediatement apres l'annonce : " + d.count);
  }

  console.log("\n=== Une annonce sans serveur n'efface pas le serveur connu ===");
  {
    /* Le launcher et le mod annoncent la meme cle pendant toute la
       partie. Le launcher ne connait pas le serveur rejoint et envoie une
       chaine vide ; le mod le connait. Le dernier ecrivain gagnait, donc
       le champ valait ce que valait l'ordonnancement.

       Rien ne lit ce champ aujourd'hui : la consequence est nulle a ce
       jour. C'est precisement pourquoi il fallait le corriger maintenant
       — le jour ou quelque chose s'en servira, la panne sera muette et
       personne ne pensera a regarder ici. */
    const { env, mojang } = relaisNeuf();
    const [u] = uuidsDe("ee5", 1);
    const h = await annonceur(env, mojang, u, "Alice");

    // Le mod annonce le vrai serveur.
    await worker.fetch(relayReq("/v1/presence", { server: "mc.evergreen.fr" }, null, { ip: "203.0.113.62", headers: h }), env, ctx);
    // Le launcher repasse derriere, sans serveur.
    await worker.fetch(relayReq("/v1/presence", { server: "" }, null, { ip: "203.0.113.62", headers: h }), env, ctx);

    const brut = await env.PRESENCE.get("p:" + u);
    ok(JSON.parse(brut).server === "mc.evergreen.fr",
       "le serveur rapporte survit a l'annonce du launcher : " + JSON.parse(brut).server);

    /* Mais un vrai changement de serveur doit passer : conserver ne veut
       pas dire figer. */
    await worker.fetch(relayReq("/v1/presence", { server: "autre.serveur.net" }, null, { ip: "203.0.113.62", headers: h }), env, ctx);
    const apres = JSON.parse(await env.PRESENCE.get("p:" + u));
    ok(apres.server === "autre.serveur.net", "un changement reel est bien pris : " + apres.server);
  }

  console.log("\n=== Les cadences des deux annonceurs financent le quota ===");
  {
    /* Le cout ne se lit pas dans le relais seul : il depend de la cadence
       des deux annonceurs, qui vivent dans deux depots differents et deux
       langages differents. Rien ne les tient ensemble sinon ce test.

       On refait donc ici le calcul complet, a partir des vraies valeurs
       lues dans les vrais fichiers. */
    const fs = require("fs");
    const { RENEW_MS } = require("../core/ApiManager");
    const src = fs.readFileSync(path.join(ROOT,
      "mods-source/src/main/java/fr/evergreen/mods/EverGreenPresence.java"), "utf8");

    const annonceMod = Number(/ANNOUNCE_SEC = (\d+)/.exec(src)[1]);
    const refreshMod = Number(/REFRESH_SEC = (\d+)/.exec(src)[1]);
    const annonceLauncher = RENEW_MS / 1000;

    // Une ecriture par annonce, deux annonceurs, pendant une heure de jeu.
    const ecrituresParJoueurHeure = 3600 / annonceMod + 3600 / annonceLauncher;

    /* Le plan gratuit tient environ mille ecritures par jour. On exige
       au moins dix heures-joueur quotidiennes avant saturation : en
       dessous, le service tombe des le premier joueur regulier. */
    const heuresJoueur = 1000 / ecrituresParJoueurHeure;
    ok(heuresJoueur >= 10,
       "le quota d'ecritures tient " + heuresJoueur.toFixed(1) + " heures-joueur par jour ("
       + ecrituresParJoueurHeure.toFixed(0) + " ecritures/joueur-heure)");

    /* Cote lectures, le cache d'isolat casse la quadratique — mais il vit
       dans un isolat que Cloudflare recycle sans prevenir. La cadence de
       rafraichissement doit donc tenir SEULE, cache suppose absent : les
       deux protections doivent etre suffisantes separement, sinon on n'en
       a qu'une et on croit en avoir deux. */
    const P = 20;
    const lecturesParHeureSansCache = (3600 / refreshMod) * P * P;
    /* 20/12/2026 : le relais est en MySQL depuis le 06/12 (plus de quota KV) ;
       on garde seulement un garde-fou large (100 000/h) contre une cadence folle. */
    ok(lecturesParHeureSansCache <= 100000,
       "a " + P + " joueurs et sans cache, " + lecturesParHeureSansCache
       + " lectures/h — soit " + (100000 / lecturesParHeureSansCache).toFixed(1) + " h de quota");

    /* Et chaque annonceur doit rester nettement sous le TTL du relais,
       sinon le joueur clignote. */
    const ttl = Number(/PRESENCE_TTL_SEC = (\d+)/.exec(
      fs.readFileSync(path.join(ROOT, "tests/helpers/relais-reference.mjs"), "utf8"))[1]);
    ok(annonceMod * 2 <= ttl && annonceLauncher * 2 <= ttl,
       "les deux annonceurs tolerent une annonce perdue (mod " + annonceMod
       + " s, launcher " + annonceLauncher + " s, ttl " + ttl + " s)");
  }

  console.log("\n=== Ecreter ne doit rien couter : sinon l'inconnu paie avec NOTRE quota ===");
  {
    /* La faille que cette section fige, parce qu'elle etait reelle et
       qu'elle venait d'un correctif de securite precedent.
     *
     * L'ecretage tourne AVANT l'authentification — a raison : valider un
     * jeton coute un appel chez Mojang. Mais le compteur ecrivait alors
     * dans KV a chaque requete admise. Consequence, mesuree et non
     * supposee :
     *
     *     60 requetes/min admises  =  60 ecritures/min
     *     86 400 ecritures/jour depuis UNE adresse, SANS aucun identifiant
     *     contre 1 000 ecritures/jour de quota
     *
     * Le quota d'une journee entiere partait en dix-sept secondes, et une
     * fois KV en depassement le compteur echouait en OUVERT : l'ecretage
     * disparaissait au moment precis ou il servait. Un garde qui se paie
     * sur la ressource qu'il garde n'est pas un garde. */
    const { env } = relaisNeuf();

    /* Jeton volontairement inconnu de Mojang : c'est le scenario de
       l'attaquant, qui n'a rien a presenter. */
    for (let i = 0; i < 80; i++) {
      await worker.fetch(relayReq("/check-license", {}, "jeton-bidon", { ip: "198.51.100.90" }), env, ctx);
    }

    const c = env.PRESENCE._compte();
    ok(c.ecritures === 0,
       "quatre-vingts requetes non authentifiees n'ecrivent rien : " + c.ecritures);
    ok(env.PRESENCE._keys().filter((k) => k.startsWith("rl:")).length === 0,
       "aucun compteur de debit ne subsiste dans KV");

    /* Et l'ecretage fonctionne toujours : gratuit ne veut pas dire absent. */
    const r = await worker.fetch(relayReq("/check-license", {}, "jeton-bidon", { ip: "198.51.100.90" }), env, ctx);
    ok(r.status === 429, "au-dela du plafond, c'est bien un refus : " + r.status);
  }

  console.log("\n=== Frapper un jeton de presence ne coute aucune operation KV ===");
  {
    /* Premiere version : une ecriture par frappe, plus une lecture par
       annonce pour relire l'identite. Or l'annonce est la route au volume
       structurellement le plus eleve du relais — on payait en lectures la
       verification d'un jeton de soixante octets.
     *
     * Le jeton porte desormais son contenu et sa date de peremption, signes
     * par un secret qui ne quitte jamais le relais. */
    const { env, mojang } = relaisNeuf();
    const [u] = uuidsDe("ff6", 1);
    mojang.joueur("mj-frappe", u, "Alice");

    env.PRESENCE._remiseAZero();
    const r = await worker.fetch(
      relayReq("/v1/presence-token", {}, "mj-frappe", { ip: "203.0.113.70" }), env, ctx);
    const d = await r.json();

    ok(r.status === 200 && typeof d.token === "string" && d.token.length > 0,
       "la frappe delivre bien un jeton");

    /* Aucune cle « pt: » : le jeton n'existe nulle part au repos. C'est
       cela qui est fige ici. */
    ok(env.PRESENCE._keys().filter((k) => k.startsWith("pt:")).length === 0,
       "aucune empreinte de jeton n'est conservee au repos");

    /* L'unique operation restante est le cache d'identite Mojang (« id: »),
       ecrit une fois par jeton Microsoft et par tranche de cinq minutes.
     *
       Celle-la est saine, et la difference est la seule qui compte : elle
       exige un jeton Microsoft VALIDE. Un inconnu ne peut donc pas la
       declencher — le prix est borne par le nombre de comptes reels, pas
       par le debit d'un attaquant. Et ce qu'elle achete est plus rare
       qu'elle : un appel evite chez Mojang. */
    const c = env.PRESENCE._compte();
    const posees = env.PRESENCE._keys().filter((k) => k.startsWith("id:"));
    ok(c.ecritures === posees.length,
       "la seule ecriture est le cache d'identite Mojang : " + c.ecritures
       + " ecriture(s), " + posees.length + " cle(s) « id: »");
    ok(c.ecritures <= 1, "et il n'y en a qu'une : " + c.ecritures);

    /* Preuve que ce cout ne se repete pas : la frappe suivante, avec le
       meme jeton Microsoft, n'ecrit plus rien du tout. */
    env.PRESENCE._remiseAZero();
    await worker.fetch(
      relayReq("/v1/presence-token", {}, "mj-frappe", { ip: "203.0.113.70" }), env, ctx);
    ok(env.PRESENCE._compte().ecritures === 0,
       "une seconde frappe n'ecrit rien : " + env.PRESENCE._compte().ecritures);
  }

  console.log("\n=== Verifier un jeton de presence ne coute aucune lecture KV ===");
  {
    const { env, mojang } = relaisNeuf();
    const [u] = uuidsDe("aa7", 1);
    const h = await annonceur(env, mojang, u, "Alice");

    env.PRESENCE._remiseAZero();
    const r = await worker.fetch(
      relayReq("/v1/presence", { server: "mc.test" }, null, { ip: "203.0.113.71", headers: h }), env, ctx);
    ok(r.status === 200, "l'annonce est acceptee : " + r.status);

    const c = env.PRESENCE._compte();
    /* La seule lecture legitime est celle de l'entree de presence
       elle-meme, qui sert a la deduplication d'ecriture. Verifier
       l'identite, lui, ne demande plus rien. */
    ok(c.lectures <= 1,
       "au plus une lecture pour une annonce authentifiee : " + c.lectures);
    ok(c.ecritures === 1, "et toujours une seule ecriture : " + c.ecritures);
  }

  global.fetch = realFetch;

  console.log("\n--- Erreurs ---");
  console.log(fails === 0 ? "  aucune" : "  " + fails);
  if (fails > 0) process.exit(1);
})();
