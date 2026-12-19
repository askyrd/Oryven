package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Sans cecite : retire l'effet visuel de la potion de Cecite.
 *
 * Sous Cecite, le jeu noie l'ecran dans un brouillard noir a quelques blocs :
 * on ne voit plus rien. Ce mod supprime CE brouillard. L'effet reste actif
 * (icone, duree, interdiction de courir) : seul le rendu est retire.
 *
 * Rien n'est dessine : c'est un reglage du rendu, pas un element du HUD.
 * NoBlindMixin lit actif() a chaque image.
 */
public class NoBlindMod extends HudMod {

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

    /** Vrai quand le brouillard de Cecite doit etre retire. */
    public static boolean actif() {
        return ModManager.isModEnabled("noblind");
    }

    @Override
    public String getModId() {
        return "noblind";
    }
}
