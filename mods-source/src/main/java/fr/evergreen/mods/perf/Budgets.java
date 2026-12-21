package fr.evergreen.mods.perf;

import fr.evergreen.mods.ModManager;
import net.minecraft.client.MinecraftClient;

/**
 * Budgets de rendu du « Oryven Performance Engine » : particules, objets au sol.
 *
 * Principe : on ne supprime que ce que le joueur ne peut pas voir utilement (trop loin) ou ce qui depasse
 * un budget par fenetre de 50 ms (un battement), et les particules qui comptent pour le jeu (coups
 * critiques, potions, explosions) passent AVANT les autres, avec un plafond triple. Un serveur qui
 * inonde le client de particules ne fait donc plus chuter les FPS, sans masquer un coup critique.
 *
 * Aucune allocation : deux compteurs et des comparaisons.
 */
public final class Budgets {

    private static long fenetre = -1;
    private static int normales = 0;
    private static int prioritaires = 0;

    private Budgets() {
    }

    /* Les cases cochables sont rangees en « 1 » / « 0 » (voir HudMod.opt), pas en « true » / « false ». */
    private static boolean actif(String cle) {
        return ModManager.isModEnabled("perfengine") && "1".equals(ModManager.option("perfengine", cle, "1"));
    }

    private static int entier(String cle, int defaut) {
        try {
            return Integer.parseInt(ModManager.option("perfengine", cle, String.valueOf(defaut)));
        } catch (NumberFormatException e) {
            return defaut;
        }
    }

    /* Reglages relus une fois par fenetre de 50 ms, pas a chaque particule (il peut y en avoir des milliers par seconde). */
    private static boolean parOn = false, objOn = false;
    private static int parMax = 160, parDist = 32, objDist = 32;
    private static long relu = -1;

    private static void relire() {
        final long f = System.nanoTime() / 50_000_000L;
        if (f == relu) return;
        relu = f;
        parOn = actif("particules");
        objOn = actif("objets");
        parMax = entier("particulesMax", 160);
        parDist = entier("particulesDist", 32);
        objDist = entier("objetsDist", 32);
    }

    /**
     * Identifiants EnumParticleTypes de la 1.8.9 qui comptent pour le combat : explosions (0-2),
     * coups critiques (9, 10), potions et sorts (13-17), coeurs (34).
     */
    private static boolean prioritaire(int type) {
        return type <= 2 || type == 9 || type == 10 || (type >= 13 && type <= 17) || type == 34;
    }

    /** Vrai si cette particule ne doit PAS etre creee. */
    public static boolean refuserParticule(int type, double x, double y, double z) {
        try {
            relire();
            if (fr.evergreen.mods.mods.PvpModeMod.actif() && !prioritaire(type)) return true;
            if (!parOn) return false;
            final MinecraftClient c = MinecraftClient.getInstance();
            if (c == null || c.player == null) return false;
            final long f = System.nanoTime() / 50_000_000L;
            if (f != fenetre) {
                fenetre = f;
                normales = 0;
                prioritaires = 0;
            }
            final boolean prio = prioritaire(type);
            final double dx = x - c.player.x, dy = y - c.player.y, dz = z - c.player.z;
            final double portee = parDist * (prio ? 2.0 : 1.0);
            if (dx * dx + dy * dy + dz * dz > portee * portee) return true;
            final int max = parMax;
            if (prio) return ++prioritaires > max * 3;
            return ++normales > max;
        } catch (Throwable t) {
            return false;
        }
    }

    /** Vrai si cet objet au sol est trop loin pour valoir son dessin. */
    public static boolean refuserObjet(double ex, double ey, double ez, double cx, double cy, double cz) {
        try {
            relire();
            final boolean pvp = fr.evergreen.mods.mods.PvpModeMod.actif();
            if (!objOn && !pvp) return false;
            final double max = pvp ? Math.min(objDist, 16) : objDist;
            final double dx = ex - cx, dy = ey - cy, dz = ez - cz;
            return dx * dx + dy * dy + dz * dz > max * max;
        } catch (Throwable t) {
            return false;
        }
    }
}
