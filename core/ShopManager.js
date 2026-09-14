"use strict";

const { buildCatalog, CATEGORIES, CATEGORIE_CAPES_ART, STYLES, RARITIES } = require("./CosmeticCatalog");
/* L'unique source de verite sur ce qui se dessine en jeu. La boutique s'y
   refere plutot que d'en tenir une troisieme copie : l'interface en avait
   deja une, et deux listes qui doivent rester d'accord finissent toujours
   par diverger en silence. */
const { RENDERABLE_SLOTS, effetDe } = require("./CosmeticInstaller");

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

  /** Ajoute une piece au coffre. L'achat lui-meme est du ressort de ShopManager. */
  grant(id) {
    const item = this.get(id);
    if (!item) return { ok: false, error: "piece inconnue" };
    if (this.owns(id)) return { ok: false, error: "deja possedee" };

    const st = this.save.get();
    if (!Array.isArray(st.owned)) st.owned = [];
    st.owned.push(id);
    this.save.touch();
    return { ok: true, item };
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

    st.owned = st.owned.filter((x) => x !== id);

    let desequipee = false;
    if (st.equipped && typeof st.equipped === "object") {
      for (const [slot, porte] of Object.entries(st.equipped)) {
        if (porte === id) { delete st.equipped[slot]; desequipee = true; }
      }
    }

    this.save.touch();
    return { ok: true, id, desequipee };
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

  stats() {
    const st = this.save.get();
    const owned = Array.isArray(st.owned) ? st.owned.length : 0;
    const value = this.items
      .filter((i) => this.owns(i.id))
      .reduce((s, i) => s + i.price, 0);

    return {
      owned,
      total: this.items.length,
      percent: this.items.length ? Math.round((owned / this.items.length) * 100) : 0,
      value,
      equipped: Object.keys(st.equipped || {}).length,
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
      categories: CATEGORIES.concat([CATEGORIE_CAPES_ART])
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
    let out = this.cosmetics.items;

    if (q.category) out = out.filter((i) => i.category === q.category);
    if (q.style) out = out.filter((i) => i.style === q.style);
    if (q.rarity) out = out.filter((i) => i.rarity === q.rarity);

    if (q.owned === true) out = out.filter((i) => this.cosmetics.owns(i.id));
    if (q.owned === false) out = out.filter((i) => !this.cosmetics.owns(i.id));

    /* « Visible en jeu ». Chaque carte le dit deja, mais avec trois cent huit
       pieces dont quatre-vingts que rien ne dessine pendant la partie, le
       lire piece par piece ne sert a rien : ce qu'on veut, c'est ne plus voir
       que ce qui se voit. */
    if (q.effet) out = out.filter((i) => effetDe(i.slot) === q.effet);
    if (q.rendered === true) out = out.filter((i) => RENDERABLE_SLOTS.has(i.slot));
    if (q.rendered === false) out = out.filter((i) => !RENDERABLE_SLOTS.has(i.slot));

    /* « Dans mon budget ». Le solde etait deja calcule pour griser le bouton ;
       il ne servait a rien de plus. Chercher ce qu'on peut s'offrir en lisant
       trois cent huit prix est exactement le travail qu'une machine fait
       mieux. */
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

    const rank = { common: 0, rare: 1, epic: 2, legendary: 3 };
    switch (q.sort) {
      case "price":      out = [...out].sort((a, b) => a.price - b.price); break;
      case "price-desc": out = [...out].sort((a, b) => b.price - a.price); break;
      case "name":       out = [...out].sort((a, b) => a.name.localeCompare(b.name, "fr")); break;
      case "rarity":     out = [...out].sort((a, b) => rank[b.rarity] - rank[a.rarity] || a.price - b.price); break;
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
    for (const i of this.cosmetics.items) out[i.id] = i.icon;
    return out;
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
        message: `Il te manque ${debited.missing.toLocaleString("fr-FR")} Ever Coins.`,
      };
    }

    const granted = this.cosmetics.grant(id);
    if (!granted.ok) {
      // Attribution impossible apres un debit reussi : on rend les coins.
      this.currency.credit(item.price, "annulation achat " + id);
      return { ok: false, error: granted.error, message: "L'achat a échoué, tu as été remboursé." };
    }

    this.save.flush();
    this.log.info(`Achat : ${item.name} (${item.price} EC)`);

    return {
      ok: true,
      item,
      balance: debited.balance,
      message: `${item.name} acquis`,
    };
  }
}

/** Retire accents et casse, pour une recherche tolerante. */
function fold(s) {
  return String(s)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

module.exports = { CosmeticManager, ShopManager };
