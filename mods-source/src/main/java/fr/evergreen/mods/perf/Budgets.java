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

    private static boolean actif(String cle) {
        return ModManager.isModEnabled("perfengine") && "true".equals(ModManager.option("perfengine", cle, "true"));
    }

    private static int entier(String cle, int defaut) {
        try {
            return Integer.parseInt(ModManager.option("perfengine", cle, String.valueOf(defaut)));
        } catch (NumberFormatException e) {
            return defaut;
        }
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
            if (!actif("particules")) return false;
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
            final double portee = entier("particulesDist", 32) * (prio ? 2.0 : 1.0);
            if (dx * dx + dy * dy + dz * dz > portee * portee) return true;
            final int max = entier("particulesMax", 160);
            if (prio) return ++prioritaires > max * 3;
            return ++normales > max;
        } catch (Throwable t) {
            return false;
        }
    }

    /** Vrai si cet objet au sol est trop loin pour valoir son dessin. */
    public static boolean refuserObjet(double ex, double ey, double ez, double cx, double cy, double cz) {
        try {
            if (!actif("objets")) return false;
            final double max = entier("objetsDist", 32);
            final double dx = ex - cx, dy = ey - cy, dz = ez - cz;
            return dx * dx + dy * dy + dz * dz > max * max;
        } catch (Throwable t) {
            return false;
        }
    }
}
