"use strict";

/**
 * Ce que chaque version porte reellement, mod par mod.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe
 * ------------------------------------------------------------------------
 *
 * core/mod-catalog.json est UNIQUE : il donne les noms et les descriptions,
 * et le launcher l'affichait tel quel, quelle que soit la version choisie.
 * Les mods, eux, sont ecrits deux fois — mods-source pour la 1.8.9,
 * mods-source-1.21 pour la 1.21.11 — et les deux arbres ne disent pas la
 * meme chose :
 *
 *   - « hitdelay » affiche le delai d'attaque. La 1.8.9 n'a pas de delai
 *     d'attaque du tout : la notion date de la 1.9. Le mod n'existe donc que
 *     dans l'arbre 1.21, et la case etait grisee sur LES DEUX versions —
 *     y compris celle ou il fonctionne.
 *
 *   - cinq cosmetiques — cape, effets, viseur, effet d'elimination, joueurs
 *     proches — sont FORCES en 1.21 et reglables en 1.8.9. Le launcher les
 *     presentait comme des cases a cocher partout : les decocher ne faisait
 *     rien en 1.21, sans un mot.
 *
 * Une case qui ne fait rien est le pire des trois etats possibles. Absente,
 * on ne la cherche pas ; grisee avec sa raison, on comprend ; cochable et
 * inerte, on croit a une panne de son cote.
 *
 * ------------------------------------------------------------------------
 * Pourquoi des ECARTS et non deux listes completes
 * ------------------------------------------------------------------------
 *
 * Deux listes de quarante-cinq identifiants seraient illisibles et se
 * recopieraient l'une l'autre. On decrit donc ce qui DIFFERE du catalogue,
 * et tests/catalogue-deux-arbres verifie le resultat contre les deux
 * ModManager.java : si un mod est ajoute d'un seul cote sans etre declare
 * ici, le test rougit. C'est le fichier Java qui a raison, toujours — celui
 * qui tourne dans le jeu.
 */

const CATALOGUE = require("./mod-catalog.json");

/**
 * Mods dont le code ne fait rien, sur les DEUX versions.
 *
 * Ce n est pas une affaire de version mais d implementation : un
 * chronometre sans enregistrement pour replay. Il reste visible — quelqu'un
 * qui cherche « pourquoi Replay ne fait rien » doit trouver la reponse, pas
 * une absence — mais non activable.
 *
 * Doit rester d'accord avec INDISPONIBLES dans les deux ModManager.java.
 * Un test le verifie, et il a servi : retirer hitcolor du Java sans le
 * retirer d'ici l'aurait laisse eteint malgre tout, parce que
 * `isModEnabled` rend FAUX pour tout ce que cette liste contient.
 *
 * « hitcolor » en est sorti. Il etait vide de bout en bout et son entree au
 * catalogue promettait pourtant « Couleur des degats » — une promesse que
 * personne ne tenait, alors que la couleur du voile existait, cachee dans la
 * teinte de HUD de DamageTintMod. Il DECIDE desormais de cette teinte, et
 * DamageTintMod la lit : une seule autorite, et un mod qui fait ce que son
 * nom dit. Il ne dessine toujours rien, et c'est voulu — deux dessins pour
 * un meme evenement seraient un defaut, pas une fonction.
 *
 * « screenshot » en est sorti le 03/10. Il n'y avait jamais ete a sa
 * place en 1.21 : ScreenshotMixin y est declare et actif depuis
 * longtemps, CaptureEverGreen porte copier / ouvrir / supprimer, et les
 * commandes client sont enregistrees. Mais la premiere ligne du mixin est
 * `if (!isModEnabled("screenshot")) return;` — et isModEnabled rend FAUX
 * pour tout ce que cette liste contient. Une fonction entiere, complete,
 * eteinte par la liste censee decrire ce qui n'existe pas.
 *
 * La 1.8.9 ne l'avait reellement pas : LegacyFabric n'a pas
 * ClientCommandRegistrationCallback. Les actions y passent desormais par
 * une ligne de chat interceptee avant l'envoi.
 */
const SANS_EFFET = ["replay"];

/**
 * Les versions qui portent nos mods, dans l'ordre d'affichage.
 *
 * `absents`    : au catalogue, mais pas dans l'arbre de cette version.
 * `permanents` : forces actifs par le mod, donc sans case a cocher.
 *
 * L'ecart de `permanents` entre les deux versions est un choix fait du cote
 * 1.21 : un joueur qui achete une cape s'attend a la voir, pas a devoir
 * activer un mod pour cela. La 1.8.9 ne l'a pas suivi. On ne tranche pas ici
 * — on DIT ce que chaque version fait, ce qui est la seule chose honnete
 * tant que les deux different.
 */
const PAR_VERSION = {
  "1.8.9": {
    absents: ["hitdelay"],
    permanents: ["titlescreen"],
  },
  "1.21.11": {
    absents: ["animations17", "nohitdelay", "perfengine", "souris"],
    permanents: [
      "titlescreen",
      "cosmeticcape", "cosmeticfx", "cosmeticcrosshair", "cosmetickill",
      "nametag",
    ],
  },
};

/** Tous les identifiants du catalogue, dans l'ordre ou il les presente. */
function tousLesMods() {
  return CATALOGUE.flatMap((g) => g.items.map((m) => m.id));
}

/** Les versions declarees ici. */
function versions() {
  return Object.keys(PAR_VERSION);
}

/**
 * L'etat de chaque mod pour une version donnee.
 *
 * Une version inconnue rend une table VIDE plutot que de deviner : elle n'a
 * pas nos mods du tout, et pretendre le contraire afficherait quarante-cinq
 * cases sans rien derriere.
 */
function pourVersion(id) {
  /* Propriete PROPRE seulement : « constructor » ou « __proto__ » rendaient
     un objet herite, et la ligne `permanents.slice()` levait. */
  const v = Object.prototype.hasOwnProperty.call(PAR_VERSION, id) ? PAR_VERSION[id] : null;
  if (!v) {
    return {
      connue: false, mods: [], absents: [], permanents: [],
      sansEffet: [], reglables: [],
    };
  }

  const absents = new Set(v.absents);
  const mods = tousLesMods().filter((m) => !absents.has(m));
  const permanents = v.permanents.slice();
  const sansEffet = SANS_EFFET.filter((m) => mods.includes(m));

  const bloques = new Set([...permanents, ...sansEffet]);
  return {
    connue: true,
    mods,
    /* Au catalogue, mais pas dans l'arbre de cette version. Distinct de
       `sansEffet` : celui-la ne fera jamais rien nulle part, celui-ci
       fonctionne peut-etre tres bien sur l'autre version. Les confondre
       grisait hitdelay en 1.21, ou il marche. */
    absents: v.absents.slice(),
    permanents,
    sansEffet,
    reglables: mods.filter((m) => !bloques.has(m)),
  };
}

/** La table entiere, prete a traverser le pont vers l'interface. */
function table() {
  const out = {};
  for (const id of versions()) out[id] = pourVersion(id);
  return out;
}

module.exports = { SANS_EFFET, PAR_VERSION, tousLesMods, versions, pourVersion, table };
