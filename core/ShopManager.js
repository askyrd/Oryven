"use strict";

const { montant } = require("./Montants");
const Animees = require("./CapesAnimees");
const CapesPhoto = require("./CapesPhoto");
const { svgPhoto } = require("./cape-photo");
const Effets = require("./cape-effets");
const { buildCatalog, CATEGORIES, CATEGORIE_CAPES_ART, CATEGORIE_CAPES_ANIM, STYLES, RARITIES, pieceVisible } = require("./CosmeticCatalog");
/* L'unique source de verite sur ce qui se dessine en jeu. La boutique s'y
   refere plutot que d'en tenir une troisieme copie : l'interface en avait
   deja une, et deux listes qui doivent rester d'accord finissent toujours
   par diverger en silence. */
const { effetDe, EFFETS } = require("./CosmeticInstaller");

/* Ordre des raretes pour le tri, DEDUIT de RARITIES.
 *
 * L'ordre du tableau est celui de la rarete par construction : `rarityFor()`
 * y cherche la premiere borne `max` qui contient le prix, ce qui n'a de sens
 * que sur des bornes croissantes.
 *
 * Il etait ecrit une seconde fois ici, en dur — `{ common: 0, rare: 1, ... }`
 * — dans le fichier qui s'ouvre justement sur « deux listes qui doivent
 * rester d'accord finissent toujours par diverger en silence ». Une rarete
 * ajoutee a RARITIES et oubliee ici ne levait rien : `RANG[x]` valant
 * `undefined`, la difference donnait NaN, le `|| a.price - b.price` l'avalait,
 * et la piece se faisait trier au PRIX contre les autres — un comparateur non
 * transitif, donc un ordre qui depend de l'algorithme de tri. Silencieux de
 * bout en bout. */
const RANG = Object.fromEntries(RARITIES.map((r, i) => [r.id, i]));

/**
 * CosmeticManager — possession et equipement.
 *
 * Ne connait rien aux prix ni a la monnaie : il repond seulement aux
 * questions « cette piece est-elle possedee » et « qu'est-ce qui est equipe ».
 * La separation avec ShopManager permet de changer plus tard le mode
 * d'acquisition (recompense, evenement, offre) sans toucher a l'equipement.
 */
class CosmeticManager {
  constructor(save, logger = console) {
    this.save = save;
    this.log = logger;

    this.items = buildCatalog();
    this.byId = new Map(this.items.map((i) => [i.id, i]));

    // Un emplacement ne peut porter qu'une piece a la fois. On ne peut pas
    // avoir deux capes, mais on peut avoir une cape et des ailes.
    this.slots = [...new Set(this.items.map((i) => i.slot))];

    this.oublierPiecesDisparues();
  }

  /**
   * Desequipe ce que le catalogue ne propose plus.
   *
   * Un catalogue evolue : une categorie entiere peut en sortir — c'est
   * arrive aux seize capes unies, remplacees par les capes illustrees. Ce
   * qui etait equipe reste alors ecrit dans la sauvegarde et designe une
   * piece qui n'existe plus.
   *
   * Rien ne PLANTE : `get()` rend null, `CosmeticInstaller.write()` saute
   * l'entree, la boutique ne l'affiche pas. Mais l'emplacement reste occupe
   * par un fantome — le launcher se croit porteur d'une cape, n'en dessine
   * aucune, et equiper une autre cape semble ne rien changer puisque
   * l'ancienne est deja « en place ». Une panne silencieuse de plus, du
   * genre exact que ce projet passe son temps a fermer.
   *
   * La POSSESSION, elle, n'est pas touchee. Le joueur a paye ; si la piece
   * revient un jour au catalogue, elle lui appartient toujours. Une ligne
   * inerte dans un tableau ne coute rien, contrairement a un remboursement
   * qu'on ne saurait pas refaire a l'envers.
   */
  oublierPiecesDisparues() {
    const st = this.save.get();
    if (!st || !st.equipped || typeof st.equipped !== "object") return [];

    const disparues = [];
    for (const [slot, id] of Object.entries(st.equipped)) {
      if (id && !this.byId.has(id)) {
        delete st.equipped[slot];
        disparues.push(id);
      }
    }

    if (disparues.length) {
      this.save.touch();
      this.log.info("Cosmetiques retires du catalogue, desequipes : "
                    + disparues.join(", "));
    }
    return disparues;
  }

