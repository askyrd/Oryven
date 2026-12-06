/* Un seul solde, quel que soit l'ecran qui le montre.
 *
 * ------------------------------------------------------------------------
 * Ce qui s'est passe
 * ------------------------------------------------------------------------
 *
 * Le proprietaire lisait vingt-huit Ory Coins dans le launcher et dans le
 * menu en jeu, quinze mille dans la boutique — trois ecrans du meme client,
 * au meme instant, pour le meme compte.
 *
 * Aucun des trois ne mentait. Ils lisaient deux portefeuilles differents :
 *
 *   - `CurrencyManager` tient le portefeuille LOCAL, celui des parties hors
 *     ligne. En mode Microsoft, `PlaytimeManager` cesse de l'alimenter (voir
 *     son `shouldAward`) : il reste fige a la valeur qu'il avait le jour de
 *     la connexion. Vingt-huit.
 *
 *   - Le relais tient le portefeuille SERVEUR. C'est lui que le temps de jeu
 *     alimente et que les achats debitent. Quinze mille.
 *
 * La boutique interrogeait le bon. La pastille du launcher etait peinte une
 * seule fois, au chargement de la page — donc avant meme que la session
 * Microsoft soit retablie — et plus rien ne la detrompait. La pastille du
 * menu en jeu lisait `equipped.json`, ecrit une fois juste avant le
 * lancement, et rempli avec le portefeuille local par-dessus le marche.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier verifie
 * ------------------------------------------------------------------------
 *
 * Le comportement, pas la forme du code : un test qui cherche un appel dans
 * une source dirait « present » a un appel place au mauvais endroit. On
 * exerce donc l'API locale reelle, un vrai ShopManager et un vrai
 * CosmeticInstaller.
 */

const path = require("path");
const fs = require("fs");
const os = require("os");
const ROOT = path.resolve(__dirname, "..");

const { LocalApi } = require(ROOT + "/core/LocalApi");
const { SaveManager } = require(ROOT + "/core/SaveManager");
const { CurrencyManager } = require(ROOT + "/core/CurrencyManager");
const { CosmeticManager, ShopManager } = require(ROOT + "/core/ShopManager");
const { CosmeticInstaller } = require(ROOT + "/core/CosmeticInstaller");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const quiet = { info() {}, warn() {}, error() {} };

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "eg-solde-"));

