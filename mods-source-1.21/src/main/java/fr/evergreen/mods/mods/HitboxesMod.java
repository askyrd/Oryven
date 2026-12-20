package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Hitboxes : le contour des entites, comme F3+B, mais sans toucher au
 * profil de debogage du joueur (rien n'est ecrit dans ses options).
 *
 * HitboxesMixin ajoute le rendu de boites du jeu a la liste du
 * DebugRenderer tant que ce mod est actif et le retire des qu'il est
 * eteint. Le reglage « joueurs seulement » (actif par defaut) laisse les
 * objets au sol et les creatures hors du dessin : moins de lignes a tracer,
 * et un ecran lisible en PvP.
 */
public class HitboxesMod extends HudMod {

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
        return ModManager.isModEnabled("hitboxes");
    }

    public static boolean joueursSeulement() {
        return !"0".equals(ModManager.option("hitboxes", "joueurs", "1"));
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.bascule("joueurs", "Joueurs seulement",
                "Ne trace que les joueurs (plus fluide et plus lisible en PvP)", true));
    }

    @Override
    public String getModId() {
        return "hitboxes";
    }
}
