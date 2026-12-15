package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

/**
 * Le tableau de scores du serveur, a l'endroit qu'on choisit.
 *
 * ------------------------------------------------------------------------
 * Ce mod a eu deux versions fausses, et voici la difference
 * ------------------------------------------------------------------------
 *
 * La premiere ecrivait le mot « Scoreboard » a l'ecran. Un mod vendu
 * « Tableau de scores » qui affichait son propre nom.
 *
 * La seconde lisait le vrai tableau du serveur et le redessinait. C'etait
 * mieux, et c'etait quand meme faux : redessiner veut dire REFAIRE, et on ne
 * refait pas gratuitement ce que le jeu fait deja. Etaient perdus au
 * passage les couleurs du serveur, ses icones, le fond sombre, l'alignement
 * a droite et le format des nombres.
 *
 * Le defaut a ete VU sur la 1.21 — une colonne grise qui debordait de
 * l'ecran, la ou le joueur avait avant un tableau lisible. Cet arbre-ci
 * portait exactement le meme, pour exactement la meme raison.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il fait maintenant : rien, et c'est le but
 * ------------------------------------------------------------------------
 *
 * Le jeu dessine son tableau, comme il l'a toujours fait. TableauScoresMixin
 * le DEPLACE, en translatant la matrice avant le dessin. Ce mod ne porte
 * plus que deux choses : un interrupteur et une position.
 *
 * La position est un ECART par rapport a une valeur neutre, non une adresse :
 * vanilla place son tableau contre le bord droit, a une hauteur qui depend de
 * la fenetre et du nombre de lignes, et recopier ce calcul reviendrait a
 * refaire ce qu'on vient d'arreter de refaire. A l'etat neutre l'ecart vaut
 * zero, et le tableau ne bouge pas d'un pixel.
 */
public class ScoreboardMod extends HudMod {

    /** A cette position, l'ecart est nul : le tableau ne bouge pas. */
    public static final int NEUTRE_X = 400;
    public static final int NEUTRE_Y = 10;

    /** L instance construite, comme les autres mods de cet arbre.
     *
     * ecart() la cherchait par HudRenderer.parId("scoreboard") — un
     * parcours de la quarantaine de mods, avec un String.equals chacun, a
     * CHAQUE image. Le patron est deja celui de ComboCounterMod,
     * CpsCounterMod, FpsCounterMod et des autres ; et ModManager.reg()
     * construit desormais tout mod, meme eteint, donc le champ est
     * toujours rempli. */
    public static ScoreboardMod instance;

    public ScoreboardMod() {
        instance = this;
        this.x = NEUTRE_X;
        this.y = NEUTRE_Y;
    }

    /**
     * L'ecart a appliquer au tableau de vanilla, ou null s'il n'y a rien a
     * faire — mod absent, eteint, ou laisse a sa position neutre.
     *
     * Rendre null plutot que {0, 0} evite au mixin d'empiler et de depiler
     * une matrice soixante fois par seconde pour une translation nulle.
     */
    public static int[] ecart() {
        ScoreboardMod mod = instance;
        if (mod == null || !mod.isEnabled()) return null;

        int dx = mod.getX() - NEUTRE_X;
        int dy = mod.getY() - NEUTRE_Y;
        return (dx == 0 && dy == 0) ? null : new int[] { dx, dy };
    }

    /** Le jeu dessine ; ce mod ne fait que dire ou. */
    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    /**
     * Il se place — c'est meme sa seule raison d'etre — mais ce n'est pas lui
     * qui dessine. Le tableau de bord doit donc l'afficher comme bloc.
     */
    @Override
    public boolean dessine() {
        return true;
    }

    /**
     * En revanche, aucune couleur a lui donner : celles du tableau viennent
     * du serveur. Une palette qui ne change rien est exactement le genre de
     * reglage fantome qu'on vient de retirer d'ailleurs.
     */
    @Override
    public boolean teintable() {
        return false;
    }

    /** Et on dit ou elles sont decidees, plutot que de laisser deviner. */
    @Override
    public String raisonSansTeinte() {
        return "Couleurs envoyees par le serveur";
    }

    /** Vanilla le place ; le ranger en colonne le deplacerait de la
        moitie de l ecran. */
    @Override
    public boolean rangeable() {
        return false;
    }

    /**
     * Son ecart vit dans le repere de VANILLA, pas dans le notre.
     *
     * Les autres mods sont dessines par HudRenderer, a l echelle du HUD
     * EverGreen ; leur position se convertit donc. Celui-ci est dessine
     * par le jeu, qui ignore notre echelle : diviser son ecart le ferait
     * deriver des qu on touche a l echelle.
     */
    @Override
    public void deplacerBoite(int dx, int dy) {
        setPosition(getX() + dx, getY() + dy);
    }

    /**
     * Vanilla colle son tableau au bord DROIT, a mi-hauteur. La poignee
     * doit donc le suivre, pas rester a la position stockee — laquelle
     * n est qu un ecart.
     *
     * On se sert de la regle de vanilla (bord droit, centre vertical),
     * jamais de sa mise en page. La nuance compte : refaire sa mise en
     * page pour DESSINER nous avait fait perdre couleurs et icones ;
     * l approcher pour poser une POIGNEE est ce que cet editeur assume
     * depuis toujours — une boite trop juste rendrait un mod
     * insaisissable, quelques pixels d ecart ne genent personne.
     */
    @Override
    public int[] boiteEcran(int largeurEcran, int hauteurEcran) {
        final int largeur = 108;
        return new int[] {
            largeurEcran - 3 - largeur + (getX() - NEUTRE_X),
            hauteurEcran / 2 + (getY() - NEUTRE_Y),
            largeur, 14
        };
    }

    /**
     * Sa position est un ECART autour de (NEUTRE_X, NEUTRE_Y), pas une
     * adresse : monter le tableau de plus de NEUTRE_Y pixels au-dessus de sa
     * place vanilla demande un y negatif, et le ramener a zero au
     * relachement le faisait sauter sous la souris. On borne seulement a
     * l oppose de HUD_MAX.
     */
    @Override
    public int positionMin() {
        return -fr.evergreen.mods.ModManager.HUD_MAX;
    }

    @Override
    public void tick() {
    }

    /**
     * Le multiplicateur de taille du tableau des scores : 1 mod eteint,
     * sinon le reglage « taille » (50 a 100 %). TableauScoresMixin met a
     * l'echelle autour du bord droit, au milieu de la hauteur — la ou le jeu
     * ancre le tableau : il retrecit vers sa place, au lieu de glisser.
     */
    public static float facteurTaille() {
        ScoreboardMod mod = instance;
        if (mod == null || !mod.isEnabled()) return 1.0f;
        return Math.max(50, Math.min(100, mod.opt("taille", 90))) / 100.0f;
    }

    @Override
    public java.util.List<fr.evergreen.mods.Reglage> reglages() {
        return fr.evergreen.mods.Reglage.liste(
            fr.evergreen.mods.Reglage.curseur("taille", "Taille",
                "En pourcents de la taille du jeu", 50, 100, 10, 90));
    }

    @Override
    public String getModId() {
        return "scoreboard";
    }
}
