/* Regression : le bouton "Reclamer un code" doit fonctionner meme quand le
   catalogue de cosmetiques ne se charge pas.

   Ce cas exact a ete signale par l'utilisateur et n'etait couvert par aucun
   test : le bouton etait branche dans initShop(), qui sortait en silence si
   eg.shopMeta() echouait. Le bouton restait alors visible mais totalement
   inerte, sans le moindre message d'erreur — impossible a diagnostiquer
   depuis l'interface. */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require(ROOT + "/node_modules/jsdom");

const DIR = ROOT + "/renderer";
const html = fs.readFileSync(path.join(DIR, "index.html"), "utf8");

let fails = 0;
const errors = [];
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* Pont volontairement casse cote catalogue, fonctionnel cote codes : c'est
   la combinaison qui reproduit le bug signale. */
const eg = {
  cfgGet: async () => ({ mods: {}, servers: [], authMode: "offline" }),
  cfgSet: async (p) => p,
  appInfo: async () => ({ version: "1.11.0", electron: "27", node: "18", chrome: "118", platform: "win32", dataDir: "C:\\d" }),
  /* Le launcher previent le joueur quand sa version est depassee. Le
     stub rend « a jour » : ces tests portent sur autre chose, et un
     bandeau de mise a jour parasiterait leurs assertions de journal. */
  versionCheck: async () => ({ ok: true, courante: "1.11.0", aJour: true }),
  versionsList: async () => ({ ok: true, versions: [] }),
  authRestore: async () => ({ ok: false }),
  onWinState: () => {}, onAuthCode: () => {}, onAuthTick: () => {},
  onGameProgress: () => {}, onGameLog: () => {}, onGameExit: () => {},
  /* Canal d'anomalie anti-triche : app.js s'y abonne au chargement, donc
     son absence fait echouer l'evaluation entiere du fichier. */
  onModsAnomalie: () => {},
  /* Centre de notifications : app.js s'y abonne au chargement. */
  onNotifNouvelle: () => {},
  onDonnees: () => {},
  comptesListe: async () => ({ ok: true, msa: false, principal: null, autres: [], selectionne: null }),
  comptesVerifier: async () => ({ ok: false }),
  comptesAjouter: async () => ({ ok: false }),
  comptesRetirer: async () => ({ ok: false }),
  comptesChoisir: async () => ({ ok: true }),
  synchroCadeaux: async () => ({ ok: true }),
  enLigne:     async () => ({ ok: false }),
  dossiersJeu: async () => ({ ok: true, existe: false, resourcepacks: [], shaderpacks: [], mondes: [], datapacks: [], captures: [] }),
  notifsEtat:  async () => ({ liste: [], nonLues: 0 }),
  notifsLues:  async () => ({ liste: [], nonLues: 0 }),
  notifsVider: async () => ({ liste: [], nonLues: 0 }),
  onCosmetiquesResync: () => {},
  onCoinsChanged: () => {},
  securityAudit: async () => ({ checks: [] }),
  javaStatus: async () => ({ autoJava: true, managed: [], bytes: 0, system: [] }),
  serverPing: async () => ({ ok: false }),

  // Le catalogue echoue — c'est la panne simulee.
  shopMeta: async () => { throw new Error("catalogue indisponible"); },
  shopList: async () => { throw new Error("catalogue indisponible"); },
  cosmeticEquipped: async () => ({}),

  // Les codes, eux, fonctionnent parfaitement.
  walletGet: async () => ({ balance: 0, collection: { owned: 0, total: 224 },
                            redeemedCodes: 2, totalCodes: 5 }),
  promoRedeem: async (code) =>
    code && code.length > 200
      ? { ok: true, coins: 25000, balance: 25000, message: "+25 000 Ory Coins" }
      : { ok: false, code: "invalide", message: "Code invalide." },
};

const dom = new JSDOM(html, {
  runScripts: "outside-only",
  pretendToBeVisual: true,
  url: "http://localhost/",
  beforeParse(w) {
    w.eg = eg;
    w.navigator.clipboard = { writeText: async () => {} };
    if (typeof w.matchMedia !== "function") {
      w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    }
  },
});

const w = dom.window;
global.window = w;
global.document = w.document;
w.console.error = (...a) => errors.push("console.error: " + a.join(" "));

const $ = (id) => w.document.getElementById(id);

(async () => {
  try {
    w.eval(fs.readFileSync(path.join(DIR, "app.js"), "utf8"));
  } catch (e) {
    console.log("  ECHEC  chargement app.js : " + e.message);
    process.exitCode = 1;
    return;
  }

  await wait(200);

  console.log("\n=== Bug signale : reclamation inerte quand la boutique echoue ===");

  /* Le bouton « Reclamer un code » a quitte la barre de la boutique : il
     encombrait l'en-tete pour un geste qu'on fait deux fois par an. La
     FONCTION n'a pas disparu — elle se rejoint par la recherche, seul chemin
     desormais. Ce test suit donc ce chemin-la, exactement comme un joueur.

     Son objet n'a pas change : la modale doit s'ouvrir MEME quand le
     catalogue a echoue. C'est le bug signale a l'origine. */
  ok($("palModal") !== null, "la palette de recherche existe dans la page");

  // On ouvre la Boutique : le catalogue va echouer.
  const nav = w.document.querySelector('[data-go="shop"]');
  if (nav) nav.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await wait(300);

  ok($("shopGrid").textContent.includes("indisponible"),
     "l'echec du catalogue est signale a l'utilisateur, pas silencieux");

  /* Le point du bug : malgre l'echec, la reclamation doit rester atteignable.
     On passe par la recherche, comme un joueur : ouvrir, taper, valider. */
  $("palBtn").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await wait(120);
  ok(!$("palModal").hidden, "la palette s'ouvre");

  $("palInput").value = "code";
  $("palInput").dispatchEvent(new w.Event("input", { bubbles: true }));
  await wait(120);

  const premier = w.document.querySelector(".pal-item");
  ok(premier !== null && /code/i.test(premier.textContent),
     "elle propose la reclamation : " + (premier ? premier.textContent.trim() : "rien"));

  premier.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await wait(250);

  ok(!$("claimModal").hidden,
     "et la modale s'ouvre MEME si le catalogue a echoue");

  ok($("claimCount").textContent.includes("2"),
     "le nombre de codes deja utilises est affiche : " + $("claimCount").textContent);

  console.log("\n=== La reclamation elle-meme fonctionne dans cet etat ===");

  $("claimInput").value = "trop-court";
  $("claimGo").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await wait(800);
  ok($("claimState").textContent.includes("invalide"),
     "code invalide refuse : " + $("claimState").textContent);

  $("claimInput").value = "A".repeat(250);
  $("claimGo").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await wait(800);
  ok($("claimState").textContent.includes("25 000"),
     "code valide accepte : " + $("claimState").textContent);

  console.log("\n=== La modale se ferme correctement ===");
  $("claimCancel").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await wait(100);
  ok($("claimModal").hidden, "fermeture par le bouton");

  ok(errors.length === 0, "aucune erreur console : " + (errors[0] || "aucune"));

  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
