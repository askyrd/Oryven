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

    /**
     * La largeur, dans le repere agrandi, que l'on vise.
     *
     * ------------------------------------------------------------------------
     * Pourquoi une CIBLE et non un facteur fixe
     * ------------------------------------------------------------------------
     *
     * Le facteur valait 0,6, quel que soit le reglage « Interface » du joueur.
     * Or c'est precisement ce reglage qui decide de la taille du texte : a
     * l'echelle 4 — le defaut automatique sur un ecran 1080p — un facteur de
     * 0,6 laisse une police equivalente a l'echelle 2,4, et les menus
     * paraissent enormes. A l'echelle 1 le meme facteur donne 0,6, et le meme
     * ecran devient illisible.
     *
     * Autrement dit : une reduction constante conserve la variation qu'elle
     * etait censee corriger. Deux joueurs voyaient deux interfaces
     * differentes, et aucun des deux celle qui avait ete dessinee.
     *
     * On vise donc une LARGEUR de composition, et le facteur s'en deduit.
     * A 1100 pixels virtuels, la mise en page est la meme pour tout le monde,
     * quel que soit le reglage du jeu — c'est la seule facon de dessiner un
     * ecran une fois.
     */
    private static final int CIBLE = 1100;

    /**
     * On ne reduit pas au-dela : sous ce facteur, la police du jeu — qui
     * n'existe qu'en une taille — perd ses details et devient une bouillie
     * de pixels. Une fenetre minuscule affiche donc des menus a l'etroit
     * plutot que des menus illisibles.
     */
    private static final float PLANCHER = 0.34f;

    /** L'echelle choisie par le joueur, en pourcents du facteur calcule. */
    private static int pourcents = 100;

    public static final int MIN = 60;
    public static final int MAX = 150;

    private Echelle() {
    }

    /** L'echelle des menus voulue par le joueur, en pourcents. */
    public static int pourcents() {
        return pourcents;
    }

    /** Borne et retient l'echelle des menus. */
    public static void setPourcents(int v) {
        if (v < MIN) v = MIN;
        if (v > MAX) v = MAX;
        pourcents = v;
    }

    /**
     * Facteur a appliquer pour une fenetre de cette largeur d'interface.
     *
     * Vaut 1 quand reduire ferait plus de mal que de bien — c'est-a-dire
     * quand le jeu dessine deja petit, a l'echelle d'interface 1.
     */
    public static float facteur(int largeurInterface) {
        if (largeurInterface <= 0) return 1f;

        /* Un joueur qui remonte l'echelle veut de plus GROS caracteres, donc
           un repere plus serre : le pourcentage divise la cible, il ne la
           multiplie pas. */
        final float cible = CIBLE * 100f / Math.max(1, pourcents);
        float f = largeurInterface / cible;

        if (f < PLANCHER) f = PLANCHER;
        if (f > 1f) f = 1f;
        return f;
    }

    /** Entre dans le repere agrandi. A refermer par sortir(). */
    /* Le facteur de l'ecran en cours de dessin : la police s'en sert pour
       savoir combien de pixels REELS vaut une unite d'interface. */
    private static float actuel = 1f;

    public static float actuel() {
        return actuel;
    }

    public static void entrer(DrawContext ctx, float facteur) {
        actuel = facteur;
        if (facteur == 1f || ctx == null) return;
        ctx.getMatrices().pushMatrix();
        ctx.getMatrices().scale(facteur, facteur);
    }

    /** Revient au repere du jeu. */
    public static void sortir(DrawContext ctx, float facteur) {
        actuel = 1f;
        if (facteur == 1f || ctx == null) return;
        ctx.getMatrices().popMatrix();
    }

    /** Convertit une mesure du repere reel vers le repere agrandi. */
    public static int virtuel(int mesureReelle, float facteur) {
        if (facteur == 1f) return mesureReelle;
        return (int) (mesureReelle / facteur);
    }
}
