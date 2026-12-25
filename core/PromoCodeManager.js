"use strict";

/**
 * PromoCodeManager — validation des codes promotionnels.
 *
 * ------------------------------------------------------------------------
 * Modele de menace, dit franchement
 * ------------------------------------------------------------------------
 *
 * Les codes ne figurent nulle part en clair : le launcher n'embarque que
 * leurs empreintes SHA-256. Quelqu'un qui lit le code source n'y trouve donc
 * aucun code utilisable, et inverser un SHA-256 sur 250 caracteres tires d'un
 * CSPRNG n'a pas de sens.
 *
 * Cela dit, la monnaie est locale. Rien n'empeche quelqu'un de modifier son
 * propre solde plutot que de chercher un code — c'est infiniment plus simple.
 * Le hachage protege donc la *distribution* des codes (personne ne peut les
 * extraire du binaire pour les revendre ou les diffuser), pas la valeur des
 * coins.
 *
 * Sur la longueur : 250 caracteres ont ete demandes et sont respectes. Pour
 * memoire, 32 caracteres alphanumeriques tires d'un CSPRNG donnent deja
 * environ 190 bits d'entropie — a raison d'un milliard d'essais par seconde,
 * l'univers s'eteint avant la premiere collision. Au-dela, la longueur ne
 * change plus rien a la resistance ; elle ne coute rien non plus.
 *
 * ------------------------------------------------------------------------
 * Remplacement par une API distante
 * ------------------------------------------------------------------------
 *
 * La verification passe par une "source" injectee. La source locale ci-
 * dessous compare des empreintes ; une source distante interrogerait un
 * serveur. Le reste du launcher appelle redeem() sans savoir laquelle est
 * active, donc le passage a une API ne touche aucune logique metier.
 */

const { montant } = require("./Montants");
const crypto = require("crypto");

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const CODE_LENGTH = 250;

/**
 * Genere un code alphanumerique cryptographiquement sur.
 *
 * Le rejet des valeurs hors plage est necessaire : prendre un octet modulo 62
 * favoriserait les premieres lettres de l'alphabet, puisque 256 n'est pas un
 * multiple de 62. Le biais serait faible mais reel, et c'est exactement le
 * genre de detail qui transforme un generateur "securise" en generateur
 * "presque securise".
 */
/** Longueur maximale acceptee. Un code promotionnel se recopie a la main. */
const CODE_LENGTH_MAX = 256;

function generateCode(length = CODE_LENGTH) {
  /* Deux defauts corriges ici, tous deux mesures.
   *
   * 1. La longueur n'etait pas validee. `generateCode(1e9)` demandait deux
   *    milliards d'octets aleatoires puis construisait une chaine d'un
   *    milliard de caracteres : le processus se figeait, puis mourait de
   *    faim memoire. Constate en 6 s sur cette machine, sortie 144.
   *
   * 2. `crypto.randomBytes(length * 2)` etait DANS la boucle : chaque tour
   *    reallouait le double de la longueur demandee. Comme un tour ne
   *    retient qu'environ 94 % des octets (rejet du biais modulo), plusieurs
   *    tours sont normaux — et chacun repayait l'allocation entiere.
   *
   * La borne est basse et assumee : un code promotionnel se recopie a la
   * main, personne n'en veut de mille caracteres. */
  const n = Number(length);
  if (!Number.isFinite(n) || n <= 0) return "";
  const voulue = Math.min(Math.floor(n), CODE_LENGTH_MAX);

  const max = Math.floor(256 / ALPHABET.length) * ALPHABET.length;
  /* Tirage par blocs de taille fixe : le rejet modulo en consomme une part,
     jamais la totalite, donc quelques blocs suffisent quelle que soit la
     longueur demandee. */
  const BLOC = Math.min(voulue * 2, 512);
  let out = "";

  while (out.length < voulue) {
    const buf = crypto.randomBytes(BLOC);
    for (let i = 0; i < buf.length && out.length < voulue; i++) {
      if (buf[i] < max) out += ALPHABET[buf[i] % ALPHABET.length];
    }
  }
  return out;
}

/** Empreinte d'un code, apres normalisation. */
function hashCode(code) {
  return crypto.createHash("sha256")
    .update(normalize(code), "utf8")
    .digest("hex");
}

/**
 * Normalise la saisie avant comparaison.
 *
 * Un copier-coller depuis un message ou un document ramene tres souvent des
 * espaces, des retours a la ligne ou des espaces insecables. Refuser un code
 * valide pour cette raison serait incomprehensible pour l'utilisateur.
 */
function normalize(code) {
  return String(code == null ? "" : code).replace(/[\s\u00A0\u200B-\u200D\uFEFF]/g, "");
}

/* ====================================================================== */
/* Sources                                                                 */
/* ====================================================================== */

/**
 * Source locale : les empreintes sont embarquees dans le launcher.
 */
class LocalCodeSource {
  /**
   * @param {Array<{hash: string, coins: number, label: string}>} entries
   */
  constructor(entries) {
    this.entries = entries;
  }

