"use strict";

/* La chaine des filtres de la boutique, maillon par maillon.
 *
 * ------------------------------------------------------------------------
 * Ce que cet audit a trouve en s'ecrivant
 * ------------------------------------------------------------------------
 *
 * Deux filtres de la boutique etaient inertes chez le joueur :
 *
 *   index.html        <select id="shopRendu">      le choix existait
 *   app.js            shopQuery() -> { effet }     il etait lu
 *   main.js           shop-list                    il etait JETE
 *   ShopManager.list  if (q.effet)                 il etait implemente
 *   boutique-filtres  shop.list({ effet })         il etait teste
 *
 * Le pont recopiait six champs sur huit. Choisir « Actif dans le launcher »
 * rendait tout le catalogue au lieu des seize fonds ; « Dans mon budget »,
 * tout le catalogue au lieu des quatre-vingt-huit pieces a portee d'un solde
 * de trois cents coins. Rien ne se passait, donc rien ne s'affichait comme
 * une erreur.
 *
 * Le test existant ne pouvait pas le voir : il montait le vrai renderer, le
 * vrai index.html et la vraie boutique, mais branchait
 * `shopList: (q) => shop.list(q)` — un double de pont plus genereux que le
 * vrai. Il eprouvait tout, sauf le seul maillon casse. Un test complaisant
 * est pire qu'un test absent : il occupe la place.
 *
 * ------------------------------------------------------------------------
 * Ce que ce test garde
 * ------------------------------------------------------------------------
 *
 * Il n'ecrit nulle part la liste des filtres. Il la DEDUIT de trois endroits
 * — ce que l'interface envoie, ce que le pont garde, ce que le coeur lit — et
 * exige qu'ils soient d'accord. Un filtre ajoute a l'un des trois sans les
 * autres rougit ici, quel que soit son nom.
 *
 * Et il appelle le vrai pont, extrait de main.js, plutot que d'en lire
 * l'orthographe au travers d'une expression reguliere.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const { extraireFonction, extraireHandlerIpc } = require("./helpers/source-js");
const { SaveManager } = require(ROOT + "/core/SaveManager");
const { CurrencyManager } = require(ROOT + "/core/CurrencyManager");
const { CosmeticManager, ShopManager, requeteSure, TRIS } =
  require(ROOT + "/core/ShopManager");
const { RARITIES, buildCatalog, pieceVisible } = require(ROOT + "/core/CosmeticCatalog");
const { EFFETS, RENDERABLE_SLOTS, LAUNCHER_SLOTS } =
  require(ROOT + "/core/CosmeticInstaller");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const main = lire("main.js");
const app = lire("renderer/app.js");
const html = lire("renderer/index.html");
const shopSrc = lire("core/ShopManager.js");

const quiet = { info() {}, warn() {}, error() {} };

/* Le corps d'un bloc, par comptage d'accolades plutot que par expression
   reguliere : `[\s\S]*?\n  \}` s'arrete a la premiere accolade indentee de
   deux, qui peut tres bien etre celle d'un `switch` imbrique. */
function corpsEquilibre(src, ancre) {
  const debut = src.indexOf(ancre);
  if (debut < 0) throw new Error("ancre introuvable : " + ancre);
  let i = debut + ancre.length, profondeur = 1;
  while (profondeur > 0) {
    if (i >= src.length) throw new Error("accolade non fermee : " + ancre);
    if (src[i] === "{") profondeur++;
    if (src[i] === "}") profondeur--;
    i++;
  }
  return src.slice(debut, i);
}

function boutique(solde) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "egchaine-"));
  const save = new SaveManager(dir, quiet);
  save.load();
  const currency = new CurrencyManager(save, quiet);
  if (solde) currency.credit(solde, "test");
  const cosmetics = new CosmeticManager(save, quiet);
  return {
    dir, save, cosmetics,
    shop: new ShopManager(cosmetics, currency, save, quiet),
  };
}

