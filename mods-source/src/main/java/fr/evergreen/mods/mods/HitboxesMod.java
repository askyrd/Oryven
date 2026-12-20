package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

/**
 * Hitboxes : le contour des entites (le F3+B de la 1.8.9).
 *
 * Le jeu sait deja les dessiner : le mod n'a qu'a en poser l'interrupteur
 * pendant qu'il est actif, et a le relacher a l'extinction. Il ne le touche
 * que s'il l'a lui-meme allume, pour ne pas eteindre un F3+B du joueur.
 */
public class HitboxesMod extends HudMod {

    private boolean pose = false;

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    @Override
    public boolean dessine() {
        return false;
    }

    @Override
    public void tick() {
        final net.minecraft.client.MinecraftClient c = net.minecraft.client.MinecraftClient.getInstance();
        if (c == null || c.getEntityRenderManager() == null) return;
        if (!c.getEntityRenderManager().getRenderHitboxes()) {
            c.getEntityRenderManager().setRenderHitboxes(true);
            pose = true;
        }
    }

    @Override
    public void tickEteint() {
        if (!pose) return;
        pose = false;
        final net.minecraft.client.MinecraftClient c = net.minecraft.client.MinecraftClient.getInstance();
        if (c != null && c.getEntityRenderManager() != null) {
            c.getEntityRenderManager().setRenderHitboxes(false);
        }
    }

    @Override
    public String getModId() {
        return "hitboxes";
    }
}
