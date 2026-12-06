"use strict";

/* Deux filtres de plus, et une ligne qui dit ce que le filtre a donne.
 *
 * Ce que la boutique savait deja faire : chercher, trier, filtrer par
 * categorie, style, rarete et possession. Ce qu'elle ne savait pas :
 *
 *   - ne montrer que ce qui se VOIT en jeu. Chaque carte portait bien la
 *     mention « Visible en jeu », mais la lire piece par piece sur tout le
 *     catalogue ne sert a rien ;
 *   - ne montrer que ce qu'on peut s'OFFRIR. Le solde etait deja calcule
 *     pour griser le bouton, et ne servait a rien de plus ;
 *   - dire combien de pieces le filtre a retenues, et ce qu'elles coutent.
 *     Le compteur d'en-tete dit la collection entiere et ne bouge pas quand
 *     on filtre.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require("jsdom");

const { CosmeticManager, ShopManager, requeteSure } =
  require(path.join(ROOT, "core/ShopManager.js"));
const { RENDERABLE_SLOTS } = require(path.join(ROOT, "core/CosmeticInstaller.js"));

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

function boutique(solde) {
  const save = { get: () => ({}), set: () => {} };
  const muet = { info() {}, warn() {}, error() {} };
  const cosmetics = new CosmeticManager(save, muet);
  const currency = { balance: solde, onChange() {} };
  return { shop: new ShopManager(cosmetics, currency, save, muet), cosmetics, currency };
}

(async () => {
  console.log("\n=== Visible en jeu : la partition est exacte ===");
  {
    const { shop } = boutique(1000);
    const tout = shop.list({});
    const rendus = shop.list({ effet: "jeu" });
    const launcher = shop.list({ effet: "launcher" }).concat(shop.list({ effet: "inactif" }));

    ok(rendus.length + launcher.length === tout.length,
       "les deux moities recouvrent le catalogue : "
       + rendus.length + " + " + launcher.length + " = " + tout.length);
    ok(rendus.length > 0 && launcher.length > 0,
       "et aucune n'est vide : " + rendus.length + " / " + launcher.length);

    /* Le filtre doit s'accorder avec la seule source de verite, pas avec une
       liste recopiee a cote. Une divergence promettrait un rendu qui n'arrive
       pas — ou cacherait une piece qui s'affiche tres bien. */
    ok(rendus.every((i) => RENDERABLE_SLOTS.has(i.slot)),
       "tout ce qui est dit rendu l'est vraiment");
    ok(launcher.every((i) => !RENDERABLE_SLOTS.has(i.slot)),
       "et rien de rendu ne se cache dans l'autre moitie");
  }

  console.log("\n=== Dans mon budget : le solde decide, et rien d'autre ===");
  {
    const { shop } = boutique(300);
    const abordables = shop.list({ affordable: true });
    const tout = shop.list({});

    ok(abordables.length > 0 && abordables.length < tout.length,
       "le filtre retranche sans tout vider : " + abordables.length + " / " + tout.length);
    ok(abordables.every((i) => i.price <= 300),
       "aucune piece hors de portee : max "
       + Math.max.apply(null, abordables.map((i) => i.price)));

    /* Le solde change, la liste doit suivre. Un filtre calcule une fois pour
       toutes se figerait au solde du demarrage, et le joueur croirait ne
       jamais rien pouvoir s'offrir de plus. */
    const riche = boutique(100000);
    ok(riche.shop.list({ affordable: true }).length === tout.length,
       "avec de quoi tout payer, plus rien n'est retranche");

    const pauvre = boutique(0);
    ok(pauvre.shop.list({ affordable: true }).length === 0,
       "sans un coin, la liste est vide : " + pauvre.shop.list({ affordable: true }).length);
  }

  console.log("\n=== Les filtres se combinent ===");
  {
    const { shop } = boutique(500);
    const combine = shop.list({ effet: "jeu", affordable: true, rarity: "rare" });
    ok(combine.every((i) =>
         RENDERABLE_SLOTS.has(i.slot) && i.price <= 500 && i.rarity === "rare"),
       "les trois conditions tiennent ensemble : " + combine.length + " piece(s)");
    ok(combine.length > 0, "et le resultat n'est pas vide");
  }

  console.log("\n=== L'interface : le resume suit le filtre ===");
  {
    /* On monte le vrai renderer/app.js dans jsdom, avec la vraie boutique
       derriere le pont. Un double du catalogue mentirait sur les nombres,
       qui sont precisement ce qu'on verifie. */
    const { shop } = boutique(300);
    const meta = shop.meta();

    const eg = new Proxy({
      cfgGet: async () => ({ authMode: "offline", mods: {}, servers: [], account: null }),
      appInfo: async () => ({ version: "test" }),
      modCatalog: async () => [],
      modsVersions: async () => require(ROOT + "/core/ModsParVersion").table(),
      walletGet: async () => ({ balance: 300, playtime: { totalMs: 0 }, collection: {} }),
      shopMeta: async () => JSON.parse(JSON.stringify(meta)),
      shopIcons: async () => shop.icons(),
      /* Par `requeteSure`, comme le vrai pont — et non `shop.list(q)`.
       *
       * Ce double transmettait l'objet entier, alors que `main.js` recopiait
       * six champs sur huit. Les filtres « rendu » et « budget » etaient donc
       * verts ici et inertes chez le joueur : le test montait le vrai
       * renderer et la vraie boutique, mais passait a cote du seul maillon
       * casse. Le pont partage la liste des champs avec le coeur depuis ;
       * `boutique-chaine-filtres.test.js` garde cet accord. */
      shopList: async (q) => shop.list(requeteSure(q)),
    }, { get: (t, k) => k in t ? t[k]
        : (typeof k === "string" ? async () => ({ ok: true }) : undefined) });

    const html = fs.readFileSync(path.join(ROOT, "renderer/index.html"), "utf8");
    const dom = new JSDOM(html, {
      runScripts: "outside-only", pretendToBeVisual: true, url: "http://localhost/",
      beforeParse(w) {
        w.eg = eg;
        w.navigator.clipboard = { writeText: async () => {} };
        w.onerror = () => {};
      },
    });
    const w = dom.window;
    if (typeof w.matchMedia !== "function") {
      w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {},
        addListener() {}, removeListener() {} });
    }
    const erreurs = [];
    w.console.error = (...a) => erreurs.push(a.join(" "));
    w.eval(fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8"));

    w.document.querySelector('[data-go="shop"]')
      .dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 200));

    const resume = () => w.document.getElementById("shopResume").textContent;

    /* Le nombre se DEDUIT du catalogue.
       Il etait ecrit en dur — 308 — et le retrait des seize capes unies l'a
       rendu faux du jour au lendemain, pour une raison sans rapport avec ce
       que ce test protege : que le resume suive le filtre. */
    const total = require(ROOT + "/core/CosmeticCatalog").buildCatalog().length;
    ok(new RegExp("^" + total + " pieces").test(resume()),
       "sans filtre, le resume compte tout le catalogue (" + total + ") : " + resume());

    const champ = w.document.getElementById("shopRendu");
    ok(champ !== null, "le filtre « rendu » existe dans le balisage");

    /* Ce bloc filtrait sur « Pas encore actif » : soixante-quatre pieces que
       rien ne dessinait. Il n'en reste AUCUNE — les chapeaux, etiquettes,
       animations puis emotes ont tous recu leur rendu — et un filtre qui ne
       peut plus rendre qu'une grille vide a quitte l'interface.

       Ce que ce test protege n'a pas change : le resume suit le filtre, et
       chaque carte annonce son etat. On le verifie donc sur l'etat qui reste
       minoritaire, « Actif dans le launcher » — seize fonds, qui ne se
       dessineront jamais en jeu par nature. */
    champ.value = "launcher";
    champ.dispatchEvent(new w.Event("change", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 200));

    const attenduLauncher = shop.list({ effet: "launcher" }).length;
    ok(resume().indexOf(String(attenduLauncher) + " pieces") === 0,
       "le resume suit le filtre : " + resume());
    ok(attenduLauncher > 0 && attenduLauncher < total,
       "et ce n'est pas le catalogue entier : " + attenduLauncher + " / " + total);

    /* Ces cartes doivent le DIRE, pas seulement etre filtrables. */
    const badges = [...w.document.querySelectorAll("#shopGrid .piece-ingame")]
      .map((e) => e.textContent);
    ok(badges.length > 0 && badges.every((t) => t === "Actif dans le launcher"),
       "chaque carte annonce son etat reel : " + (badges[0] || "(aucune)"));

    /* Et l'option retiree ne doit pas revenir seule : elle ne se justifierait
       que si une piece retombait dans cet etat, ce que le coeur signalerait. */
    ok(champ.querySelector('option[value="inactif"]') === null,
       "le filtre ne propose plus un etat que plus aucune piece n'occupe");
    ok(shop.list({ effet: "inactif" }).length === 0,
       "et le catalogue confirme : aucune piece inerte");

    /* Le resume doit dire le budget, pas seulement le compte : c'est la
       raison d'etre de la ligne. */
    champ.value = "";
    champ.dispatchEvent(new w.Event("change", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 200));
    ok(/dans ton budget/.test(resume()) && /reste [\d   ]+ OC/.test(resume()),
       "il annonce le budget et le reste a payer : " + resume());

    ok(erreurs.length === 0, "aucune erreur : " + erreurs.join(" | "));
  }

  console.log(fails ? "\n" + fails + " echec(s)" : "\nTous les tests passent");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  ECHEC  le scenario s'est rompu : " + (e && e.stack || e)); process.exit(1); });