(async () => {

  console.log("\n=== La boutique juge l'abordable sur le solde qui fait foi ===");
  {
    const dir = tmp();
    const save = new SaveManager(dir, quiet); save.load();
    const currency = new CurrencyManager(save, quiet);
    const cosmetics = new CosmeticManager(save, quiet);
    const shop = new ShopManager(cosmetics, currency, save, quiet);

    /* Le portefeuille local du proprietaire, tel qu'il etait : vingt-huit
       coins, figes depuis sa connexion Microsoft. */
    currency.credit(28, "amorcage test");

    ok(shop.soldeServeur === null,
       "aucun solde serveur tant qu'aucune session ne l'a fourni");
    ok(shop.soldeAffiche === 28,
       "sans session, c'est le portefeuille local qui parle : " + shop.soldeAffiche);

    /* On cherche une piece hors de portee du local mais largement dans celle
       du portefeuille serveur. C'est tout le cas qui nous occupe. */
    const cher = shop.list({}).find((i) => i.price > 28 && i.price < 15000);
    ok(!!cher, "une piece existe entre les deux soldes (" + (cher && cher.price) + " OC)");

    ok(cher.affordable === false,
       "hors ligne, elle est bien hors de portee");

    // La session Microsoft s'etablit : le relais annonce le vrai solde.
    shop.soldeServeur = 15000;

    ok(shop.soldeAffiche === 15000,
       "le solde serveur prime des qu'il existe : " + shop.soldeAffiche);

    const apres = shop.list({}).find((i) => i.id === cher.id);
    ok(apres.affordable === true,
       "la meme piece devient abordable — c'est ce que le joueur voyait grise");

    /* Le filtre « dans mon budget » lisait le meme mauvais solde : il ne
       proposait donc presque rien a un joueur connecte. */
    const budget = shop.list({ affordable: true });
    ok(budget.length > 0 && budget.some((i) => i.id === cher.id),
       "le filtre « dans mon budget » suit la meme source (" + budget.length + " pieces)");

    /* Et dans l'autre sens : la deconnexion doit rendre la main au local,
       sinon on continue d'afficher le portefeuille d'un compte qu'on a
       quitte. */
    shop.soldeServeur = null;
    ok(shop.soldeAffiche === 28, "a la deconnexion, retour au portefeuille local");

    /* Un solde serveur a zero n'est pas « pas de solde serveur ». Un
       portefeuille vide doit s'afficher vide, pas se faire remplacer par
       les vingt-huit coins du local. */
    shop.soldeServeur = 0;
    ok(shop.soldeAffiche === 0,
       "zero est un solde, pas une absence de solde");
  }

  console.log("\n=== Le fichier lu par le jeu porte le solde impose ===");
  {
    const dir = tmp();
    const save = new SaveManager(dir, quiet); save.load();
    const currency = new CurrencyManager(save, quiet);
    const cosmetics = new CosmeticManager(save, quiet);
    currency.credit(28, "amorcage test");

    const gameDir = path.join(dir, "minecraft");
    const inst = new CosmeticInstaller(
      gameDir, path.join(ROOT, "assets", "cosmetics"), cosmetics, quiet, currency);

    const lire = () => JSON.parse(
      fs.readFileSync(path.join(gameDir, "evergreen", "equipped.json"), "utf8"));

    inst.write();
    ok(lire().coins === 28,
       "sans argument, le portefeuille local — le bon en hors-ligne");

    inst.write(15000);
    ok(lire().coins === 15000,
       "avec un solde impose, c'est lui qui part au jeu");

    /* Zero doit passer. Un `solde || this.currency.balance` aurait ici
       rendu vingt-huit, et un joueur au portefeuille vide aurait vu des
       coins qu'il n'a pas. */
    inst.write(0);
    ok(lire().coins === 0, "un solde a zero est transmis tel quel");

    /* Le relais peut etre muet : on ne doit pas empecher de jouer, on
       retombe sur le local. */
    inst.write(null);
    ok(lire().coins === 28, "relais muet : repli sur le local, pas d'echec");
  }

  console.log("\n=== L'API locale sert le solde, et rien d'autre ===");
  {
    const JETON = "0".repeat(64);
    let soldeServi = 15000;
    let lever = false;

    const api = new LocalApi(quiet, {
      token: JETON,
      onPortefeuille: async () => {
        if (lever) throw new Error("relais injoignable");
        return soldeServi;
      },
    });

    const r = await api.start(18844);
    ok(r.ok, "API demarree");

    const appel = (jeton) => fetch(api.endpoint + "/v1/wallet", {
      headers: jeton ? { "X-EverGreen-Local": jeton } : {},
    });

    let res = await appel(JETON);
    ok(res.status === 200, "200 avec le jeton local");
    let body = await res.json();
    ok(body.ok === true && body.coins === 15000,
       "le solde du launcher, tel quel : " + body.coins);

    /* La route ne doit rendre QUE le solde. `/v1/shop` fait resynchroniser
       les possessions avec le relais et renvoie trois cents pieces : c'est
       le prix d'une boutique, pas celui d'une pastille redessinee a chaque
       ouverture de menu. */
    ok(!("items" in body), "aucun catalogue dans la reponse");
    ok(Object.keys(body).sort().join(",") === "coins,ok",
       "deux champs, pas un de plus : " + Object.keys(body).join(","));

    res = await appel(null);
    ok(res.status === 401, "401 sans jeton — une page web ne lira pas le solde");
    res = await appel("f".repeat(64));
    ok(res.status === 401, "401 avec un mauvais jeton");

    /* Un relais muet doit se voir comme tel. Repondre 200 avec zero ferait
       lire « portefeuille vide » a une panne de reseau — c'est exactement
       le genre de mensonge qui a fait chercher ailleurs pendant des jours. */
    lever = true;
    res = await appel(JETON);
    ok(res.status === 502, "502 quand le launcher n'a pas le solde, pas 200 a zero");
    lever = false;

    // Zero est un solde. Il doit traverser sans etre pris pour une absence.
    soldeServi = 0;
    body = await (await appel(JETON)).json();
    ok(body.ok === true && body.coins === 0, "un portefeuille vide s'annonce vide");

    await api.stop();
  }

  console.log("\n=== Sans launcher a l'ecoute, la route le dit ===");
  {
    const JETON = "1".repeat(64);
    const api = new LocalApi(quiet, { token: JETON });   // aucun onPortefeuille
    await api.start(18845);

    const res = await fetch(api.endpoint + "/v1/wallet", {
      headers: { "X-EverGreen-Local": JETON },
    });
    ok(res.status === 501, "501 : la route existe, personne ne peut y repondre");

    await api.stop();
  }

  console.log("\n=== Le launcher annonce le solde a chaque changement de source ===");
  {
    /* Ici la lecture de source est legitime : ce qu'on verifie est le
       CABLAGE — qu'aucune des trois transitions de session n'a ete oubliee.
       Aucun test ne peut faire tourner l'IPC d'Electron hors d'Electron. */
    const main = fs.readFileSync(ROOT + "/main.js", "utf8");

    ok(/async function annoncerSolde\(/.test(main),
       "une seule fonction annonce le solde");
    ok(/annoncerSolde\("connexion"\)/.test(main), "annonce apres connexion");
    ok(/annoncerSolde\("reprise"\)/.test(main),
       "annonce apres reprise de session — le cas du demarrage, celui qui manquait");
    ok(/annoncerSolde\("deconnexion"\)/.test(main), "annonce apres deconnexion");

    /* L'annonce passe par le canal que l'interface ecoute deja. En ouvrir un
       second obligerait a maintenir deux chemins pour le meme chiffre. */
    const annonce = main.slice(main.indexOf("async function annoncerSolde("));
    ok(/coins-changed/.test(annonce.slice(0, 1400)),
       "sur « coins-changed », le canal que la pastille ecoute deja");
    ok(/delta: 0/.test(annonce.slice(0, 1400)),
       "delta nul : changer de source n'est pas un gain, rien ne doit sonner");

    /* Un relais muet ne doit pas faire tomber la pastille a zero. */
    ok(/shop\.soldeServeur = w\.coins/.test(main),
       "le dernier solde serveur connu est retenu");
    ok(/shop\.soldeServeur = null/.test(main),
       "et oublie des que la session disparait");
  }

  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
