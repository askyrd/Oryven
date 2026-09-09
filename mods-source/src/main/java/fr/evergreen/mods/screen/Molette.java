package fr.evergreen.mods.screen;

import org.lwjgl.input.Mouse;

/**
 * Lecture de la molette, pour les ecrans qui defilent.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe
 * ------------------------------------------------------------------------
 *
 * Les quatre ecrans du client (mods, amis, multijoueur, accueil) portaient
 * chacun une methode `defiler(int)` correcte et bornee... que rien
 * n'appelait. Aucun `handleMouse()` nulle part : la molette ne faisait rien,
 * et les listes restaient bloquees sur ce qui tenait a l'ecran. Sur
 * quarante-trois mods dont six visibles, trente-sept etaient simplement
 * inatteignables — sans que rien ne le signale, puisque les fleches de
 * defilement, elles, s'affichaient bien.
 *
 * ------------------------------------------------------------------------
 * Pourquoi LWJGL directement
 * ------------------------------------------------------------------------
 *
 * En 1.8.9, Screen.handleMouse() est appele une fois par evenement souris et
 * l'evenement courant se lit sur Mouse : `getEventDWheel()` n'a de valeur
 * que la, pas en dehors. C'est la meme API que celle deja employee par
 * ZoomMod et KeystrokesMod — rien de nouveau n'entre dans le projet.
 *
 * La valeur brute vaut typiquement +/-120 par cran et depend de la souris ;
 * on la ramene a -1, 0 ou +1 pour que les ecrans raisonnent en crans et non
 * en unites materielles.
 */
public final class Molette {

    private Molette() {
    }

    /**
     * Crans depuis le dernier evenement : +1 vers le haut, -1 vers le bas,
     * 0 si la molette n'a pas bouge.
     */
    public static int crans() {
        int brut = Mouse.getEventDWheel();
        if (brut > 0) return 1;
        if (brut < 0) return -1;
        return 0;
    }
}