  get(id) {
    return this.byId.get(id) || null;
  }

  owns(id) {
    const st = this.save.get();
    return Array.isArray(st.owned) && st.owned.includes(id);
  }

  /**
   * Identifiants des pieces possedees.
   *
   * `stats()` rend un COMPTE, pas une liste : la reconciliation avec le
   * serveur a besoin de savoir LESQUELLES, pour trouver celles que le serveur
   * ne connait plus. Copie defensive — l'appelant itere pendant que revoke()
   * modifie le tableau d'origine.
   */
  ownedIds() {
    const st = this.save.get();
    return Array.isArray(st.owned) ? [...st.owned] : [];
  }

  /**
   * Ajoute une piece au coffre. L'achat lui-meme est du ressort de ShopManager.
   *
   * @param {boolean} [local] la piece est octroyee par le LAUNCHER seul,
   *   sans confirmation du serveur — c'est le cas de tout achat hors ligne.
   *
   * ------------------------------------------------------------------------
   * Pourquoi l'origine est notee
   * ------------------------------------------------------------------------
   *
   * Sans elle, `owned` melange deux choses que la reconciliation doit
   * distinguer : ce que le serveur a confirme, et ce que le launcher s'est
   * accorde tout seul. Les deux se ressemblaient trait pour trait — mesure
   * faite, les deux identifiants tombaient dans le meme tableau et rien
   * d'autre.
   *
   * La consequence etait un mensonge affiche au joueur. `reconcileServerCosmetics`
   * retire tout ce que le serveur ne connait pas — a raison : accepter
   * l'inverse laisserait quiconque farmer des coins hors ligne puis reclamer
   * les pieces sur son compte. Mais l'interface annoncait « retiree de ton
   * coffre par l'administration », et une piece achetee hors ligne n'a ete
   * retiree par personne : elle n'a jamais existe cote serveur. Le launcher
   * accusait un tiers innocent d'un changement de mode, et gardait les coins.
   */
  grant(id, local = false) {
    const item = this.get(id);
    if (!item) return { ok: false, error: "piece inconnue" };
    if (this.owns(id)) return { ok: false, error: "deja possedee" };

    const st = this.save.get();
    if (!Array.isArray(st.owned)) st.owned = [];
    st.owned.push(id);

    if (local) {
      if (!Array.isArray(st.ownedLocal)) st.ownedLocal = [];
      if (!st.ownedLocal.includes(id)) st.ownedLocal.push(id);
    }

    this.save.touch();
    return { ok: true, item, local: local === true };
  }

  /**
   * Cette piece a-t-elle ete octroyee par le launcher seul ?
   *
   * Faux pour une sauvegarde d'avant ce champ : on ne devine pas une origine
   * qu'on n'a pas notee, et le comportement y reste celui d'avant. Dire
   * « achetee hors ligne » sans le savoir serait le meme defaut dans l'autre
   * sens.
   */
  achatLocal(id) {
    const st = this.save.get();
    return Array.isArray(st.ownedLocal) && st.ownedLocal.includes(id);
  }

