package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

/**
 * No Hit Delay : supprime le delai de 10 battements que la 1.8.9 impose
 * apres un coup donne dans le vide (ou en commencant a casser un bloc). On
 * peut recliquer tout de suite, comme en 1.7.
 *
 * Tout est dans NoHitDelayMixin : ce mod n'est qu'un interrupteur. Seul le
 * delai cote client change ; le serveur applique toujours ses propres
 * regles (temps d'invulnerabilite apres un coup).
 */
public class NoHitDelayMod extends HudMod {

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

    /** Vrai si le mod est allume. Lu par le mixin a chaque clic. */
    public static boolean actif() {
        return ModManager.isModEnabled("nohitdelay");
    }

    @Override
    public String getModId() {
        return "nohitdelay";
    }
}
