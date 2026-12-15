package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.Reglage;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Hurt Cam : le balancement de la camera quand le joueur est blesse.
 *
 * Le jeu fait pivoter la vue de quatorze degres a chaque coup recu
 * (GameRenderer.tiltViewWhenHurt). En combat, c'est autant de visee
 * perdue a chaque coup. HurtCamMixin multiplie cette constante par
 * facteur() : 0 la supprime, 1 la laisse telle quelle. L'effet de mort
 * (la vue qui bascule quand on meurt) n'est pas touche.
 *
 * Rien n'est dessine : c'est un reglage du rendu, pas un element du HUD.
 */
public class HurtCamMod extends HudMod {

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

    /**
     * Le multiplicateur du balancement : 1 quand le mod est eteint (le jeu
     * tel quel), 0 quand « Desactiver » est coche, l'intensite sinon.
     * Lu a chaque coup : un reglage change s'applique au coup suivant.
     */
    public static float facteur() {
        if (!ModManager.isModEnabled("hurtcam")) return 1.0f;
        if ("1".equals(ModManager.option("hurtcam", "desactive", "0"))) return 0.0f;
        int pct;
        try {
            pct = Integer.parseInt(ModManager.option("hurtcam", "intensite", "50"));
        } catch (NumberFormatException e) {
            pct = 50;
        }
        if (pct < 0) pct = 0;
        if (pct > 100) pct = 100;
        return pct / 100.0f;
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.bascule("desactive", "Desactiver le balancement",
                "Plus aucun mouvement de camera quand on est touche", false),
            Reglage.curseur("intensite", "Intensite",
                "En pourcents du balancement d'origine", 0, 100, 5, 50));
    }

    @Override
    public String getModId() {
        return "hurtcam";
    }
}