  /**
   * @returns {Promise<{valid: boolean, hash?: string, coins?: number}>}
   */
  async check(code) {
    const hash = hashCode(code);

    // On parcourt toute la liste meme apres avoir trouve : sortir plus tot
    // sur une correspondance rendrait le temps de reponse dependant de la
    // position du code. L'interet est theorique ici, mais la source distante
    // heritera de la meme interface et, elle, sera exposee au reseau.
    let found = null;
    for (const e of this.entries) {
      const a = Buffer.from(e.hash, "utf8");
      const b = Buffer.from(hash, "utf8");
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) found = e;
    }

    if (!found) return { valid: false };
    return { valid: true, hash, coins: found.coins, label: found.label };
  }
}

/**
 * Source distante — squelette, non branche.
 *
 * Presente pour figer l'interface : le jour ou un serveur existe, seule
 * cette classe change.
 */
class RemoteCodeSource {
  constructor(endpoint, fetchImpl) {
    this.endpoint = endpoint;
    this.fetch = fetchImpl;
  }

  async check(code) {
    const res = await this.fetch(this.endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: normalize(code) }),
    });
    if (!res.ok) throw new Error("service de codes indisponible");
    return res.json();
  }
}

/* ====================================================================== */

class PromoCodeManager {
  /**
   * @param {object} source   objet avec check(code)
   * @param {object} save     SaveManager
   * @param {object} currency CurrencyManager
   */
  constructor(source, save, currency, logger = console) {
    this.source = source;
    this.save = save;
    this.currency = currency;
    this.log = logger;

    this._attempts = [];
  }

  /**
   * Limite le rythme des tentatives.
   *
   * Inutile contre une attaque par force brute — deviner un code de 250
   * caracteres est hors de portee de toute facon. C'est une protection
   * contre le collage repete accidentel et contre un script maladroit qui
   * bloquerait l'interface.
   */
  _rateLimited() {
    const now = Date.now();
    this._attempts = this._attempts.filter((t) => now - t < 60000);
    if (this._attempts.length >= 10) return true;
    this._attempts.push(now);
    return false;
  }

  /**
   * @returns {Promise<{ok: boolean, code?: string, coins?: number, balance?: number, message: string}>}
   */
  async redeem(rawCode) {
    const code = normalize(rawCode);

    if (!code) {
      return { ok: false, code: "vide", message: "Saisis un code." };
    }
    if (code.length < 16) {
      // Refus immediat sans consulter la source : un code aussi court ne peut
      // pas etre valide, autant epargner l'appel.
      return { ok: false, code: "format", message: "Ce code est trop court." };
    }
    if (!/^[A-Za-z0-9]+$/.test(code)) {
      return { ok: false, code: "format", message: "Ce code contient des caracteres invalides." };
    }
    if (this._rateLimited()) {
      return { ok: false, code: "rythme", message: "Trop de tentatives. Patiente une minute." };
    }

    let result;
    try {
      result = await this.source.check(code);
    } catch (e) {
      this.log.error("Verification de code en echec", e);
      return { ok: false, code: "source", message: "Verification impossible pour l'instant." };
    }

    if (!result || !result.valid) {
      return { ok: false, code: "invalide", message: "Code invalide." };
    }

    const st = this.save.get();
    if (!Array.isArray(st.redeemedCodes)) st.redeemedCodes = [];

    if (st.redeemedCodes.includes(result.hash)) {
      return { ok: false, code: "deja", message: "Ce code a deja ete utilise sur cette installation." };
    }

    // L'enregistrement precede le credit. Si l'ecriture echoue, l'utilisateur
    // n'a rien recu et pourra reessayer ; dans l'ordre inverse, une panne
    // entre les deux permettrait de rejouer le code indefiniment.
    st.redeemedCodes.push(result.hash);
    this.save.save();

    const credited = this.currency.credit(result.coins, "code promotionnel");
    if (!credited.ok) {
      // Retour en arriere : le code redevient utilisable puisqu'il n'a rien
      // rapporte.
      st.redeemedCodes = st.redeemedCodes.filter((h) => h !== result.hash);
      this.save.save();
      return { ok: false, code: "credit", message: "Le credit a echoue. Reessaie." };
    }

    this.save.flush();
    this.log.info(`Code accepte (${result.label || "sans libelle"}) — +${result.coins} OC`);

    return {
      ok: true,
      coins: result.coins,
      balance: credited.balance,
      message: `+${montant(result.coins)} Ory Coins`,
    };
  }

  /** Nombre de codes deja utilises, pour l'interface. */
  redeemedCount() {
    const st = this.save.get();
    return Array.isArray(st.redeemedCodes) ? st.redeemedCodes.length : 0;
  }
}

module.exports = {
  PromoCodeManager,
  LocalCodeSource,
  RemoteCodeSource,
  generateCode,
  hashCode,
  normalize,
  CODE_LENGTH,
};
