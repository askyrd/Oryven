"use strict";

/* Les cosmetiques se voient enfin entre joueurs.
 *
 * Jusqu'ici ils etaient STRICTEMENT locaux, et c'etait ecrit noir sur blanc
 * dans CosmeticState.java : « un autre joueur, meme utilisateur d'EverGreen,
 * ne verra rien ». Ils passent desormais par le canal de presence — celui du
 * badge TAB — qui existait deja, qui est authentifie, deduplique et mis en
 * cache.
 *
 * Ce fichier garde les deux moities de la chaine :
 *
 *   - le RELAIS, qui ne doit relayer qu'une piece reelle et possedee ;
 *   - le LAUNCHER, qui doit poser sur le disque la texture de la cape des
 *     AUTRES, faute de quoi le mod n'aura rien a dessiner.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");

const { relayReq, createFakeMojang, createRelayFetch, jetonPresence } = require("./helpers/fake-relay");
const { createFakeBase44 } = require("./helpers/fake-base44");
const { CosmeticManager } = require(path.join(ROOT, "core/ShopManager.js"));
const { CosmeticInstaller, dossierSource } = require(path.join(ROOT, "core/CosmeticInstaller.js"));
const { buildCatalog } = require(path.join(ROOT, "core/CosmeticCatalog.js"));

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

function createFakeKV() {
  const store = new Map();
  return {
    async get(k) {
      const e = store.get(k);
      if (!e) return null;
      if (e.expiresAt && Date.now() > e.expiresAt) { store.delete(k); return null; }
      return e.value;
    },
    async put(k, v, o = {}) {
      store.set(k, { value: v, expiresAt: o.expirationTtl ? Date.now() + o.expirationTtl * 1000 : null });
    },
    async delete(k) { store.delete(k); },
  };
}

const UUID = "11111111-2222-3333-4444-555555555555";
const PSEUDO = "Porteur";

(async () => {
  const worker = (await import(pathToFileURL(path.join(ROOT, "tests/helpers/relais-reference.mjs")).href)).default;

  /* ------------------------------------------------------------------ */
  console.log("\n=== Le relais ne relaie qu'une piece reelle et possedee ===");
  /* ------------------------------------------------------------------ */
  {
    const mojang = createFakeMojang();
    mojang.joueur(`jeton-${UUID}`, UUID, PSEUDO);
    const base44 = createFakeBase44({});
    const env = {
      BASE44_API_KEY: "test",
      PRESENCE_SECRET: "secret-de-presence-pour-les-tests",
      PRESENCE: createFakeKV(),
    };
    const ctx = { waitUntil: (p) => p };
    global.fetch = createRelayFetch(mojang, base44);

    const jeton = await jetonPresence(worker, env, ctx, `jeton-${UUID}`);
    const entete = { "X-EverGreen-Presence": jeton };

    /* Le catalogue sert de source de verite : on prend deux vraies pieces du
       meme emplacement, plus une aile. Figer des identifiants en dur ici
       rendrait le test faux au premier renommage. */
    /* Le catalogue sert de source de verite : figer des identifiants en dur
       rendrait le test faux au premier renommage. */
    const capes = buildCatalog().filter((i) => i.slot === "cape");
    const ailes = buildCatalog().filter((i) => i.slot === "back");
    const CAPE_A = capes[0].id, CAPE_NON_POSSEDEE = capes[1].id;
    const CAPE_C = capes[2].id, AILE = ailes[0].id;
    const FANTOME = "capes.piece-retiree-du-catalogue";

    base44.seed("PlayerCosmetic", { user_id: UUID, cosmetic_id: CAPE_A });
    base44.seed("PlayerCosmetic", { user_id: UUID, cosmetic_id: CAPE_C });
    base44.seed("PlayerCosmetic", { user_id: UUID, cosmetic_id: AILE });
    /* Une ligne de possession pour une piece qui n'existe plus au catalogue.
       Ce n'est pas une hypothese d'ecole : une piece retiree laisse ses lignes
       derriere elle. Sans la resolution par le catalogue, le relais la
       diffuserait, et le mod chercherait une texture introuvable. */
    base44.seed("PlayerCosmetic", { user_id: UUID, cosmetic_id: FANTOME });

    async function annoncer(cos) {
      const r = await worker.fetch(
        relayReq("/v1/presence", { version: "t", server: "s", cos }, null, { headers: entete }), env, ctx);
      return r.json();
    }
    async function porte() {
      const r = await worker.fetch(relayReq("/v1/check", { uuids: [UUID] }), env, ctx);
      const d = await r.json();
      return { d, cos: (d.cosmetics && d.cosmetics[UUID]) || [] };
    }

    await annoncer([CAPE_A, AILE]);
    let v = await porte();
    ok(v.cos.includes(CAPE_A) && v.cos.includes(AILE),
       "les deux pieces possedees sont relayees : " + v.cos.join(", "));

    /* Changer de cape doit SE VOIR. L'annonce est deduplique pour epargner le
       quota KV ; si cette deduplication ignorait les cosmetiques, le joueur
       changerait de cape sans que personne ne le voie pendant cinq minutes —
       une panne parfaitement muette. */
    await annoncer([CAPE_C, AILE]);
    v = await porte();
    ok(v.cos.includes(CAPE_C) && !v.cos.includes(CAPE_A),
       "un changement de cape est diffuse aussitot : " + v.cos.join(", "));

    /* Le controle qui protege la boutique. La cape est annoncee SEULE, pour
       qu'aucun autre filtre ne puisse la rejeter a la place de la possession. */
    await annoncer([CAPE_NON_POSSEDEE, AILE]);
    v = await porte();
    ok(!v.cos.includes(CAPE_NON_POSSEDEE),
       "une cape non possedee n'est pas relayee : " + v.cos.join(", "));

    /* Deux capes POSSEDEES : seule la resolution par emplacement peut en
       ecarter une. Avec une cape non possedee, la possession aurait pu faire
       le travail a sa place, et le test aurait passe sans rien prouver. */
    await annoncer([CAPE_A, CAPE_C]);
    v = await porte();
    const nbCapes = v.cos.filter((x) => capes.some((c) => c.id === x)).length;
    ok(nbCapes === 1, "un seul cosmetique par emplacement : " + nbCapes);

    /* Piece possedee mais absente du catalogue : seule la resolution par le
       catalogue l'arrete. */
    await annoncer([FANTOME, AILE]);
    v = await porte();
    ok(!v.cos.includes(FANTOME),
       "une piece hors catalogue est ecartee meme si elle est possedee : " + v.cos.join(", "));

    ok(Array.isArray(v.d.users) && v.d.users.includes(UUID),
       "le champ `users` demeure — un jar deja distribue garde son badge");
  }

  /* ------------------------------------------------------------------ */
  console.log("\n=== Base44 injoignable : rien ne change, ni ouvert ni ferme ===");
  /* ------------------------------------------------------------------ */
  {
    const mojang = createFakeMojang();
    mojang.joueur(`jeton-${UUID}`, UUID, PSEUDO);
    const base44 = createFakeBase44({});
    const env = {
      BASE44_API_KEY: "test",
      PRESENCE_SECRET: "secret-de-presence-pour-les-tests",
      PRESENCE: createFakeKV(),
    };
    const ctx = { waitUntil: (p) => p };
    const vraiFetch = createRelayFetch(mojang, base44);
    global.fetch = vraiFetch;

    const jeton = await jetonPresence(worker, env, ctx, `jeton-${UUID}`);
    const entete = { "X-EverGreen-Presence": jeton };
    const capes = buildCatalog().filter((i) => i.slot === "cape");
    const CAPE_A = capes[0].id, CAPE_B = capes[1].id;
    base44.seed("PlayerCosmetic", { user_id: UUID, cosmetic_id: CAPE_A });
    base44.seed("PlayerCosmetic", { user_id: UUID, cosmetic_id: CAPE_B });

    const annoncer = async (cos) => (await worker.fetch(
      relayReq("/v1/presence", { version: "t", server: "s", cos }, null, { headers: entete }), env, ctx)).json();
    const verifier = async () => (await worker.fetch(
      relayReq("/v1/check", { uuids: [UUID] }), env, ctx)).json();

    await annoncer([CAPE_A]);
    ok((await verifier()).cosmetics[UUID].includes(CAPE_A), "etat initial valide : cape A");

    // Base44 tombe, et le joueur change de cape pendant la panne.
    global.fetch = async (url, opts) => {
      if (String(url).includes("PlayerCosmetic")) throw new Error("backend injoignable");
      return vraiFetch(url, opts);
    };
    await annoncer([CAPE_B]);
    global.fetch = vraiFetch;

    const apres = (await verifier()).cosmetics[UUID] || [];
    ok(apres.includes(CAPE_A) && !apres.includes(CAPE_B),
       "l'ensemble deja valide est conserve : " + apres.join(", "));
  }

  /* ------------------------------------------------------------------ */
  console.log("\n=== Le launcher pose sur le disque la cape des autres ===");
  /* ------------------------------------------------------------------ */
  {
    const gameDir = fs.mkdtempSync(path.join(os.tmpdir(), "eg-biblio-"));
    const cosmetics = new CosmeticManager({ get: () => ({}), set: () => {} }, { info() {}, warn() {}, error() {} });
    const inst = new CosmeticInstaller(
      gameDir, path.join(ROOT, "assets", "cosmetics"), cosmetics,
      { info() {}, warn() {}, error() {} });

    const r = inst.write();
    ok(r.ok, "l'ecriture aboutit");

    const cat = JSON.parse(fs.readFileSync(path.join(gameDir, "evergreen", "catalogue.json"), "utf8"));
    const entrees = Object.entries(cat.pieces);

    const catalogue = buildCatalog();

    /* TOUTE piece est indexee, pas seulement celles qui ont un fichier. Une
       aura n'a pas de texture — le jeu la dessine avec ses propres particules,
       choisies d'apres le style. Sans son entree, le mod ignore ce que porte
       le joueur d'en face et n'affiche rien, sans lever la moindre erreur. */
    ok(entrees.length === catalogue.length,
       "toute piece du catalogue est indexee : " + entrees.length + " / " + catalogue.length);

    const sansStyle = entrees.filter(([, v]) => !v.style || !v.slot);
    ok(sansStyle.length === 0,
       "chaque entree porte son emplacement et son style : " + sansStyle.length + " sans");

    /* Combien DEVRAIENT porter un fichier ? On ne fige pas un nombre — il
       bougera au prochain ajout de capes, et ce serait une fausse alerte. On
       compare a ce que le catalogue promet. */
    const attendues = catalogue.filter((i) => {
      const d = dossierSource(i);
      return d && fs.existsSync(path.join(ROOT, "assets", "cosmetics", d, i.style + ".png"));
    });
    const texturees = entrees.filter(([, v]) => v.tex);
    ok(texturees.length === attendues.length,
       "toute piece a texture porte son chemin : " + texturees.length + " / " + attendues.length);
    /* « Pas une poignee » : le seuil etait a 100, et le retrait des seize
       capes unies l'a fait tomber a exactement 100. Un seuil pose au ras du
       chiffre du jour se casse au premier changement de catalogue sans rien
       signaler d'utile. Ce qu'on veut dire, c'est que la presence transmet
       des dizaines de textures, pas deux. */
    ok(texturees.length >= 50, "et ce n'est pas une poignee : " + texturees.length);

    /* Le point qui compte vraiment : l'index ne doit designer que des fichiers
       REELLEMENT ecrits. Un index qui promet une texture absente donnerait des
       joueurs invisibles ou, pire, une cape par defaut sur tout le monde. */
    const manquantes = texturees.filter(([, v]) =>
      !fs.existsSync(path.join(gameDir, "evergreen", "textures", v.tex)));
    ok(manquantes.length === 0,
       "chaque chemin pointe vers un fichier ecrit ; manquants : " + manquantes.length);

    /* Le relais ne transmet que des identifiants, mais l'index, lui, porte des
       chemins. Aucun ne doit pouvoir sortir du dossier. */
    const evadees = texturees.filter(([, v]) =>
      v.tex.includes("..") || path.isAbsolute(v.tex) || v.tex.split("/").length !== 2);
    ok(evadees.length === 0, "aucun chemin ne s'echappe du dossier : " + evadees.length);

    /* Deuxieme ecriture : rien ne doit etre recopie, les textures n'ayant pas
       change. Sans ce controle on recopierait 480 Ko a chaque lancement. */
    const b2 = inst._writeLibrary();
    ok(b2.copiees === 0 && b2.indexees === entrees.length,
       "un second lancement ne recopie rien : " + b2.copiees + " ecriture(s)");

    fs.rmSync(gameDir, { recursive: true, force: true });
  }

  /* ------------------------------------------------------------------ */
  console.log("\n=== Les trois rendus resolvent par joueur, pas « soi seulement » ===");
  /* ------------------------------------------------------------------ */
  {
    /* Ces classes ne peuvent pas s'executer ici : elles demandent un client
       Minecraft. Ce qui SE verifie, en revanche, c'est qu'aucune ne conserve
       le court-circuit « si ce n'est pas moi, on abandonne » qui rendait les
       cosmetiques invisibles aux autres — et que chacune passe bien par le
       canal de presence. Une de ces trois oubliee, et deux cosmetiques sur
       trois resteraient muets sans qu'aucun test ne bronche. */
    const RENDUS = [
      ["mods-source/src/main/java/fr/evergreen/mods/mixin/PlayerCapeMixin.java", "cape"],
      ["mods-source/src/main/java/fr/evergreen/mods/WingsRenderer.java", "back"],
      ["mods-source/src/main/java/fr/evergreen/mods/mods/CosmeticParticlesMod.java", "aura"],
    ];

    for (const [rel, slot] of RENDUS) {
      const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
      const nom = path.basename(rel);

      ok(/EverGreenPresence\.wornBy\(/.test(src),
         nom + " interroge le canal de presence");
      ok(src.includes('"' + slot + '"'),
         nom + " resout bien l'emplacement « " + slot + " »");

      /* Le court-circuit d'origine : un retour des que l'entite n'est pas le
         joueur local. Il doit avoir disparu — il est ce qui empechait tout. */
      ok(!/if\s*\(\s*entity\s*!=\s*client\.player\s*\)\s*return/.test(src)
         && !/if\s*\(\(Object\)\s*this\s*!=\s*client\.player\)\s*return/.test(src),
         nom + " n'abandonne plus des que ce n'est pas soi");
    }

    /* Les particules cherchent un STYLE, pas une texture : une aura n'a pas de
       fichier. Si elle passait par texture(), elle ne trouverait jamais rien. */
    const part = fs.readFileSync(path.join(ROOT,
      "mods-source/src/main/java/fr/evergreen/mods/mods/CosmeticParticlesMod.java"), "utf8");
    ok(/CosmeticLibrary\.style\(/.test(part),
       "les particules passent par le style, pas par la texture");

    /* Et la boucle sur les autres joueurs doit rester bornee : un serveur peut
       en compter cent, et decorer tout le monde ferait chuter les images. */
    ok(/MAX_AUTRES/.test(part) && /PORTEE/.test(part),
       "la boucle est bornee en nombre et en distance");
  }

  console.log(fails ? "\n" + fails + " echec(s)" : "\nTous les tests passent");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  ECHEC  le scenario s'est rompu : " + (e && e.stack || e)); process.exit(1); });
