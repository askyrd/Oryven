/* Tests des modules metier d'EverGreen.
   Tout tourne sur disque reel dans un dossier temporaire : c'est la
   persistance que l'on veut eprouver, pas une simulation de persistance. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const { SaveManager } = require(ROOT + "/core/SaveManager");
const { CurrencyManager, PlaytimeManager } = require(ROOT + "/core/CurrencyManager");
const { PromoCodeManager, LocalCodeSource, generateCode, hashCode } =
  require(ROOT + "/core/PromoCodeManager");
const { CosmeticManager, ShopManager } = require(ROOT + "/core/ShopManager");
const { CATEGORIES, STYLES } = require(ROOT + "/core/CosmeticCatalog");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const quiet = { info() {}, warn() {}, error() {} };

function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "egcore-"));
  const save = new SaveManager(dir, quiet);
  save.load();
  const currency = new CurrencyManager(save, quiet);
  const cosmetics = new CosmeticManager(save, quiet);
  const shop = new ShopManager(cosmetics, currency, save, quiet);
  return { dir, save, currency, cosmetics, shop };
}

(async () => {

  /* ================================================================== */
  console.log("\n=== Sauvegarde : signature et persistance ===");
  {
    const { dir, save, currency } = fresh();
    currency.credit(500, "test");
    save.flush();

    const again = new SaveManager(dir, quiet);
    const r = again.load();
    ok(r.ok && !r.fresh, "profil relu sans erreur");
    ok(again.get().coins === 500, "solde persiste : " + again.get().coins);

    // Fichier trafique a la main
    const raw = JSON.parse(fs.readFileSync(path.join(dir, "profile.json"), "utf8"));
    const tampered = JSON.parse(Buffer.from(raw.data, "base64").toString());
    tampered.coins = 999999;
    raw.data = Buffer.from(JSON.stringify(tampered)).toString("base64");
    fs.writeFileSync(path.join(dir, "profile.json"), JSON.stringify(raw));

    const third = new SaveManager(dir, quiet);
    const r3 = third.load();
    ok(!r3.ok && /signature/.test(r3.reason), "edition detectee : " + r3.reason);
    ok(third.get().coins === 0, "profil trafique remis a zero");
    ok(fs.readdirSync(dir).some((f) => f.includes("rejete")), "original mis en quarantaine");
    fs.rmSync(dir, { recursive: true, force: true });
  }

  /* ================================================================== */
  console.log("\n=== Sauvegarde : coherence interne ===");
  {
    const bad = SaveManager.validate({
      coins: -5, playtimeMs: 0, coinsAwarded: 0,
      owned: [], equipped: {}, redeemedCodes: [],
    });
    ok(bad.some((x) => /solde/.test(x)), "solde negatif refuse");

    const ghost = SaveManager.validate({
      coins: 0, playtimeMs: 0, coinsAwarded: 0,
      owned: [], equipped: { cape: "capes.fire" }, redeemedCodes: [],
    });
    ok(ghost.some((x) => /sans posseder/.test(x)), "equipement sans possession refuse");

    // Un temps de jeu absurde reste refuse.
    const impossible = SaveManager.validate({
      coins: 0, playtimeMs: 1e15, coinsAwarded: 0,   // ~30 000 ans
      owned: [], equipped: {}, redeemedCodes: [],
      createdAt: new Date().toISOString(),
    });
    ok(impossible.some((x) => /hors limites/.test(x)),
       "temps de jeu absurde refuse");

    /* Regression : la validation bornait le temps de jeu a l'age du profil,
       avec une tolerance d'un jour. Un joueur jouant plus de 24 h cumulees
       le premier jour voyait son profil declare « trafique » et **toute sa
       progression effacee**. La validation doit proteger la progression, pas
       la detruire. */
    const assidu = SaveManager.validate({
      coins: 500, playtimeMs: 3600000 * 48, coinsAwarded: 240,
      owned: [], equipped: {}, redeemedCodes: [],
      createdAt: new Date().toISOString(),   // profil cree aujourd'hui
    });
    ok(assidu.length === 0,
       "48 h de jeu le premier jour acceptees : " + JSON.stringify(assidu));

    const vieuxJoueur = SaveManager.validate({
      coins: 5000, playtimeMs: 3600000 * 1000, coinsAwarded: 5000,
      owned: [], equipped: {}, redeemedCodes: [],
      createdAt: new Date(Date.now() - 86400000).toISOString(),
    });
    ok(vieuxJoueur.length === 0, "1000 h cumulees acceptees");
  }

  /* ================================================================== */
  console.log("\n=== Monnaie ===");
  {
    const { dir, currency } = fresh();
    ok(currency.credit(100, "t").ok && currency.balance === 100, "credit");
    ok(!currency.debit(500, "t").ok, "debit refuse si solde insuffisant");
    ok(currency.balance === 100, "solde intact apres refus : " + currency.balance);

    const d = currency.debit(150, "t");
    ok(d.missing === 50, "manque calcule : " + d.missing);
    ok(!currency.credit(-10, "t").ok, "credit negatif refuse");
    ok(!currency.credit(0, "t").ok, "credit nul refuse");

    let seen = null;
    currency.onChange((bal, delta) => { seen = delta; });
    currency.credit(7, "t");
    ok(seen === 7, "auditeur notifie");
    fs.rmSync(dir, { recursive: true, force: true });
  }

  /* ================================================================== */
  console.log("\n=== Plafond de solde ===");
  {
    const { dir, currency, save } = fresh();

    /* Regression : credit() acceptait n'importe quel montant fini. Un
       montant absurde passait en memoire, puis SaveManager.validate
       rejetait le profil entier au demarrage suivant — progression mise en
       quarantaine. Meme piege que la borne sur le temps de jeu : une
       validation qui ne s'exerce qu'a la relecture punit l'utilisateur au
       lieu d'empecher l'erreur. */
    ok(!currency.credit(1e308, "t").ok, "montant demesure refuse");
    ok(currency.balance === 0, "solde intact apres refus");

    ok(currency.credit(25000, "t").ok, "montant normal accepte");

    save.get().coins = 1e12 - 10;
    ok(!currency.credit(100, "t").ok, "credit qui deborderait le plafond refuse");
    ok(currency.credit(5, "t").ok, "credit qui tient sous le plafond accepte");

    save.flush();
    ok(new SaveManager(dir, quiet).load().ok,
       "le profil reste relisible : le plafond empeche l'invalidation");

    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log("\n=== Temps de jeu : 5 EC par heure ===");
  {
    const { dir, save, currency } = fresh();
    const pt = new PlaytimeManager(save, currency, quiet);

    // Une heure pile
    save.get().playtimeMs = 3600000;
    pt._award();
    ok(currency.balance === 5, "1 h -> 5 EC : " + currency.balance);

    // Une deuxieme heure, sans double versement de la premiere
    save.get().playtimeMs = 7200000;
    pt._award();
    ok(currency.balance === 10, "2 h -> 10 EC : " + currency.balance);

    // Rappel sur un etat inchange : rien ne doit bouger
    pt._award(); pt._award();
    ok(currency.balance === 10, "aucun double versement");

    // Fraction d'heure
    save.get().playtimeMs = 7200000 + 3600000 * 0.5;
    pt._award();
    ok(currency.balance === 12, "2 h 30 -> 12 EC : " + currency.balance);

    // Veille : intervalle demesure plafonne
    pt.sessionStart = Date.now();
    pt.lastTick = Date.now() - 6 * 3600000;
    const before = save.get().playtimeMs;
    pt._tick();
    const added = save.get().playtimeMs - before;
    ok(added <= 120000, "intervalle de 6 h plafonne a " + Math.round(added / 1000) + " s");

    // Horloge reculee
    pt.lastTick = Date.now() + 3600000;
    const b2 = save.get().playtimeMs;
    pt._tick();
    ok(save.get().playtimeMs === b2, "horloge reculee ignoree");
    fs.rmSync(dir, { recursive: true, force: true });
  }

  /* ================================================================== */
  console.log("\n=== Codes promotionnels ===");
  {
    const { dir, save, currency } = fresh();

    const codeA = generateCode(250);
    const codeB = generateCode(250);
    const source = new LocalCodeSource([
      { label: "A", hash: hashCode(codeA), coins: 25000 },
      { label: "B", hash: hashCode(codeB), coins: 25000 },
    ]);
    const promo = new PromoCodeManager(source, save, currency, quiet);

    ok(codeA.length === 250, "longueur du code : " + codeA.length);
    ok(/^[A-Za-z0-9]+$/.test(codeA), "alphabet respecte");
    ok(codeA !== codeB, "codes distincts");

    let r = await promo.redeem(codeA);
    ok(r.ok && r.coins === 25000, "code valide accepte");
    ok(currency.balance === 25000, "solde credite : " + currency.balance);

    r = await promo.redeem(codeA);
    ok(!r.ok && r.code === "deja", "reutilisation refusee : " + r.message);
    ok(currency.balance === 25000, "solde inchange apres refus");

    r = await promo.redeem("PasUnCodeValideDuTout123456");
    ok(!r.ok && r.code === "invalide", "code inconnu refuse");
    ok(currency.balance === 25000, "solde inchange sur code invalide");

    r = await promo.redeem("  " + codeB.slice(0, 125) + "\n\t" + codeB.slice(125) + "  ");
    ok(r.ok, "espaces et retours a la ligne toleres au collage");

    r = await promo.redeem("abc");
    ok(!r.ok && r.code === "format", "code trop court rejete sans consulter la source");

    r = await promo.redeem("aaaa!!!!bbbb####cccc$$$$");
    ok(!r.ok && r.code === "format", "caracteres invalides rejetes");

    // Persistance de l'usage
    save.flush();
    const s2 = new SaveManager(dir, quiet); s2.load();
    const c2 = new CurrencyManager(s2, quiet);
    const p2 = new PromoCodeManager(source, s2, c2, quiet);
    r = await p2.redeem(codeA);
    ok(!r.ok && r.code === "deja", "usage retenu apres redemarrage");

    // Limitation de rythme
    const p3 = new PromoCodeManager(source, save, currency, quiet);
    let limited = false;
    for (let i = 0; i < 14; i++) {
      const rr = await p3.redeem("XXXXXXXXXXXXXXXXXXXXXXXX");
      if (rr.code === "rythme") { limited = true; break; }
    }
    ok(limited, "limitation de rythme active");
    fs.rmSync(dir, { recursive: true, force: true });
  }

  /* ================================================================== */
  console.log("\n=== Aucun code en clair dans le projet ===");
  {
    const manifest = require(ROOT + "/core/promo-hashes.json");
    ok(manifest.entries.length === 5, "5 empreintes livrees : " + manifest.entries.length);
    ok(manifest.entries.every((e) => /^[0-9a-f]{64}$/.test(e.hash)), "toutes en SHA-256");
    ok(manifest.entries.every((e) => e.coins === 25000), "25 000 EC chacun");
    ok(new Set(manifest.entries.map((e) => e.hash)).size === 5, "empreintes distinctes");

    const raw = fs.readFileSync(ROOT + "/core/promo-hashes.json", "utf8");
    ok(!/[A-Za-z0-9]{200,}/.test(raw), "aucune chaine de 200+ caracteres (donc aucun code)");
  }

  /* ================================================================== */
  console.log("\n=== Boutique ===");
  {
    const { dir, save, currency, cosmetics, shop } = fresh();

    /* Le total etait fige a 224 : la taille exacte de la grille d'alors.
       Ce n'etait pas l'invariant recherche — ajouter des pieces est un
       evenement normal, pas une regression. Ce qui doit tenir, c'est la
       COMPOSITION : la grille est un croisement complet, le pack de capes
       illustrees vient s'y ajouter, et le total est la somme des deux. */
    const grille = CATEGORIES.length * STYLES.length;
    const pack = cosmetics.items.filter((i) => i.category === "capesart").length;

    ok(cosmetics.items.filter((i) => i.category !== "capesart").length === grille,
       `la grille est complete : ${grille} pieces (${CATEGORIES.length} x ${STYLES.length})`);
    ok(pack === 84, "capes illustrees : " + pack);
    ok(cosmetics.items.length === grille + pack,
       "catalogue : " + cosmetics.items.length + " pieces");

    /* Celui-la, en revanche, compte vraiment : deux pieces de meme
       identifiant rendraient l'une inachetable et l'autre impossible a
       retirer. Les capes illustrees portent des styles deja pris par la
       grille (« forest », « ocean »), d'ou une categorie distincte. */
    ok(new Set(cosmetics.items.map((i) => i.id)).size === cosmetics.items.length,
       "identifiants uniques");
    ok(cosmetics.items.every((i) => i.icon.startsWith("<svg")), "toutes les icones sont des SVG");
    ok(cosmetics.items.every((i) => i.price >= 25), "aucun prix aberrant");

    const cheap = shop.list({ sort: "price" })[0];
    let r = shop.buy(cheap.id);
    ok(!r.ok && r.error === "solde", "achat refuse sans solde : " + r.message);

    currency.credit(5000, "test");
    r = shop.buy(cheap.id);
    ok(r.ok, "achat reussi : " + r.message);
    ok(currency.balance === 5000 - cheap.price, "solde debite : " + currency.balance);
    ok(cosmetics.owns(cheap.id), "piece possedee");

    r = shop.buy(cheap.id);
    ok(!r.ok && r.error === "deja", "rachat refuse");

    r = cosmetics.equip(cheap.id);
    ok(r.ok && cosmetics.equipped(cheap.slot) === cheap.id, "equipement");

    // Un seul objet par emplacement
    const sameSlot = cosmetics.items.find((i) => i.slot === cheap.slot && i.id !== cheap.id);
    cosmetics.grant(sameSlot.id);
    r = cosmetics.equip(sameSlot.id);
    ok(r.ok && r.replaced === cheap.id, "la piece precedente est remplacee");
    ok(cosmetics.equipped(cheap.slot) === sameSlot.id, "un seul objet par emplacement");

    const notOwned = cosmetics.items.find((i) => !cosmetics.owns(i.id));
    ok(!cosmetics.equip(notOwned.id).ok, "equiper sans posseder refuse");

    ok(cosmetics.unequip(sameSlot.slot).ok, "desequipement");
    ok(cosmetics.equipped(sameSlot.slot) === null, "emplacement libere");

    /* Une piece que le catalogue ne propose plus.
     *
     * Le cas n'etait pas theorique : les seize capes unies en sont sorties.
     * Ce qui etait equipe restait ecrit dans la sauvegarde et designait une
     * piece inexistante. Rien ne plantait — `get()` rend null, l'installeur
     * saute l'entree, la boutique ne l'affiche pas — mais l'emplacement
     * restait occupe par un fantome : le launcher se croyait porteur d'une
     * cape, n'en dessinait aucune, et equiper une autre cape semblait ne
     * rien changer.
     *
     * Coffre SEPARE : les assertions qui suivent comptent les pieces
     * possedees, et ce bloc en ajouterait. */
    {
      const dirF = fs.mkdtempSync(path.join(os.tmpdir(), "eg-fantome-"));
      const saveF = new SaveManager(dirF, quiet);
      saveF.load();

      /* Ecrit directement dans la sauvegarde, comme l'aurait fait une
         version anterieure du launcher, du temps ou la piece existait. */
      const etat = saveF.get();
      etat.owned = ["capes.lightning"];
      etat.equipped = { cape: "capes.lightning" };
      saveF.touch();

      const relu = new CosmeticManager(saveF, quiet);

      ok(relu.equipped("cape") === null,
         "une piece disparue du catalogue est desequipee au chargement");
      ok(relu.ownedIds().includes("capes.lightning"),
         "mais la POSSESSION reste : le joueur l'avait payee");
      ok(relu.get("capes.lightning") === null,
         "et la piece est bien absente du catalogue");

      /* Et l'emplacement est reellement libre : equiper une vraie cape doit
         marcher, sans « remplacer » un fantome. */
      const vraie = relu.items.find((i) => i.slot === "cape");
      relu.grant(vraie.id);
      const e = relu.equip(vraie.id);
      ok(e.ok && e.replaced === null,
         "l'emplacement est libre, pas occupe par le fantome");
    }

    // Recherche et filtres
    /* La categorie « capes » — seize rectangles unis — a quitte le catalogue
       au profit des capes illustrees, qui portent un vrai dessin. Le filtre
       se verifie donc sur une categorie qui existe encore ; ce qu'on teste
       est le filtre, pas le contenu du catalogue. */
    ok(shop.list({ category: "wings" }).length === STYLES.length,
       "filtre categorie : " + STYLES.length + " paires d'ailes");
    ok(shop.list({ category: "capes" }).length === 0,
       "et une categorie retiree ne rend plus rien");
    /* Un style de la grille touche une piece par categorie ; la cape
       illustree du meme nom s'y ajoute. On mesure donc la regle, pas un
       total a recopier a chaque ajout. */
    const feu = shop.list({ style: "fire" });
    ok(feu.filter((i) => i.category !== "capesart").length === CATEGORIES.length,
       "filtre style : une piece Feu par categorie de la grille");
    ok(feu.every((i) => i.style === "fire"), "le filtre ne rend que ce style");

    const legendaires = shop.list({ rarity: "legendary" });
    ok(legendaires.length > 0 && legendaires.every((i) => i.rarity === "legendary"),
       "filtre rarete : " + legendaires.length + " legendaires, toutes legendaires");
    ok(shop.list({ owned: true }).length === 2, "filtre possedees");
    const sansAccent = shop.list({ search: "emeraude" });
    ok(sansAccent.length >= CATEGORIES.length
       && sansAccent.every((i) => /emeraude/i.test(i.name.normalize("NFD").replace(/[\u0300-\u036f]/g, ""))),
       "recherche sans accent trouve Émeraude : " + sansAccent.length);
    const casse = shop.list({ search: "GALAXIE" });
    ok(casse.length >= CATEGORIES.length && casse.every((i) => /galaxie/i.test(i.name)),
       "recherche insensible a la casse : " + casse.length);
    ok(shop.list({ category: "wings", style: "fire" }).length === 1, "filtres combines");

    const sorted = shop.list({ sort: "price-desc" });
    ok(sorted[0].price >= sorted[sorted.length - 1].price, "tri par prix decroissant");

    const st = cosmetics.stats();
    ok(st.owned === 2 && st.total === cosmetics.items.length,
       "statistiques : " + st.owned + "/" + st.total);
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
