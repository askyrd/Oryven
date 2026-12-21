package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Mode PvP : graphismes au minimum pour ne garder que le combat.
 * En jeu : plus de particules decoratives (les coups critiques, les potions et les explosions restent) et
 * objets au sol limites. Au lancement suivant, le launcher pose aussi le profil Ultra (ombres, nuages,
 * qualite graphique, mipmaps, relief...) ; en l'eteignant, le profil choisi dans les options revient.
 */
public class PvpModeMod extends HudMod {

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

    public static boolean actif() {
        return ModManager.isModEnabled("pvpmode");
    }

    @Override
    public String getModId() {
        return "pvpmode";
    }
}
