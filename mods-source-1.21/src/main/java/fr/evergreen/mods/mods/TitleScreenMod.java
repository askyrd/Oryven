package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Habillage EverGreen du menu principal.
 *
 * Le mod n'affiche rien en jeu : tout le travail est fait par
 * EverGreenTitleScreen, qui s'accroche aux evenements d'ecran. Sa raison
 * d'etre ici est de rendre la fonction activable et desactivable depuis le
 * launcher comme n'importe quel autre mod.
 */
public class TitleScreenMod extends HudMod {

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    /** Agit par mixin : rien a placer, rien a teinter. */
    @Override
    public boolean dessine() {
        return false;
    }

    @Override
    public void tick() {
    }

    /* PAS de reglages, et c'est un constat, pas un oubli.
     *
     * Le mod remplace l'ecran titre du jeu par celui d'EverGreen. C'est tout
     * ou rien : il n'y a pas de demi-ecran titre. Et il figure dans
     * ALWAYS_ON, parce qu'il porte l'identite du client — son interrupteur
     * n'est donc meme pas offert.
     *
     * Inventer un reglage ici — une couleur de fond, une duree d'animation —
     * donnerait un bouton pour un ecran qu'on voit trois secondes avant de
     * cliquer sur Jouer. */

    @Override
    public String getModId() {
        return "titlescreen";
    }
}