  /**
   * Retire une piece du coffre.
   *
   * Le pendant de `grant()`, qui n'existait pas : la reconciliation avec le
   * serveur ne savait donc qu'AJOUTER. Une piece retiree par un
   * administrateur restait possedee par le launcher pour toujours, et le
   * joueur continuait a l'equiper — l'incoherence exacte que le serveur est
   * cense trancher.
   *
   * Desequipe au passage. Sans cela le joueur porterait une piece absente de
   * son coffre : elle disparaitrait de la boutique tout en restant visible en
   * jeu, ce qui est plus deroutant que le probleme d'origine.
   */
  revoke(id) {
    const st = this.save.get();
    if (!Array.isArray(st.owned) || !st.owned.includes(id)) {
      return { ok: false, error: "non possedee" };
    }

    /* Lu AVANT le retrait : apres, l'origine a disparu avec l'entree. */
    const local = this.achatLocal(id);

    st.owned = st.owned.filter((x) => x !== id);
    if (Array.isArray(st.ownedLocal)) {
      st.ownedLocal = st.ownedLocal.filter((x) => x !== id);
    }

    let desequipee = false;
    if (st.equipped && typeof st.equipped === "object") {
      for (const [slot, porte] of Object.entries(st.equipped)) {
        if (porte === id) { delete st.equipped[slot]; desequipee = true; }
      }
    }

    this.save.touch();
    /* `local` remonte a l'appelant : c'est lui qui en tire le message, et il
       ne pourrait plus le retrouver une fois le retrait fait. */
    return { ok: true, id, desequipee, local };
  }

  equipped(slot) {
    const st = this.save.get();
    return (st.equipped && st.equipped[slot]) || null;
  }

  equippedAll() {
    const st = this.save.get();
    return Object.assign({}, st.equipped);
  }

  equip(id) {
    const item = this.get(id);
    if (!item) return { ok: false, error: "piece inconnue" };
    if (!this.owns(id)) return { ok: false, error: "piece non possedee" };

    const st = this.save.get();
    if (!st.equipped || typeof st.equipped !== "object") st.equipped = {};

    const previous = st.equipped[item.slot] || null;
    st.equipped[item.slot] = id;
    this.save.touch();

    return { ok: true, item, slot: item.slot, replaced: previous };
  }

  unequip(slotOrId) {
    const st = this.save.get();
    if (!st.equipped) return { ok: false, error: "rien d'equipe" };

    // On accepte indifferemment un emplacement ou un identifiant de piece :
    // l'interface a l'un ou l'autre sous la main selon l'endroit ou l'on clique.
    let slot = slotOrId;
    if (this.byId.has(slotOrId)) slot = this.byId.get(slotOrId).slot;

    if (!st.equipped[slot]) return { ok: false, error: "emplacement vide" };

    const removed = st.equipped[slot];
    delete st.equipped[slot];
    this.save.touch();
    return { ok: true, slot, removed };
  }

  /** Retire toutes les pieces equipees. */
  unequipAll() {
    const st = this.save.get();
    const count = Object.keys(st.equipped || {}).length;
    st.equipped = {};
    this.save.touch();
    return { ok: true, count };
  }

  /**
   * Avancement de la collection.
   *
   * `owned` comptait le COFFRE — `st.owned.length` — pendant que `total` et
   * `value` comptaient le CATALOGUE. Les deux bases divergent des qu'une
   * piece quitte le catalogue sans quitter le coffre, ce que
   * `oublierPiecesDisparues()` fait exprès un peu plus haut : le joueur a
   * paye, on ne lui reprend rien.
   *
   * Quelqu'un qui possedait les seize capes unies lisait donc « 296 / 292 »
   * dans l'en-tete de la boutique (renderer/app.js) et un avancement de
   * 101 %. Mesure faite, pas supposee.
   *
   * On compte desormais tout sur la meme base — le catalogue — et les pieces
   * du coffre qu'il ne propose plus sont dites a part. Les taire serait la
   * seule autre option, et elle effacerait de l'ecran une chose que le
   * joueur a payee.
   */
  stats() {
    const st = this.save.get();
    /* L'avancement porte sur le catalogue VISIBLE (voir
       CosmeticCatalog.SLOTS_VISIBLES) : afficher « 5 / 308 » quand la vitrine
       ne montre que cent capes rejouerait l'incoherence « 296 / 292 » d'avant.
       La possession, elle, reste entiere — c'est le DENOMINATEUR qu'on aligne
       sur ce que le joueur peut voir et acheter. */
    const visibles = this.items.filter(pieceVisible);
    const possedees = visibles.filter((i) => this.owns(i.id));
    /* Compte sur les identifiants eux-memes, pas par difference de longueur :
       une sauvegarde reparee a la main peut porter deux fois le meme id, et
       une soustraction le compterait comme une piece disparue. */
    const coffre = Array.isArray(st.owned) ? st.owned : [];
    const fantomes = new Set(coffre.filter((id) => !this.byId.has(id)));

    return {
      owned: possedees.length,
      total: visibles.length,
      percent: visibles.length
        ? Math.round((possedees.length / visibles.length) * 100) : 0,
      value: possedees.reduce((s, i) => s + i.price, 0),
      equipped: Object.keys(st.equipped || {}).length,
      /* Possedees mais absentes du catalogue courant. Zero en temps normal ;
         non nul chez un joueur d'avant un retrait de categorie. */
      horsCatalogue: fantomes.size,
    };
  }
}

