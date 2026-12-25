package fr.evergreen.mods.reperes;

/**
 * Ou tombe a l'ecran un point du monde, vu d'une camera.
 *
 * Calcule depuis l'orientation et le champ de vision plutot que dessine dans
 * le monde : le repere se pose avec le meme code de HUD sur les deux versions.
 *
 * Ce fichier est IDENTIQUE dans les deux arbres.
 */
public final class Projection {

    private Projection() {
    }

    /**
     * @param dx, dy, dz  le point, moins la position de l'oeil de la camera
     * @param yaw, pitch  en degres, a la maniere de Minecraft
     * @param champ       champ de vision VERTICAL en degres
     * @return {x, y} a l'ecran, ou null si le point est derriere la camera
     */
    public static float[] ecran(double dx, double dy, double dz, float yaw, float pitch,
                                double champ, int largeur, int hauteur) {
        final double a = Math.toRadians(yaw);
        final double b = Math.toRadians(pitch);
        final double sa = Math.sin(a), ca = Math.cos(a);
        final double sb = Math.sin(b), cb = Math.cos(b);

        final double devant = -sa * cb * dx - sb * dy + ca * cb * dz;
        if (devant <= 0.1) return null;
        final double droite = -ca * dx - sa * dz;
        final double haut = -sa * sb * dx + cb * dy + ca * sb * dz;

        final double foyer = (hauteur / 2.0) / Math.tan(Math.toRadians(champ) / 2.0);
        return new float[] {
            (float) (largeur / 2.0 + foyer * droite / devant),
            (float) (hauteur / 2.0 - foyer * haut / devant)
        };
    }
}
