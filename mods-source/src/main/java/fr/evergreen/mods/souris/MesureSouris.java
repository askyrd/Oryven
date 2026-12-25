package fr.evergreen.mods.souris;

/**
 * Les mesures de l'outil de calibration : un geste, ses comptes, l'angle tourne, la cadence.
 *
 * Un geste commence au premier mouvement et finit apres une pause de 0,6 s. C'est lui qu'on compare
 * d'un client a l'autre : meme distance sur le tapis, donc memes comptes, donc meme angle.
 * Aucune dependance au jeu : les tests l'executent telle quelle.
 */
public final class MesureSouris {

    static final long PAUSE_NS = 600_000_000L;
    static final long FENETRE_NS = 250_000_000L;
    static final long OUBLI_NS = 5_000_000_000L;

    private long dernier;
    private boolean enCours;

    private int comptes;
    private long brutTotal, curseurTotal;
    private double yawDebut, angle;

    private long fenetreDebut, meilleurA;
    private int rapports;
    private double meilleur;

    /**
     * @param x, y      le deplacement applique a la camera
     * @param bx, by    les comptes bruts (0 sans lecture brute)
     * @param cx, cy    le curseur de Windows
     * @param yawAvant  le lacet du joueur AVANT que cette image ne le tourne
     */
    public void image(int x, int y, int bx, int by, int cx, int cy, double yawAvant, long maintenant) {
        if (enCours) angle = yawAvant - yawDebut;
        if (x == 0 && y == 0) {
            if (enCours && maintenant - dernier > PAUSE_NS) enCours = false;
            return;
        }
        if (!enCours) {
            enCours = true;
            comptes = 0;
            brutTotal = 0;
            curseurTotal = 0;
            yawDebut = yawAvant;
            angle = 0;
        }
        dernier = maintenant;
        comptes += x;
        brutTotal += Math.abs(bx) + Math.abs(by);
        curseurTotal += Math.abs(cx) + Math.abs(cy);
    }

    /** Les rapports recus de la souris depuis l'image d'avant. */
    public void cadence(int recus, long maintenant) {
        if (recus <= 0 && rapports == 0) return;
        if (rapports == 0) fenetreDebut = maintenant;
        rapports += recus;
        final long duree = maintenant - fenetreDebut;
        if (duree < FENETRE_NS) return;
        final double hz = rapports * 1e9 / duree;
        rapports = 0;
        if (hz >= meilleur || maintenant - meilleurA > OUBLI_NS) {
            meilleur = hz;
            meilleurA = maintenant;
        }
    }

    /** Cadence de la souris en hertz, 0 tant qu'elle n'a pas bouge assez longtemps. */
    public double hz() {
        return meilleur;
    }

    /** Comptes horizontaux du dernier geste, signes. */
    public int comptes() {
        return comptes;
    }

    /** Angle horizontal reellement tourne par le joueur pendant ce geste, en degres. */
    public double angle() {
        return angle;
    }

    /** Pixels de curseur par compte brut : 1 sans acceleration Windows, 0 si non mesure. */
    public double rapportCurseur() {
        return brutTotal < 50 ? 0 : curseurTotal / (double) brutTotal;
    }

    /** DPI deduit du dernier geste, si le joueur a parcouru cette distance. 0 si trop court. */
    public int dpi(int centimetres) {
        final int c = Math.abs(comptes);
        return c < 50 || centimetres <= 0 ? 0 : (int) Math.round(c * 2.54 / centimetres);
    }

    /** Degres tournes par compte : la formule de la 1.8.9, sans rien d'autre. */
    public static double degresParCompte(float sensibilite) {
        final float f = sensibilite * 0.6F + 0.2F;
        return (double) (f * f * f * 8.0F) * 0.15D;
    }
}