/* ====================================================================== */

/**
 * ShopManager — presentation du catalogue et achat.
 *
 * L'achat est volontairement une operation unique : debit puis attribution,
 * avec retour en arriere si la seconde etape echoue. Laisser l'interface
 * enchainer un debit et un grant separes exposerait a un debit sans piece.
 */
class ShopManager {
  constructor(cosmetics, currency, save, logger = console) {
    this.cosmetics = cosmetics;
    this.currency = currency;
    this.save = save;
    this.log = logger;

    /* Solde du portefeuille SERVEUR, quand il y en a un.
     *
     * `currency` tient le portefeuille LOCAL, celui des parties hors ligne.
     * En mode Microsoft, ce n'est pas lui qui fait foi : le temps de jeu est
     * verse au portefeuille serveur, les achats y sont debites, et le local
     * reste fige a la valeur qu'il avait le jour de la connexion.
     *
     * Le laisser decider de « abordable » donnait donc une boutique ou
     * presque tout paraissait hors de prix — vingt-huit coins affiches pour
     * un portefeuille reel a quinze mille. Le launcher le sait ; il le dit
     * ici, et cette valeur prime des qu'elle existe.
     *
     * Null en mode hors-ligne, et remis a null a la deconnexion : un solde
     * serveur oublie en place survivrait a la session qui l'a produit. */
    this.soldeServeur = null;
  }

  /**
   * Solde a partir duquel « abordable » se calcule.
   *
   * Indicatif, et seulement indicatif : l'achat lui-meme est revalide par
   * qui detient le portefeuille — le relais en mode Microsoft, `currency`
   * sinon. Une estimation en retard d'un cran grise un bouton a tort ; elle
   * ne laisse jamais passer une depense.
   */
  get soldeAffiche() {
    return this.soldeServeur != null ? this.soldeServeur : this.currency.balance;
  }

  /** Metadonnees pour construire les filtres de l'interface. */
  meta() {
    return {
      /* Les capes illustrees vivent hors de la grille (voir CosmeticCatalog),
         mais le joueur doit pouvoir filtrer dessus comme sur le reste —
         sinon quatre-vingt-quatre pieces ne sont atteignables qu'en faisant
         defiler tout le catalogue. */
      /* Seules les catégories dont l'emplacement est visible (voir
         CosmeticCatalog.SLOTS_VISIBLES) : inutile d'offrir un filtre sur une
         catégorie que la grille ne montre plus. */
      categories: CATEGORIES.concat([CATEGORIE_CAPES_ART, CATEGORIE_CAPES_ANIM])
        .filter((c) => pieceVisible(c))
        .map((c) => ({ id: c.id, name: c.name })),
      styles: STYLES.map((s) => ({ id: s.id, name: s.name })),
      rarities: RARITIES.map((r) => ({ id: r.id, name: r.name, tint: r.tint })),
    };
  }

