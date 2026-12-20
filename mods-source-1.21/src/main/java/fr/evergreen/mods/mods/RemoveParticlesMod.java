package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Remove Particles : plus aucune particule en jeu (fumee, coups, blocs
 * casses, potions...). Un interrupteur : SansParticulesMixin refuse
 * d'ajouter toute particule tant que le mod est allume. Les gains de FPS se
 * voient surtout dans les combats et les foules.
 */
public class RemoveParticlesMod extends HudMod {

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    @Override
    public boolean dessine() {
        return false;
    }

    @Override
    public void tick() {
    }

    /** Vrai si le mod est allume. Lu par le mixin a chaque particule. */
    public static boolean actif() {
        return ModManager.isModEnabled("removeparticles");
    }

    @Override
    public String getModId() {
        return "removeparticles";
    }
}
