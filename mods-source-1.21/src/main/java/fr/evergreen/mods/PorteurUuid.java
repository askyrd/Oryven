package fr.evergreen.mods;

import java.util.UUID;

/**
 * Ce qui permet a un etat de rendu de dire DE QUI il parle.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cette interface existe
 * ------------------------------------------------------------------------
 *
 * La 1.21 a separe le rendu de l'entite. Un « feature renderer » — la couche
 * qui dessine une cape, une armure, notre chapeau — ne recoit plus le joueur
 * mais un instantane de son etat : position, rotation de tete, pose,
 * textures de peau.
 *
 * Cet instantane ne porte PAS l'identifiant du joueur. Or nos cosmetiques se
 * decident par UUID : c'est le canal de presence qui dit ce que chacun porte,
 * et il ne connait que des UUID.
 *
 * ------------------------------------------------------------------------
 * Pourquoi pas le pseudo, qui est la
 * ------------------------------------------------------------------------
 *
 * `PlayerEntityRenderState` porte bien `playerName`. S'en servir serait une
 * faute que ce projet a deja commise ailleurs et payee : un pseudo change,
 * un UUID non. Deux joueurs qui se renomment l'un apres l'autre echangeraient
 * leurs cosmetiques, et la faute ne se verrait que ce jour-la.
 *
 * On ajoute donc le champ manquant plutot que d'utiliser le mauvais.
 */
public interface PorteurUuid {

    /** L'UUID du joueur dont cet etat parle, ou null s'il n'a pas ete pose. */
    UUID evergreen$uuid();

    void evergreen$uuid(UUID uuid);
}
