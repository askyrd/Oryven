"use strict";

/* La preuve d'identite qui ne passe plus par Mojang.
 *
 * Depuis le 13/09/2026, un pare-feu en facade de Mojang rend 403 et une page
 * HTML a toute requete venue d'un Worker Cloudflare : le relais ne peut plus
 * valider un jeton Minecraft en le presentant a `/minecraft/profile`. La
 * sonde /v1/joignable montre que TOUS les hotes d'authentification sont
 * concernes, ce qui condamne aussi le protocole join/hasJoined.
 *
 * Le remplacement : le launcher, lui, joint Mojang. Il obtient un certificat
 * — une paire de cles plus la signature de Mojang attestant que la cle
 * publique appartient a un UUID — et signe un defi du relais. Le relais
 * verifie les deux signatures avec des cles publiques embarquees, sans un
 * seul appel sortant.
 *
 * Ce que ce fichier protege, et qu'aucun test ne pourrait deduire du code :
 * la construction EXACTE de la charge signee par Mojang. Elle a ete
 * retrouvee experimentalement contre une vraie signature, pas lue dans une
 * documentation. Une refonte qui inverserait deux champs produirait un
 * relais refusant tout le monde, sans autre symptome qu'un refus.
 *
 * Les certificats sont ici fabriques avec une cle de test, pas celle de
 * Mojang — la sienne n'appartient qu'a elle. C'est tout l'objet de la
 * surcharge d'environnement du Worker : sans la capacite de SIGNER, un test
 * ne saurait verifier que des refus, et laisserait passer un relais qui
 * refuse aussi les gens honnetes. Le premier cas teste est donc une
 * acceptation.
 */

const crypto = require("crypto");
const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { createFakeKv, relayReq } = require("./helpers/fake-relay");
const CertificatMojang = require("../core/CertificatMojang");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB   = "22222222-2222-4222-8222-222222222222";

/* --- Une autorite de test qui joue le role de Mojang --------------- */

function autorite() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  return {
    priv: privateKey,
    /* Base64 SPKI, exactement la forme sous laquelle Mojang publie ses
       cles sur /publickeys. */
    pubB64: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
  };
}

function joueur() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const der = publicKey.export({ type: "spki", format: "der" });
  return {
    priv: privateKey,
    der,
    /* Mojang etiquette « RSA PUBLIC KEY » un contenu qui est du SPKI. On
       reproduit ce travers : le code doit le supporter, c'est ce qu'il
       recevra vraiment. */
    pem: "-----BEGIN RSA PUBLIC KEY-----\n"
       + der.toString("base64").replace(/(.{64})/g, "$1\n").replace(/\n$/, "")
       + "\n-----END RSA PUBLIC KEY-----\n",
  };
}

/** Signe comme Mojang : uuid(16) ++ expiration(8, gros-boutien) ++ DER, SHA-1. */
function certifier(ca, uuid, derCle, expireMs) {
  const charge = Buffer.from(CertificatMojang.chargeSigneeV2(uuid, expireMs, derCle));
  const s = crypto.createSign("RSA-SHA1");
  s.update(charge);
  return s.sign(ca.priv, "base64");
}

/** Propriete « textures » signee : lie l'UUID au pseudo. */
function profilSigne(ca, uuid, nom) {
  const value = Buffer.from(JSON.stringify({
    profileId: String(uuid).replace(/-/g, ""),
    profileName: nom,
  })).toString("base64");
  const s = crypto.createSign("RSA-SHA1");
  s.update(value);
  return { value, signature: s.sign(ca.priv, "base64") };
}

function signerDefi(j, defi) {
  const s = crypto.createSign("RSA-SHA256");
  s.update(defi);
  return s.sign(j.priv, "base64");
}

