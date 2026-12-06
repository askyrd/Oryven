"use strict";
const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { createFakeBase44 } = require("./helpers/fake-base44");
const { createFakeKv, createFakeMojang, createRelayFetch, relayReq } = require("./helpers/fake-relay");
const { buildCatalog } = require("../core/CosmeticCatalog");

/* Garde-fous du relais qui ne tiennent a aucune route en particulier :
   l'ecretage du debit, le verrou d'achat, et le cout d'une validation de
   jeton. Ils protegent la cle de service Base44, qui part a chaque appel. */

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const T_ALICE = "jeton-alice";
const ALICE = "11111111-1111-4111-8111-111111111111";

(async () => {
  const realFetch = global.fetch;

  const moduleRelais = await import(pathToFileURL(path.join(ROOT, "tests/helpers/relais-reference.mjs")).href);
  const worker = moduleRelais.default;

  /* La VRAIE classe de l'objet durable, pas une imitation : un faux qui
     reproduirait sa logique validerait la copie, pas le code livre. Le
     faux ci-dessous ne fournit que ce que Cloudflare fournit — un annuaire
     d'instances par nom — et laisse la classe faire son travail.

     Ce faux modelise fidelement la garantie qui nous interesse : une
     instance unique par joueur, et une prise qui ne comporte aucun `await`
     entre son controle et son ecriture. Dans la boucle d'evenements de
     Node, deux appels concurrents ne peuvent donc pas s'y entrelacer —
     exactement ce que Cloudflare garantit. */
  function annuaireObjetsDurables() {
    const instances = new Map();
    return {
      idFromName: (nom) => nom,
      get: (nom) => {
        if (!instances.has(nom)) instances.set(nom, new moduleRelais.WalletGate({}, {}));
        const objet = instances.get(nom);
        return { fetch: (url) => objet.fetch(new Request(url)) };
      },
    };
  }
  const ctx = { waitUntil: (p) => p };

  /* Chaque section repart d'un relais neuf : le compteur de debit et le
     cache d'identite vivent dans KV, et se traineraient d'une section a
     l'autre. */
  function relaisNeuf() {
    const fake = createFakeBase44();
    const mojang = createFakeMojang();
    mojang.joueur(T_ALICE, ALICE, "Alice");
    global.fetch = createRelayFetch(mojang, fake);
    return { fake, mojang, env: { BASE44_API_KEY: "test", PRESENCE_SECRET: "secret-de-presence-pour-les-tests", PRESENCE: createFakeKv() } };
  }

  console.log("\n=== Le debit des routes couteuses est ecrete par adresse ===");
  {
    /* Une route « couteuse » est une route qui consomme Base44 ou Mojang a
       chaque appel. Son ecretage passe par KV, avec un plafond serre.

       Ce test visait autrefois /v1/health. Cette route est depuis passee au
       compteur en memoire, au plafond bien plus large : le test continuait
       de passer sans rien mesurer du limiteur KV. On l'exerce donc sur une
       route reellement couteuse. */
    const { env } = relaisNeuf();
    let dernier = null;
    let refusA = 0;

    /* 70 requetes depuis la meme adresse, pour un plafond de 60 par minute. */
    for (let i = 0; i < 70; i++) {
      dernier = await worker.fetch(relayReq("/check-license", {}, T_ALICE, { ip: "198.51.100.7" }), env, ctx);
      if (dernier.status === 429) refusA++;
    }
    ok(refusA > 0, "au-dela du plafond, les requetes sont refusees : " + refusA + " refus sur 70");
    ok(dernier.status === 429, "la derniere est bien refusee");

    const d = await dernier.json();
    ok(d.error === "trop_de_requetes", "motif explicite : " + d.error);

    /* Une autre adresse n'est pas penalisee par la premiere : sans cela, un
       seul joueur bruyant mettrait tout le monde dehors. */
    const autre = await worker.fetch(relayReq("/check-license", {}, T_ALICE, { ip: "198.51.100.8" }), env, ctx);
    ok(autre.status === 200, "une autre adresse passe toujours : " + autre.status);
  }

  console.log("\n=== Les routes de lecture sont ecretees sans ecrire dans KV ===");
  {
    /* Pourquoi deux limiteurs.

       Le plan gratuit de Workers KV plafonne les ECRITURES autour de mille
       par jour. Or le limiteur KV ecrit a chaque requete admise. Sur
       /v1/check — que le mod interroge toutes les vingt secondes — cela
       faisait 180 ecritures par joueur et par heure rien qu'en comptage :
       le quota d'une journee entiere partait en six heures de jeu a un
       seul joueur, et le relais tombait pour tout le monde. Le compteur
       coutait plus cher que l'abus qu'il devait contenir.

       Ces deux routes ne touchent ni Base44 ni Mojang : les abuser ne coute
       que du temps processeur, deja facture par Cloudflare. Un compteur en
       memoire d'isolat suffit — imparfait (il se remet a zero quand
       l'isolat est recycle, et chaque isolat compte de son cote), mais il
       ecrete la rafale, et surtout il n'ecrit rien. */
    const { env } = relaisNeuf();

    for (let i = 0; i < 100; i++) {
      await worker.fetch(relayReq("/v1/health", {}, null, { method: "GET", ip: "198.51.100.20" }), env, ctx);
    }
    ok(env.PRESENCE._keys().filter((k) => k.startsWith("rl:")).length === 0,
       "cent lectures n'ont produit aucun compteur dans KV");

    /* Le plafond memoire reste un plafond : au-dela, la rafale est refusee.
       On depasse volontairement les 240 admises par fenetre. */
    let refus = 0;
    let dernier = null;
    for (let i = 0; i < 260; i++) {
      dernier = await worker.fetch(relayReq("/v1/health", {}, null, { method: "GET", ip: "198.51.100.21" }), env, ctx);
      if (dernier.status === 429) refus++;
    }
    ok(refus > 0, "une rafale finit quand meme par etre refusee : " + refus + " refus sur 260");
    ok((await dernier.json()).error === "trop_de_requetes", "avec le meme motif explicite");

    /* Meme au-dela du plafond, aucune ecriture : c'etait tout l'objet du
       changement. Un refus qui ecrit coute autant qu'une admission. */
    ok(env.PRESENCE._keys().filter((k) => k.startsWith("rl:")).length === 0,
       "les refus non plus n'ecrivent pas dans KV");

    /* Et l'isolement par adresse tient aussi ici. */
    const autre = await worker.fetch(relayReq("/v1/health", {}, null, { method: "GET", ip: "198.51.100.22" }), env, ctx);
    ok(autre.status === 200, "une adresse voisine n'est pas emportee : " + autre.status);
  }

  console.log("\n=== L'ecretage precede la validation du jeton ===");
  {
    /* Valider un jeton coute un appel chez Mojang. Une rafale ne doit pas
       pouvoir le declencher en boucle : le refus doit tomber avant. */
    const { env, mojang } = relaisNeuf();
    let appelsMojang = 0;
    const vraiTry = mojang.tryFetch.bind(mojang);
    mojang.tryFetch = async (url, opts) => {
      const r = await vraiTry(url, opts);
      if (r) appelsMojang++;
      return r;
    };

    for (let i = 0; i < 70; i++) {
      await worker.fetch(relayReq("/wallet/get", {}, "jeton-inconnu-" + i, { ip: "198.51.100.9" }), env, ctx);
    }
    ok(appelsMojang <= 60,
       "Mojang n'est pas interroge au-dela du plafond : " + appelsMojang + " appels pour 70 requetes");
  }

  console.log("\n=== Le jeton n'est valide qu'une fois, puis mis en cache ===");
  {
    const { env, mojang } = relaisNeuf();
    let appelsMojang = 0;
    const vraiTry = mojang.tryFetch.bind(mojang);
    mojang.tryFetch = async (url, opts) => {
      const r = await vraiTry(url, opts);
      if (r) appelsMojang++;
      return r;
    };

    for (let i = 0; i < 5; i++) {
      await worker.fetch(relayReq("/wallet/get", {}, T_ALICE, { ip: "198.51.100.10" }), env, ctx);
    }
    ok(appelsMojang === 1, "cinq requetes, une seule validation : " + appelsMojang);

    const cles = env.PRESENCE._keys().filter((k) => k.startsWith("id:"));
    ok(cles.length === 1, "une seule entree de cache d'identite");
    ok(!cles[0].includes(T_ALICE),
       "le jeton n'apparait pas en clair dans la cle : " + cles[0].slice(0, 16) + "...");
  }

  console.log("\n=== Le verrou serialise les achats d'un meme joueur ===");
  {
    const { env, fake } = relaisNeuf();
    /* Deux pieces distinctes. Le solde couvre la plus chere des deux, mais
       jamais les deux ensemble : une seule doit pouvoir partir. */
    const paire = buildCatalog().slice().sort((a, b) => a.price - b.price).slice(0, 2);
    const [cheap, autre] = paire;
    const budget = Math.max(cheap.price, autre.price);

    await worker.fetch(relayReq("/wallet/get", {}, T_ALICE, { ip: "198.51.100.11" }), env, ctx);
    const w = [...fake.entities.PlayerWallet.values()].find((x) => x.user_id === ALICE);
    w.coins = budget;

    /* Sans verrou, les deux requetes lisaient le meme solde, passaient toutes
       deux le controle et ecrivaient toutes deux : deux pieces pour le prix
       d'une. */
    const [r1, r2] = await Promise.all([
      worker.fetch(relayReq("/shop/buy", { cosmetic_id: cheap.id }, T_ALICE, { ip: "198.51.100.11" }), env, ctx),
      worker.fetch(relayReq("/shop/buy", { cosmetic_id: autre.id }, T_ALICE, { ip: "198.51.100.11" }), env, ctx),
    ]);
    const [d1, d2] = [await r1.json(), await r2.json()];

    const reussis = [d1, d2].filter((d) => d.ok === true).length;
    ok(reussis === 1, "un seul des deux achats simultanes aboutit : " + reussis);

    const refuse = [d1, d2].find((d) => d.ok !== true);
    ok(refuse.error === "achat_en_cours" || refuse.error === "solde_insuffisant",
       "l'autre est refuse pour un motif attendu : " + refuse.error);

    const apres = [...fake.entities.PlayerWallet.values()].find((x) => x.user_id === ALICE);
    ok(apres.coins >= 0, "le solde ne devient jamais negatif : " + apres.coins);

    const possedees = [...(fake.entities.PlayerCosmetic || new Map()).values()]
      .filter((c) => c.user_id === ALICE);
    ok(possedees.length === 1, "une seule piece attribuee : " + possedees.length);
  }

  console.log("\n=== Le verrou se libere apres l'achat ===");
  {
    const { env, fake } = relaisNeuf();
    const paire = buildCatalog().slice().sort((a, b) => a.price - b.price).slice(0, 2);
    const [cheap, autre] = paire;

    await worker.fetch(relayReq("/wallet/get", {}, T_ALICE, { ip: "198.51.100.12" }), env, ctx);
    const w = [...fake.entities.PlayerWallet.values()].find((x) => x.user_id === ALICE);
    w.coins = cheap.price + autre.price;

    const r1 = await worker.fetch(relayReq("/shop/buy", { cosmetic_id: cheap.id }, T_ALICE, { ip: "198.51.100.12" }), env, ctx);
    ok((await r1.json()).ok === true, "premier achat reussi");

    ok(env.PRESENCE._keys().filter((k) => k.startsWith("buy:")).length === 0,
       "aucun verrou ne subsiste apres l'achat");

    const r2 = await worker.fetch(relayReq("/shop/buy", { cosmetic_id: autre.id }, T_ALICE, { ip: "198.51.100.12" }), env, ctx);
    ok((await r2.json()).ok === true, "un achat suivant n'est pas bloque par le verrou precedent");
  }

  console.log("\n=== Un achat concurrent d'un versement ne perd pas le debit ===");
  {
    /* Le verrou ne couvrait que /shop/buy. Or trois routes ecrivent le
       portefeuille en lire-modifier-ecrire : l'achat, le code promo et le
       versement de temps de jeu. Serialiser les achats entre eux laissait
       donc passer le croisement le plus facile a declencher — un achat
       contre un versement, depuis un seul client, sans avoir a viser deux
       centres de donnees.

       Le versement lit le solde AVANT le debit puis ecrit son propre total :
       le debit est efface, la piece reste acquise. Une piece gratuite.

       L'invariant teste ici ne suppose aucun ordre : quel que soit celui qui
       l'emporte, aucune piece de monnaie ne doit etre creee ni detruite. */
    const { env, fake } = relaisNeuf();
    const piece = buildCatalog().slice().sort((a, b) => a.price - b.price)[0];

    await worker.fetch(relayReq("/wallet/get", {}, T_ALICE, { ip: "198.51.100.13" }), env, ctx);

    /* Le faux Base44 repond en memoire, donc instantanement : les deux
       requetes s'executeraient l'une apres l'autre et la course ne se
       produirait jamais. Sans cette latence, le test affirmait l'invariant
       sans rien demontrer — il passait aussi bien avec le verrou que sans.
       Un aller-retour reseau dure des millisecondes ; on en simule un. */
    const sansLatence = global.fetch;
    global.fetch = async (...args) => {
      await new Promise((r) => setTimeout(r, 5));
      return sansLatence(...args);
    };

    const w = [...fake.entities.PlayerWallet.values()].find((x) => x.user_id === ALICE);
    w.coins = piece.price;                    // juste de quoi acheter
    w.last_claim_at = new Date(Date.now() - 3600000).toISOString();  // une heure due

    const [rBuy, rClaim] = await Promise.all([
      worker.fetch(relayReq("/shop/buy", { cosmetic_id: piece.id }, T_ALICE, { ip: "198.51.100.13" }), env, ctx),
      worker.fetch(relayReq("/wallet/claim-playtime", { played_ms: 3600000 }, T_ALICE, { ip: "198.51.100.13" }), env, ctx),
    ]);
    const dBuy = await rBuy.json();
    const dClaim = await rClaim.json();

    const achete = dBuy.ok === true;
    const verse = (dClaim.ok === true && Number(dClaim.credited)) || 0;

    const apres = [...fake.entities.PlayerWallet.values()].find((x) => x.user_id === ALICE);
    const attendu = piece.price - (achete ? piece.price : 0) + verse;

    ok(apres.coins === attendu,
       "solde coherent avec ce qui s'est reellement passe : "
       + apres.coins + " (attendu " + attendu + " — achat "
       + (achete ? "oui" : "non") + ", verse " + verse + ")");

    const possedees = [...(fake.entities.PlayerCosmetic || new Map()).values()]
      .filter((c) => c.user_id === ALICE);
    ok(!(achete && apres.coins >= piece.price + verse),
       "une piece acquise n'a jamais laisse le solde d'avant l'achat");
    ok(possedees.length <= 1, "au plus une piece attribuee : " + possedees.length);
    ok(apres.coins >= 0, "le solde ne devient jamais negatif : " + apres.coins);

    global.fetch = sansLatence;
  }

  console.log("\n=== L'objet durable serialise vraiment, la ou KV laissait passer ===");
  {
    /* Meme scenario que la section precedente, mais avec le binding pose :
       c'est le chemin qui tournera en production une fois la migration
       jouee. On verifie qu'il donne le meme invariant — et qu'il refuse
       explicitement, plutot que de laisser filer. */
    const { env, fake } = relaisNeuf();
    env.WALLET_GATE = annuaireObjetsDurables();

    const piece = buildCatalog().slice().sort((a, b) => a.price - b.price)[0];

    await worker.fetch(relayReq("/wallet/get", {}, T_ALICE, { ip: "198.51.100.14" }), env, ctx);
    const w = [...fake.entities.PlayerWallet.values()].find((x) => x.user_id === ALICE);
    w.coins = piece.price;
    w.last_claim_at = new Date(Date.now() - 3600000).toISOString();

    const sansLatence = global.fetch;
    global.fetch = async (...args) => {
      await new Promise((r) => setTimeout(r, 5));
      return sansLatence(...args);
    };

    const [rBuy, rClaim] = await Promise.all([
      worker.fetch(relayReq("/shop/buy", { cosmetic_id: piece.id }, T_ALICE, { ip: "198.51.100.14" }), env, ctx),
      worker.fetch(relayReq("/wallet/claim-playtime", { played_ms: 3600000 }, T_ALICE, { ip: "198.51.100.14" }), env, ctx),
    ]);
    const dBuy = await rBuy.json();
    const dClaim = await rClaim.json();
    global.fetch = sansLatence;

    const achete = dBuy.ok === true;
    const verse = (dClaim.ok === true && Number(dClaim.credited)) || 0;
    const apres = [...fake.entities.PlayerWallet.values()].find((x) => x.user_id === ALICE);

    ok(apres.coins === piece.price - (achete ? piece.price : 0) + verse,
       "aucune piece de monnaie creee ni detruite : " + apres.coins);

    const refuse = [dBuy, dClaim].find((d) => d.ok !== true);
    ok(refuse && refuse.error === "operation_en_cours",
       "la seconde est refusee par le verrou, pas laissee passer : "
       + (refuse && refuse.error));
  }

  console.log("\n=== Le verrou strict se libere, et n'immobilise pas un joueur ===");
  {
    const { env, fake } = relaisNeuf();
    env.WALLET_GATE = annuaireObjetsDurables();

    const paire = buildCatalog().slice().sort((a, b) => a.price - b.price).slice(0, 2);
    await worker.fetch(relayReq("/wallet/get", {}, T_ALICE, { ip: "198.51.100.15" }), env, ctx);
    const w = [...fake.entities.PlayerWallet.values()].find((x) => x.user_id === ALICE);
    w.coins = paire[0].price + paire[1].price;

    /* Deux achats a la SUITE. Si la remise du verrou etait oubliee, le
       second serait refuse — le joueur ne pourrait plus jamais rien
       acheter jusqu'au delai d'abandon. */
    const r1 = await worker.fetch(relayReq("/shop/buy", { cosmetic_id: paire[0].id }, T_ALICE, { ip: "198.51.100.15" }), env, ctx);
    ok((await r1.json()).ok === true, "premier achat reussi");
    const r2 = await worker.fetch(relayReq("/shop/buy", { cosmetic_id: paire[1].id }, T_ALICE, { ip: "198.51.100.15" }), env, ctx);
    ok((await r2.json()).ok === true, "le second n'est pas bloque par le verrou du premier");

    /* Un autre joueur a son propre objet : le verrou est par joueur, pas
       global. Sans cela, un achat en cours gelerait toute la boutique. */
    const porte = env.WALLET_GATE;
    const a = await porte.get(porte.idFromName("joueur-a")).fetch("https://g/prendre");
    const b = await porte.get(porte.idFromName("joueur-b")).fetch("https://g/prendre");
    ok(a.status === 200 && b.status === 200,
       "deux joueurs differents prennent leur verrou en meme temps");
  }

  console.log("\n=== Une licence a la date illisible est refusee, pas accordee ===");
  {
    const { env, fake } = relaisNeuf();

    fake.seed("LicenceJoueur", {
      minecraft_uuid: ALICE, pseudo: "Alice", licence: "MembreEverGreen",
      actif: true, date_expiration: "2020-01-01T00:00:00Z",   // deja un horodatage complet
    });

    const r = await worker.fetch(relayReq("/check-license", {}, T_ALICE, { ip: "198.51.100.13" }), env, ctx);
    const d = await r.json();
    ok(d.ok === true, "la verification aboutit");
    ok(d.licensed === false,
       "une date deja expiree reste expiree malgre le format inattendu : licensed=" + d.licensed);
  }

  console.log("\n=== Une licence sans date d'expiration reste valable ===");
  {
    const { env, fake } = relaisNeuf();
    fake.seed("LicenceJoueur", {
      minecraft_uuid: ALICE, pseudo: "Alice", licence: "MembreEverGreen",
      actif: true, date_expiration: "",
    });

    const r = await worker.fetch(relayReq("/check-license", {}, T_ALICE, { ip: "198.51.100.14" }), env, ctx);
    const d = await r.json();
    ok(d.licensed === true, "vide = sans limite, le contrat est respecte : licensed=" + d.licensed);
  }

  console.log("\n=== Le journal de connexion porte l'identite du jeton ===");
  {
    const { env, fake } = relaisNeuf();
    fake.seed("LicenceJoueur", {
      minecraft_uuid: ALICE, pseudo: "Alice", licence: "MembreEverGreen", actif: true,
    });

    /* Tentative d'empoisonnement : on declare le pseudo d'un autre joueur
       pour detourner la resolution des demandes d'ami. */
    await worker.fetch(relayReq("/check-license",
      { uuid: "99999999-9999-4999-8999-999999999999", pseudo: "Victime" },
      T_ALICE, { ip: "198.51.100.15" }), env, ctx);

    const journal = [...fake.entities.JournalConnexion.values()];
    ok(journal.length === 1, "une entree ecrite : " + journal.length);
    ok(journal[0].minecraft_uuid === ALICE && journal[0].pseudo === "Alice",
       "l'entree porte l'identite du jeton, pas celle declaree : "
       + journal[0].pseudo + " / " + journal[0].minecraft_uuid.slice(0, 8));
  }

  global.fetch = realFetch;

  console.log("\n--- Erreurs ---");
  console.log(fails === 0 ? "  aucune" : "  " + fails);
  if (fails > 0) process.exit(1);
})();
