"use strict";

/**
 * Les comptes Minecraft Premium enregistres EN PLUS du compte du launcher.
 *
 * ------------------------------------------------------------------------
 * Deux choses, jamais confondues
 * ------------------------------------------------------------------------
 *
 *  - le compte du LAUNCHER : celui avec lequel on est connecte, qui porte la
 *    licence Oryven, le portefeuille, les amis. Il vit dans `cfg.account` et
 *    `session.bin`, et ce module n'y touche pas ;
 *  - les comptes MINECRAFT : une liste de comptes Microsoft/Mojang qu'on peut
 *    choisir pour lancer le jeu.
 *
 * Enregistrer un compte ici ne lui donne AUCUN droit. La licence reste
 * verifiee compte par compte, par le relais, a partir du jeton de CE compte :
 * le lancement d'un compte sans licence est refuse, quelle que soit la
 * licence du compte principal.
 *
 * ------------------------------------------------------------------------
 * Stockage
 * ------------------------------------------------------------------------
 *
 * Chaque compte garde un jeton de rafraichissement Microsoft : c'est un
 * secret. Tout le fichier est donc chiffre par le systeme (DPAPI / Keychain,
 * via `safeStorage`) ; ce module ne connait que deux fonctions injectees,
 * `lire()` et `ecrire(texte)`, ce qui le rend testable sans Electron. Rien
 * n'est jamais ecrit en clair : si le chiffrement est indisponible,
 * `ecrire` leve et l'ajout echoue.
 *
 * `liste()` ne rend JAMAIS de jeton : c'est ce qui part vers l'interface.
 */

/** Au-dela, la liste ne se lit plus et chaque jeton est une surface de plus. */
const MAX_COMPTES = 8;

/** Un UUID Minecraft, avec ou sans tirets, en minuscules sans tirets. */
function normaliser(uuid) {
  const u = String(uuid || "").replace(/-/g, "").toLowerCase();
  return /^[0-9a-f]{32}$/.test(u) ? u : "";
}

class ComptesMc {
  /**
   * @param {{lire:()=>(string|null), ecrire:(texte:string)=>void}} stockage
   */
  constructor(stockage) {
    this.stockage = stockage;
    this.comptes = null;   // chargement paresseux : un fichier illisible ne doit pas bloquer le demarrage
  }

  _charger() {
    if (this.comptes) return this.comptes;
    this.comptes = [];
    let brut = null;
    try { brut = this.stockage.lire(); } catch { brut = null; }
    if (!brut) return this.comptes;

    let o;
    try { o = JSON.parse(brut); } catch { return this.comptes; }
    if (!o || !Array.isArray(o.comptes)) return this.comptes;

    const vus = new Set();
    for (const c of o.comptes.slice(0, MAX_COMPTES)) {
      if (!c || typeof c !== "object") continue;
      const id = normaliser(c.uuid);
      if (!id || vus.has(id)) continue;
      if (typeof c.refresh !== "string" || !c.refresh) continue;
      vus.add(id);
      this.comptes.push({
        uuid: id,
        name: String(c.name || "").slice(0, 16),
        skinUrl: typeof c.skinUrl === "string" ? c.skinUrl.slice(0, 300) : "",
        variante: c.variante === "slim" ? "slim" : "classic",
        refresh: c.refresh,
      });
    }
    return this.comptes;
  }

  _ecrire() {
    this.stockage.ecrire(JSON.stringify({ comptes: this.comptes }));
  }

  /** Les comptes, SANS leur jeton. */
  liste() {
    return this._charger().map((c) => ({
      uuid: c.uuid, name: c.name, skinUrl: c.skinUrl, variante: c.variante,
    }));
  }

  existe(uuid) {
    const id = normaliser(uuid);
    return !!id && this._charger().some((c) => c.uuid === id);
  }

  trouver(uuid) {
    const id = normaliser(uuid);
    const c = id && this._charger().find((x) => x.uuid === id);
    return c ? { uuid: c.uuid, name: c.name, skinUrl: c.skinUrl, variante: c.variante } : null;
  }

  /** Le jeton d'un compte. Ne sort jamais du processus principal. */
  jeton(uuid) {
    const id = normaliser(uuid);
    const c = id && this._charger().find((x) => x.uuid === id);
    return c ? c.refresh : null;
  }

  /**
   * Ajoute un compte, ou remet a jour celui qui existe deja (meme UUID).
   * @returns {{ok:boolean, error?:string, ajoute?:boolean}}
   */
  ajouter(profil, jetonRefresh) {
    const id = normaliser(profil && profil.uuid);
    if (!id) return { ok: false, error: "profil sans identifiant valide" };
    if (typeof jetonRefresh !== "string" || !jetonRefresh) {
      return { ok: false, error: "jeton de reprise absent" };
    }

    const liste = this._charger();
    const entree = {
      uuid: id,
      name: String(profil.name || "").slice(0, 16),
      skinUrl: typeof profil.skinUrl === "string" ? profil.skinUrl.slice(0, 300) : "",
      variante: profil.variante === "slim" ? "slim" : "classic",
      refresh: jetonRefresh,
    };

    const i = liste.findIndex((c) => c.uuid === id);
    if (i === -1 && liste.length >= MAX_COMPTES) {
      return { ok: false, error: "trop de comptes enregistres (" + MAX_COMPTES + " au plus)" };
    }

    const avant = this.comptes.slice();
    if (i === -1) liste.push(entree); else liste[i] = entree;
    try {
      this._ecrire();
    } catch (e) {
      this.comptes = avant;
      return { ok: false, error: "enregistrement impossible : " + (e && e.message) };
    }
    return { ok: true, ajoute: i === -1 };
  }

  /** Remplace le jeton d'un compte : Microsoft en emet un nouveau a chaque usage. */
  majJeton(uuid, jetonRefresh) {
    const id = normaliser(uuid);
    const c = id && this._charger().find((x) => x.uuid === id);
    if (!c || typeof jetonRefresh !== "string" || !jetonRefresh) return false;
    const ancien = c.refresh;
    c.refresh = jetonRefresh;
    try { this._ecrire(); } catch { c.refresh = ancien; return false; }
    return true;
  }

  retirer(uuid) {
    const id = normaliser(uuid);
    const liste = this._charger();
    const i = id ? liste.findIndex((c) => c.uuid === id) : -1;
    if (i === -1) return false;
    const [ote] = liste.splice(i, 1);
    try { this._ecrire(); } catch { liste.splice(i, 0, ote); return false; }
    return true;
  }
}

module.exports = { ComptesMc, MAX_COMPTES, normaliser };