  /**
   * Liste filtree.
   *
   * @param {object} q
   *   search    texte libre — nom, description, style, categorie
   *   category  identifiant de categorie
   *   style     identifiant de style
   *   rarity    identifiant de rarete
   *   owned     true = possedees seulement, false = non possedees seulement
   *   sort      "price" | "price-desc" | "name" | "rarity"
   */
  list(q = {}) {
    /* Masque de visibilité D'ABORD : les vitrines ne montrent que les
       emplacements ouverts (capes). Avant tout autre filtre, pour que les
       comptes affichés (« 0 / 100 ») portent sur ce que le joueur voit. */
    let out = this.cosmetics.items.filter(pieceVisible);

    if (q.category) out = out.filter((i) => i.category === q.category);
    if (q.style) out = out.filter((i) => i.style === q.style);
    if (q.rarity) out = out.filter((i) => i.rarity === q.rarity);

    if (q.owned === true) out = out.filter((i) => this.cosmetics.owns(i.id));
    if (q.owned === false) out = out.filter((i) => !this.cosmetics.owns(i.id));

    /* « Visible en jeu ». Chaque carte le dit deja, mais le lire piece par
       piece sur tout le catalogue ne sert a rien : ce qu'on veut, c'est ne
       plus voir que ce qui se voit.

       Il y avait ici un second filtre, `q.rendered`, qui faisait la meme
       chose en booleen. Personne ne l'appelait — `effet` l'avait remplace
       sans qu'il soit retire. Deux filtres pour une idee, dont un mort. */
    if (q.effet) out = out.filter((i) => effetDe(i.slot) === q.effet);

    /* « Dans mon budget ». Le solde etait deja calcule pour griser le bouton ;
       il ne servait a rien de plus. Comparer les prix un par un est exactement
       le travail qu'une machine fait mieux. */
    if (q.affordable === true) out = out.filter((i) => this.soldeAffiche >= i.price);

    if (q.search) {
      // Recherche insensible aux accents : personne ne tape « émeraude »
      // avec l'accent dans un champ de recherche.
      const needle = fold(q.search);
      out = out.filter((i) =>
        fold(i.name).includes(needle) ||
        fold(i.description).includes(needle) ||
        fold(i.categoryName).includes(needle) ||
        fold(i.styleName).includes(needle));
    }

    switch (q.sort) {
      case "price":      out = [...out].sort((a, b) => a.price - b.price); break;
      case "price-desc": out = [...out].sort((a, b) => b.price - a.price); break;
      case "name":       out = [...out].sort((a, b) => a.name.localeCompare(b.name, "fr")); break;
      case "rarity":     out = [...out].sort((a, b) => RANG[b.rarity] - RANG[a.rarity] || a.price - b.price); break;
      default: break;
    }

    const balance = this.soldeAffiche;

    /* L'icone est retiree de la liste.
     *
     * Elle ne depend ni des filtres, ni de la possession, ni du solde : c'est
     * une constante du catalogue. La renvoyer a chaque appel la faisait
     * traverser le pont a chaque frappe dans la recherche — et depuis les
     * capes illustrees, dont l'icone porte le dessin complet, cela
     * representait 97 % des 805 Ko transmis.
     *
     * L'interface les recupere une fois par `icons()` et les garde. Voir
     * renderer/app.js. */
    return out.map((i) => {
      const { icon, ...reste } = i;
      return {
        ...reste,
        owned: this.cosmetics.owns(i.id),
        equipped: this.cosmetics.equipped(i.slot) === i.id,
        affordable: balance >= i.price,
        effet: effetDe(i.slot),
      };
    });
  }

  /**
   * Icones du catalogue, par identifiant.
   *
   * Appele une seule fois par l'interface, au premier affichage de la
   * boutique. Constantes pour la duree de la session : le catalogue est
   * embarque, il ne change pas sous les pieds du launcher.
   */
  icons() {
    const out = {};
    for (const i of this.cosmetics.items) {
      if (pieceVisible(i)) out[i.id] = i.icon;
    }
    return out;
  }

