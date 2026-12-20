package fr.evergreen.mods;

import net.minecraft.client.network.AbstractClientPlayerEntity;

/**
 * Le calcul des ondulations de la cape (facon Lunar) : huit bandes, la
 * premiere fixee au dos, chacune des suivantes tournee d'un petit angle par
 * rapport a la precedente.
 *
 *   angle(i) = courbure + amplitude * sin(temps * 7 - i * 0.75 + decalage)
 *
 * - la courbure plie la cape vers l'arriere quand on avance (le vent) ;
 * - l'amplitude grandit avec la vitesse (au repos : un frisson leger) ;
 * - le dephasage de bande en bande fait voyager l'onde le long de la cape.
 *
 * Le signe est negatif pour « vers l'arriere » : le modele de la cape est
 * retourne de 180 degres autour de l'axe vertical.
 */
public final class CapeOnde {

    public static final int BANDES = 8;
    public static final int HAUTEUR_BANDE = 2;

    private static double vitesse;
    private static double montee;
    private static float decalage;

    private CapeOnde() { }

    /** Appele avant chaque cape : retient la vitesse du joueur dessine. */
    public static void suivre(AbstractClientPlayerEntity joueur) {
        try {
            final double dx = joueur.x - joueur.prevX;
            final double dz = joueur.z - joueur.prevZ;
            vitesse = Math.sqrt(dx * dx + dz * dz);
            montee = joueur.y - joueur.prevY;
            /* Un dephasage propre a chaque joueur : deux capes ne battent pas en meme temps. */
            decalage = (joueur.getGameProfile() != null && joueur.getGameProfile().getId() != null)
                ? (joueur.getGameProfile().getId().hashCode() & 0xFF) / 40.0f : 0.0f;
        } catch (Throwable t) {
            vitesse = 0;
            montee = 0;
            decalage = 0;
        }
    }

    public static boolean actif() {
        try {
            return ModManager.isModEnabled("cosmeticfx");
        } catch (Throwable t) {
            return false;
        }
    }

    /** Angle (radians) de la bande i par rapport a la bande i - 1. */
    public static float angle(int i) {
        final double temps = System.nanoTime() / 1.0e9;
        final double amplitude = Math.min(0.20, 0.025 + vitesse * 0.8 + Math.abs(montee) * 0.25);
        final double courbure = Math.min(0.07, vitesse * 0.35);
        final double onde = Math.sin(temps * 7.0 - i * 0.75 + decalage);
        return (float) (-(courbure + amplitude * onde * (0.4 + 0.6 * i / BANDES)));
    }
}
