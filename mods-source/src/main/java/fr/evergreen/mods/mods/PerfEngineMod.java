package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

/**
 * Oryven Performance Engine : les budgets de rendu (particules, objets au sol), reglables un par un.
 * Rien a dessiner : ce sont les mixins ParticulesBudgetMixin et ObjetsDistanceMixin qui agissent, en
 * lisant ces reglages via perf.Budgets. Eteint, le jeu se comporte comme d'origine.
 */
public class PerfEngineMod extends HudMod {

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

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.bascule("particules", "Budget de particules",
                "Limite les particules par battement et par distance ; critiques, potions et explosions passent d'abord", true),
            Reglage.curseur("particulesMax", "Particules par battement",
                "Plafond pour les particules ordinaires (les importantes ont le triple)", 40, 400, 20, 160),
            Reglage.curseur("particulesDist", "Distance des particules (m)",
                "Au-dela, une particule n'est pas creee (le double pour les importantes)", 16, 64, 4, 32),
            Reglage.bascule("objets", "Limiter les objets au sol",
                "Ne dessine pas les objets au sol trop loin", true),
            Reglage.curseur("objetsDist", "Distance des objets (m)",
                "Au-dela de cette distance, les objets au sol ne sont pas dessines", 16, 64, 4, 32));
    }

    @Override
    public String getModId() {
        return "perfengine";
    }
}