(async () => {

/* ====================================================================== */
console.log("\n=== Ce que l'interface envoie, le pont le transmet ===");
{
  /* La VRAIE shopQuery() du renderer, appelee pour de bon.
     Chaque champ recoit une valeur distincte et non vide, pour qu'un champ
     perdu en route se voie. */
  const champs = {
    shopSearch: "emeraude",
    shopCat:    "pets",
    shopStyle:  "fire",
    shopRarity: "rare",
    shopOwned:  "no",
    shopRendu:  "launcher",
    shopBudget: "yes",
    shopSort:   "price",
  };
  const vus = new Set();
  const faux$ = (id) => {
    vus.add(id);
    return id in champs ? { value: champs[id] } : null;
  };
  const shopQuery = extraireFonction(app, "shopQuery", { $: faux$ });
  const envoyee = shopQuery();

  /* Chaque champ que shopQuery lit doit exister dans le balisage : sinon
     `$()` rend null et la premiere lecture interrompt tout le script. */
  const absents = [...vus].filter((id) => !html.includes('id="' + id + '"'));
  ok(absents.length === 0,
     absents.length ? "shopQuery lit des elements absents du balisage : " + absents.join(", ")
                    : vus.size + " champs lus, tous presents dans index.html");

  const envoyes = Object.keys(envoyee).filter((k) => envoyee[k] !== undefined);
  ok(envoyes.length >= 8,
     "l'interface envoie " + envoyes.length + " filtres : " + envoyes.join(", "));

  /* Le VRAI gestionnaire de main.js, appele avec cette requete. */
  let recue = null;
  const handler = extraireHandlerIpc(main, "shop-list", {
    liveSession: null,
    reconcileServerCosmetics: async () => ({ ok: true }),
    requeteSure,
    shop: { list: (q) => { recue = q; return []; } },
  });
  await handler({}, envoyee);

  ok(recue !== null, "le pont a bien appele shop.list()");
  const perdus = envoyes.filter((c) => recue[c] === undefined);
  ok(perdus.length === 0,
     perdus.length ? "JETES par le pont : " + perdus.join(", ")
                   : "les " + envoyes.length + " filtres traversent le pont intacts");

  /* Et les valeurs ne sont pas seulement presentes : elles sont les bonnes. */
  const alteres = envoyes.filter((c) => recue[c] !== envoyee[c]);
  ok(alteres.length === 0,
     alteres.length ? "alteres en route : " + alteres.map((c) =>
        c + " " + JSON.stringify(envoyee[c]) + " -> " + JSON.stringify(recue[c])).join(", ")
       : "et aucune valeur n'est alteree en route");
}

/* ====================================================================== */
console.log("\n=== Le pont ne tient pas sa propre liste de champs ===");
{
  /* C'est la cause de la panne : deux listes a garder d'accord. Le pont doit
     deleguer, pas recopier. */
  const bloc = main.match(/ipcMain\.handle\("shop-list"[\s\S]*?\n\}\);/)[0];
  ok(/requeteSure\(/.test(bloc),
     "shop-list delegue le nettoyage de la requete a requeteSure()");

  const recopies = [...bloc.matchAll(/^\s+(\w+):\s*(typeof\s+)?q\./gm)].map((m) => m[1]);
  ok(recopies.length === 0,
     recopies.length ? "le pont reconstruit la requete champ par champ : " + recopies.join(", ")
                     : "et n'en reconstruit aucun champ lui-meme");

  /* Le double de pont des autres tests doit passer par la meme porte, sinon
     il redevient plus genereux que le vrai. */
  const filtres = lire("tests/boutique-filtres.test.js");
  ok(/shopList:\s*async \(q\) => shop\.list\(requeteSure\(q\)\)/.test(filtres),
     "le double de pont de boutique-filtres.test.js passe par requeteSure");
}

/* ====================================================================== */
console.log("\n=== requeteSure couvre exactement ce que list() lit ===");
{
  /* Les champs que `list()` consulte, lus dans son code — commentaires
     retires, sinon la prose qui EXPLIQUE un champ le ferait compter comme
     s'il etait lu. */
  const sansCommentaires = shopSrc
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
  const corpsList = corpsEquilibre(sansCommentaires, "list(q = {}) {");
  const lus = [...new Set([...corpsList.matchAll(/\bq\.(\w+)/g)].map((m) => m[1]))].sort();

  const gardes = Object.keys(requeteSure({})).sort();

  const jetes = lus.filter((c) => !gardes.includes(c));
  ok(jetes.length === 0,
     jetes.length ? "list() lit des champs que requeteSure ne transmet pas : " + jetes.join(", ")
                  : "les " + lus.length + " champs lus par list() sont tous transmis");

  const morts = gardes.filter((c) => !lus.includes(c));
  ok(morts.length === 0,
     morts.length ? "requeteSure transmet des champs que list() ignore : " + morts.join(", ")
                  : "et requeteSure n'en transmet aucun que list() ignore");

  /* Le sens que la panne a rendu evident : ce que l'interface propose doit
     etre lisible par le coeur. */
  const faux$ = (id) => ({ value: "" });
  const shopQuery = extraireFonction(app, "shopQuery", { $: faux$ });
  const proposes = Object.keys(shopQuery());
  const ignores = proposes.filter((c) => !lus.includes(c));
  ok(ignores.length === 0,
     ignores.length ? "l'interface propose des filtres que list() ne lit pas : " + ignores.join(", ")
                    : "et les " + proposes.length + " filtres de l'interface sont tous lus");
}

/* ====================================================================== */
console.log("\n=== Les enumerations ne sont ecrites qu'une fois ===");
{
  /* Le tri. `TRIS` et le `switch` de list() doivent dire la meme chose : un
     tri propose et non implemente ne trie rien, sans un mot. */
  const cases = [...shopSrc.matchAll(/case "([a-z-]+)":\s+out = \[\.\.\.out\]/g)]
    .map((m) => m[1]).sort();
  ok(cases.length > 0, "le switch de tri a ete trouve : " + cases.join(", "));
  ok(JSON.stringify(cases) === JSON.stringify([...TRIS].sort()),
     "TRIS et le switch de list() s'accordent : " + TRIS.join(", "));

  /* L'ordre des raretes. Il etait ecrit deux fois — RARITIES, et une table en
     dur dans list().
   *
   * Premiere version de ce controle : `!/const rank = \{/.test(shopSrc)`. Une
   * epreuve l'a pris en defaut tout de suite — remettre la table en dur
   * ANONYME, a l'interieur du comparateur, la laissait passer. Il mesurait
   * l'absence d'un nom, pas la presence d'une regle : exactement le defaut
   * que ce fichier corrige ailleurs.
   *
   * On mesure donc la propriete : une rarete ajoutee a RARITIES doit etre
   * connue du tri sans qu'on touche a ShopManager. On l'ajoute pour de bon,
   * on recharge le module, on trie, on restaure. */
  {
    const cheminCat = require.resolve(ROOT + "/core/CosmeticCatalog");
    const cheminShop = require.resolve(ROOT + "/core/ShopManager");
    const catMod = require(cheminCat);

    catMod.RARITIES.push({ id: "mythique", name: "Mythique", max: Infinity, tint: "#000" });
    delete require.cache[cheminShop];
    const { ShopManager: SMrecharge } = require(cheminShop);

    /* slot « cape » : seuls les emplacements visibles (voir
       CosmeticCatalog.SLOTS_VISIBLES) traversent list(). Une piece « aura »
       serait masquee avant meme le tri, et l'ordre mesure ne dirait rien. */
    const piece = (id, rarity, price) => ({
      id, rarity, price, slot: "cape", name: id, description: "",
      categoryName: "", styleName: "", icon: "",
    });
    /* Les prix sont choisis CONTRE le resultat attendu : la mythique est la
       plus chere, donc si le tri retombe sur le prix — ce qu'il fait quand la
       rarete lui est inconnue, le `|| a.price - b.price` avalant le NaN — elle
       ne peut pas finir en tete par hasard. Une premiere version donnait 10 a
       la mythique, et l'epreuve passait inapercue : le repli sur le prix la
       mettait en tete, a la bonne place, pour la mauvaise raison. */
    const faux = {
      items: [piece("a", "mythique", 900), piece("b", "legendary", 10),
              piece("c", "common", 50)],
      owns: () => false,
      equipped: () => null,
    };
    const shopR = new SMrecharge(faux, { balance: 0 }, { get: () => ({}) }, quiet);
    const ordre = shopR.list({ sort: "rarity" }).map((i) => i.rarity);

    ok(JSON.stringify(ordre) === JSON.stringify(["mythique", "legendary", "common"]),
       "une rarete ajoutee a RARITIES est prise en compte par le tri sans "
       + "toucher a ShopManager : " + ordre.join(" > "));

    catMod.RARITIES.pop();
    delete require.cache[cheminShop];
    require(cheminShop);
    ok(RARITIES.every((r) => r.id !== "mythique"),
       "et RARITIES est remis en etat pour la suite : " + RARITIES.length + " raretes");
  }

  /* Et le tri obtenu respecte vraiment cet ordre, du plus rare au moins. */
  const { dir, shop } = boutique(0);
  const trie = shop.list({ sort: "rarity" });
  const rang = Object.fromEntries(RARITIES.map((r, i) => [r.id, i]));
  let decroissant = true;
  for (let i = 1; i < trie.length; i++) {
    if (rang[trie[i].rarity] > rang[trie[i - 1].rarity]) decroissant = false;
  }
  ok(decroissant, "le tri par rarete est decroissant sur les "
     + trie.length + " pieces : " + trie[0].rarity + " -> " + trie[trie.length - 1].rarity);
  ok(trie.every((i) => i.rarity in rang),
     "et aucune piece ne porte une rarete absente de RARITIES");

  /* Les effets. La liste appartient a effetDe(), pas a la boutique. */
  ok(!/\["jeu",\s*"launcher"/.test(shopSrc.replace(/EFFETS/g, "")),
     "ShopManager ne tient pas sa propre liste d'effets");
  const effetsVus = new Set(shop.list({}).map((i) => i.effet));
  ok([...effetsVus].every((e) => EFFETS.includes(e)),
     "les effets rendus par la boutique sont ceux de EFFETS : " + [...effetsVus].join(", "));
  ok(EFFETS.length === 1 + RENDERABLE_SLOTS.size / RENDERABLE_SLOTS.size
       + LAUNCHER_SLOTS.size / LAUNCHER_SLOTS.size,
     "EFFETS en compte trois — jeu, launcher, inactif : " + EFFETS.join(", "));

  fs.rmSync(dir, { recursive: true, force: true });
}

/* ====================================================================== */
console.log("\n=== requeteSure nettoie ce qui vient du renderer ===");
{
  ok(JSON.stringify(requeteSure(null)) === JSON.stringify(requeteSure({})),
     "null donne la meme requete vide qu'un objet vide");
  ok(requeteSure("bonjour").search === undefined, "une chaine n'est pas une requete");
  ok(requeteSure(42).category === undefined, "un nombre non plus");

  ok(requeteSure({ search: 7 }).search === undefined, "search doit etre une chaine");
  ok(requeteSure({ search: "x".repeat(500) }).search.length === 80,
     "une recherche trop longue est tronquee a 80");

  ok(requeteSure({ owned: "yes" }).owned === undefined,
     "owned n'accepte pas la chaine « yes » : un <select> rend du texte, et "
     + "`q.owned === true` l'aurait ignore en silence");
  ok(requeteSure({ owned: true }).owned === true, "owned true passe");
  ok(requeteSure({ owned: false }).owned === false, "owned false passe, et reste false");

  ok(requeteSure({ affordable: "yes" }).affordable === undefined,
     "affordable n'accepte pas « yes »");
  ok(requeteSure({ affordable: true }).affordable === true, "affordable true passe");

  for (const e of EFFETS) {
    ok(requeteSure({ effet: e }).effet === e, "effet « " + e + " » est accepte");
  }
  ok(requeteSure({ effet: "jeux" }).effet === undefined,
     "un effet inconnu est ignore, pas transmis : il viderait la grille et se "
     + "lirait comme « tu ne possedes rien »");

  for (const t of TRIS) {
    ok(requeteSure({ sort: t }).sort === t, "tri « " + t + " » est accepte");
  }
  ok(requeteSure({ sort: "prix" }).sort === undefined, "un tri inconnu est ignore");

  /* Aucun champ etranger ne doit se propager dans la couche metier. */
  const r = requeteSure({ __proto__: { vole: 1 }, constructor: "x", inattendu: true });
  ok(!("inattendu" in r) && !("vole" in r),
     "un champ inattendu ne traverse pas : " + Object.keys(r).join(", "));
  ok(Object.keys(r).length === Object.keys(requeteSure({})).length,
     "la requete a toujours exactement les memes clefs");
}

/* ====================================================================== */
console.log("\n=== Chaque filtre retranche vraiment, de bout en bout ===");
{
  /* Depuis un objet brut facon renderer, a travers requeteSure, jusqu'a la
     liste. C'est le trajet que le joueur emprunte. */
  const { dir, shop } = boutique(300);
  const tout = shop.list(requeteSure({})).length;
  /* La vitrine ne montre que les emplacements visibles (capes). « Tout » est
     donc le catalogue VISIBLE, pas les 320 pieces embarquees. */
  const vitrine = buildCatalog().filter(pieceVisible).length;
  ok(tout === vitrine, "sans filtre, toute la vitrine visible : " + tout);

  /* Des filtres qui retranchent VRAIMENT parmi les capes. « effet: jeu » n'y
     figure plus : toutes les capes se portent en jeu, il ne retrancherait
     rien — c'est une propriete du masque, pas une regression. */
  const cas = [
    ["category",   { category: "capes" }],
    ["category",   { category: "capesart" }],
    ["affordable", { affordable: true }],
    ["style",      { style: "fire" }],
    ["rarity",     { rarity: "legendary" }],
    ["search",     { search: "emeraude" }],
    ["owned",      { owned: true }],
  ];
  for (const [nom, q] of cas) {
    const n = shop.list(requeteSure(q)).length;
    ok(n < tout, "le filtre « " + nom + " » " + JSON.stringify(q)
       + " retranche : " + n + " / " + tout);
  }

  /* Les deux qui etaient inertes, avec leur chiffre. */
  ok(shop.list(requeteSure({ effet: "launcher" })).length
     === shop.list({ effet: "launcher" }).length,
     "« Actif dans le launcher » donne le meme compte par le pont que par le coeur : "
     + shop.list({ effet: "launcher" }).length);
  ok(shop.list(requeteSure({ affordable: true })).length
     === shop.list({ affordable: true }).length,
     "« Dans mon budget » aussi : " + shop.list({ affordable: true }).length);

  fs.rmSync(dir, { recursive: true, force: true });
}

/* ====================================================================== */
console.log("\n=== L'avancement de la collection compte sur une seule base ===");
{
  /* `oublierPiecesDisparues()` garde VOLONTAIREMENT la possession d'une piece
     retiree du catalogue : le joueur a paye. `stats()` comptait alors le
     coffre pour `owned` et le catalogue pour `total` — l'en-tete de la
     boutique affichait « 296 / 292 » et un avancement de 101 %. */
  const { dir, save, cosmetics } = boutique(0);
  /* L'avancement porte sur le catalogue VISIBLE (capes) : c'est ce que la
     vitrine montre, et afficher un total que le joueur ne voit pas rejouerait
     l'incoherence « 296 / 292 ». */
  const total = cosmetics.items.filter(pieceVisible).length;

  const st = save.get();
  st.owned = cosmetics.items.map((i) => i.id);
  /* Ces quatre identifiants etaient « capes.emerald », « capes.fire »… du
     temps ou les capes unies avaient quitte le catalogue. Elles y sont
     revenues, et les fantomes designaient soudain des pieces bien vivantes :
     le test rougissait sur un catalogue sain. On prend des identifiants qui
     ne peuvent pas ressusciter. */
  const fantomes = ["categorie-retiree.un", "categorie-retiree.deux",
                    "categorie-retiree.trois", "categorie-retiree.quatre"];
  st.owned.push(...fantomes);
  st.equipped = { cape: fantomes[0] };
  save.touch();

  const relu = new CosmeticManager(save, quiet);
  const s = relu.stats();

  ok(s.owned === total, "owned compte les pieces VISIBLES du catalogue : " + s.owned + " / " + total);
  ok(s.owned <= s.total, "il ne depasse jamais le total : " + s.owned + " <= " + s.total);
  ok(s.percent === 100, "l'avancement vaut 100 %, pas 101 : " + s.percent + " %");
  ok(s.horsCatalogue === fantomes.length,
     "et les pieces payees que le catalogue ne propose plus sont dites a part : "
     + s.horsCatalogue);

  /* La valeur et le compte parlent de la meme collection : les pieces
     VISIBLES possedees, comme le total ci-dessus. */
  const valeurAttendue = relu.items.filter((i) => pieceVisible(i) && relu.owns(i.id))
    .reduce((a, i) => a + i.price, 0);
  ok(s.value === valeurAttendue,
     "value porte sur ces memes pieces : " + s.value.toLocaleString("fr-FR"));

  /* Un coffre reparti a la main peut porter deux fois le meme id : le compte
     des fantomes ne doit pas se faire par soustraction de longueurs. */
  st.owned.push(st.owned[0], st.owned[1]);
  save.touch();
  const s2 = new CosmeticManager(save, quiet).stats();
  ok(s2.horsCatalogue === fantomes.length,
     "un doublon dans le coffre ne se compte pas comme une piece disparue : "
     + s2.horsCatalogue);

  /* Et l'equipement, lui, est bien oublie — c'est l'autre moitie de la regle. */
  ok(Object.keys(relu.equippedAll()).length === 0,
     "la piece disparue est desequipee, mais pas depossedee");

  /* Ce que l'en-tete affiche. */
  const ligne = app.match(/textContent = wallet\.collection\.(\w+) \+ " \/ " \+ wallet\.collection\.(\w+)/);
  ok(ligne !== null, "l'en-tete lit bien deux champs de collection");
  ok(ligne && ligne[1] === "owned" && ligne[2] === "total",
     "et ce sont owned et total : « " + s.owned + " / " + s.total + " »");

  fs.rmSync(dir, { recursive: true, force: true });
}

/* ====================================================================== */
console.log("\n=== La reconciliation nomme ce qu'elle ne sait pas placer ===");
{
  /* Le serveur annonce une piece que le catalogue embarque ne propose pas
     (une categorie retiree, ou une version de launcher en retard).
     `grant()` la refusait, la boucle de retrait ne la voyait pas, et aucune
     ligne n'en gardait trace : la piece disparaissait entre deux listes. */
  const { dir, cosmetics } = boutique(0);
  const piecesConnues = cosmetics.items.slice(0, 2).map((i) => i.id);
  const avertissements = [];

  const reconcilier = extraireFonction(main, "reconcileServerCosmetics", {
    reconciliation: { uuid: null, a: 0 },
    RECONCILIATION_COOLDOWN_MS: 60000,
    dernieresInconnues: "",
    /* Garde de la course achat/reconciliation : aucun achat en route. */
    achatsServeurEnCours: 0,
    achatServeurFiniA: 0,
    cosmeticRelay: {
      owned: async () => ({ ok: true, owned: [...piecesConnues, "categorie-retiree.un"] }),
    },
    cosmetics,
    notifs: { observerCosmetiques() {} },   // les cadeaux ne sont pas l'objet de ce test
    saveMgr: { flush() {} },
    BrowserWindow: { getAllWindows: () => [] },
    console: { log() {}, warn: (...a) => avertissements.push(a.join(" ")) },
  });

  const r = await reconcilier("uuid-test");
  ok(r.ok === true, "la reconciliation aboutit");
  ok(r.ajoutees.length === 2, "les pieces connues entrent au coffre : " + r.ajoutees.join(", "));
  ok(Array.isArray(r.inconnues) && r.inconnues.includes("categorie-retiree.un"),
     "celle que le catalogue ignore est rendue a part : " + JSON.stringify(r.inconnues));
  ok(avertissements.some((l) => /categorie-retiree\.un/.test(l)),
     "et elle est journalisee : " + (avertissements[0] || "(rien)"));

  /* Pas deux fois le meme paragraphe : la reconciliation repasse toutes les
     soixante secondes. */
  const avant = avertissements.length;
  await reconcilier("uuid-test", true);
  ok(avertissements.length === avant,
     "la meme liste n'est pas re-journalisee au releve suivant");

  fs.rmSync(dir, { recursive: true, force: true });
}

/* ====================================================================== */
console.log("\n=== Les nombres ecrits dans le code disent le vrai ===");
{
  /* Un nombre ecrit dans un commentaire est un fait enregistre, et il vieillit
     sans bruit. Le depot en portait deux : un total de catalogue d'avant le
     retrait des seize capes unies, et un compte de pieces non dessinees
     d'avant que soixante-quatre d'entre elles recoivent leur rendu. Les deux
     etaient justes le jour de leur ecriture, faux ensuite, et rien ne les
     relisait.
   *
   * On ne verifie pas une orthographe : on exige que tout nombre presente
   * comme un compte de pieces corresponde a un compte REELLEMENT mesurable
   * sur le catalogue. « 224 pieces » (la grille) et « 304 pieces » (celles
   * que le jeu dessine) passent donc ; « 224 » et « 308 » ne correspondent a
   * rien de mesurable et rougissent.
   *
   * Sa limite, qu'il faut connaitre : il ne lit que les chiffres. Un nombre
   * ecrit en lettres — « trois cent huit » — lui echappe, et deux s'etaient
   * glisses ainsi. Pretendre les attraper par expression reguliere donnerait
   * un garde qui ment sur sa portee. */
  const catalogue = buildCatalog();
  const total = catalogue.length;
  const nonRendues = catalogue.filter((i) => !RENDERABLE_SLOTS.has(i.slot)).length;
  const capesArt = catalogue.filter((i) => i.category === "capesart" || i.category === "capesanim").length;

  const comptesReels = new Set([
    total,
    total - capesArt,                 // la grille, categories x styles
    capesArt,                         // les capes illustrees
    catalogue.filter((i) => RENDERABLE_SLOTS.has(i.slot)).length,
    nonRendues,
  ]);
  /* Chaque categorie, aussi : un commentaire peut legitimement citer le
     compte d'une famille. */
  for (const c of new Set(catalogue.map((i) => i.category))) {
    comptesReels.add(catalogue.filter((i) => i.category === c).length);
  }

  /* On ne surveille que la prose au PRESENT : AUDIT.md et ETAT.md sont des
     journaux dates, et reecrire un constat passe serait falsifier le
     journal. */
  const surveilles = [
    "core/ShopManager.js", "core/CosmeticCatalog.js", "core/CosmeticInstaller.js",
    "renderer/app.js", "README.md",
    "tests/boutique-filtres.test.js", "tests/boutique-chaine-filtres.test.js",
    "tests/shop.test.js", "tests/boutique-lots.test.js",
  ];
  const perimes = [];
  for (const f of surveilles) {
    for (const m of lire(f).matchAll(/(\d{3})\s*(pieces|pièces|cartes|articles)/g)) {
      if (!comptesReels.has(Number(m[1]))) perimes.push(f + " : « " + m[0] + " »");
    }
  }
  ok(perimes.length === 0,
     perimes.length ? "nombres qui ne correspondent a aucun compte du catalogue :\n       "
                      + perimes.join("\n       ")
                    : surveilles.length + " fichiers relus, chaque compte cite est mesurable"
                      + " (catalogue : " + total + ", grille : " + (total - capesArt)
                      + ", rendues : " + (total - nonRendues) + ")");

  ok(nonRendues === 16,
     "pieces que rien ne dessine en jeu : " + nonRendues
     + " (les fonds de launcher, et eux seuls)");
  ok(catalogue.filter((i) => LAUNCHER_SLOTS.has(i.slot)).length === nonRendues,
     "toutes rangees dans LAUNCHER_SLOTS : aucune piece n'est inerte");
}

console.log(fails ? "\n" + fails + " echec(s)" : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
})().catch((e) => {
  console.log("  ECHEC  le scenario s'est rompu : " + (e && e.stack || e));
  process.exit(1);
});
