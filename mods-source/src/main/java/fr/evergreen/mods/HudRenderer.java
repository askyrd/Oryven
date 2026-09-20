package fr.evergreen.mods;

import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;

import java.util.ArrayList;
import java.util.List;

/**
 * Tient la liste des mods actifs et leur distribue rendu et battement.
 *
 * Chaque appel est isole : un mod qui leve une exception est desactive plutot
 * que de faire tomber toute la surcouche. Sans cette isolation, un seul mod
 * fautif noircit l'ecran de jeu a chaque image, et rien n'indique lequel.
 */
public final class HudRenderer {

    private static final List<HudMod> mods = new ArrayList<HudMod>();

    private HudRenderer() {
    }

    public static void registerMod(HudMod mod) {
        mods.add(mod);
    }

    /**
     * Les mods dans l ordre d enregistrement.
     *
     * L ecran de disposition en a besoin : il dessine chaque mod la ou il
     * est et laisse le deplacer. Une COPIE, pour qu un parcours en cours de
     * rendu ne puisse pas etre modifie par l appelant.
     */
    public static List<HudMod> tous() {
        return new ArrayList<HudMod>(mods);
    }

    public static HudMod parId(String id) {
        if (id == null) return null;
        for (int i = 0; i < mods.size(); i++) {
            if (id.equals(mods.get(i).getModId())) return mods.get(i);
        }
        return null;
    }

    public static int count() {
        return mods.size();
    }

    public static void renderHud(DrawContext context, RenderTickCounter tickCounter) {
        for (int i = 0; i < mods.size(); i++) {
            HudMod mod = mods.get(i);
            if (!mod.isEnabled()) continue;
            try {
                mod.render(context, tickCounter);
            } catch (Exception e) {
                fail(mod, "rendu", e);
                i--;
            }
        }
    }

    public static void tickHud() {
        for (int i = 0; i < mods.size(); i++) {
            HudMod mod = mods.get(i);
            if (!mod.isEnabled()) continue;
            try {
                mod.tick();
            } catch (Exception e) {
                fail(mod, "battement", e);
                i--;
            }
        }
    }

    /**
     * Retire definitivement un mod fautif.
     *
     * Le journal ne recevra qu'une ligne : une exception au rendu se
     * reproduirait soixante fois par seconde et rendrait le fichier de log
     * inexploitable en quelques secondes.
     */
    private static void fail(HudMod mod, String phase, Exception e) {
        EverGreenModsEntrypoint.LOGGER.error(
            "Mod '" + mod.getModId() + "' desactive apres une erreur de " + phase + ".", e);
        mods.remove(mod);
    }
}