  /**
   * Les images d'une cape animee, pour l'apercu : { ok, images, ms, svg: [..] }.
   * Une piece qui ne bouge pas, ou inconnue, repond { ok: false }.
   */
  frames(id) {
    const item = this.cosmetics.get(id);
    if (!item || !item.animation) return { ok: false, error: "piece non animee" };
    if (item.photo) {
      const p = CapesPhoto.apercu(item.style);
      if (!p) return { ok: false, error: "images absentes" };
      return { ok: true, images: p.images, ms: p.ms, svg: p.frames.map((b) => svgPhoto(b, 40, 64)) };
    }
    const ap = Animees.apercu(item.style, Effets.svgDuDos);
    if (!ap) return { ok: false, error: "images absentes" };
    return { ok: true, images: ap.images, ms: ap.ms, svg: ap.svg };
  }

  buy(id) {
    const item = this.cosmetics.get(id);
    if (!item) return { ok: false, error: "piece inconnue", message: "Cette pièce n'existe pas." };

    if (this.cosmetics.owns(id)) {
      return { ok: false, error: "deja", message: "Tu possèdes déjà cette pièce." };
    }

    const debited = this.currency.debit(item.price, "achat " + id);
    if (!debited.ok) {
      return {
        ok: false,
        error: "solde",
        missing: debited.missing,
        message: `Il te manque ${montant(debited.missing)} Ory Coins.`,
      };
    }

    /* `true` : cet achat-ci est octroye par le launcher seul.
     *
     * Ce n'est pas une supposition sur le mode courant — `acheterPiece` ne
     * passe par ici QUE lorsqu'il n'y a pas de session, et de toute facon
     * aucun serveur n'a vu cette ligne. Noter l'origine ici, au seul endroit
     * qui la connaisse, evite de la rededuire plus tard d'un etat global qui
     * aura change. */
    const granted = this.cosmetics.grant(id, true);
    if (!granted.ok) {
      // Attribution impossible apres un debit reussi : on rend les coins.
      this.currency.credit(item.price, "annulation achat " + id);
      return { ok: false, error: granted.error, message: "L'achat a échoué, tu as été remboursé." };
    }

    this.save.flush();
    this.log.info(`Achat : ${item.name} (${item.price} OC)`);

    return {
      ok: true,
      item,
      balance: debited.balance,
      message: `${item.name} acquis`,
    };
  }

  /**
   * Retire une piece du coffre, et rend les coins si le launcher seul l'avait
   * accordee.
   *
   * ------------------------------------------------------------------------
   * Pourquoi un remboursement
   * ------------------------------------------------------------------------
   *
   * La reconciliation retire tout ce que le serveur ne connait pas, et elle a
   * raison de le faire : l'inverse laisserait gagner des coins hors ligne
   * puis reclamer les pieces sur un compte. Mais le joueur avait bel et bien
   * paye, en coins que ce launcher lui avait lui-meme verses — mesure faite,
   * le solde ne bougeait pas d'un point au retrait. Il perdait la piece ET
   * les coins, sans un mot.
   *
   * Rembourser ne peut rien rapporter a personne : on rend exactement ce qui
   * a ete debite, dans le portefeuille LOCAL, celui qui ne vaut qu'hors
   * ligne. Acheter puis se connecter revient a n'avoir rien fait.
   *
   * Une piece confirmee par le serveur n'est PAS remboursee ici : son prix a
   * ete debite cote serveur, et le portefeuille local n'a rien a voir avec
   * cette depense. La rembourser en local serait frapper de la monnaie.
   */
  retirer(id) {
    /* Lu avant le retrait : `get()` interroge le catalogue, pas le coffre,
       mais le prix doit etre connu avant que `revoke` ne rende la main. */
    const item = this.cosmetics.get(id);
    const r = this.cosmetics.revoke(id);
    if (!r.ok) return { ok: false, error: r.error, rembourse: 0 };

    let rembourse = 0;
    if (r.local && item && item.price > 0) {
      const rendu = this.currency.credit(item.price, "retrait achat local " + id);
      /* Un credit refuse — plafond atteint — ne doit pas faire croire au
         remboursement. On dit ce qui a eu lieu, pas ce qui etait prevu. */
      if (rendu.ok) rembourse = item.price;
      else this.log.warn("Retrait de " + id + " : remboursement local refuse ("
                         + rendu.error + "), la piece est retiree quand meme.");
    }

    return { ok: true, id: r.id, desequipee: r.desequipee, local: r.local, rembourse };
  }
}

