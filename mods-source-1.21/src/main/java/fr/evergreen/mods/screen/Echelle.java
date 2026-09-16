package fr.evergreen.mods.screen;

import net.minecraft.client.gui.DrawContext;

/**
 * Rend les ecrans EverGreen a une echelle plus fine que celle du jeu.
 *
 * ------------------------------------------------------------------------
 * Le probleme
 * ------------------------------------------------------------------------
 *
 * La taille du texte en jeu ne nous appartient pas : elle vient du reglage
 * « Interface » de Minecraft, que le joueur choisit pour le HUD et les menus
 * du jeu. A l'echelle 3 ou 4, la police devient enorme sur nos ecrans —
 * quelques mots occupent la largeur, les panneaux se chevauchent, et les
 * titres debordent hors de leurs cadres — alors que le meme reglage convient
 * tres bien a l'inventaire ou au chat.
 *
 * Il n'y a pas de police plus petite a demander : le jeu n'en a qu'une.
 *
 * C'est exactement ce qu'on voyait sur la 1.21.11 : le rail de navigation
 * mordait sur la colonne centrale, les deux panneaux de droite se
 * recouvraient, et les phrases etaient coupees en plein milieu. L'ecran
 * etait correct — c'est l'unite de mesure qui ne l'etait pas.
 *
 * ------------------------------------------------------------------------
 * Ce qu'on fait a la place
 * ------------------------------------------------------------------------
 *
 * On dessine dans un repere agrandi, puis on le reduit a l'affichage. A
 * facteur 0,6, un ecran de 480 pixels d'interface en offre 800 pour
 * composer : le texte occupe presque moitie moins, et la mise en page gagne
 * d'autant. Rien d'autre ne change — ni le reglage du joueur, ni le HUD, ni
 * les ecrans de Minecraft.
 *
 * ------------------------------------------------------------------------
 * Ce qui change par rapport a la 1.8.9
 * ------------------------------------------------------------------------
 *
 * Seulement le MOYEN. La 1.8.9 empilait la matrice globale par
 * GlStateManager ; en 1.21 le contexte de dessin porte sa propre pile
 * (Matrix3x2fStack), et c'est elle qu'il faut manipuler. Toucher a l'etat
 * global n'aurait rien fait : le rendu d'interface ne le consulte plus.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il ne faut pas oublier en l'employant
 * ------------------------------------------------------------------------
 *
 * Les coordonnees de souris arrivent dans le repere REEL. Sans conversion,
 * les clics tomberaient a cote de ce qu'on voit — d'autant plus loin qu'on
 * s'eloigne du coin haut gauche. Voir virtuel().
 *
 * Et on ne descend pas indefiniment : sous une certaine largeur, reduire
 * encore rendrait le texte illisible. Le facteur revient alors a 1, et
 * l'ecran s'affiche comme avant.
 */
public final class Echelle {

    /** En dessous, on ne reduit plus : le texte deviendrait illisible. */
    private static final int LARGEUR_PLANCHER = 420;

    /** Reduction appliquee quand la place le permet. */
    private static final float FACTEUR = 0.6f;

    private Echelle() {
    }

    /**
     * Facteur a appliquer pour une fenetre de cette largeur d'interface.
     * Vaut 1 quand reduire ferait plus de mal que de bien.
     */
    public static float facteur(int largeurInterface) {
        if (largeurInterface <= 0) return 1f;
        if (largeurInterface / FACTEUR < LARGEUR_PLANCHER) return 1f;
        return FACTEUR;
    }

    /** Entre dans le repere agrandi. A refermer par sortir(). */
    public static void entrer(DrawContext ctx, float facteur) {
        if (facteur == 1f || ctx == null) return;
        ctx.getMatrices().pushMatrix();
        ctx.getMatrices().scale(facteur, facteur);
    }

    /** Revient au repere du jeu. */
    public static void sortir(DrawContext ctx, float facteur) {
        if (facteur == 1f || ctx == null) return;
        ctx.getMatrices().popMatrix();
    }

    /** Convertit une mesure du repere reel vers le repere agrandi. */
    public static int virtuel(int mesureReelle, float facteur) {
        if (facteur == 1f) return mesureReelle;
        return (int) (mesureReelle / facteur);
    }
}