(async () => {
  const moduleRelais = await import(pathToFileURL(path.join(ROOT, "tests/helpers/relais-reference.mjs")).href);
  const worker = moduleRelais.default;
  const ctx = { waitUntil: (p) => p };

  const CA = autorite();

  function env() {
    return {
      BASE44_API_KEY: "test",
      PRESENCE_SECRET: "secret-de-presence-pour-les-tests",
      PRESENCE: createFakeKv(),
      CLES_CERTIFICAT_MOJANG: [CA.pubB64],
      CLES_PROFIL_MOJANG: [CA.pubB64],
    };
  }

  /* Une adresse neuve a chaque appel.
   *
   * Le compteur d'ecretage est en memoire du module et vit donc pour tout
   * le fichier, `env()` neuf ou pas. Les routes de preuve ont desormais leur
   * propre plafond, volontairement serre (voir RATE_MAX_PREUVE) : sans
   * adresse distincte, les blocs finiraient par se limiter les uns les
   * autres et le fichier echouerait pour une raison sans rapport avec ce
   * qu'il verifie. Le helper prevoyait deja le cas.
   *
   * L'ecretage lui-meme est teste plus bas, exprès et depuis une seule
   * adresse. */
  let compteurIp = 0;
  const adresse = () => "198.51.100." + (compteurIp++ % 250 + 2);

  async function demanderDefi(e) {
    const r = await worker.fetch(relayReq("/v1/defi", {}, null, { ip: adresse() }), e, ctx);
    return (await r.json()).defi;
  }

  /** Presente une preuve, depuis une adresse neuve. */
  function poster(e, corps) {
    return worker.fetch(relayReq("/v1/session", corps, null, { ip: adresse() }), e, ctx);
  }

  function preuve(j, uuid, nom, defi, expireMs) {
    return {
      defi,
      uuid,
      expiresAt: new Date(expireMs).toISOString(),
      publicKey: j.pem,
      signatureMojang: certifier(CA, uuid, j.der, expireMs),
      signatureDefi: signerDefi(j, defi),
      profil: profilSigne(CA, uuid, nom),
    };
  }

  const DEMAIN = Date.now() + 24 * 3600 * 1000;

  /* ---------------------------------------------------------------- */
  console.log("\n=== Une preuve honnete est acceptee ===");
  let jetonValide = null;
  {
    const e = env();
    const j = joueur();
    const defi = await demanderDefi(e);

    /* Le defi etait un alea de 32 octets RANGE EN KV. Il se porte desormais
       lui-meme : alea, expiration, et HMAC de l'ensemble — voir
       frapperDefi() et le paragraphe qui explique pourquoi. */
    ok(/^d1\.[A-Za-z0-9_-]+\.[0-9a-f]{64}$/.test(defi || ""),
       "le defi est signe et se porte lui-meme : " + String(defi).slice(0, 24) + "…");

    const r = await poster(e, preuve(j, ALICE, "Alice", defi, DEMAIN));
    const d = await r.json();
    ok(r.status === 200 && d.ok === true, "la session est delivree (HTTP " + r.status
       + (d.motif ? ", motif " + d.motif : "") + ")");
    ok(d.uuid === ALICE, "et elle porte l'UUID prouve");
    ok(d.name === "Alice", "et le pseudo authentifie par le profil signe");
    ok(typeof d.token === "string" && d.token.startsWith("ss1."),
       "le jeton porte son prefixe de version");
    jetonValide = d.token;

    /* Le jeton doit ensuite valoir identite sur les routes ordinaires. */
    const suite = await worker.fetch(relayReq("/check-license", {}, jetonValide), e, ctx);
    ok(suite.status !== 401 && suite.status !== 503,
       "et il est accepte par les routes authentifiees (HTTP " + suite.status + ")");
  }

  /* ---------------------------------------------------------------- */
  console.log("\n=== On ne peut pas reclamer l'UUID d'un autre ===");
  {
    const e = env();
    const j = joueur();
    const defi = await demanderDefi(e);

    /* Certificat honnete d'Alice, presente sous l'UUID de Bob. */
    const p = preuve(j, ALICE, "Alice", defi, DEMAIN);
    p.uuid = BOB;

    const r = await poster(e, p);
    const d = await r.json();
    ok(r.status === 401, "refuse");
    ok(d.motif === "signature_mojang_invalide",
       "et le motif nomme la signature, pas autre chose (" + d.motif + ")");
  }

  console.log("\n=== On ne peut pas emprunter le pseudo d'un autre ===");
  {
    const e = env();
    const j = joueur();
    const defi = await demanderDefi(e);

    /* Preuve honnete d'Alice, mais accompagnee du profil signe de Bob :
       la signature du profil est authentique, seul son proprietaire differe. */
    const p = preuve(j, ALICE, "Alice", defi, DEMAIN);
    p.profil = profilSigne(CA, BOB, "Bob");

    const r = await poster(e, p);
    const d = await r.json();
    ok(r.status === 401 && d.motif === "profil_d_un_autre_compte",
       "refuse : le profil signe ne porte pas l'UUID prouve (" + d.motif + ")");
  }

  console.log("\n=== Sans la cle privee, le certificat ne sert a rien ===");
  {
    const e = env();
    const vrai = joueur();
    const voleur = joueur();
    const defi = await demanderDefi(e);

    /* Le certificat d'Alice a fuite ; le voleur le rejoue mais ne peut pas
       signer le defi avec la cle privee correspondante. */
    const p = preuve(vrai, ALICE, "Alice", defi, DEMAIN);
    p.signatureDefi = signerDefi(voleur, defi);

    const r = await poster(e, p);
    const d = await r.json();
    ok(r.status === 401 && d.motif === "defi_mal_signe",
       "refuse : la possession n'est pas prouvee (" + d.motif + ")");
  }

  console.log("\n=== Un defi ne sert qu'une fois ===");
  {
    const e = env();
    const j = joueur();
    const defi = await demanderDefi(e);
    const p = preuve(j, ALICE, "Alice", defi, DEMAIN);

    const un = await poster(e, p);
    ok(un.status === 200, "la premiere presentation passe");

    const deux = await poster(e, p);
    const d = await deux.json();
    ok(deux.status === 401 && d.error === "defi_deja_utilise",
       "la seconde est refusee — sans quoi une preuve interceptee serait rejouable");
  }

  /* ---------------------------------------------------------------- */
  console.log("\n=== Demander un defi ne coute RIEN, et c'est le sujet ===");
  {
    /* Le defi etait ecrit en KV a chaque demande, sur une route ouverte.
     *
     * Le relais explique pourtant lui-meme, a propos du compteur
     * d'ecretage, pourquoi c'est « la faille la plus grave » : une ecriture
     * declenchable sans identifiant epuise en quelques secondes le quota de
     * mille ecritures par jour du plan gratuit. Et KV sature, plus aucun
     * defi ne s'enregistre — donc plus personne ne peut se connecter. Un
     * inconnu fermait l'authentification de tous les joueurs.
     *
     * Le raisonnement qui l'avait laissee passer est reste ecrit dans la
     * table des routes : « elles ne touchent pas Base44, d'ou le plafond
     * large ». Vrai, et a cote du sujet — la ressource rare etait KV.
     *
     * Ce test compte les operations. C'est la seule facon de le voir : la
     * route repondait 200, le defi etait valide, tout allait bien. */
    const e = env();
    e.PRESENCE._remiseAZero();

    for (let i = 0; i < 15; i++) await demanderDefi(e);

    const c = e.PRESENCE._compte();
    ok(c.ecritures === 0,
       "quinze defis, zero ecriture KV (avant : quinze) — " + c.ecritures);
    ok(c.lectures === 0, "et zero lecture : " + c.lectures);
    ok(e.PRESENCE._size() === 0, "rien n'est retenu : " + e.PRESENCE._size() + " cle(s)");
  }

  /* ---------------------------------------------------------------- */
  console.log("\n=== Une ecriture exige une preuve complete ===");
  {
    /* Le non-rejeu a toujours besoin de KV. Ce qui change, c'est QUAND :
       apres les deux verifications de signature, qui ne coutent que du temps
       processeur. Il faut donc un certificat Mojang valide et la cle privee
       qui va avec pour provoquer une seule ecriture. */
    const e = env();
    const j = joueur();

    /* Une preuve refusee ne doit rien ecrire. On presente un certificat
       signe par une autre autorite que celle que le relais reconnait. */
    const imposteur = autorite();
    const defiA = await demanderDefi(e);
    e.PRESENCE._remiseAZero();

    const faux = preuve(j, ALICE, "Alice", defiA, DEMAIN);
    faux.signatureMojang = certifier(imposteur, ALICE, j.der, DEMAIN);
    const rf = await poster(e, faux);

    ok(rf.status === 401, "la preuve forgee est refusee");
    ok(e.PRESENCE._compte().ecritures === 0,
       "et n'a rien ecrit : " + e.PRESENCE._compte().ecritures);

    /* Une preuve honnete en ecrit exactement une : la marque de non-rejeu. */
    const defiB = await demanderDefi(e);
    e.PRESENCE._remiseAZero();

    const bonne = await poster(e, preuve(j, ALICE, "Alice", defiB, DEMAIN));

    ok(bonne.status === 200, "la preuve honnete passe");
    ok(e.PRESENCE._compte().ecritures === 1,
       "une seule ecriture, la marque de non-rejeu : "
       + e.PRESENCE._compte().ecritures);
  }

  /* ---------------------------------------------------------------- */
  console.log("\n=== Un defi perime est refuse, sans rien demander a KV ===");
  {
    const e = env();
    const j = joueur();

    /* On frappe un defi deja expire avec le meme secret que le relais : la
       signature est authentique, seule la date ne l'est plus. C'est le cas
       qu'un simple controle de signature laisserait passer. */
    const { frapperDefi } = moduleRelais;
    const perime = await frapperDefi(
      "secret-de-presence-pour-les-tests", Date.now() - 1000);

    e.PRESENCE._remiseAZero();
    const r = await poster(e, preuve(j, ALICE, "Alice", perime, DEMAIN));
    const d = await r.json();

    ok(r.status === 401 && d.error === "defi_inconnu_ou_expire",
       "refuse : un defi expire ne vaut plus, meme signe par nous");
    ok(e.PRESENCE._compte().ecritures === 0, "et sans une ecriture");
  }

  console.log("\n=== Un defi invente n'ouvre rien ===");
  {
    const e = env();
    const j = joueur();
    const defi = "d1." + "A".repeat(20) + "." + "f".repeat(64);
    const r = await poster(e, preuve(j, ALICE, "Alice", defi, DEMAIN));
    const d = await r.json();
    ok(r.status === 401 && d.error === "defi_inconnu_ou_expire",
       "refuse : le defi doit venir de nous");
  }

  console.log("\n=== Un certificat perime ne vaut plus ===");
  {
    const e = env();
    const j = joueur();
    const defi = await demanderDefi(e);
    const HIER = Date.now() - 24 * 3600 * 1000;

    const r = await poster(e, preuve(j, ALICE, "Alice", defi, HIER));
    const d = await r.json();
    ok(r.status === 401 && d.motif === "certificat_expire",
       "refuse, et le motif le dit (" + d.motif + ")");
  }

  console.log("\n=== Le jeton de session ne se bricole pas ===");
  {
    const e = env();
    const faux = [
      ["ss1.charge-inventee.aaaa", "charge sans signature valable"],
      ["ss1." + "a".repeat(20) + "." + "0".repeat(64), "signature de la bonne forme mais fausse"],
      ["pt1.x.y", "un jeton de presence resservi comme session"],
    ];
    /* On COMPTE les sorties reseau pendant ce bloc.
     *
     * Sans ce compteur, l'assertion « -> 401 » passait pour la mauvaise
     * raison. Le repartiteur traitait tout ce qui n'est pas « ss1. » comme
     * un jeton d'acces Mojang : « pt1.x.y » partait donc interroger
     * Mojang, et le 401 observe etait le VERDICT DE MOJANG, non un garde
     * anti-falsification.
     *
     * Le test passait donc en integration continue, ou la sortie reseau
     * fonctionne, et rougissait sur une machine sans reseau — avec un 503
     * « verification_indisponible », c'est-a-dire « reessayez plus tard »
     * pour un jeton qui ne pourra jamais etre valide.
     *
     * Un jeton impossible ne doit RIEN couter : ni appel amont, ni
     * dependance a sa disponibilite. Le compteur rend la difference
     * visible, et la rend la meme partout. */
    const vraiFetch = globalThis.fetch;
    let sorties = 0;
    globalThis.fetch = (...a) => { sorties++; return vraiFetch(...a); };
    try {
      for (const [jeton, quoi] of faux) {
        const r = await worker.fetch(relayReq("/check-license", {}, jeton), e, ctx);
        ok(r.status === 401, quoi + " -> 401");
      }
    } finally {
      globalThis.fetch = vraiFetch;
    }
    ok(sorties === 0,
       "aucun appel amont pour un jeton impossible (" + sorties + ")");
  }

  console.log("\n=== Les routes de preuve ont leur propre plafond ===");
  {
    /* Elles portaient `lecture: true` — le plafond large, 240 par minute —
       au motif qu'elles ne touchent ni Base44 ni Mojang. C'est exact, et
       c'etait la mauvaise ressource : `/v1/session` ecrit en KV, dont le
       plan gratuit n'offre que mille ecritures par jour.

       Vingt par minute reste large pour un usage reel : un launcher demande
       un defi UNE fois par session de relais, dont la duree est de douze
       heures. */
    const e = env();
    const fixe = "198.51.100.251";

    let dernier = null;
    for (let i = 0; i < 40; i++) {
      dernier = await worker.fetch(relayReq("/v1/defi", {}, null, { ip: fixe }), e, ctx);
    }

    ok(dernier.status === 429,
       "quarante demandes depuis une adresse : ecretees (HTTP " + dernier.status + ")");

    const d = await dernier.json();
    ok(d.error === "trop_de_requetes", "et le motif le dit : " + d.error);

    /* Le plafond ne doit pas etre celui des lectures : a 240, il aurait
       fallu quatre fois plus de requetes pour le voir. */
    const autre = await worker.fetch(
      relayReq("/v1/health", {}, null, { method: "GET", ip: fixe }), e, ctx);
    ok(autre.status === 200,
       "et il est PROPRE a ces routes : /v1/health repond encore (HTTP "
       + autre.status + ")");
  }

  console.log("\n=== Les vraies cles de Mojang sont embarquees ===");
  {
    /* Sans elles, le relais deploye ne verifierait rien du tout : la
       surcharge d'environnement n'existe que pour les tests. */
    const src = require("fs").readFileSync(
      path.join(ROOT, "tests/helpers/relais-reference.mjs"), "utf8");
    const certs = /const CLES_CERTIFICAT_MOJANG = \[([\s\S]*?)\];/.exec(src);
    const profs = /const CLES_PROFIL_MOJANG = \[([\s\S]*?)\];/.exec(src);
    ok(certs !== null && (certs[1].match(/"/g) || []).length >= 2,
       "au moins une cle de certificat est en dur");
    ok(profs !== null && (profs[1].match(/"/g) || []).length >= 2,
       "au moins une cle de profil est en dur");
    /* Mojang fait tourner ses cles : n'en garder qu'une casserait le
       service le jour de la rotation. */
    ok((certs[1].match(/"[A-Za-z0-9+/=]{100,}"/g) || []).length >= 2,
       "et il y en a plusieurs, pour survivre a une rotation");
  }

  console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
