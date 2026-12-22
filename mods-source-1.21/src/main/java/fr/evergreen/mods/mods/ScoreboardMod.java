package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Le tableau de scores du serveur, a l'endroit qu'on choisit.
 *
 * ------------------------------------------------------------------------
 * Ce mod a eu deux versions fausses, et voici la difference
 * ------------------------------------------------------------------------
 *
 * La premiere dessinait le mot « Scoreboard » sur le HUD. Un mod vendu
 * « Tableau de scores » qui affichait son propre nom.
 *
 * La seconde — la mienne — lisait le vrai tableau du serveur et le
 * redessinait. C'etait mieux, et c'etait quand meme faux : redessiner veut
 * dire REFAIRE, et on ne refait pas gratuitement ce que le jeu fait deja.
 * Etaient perdus au passage :
 *
 *   - les COULEURS. `Text.getString()` rend le texte NU, sans son style.
 *     Un serveur qui colore ses lignes les voyait revenir en gris uni.
 *   - les ICONES et la mise en forme que le serveur envoie dans le meme
 *     Text, pour la meme raison.
 *   - le FOND sombre, l'alignement a DROITE, le format des nombres, la
 *     regle qui masque le score quand le serveur le demande.
 *
 * Resultat en jeu : une colonne grise qui debordait de l'ecran, la ou le
 * joueur avait avant un tableau lisible. Le defaut precedent — deux tableaux
 * superposes — etait corrige, et remplace par un tableau abime.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il fait maintenant : rien, et c'est le but
 * ------------------------------------------------------------------------
 *
 * Le jeu dessine son tableau, comme il l'a toujours fait, avec tout ce qui
 * precede. TableauScoresMixin le DEPLACE, en translatant la matrice avant le
 * dessin. Ce mod ne fait plus que porter deux choses : un interrupteur et une
 * position.
 *
 * Le gain est qu'il n'y a plus rien a maintenir en face du jeu. Un serveur
 * qui inventera demain une mise en forme la verra rendue, sans que personne
 * ici ait a l'apprendre.
 *
 * ------------------------------------------------------------------------
 * La position est un DECALAGE, pas une adresse
 * ------------------------------------------------------------------------
 *
 * Vanilla place son tableau contre le bord droit, a une hauteur qui depend
 * de la taille de la fenetre et du nombre de lignes. Cette adresse-la n'est
 * pas connue d'avance, et la recopier reviendrait a refaire son calcul —
 * c'est-a-dire a refaire ce qu'on vient d'arreter de refaire.
 *
 * On compte donc en ECART par rapport a une position neutre. Tant que le
 * joueur n'a rien deplace, l'ecart vaut zero et le tableau est exactement la
 * ou il a toujours ete. Le tirer de cinquante pixels vers le bas le descend
 * de cinquante pixels, quelle que soit la resolution.
 */
public class ScoreboardMod extends HudMod {

    /** A cette position, l'ecart est nul : le tableau ne bouge pas d'un pixel. */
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
     * Rendre null plutot que {0, 0} n'est pas un detail : le mixin evite
     * ainsi d'empiler et de depiler une matrice soixante fois par seconde
     * pour une translation nulle.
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

    /** Sa position est un ECART autour du neutre, pas une adresse : negatif permis. */
    @Override
    public int positionMin() {
        return -fr.evergreen.mods.ModManager.HUD_MAX;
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
        return Math.max(40, Math.min(100, mod.opt("taille", 50))) / 100.0f;
    }

    @Override
    public java.util.List<fr.evergreen.mods.Reglage> reglages() {
        return fr.evergreen.mods.Reglage.liste(
            fr.evergreen.mods.Reglage.curseur("taille", "Taille",
                "En pourcents de la taille du jeu", 40, 100, 5, 50));
    }

    @Override
    public String getModId() {
        return "scoreboard";
    }
}
