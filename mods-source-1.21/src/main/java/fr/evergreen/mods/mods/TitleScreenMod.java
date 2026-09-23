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

    @Override
    public String getModId() {
        return "titlescreen";
    }
}