/* Les tris que `list()` sait appliquer.
 *
 * Nommes ici pour que `requeteSure()` puisse refuser le reste et que le test
 * puisse verifier que cette liste et le `switch` de `list()` disent la meme
 * chose. Un tri inconnu ne faisait rien de visible — donc rien ne l'aurait
 * signale. */
const TRIS = ["price", "price-desc", "name", "rarity"];

/**
 * Filtre d'entree de la boutique : ce qui vient de l'interface, nettoye.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cette fonction existe
 * ------------------------------------------------------------------------
 *
 * La recopie champ par champ vivait dans `main.js`, dans le gestionnaire
 * `shop-list`. `list()` savait lire huit filtres, le renderer en envoyait
 * huit, et le pont en recopiait SIX : `effet` et `affordable` tombaient dans
 * le vide.
 *
 * Les deux filtres de la passe « ne montrer que ce qui se voit » et « ne
 * montrer que ce qu'on peut s'offrir » etaient donc presents dans le
 * balisage, lus par le renderer, implementes dans le coeur, couverts par un
 * test — et inertes chez le joueur. Il choisissait « Actif dans le launcher »
 * et obtenait les 380 pieces au lieu de 16 ; « Dans mon budget » et obtenait
 * les 292 au lieu de 88. Sans message, puisqu'il ne s'etait rien passe.
 *
 * Le test ne pouvait pas le voir : il montait le vrai renderer et la vraie
 * boutique, mais branchait `shopList: (q) => shop.list(q)` — un double de
 * pont PLUS GENEREUX que le vrai. Il eprouvait tout sauf le maillon casse.
 *
 * La liste des champs est donc ecrite ici, une fois. `main.js` appelle cette
 * fonction, les tests appellent cette fonction ; il n'y a plus deux listes a
 * garder d'accord, et `tests/boutique-chaine-filtres.test.js` verifie que
 * celle-ci couvre exactement ce que `list()` lit et ce que `shopQuery()`
 * envoie.
 *
 * @param {*} q n'importe quoi, y compris null ou une valeur scalaire
 */
function requeteSure(q) {
  const o = (q && typeof q === "object") ? q : {};
  return {
    search:   typeof o.search === "string" ? o.search.slice(0, 80) : undefined,
    category: typeof o.category === "string" ? o.category : undefined,
    style:    typeof o.style === "string" ? o.style : undefined,
    rarity:   typeof o.rarity === "string" ? o.rarity : undefined,
    owned:    o.owned === true ? true : o.owned === false ? false : undefined,
    /* Valide contre la liste de `effetDe` : un effet inconnu viderait la
       grille, ce qui se lit comme « tu ne possedes rien » plutot que comme
       « ce filtre n'existe pas ». */
    effet:    EFFETS.includes(o.effet) ? o.effet : undefined,
    affordable: o.affordable === true ? true : undefined,
    sort:     TRIS.includes(o.sort) ? o.sort : undefined,
  };
}

/** Retire accents et casse, pour une recherche tolerante. */
function fold(s) {
  return String(s)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

module.exports = { CosmeticManager, ShopManager, requeteSure, TRIS };
